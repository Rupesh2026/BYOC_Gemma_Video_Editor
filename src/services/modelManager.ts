import { Model } from '../core/types';

export class ModelManager {
  private loadedModel: Model | null = null;
  private models: Map<string, number> = new Map([
    ['Gemma', 2048],   // MB
    ['Whisper', 1024], // MB
    ['Llama', 4096],   // MB
  ]);

  // Records which model slot is active and enforces the single-model-at-a-time
  // constraint. Actual loading is done by TranscriptionService (Whisper via
  // Python subprocess) and LLMService (Gemma via Ollama HTTP).
  loadModel(name: string, persist: boolean = false): void {
    console.log(`Activating model slot: ${name}${persist ? ' (persistent)' : ''}`);

    const memoryUsage = this.models.get(name);
    if (!memoryUsage) {
      throw new Error(`Model ${name} not found in registry.`);
    }

    if (this.loadedModel && this.loadedModel.name !== name) {
      console.log(`Releasing model slot: ${this.loadedModel.name}`);
      this.unloadModel(this.loadedModel.name);
    }

    this.loadedModel = { name, isLoaded: true, memoryUsage, persist };
    console.log(`Model slot active: ${name} (${memoryUsage}MB reserved)`);
  }

  unloadModel(name: string): void {
    if (!this.loadedModel || this.loadedModel.name !== name) {
      console.log(`Model slot ${name} is not active — nothing to release.`);
      return;
    }

    if (this.loadedModel.persist) {
      console.log(`Model ${name} is persistent — keeping slot to avoid VRAM swap-in latency.`);
      return;
    }

    this.loadedModel = null;
    console.log(`Model slot released: ${name}`);
  }

  getLoadedModel(): Model | null {
    return this.loadedModel;
  }

  getAvailableModels(): string[] {
    return Array.from(this.models.keys());
  }
}
