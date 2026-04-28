import { SystemProfile } from '../core/types';
import { execSync, spawn } from 'child_process';
import path from 'path';
import fs from 'fs';

export class Renderer {
  private checkFFmpegInstalled(): void {
    try {
      execSync('ffmpeg -version', { stdio: 'ignore' });
    } catch (error) {
      const os = process.platform;
      let guide = 'Visit https://ffmpeg.org/download.html to install FFmpeg.';

      if (os === 'win32') {
        guide = 'Install FFmpeg via winget: `winget install ffmpeg` or download from gyan.dev. Ensure the bin folder is in your system PATH.';
      } else if (os === 'darwin') {
        guide = 'Install FFmpeg via Homebrew: `brew install ffmpeg`.';
      } else {
        guide = 'Install FFmpeg via your package manager (e.g., `sudo apt install ffmpeg`).';
      }

      throw new Error(`FFmpeg not found. Video rendering is disabled.\n${guide}`);
    }
  }

  private probeNvenc(): Promise<boolean> {
    return new Promise((resolve) => {
      const proc = spawn('ffmpeg', [
        '-f', 'lavfi', '-i', 'nullsrc=s=64x64:d=1',
        '-c:v', 'h264_nvenc', '-f', 'null', '-',
      ]);
      proc.on('close', (code) => resolve(code === 0));
      proc.on('error', () => resolve(false));
    });
  }

  private runFFmpeg(args: string[]): Promise<void> {
    return new Promise((resolve, reject) => {
      console.log(`Executing: ffmpeg ${args.join(' ')}`);
      const proc = spawn('ffmpeg', args);
      let stderr = '';
      proc.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
      proc.on('error', reject);
      proc.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`ffmpeg exited with code ${code}: ${stderr.slice(-500)}`));
      });
    });
  }

  async process(
    videoPath: string,
    clipId: string,
    hardware: SystemProfile | undefined,
    startTime: number,
    durationSeconds: number,
    outputDir = 'output',
    assPath?: string,
  ): Promise<string> {
    console.log(`Rendering clip ${clipId} from ${startTime}s with duration ${durationSeconds}s...`);

    this.checkFFmpegInstalled();

    let encoder = (hardware?.gpu === 'NVENC') ? 'h264_nvenc' : 'libx264';
    if (encoder === 'h264_nvenc') {
      const nvencAvailable = await this.probeNvenc();
      if (!nvencAvailable) {
        console.warn('NVENC detected but nvcuda.dll unavailable — falling back to libx264');
        encoder = 'libx264';
      }
    }
    console.log(`Using encoder: ${encoder}`);

    fs.mkdirSync(outputDir, { recursive: true });
    const outputPath = path.join(outputDir, `${clipId}_output.mp4`);

    // For FFmpeg's libavfilter, colon in Windows drive letter must be escaped as \:
    // spawn passes args directly (no shell), so only FFmpeg filter-level escaping is needed.
    const buildArgs = (enc: string): string[] => {
      const args: string[] = [
        '-ss', String(startTime),
        '-i', videoPath,
        '-t', String(durationSeconds),
      ];

      if (assPath) {
        const filterPath = path.relative(process.cwd(), assPath).replace(/\\/g, '/');
        args.push('-vf', `ass=${filterPath}`);
      }

      args.push(
        '-c:v', enc,
        '-preset', 'ultrafast',
        '-c:a', 'copy',
        '-avoid_negative_ts', 'make_zero',
        outputPath,
        '-y',
      );
      return args;
    };

    const maxRetries = 2;
    let lastError: Error | undefined;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (attempt > 0) {
        console.log(`Retry attempt ${attempt}/${maxRetries} for clip ${clipId}...`);
      }
      try {
        await this.runFFmpeg(buildArgs(encoder));
        return outputPath;
      } catch (error: any) {
        lastError = error;
        console.error(`FFmpeg attempt ${attempt} failed: ${error.message}`);
        if (encoder === 'h264_nvenc') {
          console.warn('NVENC failed — falling back to libx264');
          encoder = 'libx264';
        }
      }
    }

    throw new Error(`Rendering failed after ${maxRetries} retries: ${lastError!.message}`);
  }
}
