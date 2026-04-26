export type VideoStatus = 'unprocessed' | 'transcribed' | 'scored' | 'clipped' | 'reels-ready';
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
};
