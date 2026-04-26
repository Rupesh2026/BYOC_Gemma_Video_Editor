import fs from 'fs';
import path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';

const execPromise = promisify(exec);

export type VideoStatus = 'unprocessed' | 'transcribed' | 'scored' | 'clipped' | 'reels-ready';

export interface VideoInfo {
  id: string;
  name: string;
  path: string;
  status: VideoStatus;
  durationS: number | null;
  clipCount: number;
  reelCount: number;
  cacheFlags: {
    hasTranscript: boolean;
    hasScores: boolean;
    hasPlannedClips: boolean;
  };
}

export interface ClipInfo {
  index: number;
  filePath: string;
  type: 'landscape' | 'reels';
  startS: number;
  durationS: number;
  score: number | null;
}

const SUPPORTED = new Set(['.mp4', '.mov', '.mkv', '.m4v', '.avi']);
const OUTPUT_BASE = 'output';
const VIDEOS_DIR = 'videos';

export function sanitizeName(filePath: string): string {
  return path.basename(filePath, path.extname(filePath)).replace(/[^a-zA-Z0-9_-]+/g, '_');
}

async function probeDuration(videoPath: string): Promise<number | null> {
  try {
    const { stdout } = await execPromise(
      `ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "${videoPath}"`,
    );
    const d = parseFloat(stdout.trim());
    return isNaN(d) ? null : d;
  } catch {
    return null;
  }
}

function getStatus(outputDir: string): { status: VideoStatus; cacheFlags: VideoInfo['cacheFlags']; clipCount: number; reelCount: number } {
  const hasTranscript = fs.existsSync(path.join(outputDir, 'transcript.json'));
  const hasScores = fs.existsSync(path.join(outputDir, 'segmentScores.json'));
  const hasPlannedClips = fs.existsSync(path.join(outputDir, 'plannedClips.json'));

  let clipCount = 0;
  let reelCount = 0;
  if (fs.existsSync(outputDir)) {
    const files = fs.readdirSync(outputDir);
    clipCount = files.filter(f => f.endsWith('_clean.mp4')).length;
    reelCount = files.filter(f => f.match(/_reels\.mp4$/)).length;
  }

  let status: VideoStatus = 'unprocessed';
  if (reelCount > 0) status = 'reels-ready';
  else if (clipCount > 0) status = 'clipped';
  else if (hasPlannedClips) status = 'scored';
  else if (hasTranscript) status = 'transcribed';

  return { status, cacheFlags: { hasTranscript, hasScores, hasPlannedClips }, clipCount, reelCount };
}

export async function scanVideos(): Promise<VideoInfo[]> {
  const seen = new Set<string>();
  const candidates: string[] = [];

  // Root-level video files (test_input.mp4, video_podcast.mp4, etc.)
  for (const f of fs.readdirSync('.')) {
    const ext = path.extname(f).toLowerCase();
    if (SUPPORTED.has(ext)) candidates.push(path.resolve(f));
  }

  // input/ dir
  if (fs.existsSync('input')) {
    for (const f of fs.readdirSync('input')) {
      const ext = path.extname(f).toLowerCase();
      if (SUPPORTED.has(ext)) candidates.push(path.resolve(path.join('input', f)));
    }
  }

  // videos/ dir (uploaded files)
  if (fs.existsSync(VIDEOS_DIR)) {
    for (const f of fs.readdirSync(VIDEOS_DIR)) {
      const ext = path.extname(f).toLowerCase();
      if (SUPPORTED.has(ext)) candidates.push(path.resolve(path.join(VIDEOS_DIR, f)));
    }
  }

  const results: VideoInfo[] = [];
  for (const p of candidates) {
    if (seen.has(p)) continue;
    seen.add(p);
    const id = sanitizeName(p);
    const outputDir = path.join(OUTPUT_BASE, id);
    const { status, cacheFlags, clipCount, reelCount } = getStatus(outputDir);
    const durationS = await probeDuration(p);
    results.push({ id, name: path.basename(p), path: p, status, durationS, clipCount, reelCount, cacheFlags });
  }

  return results;
}

export async function getVideoById(id: string): Promise<VideoInfo | null> {
  const all = await scanVideos();
  return all.find(v => v.id === id) ?? null;
}

export function getClips(videoId: string): ClipInfo[] {
  const outputDir = path.join(OUTPUT_BASE, videoId);
  if (!fs.existsSync(outputDir)) return [];

  // Load planned clips for metadata
  const plannedPath = path.join(outputDir, 'plannedClips.json');
  let planned: Array<{ start: number; duration: number }> = [];
  if (fs.existsSync(plannedPath)) {
    try { planned = JSON.parse(fs.readFileSync(plannedPath, 'utf8')); } catch { /* ignore */ }
  }

  // Load scores
  const scoresPath = path.join(outputDir, 'segmentScores.json');
  let scores: Array<{ score?: number }> = [];
  if (fs.existsSync(scoresPath)) {
    try { scores = JSON.parse(fs.readFileSync(scoresPath, 'utf8')); } catch { /* ignore */ }
  }

  const clips: ClipInfo[] = [];
  const files = fs.readdirSync(outputDir);

  // landscape clips
  const cleanFiles = files.filter(f => f.endsWith('_clean.mp4')).sort();
  cleanFiles.forEach((f, i) => {
    const p = planned[i];
    clips.push({
      index: i,
      filePath: path.resolve(path.join(outputDir, f)),
      type: 'landscape',
      startS: p?.start ?? 0,
      durationS: p?.duration ?? 0,
      score: scores[i]?.score ?? null,
    });
  });

  // reels clips
  const reelFiles = files.filter(f => f.match(/_reels\.mp4$/) && !f.includes('_reels_output')).sort();
  reelFiles.forEach((f, i) => {
    const p = planned[i];
    clips.push({
      index: i,
      filePath: path.resolve(path.join(outputDir, f)),
      type: 'reels',
      startS: p?.start ?? 0,
      durationS: p?.duration ?? 0,
      score: scores[i]?.score ?? null,
    });
  });

  return clips;
}
