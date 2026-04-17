import fs from 'fs';
import path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';
import pLimit from 'p-limit';
import { Segment } from './segmenter.js';

const execAsync = promisify(exec);

export interface VisualMap {
  scene_changes: number[];
  frames: Record<string, string>; // path to extracted frame
}

export class VisualSieveService {
  constructor(private readonly tempDir = 'temp') {}

  /**
   * Detects scene changes using FFmpeg's scdet filter.
   * Returns a list of timestamps where a scene change occurred.
   */
  async detectSceneChanges(videoPath: string): Promise<number[]> {
    console.log('VisualSieve: detecting scene changes...');

    // scdet threshold=10 is a good balance between sensitivity and noise
    const cmd = `ffmpeg -i "${videoPath}" -filter:v "scdet=threshold=10" -f null -`;

    try {
      const { stderr } = await execAsync(cmd);
      const timestamps: number[] = [];

      // FFmpeg scdet filter outputs: lavfi.scd.time: 12.450000
      const regex = /lavfi\.scd\.time:\s*(\d+\.?\d*)/g;
      let match;
      while ((match = regex.exec(stderr)) !== null) {
        timestamps.push(parseFloat(match[1] ?? '0'));
      }

      console.log(`VisualSieve: detected ${timestamps.length} scene changes.`);
      return timestamps;
    } catch (error) {
      console.error(`VisualSieve: scene detection failed: ${error}`);
      return [];
    }
  }

  /**
   * Extracts frames based on segment boundaries and detected scene changes.
   */
  async extractFrames(videoPath: string, segments: Segment[], sceneChanges: number[], jobId: string): Promise<Record<string, string>> {
    const frameDir = path.join(this.tempDir, jobId, 'frames');
    fs.mkdirSync(frameDir, { recursive: true });

    const frames: Record<string, string> = {};

    for (const seg of segments) {
      // 1. Sample fixed points: Start, Middle, End
      const samplePoints = [
        { label: 'start', time: seg.start },
        { label: 'mid', time: seg.start + seg.duration / 2 },
        { label: 'end', time: seg.end }
      ];

      // 2. Add any scene changes that happened within this segment
      const localChanges = sceneChanges.filter(t => t >= seg.start && t <= seg.end);
      localChanges.forEach((t, i) => {
        samplePoints.push({ label: `change_${i}`, time: t });
      });

      const limit = pLimit(4);
      await Promise.all(samplePoints.map(point =>
        limit(async () => {
          const fileName = `seg${seg.index}_${point.label}.jpg`;
          const filePath = path.join(frameDir, fileName);
          const cmd = `ffmpeg -ss ${point.time} -i "${videoPath}" -frames:v 1 -q:v 2 "${filePath}" -y`;
          try {
            await execAsync(cmd);
            frames[`${seg.index}_${point.label}`] = filePath;
          } catch (e) {
            console.warn(`VisualSieve: failed to extract frame ${fileName}`);
          }
        })
      ));
    }

    return frames;
  }

  /**
   * Maps scene change timestamps to segments to count changes per segment.
   */
  getSceneChangeCount(segment: Segment, sceneChanges: number[]): number {
    return sceneChanges.filter(t => t >= segment.start && t <= segment.end).length;
  }
}
