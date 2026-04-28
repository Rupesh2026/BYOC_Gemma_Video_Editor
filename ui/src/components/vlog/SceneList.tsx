import { useRef } from 'react';
import { Film, GripVertical, Trash2 } from 'lucide-react';
import { cn } from '../../lib/utils';
import { api } from '../../lib/api';
import type { VlogProject, VlogScene } from '../../lib/api';

interface SceneListProps {
  vlogId: string;
  scenes: VlogScene[];
  selectedId: string | null;
  onSelect: (sceneId: string) => void;
  onUpdate: (proj: VlogProject) => void;
}

export function SceneList({ vlogId, scenes, selectedId, onSelect, onUpdate }: SceneListProps) {
  const sorted = [...scenes].sort((a, b) => a.order - b.order);
  const dragOverId = useRef<string | null>(null);
  const dragId = useRef<string | null>(null);

  function onDragStart(id: string) {
    dragId.current = id;
  }

  function onDragOver(e: React.DragEvent, id: string) {
    e.preventDefault();
    dragOverId.current = id;
  }

  async function onDrop(e: React.DragEvent) {
    e.preventDefault();
    if (!dragId.current || !dragOverId.current || dragId.current === dragOverId.current) return;

    const ids = sorted.map(s => s.id);
    const fromIdx = ids.indexOf(dragId.current);
    const toIdx = ids.indexOf(dragOverId.current);
    if (fromIdx === -1 || toIdx === -1) return;

    const reordered = [...ids];
    reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, dragId.current);

    dragId.current = null;
    dragOverId.current = null;

    const proj = await api.vlogs.reorderScenes(vlogId, reordered);
    onUpdate(proj);
  }

  async function handleDelete(sceneId: string, e: React.MouseEvent) {
    e.stopPropagation();
    await api.vlogs.deleteScene(vlogId, sceneId);
    const proj = await api.vlogs.get(vlogId);
    onUpdate(proj);
    if (selectedId === sceneId && sorted.length > 1) {
      const next = sorted.find(s => s.id !== sceneId);
      if (next) onSelect(next.id);
    }
  }

  return (
    <div className="flex flex-col h-full overflow-y-auto">
      <div className="px-4 py-3 border-b border-white/[0.06]">
        <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">Scenes</span>
      </div>

      {sorted.length === 0 ? (
        <div className="px-4 py-6 text-center">
          <Film size={24} className="mx-auto text-gray-600 mb-2" />
          <p className="text-xs text-gray-500">No scenes yet</p>
        </div>
      ) : (
        <ul className="flex-1 py-2 space-y-0.5 px-2" onDrop={onDrop} onDragOver={e => e.preventDefault()}>
          {sorted.map((scene, i) => (
            <li
              key={scene.id}
              draggable
              onDragStart={() => onDragStart(scene.id)}
              onDragOver={(e) => onDragOver(e, scene.id)}
              onClick={() => onSelect(scene.id)}
              className={cn(
                'flex items-center gap-2 px-2 py-2.5 rounded-lg cursor-pointer group transition-colors',
                selectedId === scene.id
                  ? 'bg-white/10 border border-white/50'
                  : 'hover:bg-white/[0.04] border border-transparent',
              )}
            >
              <GripVertical size={13} className="text-gray-600 cursor-grab flex-shrink-0" />
              <div className="w-6 h-6 rounded bg-white/[0.06] flex items-center justify-center flex-shrink-0">
                <span className="text-[10px] text-gray-400">{i + 1}</span>
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs text-gray-200 truncate">{scene.videoFile}</p>
                <div className="flex items-center gap-1.5 mt-0.5">
                  {scene.script && <span className="text-[10px] text-white">script</span>}
                  {scene.activeAudioTrack && <span className="text-[10px] text-gray-300">audio</span>}
                  {scene.subtitleFile && <span className="text-[10px] text-amber-400">subs</span>}
                </div>
              </div>
              <button
                onClick={(e) => handleDelete(scene.id, e)}
                className="opacity-0 group-hover:opacity-100 p-1 rounded text-gray-600 hover:text-red-400 transition-all"
              >
                <Trash2 size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
