import { ScoredSegment } from './scorer';
import { WebcamRegion } from '../core/types.js';

export interface Clip {
  start: number;
  end: number;
  duration: number;
  assPath?: string;
  reelsAssPath?: string;
  webcamRegion?: WebcamRegion | null;
}

const TOP_K = 5;
const CONTEXT_SECONDS = 5;
const PAYOFF_SECONDS = 25;
const MERGE_GAP_SECONDS = 3;
const MIN_CLIP_DURATION = 45;
const MAX_CLIP_DURATION = 180;

interface CandidateClip {
  start: number;
  end: number;
}

function overlaps(a: CandidateClip, b: CandidateClip): boolean {
  return a.start < b.end && b.start < a.end;
}

export class ClipPlanner {
  planClips(scoredSegments: ScoredSegment[]): Clip[] {
    if (scoredSegments.length === 0) {
      return [];
    }

    const topSegments = [...scoredSegments]
      .sort((a, b) => b.score - a.score)
      .slice(0, TOP_K);

    const rawClips = topSegments.map((segment) => ({
      start: Math.max(0, segment.start - CONTEXT_SECONDS),
      end: segment.end + PAYOFF_SECONDS,
    }));

    const mergedClips = this.mergeClips(rawClips);
    const accepted: CandidateClip[] = [];

    for (const clip of mergedClips) {
      if (accepted.some((existing) => overlaps(existing, clip))) {
        continue;
      }

      accepted.push(clip);
    }

    return accepted
      .map((clip) => this.normalizeClip(clip))
      .filter((clip): clip is Clip => clip !== null);
  }

  private mergeClips(clips: CandidateClip[]): CandidateClip[] {
    if (clips.length === 0) {
      return [];
    }

    const sorted = [...clips].sort((a, b) => a.start - b.start);
    const merged: CandidateClip[] = [sorted[0]!];

    for (let i = 1; i < sorted.length; i++) {
      const current = sorted[i]!;
      const previous = merged[merged.length - 1]!;

      if (current.start <= previous.end + MERGE_GAP_SECONDS) {
        previous.end = Math.max(previous.end, current.end);
        continue;
      }

      merged.push({ ...current });
    }

    return merged;
  }

  private normalizeClip(clip: CandidateClip): Clip | null {
    const extendedEnd = Math.max(clip.end, clip.start + MIN_CLIP_DURATION);
    const trimmedEnd = Math.min(extendedEnd, clip.start + MAX_CLIP_DURATION);
    const duration = parseFloat((trimmedEnd - clip.start).toFixed(3));

    return {
      start: clip.start,
      end: trimmedEnd,
      duration,
    };
  }
}
