import fs from 'fs';
import path from 'path';
import { TranscriptSegment } from './transcriptionService';
import { Clip } from './clipPlanner';

const MAX_WORDS_PER_LINE = 5;
const FADE_OUT_MS = 300;
const LINE_TAIL_S = 0.4; // silence buffer after last word before fade begins

interface Word {
  word: string;
  start: number;
  end: number;
}

export class SubtitleService {
  private formatAssTime(seconds: number): string {
    const totalCs = Math.round(seconds * 100);
    const cs = totalCs % 100;
    const totalS = Math.floor(totalCs / 100);
    const s = totalS % 60;
    const totalM = Math.floor(totalS / 60);
    const m = totalM % 60;
    const h = Math.floor(totalM / 60);
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
  }

  private buildHeader(): string {
    return [
      '[Script Info]',
      'ScriptType: v4.00+',
      'PlayResX: 1920',
      'PlayResY: 1080',
      'WrapStyle: 2',
      'ScaledBorderAndShadow: yes',
      '',
      '[V4+ Styles]',
      'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
      // PrimaryColour=yellow (active/spoken), SecondaryColour=white (upcoming), bold, bottom-center
      'Style: Default,Arial,65,&H0000FFFF,&H00FFFFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,3,1,2,10,10,60,1',
      '',
      '[Events]',
      'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ].join('\n');
  }

  private buildKaraokeText(chunk: Word[]): string {
    // \fad(0, N) fades the whole line out over N ms at the end.
    // \kf<cs> before each word: fill sweeps left→right over <cs> centiseconds.
    // Duration for word[i] = time until word[i+1] starts (includes inter-word gap).
    // Last word uses its own duration so the fill completes cleanly.
    const tags = chunk.map((w, i) => {
      const next = chunk[i + 1];
      const durationCs = next
        ? Math.max(1, Math.round((next.start - w.start) * 100))
        : Math.max(1, Math.round((w.end - w.start) * 100));
      return `{\\kf${durationCs}}${w.word.trim()}`;
    });
    return `{\\fad(0,${FADE_OUT_MS})}` + tags.join(' ');
  }

  generateClipASS(transcript: TranscriptSegment[], clip: Clip, assPath: string): void {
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
        // No word timestamps: treat whole segment as one display unit
        allWords.push({
          word: entry.text.trim(),
          start: Math.max(0, entry.start - clip.start),
          end: Math.min(clip.duration, entry.end - clip.start),
        });
      }
    }

    const lines = [this.buildHeader()];
    let cueCount = 0;

    for (let i = 0; i < allWords.length; i += MAX_WORDS_PER_LINE) {
      const chunk = allWords.slice(i, i + MAX_WORDS_PER_LINE);
      const first = chunk[0];
      const last = chunk[chunk.length - 1];
      if (!first || !last) continue;

      const lineStart = first.start;
      const lineEnd = last.end + LINE_TAIL_S;
      if (lineEnd <= lineStart) continue;

      lines.push(
        `Dialogue: 0,${this.formatAssTime(lineStart)},${this.formatAssTime(lineEnd)},Default,,0,0,0,,${this.buildKaraokeText(chunk)}`,
      );
      cueCount++;
    }

    fs.mkdirSync(path.dirname(assPath), { recursive: true });
    fs.writeFileSync(assPath, lines.join('\n'), 'utf8');
    console.log(`[SubtitleService] Wrote ${cueCount} karaoke cues → ${assPath}`);
  }
}
