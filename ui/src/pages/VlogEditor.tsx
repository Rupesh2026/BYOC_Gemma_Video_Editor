import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Upload, Loader2, ChevronLeft, ChevronRight,
  Volume2, VolumeX, Download, Layers, Zap,
} from 'lucide-react';
import { api } from '../lib/api';
import type { VlogProject, VlogScene } from '../lib/api';
import { CanvaTimeline } from '../components/vlog/CanvaTimeline';
import { ScriptPanel } from '../components/vlog/ScriptPanel';
import { ScenesOverview } from '../components/vlog/ScenesOverview';
import { useVlogSocket } from '../hooks/useVlogSocket';
import { cn } from '../lib/utils';

export function VlogEditor() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [proj, setProj]                       = useState<VlogProject | null>(null);
  const [loading, setLoading]                 = useState(true);
  const [selectedSceneId, setSelectedSceneId] = useState<string | null>(null);
  const [addingScene, setAddingScene]         = useState(false);
  const [panelOpen, setPanelOpen]             = useState(true);
  const [scenesOpen, setScenesOpen]           = useState(false);
  const [exporting, setExporting]             = useState(false);
  const [mutedScenes, setMutedScenes]         = useState<Set<string>>(new Set());

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef     = useRef<HTMLVideoElement>(null);
  const audioRef     = useRef<HTMLAudioElement>(null);

  const { renderState, clearRenderState } = useVlogSocket(id ?? null);

  // ── Load project ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (!id) return;
    api.vlogs.get(id)
      .then(p => {
        setProj(p);
        if (p.scenes.length > 0) {
          const first = [...p.scenes].sort((a, b) => a.order - b.order)[0];
          if (first) setSelectedSceneId(first.id);
        }
      })
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    if (renderState?.phase === 'done' && id) {
      api.vlogs.get(id).then(setProj);
    }
  }, [renderState?.phase, id]);

  // ── Synced audio/video playback ───────────────────────────────────────────
  useEffect(() => {
    const video = videoRef.current;
    const audio = audioRef.current;
    const scene = proj?.scenes.find(s => s.id === selectedSceneId);
    if (!video || !audio || !scene?.activeAudioTrack) return;

    const isMuted = mutedScenes.has(scene.id);

    // When not muted, keep AI audio paused (original video audio plays)
    if (!isMuted) {
      audio.pause();
      return;
    }

    const onPlay = () => {
      audio.currentTime = video.currentTime;
      audio.play().catch(() => {});
    };
    const onPause  = () => audio.pause();
    const onSeeked = () => { audio.currentTime = video.currentTime; };
    const onTimeUpdate = () => {
      // Drift correction every 0.5s drift
      if (Math.abs(audio.currentTime - video.currentTime) > 0.5) {
        audio.currentTime = video.currentTime;
      }
    };
    const onEnded = () => audio.pause();

    video.addEventListener('play',       onPlay);
    video.addEventListener('pause',      onPause);
    video.addEventListener('seeked',     onSeeked);
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('ended',      onEnded);

    return () => {
      audio.pause();
      video.removeEventListener('play',       onPlay);
      video.removeEventListener('pause',      onPause);
      video.removeEventListener('seeked',     onSeeked);
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('ended',      onEnded);
    };
  }, [selectedSceneId, mutedScenes, proj?.scenes]);

  // ── Helpers ───────────────────────────────────────────────────────────────
  function handleProjectUpdate(updated: VlogProject) {
    setProj(updated);
    const stillExists = updated.scenes.find(s => s.id === selectedSceneId);
    if (!stillExists && updated.scenes.length > 0) {
      const first = [...updated.scenes].sort((a, b) => a.order - b.order)[0];
      if (first) setSelectedSceneId(first.id);
    }
  }

  async function uploadFiles(files: File[]) {
    if (!id || files.length === 0) return;
    setAddingScene(true);
    try {
      let updated: VlogProject | null = null;
      for (const file of files) updated = await api.vlogs.uploadScene(id, file);
      if (updated) {
        setProj(updated);
        const newest = [...updated.scenes].sort((a, b) => b.order - a.order)[0];
        if (newest) setSelectedSceneId(newest.id);
      }
    } finally {
      setAddingScene(false);
    }
  }

  function toggleMute(sceneId: string) {
    setMutedScenes(prev => {
      const next = new Set(prev);
      next.has(sceneId) ? next.delete(sceneId) : next.add(sceneId);
      return next;
    });
  }

  async function handleQuickExport() {
    if (!id) return;
    setExporting(true);
    try {
      await api.vlogs.quickExport(id);
      // Progress tracked via WebSocket — CanvaTimeline shows it
    } catch {}
    setExporting(false);
  }

  // ── Derived ───────────────────────────────────────────────────────────────
  const sorted: VlogScene[]    = proj ? [...proj.scenes].sort((a, b) => a.order - b.order) : [];
  const selectedScene           = proj?.scenes.find(s => s.id === selectedSceneId) ?? null;
  const isMuted                 = selectedSceneId ? mutedScenes.has(selectedSceneId) : false;
  const activeAudioTrack        = selectedScene?.audioTracks.find(t => t.id === selectedScene.activeAudioTrack);
  const renderDone              = renderState?.phase === 'done' || (proj?.status === 'complete' && proj.outputFile);
  const audioSrc                = activeAudioTrack
    ? api.streamUrl(`vlogs/${proj?.id ?? ''}/audio/${activeAudioTrack.file}`)
    : '';

  // ── Loading / error states ────────────────────────────────────────────────
  if (loading) {
    return <div className="flex items-center justify-center h-screen bg-[#0a0a0a]">
      <Loader2 className="animate-spin text-gray-500" size={24} />
    </div>;
  }
  if (!proj) {
    return <div className="flex flex-col items-center justify-center h-screen gap-3 bg-[#0a0a0a]">
      <p className="text-gray-400 text-sm">Project not found.</p>
      <button onClick={() => navigate('/vlogs')} className="text-sm text-white hover:underline">← Vlogs</button>
    </div>;
  }

  return (
    <div className="flex flex-col h-screen overflow-hidden bg-[#0a0a0a]">

      {/* ── Header ───────────────────────────────────────────────────────── */}
      <header className="flex items-center gap-3 px-4 py-2.5 border-b border-white/[0.06] bg-[#111] flex-shrink-0">
        <button
          onClick={() => navigate('/vlogs')}
          className="p-1.5 rounded-lg text-gray-500 hover:text-gray-200 hover:bg-white/[0.04] transition-colors"
        >
          <ArrowLeft size={15} />
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="text-sm font-semibold text-white truncate">{proj.name}</h1>
          <p className="text-[10px] text-gray-600">
            {proj.scenes.length} scene{proj.scenes.length !== 1 ? 's' : ''}
            {proj.scenes.filter(s => s.activeAudioTrack).length > 0 &&
              ` · ${proj.scenes.filter(s => s.activeAudioTrack).length} with audio`}
          </p>
        </div>

        {/* Scenes overview toggle */}
        <button
          onClick={() => setScenesOpen(v => !v)}
          className={cn(
            'flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs transition-colors',
            scenesOpen
              ? 'bg-white/100 border-white/20 text-white'
              : 'border-white/[0.08] text-gray-400 hover:text-gray-200 hover:bg-white/[0.04]',
          )}
        >
          <Layers size={12} /> Scenes
        </button>

        {/* Quick Export */}
        <button
          onClick={handleQuickExport}
          disabled={exporting || proj.scenes.length === 0}
          className={cn(
            'flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs transition-colors',
            exporting || proj.scenes.length === 0
              ? 'border-white/[0.06] text-gray-600 cursor-not-allowed'
              : 'border-amber-500/30 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20',
          )}
        >
          {exporting ? <Loader2 size={12} className="animate-spin" /> : <Zap size={12} />}
          {exporting ? 'Exporting…' : 'Quick Export'}
        </button>

        {/* Download — visible once render completes */}
        {renderDone && proj.outputFile && (
          <a
            href={api.vlogs.downloadUrl(proj.id)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-gray-300 text-xs hover:bg-white/5 transition-colors"
          >
            <Download size={12} /> Download MP4
          </a>
        )}

        <label className={cn(
          'flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/[0.08] text-xs cursor-pointer transition-colors',
          'text-gray-400 hover:text-gray-200 hover:bg-white/[0.04]',
          addingScene && 'opacity-50 pointer-events-none',
        )}>
          {addingScene ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
          {addingScene ? 'Adding…' : 'Add Videos'}
          <input
            ref={fileInputRef}
            type="file" accept="video/*" multiple className="hidden"
            onChange={e => { uploadFiles(Array.from(e.target.files ?? [])); e.target.value = ''; }}
          />
        </label>
      </header>

      {/* ── Scenes overview drawer ───────────────────────────────────────── */}
      {scenesOpen && (
        <ScenesOverview
          vlogId={proj.id}
          scenes={sorted}
          onClose={() => setScenesOpen(false)}
          onUpdate={handleProjectUpdate}
          onSelectScene={id => { setSelectedSceneId(id); setScenesOpen(false); }}
        />
      )}

      {/* ── Main workspace ───────────────────────────────────────────────── */}
      <div className="flex flex-1 min-h-0">

        {/* Center: video preview */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-black">
          {selectedScene ? (
            <>
              {/* Video */}
              <div className="flex-1 flex items-center justify-center px-6 py-4 min-h-0">
                <div className="w-full max-w-3xl aspect-video bg-black rounded-xl overflow-hidden shadow-2xl ring-1 ring-white/[0.06]">
                  <video
                    ref={videoRef}
                    key={selectedScene.id}
                    src={api.streamUrl(`vlogs/${proj.id}/videos/${selectedScene.videoFile}`)}
                    className="w-full h-full object-contain"
                    controls
                    muted={isMuted}
                    preload="metadata"
                  />
                </div>
              </div>

              {/* Hidden sync audio element */}
              {activeAudioTrack && (
                <audio
                  ref={audioRef}
                  key={`${selectedScene.id}-${activeAudioTrack.id}`}
                  src={audioSrc}
                  preload="auto"
                />
              )}

              {/* Control bar */}
              <div className="flex items-center gap-3 px-6 pb-3 flex-shrink-0 flex-wrap">
                {/* Mute toggle */}
                <button
                  onClick={() => selectedSceneId && toggleMute(selectedSceneId)}
                  className={cn(
                    'flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs border transition-colors',
                    isMuted
                      ? 'border-amber-500/40 text-amber-400 bg-amber-500/10'
                      : 'border-white/[0.08] text-gray-500 hover:text-gray-300 hover:bg-white/[0.04]',
                  )}
                >
                  {isMuted ? <VolumeX size={11} /> : <Volume2 size={11} />}
                  {isMuted ? 'Original muted' : 'Mute original'}
                </button>

                {/* Sync status indicator */}
                {activeAudioTrack && isMuted && (
                  <div className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-white/5 border border-white/10">
                    <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                    <span className="text-[10px] text-gray-300">AI Voice synced · Press ▶ to play</span>
                  </div>
                )}

                {activeAudioTrack && !isMuted && (
                  <span className="text-[10px] text-gray-600">
                    Mute original audio to hear AI voiceover while playing
                  </span>
                )}

                <span className="text-[10px] text-gray-700 ml-auto">
                  Scene {sorted.findIndex(s => s.id === selectedSceneId) + 1}/{sorted.length}
                </span>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center gap-4">
              <label className="flex flex-col items-center gap-3 cursor-pointer group">
                <div className="w-20 h-20 rounded-2xl border-2 border-dashed border-white/10 flex items-center justify-center group-hover:border-white/20 transition-colors">
                  <Upload size={28} className="text-white/15 group-hover:text-white transition-colors" />
                </div>
                <p className="text-sm text-gray-500 group-hover:text-gray-300">Click to add videos</p>
                <input type="file" accept="video/*" multiple className="hidden"
                  onChange={e => { uploadFiles(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
              </label>
            </div>
          )}
        </div>

        {/* Right: panel toggle + Script panel */}
        <div className="flex flex-row flex-shrink-0">
          <div className="flex flex-col items-center justify-center w-6 border-l border-white/[0.06] bg-[#111]">
            <button
              onClick={() => setPanelOpen(v => !v)}
              title={panelOpen ? 'Hide panel' : 'Show Script & Audio'}
              className="py-4 text-gray-600 hover:text-gray-300 transition-colors"
            >
              {panelOpen ? <ChevronRight size={13} /> : <ChevronLeft size={13} />}
            </button>
          </div>

          {panelOpen && (
            <div className="w-80 border-l border-white/[0.06] flex flex-col overflow-hidden bg-[#111]">
              <ScriptPanel
                vlogId={proj.id}
                scenes={sorted}
                onSelectScene={setSelectedSceneId}
                onUpdate={handleProjectUpdate}
              />
            </div>
          )}
        </div>
      </div>

      {/* ── Timeline ─────────────────────────────────────────────────────── */}
      <CanvaTimeline
        vlogId={proj.id}
        scenes={proj.scenes}
        selectedId={selectedSceneId}
        onSelect={setSelectedSceneId}
        mutedScenes={mutedScenes}
        onToggleMute={toggleMute}
        onUpdate={handleProjectUpdate}
        onAddVideo={() => fileInputRef.current?.click()}
        renderState={renderState}
        onRenderStarted={clearRenderState}
      />
    </div>
  );
}
