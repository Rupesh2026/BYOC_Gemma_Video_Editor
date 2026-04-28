export type VlogStatus = 'draft' | 'rendering' | 'complete' | 'failed';
export type AudioTrackType = 'ai' | 'user';

export interface AudioTrack {
  id: string;
  type: AudioTrackType;
  file: string;        // filename relative to vlog's audio/ dir
  label?: string;
  durationS?: number;
  enabled: boolean;
}

export interface VlogScene {
  id: string;          // "scene_<uuid>"
  videoFile: string;   // filename relative to vlog's videos/ dir
  script: string;
  language: string;    // BCP-47 code: 'en-us', 'hi', 'ta', 'es', etc.
  audioTracks: AudioTrack[];
  activeAudioTrack: string | null;
  subtitleFile: string | null;  // filename relative to vlog's subtitles/ dir
  startTime: number;
  endTime: number | null;       // null = use full video duration
  trimStart: number;
  trimEnd: number | null;
  order: number;
}

export interface VlogProject {
  id: string;          // "vlog_<uuid>"
  name: string;
  status: VlogStatus;
  createdAt: string;
  updatedAt: string;
  scenes: VlogScene[];
  outputFile: string | null;
}
