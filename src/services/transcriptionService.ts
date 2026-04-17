import path from "path";
import { spawn } from "child_process";

export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
}

interface PythonCommand {
  executable: string;
  args: string[];
  label: string;
}

const PYTHON_CANDIDATES: PythonCommand[] = [
  { executable: "python", args: [], label: "python" },
  { executable: "py", args: ["-3"], label: "py -3" },
  { executable: "py", args: [], label: "py" },
];

export class TranscriptionService {
  private resolvedPython: PythonCommand | null = null;

  async verifyEnvironment(): Promise<void> {
    await this.resolvePythonCommand();
  }

  async transcribe(videoPath: string): Promise<TranscriptSegment[]> {
    const python = await this.resolvePythonCommand();
    const scriptPath = path.resolve("scripts", "transcribe.py");
    const output = await this.runProcess(
      python.executable,
      [...python.args, scriptPath, videoPath],
      `transcription via ${python.label}`,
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

  private runProcess(executable: string, args: string[], label: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const process = spawn(executable, args);

      let stdout = "";
      let stderr = "";

      process.stdout.on("data", (chunk) => {
        stdout += chunk.toString();
      });

      process.stderr.on("data", (chunk) => {
        stderr += chunk.toString();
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
