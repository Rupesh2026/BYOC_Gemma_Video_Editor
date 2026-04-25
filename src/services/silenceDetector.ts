import { spawn } from 'child_process';
import { TimeInterval } from './fillerDetector.js';

const NOISE_THRESHOLD_DB = '-35dB';
const MIN_SILENCE_S = 0.4;

export class SilenceDetector {
  async detectSilences(clipPath: string, clipDuration: number): Promise<TimeInterval[]> {
    const stderr = await this.runFFmpegSilenceDetect(clipPath);
    return this.parseStderr(stderr, clipDuration);
  }

  private runFFmpegSilenceDetect(clipPath: string): Promise<string> {
    return new Promise((resolve) => {
      let stderr = '';
      const proc = spawn('ffmpeg', [
        '-i', clipPath,
        '-af', `silencedetect=noise=${NOISE_THRESHOLD_DB}:d=${MIN_SILENCE_S}`,
        '-f', 'null', '-',
      ]);

      proc.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
      // Resolve regardless of exit code — we only need stderr
      proc.on('close', () => resolve(stderr));
      proc.on('error', () => resolve(stderr));
    });
  }

  private parseStderr(stderr: string, clipDuration: number): TimeInterval[] {
    const intervals: TimeInterval[] = [];
    let currentStart: number | null = null;

    for (const line of stderr.split('\n')) {
      const startMatch = line.match(/silence_start:\s*([\d.]+)/);
      const endMatch = line.match(/silence_end:\s*([\d.]+)/);

      if (startMatch) {
        currentStart = parseFloat(startMatch[1]!);
      }
      if (endMatch && currentStart !== null) {
        intervals.push({
          start: Math.max(0, currentStart),
          end: Math.min(clipDuration, parseFloat(endMatch[1]!)),
        });
        currentStart = null;
      }
    }

    // Silence that runs to end of clip
    if (currentStart !== null) {
      intervals.push({ start: Math.max(0, currentStart), end: clipDuration });
    }

    return intervals;
  }
}
