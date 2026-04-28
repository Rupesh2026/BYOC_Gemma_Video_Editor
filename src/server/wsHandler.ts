import type { WebSocket } from 'ws';
import { pipelineEvents } from '../core/pipelineEvents.js';

const clients = new Set<WebSocket>();

export function registerClient(ws: WebSocket): void {
  clients.add(ws);
  ws.on('close', () => clients.delete(ws));
}

function broadcast(payload: object): void {
  const msg = JSON.stringify(payload);
  for (const c of clients) {
    if (c.readyState === 1) c.send(msg);
  }
}

// Forward all pipeline events to every connected browser
pipelineEvents.on('job:step',     (e) => broadcast({ type: 'job:step',     ...e }));
pipelineEvents.on('job:complete', (e) => broadcast({ type: 'job:complete', ...e }));
pipelineEvents.on('job:error',    (e) => broadcast({ type: 'job:error',    ...e }));
pipelineEvents.on('job:start',    (e) => broadcast({ type: 'job:start',    ...e }));

// Vlog render events (independent of clip pipeline)
pipelineEvents.on('vlog:step',     (e) => broadcast({ type: 'vlog:step',     ...e }));
pipelineEvents.on('vlog:complete', (e) => broadcast({ type: 'vlog:complete', ...e }));
pipelineEvents.on('vlog:error',    (e) => broadcast({ type: 'vlog:error',    ...e }));
