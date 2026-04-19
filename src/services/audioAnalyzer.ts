import fs from 'fs';
import path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

export type EnergyType = 'high_energy' | 'medium_energy' | 'low_energy' | 'silence';

// Per-frame data from astats
interface RawFrame {
  time: number;
  rmsDb: number;    // raw dB from astats
  peakDb: number;   // raw dB from astats
  energy: number;   // normalized 0–1
}

export interface EnergyWindow {
  start: number;
  end: number;
  energy: number;   // 0–1 normalized RMS
  type: EnergyType;
}

const WINDOW_SEC  = 0.5;   // aggregation window
const SAMPLE_RATE = 16000; // downsample target
const CHANNELS    = 1;     // mono

// ── Step 4: Normalize dB to 0–1 ─────────────────────────────────────────────
// -60 dB (near-silence) → 0.0,  0 dB (maximum) → 1.0
function normalizeDb(db: number): number {
  if (!isFinite(db) || isNaN(db)) return 0;
  return Math.max(0, Math.min(1, (db + 60) / 60));
}

// ── Step 5: Classify energy level ───────────────────────────────────────────
function classifyEnergy(energy: number): EnergyType {
  if (energy > 0.7) return 'high_energy';
  if (energy > 0.4) return 'medium_energy';
  if (energy > 0.2) return 'low_energy';
  return 'silence';
}

export class AudioAnalyzer {

  // ── Step 1: Extract audio from video ──────────────────────────────────────
  async extractAudio(videoPath: string, outputPath = 'temp/audio.wav'): Promise<string> {
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    const cmd = `ffmpeg -i "${videoPath}" -vn -acodec pcm_s16le -ar ${SAMPLE_RATE} -ac ${CHANNELS} "${outputPath}" -y`;
    console.log(`AudioAnalyzer: extracting audio → ${outputPath}`);
    await execAsync(cmd);
    return outputPath;
  }

  // ── Step 2: Run FFmpeg astats → write metadata to temp file ─────────────────
  // ametadata=print:file=<path> writes clean key=value lines without the
  // [filter @ addr] prefix that stderr output adds.
  private async runAstats(audioPath: string, tempOut = 'temp/astats_out.txt'): Promise<string> {
    await execAsync(
      `ffmpeg -i "${audioPath}" -af "astats=metadata=1:reset=1,ametadata=print:file=${tempOut}" -f null -`,
    );
    const raw = fs.readFileSync(tempOut, 'utf8');
    fs.unlinkSync(tempOut);
    return raw;
  }

  // ── Step 3: Parse astats file into RawFrame[] ─────────────────────────────
  // File lines look like:
  //   frame:0    pts:0       pts_time:0
  //   lavfi.astats.1.RMS_level=-23.58
  //   lavfi.astats.1.Peak_level=-6.25
  private parseAstats(raw: string): RawFrame[] {
    const frames: RawFrame[] = [];
    let time = -1;
    let rmsDb: number | null = null;
    let peakDb: number | null = null;

    const flush = () => {
      if (time >= 0 && rmsDb !== null) {
        frames.push({
          time,
          rmsDb,
          peakDb: peakDb ?? rmsDb,
          energy: normalizeDb(rmsDb),
        });
      }
      rmsDb  = null;
      peakDb = null;
    };

    for (const line of raw.split('\n')) {
      const timeMatch = line.match(/pts_time:(\S+)/);
      if (timeMatch) {
        flush();
        time = parseFloat(timeMatch[1]!);
        continue;
      }
      // Matches channel-1 keys: lavfi.astats.1.RMS_level
      const rmsMatch = line.match(/lavfi\.astats\.\w+\.RMS_level=(-?\S+)/);
      if (rmsMatch && rmsDb === null) {
        const val = parseFloat(rmsMatch[1]!);
        rmsDb = isFinite(val) ? val : -60;
        continue;
      }
      const peakMatch = line.match(/lavfi\.astats\.\w+\.Peak_level=(-?\S+)/);
      if (peakMatch && peakDb === null) {
        const val = parseFloat(peakMatch[1]!);
        peakDb = isFinite(val) ? val : -60;
      }
    }
    flush();

    return frames;
  }

  // ── Step 4+5: Aggregate frames into WINDOW_SEC buckets ────────────────────
  // energy value  = average RMS across the window (smooth display metric)
  // type          = classified from peak RMS (catches excited/loud moments)
  private buildWindows(frames: RawFrame[]): EnergyWindow[] {
    if (frames.length === 0) return [];

    const windows: EnergyWindow[] = [];
    let frameIdx = 0;
    let currentWindowStart = 0;

    while (frameIdx < frames.length) {
      const windowEnd = currentWindowStart + WINDOW_SEC;
      let sumEnergy = 0;
      let peakEnergy = 0;
      let count = 0;

      while (frameIdx < frames.length && (frames[frameIdx]?.time ?? Infinity) < windowEnd) {
        const f = frames[frameIdx];
        if (!f) {
          break;
        }
        sumEnergy += f.energy;
        if (f.energy > peakEnergy) peakEnergy = f.energy;
        count++;
        frameIdx++;
      }

      if (count > 0) {
        const avgEnergy = sumEnergy / count;
        windows.push({
          start:  parseFloat(currentWindowStart.toFixed(3)),
          end:    parseFloat(windowEnd.toFixed(3)),
          energy: parseFloat(avgEnergy.toFixed(3)),
          type:   classifyEnergy(peakEnergy),
        });
      }

      currentWindowStart = windowEnd;
    }

    return windows;
  }

  // ── Step 6: Merge consecutive same-type windows into segments ─────────────
  private groupSegments(windows: EnergyWindow[]): EnergyWindow[] {
    if (windows.length === 0) return [];

    const segments: EnergyWindow[] = [];
    let cur = { ...windows[0]! };
    let energySum = cur.energy;
    let count = 1;

    for (let i = 1; i < windows.length; i++) {
      const w = windows[i]!;
      if (w.type === cur.type) {
        cur.end = w.end;
        energySum += w.energy;
        count++;
        cur.energy = parseFloat((energySum / count).toFixed(3));
      } else {
        segments.push(cur);
        cur = { ...w };
        energySum = w.energy;
        count = 1;
      }
    }
    segments.push(cur);

    return segments;
  }

  // ── Full pipeline: frames → windows → grouped segments ────────────────────
  async analyze(audioPath: string): Promise<EnergyWindow[]> {
    const raw     = await this.runAstats(audioPath);
    const frames  = this.parseAstats(raw);
    const windows = this.buildWindows(frames);
    return this.groupSegments(windows);
  }

  // ── Combine: map energy onto a time-ranged segment ───────────────────────
  // Weighted average by overlap duration; dominant type by longest overlap.
  getEnergyForSegment(
    segment: { start: number; end: number },
    energyMap: EnergyWindow[],
  ): { energy: number; type: EnergyType } {
    const overlapping = energyMap.filter(
      w => w.start < segment.end && w.end > segment.start,
    );

    if (overlapping.length === 0) return { energy: 0, type: 'silence' };

    let weightedEnergy = 0;
    let totalWeight    = 0;
    const typeDuration: Record<EnergyType, number> = {
      high_energy: 0, medium_energy: 0, low_energy: 0, silence: 0,
    };

    for (const w of overlapping) {
      const overlapStart  = Math.max(w.start, segment.start);
      const overlapEnd    = Math.min(w.end,   segment.end);
      const weight        = overlapEnd - overlapStart;
      weightedEnergy     += w.energy * weight;
      totalWeight        += weight;
      typeDuration[w.type] += weight;
    }

    const energy = totalWeight > 0
      ? parseFloat((weightedEnergy / totalWeight).toFixed(3))
      : 0;

    const dominantType = (Object.entries(typeDuration) as [EnergyType, number][])
      .sort((a, b) => b[1] - a[1])[0]![0];

    return { energy, type: dominantType };
  }

  // ── Step 7: Save output ────────────────────────────────────────────────────
  async analyzeAndSave(
    videoPath:  string,
    audioPath   = 'temp/audio.wav',
    outputPath  = 'output/EnergyMap.json',
  ): Promise<EnergyWindow[]> {
    await this.extractAudio(videoPath, audioPath);

    console.log('AudioAnalyzer: running astats analysis...');
    const segments = await this.analyze(audioPath);

    fs.mkdirSync('output', { recursive: true });
    fs.writeFileSync(outputPath, JSON.stringify(segments, null, 2));

    const counts = { high_energy: 0, medium_energy: 0, low_energy: 0, silence: 0 };
    for (const s of segments) counts[s.type]++;
    console.log(`AudioAnalyzer: ${segments.length} segments → ${outputPath}`);
    console.log(`  high: ${counts.high_energy}  medium: ${counts.medium_energy}  low: ${counts.low_energy}  silence: ${counts.silence}`);

    return segments;
  }
}
