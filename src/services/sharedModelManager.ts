import { ModelManager } from './modelManager.js';

// Single global ModelManager instance shared by both the clip pipeline and the vlog feature.
// Enforces single-model-at-a-time constraint across all features.
export const sharedModelManager = new ModelManager();
