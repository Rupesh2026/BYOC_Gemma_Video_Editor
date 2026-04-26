import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { TranscriptSegment } from './transcriptionService.js';
import { Clip } from './clipPlanner.js';
import { FillerDetector } from './fillerDetector.js';
import { SilenceDetector } from './silenceDetector.js';
import { EditListBuilder } from './editListBuilder.js';
import { TimeInterval } from './fillerDetector.js';

export class AudioCleanupService {
  private readonly fillerDetector = new FillerDetector();
  private readonly silenceDetector = new SilenceDetector();
  private readonly editListBuilder = new EditListBuilder();

  async cleanClip(
    clipPath: string,
    transcript: TranscriptSegment[],
    clip: Clip,
    outputPath: string,
  ): Promise<string> {
    const [fillerIntervals, silenceIntervals] = await Promise.all([
      Promise.resolve(this.fillerDetector.detectFillers(transcript, clip)),
      this.silenceDetector.detectSilences(clipPath, clip.duration),
    ]);

    const keepList = this.editListBuilder.buildKeepList(
      [...fillerIntervals, ...silenceIntervals],
      clip.duration,
    );

    const isFullClip =
      keepList.length === 1 &&
      keepList[0]!.start <= 0.05 &&
      keepList[0]!.end >= clip.duration - 0.1;

    if (isFullClip) {
      fs.copyFileSync(clipPath, outputPath);
      console.log(`[AudioCleanup] No cuts → ${path.basename(outputPath)}`);
      return outputPath;
    }

    await this.applyKeepList(clipPath, keepList, outputPath);
    const removed = clip.duration - keepList.reduce((s, seg) => s + (seg.end - seg.start), 0);
    console.log(
      `[AudioCleanup] -${removed.toFixed(2)}s (${fillerIntervals.length} fillers, ${silenceIntervals.length} silences) → ${path.basename(outputPath)}`,
    );
    return outputPath;
  }

  private applyKeepList(inputPath: string, keepList: TimeInterval[], outputPath: string): Promise<void> {
    const filterParts: string[] = [];
    const concatInputs: string[] = [];

    for (let i = 0; i < keepList.length; i++) {
      const seg = keepList[i]!;
      filterParts.push(
        `[0:v]trim=start=${seg.start}:end=${seg.end},setpts=PTS-STARTPTS[v${i}]`,
        `[0:a]atrim=start=${seg.start}:end=${seg.end},asetpts=PTS-STARTPTS[a${i}]`,
      );
      concatInputs.push(`[v${i}]`, `[a${i}]`);
    }

    const n = keepList.length;
    filterParts.push(`${concatInputs.join('')}concat=n=${n}:v=1:a=1[outv][outa]`);

    const args = [
      '-i', inputPath,
      '-filter_complex', filterParts.join(';'),
      '-map', '[outv]',
      '-map', '[outa]',
      '-c:v', 'libx264',
      '-preset', 'ultrafast',
      '-crf', '28',
      outputPath,
      '-y',
    ];

    return new Promise((resolve, reject) => {
      const proc = spawn('ffmpeg', args);
      let stderr = '';
      proc.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
      proc.on('error', reject);
      proc.on('close', (code) => {
        if (code === 0) {
          resolve();
        } else {
          reject(new Error(`AudioCleanup ffmpeg exited ${code}: ${stderr.slice(-500)}`));
        }
      });
    });
  }
}
