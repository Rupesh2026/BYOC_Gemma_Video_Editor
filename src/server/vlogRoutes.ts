import fs from 'fs';
import path from 'path';
import { pipeline } from 'stream/promises';
import { spawn } from 'child_process';
import { v4 as uuidv4 } from 'uuid';
import type { FastifyInstance } from 'fastify';

import { sharedModelManager } from '../services/sharedModelManager.js';
import { VlogService } from '../services/vlogService.js';
import { ScriptService } from '../services/scriptService.js';
import { TTSService, LANGUAGE_OPTIONS, DEFAULT_VOICE } from '../services/ttsService.js';
import { AudioService } from '../services/audioService.js';
import { VlogRenderer } from '../services/vlogRenderer.js';
import { TranscriptionService } from '../services/transcriptionService.js';
import { SubtitleService, LANDSCAPE_FORMAT } from '../services/subtitleService.js';
import { SysReporter } from '../services/sysReporter.js';
import { pipelineEvents } from '../core/pipelineEvents.js';
import type { AudioTrack } from '../core/vlogTypes.js';
import type { ScriptStyle } from '../services/scriptService.js';

export function registerVlogRoutes(fastify: FastifyInstance): void {
  const vlogService = new VlogService();
  const scriptService = new ScriptService();
  const ttsService = new TTSService();
  const audioService = new AudioService(vlogService);
  const vlogRenderer = new VlogRenderer(vlogService);
  const transcriptionService = new TranscriptionService();
  const subtitleService = new SubtitleService();
  const sysReporter = new SysReporter();

  // ── Projects ──────────────────────────────────────────────────────────────

  fastify.get('/api/vlogs', async () => {
    return vlogService.listProjects();
  });

  fastify.post('/api/vlogs', async (req, reply) => {
    const { name } = req.body as { name?: string };
    if (!name || !name.trim()) {
      return reply.code(400).send({ error: 'name is required' });
    }
    return vlogService.createProject(name.trim());
  });

  fastify.get('/api/vlogs/:vlogId', async (req, reply) => {
    const { vlogId } = req.params as { vlogId: string };
    const proj = await vlogService.getProject(vlogId);
    if (!proj) return reply.code(404).send({ error: 'Vlog not found' });
    return proj;
  });

  fastify.patch('/api/vlogs/:vlogId', async (req, reply) => {
    const { vlogId } = req.params as { vlogId: string };
    const updates = req.body as { name?: string; status?: string };
    try {
      return await vlogService.updateProject(vlogId, updates as any);
    } catch (e: any) {
      return reply.code(404).send({ error: e.message });
    }
  });

  fastify.delete('/api/vlogs/:vlogId', async (req, reply) => {
    const { vlogId } = req.params as { vlogId: string };
    await vlogService.deleteProject(vlogId);
    reply.code(204).send();
  });

  // ── Scenes ────────────────────────────────────────────────────────────────

  // Add scene via local path (JSON body)
  fastify.post('/api/vlogs/:vlogId/scenes', async (req, reply) => {
    const { vlogId } = req.params as { vlogId: string };
    const { videoPath } = req.body as { videoPath?: string };

    if (!videoPath || !fs.existsSync(videoPath)) {
      return reply.code(400).send({ error: 'videoPath required and must exist on disk' });
    }

    const fileName = path.basename(videoPath);
    const scene = await vlogService.addScene(vlogId, videoPath, fileName);

    // Probe video duration and update endTime
    const durationS = await audioService.probeDuration(videoPath);
    if (durationS) {
      await vlogService.updateScene(vlogId, scene.id, { endTime: durationS });
    }

    return vlogService.getProject(vlogId);
  });

  // Add scene via file upload (multipart)
  fastify.post('/api/vlogs/:vlogId/scenes/upload', async (req, reply) => {
    const { vlogId } = req.params as { vlogId: string };
    const proj = await vlogService.getProject(vlogId);
    if (!proj) return reply.code(404).send({ error: 'Vlog not found' });

    const data = await req.file();
    if (!data) return reply.code(400).send({ error: 'No file provided' });

    const destDir = vlogService.videosDir(vlogId);
    const dest = path.join(destDir, data.filename);
    await pipeline(data.file as any, fs.createWriteStream(dest));

    const scene = await vlogService.addScene(vlogId, dest, data.filename);

    const durationS = await audioService.probeDuration(dest);
    if (durationS) {
      await vlogService.updateScene(vlogId, scene.id, { endTime: durationS });
    }

    return vlogService.getProject(vlogId);
  });

  fastify.patch('/api/vlogs/:vlogId/scenes/:sceneId', async (req, reply) => {
    const { vlogId, sceneId } = req.params as { vlogId: string; sceneId: string };
    const updates = req.body as Record<string, unknown>;
    try {
      const scene = await vlogService.updateScene(vlogId, sceneId, updates as any);
      return scene;
    } catch (e: any) {
      return reply.code(404).send({ error: e.message });
    }
  });

  fastify.delete('/api/vlogs/:vlogId/scenes/:sceneId', async (req, reply) => {
    const { vlogId, sceneId } = req.params as { vlogId: string; sceneId: string };
    await vlogService.removeScene(vlogId, sceneId);
    reply.code(204).send();
  });

  fastify.post('/api/vlogs/:vlogId/scenes/reorder', async (req, reply) => {
    const { vlogId } = req.params as { vlogId: string };
    const { order } = req.body as { order?: string[] };
    if (!Array.isArray(order)) {
      return reply.code(400).send({ error: 'order must be an array of sceneIds' });
    }
    return vlogService.reorderScenes(vlogId, order);
  });

  // ── Script ────────────────────────────────────────────────────────────────

  fastify.post('/api/vlogs/:vlogId/scenes/:sceneId/script', async (req, reply) => {
    const { vlogId, sceneId } = req.params as { vlogId: string; sceneId: string };
    const { prompt = '', style = 'casual', maxWords = 80, language } = req.body as {
      prompt?: string;
      style?: ScriptStyle;
      maxWords?: number;
      language?: string;
    };

    const proj = await vlogService.getProject(vlogId);
    if (!proj) return reply.code(404).send({ error: 'Vlog not found' });
    const scene = proj.scenes.find(s => s.id === sceneId);
    if (!scene) return reply.code(404).send({ error: 'Scene not found' });

    const sceneContext = prompt || `Video scene: ${scene.videoFile}`;
    const langOption = language ? LANGUAGE_OPTIONS.find(l => l.code === language) : null;
    const languageName = langOption?.label;

    const t0 = Date.now();
    console.log(`[Script] vlog=${vlogId} scene=${sceneId} style=${style} maxWords=${maxWords}`);
    console.log(`[Script] prompt: "${sceneContext.slice(0, 120)}"`);

    try {
      await sharedModelManager.loadModel('Gemma');
      console.log('[Script] → calling Gemma via Ollama...');
      const script = await scriptService.generateScript({
        sceneContext, style, maxWords,
        ...(language     !== undefined && { language }),
        ...(languageName !== undefined && { languageName }),
      });
      const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
      console.log(`[Script] ✓ Gemma done in ${elapsed}s, ${script.split(/\s+/).length} words`);
      await sharedModelManager.unloadModel('Gemma');

      await vlogService.updateScene(vlogId, sceneId, { script });
      return { script };
    } catch (e: any) {
      const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
      console.error(`[Script] ✗ failed after ${elapsed}s: ${e.message}`);
      try { await sharedModelManager.unloadModel('Gemma'); } catch {}
      return reply.code(500).send({ error: e.message });
    }
  });

  // ── Audio ─────────────────────────────────────────────────────────────────

  // Generate AI audio from script via TTS
  fastify.post('/api/vlogs/:vlogId/scenes/:sceneId/audio/generate', async (req, reply) => {
    const { vlogId, sceneId } = req.params as { vlogId: string; sceneId: string };
    const { voice, language } = req.body as { voice?: string; language?: string };

    const proj = await vlogService.getProject(vlogId);
    if (!proj) return reply.code(404).send({ error: 'Vlog not found' });
    const scene = proj.scenes.find(s => s.id === sceneId);
    if (!scene) return reply.code(404).send({ error: 'Scene not found' });

    if (!scene.script || !scene.script.trim()) {
      return reply.code(400).send({ error: 'Scene has no script. Generate a script first.' });
    }

    // Language: prefer explicit request param, fall back to scene's stored language
    const resolvedLang = language ?? scene.language ?? 'en-us';
    const resolvedVoice = voice ?? ttsService.getDefaultVoice(resolvedLang);
    const engine = ttsService.getEngine(resolvedLang);

    // Persist language on the scene if it changed
    if (resolvedLang !== scene.language) {
      await vlogService.updateScene(vlogId, sceneId, { language: resolvedLang });
    }

    const trackId = audioService.newTrackId('ai', scene.audioTracks);
    const fileName = `${trackId}.wav`;
    const outputPath = path.join(vlogService.audioDir(vlogId), fileName);

    try {
      await ttsService.synthesize({
        text: scene.script,
        language: resolvedLang,
        voice: resolvedVoice,
        outputPath,
      });
    } catch (e: any) {
      return reply.code(503).send({ error: e.message });
    }

    const durationS = await audioService.probeDuration(outputPath);
    const track: AudioTrack = {
      id: trackId,
      type: 'ai',
      file: fileName,
      label: `AI (${resolvedLang} · ${engine})`,
      ...(durationS !== null ? { durationS } : {}),
      enabled: true,
    };

    await vlogService.addAudioTrack(vlogId, sceneId, track);
    await vlogService.setActiveAudioTrack(vlogId, sceneId, trackId);

    return vlogService.getProject(vlogId);
  });

  // Upload user audio (multipart)
  fastify.post('/api/vlogs/:vlogId/scenes/:sceneId/audio/upload', async (req, reply) => {
    const { vlogId, sceneId } = req.params as { vlogId: string; sceneId: string };

    const proj = await vlogService.getProject(vlogId);
    if (!proj) return reply.code(404).send({ error: 'Vlog not found' });
    const scene = proj.scenes.find(s => s.id === sceneId);
    if (!scene) return reply.code(404).send({ error: 'Scene not found' });

    const data = await req.file();
    if (!data) return reply.code(400).send({ error: 'No file provided' });

    const track = await audioService.saveUploadedAudio(
      vlogId, sceneId, data.file as any, data.filename,
    );
    await vlogService.addAudioTrack(vlogId, sceneId, track);

    return vlogService.getProject(vlogId);
  });

  // Save recorded audio blob (raw binary body as WAV)
  fastify.post('/api/vlogs/:vlogId/scenes/:sceneId/audio/record', async (req, reply) => {
    const { vlogId, sceneId } = req.params as { vlogId: string; sceneId: string };

    const proj = await vlogService.getProject(vlogId);
    if (!proj) return reply.code(404).send({ error: 'Vlog not found' });
    const scene = proj.scenes.find(s => s.id === sceneId);
    if (!scene) return reply.code(404).send({ error: 'Scene not found' });

    const trackId = audioService.newTrackId('user', scene.audioTracks);
    const fileName = `${trackId}_recorded.webm`;
    const outputPath = path.join(vlogService.audioDir(vlogId), fileName);

    await pipeline(req.raw as any, fs.createWriteStream(outputPath));

    const durationS = await audioService.probeDuration(outputPath);
    const track: AudioTrack = {
      id: trackId,
      type: 'user',
      file: fileName,
      label: 'Recorded Audio',
      ...(durationS !== null ? { durationS } : {}),
      enabled: true,
    };

    await vlogService.addAudioTrack(vlogId, sceneId, track);
    return vlogService.getProject(vlogId);
  });

  fastify.delete('/api/vlogs/:vlogId/scenes/:sceneId/audio/:trackId', async (req, reply) => {
    const { vlogId, sceneId, trackId } = req.params as {
      vlogId: string; sceneId: string; trackId: string;
    };
    await audioService.deleteAudioTrack(vlogId, sceneId, trackId);
    reply.code(204).send();
  });

  fastify.patch('/api/vlogs/:vlogId/scenes/:sceneId/audio/:trackId/activate', async (req, reply) => {
    const { vlogId, sceneId, trackId } = req.params as {
      vlogId: string; sceneId: string; trackId: string;
    };
    await vlogService.setActiveAudioTrack(vlogId, sceneId, trackId);
    return vlogService.getProject(vlogId);
  });

  // ── Subtitles ─────────────────────────────────────────────────────────────

  fastify.post('/api/vlogs/:vlogId/scenes/:sceneId/subtitles', async (req, reply) => {
    const { vlogId, sceneId } = req.params as { vlogId: string; sceneId: string };

    const proj = await vlogService.getProject(vlogId);
    if (!proj) return reply.code(404).send({ error: 'Vlog not found' });
    const scene = proj.scenes.find(s => s.id === sceneId);
    if (!scene) return reply.code(404).send({ error: 'Scene not found' });

    if (!scene.activeAudioTrack) {
      return reply.code(400).send({ error: 'No active audio track. Generate or upload audio first.' });
    }

    const track = scene.audioTracks.find(t => t.id === scene.activeAudioTrack);
    if (!track) {
      return reply.code(400).send({ error: 'Active audio track not found in scene' });
    }

    const audioWavPath = path.join(vlogService.audioDir(vlogId), track.file);
    if (!fs.existsSync(audioWavPath)) {
      return reply.code(400).send({ error: `Audio file not found: ${track.file}` });
    }

    try {
      await sharedModelManager.loadModel('Whisper');
      const transcript = await transcriptionService.transcribe(audioWavPath, { mode: 'TURBO' });
      await sharedModelManager.unloadModel('Whisper');

      const durationS = track.durationS ?? (await audioService.probeDuration(audioWavPath)) ?? 60;
      const syntheticClip = { start: 0, end: durationS, duration: durationS };

      const assFileName = `${sceneId}.ass`;
      const assPath = path.join(vlogService.subtitlesDir(vlogId), assFileName);
      subtitleService.generateClipASS(transcript, syntheticClip, assPath, LANDSCAPE_FORMAT);

      await vlogService.updateScene(vlogId, sceneId, { subtitleFile: assFileName });
      return { subtitleFile: assFileName };
    } catch (e: any) {
      try { await sharedModelManager.unloadModel('Whisper'); } catch {}
      return reply.code(500).send({ error: e.message });
    }
  });

  // ── Render ────────────────────────────────────────────────────────────────

  fastify.post('/api/vlogs/:vlogId/render', async (req, reply) => {
    const { vlogId } = req.params as { vlogId: string };

    const proj = await vlogService.getProject(vlogId);
    if (!proj) return reply.code(404).send({ error: 'Vlog not found' });
    if (proj.scenes.length === 0) {
      return reply.code(400).send({ error: 'No scenes to render' });
    }

    const renderJobId = uuidv4();
    const hardware = sysReporter.getSystemProfile();

    // Start async render without awaiting
    (async () => {
      try {
        await vlogService.updateProject(vlogId, { status: 'rendering' });

        const finalPath = await vlogRenderer.renderVlog(
          vlogId,
          hardware,
          (progress) => {
            pipelineEvents.emit('vlog:step', {
              renderJobId,
              vlogId,
              ...progress,
            });
          },
        );

        const relativeOutput = path.relative(process.cwd(), finalPath).replace(/\\/g, '/');
        await vlogService.updateProject(vlogId, { status: 'complete', outputFile: relativeOutput });

        pipelineEvents.emit('vlog:complete', {
          renderJobId,
          vlogId,
          outputFile: finalPath,
        });
      } catch (e: any) {
        console.error(`[VlogRender] ${vlogId} failed:`, e.message);
        await vlogService.updateProject(vlogId, { status: 'failed' });
        pipelineEvents.emit('vlog:error', {
          renderJobId,
          vlogId,
          error: e.message,
        });
      }
    })();

    return { renderJobId };
  });

  // ── Quick Export (stream-copy, no re-encode) ──────────────────────────────

  fastify.post('/api/vlogs/:vlogId/export', async (req, reply) => {
    const { vlogId } = req.params as { vlogId: string };

    const proj = await vlogService.getProject(vlogId);
    if (!proj) return reply.code(404).send({ error: 'Vlog not found' });
    if (proj.scenes.length === 0) {
      return reply.code(400).send({ error: 'No scenes to export' });
    }

    const exportJobId = uuidv4();
    const sorted = [...proj.scenes].sort((a, b) => a.order - b.order);

    (async () => {
      try {
        await vlogService.updateProject(vlogId, { status: 'rendering' });

        const renderedDir = vlogService.renderedDir(vlogId);
        if (!fs.existsSync(renderedDir)) fs.mkdirSync(renderedDir, { recursive: true });

        const scenePaths: string[] = [];

        for (let i = 0; i < sorted.length; i++) {
          const scene = sorted[i]!;
          const videoPath   = path.join(vlogService.videosDir(vlogId), scene.videoFile).replace(/\\/g, '/');
          const trimStart   = scene.trimStart;
          const trimEnd     = scene.trimEnd ?? scene.endTime;
          const duration    = trimEnd != null ? trimEnd - trimStart : null;
          const outputPath  = path.join(renderedDir, `export_scene_${i}.mp4`).replace(/\\/g, '/');

          pipelineEvents.emit('vlog:step', {
            exportJobId, vlogId,
            message: `Exporting scene ${i + 1}/${sorted.length}…`,
            progress: Math.round((i / sorted.length) * 80),
            phase: 'exporting',
          });

          const activeTrack = scene.activeAudioTrack
            ? scene.audioTracks.find(t => t.id === scene.activeAudioTrack)
            : null;
          const audioPath = activeTrack
            ? path.join(vlogService.audioDir(vlogId), activeTrack.file).replace(/\\/g, '/')
            : null;
          const hasAudio = audioPath && fs.existsSync(audioPath);

          const args: string[] = ['-y', '-ss', String(trimStart), '-i', videoPath];
          if (hasAudio) args.push('-i', audioPath!);
          if (duration != null) args.push('-t', String(duration));

          if (hasAudio) {
            // Re-mux: keep video stream-copied, re-encode external audio to AAC
            args.push('-map', '0:v:0', '-map', '1:a:0',
              '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k');
          } else {
            args.push('-map', '0:v:0', '-map', '0:a?',
              '-c:v', 'copy', '-c:a', 'copy');
          }
          args.push(outputPath);

          await runFFmpegQuick(args);
          scenePaths.push(outputPath);
        }

        pipelineEvents.emit('vlog:step', {
          exportJobId, vlogId,
          message: 'Joining scenes…',
          progress: 88,
          phase: 'joining',
        });

        const concatList = path.join(renderedDir, 'export_concat_list.txt').replace(/\\/g, '/');
        fs.writeFileSync(concatList, scenePaths.map(p => `file '${p}'`).join('\n'));

        const finalPath = path.join(vlogService.vlogDir(vlogId), `${vlogId}_export.mp4`).replace(/\\/g, '/');
        await runFFmpegQuick(['-y', '-f', 'concat', '-safe', '0', '-i', concatList, '-c', 'copy', finalPath]);

        const relativeOutput = path.relative(process.cwd(), finalPath).replace(/\\/g, '/');
        await vlogService.updateProject(vlogId, { status: 'complete', outputFile: relativeOutput });

        pipelineEvents.emit('vlog:complete', {
          exportJobId, vlogId,
          outputFile: finalPath,
          message: 'Export complete!',
          progress: 100,
          phase: 'done',
        });
      } catch (e: any) {
        console.error(`[VlogExport] ${vlogId} failed:`, e.message);
        await vlogService.updateProject(vlogId, { status: 'failed' });
        pipelineEvents.emit('vlog:error', { exportJobId, vlogId, error: e.message });
      }
    })();

    return { exportJobId };
  });

  // Render status (polling fallback)
  fastify.get('/api/vlogs/:vlogId/render/status', async (req, reply) => {
    const { vlogId } = req.params as { vlogId: string };
    const proj = await vlogService.getProject(vlogId);
    if (!proj) return reply.code(404).send({ error: 'Vlog not found' });
    return { status: proj.status, outputFile: proj.outputFile };
  });

  // Download rendered vlog
  fastify.get('/api/vlogs/:vlogId/download', async (req, reply) => {
    const { vlogId } = req.params as { vlogId: string };
    const proj = await vlogService.getProject(vlogId);
    if (!proj?.outputFile) {
      return reply.code(404).send({ error: 'No rendered output available. Render the vlog first.' });
    }

    const candidates = [
      path.isAbsolute(proj.outputFile)
        ? proj.outputFile
        : path.join(process.cwd(), proj.outputFile),
      path.join(vlogService.renderedDir(vlogId), path.basename(proj.outputFile)),
      path.join(vlogService.vlogDir(vlogId),    path.basename(proj.outputFile)),
    ];

    const filePath = candidates.find(p => fs.existsSync(p));
    if (!filePath) {
      return reply.code(404).send({ error: 'Rendered file not found on disk' });
    }

    const filename = path.basename(filePath);
    const stat = fs.statSync(filePath);
    reply.header('Content-Disposition', `attachment; filename="${filename}"`);
    reply.header('Content-Type', 'video/mp4');
    reply.header('Content-Length', stat.size);
    return reply.send(fs.createReadStream(filePath));
  });

  // ── Voices / Languages ────────────────────────────────────────────────────

  // List supported languages with engine info
  fastify.get('/api/vlogs/languages', async () => {
    return LANGUAGE_OPTIONS;
  });

  // List available voices: kokoro (static) + installed piper voices
  fastify.get('/api/vlogs/voices', async () => {
    const [kokoro, piper] = await Promise.all([
      ttsService.listKokoroVoices(),
      ttsService.listPiperVoices(),
    ]);
    return { kokoro, piper, defaults: DEFAULT_VOICE };
  });

  // Voice readiness: what's actually installed on disk
  fastify.get('/api/vlogs/voices/status', async () => {
    const [kokoroReady, piperVoices] = await Promise.all([
      ttsService.isKokoroReady(),
      ttsService.listPiperVoices(),
    ]);
    return { kokoroReady, piperVoices };
  });
}

function runFFmpegQuick(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    proc.stderr?.on('data', (d: Buffer) => { stderr += d.toString(); });
    proc.on('close', code => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited ${code}: ${stderr.slice(-500)}`));
    });
    proc.on('error', reject);
  });
}
