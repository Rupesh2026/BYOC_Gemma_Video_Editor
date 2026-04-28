import { useState, useEffect, useRef } from 'react';

export interface VlogRenderState {
  renderJobId: string;
  vlogId: string;
  phase: 'scene' | 'concat' | 'done';
  progress: number;
  message: string;
  sceneIndex?: number;
  totalScenes?: number;
  error?: string;
  outputFile?: string;
}

export function useVlogSocket(vlogId: string | null) {
  const [renderState, setRenderState] = useState<VlogRenderState | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!vlogId) return;

    function connect() {
      const ws = new WebSocket(`ws://${location.host}/ws`);
      wsRef.current = ws;

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as Record<string, unknown>;
          if (msg.vlogId !== vlogId) return;

          if (msg.type === 'vlog:step') {
            setRenderState({
              renderJobId: msg.renderJobId as string,
              vlogId: msg.vlogId as string,
              phase: msg.phase as VlogRenderState['phase'],
              progress: msg.progress as number,
              message: msg.message as string,
              sceneIndex: msg.sceneIndex as number | undefined,
              totalScenes: msg.totalScenes as number | undefined,
            });
          } else if (msg.type === 'vlog:complete') {
            setRenderState(prev => prev ? {
              ...prev,
              phase: 'done',
              progress: 100,
              message: 'Render complete',
              outputFile: msg.outputFile as string,
            } : null);
          } else if (msg.type === 'vlog:error') {
            setRenderState(prev => prev ? {
              ...prev,
              error: msg.error as string,
            } : null);
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        reconnectTimer.current = setTimeout(connect, 2000);
      };
    }

    connect();

    return () => {
      wsRef.current?.close();
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
    };
  }, [vlogId]);

  function clearRenderState() {
    setRenderState(null);
  }

  return { renderState, clearRenderState };
}
