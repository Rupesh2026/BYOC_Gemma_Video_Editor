import { useEffect, useRef, useState, useCallback } from 'react';

export interface StepTiming { name: string; startMs: number; endMs?: number; }

export interface JobEvent {
  type: 'job:start' | 'job:step' | 'job:complete' | 'job:error';
  jobId: string;
  step?: string;
  progress?: number;
  timings?: StepTiming[];
  error?: string;
  videoId?: string;
  outputMode?: string;
  sourceType?: string;
}

export interface ActiveJob {
  jobId: string;
  videoId: string;
  step: string;
  progress: number;
  timings: StepTiming[];
  status: 'running' | 'complete' | 'error';
  error?: string;
}

export function useJobSocket(onJobComplete?: (videoId: string) => void) {
  const [activeJobs, setActiveJobs] = useState<Map<string, ActiveJob>>(new Map());
  const wsRef = useRef<WebSocket | null>(null);

  const connect = useCallback(() => {
    const ws = new WebSocket(`ws://${location.host}/ws`);
    wsRef.current = ws;

    ws.onmessage = (evt) => {
      const event: JobEvent = JSON.parse(evt.data);

      setActiveJobs(prev => {
        const next = new Map(prev);

        if (event.type === 'job:start') {
          next.set(event.jobId, {
            jobId: event.jobId,
            videoId: event.videoId ?? '',
            step: 'Starting...',
            progress: 0,
            timings: [],
            status: 'running',
          });
        } else if (event.type === 'job:step') {
          const existing = next.get(event.jobId);
          if (existing) {
            next.set(event.jobId, {
              ...existing,
              step: event.step ?? existing.step,
              progress: event.progress ?? existing.progress,
              timings: event.timings ?? existing.timings,
            });
          }
        } else if (event.type === 'job:complete') {
          const existing = next.get(event.jobId);
          if (existing) {
            next.set(event.jobId, { ...existing, status: 'complete', timings: event.timings ?? existing.timings, progress: 100 });
            onJobComplete?.(existing.videoId);
          }
        } else if (event.type === 'job:error') {
          const existing = next.get(event.jobId);
          if (existing) {
            next.set(event.jobId, { ...existing, status: 'error', error: event.error });
          }
        }

        return next;
      });
    };

    ws.onclose = () => {
      setTimeout(connect, 2000); // reconnect
    };
  }, [onJobComplete]);

  useEffect(() => {
    connect();
    return () => wsRef.current?.close();
  }, [connect]);

  const dismissJob = useCallback((jobId: string) => {
    setActiveJobs(prev => { const n = new Map(prev); n.delete(jobId); return n; });
  }, []);

  const runningJobs = [...activeJobs.values()].filter(j => j.status === 'running');
  const allJobs = [...activeJobs.values()];
  const latestJob = runningJobs[0] ?? allJobs[allJobs.length - 1];

  return { activeJobs, latestJob, dismissJob };
}
