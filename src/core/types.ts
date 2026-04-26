export type JobStatus = 'pending' | 'running' | 'completed' | 'failed';

export type ThermalState = 'nominal' | 'serious' | 'critical';
export type ProcessingMode = 'TURBO' | 'SILENT';
export type OutputMode = 'normal' | 'reels' | 'both';
export type SourceType = 'camera' | 'screen';

export interface WebcamRegion {
  x: number;
  y: number;
  width: number;
  height: number;
  corner: 'tl' | 'tr' | 'bl' | 'br';
}

export interface SystemProfile {
  os: string;
  cpuCores: number;
  totalMemoryGB: number;
  gpu: 'NVENC' | 'Metal' | 'None';
  thermalState: ThermalState;
}

export interface Job {
  id: string;
  status: JobStatus;
  progress: number; // 0-100
  currentStep: string;
  isCancelled: boolean;
  mode?: ProcessingMode;
  outputMode?: OutputMode;
  sourceType?: SourceType;
  inputVideoPath?: string;
  outputDir?: string;
  hardware?: SystemProfile;
  artifacts?: Record<string, any>;
}

export interface Model {
  name: string;
  isLoaded: boolean;
  memoryUsage: number;
  persist?: boolean;
}

export interface LifecycleController {
  loadModel(modelName: string): Promise<void>;
  unloadModel(modelName: string): Promise<void>;
  runJob(jobId: string, videoPath: string, outputDir: string): Promise<void>;
}
