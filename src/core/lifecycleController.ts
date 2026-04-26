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
import { ReelsRenderer } from '../services/reelsRenderer.js';
import { WebcamDetector } from '../services/webcamDetector.js';
import { ProcessingMode, OutputMode, SourceType } from '../core/types.js';
import { pipelineEvents } from '../core/pipelineEvents.js';

export class LifecycleController {
  private readonly subtitleService = new SubtitleService();
  private readonly audioCleanupService = new AudioCleanupService();
  private readonly reelsRenderer = new ReelsRenderer();
  private readonly webcamDetector = new WebcamDetector();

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

  private stepTimings: Array<{ name: string; startMs: number; endMs?: number }> = [];

  async runJob(jobId: string, videoPath: string, outputDir: string): Promise<void> {
    this.stepTimings = [];

    const job = this.jobManager.getJob(jobId);
    if (!job) {
      throw new Error(`Job ${jobId} not found.`);
    }
    const mode: ProcessingMode = job.mode ?? 'TURBO';
    const outputMode: OutputMode = job.outputMode ?? 'normal';
    const sourceType: SourceType = job.sourceType ?? 'camera';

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

      // ── Cache tier checks ────────────────────────────────────────────────
      const clipsReady = fs.existsSync(plannedClipsPath) && fs.existsSync(transcriptPath);
      const transcriptReady = !clipsReady && fs.existsSync(transcriptPath) && fs.existsSync(energyMapPath);

      let transcript: any[];
      let clips: any[];

      if (clipsReady) {
        // ── TIER 1: clips already planned ───────────────────────────────────
        transcript = JSON.parse(fs.readFileSync(transcriptPath, 'utf8'));
        clips = JSON.parse(fs.readFileSync(plannedClipsPath, 'utf8'));
        console.log(`[Lifecycle] Cache hit — ${clips.length} planned clips + transcript found. Skipping transcription and scoring.`);
        await this.step(jobId, 'Loaded from cache — skipping to render', 80);

      } else {
        // ── TIER 2 or FULL: build clips from scratch (or partial cache) ─────
        let energyMap: any;

        if (transcriptReady) {
          // Transcript + energy already on disk — skip Whisper entirely
          transcript = JSON.parse(fs.readFileSync(transcriptPath, 'utf8'));
          energyMap = JSON.parse(fs.readFileSync(energyMapPath, 'utf8'));
          console.log(`[Lifecycle] Transcript + energy cached (${transcript.length} segments). Skipping transcription.`);
          await this.step(jobId, 'Loaded transcript from cache', 38);
        } else {
          // ── FULL: run Whisper + audio analysis ───────────────────────────
          await this.transcriptionService.verifyEnvironment();

          if (this.checkCancelled(jobId)) return;
          await this.step(jobId, 'Loading Whisper for transcription', 10);
          await this.modelManager.loadModel('Whisper');

          if (this.checkCancelled(jobId)) return;
          await this.step(jobId, 'Transcribing audio and analyzing energy...', 30);
          const [rawTranscript, rawEnergyMap] = await Promise.all([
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
          transcript = rawTranscript;
          energyMap = rawEnergyMap;

          console.log(`Transcription completed. Found ${transcript.length} segments.`);
          fs.writeFileSync(transcriptPath, JSON.stringify(transcript, null, 2));
          console.log(`Transcript saved to ${transcriptPath}`);

          if (this.checkCancelled(jobId)) return;
          await this.step(jobId, 'Unloading Whisper', 42);
          await this.modelManager.unloadModel('Whisper');

          console.log(`[Lifecycle] Settling memory for 5 seconds...`);
          await new Promise(resolve => setTimeout(resolve, 5000));
        }

        // Segmentation (fast, always run when building clips)
        if (this.checkCancelled(jobId)) return;
        await this.step(jobId, 'Segmenting transcript...', 38);
        const segments = this.segmenter.splitAndSave(transcript, segmentsPath);
        const enrichedSegments = segments.map((segment) => {
          const energy = this.audioAnalyzer.getEnergyForSegment(segment, energyMap);
          return { ...segment, energy: energy.energy, energyType: energy.type };
        });
        fs.writeFileSync(segmentsPath, JSON.stringify(enrichedSegments, null, 2));
        this.jobManager.updateJob(jobId, {
          artifacts: { ...(this.jobManager.getJob(jobId)?.artifacts ?? {}), transcript, segments: enrichedSegments, energyMap },
        });

        if (this.checkCancelled(jobId)) return;
        await this.step(jobId, 'Filtering top segments...', 48);
        const filteredSegments = this.fastFilter.filterSegments(enrichedSegments, energyMap);
        console.log(`[FastFilter] ${enrichedSegments.length} segments -> ${filteredSegments.length} after filter`);

        // Scoring — check cache before loading Gemma
        let segmentScores: any;
        let scoredFromCache = false;
        if (fs.existsSync(segmentScoresPath)) {
          try {
            const cached = JSON.parse(fs.readFileSync(segmentScoresPath, 'utf8'));
            if (Array.isArray(cached) && cached.length === filteredSegments.length) {
              console.log(`[Lifecycle] Reusing ${cached.length} scores from cache. Skipping Gemma.`);
              segmentScores = cached;
              scoredFromCache = true;
            } else {
              console.log(`[Lifecycle] Cached scores invalid or mismatched. Re-scoring...`);
            }
          } catch { /* fall through to score */ }
        }

        if (!scoredFromCache) {
          if (this.checkCancelled(jobId)) return;
          await this.step(jobId, 'Loading Gemma for scoring', 50);
          await this.modelManager.loadModel('Gemma', true);
          await this.scorer.warmUp();

          if (this.checkCancelled(jobId)) return;
          await this.step(jobId, 'Scoring transcription content...', 70);
          console.log(`[Lifecycle] Scoring ${filteredSegments.length} segments in chunks...`);
          try {
            segmentScores = await this.scorer.scoreAll(filteredSegments);
          } catch (e: any) {
            console.warn(`[LifecycleController] LLM scoring unavailable — using energy-based fallback. (${e.message})`);
            segmentScores = filteredSegments.map(seg => ({
              ...seg,
              score: seg.energy ?? 5,
              reason: 'energy-based fallback',
            }));
          }
          fs.writeFileSync(segmentScoresPath, JSON.stringify(segmentScores, null, 2));

          await this.step(jobId, 'Unloading Gemma', 90);
          await this.modelManager.unloadModel('Gemma');
        }

        this.jobManager.updateJob(jobId, {
          artifacts: { ...(this.jobManager.getJob(jobId)?.artifacts ?? {}), segmentScores },
        });

        if (this.checkCancelled(jobId)) return;
        await this.step(jobId, 'Selecting clips...', 80);
        clips = this.clipPlanner.planClips(segmentScores);
        fs.writeFileSync(plannedClipsPath, JSON.stringify(clips, null, 2));
        this.jobManager.updateJob(jobId, {
          artifacts: { ...(this.jobManager.getJob(jobId)?.artifacts ?? {}), clips },
        });
      }

      // ── SHARED RENDER STAGE ──────────────────────────────────────────────
      if (this.checkCancelled(jobId)) return;
      await this.step(jobId, 'Generating subtitles...', 83);
      fs.mkdirSync(clipsOutputDir, { recursive: true });
      clips.forEach((clip, i) => {
        if (outputMode !== 'reels') {
          const assPath = path.join(clipsOutputDir, `clip_${i}.ass`);
          this.subtitleService.generateClipASS(transcript, clip, assPath);
          clip.assPath = assPath;
        }
        if (outputMode === 'reels' || outputMode === 'both') {
          const reelsAssPath = path.join(clipsOutputDir, `clip_${i}_reels.ass`);
          this.subtitleService.generateReelsASS(transcript, clip, reelsAssPath);
          clip.reelsAssPath = reelsAssPath;
        }
      });

      let webcamRegion: import('../core/types.js').WebcamRegion | null = null;
      if ((outputMode === 'reels' || outputMode === 'both') && sourceType === 'screen') {
        await this.step(jobId, 'Detecting webcam region...', 84);
        webcamRegion = await this.webcamDetector.detect(videoPath);
        clips.forEach((clip) => { clip.webcamRegion = webcamRegion; });
      }

      const jobData = this.jobManager.getJob(jobId);
      const limit = pLimit(2);
      let finalClips: string[] = [];

      if (outputMode !== 'reels') {
        if (this.checkCancelled(jobId)) return;
        await this.step(jobId, 'Cutting preview clips...', 85);
        const files = await this.videoCutter.cutClips(videoPath, clips, clipsOutputDir);
        fs.writeFileSync(clipFilesPath, JSON.stringify(files, null, 2));
        this.jobManager.updateJob(jobId, {
          artifacts: { ...(this.jobManager.getJob(jobId)?.artifacts ?? {}), files },
        });

        if (this.checkCancelled(jobId)) return;
        await this.step(jobId, 'Rendering final clips...', 92);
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
              return null;
            }
          }),
        );
        finalClips = (await Promise.all(finalClipsPromises)).filter((p): p is string => p !== null);
        this.jobManager.updateJob(jobId, {
          artifacts: { ...(this.jobManager.getJob(jobId)?.artifacts ?? {}), finalClips },
        });
      }

      if (outputMode === 'reels' || outputMode === 'both') {
        if (this.checkCancelled(jobId)) return;
        await this.step(jobId, 'Rendering reels clips...', 97);

        const reelsLimit = pLimit(2);
        const reelsClipsPromises = clips.map((clip, i) =>
          reelsLimit(async () => {
            const clipId = `${jobId}_clip_${i}`;
            console.log(`[Reels] Rendering clip ${i + 1}/${clips.length} (${sourceType})...`);
            try {
              const rendered = await this.reelsRenderer.process({
                videoPath,
                startTime: clip.start,
                duration: clip.duration,
                clipId,
                ...(jobData?.hardware !== undefined && { hardware: jobData.hardware }),
                outputDir,
                ...(clip.reelsAssPath !== undefined && { assPath: clip.reelsAssPath }),
                sourceType,
                ...(clip.webcamRegion !== undefined && { webcamRegion: clip.webcamRegion }),
              });
              const reelsFinalPath = rendered.replace(/_reels_output\.mp4$/, '_reels.mp4');
              return await this.audioCleanupService.cleanClip(rendered, transcript, clip, reelsFinalPath);
            } catch (e: any) {
              console.error(`[Reels] Failed to render clip ${i}: ${e.message}`);
              return null;
            }
          }),
        );

        const reelsClips = (await Promise.all(reelsClipsPromises)).filter((p): p is string => p !== null);
        this.jobManager.updateJob(jobId, {
          artifacts: { ...(this.jobManager.getJob(jobId)?.artifacts ?? {}), reelsClips },
        });
      }

      this.printTimingTable();
      this.jobManager.completeJob(jobId);
      pipelineEvents.emit('job:complete', { jobId, timings: this.stepTimings });
      console.log(`Job ${jobId} completed successfully.`);
    } catch (error: any) {
      console.error(`Job ${jobId} failed: ${error.message}`);
      this.jobManager.failJob(jobId);
      pipelineEvents.emit('job:error', { jobId, error: error.message });
    }
  }

  private async step(jobId: string, stepName: string, progress: number): Promise<void> {
    const now = Date.now();
    const prev = this.stepTimings[this.stepTimings.length - 1];
    if (prev && prev.endMs === undefined) prev.endMs = now;
    this.stepTimings.push({ name: stepName, startMs: now });
    console.log(`[Step Update] ${stepName} - ${progress}%`);
    this.jobManager.updateJob(jobId, { currentStep: stepName, progress });
    pipelineEvents.emit('job:step', { jobId, step: stepName, progress, timings: this.stepTimings });
    await this.simulateWork(500);
  }

  private printTimingTable(): void {
    const prev = this.stepTimings[this.stepTimings.length - 1];
    if (prev && prev.endMs === undefined) prev.endMs = Date.now();

    const pad = (s: string, n: number) => s.padEnd(n);
    const lpad = (s: string, n: number) => s.padStart(n);
    const sep = `+${'-'.repeat(46)}+${'-'.repeat(12)}+`;
    console.log('\n' + sep);
    console.log(`| ${pad('Pipeline Step', 44)} | ${pad('Duration', 10)} |`);
    console.log(sep);
    for (const t of this.stepTimings) {
      const dur = t.endMs !== undefined
        ? ((t.endMs - t.startMs) / 1000).toFixed(1) + 's'
        : 'running';
      console.log(`| ${pad(t.name, 44)} | ${lpad(dur, 10)} |`);
    }
    console.log(sep + '\n');
  }

  private checkCancelled(jobId: string): boolean {
    const job = this.jobManager.getJob(jobId);
    if (job?.isCancelled) {
      console.log(`Job ${jobId} cancellation detected. Stopping pipeline.`);
      this.jobManager.updateJob(jobId, { status: 'failed', currentStep: 'Cancelled' });
      return true;
    }
    return false;
  }

  private simulateWork(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
