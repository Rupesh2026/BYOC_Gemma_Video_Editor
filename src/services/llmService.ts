import { Segment } from './segmenter';

export interface SegmentEvaluation {
  score: number;
  reason: string;
}

export interface BatchSegmentEvaluation extends SegmentEvaluation {
  id: number;
}

interface OllamaGenerateResponse {
  response: string;
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(10, value));
}

export class LLMService {
  private readonly endpoint = "http://localhost:11434/api/generate";
  private readonly model = "gemma4:e2b";
  private readonly cache = new Map<string, SegmentEvaluation>();

  private normalizeEvaluation(value: unknown): SegmentEvaluation | null {
    if (!value || typeof value !== "object") {
      return null;
    }

    const candidate = value as { score?: unknown; reason?: unknown };
    const rawScore =
      typeof candidate.score === "number"
        ? candidate.score
        : typeof candidate.score === "string"
          ? Number(candidate.score)
          : NaN;

    if (!Number.isFinite(rawScore)) {
      return null;
    }

    return {
      score: clampScore(rawScore),
      reason:
        typeof candidate.reason === "string" && candidate.reason.trim().length > 0
          ? candidate.reason.trim()
          : "fallback",
    };
  }

  private normalizeBatchEvaluation(value: unknown): BatchSegmentEvaluation | null {
    if (!value || typeof value !== "object") {
      return null;
    }

    const candidate = value as { id?: unknown; score?: unknown; reason?: unknown };
    const rawId =
      typeof candidate.id === "number"
        ? candidate.id
        : typeof candidate.id === "string"
          ? Number(candidate.id)
          : NaN;

    if (!Number.isInteger(rawId)) {
      return null;
    }

    const normalized = this.normalizeEvaluation(candidate);
    if (!normalized) {
      return null;
    }

    return {
      id: rawId,
      score: normalized.score,
      reason: normalized.reason,
    };
  }

  private tryParseObject(raw: string): SegmentEvaluation | null {
    try {
      return this.normalizeEvaluation(JSON.parse(raw));
    } catch {
      return null;
    }
  }

  private tryParseArray(raw: string): BatchSegmentEvaluation[] | null {
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        return null;
      }

      const normalized = parsed
        .map((item) => this.normalizeBatchEvaluation(item))
        .filter((item): item is BatchSegmentEvaluation => item !== null);

      return normalized.length > 0 ? normalized : null;
    } catch {
      return null;
    }
  }

  private extractJsonCandidates(response: string): string[] {
    const candidates = [response];

    const fencedMatches = [...response.matchAll(/```(?:json)?\s*([\s\S]*?)\s*```/gi)];
    for (const match of fencedMatches) {
      candidates.push(match[1] ?? "");
    }

    const arrayMatch = response.match(/\[[\s\S]*\]/);
    if (arrayMatch) {
      candidates.push(arrayMatch[0]);
    }

    const objectMatch = response.match(/\{[\s\S]*\}/);
    if (objectMatch) {
      candidates.push(objectMatch[0]);
    }

    return candidates;
  }

  private safeParse(response: string): SegmentEvaluation {
    for (const candidate of this.extractJsonCandidates(response)) {
      const parsed = this.tryParseObject(candidate);
      if (parsed) {
        return parsed;
      }
    }

    return { score: 5, reason: "fallback" };
  }

  private safeParseBatch(response: string, expectedCount: number): BatchSegmentEvaluation[] {
    for (const candidate of this.extractJsonCandidates(response)) {
      const parsed = this.tryParseArray(candidate);
      if (parsed) {
        return parsed;
      }
    }

    return Array.from({ length: expectedCount }, (_, index) => ({
      id: index + 1,
      score: 5,
      reason: "fallback",
    }));
  }

  private async generate(prompt: string): Promise<string> {
    const res = await fetch(this.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: this.model,
        prompt,
        stream: false,
      }),
    });

    if (!res.ok) {
      throw new Error(`Ollama request failed with status ${res.status}`);
    }

    const data = await res.json() as OllamaGenerateResponse;
    return data.response;
  }

  async evaluateSegment(text: string): Promise<SegmentEvaluation> {
    const prompt = `
You are a World-Class Viral Content Strategist and Growth Expert. Your goal is to identify "Golden Nuggets"—segments of video that have the highest probability of going viral on platforms like TikTok, Reels, and YouTube Shorts.

VIRAL CRITERIA:
1. THE HOOK: Does the segment start with a "curiosity gap" or a bold claim that stops the scroll?
2. INFORMATION DENSITY: Is the value delivered quickly without rambling?
3. EMOTIONAL PEAK: Is there a strong emotional or intellectual payoff?
4. SHAREABILITY: Would a viewer send this to a friend because it is shocking, helpful, or highly relatable?

FEW-SHOT EXAMPLES:
- Segment: "And that is why you should never put pineapple on pizza because it ruins the structural integrity of the crust."
  Evaluation: { "score": 4, "reason": "Clear point, but low stakes and not a strong enough hook to stop a scroll." }
- Segment: "I discovered a secret loophole in the tax code that saves me $10k a year, and almost nobody knows about it."
  Evaluation: { "score": 9.5, "reason": "Perfect curiosity gap. High value, immediate benefit, and creates urgency." }
- Segment: "So then I just looked at him and I was like, 'No way', and he just laughed."
  Evaluation: { "score": 2, "reason": "Too much context missing. Low information density and no clear hook." }

Evaluate this segment:
"${text}"

Return ONLY JSON:
{
  "score": number,
  "reason": "..."
}
`;

    const response = await this.generate(prompt);
    return this.safeParse(response);
  }

  async batchEvaluateSegments(segments: Segment[]): Promise<BatchSegmentEvaluation[]> {
    const results: (BatchSegmentEvaluation | null)[] = new Array(segments.length).fill(null);
    const uncached: { segment: Segment; index: number }[] = [];

    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (!seg) continue;
      const key = seg.text.slice(0, 200);
      const hit = this.cache.get(key);
      if (hit) {
        results[i] = { id: i + 1, score: hit.score, reason: hit.reason };
      } else {
        uncached.push({ segment: seg, index: i });
      }
    }

    if (uncached.length > 0) {
      const promptSegments = uncached
        .map(({ segment }, bi) => {
          const visualCues = segment.visual_cues;
          const visualStr = visualCues
            ? ` | Visuals: ${visualCues.scene_changes} cuts, ${visualCues.tags.join(', ')}, ${visualCues.dominant_emotion}`
            : '';
          return `${bi + 1}. ${segment.text.slice(0, 200)}${visualStr}`;
        })
        .join("\n");

      const prompt = `
You are a World-Class Viral Content Strategist and Growth Expert. Your goal is to identify "Golden Nuggets"—segments of video that have the highest probability of going viral on TikTok, Reels, and YouTube Shorts.

VIRAL CRITERIA:
1. THE HOOK: Does it start with a curiosity gap or bold claim?
2. INFORMATION DENSITY: Is the value delivered quickly?
3. EMOTIONAL PEAK: Is there a strong payoff or emotional spike?
4. SHAREABILITY: Is it shocking, helpful, or highly relatable?

FEW-SHOT EXAMPLES:
- "I found a secret loophole that saves $10k/year" -> Score: 9.5 (High curiosity/value)
- "Pineapple on pizza ruins the crust" -> Score: 4.0 (Low stakes/hook)
- "So then I looked at him and he laughed" -> Score: 2.0 (Low density/no hook)

Evaluate the following segments (text and visual context provided):

${promptSegments}

Return ONLY a JSON array:
[
  { "id": 1, "score": number, "reason": "..." }
]
`;

      const response = await this.generate(prompt);
      const batchResults = this.safeParseBatch(response, uncached.length);

      for (let bi = 0; bi < uncached.length; bi++) {
        const entry = uncached[bi];
        if (!entry) continue;
        const { segment, index } = entry;
        const key = segment.text.slice(0, 200);
        const evaluation = batchResults.find((r) => r.id === bi + 1) ?? { id: bi + 1, score: 5, reason: "fallback" };
        this.cache.set(key, { score: evaluation.score, reason: evaluation.reason });
        results[index] = { id: index + 1, score: evaluation.score, reason: evaluation.reason };
      }
    }

    return results.map((r, i) => r ?? { id: i + 1, score: 5, reason: "fallback" });
  }
}
