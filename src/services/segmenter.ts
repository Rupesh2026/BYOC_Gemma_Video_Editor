import fs from 'fs';
import { TranscriptSegment } from './transcriptionService.js';
import type { EnergyType } from './audioAnalyzer.js';

export type TranscriptEntry = TranscriptSegment;

export type SplitReason = 'silence' | 'duration' | 'end';

export interface VisualCues {
  scene_changes: number;
  tags: string[];
  dominant_emotion: string;
}

export interface Segment {
  index: number;
  start: number;
  end: number;
  duration: number;
  silenceGapBefore: number;
  splitReason: SplitReason;
  text: string;
  entries: TranscriptEntry[];
  energy?: number;
  energyType?: EnergyType;
  visual_cues?: VisualCues;
}

const TARGET_DURATION = 45;
const MAX_DURATION = 60;
const MIN_DURATION = 15;
const SILENCE_THRESHOLD = 0.3;

function isSentenceEnd(text: string): boolean {
  return /[.?!]['"]?\s*$/.test(text.trim());
}

function isSentenceStart(text: string): boolean {
  return /^['"]?[A-Z]/.test(text.trim());
}

export class Segmenter {
  split(transcript: TranscriptEntry[]): Segment[] {
    const raw = this.buildRaw(transcript);
    const merged = this.mergeShort(raw);
    return merged.map((segment, index) => ({ ...segment, index }));
  }

  private buildRaw(transcript: TranscriptEntry[]): Segment[] {
    const segments: Segment[] = [];
    let bucket: TranscriptEntry[] = [];
    let pendingGap = 0;
    let pendingReason: SplitReason = 'end';

    const flush = (reason: SplitReason, gapBefore: number) => {
      if (bucket.length === 0) return;

      const first = bucket[0]!;
      const last = bucket[bucket.length - 1]!;
      const text = bucket
        .map((entry) => entry.text.trim())
        .filter((entryText) => entryText.length > 0)
        .join(' ');

      segments.push({
        index: segments.length,
        start: first.start,
        end: last.end,
        duration: parseFloat((last.end - first.start).toFixed(3)),
        silenceGapBefore: parseFloat(gapBefore.toFixed(3)),
        splitReason: reason,
        text,
        entries: [...bucket],
      });

      bucket = [];
    };

    for (let i = 0; i < transcript.length; i++) {
      const entry = transcript[i]!;
      const prev = transcript[i - 1];
      const next = transcript[i + 1];
      const gap = prev ? entry.start - prev.end : 0;

      if (gap > SILENCE_THRESHOLD && bucket.length > 0) {
        const prevEndsSentence = isSentenceEnd(prev?.text ?? '');
        const nextStartsSentence = isSentenceStart(entry.text);

        if (prevEndsSentence || nextStartsSentence) {
          flush(pendingReason, pendingGap);
          pendingReason = 'silence';
          pendingGap = gap;
        }
      }

      bucket.push(entry);
      const bucketDuration = entry.end - bucket[0]!.start;

      if (bucketDuration >= MAX_DURATION) {
        const nextStartsSentence = next ? isSentenceStart(next.text) : true;
        if (nextStartsSentence || bucketDuration >= MAX_DURATION + 10) {
          flush(pendingReason, pendingGap);
          pendingReason = 'duration';
          pendingGap = 0;
        }
      } else if (bucketDuration >= TARGET_DURATION && isSentenceEnd(entry.text)) {
        flush(pendingReason, pendingGap);
        pendingReason = 'duration';
        pendingGap = 0;
      }
    }

    flush(pendingReason, pendingGap);

    if (segments[0]) {
      segments[0].splitReason = 'end';
    }

    return segments;
  }

  private mergeShort(segments: Segment[]): Segment[] {
    if (segments.length <= 1) {
      return segments;
    }

    let changed = true;
    let result = [...segments];

    while (changed) {
      changed = false;
      const next: Segment[] = [];

      for (let i = 0; i < result.length; i++) {
        const segment = result[i]!;

        if (segment.duration < MIN_DURATION && next.length > 0) {
          const previous = next[next.length - 1]!;
          next[next.length - 1] = this.mergeTwo(previous, segment);
          changed = true;
        } else if (segment.duration < MIN_DURATION && i + 1 < result.length) {
          const following = result[i + 1]!;
          next.push(this.mergeTwo(segment, following));
          i++;
          changed = true;
        } else {
          next.push(segment);
        }
      }

      result = next;
    }

    return result;
  }

  private mergeTwo(a: Segment, b: Segment): Segment {
    const text = `${a.text} ${b.text}`.replace(/\s{2,}/g, ' ').trim();

    return {
      index: a.index,
      start: a.start,
      end: b.end,
      duration: parseFloat((b.end - a.start).toFixed(3)),
      silenceGapBefore: a.silenceGapBefore,
      splitReason: a.splitReason,
      text,
      entries: [...a.entries, ...b.entries],
    };
  }

  splitAndSave(transcript: TranscriptEntry[], outputPath = 'output/segments.json'): Segment[] {
    const segments = this.split(transcript);
    fs.mkdirSync('output', { recursive: true });
    fs.writeFileSync(outputPath, JSON.stringify(segments, null, 2));
    console.log(`Segmenter: ${segments.length} segments saved to ${outputPath}`);

    for (const segment of segments) {
      const gapStr = segment.silenceGapBefore > 0 ? ` (gap: ${segment.silenceGapBefore}s)` : '';
      console.log(
        `  [${segment.index}] ${segment.start.toFixed(2)}s-${segment.end.toFixed(2)}s | ` +
        `${segment.duration}s | ${segment.splitReason}${gapStr}`
      );
    }

    return segments;
  }
}
