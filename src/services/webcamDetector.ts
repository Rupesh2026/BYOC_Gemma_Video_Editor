import { exec } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { WebcamRegion } from '../core/types.js';

const execPromise = promisify(exec);

// Skin tone target in YUV (8-bit): Cb≈110, Cr≈150. Score = Euclidean distance from this center.
// Threshold of 25 accepts corners where chroma is skin-like (faces, warm skin tones).
const SKIN_U_CENTER = 110;
const SKIN_V_CENTER = 150;
const SKIN_THRESHOLD = 25;

export class WebcamDetector {
  async detect(videoPath: string): Promise<WebcamRegion | null> {
    let width: number;
    let height: number;
    let duration: number;

    try {
      const { stdout } = await execPromise(
        `ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=p=0 "${videoPath}"`,
      );
      const parts = stdout.trim().split(',');
      width = parseInt(parts[0] ?? '0', 10);
      height = parseInt(parts[1] ?? '0', 10);
    } catch {
      return null;
    }

    if (!width || !height || width <= 0 || height <= 0) return null;

    try {
      const { stdout: durOut } = await execPromise(
        `ffprobe -v error -show_entries format=duration -of csv=p=0 "${videoPath}"`,
      );
      duration = parseFloat(durOut.trim()) || 60;
    } catch {
      duration = 60;
    }

    const tmpFrame = path.join(os.tmpdir(), `wcam_detect_${Date.now()}.png`);
    const sampleTime = duration * 0.3;

    try {
      await execPromise(`ffmpeg -ss ${sampleTime} -i "${videoPath}" -frames:v 1 "${tmpFrame}" -y`);
    } catch {
      return null;
    }

    const cw = Math.floor(width / 4);
    const ch = Math.floor(height / 4);

    const corners: Array<{ corner: WebcamRegion['corner']; x: number; y: number }> = [
      { corner: 'tl', x: 0, y: 0 },
      { corner: 'tr', x: width - cw, y: 0 },
      { corner: 'bl', x: 0, y: height - ch },
      { corner: 'br', x: width - cw, y: height - ch },
    ];

    try {
      const scores = await Promise.all(
        corners.map(async ({ corner, x, y }) => {
          try {
            const { stderr } = await execPromise(
              `ffmpeg -i "${tmpFrame}" -vf "crop=${cw}:${ch}:${x}:${y},signalstats=stat=yuv" -f null -`,
            );
            const uMatch = stderr.match(/UAVG:([\d.]+)/);
            const vMatch = stderr.match(/VAVG:([\d.]+)/);
            if (!uMatch || !vMatch) return { corner, x, y, score: Infinity };
            const u = parseFloat(uMatch[1]!);
            const v = parseFloat(vMatch[1]!);
            const score = Math.sqrt((u - SKIN_U_CENTER) ** 2 + (v - SKIN_V_CENTER) ** 2);
            return { corner, x, y, score };
          } catch {
            return { corner, x, y, score: Infinity };
          }
        }),
      );

      const best = scores.reduce((a, b) => (a.score < b.score ? a : b));

      if (best.score < SKIN_THRESHOLD) {
        console.log(`[WebcamDetector] Detected webcam at corner=${best.corner} score=${best.score.toFixed(1)}`);
        return { x: best.x, y: best.y, width: cw, height: ch, corner: best.corner };
      }

      console.log(`[WebcamDetector] No webcam corner detected (best score=${best.score.toFixed(1)}, threshold=${SKIN_THRESHOLD})`);
      return null;
    } finally {
      try { fs.unlinkSync(tmpFrame); } catch {}
    }
  }
}
