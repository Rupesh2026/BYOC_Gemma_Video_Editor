import { useState, useRef } from 'react';
import { Plus, Volume2, VolumeX, Play, Loader2, Trash2 } from 'lucide-react';
import { cn } from '../../lib/utils';
import { api } from '../../lib/api';
import type { VlogProject, VlogScene } from '../../lib/api';
import type { VlogRenderState } from '../../hooks/useVlogSocket';

const PX_PER_SEC = 20;
const MIN_CLIP_PX = 90;

const CLIP_COLORS = [
  { bg: 'rgba(109,40,217,0.28)', border: '#7c3aed' },
  { bg: 'rgba(5,150,105,0.28)',  border: '#059669' },
  { bg: 'rgba(59,130,246,0.28)', border: '#3b82f6' },
  { bg: 'rgba(217,119,6,0.28)',  border: '#d97706' },
  { bg: 'rgba(168,85,247,0.28)', border: '#a855f7' },
  { bg: 'rgba(236,72,153,0.28)', border: '#ec4899' },
];

function rawEffectiveDuration(scene: VlogScene): number {
  const rawEnd = scene.trimEnd ?? scene.endTime;
  return rawEnd != null ? Math.max(rawEnd - scene.trimStart, 2) : 30;
}

function formatTime(s: number): string {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return m > 0 ? `${m}:${sec.toString().padStart(2, '0')}` : `${Math.round(s * 10) / 10}s`;
}

interface LiveTrim { start: number; end: number }

interface CanvaTimelineProps {
  vlogId: string;
  scenes: VlogScene[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  mutedScenes: Set<string>;
  onToggleMute: (id: string) => void;
  onUpdate: (proj: VlogProject) => void;
  onAddVideo: () => void;
  renderState: VlogRenderState | null;
  onRenderStarted: () => void;
}

export function CanvaTimeline({
  vlogId, scenes, selectedId, onSelect,
  mutedScenes, onToggleMute,
  onUpdate, onAddVideo, renderState, onRenderStarted,
}: CanvaTimelineProps) {
  const [liveTrims, setLiveTrims]   = useState<Record<string, LiveTrim>>({});
  const [renderError, setRenderError] = useState<string | null>(null);

  // Refs for drag without stale closure
  const liveTrimsRef = useRef<Record<string, LiveTrim>>({});
  const draggingRef  = useRef<{
    sceneId: string; side: 'left' | 'right';
    startX: number; baseStart: number; baseEnd: number; maxEnd: number;
    secPerPx: number;
  } | null>(null);

  const sorted = [...scenes].sort((a, b) => a.order - b.order);

  function getEffDur(scene: VlogScene): number {
    const live = liveTrims[scene.id];
    return live ? Math.max(live.end - live.start, 2) : rawEffectiveDuration(scene);
  }

  function getClipPx(scene: VlogScene): number {
    return Math.max(getEffDur(scene) * PX_PER_SEC, MIN_CLIP_PX);
  }

  function getClipLeft(idx: number): number {
    return sorted.slice(0, idx).reduce((acc, s) => acc + getClipPx(s), 0);
  }

  const totalPx = sorted.reduce((acc, s) => acc + getClipPx(s), 0);
  const totalDur = sorted.reduce((acc, s) => acc + getEffDur(s), 0);

  const tickInterval = totalDur < 30 ? 5 : totalDur < 120 ? 10 : totalDur < 600 ? 30 : 60;
  const ticks: number[] = [];
  for (let t = 0; t <= totalDur + tickInterval; t += tickInterval) ticks.push(t);

  // Map time → pixel (proportional through clip widths)
  function timeToPx(sec: number): number {
    let rem = sec, px = 0;
    for (const s of sorted) {
      const dur = getEffDur(s), cpx = getClipPx(s);
      if (rem <= dur) { px += (rem / dur) * cpx; break; }
      rem -= dur; px += cpx;
    }
    return px;
  }

  function startDrag(e: React.MouseEvent, scene: VlogScene, side: 'left' | 'right') {
    e.stopPropagation(); e.preventDefault();
    const baseStart = scene.trimStart;
    const baseEnd   = scene.trimEnd ?? scene.endTime ?? 300;
    const maxEnd    = scene.endTime ?? 300;
    // Map pixel distance → seconds proportionally to the displayed clip width
    const clipPx    = Math.max(rawEffectiveDuration(scene) * PX_PER_SEC, MIN_CLIP_PX);
    const secPerPx  = maxEnd / clipPx;

    draggingRef.current = { sceneId: scene.id, side, startX: e.clientX, baseStart, baseEnd, maxEnd, secPerPx };

    const onMove = (ev: MouseEvent) => {
      const d = draggingRef.current!;
      const deltaSec = (ev.clientX - d.startX) * d.secPerPx;
      let start = d.baseStart, end = d.baseEnd;
      if (d.side === 'left') {
        start = Math.max(0, Math.min(d.baseStart + deltaSec, d.baseEnd - 2));
      } else {
        end = Math.max(d.baseStart + 2, Math.min(d.baseEnd + deltaSec, d.maxEnd));
      }
      const val: LiveTrim = { start, end };
      liveTrimsRef.current = { ...liveTrimsRef.current, [d.sceneId]: val };
      setLiveTrims(p => ({ ...p, [d.sceneId]: val }));
    };

    const onUp = async () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      const d = draggingRef.current;
      draggingRef.current = null;
      if (!d) return;
      const live = liveTrimsRef.current[d.sceneId];
      if (!live) return;
      try {
        await api.vlogs.updateScene(vlogId, d.sceneId, { trimStart: live.start, trimEnd: live.end });
        const proj = await api.vlogs.get(vlogId);
        onUpdate(proj);
        // Clear live trim — scene now has persisted values
        setLiveTrims(p => { const n = { ...p }; delete n[d.sceneId]; return n; });
        liveTrimsRef.current = { ...liveTrimsRef.current };
        delete liveTrimsRef.current[d.sceneId];
      } catch {}
    };

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  async function handleRender() {
    setRenderError(null);
    try {
      await api.vlogs.render(vlogId);
      onRenderStarted();
    } catch (e: any) {
      setRenderError(e.message ?? 'Render failed');
    }
  }

  async function handleDelete(sceneId: string, e: React.MouseEvent) {
    e.stopPropagation();
    try {
      await api.vlogs.deleteScene(vlogId, sceneId);
      const proj = await api.vlogs.get(vlogId);
      onUpdate(proj);
    } catch {}
  }

  const isRendering = renderState && renderState.phase !== 'done' && !renderState.error;

  return (
    <div className="border-t border-white/[0.06] bg-[#0e0e0e] flex-shrink-0">
      {/* Render progress */}
      {renderState && (
        <div className="px-4 py-1.5 border-b border-white/[0.04] flex items-center gap-3 bg-black/30">
          <span className="text-[10px] text-gray-400 flex-1 truncate">{renderState.message}</span>
          <div className="w-40 h-1 bg-white/[0.06] rounded-full overflow-hidden">
            <div
              className={cn('h-full rounded-full transition-all duration-500',
                renderState.error ? 'bg-red-500' : 'bg-white')}
              style={{ width: `${renderState.progress}%` }}
            />
          </div>
          <span className="text-[10px] text-gray-500 w-8 text-right">{renderState.progress}%</span>
          {renderState.phase === 'done' && <span className="text-[10px] text-gray-300">Done!</span>}
        </div>
      )}

      {/* Toolbar */}
      <div className="flex items-center gap-3 px-4 py-2 border-b border-white/[0.04]">
        <span className="text-[10px] text-gray-600 uppercase tracking-wider">
          {sorted.length} clip{sorted.length !== 1 ? 's' : ''} · {formatTime(totalDur)}
        </span>
        <div className="flex-1" />
        <span className="text-[9px] text-gray-700 italic">Drag clip edges to trim</span>
        <button
          onClick={onAddVideo}
          className="flex items-center gap-1 px-2.5 py-1 rounded-md text-xs border border-white/[0.08] text-gray-400 hover:text-gray-200 hover:bg-white/[0.04] transition-colors"
        >
          <Plus size={11} /> Add Video
        </button>
        <button
          onClick={handleRender}
          disabled={!!isRendering || scenes.length === 0}
          className={cn(
            'flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors',
            isRendering || scenes.length === 0
              ? 'bg-white/[0.04] text-gray-500 cursor-not-allowed'
              : 'bg-white hover:bg-white/90 text-black',
          )}
        >
          {isRendering
            ? <><Loader2 size={11} className="animate-spin" /> Rendering…</>
            : <><Play size={11} fill="currentColor" /> Render Vlog</>}
        </button>
      </div>

      {/* Timeline canvas */}
      <div className="overflow-x-auto select-none" style={{ height: 108 }}>
        <div style={{ width: totalPx + 120, minWidth: '100%', position: 'relative', height: '100%' }}>

          {/* Time ruler */}
          <div className="relative h-6 bg-[#0a0a0a] border-b border-white/[0.04]">
            {ticks.map(t => (
              <div key={t} className="absolute top-0 flex flex-col items-start" style={{ left: timeToPx(t) + 1 }}>
                <div className="h-2 w-px bg-white/20 mt-1" />
                <span className="text-[8px] text-gray-600 pl-1 whitespace-nowrap">{formatTime(t)}</span>
              </div>
            ))}
          </div>

          {/* Clips row */}
          <div className="relative bg-[#111]" style={{ height: 58 }}>
            {sorted.length === 0 && (
              <div className="absolute inset-0 flex items-center justify-center">
                <span className="text-xs text-gray-700 italic">Add videos to start</span>
              </div>
            )}

            {sorted.map((scene, idx) => {
              const live      = liveTrims[scene.id];
              const dur       = live ? Math.max(live.end - live.start, 2) : rawEffectiveDuration(scene);
              const width     = Math.max(dur * PX_PER_SEC, MIN_CLIP_PX);
              const left      = getClipLeft(idx);
              const isSelected = selectedId === scene.id;
              const isMuted    = mutedScenes.has(scene.id);
              const isApproved = !!scene.activeAudioTrack;
              const color     = CLIP_COLORS[idx % CLIP_COLORS.length]!;
              const isDragging = !!live;

              return (
                <div
                  key={scene.id}
                  onClick={() => onSelect(scene.id)}
                  className="absolute top-1 bottom-1 rounded-md cursor-pointer transition-[left,width] overflow-hidden flex flex-col justify-between"
                  style={{
                    left: left + 1,
                    width: width - 3,
                    background: color.bg,
                    border: `2px solid ${isSelected ? color.border : 'rgba(255,255,255,0.07)'}`,
                    boxShadow: isSelected ? `0 0 0 1px ${color.border}50` : undefined,
                    transition: isDragging ? 'none' : undefined,
                  }}
                >
                  {/* Drag trim handles — visible on selected */}
                  {isSelected && (
                    <>
                      <div
                        className="absolute top-0 bottom-0 left-0 w-3 z-20 cursor-col-resize flex items-center justify-center hover:bg-white/10 rounded-l"
                        onMouseDown={e => startDrag(e, scene, 'left')}
                        onClick={e => e.stopPropagation()}
                      >
                        <div className="w-0.5 h-6 bg-white/60 rounded-full" />
                      </div>
                      <div
                        className="absolute top-0 bottom-0 right-0 w-3 z-20 cursor-col-resize flex items-center justify-center hover:bg-white/10 rounded-r"
                        onMouseDown={e => startDrag(e, scene, 'right')}
                        onClick={e => e.stopPropagation()}
                      >
                        <div className="w-0.5 h-6 bg-white/60 rounded-full" />
                      </div>
                    </>
                  )}

                  {/* Content */}
                  <div className="flex items-center justify-between px-3 pt-1.5">
                    <span className="text-[10px] font-bold text-white/70">S{idx + 1}</span>
                    <div className="flex items-center gap-1">
                      {isApproved  && <span className="text-[7px] bg-white/5 text-gray-300 px-0.5 rounded">✓</span>}
                      {scene.activeAudioTrack && <span className="text-[7px] bg-sky-500/30 text-sky-300 px-0.5 rounded">♫</span>}
                    </div>
                  </div>

                  <div className="flex items-center justify-between px-3 pb-1.5" onClick={e => e.stopPropagation()}>
                    <span className={cn('text-[8px]', isDragging ? 'text-white/80 font-semibold' : 'text-white/30')}>
                      {isDragging ? `${formatTime(live!.end - live!.start)}` : formatTime(dur)}
                    </span>
                    {isSelected && (
                      <div className="flex items-center gap-0.5">
                        <button
                          onClick={() => onToggleMute(scene.id)}
                          title={isMuted ? 'Unmute' : 'Mute original audio'}
                          className="p-0.5 rounded text-white/40 hover:text-white transition-colors"
                        >
                          {isMuted ? <VolumeX size={9} /> : <Volume2 size={9} />}
                        </button>
                        <button
                          onClick={e => handleDelete(scene.id, e)}
                          title="Remove clip"
                          className="p-0.5 rounded text-white/40 hover:text-red-400 transition-colors"
                        >
                          <Trash2 size={9} />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Add clip button */}
            <button
              onClick={onAddVideo}
              className="absolute top-1 bottom-1 w-10 rounded-md border-2 border-dashed border-white/10 flex items-center justify-center text-white/20 hover:text-white/50 hover:border-white/30 transition-colors"
              style={{ left: totalPx + 4 }}
            >
              <Plus size={14} />
            </button>
          </div>

          {/* Audio track row */}
          {sorted.some(s => s.activeAudioTrack) && (
            <div className="relative bg-[#0e0e0e]" style={{ height: 18 }}>
              {sorted.map((scene, idx) => {
                if (!scene.activeAudioTrack) return null;
                const width = getClipPx(scene);
                const left  = getClipLeft(idx);
                const track = scene.audioTracks.find(t => t.id === scene.activeAudioTrack);
                return (
                  <div
                    key={scene.id}
                    className="absolute top-1 bottom-1 rounded-sm bg-white/5 border border-white/10 flex items-center px-2"
                    style={{ left: left + 1, width: width - 3 }}
                  >
                    <span className="text-[7px] text-gray-300 truncate">{track?.label ?? 'AI Voice'}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {renderError && <p className="px-4 py-1 text-[10px] text-red-400">{renderError}</p>}
    </div>
  );
}
