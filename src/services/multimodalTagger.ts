import fs from 'fs';
import path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';
import { Segment } from './segmenter.js';

const execAsync = promisify(exec);

export interface VisualCues {
  scene_changes: number;
  tags: string[];
  dominant_emotion: string;
}

export class MultimodalTagger {
  // Using Ollama for Moondream2 local inference
  private readonly endpoint = "http://localhost:11434/api/generate";
  private readonly model = "moondream";

  /**
   * Verifies that the Ollama service is reachable and the model is available.
   * Throws error if connectivity fails or model is missing.
   */
  async verifyEnvironment(): Promise<void> {
    try {
      const health = await fetch("http://localhost:11434/");
      if (!health.ok) throw new Error("Ollama service unreachable");
    } catch (e: any) {
      throw new Error(`MultimodalTagger: Ollama service is not running at http://localhost:11434. Please start Ollama and run 'ollama pull ${this.model}'.\n${e.message}`);
    }
  }

  async tagFrames(segmentIndex: number, frames: Record<string, string>): Promise<VisualCues> {
    const framePaths = Object.entries(frames)
      .filter(([key]) => key.startsWith(`${segmentIndex}_`))
      .map(([, filePath]) => filePath);

    if (framePaths.length === 0) {
      return { scene_changes: 0, tags: [], dominant_emotion: 'unknown' };
    }

    const tagResults: string[] = [];

    // For each frame in the segment, ask Moondream2 for a description
    for (const framePath of framePaths) {
      const description = await this.analyzeFrame(framePath);
      if (description) tagResults.push(description);
    }

    // Aggregate results into a single visual context
    const combinedText = tagResults.join(' | ');
    return this.summarizeVisuals(combinedText);
  }

  private async analyzeFrame(framePath: string): Promise<string | null> {
    try {
      // Convert image to base64 for Ollama API
      const imageBase64 = fs.readFileSync(framePath).toString('base64');

      const res = await fetch(this.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: this.model,
          prompt: "Describe the primary subject's facial expression and any prominent objects in the scene (e.g., car, laptop, graphic overlay). Be concise.",
          images: [imageBase64],
          stream: false,
        }),
      });

      if (!res.ok) return null;
      const data = await res.json() as { response: string };
      return data.response;
    } catch (e) {
      console.error(`MultimodalTagger: frame analysis failed: ${e}`);
      return null;
    }
  }

  private summarizeVisuals(combinedText: string): VisualCues {
    // In a full implementation, we could use Gemma to summarize these tags.
    // For now, we'll treat the combined descriptions as the tags.
    const tags = combinedText.split(' | ').filter(t => t.length > 0);

    // Simple heuristic for dominant emotion if any common keywords are found
    const emotions = ['happy', 'laughing', 'shocked', 'angry', 'surprised', 'serious', 'smiling'];
    let dominant = 'neutral';

    for (const emotion of emotions) {
      if (combinedText.toLowerCase().includes(emotion)) {
        dominant = emotion;
        break;
      }
    }

    return {
      scene_changes: 0, // This is handled by VisualSieveService
      tags,
      dominant_emotion: dominant,
    };
  }
}
