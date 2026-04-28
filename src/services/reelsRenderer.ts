import { execSync, spawn } from 'child_process';
import path from 'path';
import fs from 'fs';
import { SystemProfile, SourceType, WebcamRegion } from '../core/types.js';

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

  private runFFmpeg(args: string[], label: string): Promise<void> {
    return new Promise((resolve, reject) => {
      console.log(`[ReelsRenderer] ffmpeg ${args.join(' ')}`);
      const proc = spawn('ffmpeg', args);
      let stderr = '';
      proc.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
      proc.on('error', reject);
      proc.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`ffmpeg (${label}) exited with code ${code}: ${stderr.slice(-500)}`));
      });
    });
  }

  // Build the filter_complex string. With spawn (no shell), only FFmpeg filter-level
  // escaping is needed: colon in Windows drive letter must be \: for libavfilter.
  private buildFilterComplex(
    sourceType: SourceType,
    webcamRegion: WebcamRegion | null | undefined,
    assPath: string | undefined,
  ): string {
    const assFilter = assPath
      ? `,ass=${path.relative(process.cwd(), assPath).replace(/\\/g, '/')}`
      : '';

    if (sourceType === 'screen') {
      if (webcamRegion) {
        const { x, y, width, height } = webcamRegion;
        return [
          `[0:v]split=2[screen_src][cam_src]`,
          `[screen_src]drawbox=x=${x}:y=${y}:w=${width}:h=${height}:color=black:t=fill,scale=1080:-2,pad=1080:960:0:(960-ih)/2[screen_half]`,
          `[cam_src]crop=${width}:${height}:${x}:${y},scale=-2:960,crop=1080:960:(iw-1080)/2:0[cam_half]`,
          `[screen_half][cam_half]vstack=inputs=2${assFilter}[vout]`,
        ].join(';');
      }
      return `[0:v]scale=1080:-2,pad=1080:1920:0:(1920-ih)/2:black${assFilter}[vout]`;
    }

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

    const buildArgs = (enc: string): string[] => [
      '-ss', String(startTime),
      '-i', videoPath,
      '-t', String(duration),
      '-filter_complex', this.buildFilterComplex(sourceType, webcamRegion, assPath),
      '-map', '[vout]',
      '-map', '0:a?',
      '-c:v', enc,
      '-preset', 'ultrafast',
      '-c:a', 'copy',
      '-avoid_negative_ts', 'make_zero',
      outputPath,
      '-y',
    ];

    const maxRetries = 2;
    let lastError: Error | undefined;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (attempt > 0) {
        console.log(`[ReelsRenderer] Retry ${attempt}/${maxRetries} for ${clipId}`);
      }
      try {
        console.log(`[ReelsRenderer] Rendering ${clipId} (${sourceType}, webcam=${webcamRegion ? webcamRegion.corner : 'none'})`);
        await this.runFFmpeg(buildArgs(encoder), clipId);
        return outputPath;
      } catch (error: any) {
        lastError = error;
        console.error(`[ReelsRenderer] Attempt ${attempt} failed: ${error.message}`);
        if (encoder === 'h264_nvenc') {
          console.warn('[ReelsRenderer] NVENC failed — falling back to libx264');
          encoder = 'libx264';
        }
      }
    }

    throw new Error(`[ReelsRenderer] Failed after ${maxRetries} retries: ${lastError!.message}`);
  }
}
