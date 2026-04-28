import { useState, useRef } from 'react';
import { Mic, Square, Send } from 'lucide-react';
import { api } from '../../lib/api';
import type { VlogProject } from '../../lib/api';

interface AudioRecorderProps {
  vlogId: string;
  sceneId: string;
  onSaved: (proj: VlogProject) => void;
}

type RecordState = 'idle' | 'recording' | 'recorded' | 'saving';

export function AudioRecorder({ vlogId, sceneId, onSaved }: AudioRecorderProps) {
  const [state, setState] = useState<RecordState>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const mediaRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const blobRef = useRef<Blob | null>(null);

  async function startRecording() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      mediaRef.current = mr;
      chunksRef.current = [];

      mr.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      mr.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        blobRef.current = blob;
        stream.getTracks().forEach(t => t.stop());
        setState('recorded');
      };

      mr.start(250);
      setState('recording');
      setElapsed(0);
      timerRef.current = setInterval(() => setElapsed(s => s + 1), 1000);
    } catch {
      setError('Microphone access denied. Check browser permissions.');
    }
  }

  function stopRecording() {
    mediaRef.current?.stop();
    if (timerRef.current) clearInterval(timerRef.current);
  }

  async function saveRecording() {
    if (!blobRef.current) return;
    setState('saving');
    setError(null);
    try {
      const proj = await api.vlogs.saveRecordedAudio(vlogId, sceneId, blobRef.current);
      onSaved(proj);
    } catch (err: any) {
      setError(err.message ?? 'Save failed');
      setState('recorded');
    }
  }

  function discard() {
    blobRef.current = null;
    setState('idle');
    setElapsed(0);
  }

  const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  return (
    <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs text-gray-400">Voice Recorder</span>
        {(state === 'recording' || state === 'recorded') && (
          <span className="text-xs text-gray-400 font-mono">{fmtTime(elapsed)}</span>
        )}
      </div>

      <div className="flex items-center gap-2">
        {state === 'idle' && (
          <button
            onClick={startRecording}
            className="flex items-center gap-2 px-3 py-1.5 rounded-md bg-red-500/15 border border-red-500/30 text-red-300 text-xs hover:bg-red-500/25 transition-colors"
          >
            <Mic size={13} />
            Start Recording
          </button>
        )}

        {state === 'recording' && (
          <button
            onClick={stopRecording}
            className="flex items-center gap-2 px-3 py-1.5 rounded-md bg-red-500 text-white text-xs hover:bg-red-600 transition-colors animate-pulse"
          >
            <Square size={13} />
            Stop
          </button>
        )}

        {state === 'recorded' && (
          <>
            <button
              onClick={saveRecording}
              className="flex items-center gap-2 px-3 py-1.5 rounded-md bg-white text-black text-xs hover:bg-gray-200 transition-colors"
            >
              <Send size={13} />
              Save Recording
            </button>
            <button
              onClick={discard}
              className="px-3 py-1.5 rounded-md border border-white/10 text-gray-400 text-xs hover:text-gray-200 transition-colors"
            >
              Discard
            </button>
          </>
        )}

        {state === 'saving' && (
          <span className="text-xs text-gray-400">Saving…</span>
        )}
      </div>

      {state === 'recording' && (
        <div className="flex items-center gap-1.5">
          <div className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
          <span className="text-xs text-red-400">Recording in progress</span>
        </div>
      )}

      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}
