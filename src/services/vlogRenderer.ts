import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import type { SystemProfile } from '../core/types.js';
import type { VlogScene } from '../core/vlogTypes.js';
import type { VlogService } from './vlogService.js';

export interface VlogRenderProgress {
  phase: 'scene' | 'concat' | 'done';
  sceneIndex?: number;
  totalScenes?: number;
  progress: number;
  message: string;
}

export class VlogRenderer {
  constructor(private readonly vlogService: VlogService) {}

  async renderVlog(
    vlogId: string,
    hardware: SystemProfile | undefined,
    onProgress: (p: VlogRenderProgress) => void,
  ): Promise<string> {
    const proj = await this.vlogService.getProject(vlogId);
    if (!proj) throw new Error(`VlogProject ${vlogId} not found`);

    const scenes = [...proj.scenes].sort((a, b) => a.order - b.order);
    if (scenes.length === 0) throw new Error('No scenes to render');

    const renderedDir = this.vlogService.renderedDir(vlogId);
    fs.mkdirSync(renderedDir, { recursive: true });

    const encoder = await this.probeEncoder(hardware);
    const scenePaths: string[] = [];

    for (let i = 0; i < scenes.length; i++) {
      const scene = scenes[i]!;
      const sceneOutput = path.join(renderedDir, `scene_${i}.mp4`);
      onProgress({
        phase: 'scene',
        sceneIndex: i,
        totalScenes: scenes.length,
        progress: Math.round((i / scenes.length) * 80),
        message: `Rendering scene ${i + 1} of ${scenes.length}`,
      });
      await this.renderScene(scene, vlogId, encoder, sceneOutput);
      scenePaths.push(sceneOutput);
    }

    onProgress({ phase: 'concat', progress: 85, message: 'Concatenating scenes' });

    const finalPath = path.join(this.vlogService.vlogDir(vlogId), `${vlogId}_final.mp4`);
    await this.concatScenes(scenePaths, finalPath, renderedDir);

    onProgress({ phase: 'done', progress: 100, message: 'Render complete' });
    return finalPath;
  }

  private async renderScene(
    scene: VlogScene,
    vlogId: string,
    encoder: string,
    outputPath: string,
  ): Promise<void> {
    const vlogDir = this.vlogService.vlogDir(vlogId);
    const videoPath = path.join(this.vlogService.videosDir(vlogId), scene.videoFile);
    const safePath = (p: string) => p.replace(/\\/g, '/');

    // Resolve active audio track
    const activeTrack = scene.audioTracks.find(t => t.id === scene.activeAudioTrack);
    const audioPath = activeTrack
      ? path.join(this.vlogService.audioDir(vlogId), activeTrack.file)
      : null;

    // Resolve subtitle file
    const assPath = scene.subtitleFile
      ? path.join(this.vlogService.subtitlesDir(vlogId), scene.subtitleFile)
      : null;

    const trimStart = scene.trimStart ?? 0;
    const startTime = (scene.startTime ?? 0) + trimStart;

    const args: string[] = ['-y'];

    // Seek input
    if (startTime > 0) {
      args.push('-ss', String(startTime));
    }
    args.push('-i', videoPath);

    // Active audio input
    if (audioPath && fs.existsSync(audioPath)) {
      args.push('-i', audioPath);
    }

    // Duration (endTime - startTime, or let ffmpeg figure it out)
    if (scene.endTime !== null) {
      const duration = scene.endTime - startTime - (scene.trimEnd ?? 0);
      if (duration > 0) args.push('-t', String(duration));
    } else if (scene.trimEnd) {
      // trim from end: can't trivially do with -t, skip for now
    }

    const hasAudioInput = audioPath && fs.existsSync(audioPath);
    const hasSubtitles = assPath && fs.existsSync(assPath);

    if (hasAudioInput && hasSubtitles) {
      // ass path escape for filter_complex
      const escapedAss = safePath(assPath)
        .replace(/^([A-Za-z]):/, '$1\\:')
        .replace(/ /g, '\\ ');
      args.push(
        '-filter_complex',
        `[0:v]ass=${escapedAss}[v];[1:a]volume=1.0[a]`,
        '-map', '[v]',
        '-map', '[a]',
      );
    } else if (hasSubtitles) {
      const escapedAss = safePath(assPath)
        .replace(/^([A-Za-z]):/, '$1\\:')
        .replace(/ /g, '\\ ');
      args.push('-vf', `ass=${escapedAss}`);
    } else if (hasAudioInput) {
      args.push('-map', '0:v', '-map', '1:a');
    }

    args.push(
      '-c:v', encoder,
      '-preset', 'ultrafast',
      '-c:a', hasAudioInput ? 'aac' : 'copy',
    );
    if (hasAudioInput) args.push('-b:a', '192k');

    args.push(outputPath);
    await this.runFFmpeg(args, `scene render`);
  }

  private async concatScenes(scenePaths: string[], outputPath: string, renderedDir: string): Promise<void> {
    const listPath = path.join(renderedDir, 'concat_list.txt');
    const listContent = scenePaths
      .map(p => `file '${p.replace(/\\/g, '/')}'`)
      .join('\n');
    fs.writeFileSync(listPath, listContent, 'utf8');

    await this.runFFmpeg([
      '-y',
      '-f', 'concat',
      '-safe', '0',
      '-i', listPath,
      '-c', 'copy',
      outputPath,
    ], 'concat');
  }

  private async probeEncoder(hardware: SystemProfile | undefined): Promise<string> {
    if (hardware?.gpu !== 'NVENC') return 'libx264';
    try {
      await this.runFFmpeg([
        '-f', 'lavfi', '-i', 'nullsrc=s=64x64:d=1',
        '-c:v', 'h264_nvenc', '-f', 'null', '-',
      ], 'nvenc probe');
      return 'h264_nvenc';
    } catch {
      return 'libx264';
    }
  }

  private runFFmpeg(args: string[], label: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const proc = spawn('ffmpeg', args);
      let stderr = '';
      proc.stderr.on('data', (c: Buffer) => { stderr += c.toString(); });
      proc.on('error', (e: Error) => reject(new Error(`ffmpeg (${label}) error: ${e.message}`)));
      proc.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`ffmpeg (${label}) exited ${code}: ${stderr.slice(-500)}`));
      });
    });
  }
}
