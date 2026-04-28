import Fastify from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import staticFiles from '@fastify/static';
import websocket from '@fastify/websocket';
import fs from 'fs';
import path from 'path';
import { pipeline } from 'stream/promises';
import { registerClient } from './wsHandler.js';
import { pipelineRunner } from './pipelineRunner.js';
import { registerVlogRoutes } from './vlogRoutes.js';
import { scanVideos, getVideoById, getClips, sanitizeName } from './videoScanner.js';
import type { OutputMode, SourceType } from '../core/types.js';

const WORKSPACE = process.cwd();
const VIDEOS_DIR = path.join(WORKSPACE, 'videos');
const OUTPUT_DIR = path.join(WORKSPACE, 'output');
const VLOGS_DIR = path.join(WORKSPACE, 'vlogs');
const UI_DIST = path.join(WORKSPACE, 'ui', 'dist');

fs.mkdirSync(VIDEOS_DIR, { recursive: true });
fs.mkdirSync(OUTPUT_DIR, { recursive: true });
fs.mkdirSync(VLOGS_DIR, { recursive: true });

async function start() {
  const fastify = Fastify({
    logger: false,
    requestTimeout: 0,        // disable Node.js 24 default 5-min kill
    connectionTimeout: 0,     // no idle connection timeout
    keepAliveTimeout: 650000, // longer than our 600s Gemma safety net
  });

  await fastify.register(cors, { origin: true });
  await fastify.register(multipart, { limits: { fileSize: 20 * 1024 * 1024 * 1024 } });
  await fastify.register(websocket);

  if (fs.existsSync(UI_DIST)) {
    await fastify.register(staticFiles, { root: UI_DIST, prefix: '/' });
  }

  // ── WebSocket ──────────────────────────────────────────────────────────────
  fastify.get('/ws', { websocket: true }, (socket) => {
    registerClient(socket as any);
  });

  // ── Videos ─────────────────────────────────────────────────────────────────
  fastify.get('/api/videos', async () => scanVideos());

  fastify.get('/api/videos/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const video = await getVideoById(id);
    if (!video) return reply.code(404).send({ error: 'Not found' });
    return video;
  });

  fastify.post('/api/videos/upload', async (req, reply) => {
    const data = await req.file();
    if (!data) return reply.code(400).send({ error: 'No file' });
    const dest = path.join(VIDEOS_DIR, data.filename);
    await pipeline(data.file, fs.createWriteStream(dest));
    return { id: sanitizeName(dest), name: data.filename, path: dest };
  });

  fastify.post('/api/videos/folder', async (req, reply) => {
    const { folderPath } = req.body as { folderPath: string };
    if (!folderPath || !fs.existsSync(folderPath)) {
      return reply.code(400).send({ error: 'Folder not found' });
    }
    const SUPPORTED = new Set(['.mp4', '.mov', '.mkv', '.m4v', '.avi']);
    const files = fs.readdirSync(folderPath)
      .filter(f => SUPPORTED.has(path.extname(f).toLowerCase()))
      .map(f => ({ name: f, path: path.join(folderPath, f) }));
    return { files };
  });

  // ── Jobs ───────────────────────────────────────────────────────────────────
  fastify.post('/api/jobs', async (req, reply) => {
    const { videoId, videoPath, outputMode = 'normal', sourceType = 'camera' } = req.body as {
      videoId: string;
      videoPath: string;
      outputMode?: OutputMode;
      sourceType?: SourceType;
    };
    if (!videoPath || !fs.existsSync(videoPath)) {
      return reply.code(400).send({ error: 'Video file not found' });
    }
    const outputDir = path.join(OUTPUT_DIR, videoId);
    const jobId = pipelineRunner.startJob(videoPath, outputDir, outputMode, sourceType);
    return { jobId };
  });

  fastify.get('/api/jobs/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const job = pipelineRunner.getJob(id);
    if (!job) return reply.code(404).send({ error: 'Job not found' });
    return job;
  });

  fastify.delete('/api/jobs/:id', async (req) => {
    const { id } = req.params as { id: string };
    pipelineRunner.cancelJob(id);
    return { cancelled: true };
  });

  // ── Clips ──────────────────────────────────────────────────────────────────
  fastify.get('/api/clips/:videoId', async (req) => {
    const { videoId } = req.params as { videoId: string };
    return getClips(videoId);
  });

  // ── Stream (range-request safe for video seek) ─────────────────────────────
  fastify.get('/api/stream', async (req, reply) => {
    const { p } = req.query as { p: string };
    if (!p) return reply.code(400).send('Missing path');

    const resolved = path.resolve(decodeURIComponent(p));
    if (!resolved.startsWith(WORKSPACE)) return reply.code(403).send('Forbidden');
    if (!fs.existsSync(resolved)) return reply.code(404).send('Not found');

    const stat = fs.statSync(resolved);
    const range = req.headers['range'];
    const ext = path.extname(resolved).toLowerCase();
    const mime = ext === '.mp4' ? 'video/mp4' : ext === '.mov' ? 'video/quicktime' : 'video/mp4';

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0] ?? '0', 10);
      const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
      reply.code(206)
        .header('Content-Range', `bytes ${start}-${end}/${stat.size}`)
        .header('Accept-Ranges', 'bytes')
        .header('Content-Length', end - start + 1)
        .header('Content-Type', mime);
      return reply.send(fs.createReadStream(resolved, { start, end }));
    }

    reply.header('Content-Type', mime).header('Content-Length', stat.size).header('Accept-Ranges', 'bytes');
    return reply.send(fs.createReadStream(resolved));
  });

  // Register vlog routes (independent feature)
  registerVlogRoutes(fastify);

  await pipelineRunner.init();
  await fastify.listen({ port: 3006, host: '::' });
  console.log('\nAgentic Video Editor — server at http://localhost:3006\n');
}

start().catch(err => { console.error(err); process.exit(1); });
