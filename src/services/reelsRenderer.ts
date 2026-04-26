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

    if (sourceType === 'screen' && webcamRegion) {
      const { x, y, width, height } = webcamRegion;
      // Mask the original webcam region with black, then re-overlay it scaled + repositioned to bottom-right.
      // Blurred background uses sigma=30 so screen content text is unreadable there.
      return [
        `[0:v]split=3[fg][blur][wcam_src]`,
        `[blur]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,gblur=sigma=30[bg]`,
        `[fg]drawbox=x=${x}:y=${y}:w=${width}:h=${height}:color=black:t=fill,scale=1080:-2[main]`,
        `[wcam_src]crop=${width}:${height}:${x}:${y},scale=280:-2[cam]`,
        `[bg][main]overlay=(W-w)/2:(H-h)/2[base]`,
        `[base][cam]overlay=W-w-20:H-h-250${assFilter}[vout]`,
      ].join(';');
    }

    // Camera/default: blurred background fill + letterboxed content centered
    return [
      `[0:v]split=2[fg][blur]`,
      `[blur]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,gblur=sigma=25[bg]`,
      `[fg]scale=1080:-2[main]`,
      `[bg][main]overlay=(W-w)/2:(H-h)/2${assFilter}[vout]`,
    ].join(';');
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
