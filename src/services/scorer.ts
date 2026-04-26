import fs from 'fs';
import pLimit from 'p-limit';
import { Segment } from './segmenter';
import { BatchSegmentEvaluation, LLMService } from './llmService';

export interface ScoredSegment extends Segment {
  score: number;
  reason: string;
}

export class Scorer {
  constructor(private readonly llm: LLMService = new LLMService()) {}

  async warmUp(): Promise<void> {
    await this.llm.warmUp();
  }

  async scoreAll(segments: Segment[]): Promise<ScoredSegment[]> {
    console.log(`[Scorer] Scoring ${segments.length} segments with Gemma...`);
    const batchSize = 30;
    const limit = pLimit(2);
    const batches: Segment[][] = [];

    for (let i = 0; i < segments.length; i += batchSize) {
      batches.push(segments.slice(i, i + batchSize));
    }

    const scoredBatches = await Promise.all(
      batches.map((batch) =>
        limit(async () => {
          const results = await this.llm.batchEvaluateSegments(batch);
          return this.mergeBatchResults(batch, results);
        }),
      ),
    );

    const scored = scoredBatches.flat();
    scored.sort((a, b) => b.score - a.score);
    return scored;
  }

  private mergeBatchResults(
    batch: Segment[],
    results: BatchSegmentEvaluation[],
  ): ScoredSegment[] {
    const resultById = new Map<number, BatchSegmentEvaluation>(
      results.map((result) => [result.id, result]),
    );

    return batch.map((segment, index) => {
      const fallback = { id: index + 1, score: 5, reason: 'fallback' };
      const result = resultById.get(index + 1) ?? fallback;

      return {
        ...segment,
        score: result.score,
        reason: result.reason,
      };
    });
  }

  async scoreAndSave(
    segments: Segment[],
    outputPath = 'output/segmentScores.json',
  ): Promise<ScoredSegment[]> {
    const scores = await this.scoreAll(segments);

    fs.mkdirSync('output', { recursive: true });
    fs.writeFileSync(outputPath, JSON.stringify(scores, null, 2));

    console.log(`[Scorer] Wrote ${scores.length} segment scores to ${outputPath}`);
    for (const score of scores.slice(0, 5)) {
      console.log(
        `  [${score.index}] ${score.start.toFixed(2)}s-${score.end.toFixed(2)}s | ` +
        `score=${score.score} | reason=${score.reason}`,
      );
    }

    return scores;
  }
}
