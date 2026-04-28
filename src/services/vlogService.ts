import fs from 'fs';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import type { VlogProject, VlogScene, AudioTrack } from '../core/vlogTypes.js';

const VLOGS_DIR = path.join(process.cwd(), 'vlogs');

export class VlogService {
  vlogDir(id: string): string {
    return path.join(VLOGS_DIR, id);
  }

  videosDir(id: string): string {
    return path.join(this.vlogDir(id), 'videos');
  }

  audioDir(id: string): string {
    return path.join(this.vlogDir(id), 'audio');
  }

  subtitlesDir(id: string): string {
    return path.join(this.vlogDir(id), 'subtitles');
  }

  renderedDir(id: string): string {
    return path.join(this.vlogDir(id), 'rendered');
  }

  timelinePath(id: string): string {
    return path.join(this.vlogDir(id), 'timeline.json');
  }

  async listProjects(): Promise<VlogProject[]> {
    if (!fs.existsSync(VLOGS_DIR)) return [];
    const entries = fs.readdirSync(VLOGS_DIR, { withFileTypes: true });
    const projects: VlogProject[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || !entry.name.startsWith('vlog_')) continue;
      const proj = await this.getProject(entry.name);
      if (proj) projects.push(proj);
    }
    return projects.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getProject(id: string): Promise<VlogProject | null> {
    const tl = this.timelinePath(id);
    if (!fs.existsSync(tl)) return null;
    try {
      return JSON.parse(fs.readFileSync(tl, 'utf8')) as VlogProject;
    } catch {
      return null;
    }
  }

  async createProject(name: string): Promise<VlogProject> {
    const id = `vlog_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    fs.mkdirSync(this.videosDir(id), { recursive: true });
    fs.mkdirSync(this.audioDir(id), { recursive: true });
    fs.mkdirSync(this.subtitlesDir(id), { recursive: true });
    fs.mkdirSync(this.renderedDir(id), { recursive: true });

    const now = new Date().toISOString();
    const project: VlogProject = {
      id,
      name,
      status: 'draft',
      createdAt: now,
      updatedAt: now,
      scenes: [],
      outputFile: null,
    };
    this.writeTimeline(project);
    return project;
  }

  async updateProject(
    id: string,
    updates: Partial<Pick<VlogProject, 'name' | 'status' | 'outputFile'>>,
  ): Promise<VlogProject> {
    const proj = await this.requireProject(id);
    const updated: VlogProject = { ...proj, ...updates, updatedAt: new Date().toISOString() };
    this.writeTimeline(updated);
    return updated;
  }

  async deleteProject(id: string): Promise<void> {
    const dir = this.vlogDir(id);
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  async addScene(id: string, videoSourcePath: string, fileName: string): Promise<VlogScene> {
    const proj = await this.requireProject(id);
    const dest = path.join(this.videosDir(id), fileName);

    if (videoSourcePath !== dest) {
      fs.copyFileSync(videoSourcePath, dest);
    }

    const sceneId = `scene_${uuidv4().replace(/-/g, '').slice(0, 8)}`;
    const scene: VlogScene = {
      id: sceneId,
      videoFile: fileName,
      script: '',
      language: 'en-us',
      audioTracks: [],
      activeAudioTrack: null,
      subtitleFile: null,
      startTime: 0,
      endTime: null,
      trimStart: 0,
      trimEnd: null,
      order: proj.scenes.length,
    };
    proj.scenes.push(scene);
    proj.updatedAt = new Date().toISOString();
    this.writeTimeline(proj);
    return scene;
  }

  async updateScene(id: string, sceneId: string, updates: Partial<VlogScene>): Promise<VlogScene> {
    const proj = await this.requireProject(id);
    const idx = proj.scenes.findIndex(s => s.id === sceneId);
    if (idx === -1) throw new Error(`Scene ${sceneId} not found in vlog ${id}`);
    proj.scenes[idx] = { ...proj.scenes[idx]!, ...updates };
    proj.updatedAt = new Date().toISOString();
    this.writeTimeline(proj);
    return proj.scenes[idx]!;
  }

  async removeScene(id: string, sceneId: string): Promise<void> {
    const proj = await this.requireProject(id);
    const scene = proj.scenes.find(s => s.id === sceneId);
    if (!scene) return;

    // Delete audio files
    for (const track of scene.audioTracks) {
      const p = path.join(this.audioDir(id), track.file);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
    // Delete subtitle file
    if (scene.subtitleFile) {
      const p = path.join(this.subtitlesDir(id), scene.subtitleFile);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }

    proj.scenes = proj.scenes.filter(s => s.id !== sceneId);
    // Re-index order
    proj.scenes.forEach((s, i) => { s.order = i; });
    proj.updatedAt = new Date().toISOString();
    this.writeTimeline(proj);
  }

  async reorderScenes(id: string, orderedIds: string[]): Promise<VlogProject> {
    const proj = await this.requireProject(id);
    const sceneMap = new Map(proj.scenes.map(s => [s.id, s]));
    const reordered = orderedIds
      .map((sid, i) => {
        const s = sceneMap.get(sid);
        if (!s) return null;
        return { ...s, order: i };
      })
      .filter((s): s is VlogScene => s !== null);
    proj.scenes = reordered;
    proj.updatedAt = new Date().toISOString();
    this.writeTimeline(proj);
    return proj;
  }

  async addAudioTrack(id: string, sceneId: string, track: AudioTrack): Promise<void> {
    const proj = await this.requireProject(id);
    const idx = proj.scenes.findIndex(s => s.id === sceneId);
    if (idx === -1) throw new Error(`Scene ${sceneId} not found`);
    proj.scenes[idx]!.audioTracks.push(track);
    proj.updatedAt = new Date().toISOString();
    this.writeTimeline(proj);
  }

  async removeAudioTrack(id: string, sceneId: string, trackId: string): Promise<void> {
    const proj = await this.requireProject(id);
    const idx = proj.scenes.findIndex(s => s.id === sceneId);
    if (idx === -1) throw new Error(`Scene ${sceneId} not found`);

    const scene = proj.scenes[idx]!;
    const track = scene.audioTracks.find(t => t.id === trackId);
    if (track) {
      const audioPath = path.join(this.audioDir(id), track.file);
      if (fs.existsSync(audioPath)) fs.unlinkSync(audioPath);
    }
    scene.audioTracks = scene.audioTracks.filter(t => t.id !== trackId);
    if (scene.activeAudioTrack === trackId) {
      scene.activeAudioTrack = scene.audioTracks.find(t => t.enabled)?.id ?? null;
    }
    proj.updatedAt = new Date().toISOString();
    this.writeTimeline(proj);
  }

  async setActiveAudioTrack(id: string, sceneId: string, trackId: string): Promise<void> {
    const proj = await this.requireProject(id);
    const idx = proj.scenes.findIndex(s => s.id === sceneId);
    if (idx === -1) throw new Error(`Scene ${sceneId} not found`);
    proj.scenes[idx]!.activeAudioTrack = trackId;
    proj.updatedAt = new Date().toISOString();
    this.writeTimeline(proj);
  }

  private async requireProject(id: string): Promise<VlogProject> {
    const proj = await this.getProject(id);
    if (!proj) throw new Error(`VlogProject ${id} not found`);
    return proj;
  }

  private writeTimeline(project: VlogProject): void {
    const tmpPath = this.timelinePath(project.id) + '.tmp';
    fs.writeFileSync(tmpPath, JSON.stringify(project, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.timelinePath(project.id));
  }
}
