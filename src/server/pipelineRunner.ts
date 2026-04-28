import path from 'path';
import { JobManager } from '../services/jobManager.js';
import { sharedModelManager } from '../services/sharedModelManager.js';
import { Renderer } from '../services/renderer.js';
import { TranscriptionService } from '../services/transcriptionService.js';
import { Segmenter } from '../services/segmenter.js';
import { AudioAnalyzer } from '../services/audioAnalyzer.js';
import { FastFilter } from '../services/fastFilter.js';
import { LLMService } from '../services/llmService.js';
import { Scorer } from '../services/scorer.js';
import { ClipPlanner } from '../services/clipPlanner.js';
import { VideoCutter } from '../services/videoCutter.js';
import { LifecycleController } from '../core/lifecycleController.js';
import { SysReporter } from '../services/sysReporter.js';
import { pipelineEvents } from '../core/pipelineEvents.js';
import type { OutputMode, SourceType } from '../core/types.js';

interface QueuedJob {
  jobId: string;
  videoPath: string;
  outputDir: string;
}

class PipelineRunner {
  private jobManager!: JobManager;
  private controller!: LifecycleController;
  private sysReporter!: SysReporter;
  private queue: QueuedJob[] = [];
  private running = false;
  private ready = false;

  async init(): Promise<void> {
    if (this.ready) return;
    this.sysReporter = new SysReporter();
    this.jobManager = new JobManager();
    const modelManager = sharedModelManager;
    const renderer = new Renderer();
    const transcriptionService = new TranscriptionService();
    const segmenter = new Segmenter();
    const audioAnalyzer = new AudioAnalyzer();
    const fastFilter = new FastFilter();
    const llmService = new LLMService();
    console.log('[PipelineRunner] Warming up LLM...');
    await llmService.warmUp();
    const scorer = new Scorer(llmService);
    const clipPlanner = new ClipPlanner();
    const videoCutter = new VideoCutter();
    this.controller = new LifecycleController(
      this.jobManager, modelManager, renderer, transcriptionService,
      segmenter, audioAnalyzer, fastFilter, scorer, clipPlanner, videoCutter,
    );
    this.ready = true;
    console.log('[PipelineRunner] Ready.');
  }

  startJob(videoPath: string, outputDir: string, outputMode: OutputMode, sourceType: SourceType): string {
    const profile = this.sysReporter.getSystemProfile();
    const mode = this.sysReporter.recommendMode(profile);
    const videoId = path.basename(outputDir);

    const job = this.jobManager.createJob({
      initialStep: `Process ${path.basename(videoPath)}`,
      mode,
      outputMode,
      sourceType,
      hardware: profile,
      inputVideoPath: videoPath,
      outputDir,
    });

    pipelineEvents.emit('job:start', { jobId: job.id, videoId, outputMode, sourceType });
    this.queue.push({ jobId: job.id, videoPath, outputDir });
    if (!this.running) this.drain();
    return job.id;
  }

  getJob(jobId: string) { return this.jobManager.getJob(jobId); }
  getAllJobs() { return this.jobManager.getAllJobs?.() ?? []; }

  cancelJob(jobId: string): void { this.jobManager.cancelJob(jobId); }

  private async drain(): Promise<void> {
    this.running = true;
    while (this.queue.length > 0) {
      const item = this.queue.shift()!;
      try {
        await this.controller.runJob(item.jobId, item.videoPath, item.outputDir);
      } catch (e: any) {
        console.error(`[PipelineRunner] Job ${item.jobId} threw:`, e.message);
      }
    }
    this.running = false;
  }
}

export const pipelineRunner = new PipelineRunner();
