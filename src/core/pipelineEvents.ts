import { EventEmitter } from 'events';

export interface StepEvent {
  jobId: string;
  step: string;
  progress: number;
  timings: Array<{ name: string; startMs: number; endMs?: number }>;
}

export interface JobCompleteEvent { jobId: string; timings: Array<{ name: string; startMs: number; endMs?: number }>; }
export interface JobErrorEvent   { jobId: string; error: string; }
export interface JobStartEvent   { jobId: string; videoId: string; outputMode: string; sourceType: string; }

class PipelineEventBus extends EventEmitter {}
export const pipelineEvents = new PipelineEventBus();
