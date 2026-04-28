import path from 'path';
import { spawn } from 'child_process';

interface PythonCandidate {
  executable: string;
  args: string[];
}

const PYTHON_CANDIDATES: PythonCandidate[] = [
  { executable: 'python', args: [] },
  { executable: 'py', args: ['-3'] },
  { executable: 'py', args: [] },
];

// Language → engine mapping
const LANG_ENGINE: Record<string, 'kokoro' | 'piper'> = {
  'en-us': 'kokoro',
  'en-gb': 'kokoro',
};

// Default voice per language (shown in UI, can be overridden)
export const DEFAULT_VOICE: Record<string, string> = {
  'en-us': 'af_heart',
  'en-gb': 'bf_emma',
};

// Human-readable language options with gendered voice defaults
export const LANGUAGE_OPTIONS = [
  { code: 'en-us', label: 'English (US)', engine: 'Kokoro', femaleVoice: 'af_heart', maleVoice: 'am_michael' },
  { code: 'en-gb', label: 'English (UK)', engine: 'Kokoro', femaleVoice: 'bf_emma',  maleVoice: 'bm_george'  },
];

export class TTSService {
  private resolvedPython: PythonCandidate | null = null;
  private readonly routerScript = path.resolve('scripts', 'tts.py');

  getEngine(language: string): 'kokoro' | 'piper' {
    return LANG_ENGINE[language] ?? 'piper';
  }

  getDefaultVoice(language: string): string {
    return DEFAULT_VOICE[language] ?? language;
  }

  async synthesize(options: {
    text: string;
    language?: string;
    voice?: string;
    outputPath: string;
    onProgress?: (pct: number) => void;
  }): Promise<string> {
    const { text, language = 'en-us', outputPath, onProgress } = options;
    const voice = options.voice ?? this.getDefaultVoice(language);
    const python = await this.resolvePython();

    const args = [
      ...python.args,
      this.routerScript,
      '--text', text,
      '--language', language,
      '--voice', voice,
      '--output', outputPath,
    ];

    await this.runScript(python.executable, args, onProgress);
    return outputPath;
  }

  async listKokoroVoices(): Promise<string[]> {
    // Static list — Kokoro voices are bundled in voices-v1.0.bin
    return [
      'af_heart', 'af_bella', 'af_sarah', 'af_sky', 'af_nova', 'af_alloy',
      'af_jessica', 'af_river',
      'am_adam', 'am_michael', 'am_echo', 'am_eric', 'am_liam', 'am_onyx',
      'bf_emma', 'bf_isabella', 'bf_alice', 'bf_lily',
      'bm_george', 'bm_lewis', 'bm_daniel', 'bm_fable',
    ];
  }

  async isKokoroReady(): Promise<boolean> {
    const { existsSync } = await import('fs');
    const kokoroDir = path.resolve('scripts', 'kokoro');
    return existsSync(path.join(kokoroDir, 'kokoro-v1.0.onnx'))
      && existsSync(path.join(kokoroDir, 'voices-v1.0.bin'));
  }

  async listPiperVoices(): Promise<string[]> {
    const voicesDir = path.resolve('scripts', 'voices');
    try {
      const { readdirSync, existsSync } = await import('fs');
      if (!existsSync(voicesDir)) return [];
      return readdirSync(voicesDir)
        .filter(f => f.endsWith('.onnx'))
        .map(f => f.replace('.onnx', ''));
    } catch {
      return [];
    }
  }

  private async resolvePython(): Promise<PythonCandidate> {
    if (this.resolvedPython) return this.resolvedPython;

    for (const candidate of PYTHON_CANDIDATES) {
      try {
        await this.runScript(candidate.executable, [...candidate.args, '--version']);
        this.resolvedPython = candidate;
        return candidate;
      } catch {
        // try next
      }
    }
    throw new Error('Python not found. Tried: python, py -3, py.');
  }

  private runScript(
    executable: string,
    args: string[],
    onProgress?: (pct: number) => void,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const proc = spawn(executable, args);
      let stderr = '';

      proc.stderr.on('data', (chunk: Buffer) => {
        const text = chunk.toString();
        stderr += text;
        if (!onProgress) return;
        for (const line of text.split(/\r?\n/)) {
          if (!line.startsWith('PROGRESS ')) continue;
          try {
            const p = JSON.parse(line.slice('PROGRESS '.length)) as { percent: number };
            onProgress(p.percent);
          } catch {
            // ignore malformed progress lines
          }
        }
      });

      proc.on('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'ENOENT') {
          reject(new Error(`Executable not found: ${executable}`));
        } else {
          reject(new Error(`Process error: ${err.message}`));
        }
      });

      proc.on('close', (code) => {
        if (code === 0) {
          resolve();
          return;
        }
        const msg = stderr.trim();
        // Surface user-friendly install errors from the Python scripts
        if (msg.includes('ERROR:')) {
          const errLine = msg.split('\n').find(l => l.startsWith('ERROR:')) ?? msg;
          reject(new Error(errLine.replace('ERROR: ', '')));
        } else {
          reject(new Error(`TTS exited with code ${code}: ${msg.slice(-300)}`));
        }
      });
    });
  }
}
