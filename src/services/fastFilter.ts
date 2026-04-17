import { EnergyWindow } from './audioAnalyzer';
import { Segment } from './segmenter';

const TOP_N = 30;
const KEYWORDS = [
  'mistake',
  'secret',
  'how',
  'why',
  'crazy',
  'never',
  'shocking',
  'unexpected',
  'million',
  'billion',
];

function clamp(value: number, min = 0, max = 1): number {
  return Math.max(min, Math.min(max, value));
}

function round(value: number): number {
  return parseFloat(value.toFixed(3));
}

export class FastFilter {
  filterSegments(segments: Segment[], energyMap: EnergyWindow[]): Segment[] {
    return segments
      .map((segment) => ({
        segment,
        energy: segment.energy ?? this.getEnergy(segment, energyMap),
        keyword: this.hasKeyword(segment.text) ? 1 : 0,
        length: this.lengthScore(segment.duration),
      }))
      .filter((entry) => !(entry.energy < 0.2 && entry.keyword === 0))
      .map((entry) => ({
        ...entry,
        score: round((entry.energy * 0.5) + (entry.keyword * 0.3) + (entry.length * 0.2)),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, TOP_N)
      .map((entry) => entry.segment);
  }

  private hasKeyword(text: string): boolean {
    const normalized = text.toLowerCase();
    return KEYWORDS.some((keyword) => normalized.includes(keyword));
  }

  private lengthScore(duration: number): number {
    if (duration >= 20 && duration <= 90) {
      return 1;
    }

    if ((duration >= 10 && duration < 20) || (duration > 90 && duration <= 150)) {
      return 0.6;
    }

    return 0.2;
  }

  private getEnergy(segment: { start: number; end: number }, energyMap: EnergyWindow[]): number {
    const overlapping = energyMap.filter(
      (window) => window.start < segment.end && window.end > segment.start,
    );

    if (overlapping.length === 0) {
      return 0;
    }

    let weightedEnergy = 0;
    let totalWeight = 0;

    for (const window of overlapping) {
      const overlapStart = Math.max(window.start, segment.start);
      const overlapEnd = Math.min(window.end, segment.end);
      const weight = overlapEnd - overlapStart;

      weightedEnergy += window.energy * weight;
      totalWeight += weight;
    }

    if (totalWeight <= 0) {
      return 0;
    }

    return round(clamp(weightedEnergy / totalWeight));
  }
}
