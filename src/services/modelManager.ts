import { Model } from '../core/types';

export class ModelManager {
  private loadedModel: Model | null = null;
  private models: Map<string, number> = new Map([
    ['Gemma', 2048],   // MB
    ['Whisper', 1024], // MB
    ['Llama', 4096],   // MB
  ]);

  async loadModel(name: string, persist: boolean = false): Promise<void> {
    console.log(`Loading model ${name}${persist ? ' (Persistent Mode)' : ''}...`);

    const memoryUsage = this.models.get(name);
    if (!memoryUsage) {
      throw new Error(`Model ${name} not found in registry.`);
    }

    if (this.loadedModel && this.loadedModel.name !== name) {
      console.log(`Currently loaded model ${this.loadedModel.name} must be unloaded first.`);
      await this.unloadModel(this.loadedModel.name);
    }

    // Simulate async loading time
    await new Promise((resolve) => setTimeout(resolve, 1000));

    this.loadedModel = {
      name,
      isLoaded: true,
      memoryUsage,
      persist,
    };

    console.log(`Model ${name} loaded successfully (${memoryUsage}MB).`);
  }

  async unloadModel(name: string): Promise<void> {
    if (!this.loadedModel || this.loadedModel.name !== name) {
      console.log(`Model ${name} is not currently loaded.`);
      return;
    }

    if (this.loadedModel.persist) {
      console.log(`Model ${name} is in persistence mode. Skipping unload to avoid VRAM swap-in latency.`);
      return;
    }

    console.log(`Unloading model ${name}...`);

    // Simulate async unloading time
    await new Promise((resolve) => setTimeout(resolve, 500));

    this.loadedModel = null;
    console.log(`Model ${name} unloaded successfully.`);
  }

  getLoadedModel(): Model | null {
    return this.loadedModel;
  }

  getAvailableModels(): string[] {
    return Array.from(this.models.keys());
  }
}
