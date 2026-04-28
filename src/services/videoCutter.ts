import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { Clip } from './clipPlanner';

export class VideoCutter {
  async cutClip(videoPath: string, clip: Clip, index: number, outputDir: string): Promise<string> {
    const output = this.getAvailableOutputPath(outputDir, index);

    // Subtitles are burned into the final render (renderer.process); skip ass filter here.
    // -ss before -i = fast seek; -t after -i = output duration (avoids -to input-option EINVAL on Windows)
    const args = [
      '-ss', clip.start.toString(),
      '-i', videoPath,
      '-t', clip.duration.toString(),
      '-c:v', 'libx264',
      '-preset', 'ultrafast',
      '-crf', '28',
      '-c:a', 'copy',
      '-avoid_negative_ts', 'make_zero',
      '-y',
      output,
    ];

    return new Promise((resolve, reject) => {
      const ffmpeg = spawn('ffmpeg', args);
      let stderr = '';
      ffmpeg.stderr.on('data', (chunk) => { stderr += chunk.toString(); });

      ffmpeg.on('error', (error) => {
        reject(error);
      });

      ffmpeg.on('close', (code) => {
        if (code === 0) {
          resolve(output);
          return;
        }

        reject(new Error(`ffmpeg exited with code ${code}: ${stderr.slice(-400)}`));
      });
    });
  }

  private getAvailableOutputPath(outputDir: string, index: number): string {
    fs.mkdirSync(outputDir, { recursive: true });

    const basePath = path.join(outputDir, `clip_${index}`);
    const direct = `${basePath}.mp4`;

    if (!fs.existsSync(direct)) {
      return direct;
    }

    let suffix = 1;
    while (true) {
      const candidate = path.join(outputDir, `clip_${index}_${suffix}.mp4`);
      if (!fs.existsSync(candidate)) {
        return candidate;
      }
      suffix++;
    }
  }

  async cutClips(videoPath: string, clips: Clip[], outputDir: string): Promise<string[]> {
    const promises = clips.map((clip, i) => this.cutClip(videoPath, clip, i, outputDir));
    return Promise.all(promises);
  }
}
