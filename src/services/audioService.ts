import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import type { AudioTrack, AudioTrackType } from '../core/vlogTypes.js';
import type { VlogService } from './vlogService.js';

export class AudioService {
  constructor(private readonly vlogService: VlogService) {}

  async saveUploadedAudio(
    vlogId: string,
    sceneId: string,
    stream: NodeJS.ReadableStream,
    originalName: string,
  ): Promise<AudioTrack> {
    const proj = await this.requireProject(vlogId, sceneId);
    const scene = proj.scenes.find(s => s.id === sceneId)!;
    const trackId = this.newTrackId('user', scene.audioTracks);
    const ext = path.extname(originalName).toLowerCase() || '.wav';
    const fileName = `${trackId}${ext}`;
    const destPath = path.join(this.vlogService.audioDir(vlogId), fileName);

    await this.streamToFile(stream, destPath);

    const durationS = await this.probeDuration(destPath);
    const track: AudioTrack = {
      id: trackId,
      type: 'user',
      file: fileName,
      label: originalName,
      ...(durationS !== null ? { durationS } : {}),
      enabled: true,
    };
    return track;
  }

  async deleteAudioTrack(vlogId: string, sceneId: string, trackId: string): Promise<void> {
    await this.vlogService.removeAudioTrack(vlogId, sceneId, trackId);
  }

  async probeDuration(audioPath: string): Promise<number | null> {
    try {
      const result = await this.runProcess('ffprobe', [
        '-v', 'quiet',
        '-print_format', 'json',
        '-show_entries', 'format=duration',
        audioPath,
      ]);
      const parsed = JSON.parse(result) as { format?: { duration?: string } };
      const d = parseFloat(parsed.format?.duration ?? '');
      return isNaN(d) ? null : d;
    } catch {
      return null;
    }
  }

  newTrackId(type: AudioTrackType, existing: AudioTrack[]): string {
    const prefix = type === 'ai' ? 'ai_audio' : 'user_audio';
    const nums = existing
      .filter(t => t.id.startsWith(prefix))
      .map(t => parseInt(t.id.replace(`${prefix}_`, ''), 10))
      .filter(n => !isNaN(n));
    const next = nums.length > 0 ? Math.max(...nums) + 1 : 1;
    return `${prefix}_${next}`;
  }

  private streamToFile(stream: NodeJS.ReadableStream, dest: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const out = fs.createWriteStream(dest);
      stream.pipe(out);
      out.on('finish', resolve);
      out.on('error', reject);
    });
  }

  private runProcess(executable: string, args: string[]): Promise<string> {
    return new Promise((resolve, reject) => {
      const proc = spawn(executable, args);
      let out = '';
      let err = '';
      proc.stdout.on('data', (c: Buffer) => { out += c.toString(); });
      proc.stderr.on('data', (c: Buffer) => { err += c.toString(); });
      proc.on('error', (e: Error) => reject(e));
      proc.on('close', (code) => {
        if (code === 0) resolve(out.trim());
        else reject(new Error(`ffprobe exited ${code}: ${err.trim()}`));
      });
    });
  }

  private async requireProject(vlogId: string, sceneId: string) {
    const proj = await this.vlogService.getProject(vlogId);
    if (!proj) throw new Error(`VlogProject ${vlogId} not found`);
    const scene = proj.scenes.find(s => s.id === sceneId);
    if (!scene) throw new Error(`Scene ${sceneId} not found`);
    return proj;
  }
}
