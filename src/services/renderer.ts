import { SystemProfile } from '../core/types';
import { execSync, spawn, spawnSync } from 'child_process';
import path from 'path';
import fs from 'fs';
import os from 'os';

// Priority order: NVENC (NVIDIA) → QSV (Intel) → AMF (AMD) → libx264 (CPU)
const ENCODER_CANDIDATES: Array<{ encoder: string; qualityFlags: string[] }> = [
  { encoder: 'h264_nvenc', qualityFlags: ['-preset', 'p4', '-cq', '23'] },
  { encoder: 'h264_qsv',   qualityFlags: ['-global_quality', '23'] },
  { encoder: 'h264_amf',   qualityFlags: ['-quality', 'speed', '-qp_i', '23', '-qp_p', '23'] },
  { encoder: 'libx264',    qualityFlags: ['-preset', 'fast', '-crf', '23'] },
];

let _cachedEncoder: { encoder: string; qualityFlags: string[] } | null = null;

function probeEncoder(encoder: string): boolean {
  const tmp = path.join(os.tmpdir(), `byoc_probe_${encoder}_${Date.now()}.mp4`);
  try {
    const result = spawnSync('ffmpeg', [
      '-y',
      '-f', 'lavfi', '-i', 'color=black:size=128x72:duration=0.04:rate=25',
      '-c:v', encoder,
      '-frames:v', '1',
      tmp,
    ], { timeout: 10000 });
    return result.status === 0 && fs.existsSync(tmp) && fs.statSync(tmp).size > 0;
  } catch {
    return false;
  } finally {
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
  }
}

function selectEncoder(): { encoder: string; qualityFlags: string[] } {
  if (_cachedEncoder) return _cachedEncoder;

  let listed = '';
  try {
    listed = execSync('ffmpeg -encoders', { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  } catch { /* ffmpeg missing — will fail at render time */ }

  for (const candidate of ENCODER_CANDIDATES) {
    if (candidate.encoder !== 'libx264' && !listed.includes(candidate.encoder)) {
      continue; // not compiled into this ffmpeg build
    }
    if (probeEncoder(candidate.encoder)) {
      if (candidate.encoder !== 'libx264') {
        console.log(`Hardware encoder selected: ${candidate.encoder}`);
      }
      _cachedEncoder = candidate;
      return candidate;
    }
  }

  // libx264 always works if ffmpeg is installed
  const fallback = { encoder: 'libx264', qualityFlags: ['-preset', 'fast', '-crf', '23'] };
  _cachedEncoder = fallback;
  return fallback;
}

export class Renderer {
  private checkFFmpegInstalled(): void {
    try {
      execSync('ffmpeg -version', { stdio: 'ignore' });
    } catch {
      const platform = process.platform;
      let guide = 'Visit https://ffmpeg.org/download.html to install FFmpeg.';
      if (platform === 'win32') {
        guide = 'Install FFmpeg via winget: `winget install ffmpeg` or download from gyan.dev. Ensure the bin folder is in your system PATH.';
      } else if (platform === 'darwin') {
        guide = 'Install FFmpeg via Homebrew: `brew install ffmpeg`.';
      } else {
        guide = 'Install FFmpeg via your package manager (e.g., `sudo apt install ffmpeg`).';
      }
      throw new Error(`FFmpeg not found. Video rendering is disabled.\n${guide}`);
    }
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

    const { encoder, qualityFlags } = selectEncoder();
    console.log(`Using encoder: ${encoder}`);

    fs.mkdirSync(outputDir, { recursive: true });
    const outputPath = path.join(outputDir, `${clipId}_output.mp4`);

    const buildArgs = (enc: string): string[] => {
      const args: string[] = [
        '-ss', String(startTime),
        '-i', videoPath,
        '-t', String(durationSeconds),
      ];

      if (assPath) {
        // For FFmpeg's libavfilter, colon in Windows drive letter must be escaped as \:
        const filterPath = path.relative(process.cwd(), assPath).replace(/\\/g, '/');
        args.push('-vf', `ass=${filterPath}`);
      }

      args.push(
        '-c:v', enc,
        ...qualityFlags,
        '-c:a', 'copy',
        '-avoid_negative_ts', 'make_zero',
        outputPath,
        '-y',
      );
      return args;
    };

    const maxRetries = 2;
    let currentEncoder = encoder;
    let currentFlags = qualityFlags;
    let lastError: Error | undefined;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (attempt > 0) {
        console.log(`Retry attempt ${attempt}/${maxRetries} for clip ${clipId}...`);
      }
      try {
        await this.runFFmpeg(buildArgs(currentEncoder));
        return outputPath;
      } catch (error: any) {
        lastError = error;
        console.error(`FFmpeg attempt ${attempt} failed: ${error.message}`);
        if (currentEncoder !== 'libx264') {
          console.warn(`${currentEncoder} failed — falling back to libx264`);
          currentEncoder = 'libx264';
          currentFlags = ['-preset', 'fast', '-crf', '23'];
          _cachedEncoder = { encoder: currentEncoder, qualityFlags: currentFlags };
        }
      }
    }

    throw new Error(`Rendering failed after ${maxRetries} retries: ${lastError!.message}`);
  }
}
