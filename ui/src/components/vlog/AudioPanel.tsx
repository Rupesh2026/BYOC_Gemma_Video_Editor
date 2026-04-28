import { useState } from 'react';
import { Mic, Upload, Trash2, Radio, CheckCircle2 } from 'lucide-react';
import { cn } from '../../lib/utils';
import { api } from '../../lib/api';
import type { VlogProject, VlogScene, AudioTrack } from '../../lib/api';
import { AudioRecorder } from './AudioRecorder';

interface AudioPanelProps {
  vlogId: string;
  scene: VlogScene;
  onUpdate: (proj: VlogProject) => void;
}

export function AudioPanel({ vlogId, scene, onUpdate }: AudioPanelProps) {
  const [showRecorder, setShowRecorder] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const proj = await api.vlogs.uploadAudio(vlogId, scene.id, file);
      onUpdate(proj);
    } catch (err: any) {
      setError(err.message ?? 'Upload failed');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  async function handleDelete(trackId: string) {
    try {
      await api.vlogs.deleteAudio(vlogId, scene.id, trackId);
      const proj = await api.vlogs.get(vlogId);
      onUpdate(proj);
    } catch (err: any) {
      setError(err.message ?? 'Delete failed');
    }
  }

  async function handleActivate(trackId: string) {
    const proj = await api.vlogs.activateAudio(vlogId, scene.id, trackId);
    onUpdate(proj);
  }

  async function handleRecordingSaved(proj: VlogProject) {
    onUpdate(proj);
    setShowRecorder(false);
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-gray-400">Audio Tracks</span>
        <div className="flex items-center gap-2">
          <label className={cn(
            'flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs cursor-pointer transition-colors',
            'border border-white/10 text-gray-400 hover:text-gray-200 hover:bg-white/[0.06]',
            uploading && 'opacity-50 pointer-events-none',
          )}>
            <Upload size={12} />
            {uploading ? 'Uploading…' : 'Upload'}
            <input type="file" accept=".wav,.mp3,.m4a,.webm,.ogg" className="hidden" onChange={handleUpload} />
          </label>
          <button
            onClick={() => setShowRecorder(v => !v)}
            className={cn(
              'flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs transition-colors border',
              showRecorder
                ? 'border-white/50 text-white bg-white/100'
                : 'border-white/10 text-gray-400 hover:text-gray-200 hover:bg-white/[0.06]',
            )}
          >
            <Mic size={12} />
            Record
          </button>
        </div>
      </div>

      {showRecorder && (
        <AudioRecorder vlogId={vlogId} sceneId={scene.id} onSaved={handleRecordingSaved} />
      )}

      {scene.audioTracks.length === 0 ? (
        <p className="text-xs text-gray-500 italic">No audio tracks. Generate AI audio or upload a file.</p>
      ) : (
        <div className="space-y-1.5">
          {scene.audioTracks.map(track => (
            <AudioTrackRow
              key={track.id}
              track={track}
              isActive={track.id === scene.activeAudioTrack}
              onActivate={() => handleActivate(track.id)}
              onDelete={() => handleDelete(track.id)}
            />
          ))}
        </div>
      )}

      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}

function AudioTrackRow({
  track,
  isActive,
  onActivate,
  onDelete,
}: {
  track: AudioTrack;
  isActive: boolean;
  onActivate: () => void;
  onDelete: () => void;
}) {
  return (
    <div className={cn(
      'flex items-center gap-2 px-3 py-2 rounded-lg border transition-colors',
      isActive
        ? 'border-white/20 bg-white/100'
        : 'border-white/[0.06] bg-white/[0.02]',
    )}>
      <div className={cn(
        'w-2 h-2 rounded-full flex-shrink-0',
        track.type === 'ai' ? 'bg-white/70' : 'bg-white',
      )} />
      <div className="flex-1 min-w-0">
        <p className="text-xs text-gray-200 truncate">{track.label ?? track.file}</p>
        <p className="text-[10px] text-gray-500">
          {track.type === 'ai' ? 'AI Voice' : 'User Audio'}
          {track.durationS !== undefined && ` · ${track.durationS.toFixed(1)}s`}
        </p>
      </div>
      <div className="flex items-center gap-1.5">
        {isActive ? (
          <CheckCircle2 size={13} className="text-white" />
        ) : (
          <button
            onClick={onActivate}
            title="Set as active track"
            className="p-1 rounded text-gray-500 hover:text-white transition-colors"
          >
            <Radio size={13} />
          </button>
        )}
        <button
          onClick={onDelete}
          title="Delete track"
          className="p-1 rounded text-gray-500 hover:text-red-400 transition-colors"
        >
          <Trash2 size={13} />
        </button>
      </div>
    </div>
  );
}
