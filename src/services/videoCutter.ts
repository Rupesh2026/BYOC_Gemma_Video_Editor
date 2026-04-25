import fs from 'fs';
import { spawn } from 'child_process';
import { Clip } from './clipPlanner';

export class VideoCutter {
  async cutClip(videoPath: string, clip: Clip, index: number, outputDir: string): Promise<string> {
    const output = this.getAvailableOutputPath(outputDir, index);

    const args = [
      '-ss', clip.start.toString(),
      '-to', clip.end.toString(),
      '-i', videoPath,
      ...(clip.assPath ? ['-vf', `ass=${clip.assPath.replace(/\\/g, '/')}`] : []),
      '-c:v', 'libx264',
      '-preset', 'ultrafast',
      '-crf', '28',
      output,
    ];

    return new Promise((resolve, reject) => {
      const ffmpeg = spawn('ffmpeg', args, { stdio: 'ignore' });

      ffmpeg.on('error', (error) => {
        reject(error);
      });

      ffmpeg.on('close', (code) => {
        if (code === 0) {
          resolve(output);
          return;
        }

        reject(new Error(`ffmpeg exited with code ${code}`));
      });
    });
  }

  private getAvailableOutputPath(outputDir: string, index: number): string {
    fs.mkdirSync(outputDir, { recursive: true });

    const basePath = `${outputDir}/clip_${index}`;
    const direct = `${basePath}.mp4`;

    if (!fs.existsSync(direct)) {
      return direct;
    }

    let suffix = 1;
    while (true) {
      const candidate = `${basePath}_${suffix}.mp4`;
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
