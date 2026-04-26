import { Job, ProcessingMode, OutputMode, SourceType, SystemProfile } from '../core/types';
import { v4 as uuidv4 } from 'uuid';

export class JobManager {
  private jobs: Map<string, Job> = new Map();

  createJob(options: {
    initialStep?: string;
    mode?: ProcessingMode;
    outputMode?: OutputMode;
    sourceType?: SourceType;
    hardware?: SystemProfile;
    inputVideoPath?: string;
    outputDir?: string;
  } = {}): Job {
    const id = uuidv4();
    const job: Job = {
      id,
      status: 'pending',
      progress: 0,
      currentStep: options.initialStep || 'Initializing',
      isCancelled: false,
      ...(options.mode !== undefined && { mode: options.mode }),
      ...(options.outputMode !== undefined && { outputMode: options.outputMode }),
      ...(options.sourceType !== undefined && { sourceType: options.sourceType }),
      ...(options.inputVideoPath !== undefined && { inputVideoPath: options.inputVideoPath }),
      ...(options.outputDir !== undefined && { outputDir: options.outputDir }),
      ...(options.hardware !== undefined && { hardware: options.hardware }),
    };
    this.jobs.set(id, job);
    return job;
  }

  getJob(id: string): Job | undefined {
    return this.jobs.get(id);
  }

  updateJob(id: string, updates: Partial<Job>): Job | undefined {
    const job = this.jobs.get(id);
    if (!job) return undefined;

    const updatedJob = { ...job, ...updates };
    this.jobs.set(id, updatedJob);
    return updatedJob;
  }

  cancelJob(id: string): boolean {
    const job = this.jobs.get(id);
    if (!job) return false;

    job.isCancelled = true;
    return true;
  }

  completeJob(id: string): Job | undefined {
    return this.updateJob(id, {
      status: 'completed',
      progress: 100,
    });
  }

  failJob(id: string): Job | undefined {
    return this.updateJob(id, {
      status: 'failed',
    });
  }

  getAllJobs(): Job[] {
    return Array.from(this.jobs.values());
  }
}
