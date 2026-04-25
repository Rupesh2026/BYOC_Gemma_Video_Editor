import fs from 'fs';
import path from 'path';
import pLimit from 'p-limit';
import { JobManager } from '../services/jobManager.js';
import { ModelManager } from '../services/modelManager.js';
import { Renderer } from '../services/renderer.js';
import { TranscriptionService } from '../services/transcriptionService.js';
import { Segmenter } from '../services/segmenter.js';
import { AudioAnalyzer } from '../services/audioAnalyzer.js';
import { FastFilter } from '../services/fastFilter.js';
import { Scorer } from '../services/scorer.js';
import { ClipPlanner } from '../services/clipPlanner.js';
import { VideoCutter } from '../services/videoCutter.js';
import { SubtitleService } from '../services/subtitleService';
import { AudioCleanupService } from '../services/audioCleanupService.js';
import { ProcessingMode } from '../core/types.js';

export class LifecycleController {
  private readonly subtitleService = new SubtitleService();
  private readonly audioCleanupService = new AudioCleanupService();

  constructor(
    private jobManager: JobManager,
    private modelManager: ModelManager,
    private renderer: Renderer,
    private transcriptionService: TranscriptionService,
    private segmenter: Segmenter,
    private audioAnalyzer: AudioAnalyzer,
    private fastFilter: FastFilter,
    private scorer: Scorer,
    private clipPlanner: ClipPlanner,
    private videoCutter: VideoCutter,
  ) {}

  async runJob(jobId: string, videoPath: string, outputDir: string): Promise<void> {
    const job = this.jobManager.getJob(jobId);
    if (!job) {
      throw new Error(`Job ${jobId} not found.`);
    }
    const mode: ProcessingMode = job.mode ?? 'TURBO';

    const tempDir = path.join('temp', jobId);
    const transcriptPath = path.join(outputDir, 'transcript.json');
    const segmentsPath = path.join(outputDir, 'segments.json');
    const energyMapPath = path.join(outputDir, 'EnergyMap.json');
    const segmentScoresPath = path.join(outputDir, 'segmentScores.json');
    const plannedClipsPath = path.join(outputDir, 'plannedClips.json');
    const clipFilesPath = path.join(outputDir, 'clipFiles.json');
    const clipsOutputDir = path.join(outputDir, 'clips');
    const audioPath = path.join(tempDir, 'audio.wav');

    fs.mkdirSync(outputDir, { recursive: true });
    fs.mkdirSync(tempDir, { recursive: true });

    try {
      this.jobManager.updateJob(jobId, {
        status: 'running',
        currentStep: 'Starting pipeline',
        ...(videoPath !== undefined && { inputVideoPath: videoPath }),
        ...(outputDir !== undefined && { outputDir }),
      });
      console.log(`Pipeline started for job ${jobId} on ${videoPath}`);

      await this.transcriptionService.verifyEnvironment();

      if (this.checkCancelled(jobId)) return;
      await this.step(jobId, 'Loading Whisper for transcription', 10);
      await this.modelManager.loadModel('Whisper');

      if (this.checkCancelled(jobId)) return;
      await this.step(jobId, 'Transcribing audio and analyzing energy...', 30);
      const [transcript, energyMap] = await Promise.all([
        this.transcriptionService.transcribe(videoPath, {
          mode,
          onProgress: (event) => {
            const percent = event.totalChunks > 0 ? Math.round((event.chunk / event.totalChunks) * 100) : 0;
            const progress = 30 + Math.min(8, Math.round(percent * 0.08));
            this.jobManager.updateJob(jobId, {
              currentStep: `Transcribing chunk ${event.chunk}/${event.totalChunks} with ${event.model} (${percent}%)`,
              progress,
            });
          },
        }),
        this.audioAnalyzer.analyzeAndSave(videoPath, audioPath, energyMapPath),
      ]);

      console.log(`Transcription completed. Found ${transcript.length} segments.`);
      fs.writeFileSync(transcriptPath, JSON.stringify(transcript, null, 2));
      console.log(`Transcript saved to ${transcriptPath}`);

      if (this.checkCancelled(jobId)) return;
      await this.step(jobId, 'Segmenting transcript...', 38);
      const segments = this.segmenter.splitAndSave(transcript, segmentsPath);

      const enrichedSegments = segments.map((segment) => {
        const energy = this.audioAnalyzer.getEnergyForSegment(segment, energyMap);

        return {
          ...segment,
          energy: energy.energy,
          energyType: energy.type,
        };
      });

      fs.writeFileSync(segmentsPath, JSON.stringify(enrichedSegments, null, 2));
      this.jobManager.updateJob(jobId, {
        artifacts: { ...(this.jobManager.getJob(jobId)?.artifacts ?? {}), transcript, segments: enrichedSegments, energyMap },
      });

      if (this.checkCancelled(jobId)) return;
      await this.step(jobId, 'Unloading Whisper', 42);
      await this.modelManager.unloadModel('Whisper');

      // Memory Settlement: Give the OS and GPU driver time to actually
      // reclaim VRAM and settle page files before Gemma attempts to load.
      console.log(`[Lifecycle] Settling memory for 5 seconds...`);
      await new Promise(resolve => setTimeout(resolve, 5000));

      if (this.checkCancelled(jobId)) return;

      if (this.checkCancelled(jobId)) return;
      await this.step(jobId, 'Filtering top segments...', 48);
      const filteredSegments = this.fastFilter.filterSegments(enrichedSegments, energyMap);
      console.log(`[FastFilter] ${enrichedSegments.length} segments -> ${filteredSegments.length} after filter`);

      if (this.checkCancelled(jobId)) return;
      await this.step(jobId, 'Loading Gemma for scoring', 50);
      await this.modelManager.loadModel('Gemma', true);
      await this.scorer.warmUp();

      if (this.checkCancelled(jobId)) return;
      await this.step(jobId, 'Scoring transcription content...', 70);
      console.log(`[Lifecycle] Scoring ${filteredSegments.length} segments in chunks...`);
      let segmentScores;
      try {
        if (fs.existsSync(segmentScoresPath)) {
          console.log(`[Lifecycle] Found existing scores at ${segmentScoresPath}. Attempting to reuse...`);
          const existingScores = JSON.parse(fs.readFileSync(segmentScoresPath, 'utf8'));
          if (Array.isArray(existingScores) && existingScores.length === filteredSegments.length) {
            console.log(`[Lifecycle] Reusing ${existingScores.length} scores from cache.`);
            segmentScores = existingScores;
          } else {
            console.log(`[Lifecycle] Cached scores invalid or mismatched. Re-scoring...`);
            segmentScores = await this.scorer.scoreAll(filteredSegments);
          }
        } else {
          segmentScores = await this.scorer.scoreAll(filteredSegments);
        }
      } catch (e: any) {
        console.warn(`[LifecycleController] LLM scoring unavailable - using energy-based fallback scores. (${e.message})`);
        segmentScores = filteredSegments.map(seg => ({
          ...seg,
          score: seg.energy ?? 5,
          reason: 'energy-based fallback',
        }));
      }
      fs.writeFileSync(segmentScoresPath, JSON.stringify(segmentScores, null, 2));

      this.jobManager.updateJob(jobId, {
        artifacts: { ...(this.jobManager.getJob(jobId)?.artifacts ?? {}), segmentScores },
      });

      if (this.checkCancelled(jobId)) return;
      await this.step(jobId, 'Selecting clips...', 80);
      const clips = this.clipPlanner.planClips(segmentScores);
      fs.writeFileSync(plannedClipsPath, JSON.stringify(clips, null, 2));

      this.jobManager.updateJob(jobId, {
        artifacts: { ...(this.jobManager.getJob(jobId)?.artifacts ?? {}), clips },
      });

      if (this.checkCancelled(jobId)) return;
      await this.step(jobId, 'Generating subtitles...', 83);
      fs.mkdirSync(clipsOutputDir, { recursive: true });
      clips.forEach((clip, i) => {
        const assPath = path.join(clipsOutputDir, `clip_${i}.ass`);
        this.subtitleService.generateClipASS(transcript, clip, assPath);
        clip.assPath = assPath;
      });

      if (this.checkCancelled(jobId)) return;
      await this.step(jobId, 'Cutting preview clips...', 85);
      const files = await this.videoCutter.cutClips(videoPath, clips, clipsOutputDir);
      fs.writeFileSync(clipFilesPath, JSON.stringify(files, null, 2));

      this.jobManager.updateJob(jobId, {
        artifacts: { ...(this.jobManager.getJob(jobId)?.artifacts ?? {}), files },
      });

      if (this.checkCancelled(jobId)) return;
      await this.step(jobId, 'Unloading Gemma', 90);
      await this.modelManager.unloadModel('Gemma');

      if (this.checkCancelled(jobId)) return;
      await this.step(jobId, 'Rendering final clips...', 95);

      const jobData = this.jobManager.getJob(jobId);
      const limit = pLimit(2);
      const finalClipsPromises = clips.map((clip, i) =>
        limit(async () => {
          const clipId = `${jobId}_clip_${i}`;
          console.log(`Rendering clip ${i + 1}/${clips.length} (Start: ${clip.start}s, Duration: ${clip.duration}s)...`);
          try {
            const rendered = await this.renderer.process(videoPath, clipId, jobData?.hardware, clip.start, clip.duration, outputDir, clip.assPath);
            const cleanedPath = rendered.replace(/_output\.mp4$/, '_clean.mp4');
            return await this.audioCleanupService.cleanClip(rendered, transcript, clip, cleanedPath);
          } catch (e: any) {
            console.error(`Failed to render clip ${i} (ID: ${clipId}): ${e.message}`);
            if (e.message.includes('Rendering failed')) {
              console.error(`Detailed FFmpeg Error: ${e.message}`);
            }
            return null;
          }
        }),
      );

      const finalClips = (await Promise.all(finalClipsPromises)).filter(path => path !== null);

      this.jobManager.updateJob(jobId, {
        artifacts: { ...(this.jobManager.getJob(jobId)?.artifacts ?? {}), finalClips },
      });

      this.jobManager.completeJob(jobId);
      console.log(`Job ${jobId} completed successfully.`);
    } catch (error: any) {
      console.error(`Job ${jobId} failed: ${error.message}`);
      this.jobManager.failJob(jobId);
    }
  }

  private async step(jobId: string, stepName: string, progress: number): Promise<void> {
    console.log(`[Step Update] ${stepName} - ${progress}%`);
    this.jobManager.updateJob(jobId, {
      currentStep: stepName,
      progress,
    });
    await this.simulateWork(500);
  }

  private checkCancelled(jobId: string): boolean {
    const job = this.jobManager.getJob(jobId);
    if (job?.isCancelled) {
      console.log(`Job ${jobId} cancellation detected. Stopping pipeline.`);
      this.jobManager.updateJob(jobId, {
        status: 'failed',
        currentStep: 'Cancelled',
      });
      return true;
    }
    return false;
  }

  private simulateWork(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
