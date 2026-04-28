import { useState } from 'react';
import { Play, Loader2 } from 'lucide-react';
import { cn } from '../../lib/utils';
import { api } from '../../lib/api';
import type { VlogScene } from '../../lib/api';
import type { VlogRenderState } from '../../hooks/useVlogSocket';

interface VlogTimelineProps {
  vlogId: string;
  scenes: VlogScene[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  renderState: VlogRenderState | null;
  onRenderStarted: (renderJobId: string) => void;
}

export function VlogTimeline({
  vlogId,
  scenes,
  selectedId,
  onSelect,
  renderState,
  onRenderStarted,
}: VlogTimelineProps) {
  const [error, setError] = useState<string | null>(null);
  const sorted = [...scenes].sort((a, b) => a.order - b.order);
  const isRendering = renderState && renderState.phase !== 'done' && !renderState.error;

  async function handleRender() {
    setError(null);
    try {
      const { renderJobId } = await api.vlogs.render(vlogId);
      onRenderStarted(renderJobId);
    } catch (e: any) {
      setError(e.message ?? 'Render failed');
    }
  }

  return (
    <div className="border-t border-white/[0.06] bg-surface">
      {/* Render progress bar */}
      {renderState && (
        <div className="px-4 py-2 border-b border-white/[0.06]">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs text-gray-400">{renderState.message}</span>
            <span className="text-xs text-gray-500">{renderState.progress}%</span>
          </div>
          <div className="h-1 bg-white/[0.06] rounded-full overflow-hidden">
            <div
              className={cn(
                'h-full rounded-full transition-all duration-500',
                renderState.error ? 'bg-red-500' : 'bg-white',
              )}
              style={{ width: `${renderState.progress}%` }}
            />
          </div>
          {renderState.error && (
            <p className="text-xs text-red-400 mt-1">{renderState.error}</p>
          )}
          {renderState.phase === 'done' && (
            <p className="text-xs text-gray-300 mt-1">Render complete!</p>
          )}
        </div>
      )}

      <div className="flex items-center gap-3 px-4 py-3 overflow-x-auto">
        {/* Scene thumbnails */}
        <div className="flex items-center gap-2 flex-1 min-w-0">
          {sorted.length === 0 ? (
            <span className="text-xs text-gray-600 italic">Add scenes to build your vlog</span>
          ) : (
            sorted.map((scene, i) => (
              <button
                key={scene.id}
                onClick={() => onSelect(scene.id)}
                className={cn(
                  'flex-shrink-0 w-20 h-12 rounded-md border transition-colors overflow-hidden relative',
                  'bg-white/[0.04] hover:bg-white/[0.06]',
                  selectedId === scene.id
                    ? 'border-white/50'
                    : 'border-white/[0.08]',
                )}
              >
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className="text-[10px] text-gray-400">{i + 1}</span>
                </div>
                <div className="absolute bottom-0.5 right-0.5 flex gap-0.5">
                  {scene.activeAudioTrack && (
                    <div className="w-1.5 h-1.5 rounded-full bg-white" title="Has audio" />
                  )}
                  {scene.subtitleFile && (
                    <div className="w-1.5 h-1.5 rounded-full bg-amber-400" title="Has subtitles" />
                  )}
                </div>
              </button>
            ))
          )}
        </div>

        {/* Render button */}
        <button
          onClick={handleRender}
          disabled={!!isRendering || scenes.length === 0}
          className={cn(
            'flex-shrink-0 flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors',
            isRendering || scenes.length === 0
              ? 'bg-white/[0.06] text-gray-500 cursor-not-allowed'
              : 'bg-white hover:bg-white/90 text-black',
          )}
        >
          {isRendering ? (
            <><Loader2 size={14} className="animate-spin" /> Rendering…</>
          ) : (
            <><Play size={14} /> Render Vlog</>
          )}
        </button>
      </div>

      {error && <p className="px-4 pb-2 text-xs text-red-400">{error}</p>}
    </div>
  );
}
