import { TimeInterval } from './fillerDetector.js';

const TAIL_PAD_S = 0.1;   // keep 100ms after speech ends before next cut
const MIN_SEGMENT_S = 0.3; // drop keep segments shorter than this

export class EditListBuilder {
  buildKeepList(cutIntervals: TimeInterval[], totalDuration: number): TimeInterval[] {
    if (cutIntervals.length === 0) {
      return [{ start: 0, end: totalDuration }];
    }

    const sorted = [...cutIntervals].sort((a, b) => a.start - b.start);
    const merged: TimeInterval[] = [{ ...sorted[0]! }];

    for (let i = 1; i < sorted.length; i++) {
      const cur = sorted[i]!;
      const prev = merged[merged.length - 1]!;
      if (cur.start <= prev.end) {
        prev.end = Math.max(prev.end, cur.end);
      } else {
        merged.push({ ...cur });
      }
    }

    const keep: TimeInterval[] = [];
    let cursor = 0;

    for (const cut of merged) {
      const keepEnd = Math.max(cursor, cut.start - TAIL_PAD_S);
      if (keepEnd > cursor + MIN_SEGMENT_S) {
        keep.push({ start: cursor, end: keepEnd });
      }
      cursor = cut.end;
    }

    if (totalDuration - cursor > MIN_SEGMENT_S) {
      keep.push({ start: cursor, end: totalDuration });
    }

    return keep;
  }
}
