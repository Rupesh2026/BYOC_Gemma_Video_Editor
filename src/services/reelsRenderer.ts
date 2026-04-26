import { exec, execSync } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import fs from 'fs';
import { SystemProfile, SourceType, WebcamRegion } from '../core/types.js';

const execPromise = promisify(exec);

interface RenderOptions {
  videoPath: string;
  startTime: number;
  duration: number;
  clipId: string;
  hardware?: SystemProfile;
  outputDir: string;
  assPath?: string;
  sourceType?: SourceType;
  webcamRegion?: WebcamRegion | null;
}

export class ReelsRenderer {
  private checkFFmpegInstalled(): void {
    try {
      execSync('ffmpeg -version', { stdio: 'ignore' });
    } catch {
      throw new Error('FFmpeg not found. Install FFmpeg and ensure it is in your system PATH.');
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

  private buildFilterComplex(
    sourceType: SourceType,
    webcamRegion: WebcamRegion | null | undefined,
    assPath: string | undefined,
  ): string {
    // Escape Windows drive-letter colon for FFmpeg filter_complex (C: → C\:)
    const assFilter = assPath
      ? `,ass=${assPath.replace(/\\/g, '/').replace(/^([A-Za-z]):/, '$1\\:').replace(/ /g, '\\ ')}`
      : '';

    if (sourceType === 'screen') {
      if (webcamRegion) {
        const { x, y, width, height } = webcamRegion;
        // Top half (960px): screen at full 1080px width, black box over cam region, centered vertically
        // Bottom half (960px): presenter webcam fills the slot
        return [
          `[0:v]split=2[screen_src][cam_src]`,
          `[screen_src]drawbox=x=${x}:y=${y}:w=${width}:h=${height}:color=black:t=fill,scale=1080:-2,pad=1080:960:0:(960-ih)/2[screen_half]`,
          `[cam_src]crop=${width}:${height}:${x}:${y},scale=-2:960,crop=1080:960:(iw-1080)/2:0[cam_half]`,
          `[screen_half][cam_half]vstack=inputs=2${assFilter}[vout]`,
        ].join(';');
      }
      // Screen, no webcam: scale to full 1080px width, black bars top/bottom to fill 1920
      return `[0:v]scale=1080:-2,pad=1080:1920:0:(1920-ih)/2:black${assFilter}[vout]`;
    }

    // Camera/talking-head: scale to full 1080px width, black bars top/bottom
    return `[0:v]scale=1080:-2,pad=1080:1920:0:(1920-ih)/2:black${assFilter}[vout]`;
  }

  async process(options: RenderOptions): Promise<string> {
    const {
      videoPath,
      startTime,
      duration,
      clipId,
      hardware,
      outputDir,
      assPath,
      sourceType = 'camera',
      webcamRegion,
    } = options;

    this.checkFFmpegInstalled();

    let encoder = hardware?.gpu === 'NVENC' ? 'h264_nvenc' : 'libx264';
    if (encoder === 'h264_nvenc') {
      const nvencAvailable = await this.probeNvenc();
      if (!nvencAvailable) {
        console.warn('[ReelsRenderer] NVENC unavailable — falling back to libx264');
        encoder = 'libx264';
      }
    }
    console.log(`[ReelsRenderer] Using encoder: ${encoder}`);

    fs.mkdirSync(outputDir, { recursive: true });
    const outputPath = path.join(outputDir, `${clipId}_reels_output.mp4`);
    const filterComplex = this.buildFilterComplex(sourceType, webcamRegion, assPath);

    const maxRetries = 2;
    let lastError: unknown;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        if (attempt > 0) {
          console.log(`[ReelsRenderer] Retry ${attempt}/${maxRetries} for ${clipId}`);
        }
        const command = `ffmpeg -ss ${startTime} -i "${videoPath}" -t ${duration} -filter_complex "${filterComplex}" -map "[vout]" -map 0:a -c:v ${encoder} -preset ultrafast -c:a copy "${outputPath}" -y`;
        console.log(`[ReelsRenderer] Rendering ${clipId} (${sourceType}, webcam=${webcamRegion ? webcamRegion.corner : 'none'})`);
        await execPromise(command);
        return outputPath;
      } catch (error: any) {
        lastError = error;
        console.error(`[ReelsRenderer] Attempt ${attempt} failed: ${error.message}`);
        if (
          encoder === 'h264_nvenc' &&
          (error.message.includes('Unknown encoder') || error.message.includes('NVENC'))
        ) {
          console.warn('[ReelsRenderer] NVENC failed mid-execution — falling back to libx264');
          encoder = 'libx264';
        }
      }
    }

    throw new Error(
      `[ReelsRenderer] Failed after ${maxRetries} retries: ${(lastError as any)?.message}`,
    );
  }
}
