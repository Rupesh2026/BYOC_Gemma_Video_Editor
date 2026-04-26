import { TranscriptSegment } from './transcriptionService.js';
import { Clip } from './clipPlanner.js';

export interface TimeInterval {
  start: number;
  end: number;
}

const FILLER_WORDS = new Set(['um', 'umm', 'uh', 'ah', 'er', 'hmm', 'hm']);
const PAD_S = 0.05;

export class FillerDetector {
  detectFillers(transcript: TranscriptSegment[], clip: Clip): TimeInterval[] {
    const intervals: TimeInterval[] = [];

    for (const segment of transcript) {
      if (segment.end <= clip.start || segment.start >= clip.end) continue;
      if (!segment.words) continue;

      for (const w of segment.words) {
        const normalized = w.word.trim().toLowerCase().replace(/[^a-z]/g, '');
        if (!FILLER_WORDS.has(normalized)) continue;

        const relStart = w.start - clip.start;
        const relEnd = w.end - clip.start;
        if (relEnd <= 0 || relStart >= clip.duration) continue;

        intervals.push({
          start: Math.max(0, relStart - PAD_S),
          end: Math.min(clip.duration, relEnd + PAD_S),
        });
      }
    }

    return intervals;
  }
}
