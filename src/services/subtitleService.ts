import fs from 'fs';
import path from 'path';
import { TranscriptSegment } from './transcriptionService';
import { Clip } from './clipPlanner';

const MAX_WORDS_PER_LINE = 5;
const FADE_OUT_MS = 300;
const LINE_TAIL_S = 0.4;

export interface SubtitleFormat {
  playResX: number;
  playResY: number;
  fontSize: number;
  marginV: number;
  textRestY: number;
  textCenterX: number;
}

export const LANDSCAPE_FORMAT: SubtitleFormat = {
  playResX: 1920,
  playResY: 1080,
  fontSize: 65,
  marginV: 60,
  textRestY: 1020,
  textCenterX: 960,
};

export const PORTRAIT_FORMAT: SubtitleFormat = {
  playResX: 1080,
  playResY: 1920,
  fontSize: 55,
  marginV: 120,
  textRestY: 1800,
  textCenterX: 540,
};

interface Word {
  word: string;
  start: number;
  end: number;
}

interface Chunk {
  words: Word[];
  lineStart: number;
  lineEnd: number;
}

type MotionStyle = 'slide' | 'pop' | 'slide-pop';
const MOTION_CYCLE: MotionStyle[] = ['slide', 'pop', 'slide-pop'];

export class SubtitleService {
  private formatAssTime(seconds: number): string {
    const totalCs = Math.round(seconds * 100);
    const cs = totalCs % 100;
    const totalS = Math.floor(totalCs / 100);
    const s = totalS % 60;
    const totalM = Math.floor(totalS / 60);
    const m = totalM % 60;
    const h = Math.floor(totalM / 60);
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '00')}.${String(cs).padStart(2, '0')}`;
  }

  private buildHeader(format: SubtitleFormat): string {
    return [
      '[Script Info]',
      'ScriptType: v4.00+',
      `PlayResX: ${format.playResX}`,
      `PlayResY: ${format.playResY}`,
      'WrapStyle: 2',
      'ScaledBorderAndShadow: yes',
      '',
      '[V4+ Styles]',
      'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
      `Style: Default,Arial,${format.fontSize},&H0000FFFF,&H00FFFFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,3,1,2,10,10,${format.marginV},1`,
      '',
      '[Events]',
      'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ].join('\n');
  }

  private buildMotionTags(chunkIndex: number, format: SubtitleFormat): string {
    const style = MOTION_CYCLE[chunkIndex % MOTION_CYCLE.length]!;
    const fad = `\\fad(0,${FADE_OUT_MS})`;
    const cx = format.textCenterX;
    const ry = format.textRestY;

    switch (style) {
      case 'slide':
        return `{\\move(${cx},${ry + 28},${cx},${ry},0,220)${fad}}`;

      case 'pop':
        return `{\\t(0,120,\\fscx120\\fscy120)\\t(120,280,\\fscx100\\fscy100)${fad}}`;

      case 'slide-pop':
        return `{\\move(${cx},${ry + 18},${cx},${ry},0,180)\\t(0,100,\\fscx110\\fscy110)\\t(100,260,\\fscx100\\fscy100)${fad}}`;
    }
  }

  private buildKaraokeWords(chunk: Word[]): string {
    // \kf<cs> before each word: yellow fill sweeps left→right over <cs> centiseconds.
    return chunk.map((w, i) => {
      const next = chunk[i + 1];
      const durationCs = next
        ? Math.max(1, Math.round((next.start - w.start) * 100))
        : Math.max(1, Math.round((w.end - w.start) * 100));
      return `{\\kf${durationCs}}${w.word.trim()}`;
    }).join(' ');
  }

  generateClipASS(transcript: TranscriptSegment[], clip: Clip, assPath: string, format: SubtitleFormat = LANDSCAPE_FORMAT): void {
    const allWords: Word[] = [];

    for (const entry of transcript) {
      if (entry.end <= clip.start || entry.start >= clip.end) continue;

      if (entry.words && entry.words.length > 0) {
        for (const w of entry.words) {
          const start = w.start - clip.start;
          const end = w.end - clip.start;
          if (end <= 0 || start >= clip.duration) continue;
          allWords.push({
            word: w.word,
            start: Math.max(0, start),
            end: Math.min(clip.duration, end),
          });
        }
      } else {
        allWords.push({
          word: entry.text.trim(),
          start: Math.max(0, entry.start - clip.start),
          end: Math.min(clip.duration, entry.end - clip.start),
        });
      }
    }

    // Build chunks
    const chunks: Chunk[] = [];
    for (let i = 0; i < allWords.length; i += MAX_WORDS_PER_LINE) {
      const words = allWords.slice(i, i + MAX_WORDS_PER_LINE);
      const first = words[0];
      const last = words[words.length - 1];
      if (!first || !last) continue;
      chunks.push({
        words,
        lineStart: first.start,
        lineEnd: last.end + LINE_TAIL_S,
      });
    }

    // Clamp each chunk's end to next chunk's start — prevents overlapping dialogue lines
    for (let i = 0; i < chunks.length - 1; i++) {
      const next = chunks[i + 1]!;
      chunks[i]!.lineEnd = Math.min(chunks[i]!.lineEnd, next.lineStart - 0.01);
    }

    const lines = [this.buildHeader(format)];
    let cueCount = 0;

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i]!;
      if (chunk.lineEnd <= chunk.lineStart) continue;

      const motionTags = this.buildMotionTags(i, format);
      const karaokeText = this.buildKaraokeWords(chunk.words);

      lines.push(
        `Dialogue: 0,${this.formatAssTime(chunk.lineStart)},${this.formatAssTime(chunk.lineEnd)},Default,,0,0,0,,${motionTags}${karaokeText}`,
      );
      cueCount++;
    }

    fs.mkdirSync(path.dirname(assPath), { recursive: true });
    fs.writeFileSync(assPath, lines.join('\n'), 'utf8');
    console.log(`[SubtitleService] Wrote ${cueCount} karaoke cues → ${assPath}`);
  }

  generateReelsASS(transcript: TranscriptSegment[], clip: Clip, assPath: string): void {
    this.generateClipASS(transcript, clip, assPath, PORTRAIT_FORMAT);
  }
}
