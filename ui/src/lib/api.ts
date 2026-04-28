export type VideoStatus = 'unprocessed' | 'transcribed' | 'scored' | 'clipped' | 'reels-ready';
export type VlogStatus = 'draft' | 'rendering' | 'complete' | 'failed';
export type AudioTrackType = 'ai' | 'user';

export interface AudioTrack {
  id: string;
  type: AudioTrackType;
  file: string;
  label?: string;
  durationS?: number;
  enabled: boolean;
}

export interface LanguageOption {
  code: string;
  label: string;
  engine: 'Kokoro' | 'Piper';
  femaleVoice: string;
  maleVoice: string;
}

export interface VlogScene {
  id: string;
  videoFile: string;
  script: string;
  language: string;
  audioTracks: AudioTrack[];
  activeAudioTrack: string | null;
  subtitleFile: string | null;
  startTime: number;
  endTime: number | null;
  trimStart: number;
  trimEnd: number | null;
  order: number;
}

export interface VlogProject {
  id: string;
  name: string;
  status: VlogStatus;
  createdAt: string;
  updatedAt: string;
  scenes: VlogScene[];
  outputFile: string | null;
}
export type OutputMode = 'normal' | 'reels' | 'both';
export type SourceType = 'camera' | 'screen';

export interface VideoInfo {
  id: string;
  name: string;
  path: string;
  status: VideoStatus;
  durationS: number | null;
  clipCount: number;
  reelCount: number;
  cacheFlags: { hasTranscript: boolean; hasScores: boolean; hasPlannedClips: boolean };
}

export interface ClipInfo {
  index: number;
  filePath: string;
  type: 'landscape' | 'reels';
  startS: number;
  durationS: number;
  score: number | null;
}

export interface Job {
  id: string;
  status: string;
  progress: number;
  currentStep: string;
  isCancelled: boolean;
}

const BASE = '/api';

export const api = {
  videos: {
    list: (): Promise<VideoInfo[]> => fetch(`${BASE}/videos`).then(r => r.json()),
    get:  (id: string): Promise<VideoInfo> => fetch(`${BASE}/videos/${id}`).then(r => r.json()),
    upload: (file: File): Promise<{ id: string; name: string; path: string }> => {
      const fd = new FormData();
      fd.append('file', file);
      return fetch(`${BASE}/videos/upload`, { method: 'POST', body: fd }).then(r => r.json());
    },
  },
  jobs: {
    start: (videoId: string, videoPath: string, outputMode: OutputMode, sourceType: SourceType): Promise<{ jobId: string }> =>
      fetch(`${BASE}/jobs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoId, videoPath, outputMode, sourceType }),
      }).then(r => r.json()),
    get: (id: string): Promise<Job> => fetch(`${BASE}/jobs/${id}`).then(r => r.json()),
    cancel: (id: string): Promise<void> => fetch(`${BASE}/jobs/${id}`, { method: 'DELETE' }).then(() => undefined),
  },
  clips: {
    list: (videoId: string): Promise<ClipInfo[]> => fetch(`${BASE}/clips/${videoId}`).then(r => r.json()),
  },
  streamUrl: (filePath: string) => `/api/stream?p=${encodeURIComponent(filePath)}`,
  vlogs: {
    list: (): Promise<VlogProject[]> =>
      fetch('/api/vlogs').then(r => r.json()),
    get: (vlogId: string): Promise<VlogProject> =>
      fetch(`/api/vlogs/${vlogId}`).then(r => r.json()),
    create: (name: string): Promise<VlogProject> =>
      fetch('/api/vlogs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      }).then(r => r.json()),
    update: (vlogId: string, updates: Partial<{ name: string; status: string }>): Promise<VlogProject> =>
      fetch(`/api/vlogs/${vlogId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      }).then(r => r.json()),
    delete: (vlogId: string): Promise<void> =>
      fetch(`/api/vlogs/${vlogId}`, { method: 'DELETE' }).then(() => undefined),
    addSceneByPath: (vlogId: string, videoPath: string): Promise<VlogProject> =>
      fetch(`/api/vlogs/${vlogId}/scenes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoPath }),
      }).then(r => r.json()),
    uploadScene: (vlogId: string, file: File): Promise<VlogProject> => {
      const fd = new FormData();
      fd.append('file', file);
      return fetch(`/api/vlogs/${vlogId}/scenes/upload`, { method: 'POST', body: fd }).then(r => r.json());
    },
    updateScene: (vlogId: string, sceneId: string, updates: Partial<VlogScene>): Promise<VlogScene> =>
      fetch(`/api/vlogs/${vlogId}/scenes/${sceneId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      }).then(r => r.json()),
    deleteScene: (vlogId: string, sceneId: string): Promise<void> =>
      fetch(`/api/vlogs/${vlogId}/scenes/${sceneId}`, { method: 'DELETE' }).then(() => undefined),
    reorderScenes: (vlogId: string, order: string[]): Promise<VlogProject> =>
      fetch(`/api/vlogs/${vlogId}/scenes/reorder`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order }),
      }).then(r => r.json()),
    generateScript: (vlogId: string, sceneId: string, opts: { prompt?: string; style?: string; maxWords?: number; language?: string }): Promise<{ script: string }> =>
      fetch(`/api/vlogs/${vlogId}/scenes/${sceneId}/script`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(opts),
      }).then(async r => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error ?? `Script generation failed (${r.status})`);
        return body;
      }),
    generateAudio: (vlogId: string, sceneId: string, opts: { language?: string; voice?: string }): Promise<VlogProject> =>
      fetch(`/api/vlogs/${vlogId}/scenes/${sceneId}/audio/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(opts),
      }).then(async r => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error ?? `Audio generation failed (${r.status})`);
        return body;
      }),
    uploadAudio: (vlogId: string, sceneId: string, file: File): Promise<VlogProject> => {
      const fd = new FormData();
      fd.append('file', file);
      return fetch(`/api/vlogs/${vlogId}/scenes/${sceneId}/audio/upload`, { method: 'POST', body: fd }).then(r => r.json());
    },
    saveRecordedAudio: (vlogId: string, sceneId: string, blob: Blob): Promise<VlogProject> =>
      fetch(`/api/vlogs/${vlogId}/scenes/${sceneId}/audio/record`, {
        method: 'POST',
        headers: { 'Content-Type': blob.type },
        body: blob,
      }).then(r => r.json()),
    deleteAudio: (vlogId: string, sceneId: string, trackId: string): Promise<void> =>
      fetch(`/api/vlogs/${vlogId}/scenes/${sceneId}/audio/${trackId}`, { method: 'DELETE' }).then(() => undefined),
    activateAudio: (vlogId: string, sceneId: string, trackId: string): Promise<VlogProject> =>
      fetch(`/api/vlogs/${vlogId}/scenes/${sceneId}/audio/${trackId}/activate`, { method: 'PATCH' }).then(r => r.json()),
    generateSubtitles: (vlogId: string, sceneId: string): Promise<{ subtitleFile: string }> =>
      fetch(`/api/vlogs/${vlogId}/scenes/${sceneId}/subtitles`, { method: 'POST' }).then(r => r.json()),
    render: (vlogId: string): Promise<{ renderJobId: string }> =>
      fetch(`/api/vlogs/${vlogId}/render`, { method: 'POST' }).then(r => r.json()),
    quickExport: (vlogId: string): Promise<{ exportJobId: string }> =>
      fetch(`/api/vlogs/${vlogId}/export`, { method: 'POST' }).then(r => r.json()),
    renderStatus: (vlogId: string): Promise<{ status: string; outputFile: string | null }> =>
      fetch(`/api/vlogs/${vlogId}/render/status`).then(r => r.json()),
    listVoices: (): Promise<{ kokoro: string[]; piper: string[]; defaults: Record<string, string> }> =>
      fetch('/api/vlogs/voices').then(r => r.json()),
    voiceStatus: (): Promise<{ kokoroReady: boolean; piperVoices: string[] }> =>
      fetch('/api/vlogs/voices/status').then(r => r.ok ? r.json() : Promise.reject(r)),
    listLanguages: (): Promise<LanguageOption[]> =>
      fetch('/api/vlogs/languages').then(r => r.ok ? r.json() : Promise.reject(r)),
    downloadUrl: (vlogId: string): string => `/api/vlogs/${vlogId}/download`,
  },
};
