import { SystemProfile } from '../core/types';
import { exec, execSync } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import fs from 'fs';

const execPromise = promisify(exec);

export class Renderer {
  /**
   * Pre-flight check to ensure FFmpeg is installed.
   * Throws an error if FFmpeg is not found in the system PATH.
   */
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

  private async probeNvenc(): Promise<boolean> {
    try {
      await execPromise('ffmpeg -f lavfi -i nullsrc=s=64x64 -t 0.1 -c:v h264_nvenc -f null -');
      return true;
    } catch {
      return false;
    }
  }

  async process(videoPath: string, clipId: string, hardware: SystemProfile | undefined, startTime: number, durationSeconds: number, outputDir = 'output', assPath?: string): Promise<string> {
    console.log(`Rendering clip ${clipId} from ${startTime}s with duration ${durationSeconds}s...`);

    // 0. Pre-flight check
    this.checkFFmpegInstalled();

    // 1. Encoder Selection with runtime NVENC probe
    let encoder = (hardware?.gpu === 'NVENC') ? 'h264_nvenc' : 'libx264';
    if (encoder === 'h264_nvenc') {
      const nvencAvailable = await this.probeNvenc();
      if (!nvencAvailable) {
        console.warn('NVENC detected but nvcuda.dll unavailable — falling back to libx264');
        encoder = 'libx264';
      }
    }
    console.log(`Using encoder: ${encoder}`);

    // 2. Define paths
    fs.mkdirSync(outputDir, { recursive: true });
    const outputPath = path.join(outputDir, `${clipId}_output.mp4`);
    const vfFlag = assPath ? ` -vf "ass=${assPath.replace(/\\/g, '/')}"` : '';

    // 3. FFmpeg Command: cut segment with dynamic duration
    const command = `ffmpeg -ss ${startTime} -i "${videoPath}" -t ${durationSeconds}${vfFlag} -c:v ${encoder} -preset ultrafast -c:a copy "${outputPath}" -y`;

    const maxRetries = 2;
    let lastError: any;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        if (attempt > 0) {
          console.log(`Retry attempt ${attempt}/${maxRetries} for clip ${clipId}...`);
        }

        // Re-generate command in case encoder changed during retry
        const currentCommand = `ffmpeg -ss ${startTime} -i "${videoPath}" -t ${durationSeconds}${vfFlag} -c:v ${encoder} -preset ultrafast -c:a copy "${outputPath}" -y`;
        console.log(`Executing: ${currentCommand}`);
        await execPromise(currentCommand);
        return outputPath;
      } catch (error: any) {
        lastError = error;
        console.error(`FFmpeg attempt ${attempt} failed: ${error.message}`);

        // If the error is specifically an encoder failure, try fallback immediately
        if (encoder === 'h264_nvenc' && (error.message.includes('Unknown encoder') || error.message.includes('NVENC'))) {
          console.warn('NVENC failed during execution — falling back to libx264 for this clip');
          encoder = 'libx264';
        }
      }
    }

    throw new Error(`Rendering failed after ${maxRetries} retries: ${lastError.message}`);
  }
}
