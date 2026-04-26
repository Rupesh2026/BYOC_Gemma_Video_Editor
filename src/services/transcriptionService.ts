import path from "path";
import { spawn } from "child_process";
import { ProcessingMode } from "../core/types.js";

export interface WordTimestamp {
  word: string;
  start: number;
  end: number;
}

export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
  words?: WordTimestamp[];
}

interface PythonCommand {
  executable: string;
  args: string[];
  label: string;
}

interface TranscriptionProgressEvent {
  chunk: number;
  totalChunks: number;
  secondsProcessed: number;
  totalSeconds: number;
  model: string;
}

export interface TranscriptionOptions {
  mode?: ProcessingMode;
  onProgress?: (event: TranscriptionProgressEvent) => void;
}

const PYTHON_CANDIDATES: PythonCommand[] = [
  { executable: "python", args: [], label: "python" },
  { executable: "py", args: ["-3"], label: "py -3" },
  { executable: "py", args: [], label: "py" },
];

function getModelForMode(mode: ProcessingMode): string {
  return mode === "SILENT" ? "base" : "tiny";
}

function getChunkSecondsForMode(mode: ProcessingMode): number {
  return mode === "SILENT" ? 900 : 300;
}

export class TranscriptionService {
  private resolvedPython: PythonCommand | null = null;

  async verifyEnvironment(): Promise<void> {
    await this.resolvePythonCommand();
  }

  async transcribe(videoPath: string, options: TranscriptionOptions = {}): Promise<TranscriptSegment[]> {
    const python = await this.resolvePythonCommand();
    const scriptPath = path.resolve("scripts", "transcribe.py");
    const mode = options.mode ?? "TURBO";
    const output = await this.runProcess(
      python.executable,
      [
        ...python.args,
        scriptPath,
        videoPath,
        "--mode",
        mode,
        "--model",
        getModelForMode(mode),
        "--chunk-seconds",
        getChunkSecondsForMode(mode).toString(),
      ],
      `transcription via ${python.label}`,
      options.onProgress,
    );

    try {
      return JSON.parse(output) as TranscriptSegment[];
    } catch (error) {
      throw new Error(`Failed to parse transcription JSON from Python script: ${error}`);
    }
  }

  private async resolvePythonCommand(): Promise<PythonCommand> {
    if (this.resolvedPython) {
      return this.resolvedPython;
    }

    const failures: string[] = [];

    for (const candidate of PYTHON_CANDIDATES) {
      try {
        await this.runProcess(
          candidate.executable,
          [...candidate.args, "--version"],
          `python preflight (${candidate.label})`,
        );
        this.resolvedPython = candidate;
        console.log(`TranscriptionService: using Python launcher "${candidate.label}"`);
        return candidate;
      } catch (error) {
        failures.push(`${candidate.label}: ${(error as Error).message}`);
      }
    }

    throw new Error(
      "Transcription preflight failed. Could not start Python. " +
      `Tried ${PYTHON_CANDIDATES.map((item) => `"${item.label}"`).join(", ")}. ` +
      `Details: ${failures.join(" | ")}`
    );
  }

  private runProcess(
    executable: string,
    args: string[],
    label: string,
    onProgress?: (event: TranscriptionProgressEvent) => void,
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      const process = spawn(executable, args);

      let stdout = "";
      let stderr = "";

      process.stdout.on("data", (chunk) => {
        stdout += chunk.toString();
      });

      process.stderr.on("data", (chunk) => {
        const text = chunk.toString();
        stderr += text;

        if (!onProgress) {
          return;
        }

        for (const line of text.split(/\r?\n/)) {
          if (!line.startsWith("PROGRESS ")) {
            continue;
          }

          try {
            const payload = JSON.parse(line.slice("PROGRESS ".length)) as TranscriptionProgressEvent;
            onProgress(payload);
          } catch {
            // Ignore malformed progress lines and keep the transcription process running.
          }
        }
      });

      process.on("error", (error: NodeJS.ErrnoException) => {
        if (error.code === "EPERM") {
          reject(new Error(
            `Unable to start ${label}: child-process execution is blocked by the current environment. ` +
            "This app requires permission to spawn local tools such as Python and FFmpeg."
          ));
          return;
        }

        if (error.code === "ENOENT") {
          reject(new Error(`Unable to start ${label}: executable "${executable}" was not found on PATH.`));
          return;
        }

        reject(new Error(`Unable to start ${label}: ${error.message}`));
      });

      process.on("close", (code) => {
        if (code === 0) {
          resolve(stdout.trim());
          return;
        }

        const stderrText = stderr.trim();
        reject(new Error(
          `${label} exited with code ${code}` + (stderrText ? `: ${stderrText}` : "")
        ));
      });
    });
  }
}
