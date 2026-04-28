import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Clapperboard, Loader2, Trash2 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '../lib/utils';
import { api } from '../lib/api';
import type { VlogProject } from '../lib/api';

const STATUS_COLOR: Record<string, string> = {
  draft: 'text-gray-400 bg-white/[0.06]',
  rendering: 'text-amber-300 bg-amber-500/10',
  complete: 'text-gray-300 bg-white/5',
  failed: 'text-red-300 bg-red-500/10',
};

export function VlogLibrary() {
  const navigate = useNavigate();
  const [vlogs, setVlogs] = useState<VlogProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    api.vlogs.list().then(setVlogs).finally(() => setLoading(false));
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const proj = await api.vlogs.create(newName.trim());
      navigate(`/vlogs/${proj.id}`);
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(id: string, e: React.MouseEvent) {
    e.stopPropagation();
    if (!confirm('Delete this vlog project? This cannot be undone.')) return;
    await api.vlogs.delete(id);
    setVlogs(v => v.filter(p => p.id !== id));
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="animate-spin text-gray-500" size={24} />
      </div>
    );
  }

  return (
    <div className="p-8">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-xl font-semibold text-white">Vlog Projects</h1>
          <p className="text-sm text-gray-500 mt-0.5">AI-assisted multi-scene vlog editor</p>
        </div>
        <button
          onClick={() => setShowCreate(true)}
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-white hover:bg-white/90 text-black text-sm font-medium transition-colors"
        >
          <Plus size={16} />
          New Vlog
        </button>
      </div>

      {/* Create modal */}
      <AnimatePresence>
        {showCreate && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/60 flex items-center justify-center z-50"
            onClick={() => setShowCreate(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-elevated border border-white/[0.08] rounded-xl p-6 w-96 shadow-xl"
              onClick={e => e.stopPropagation()}
            >
              <h2 className="text-base font-semibold text-white mb-4">New Vlog Project</h2>
              <form onSubmit={handleCreate} className="space-y-4">
                <input
                  autoFocus
                  type="text"
                  value={newName}
                  onChange={e => setNewName(e.target.value)}
                  placeholder="My Tokyo Trip"
                  className="w-full bg-surface border border-white/[0.08] rounded-lg px-3 py-2.5 text-sm text-gray-200 placeholder-gray-600 focus:outline-none focus:border-white/20"
                />
                <div className="flex gap-2 justify-end">
                  <button
                    type="button"
                    onClick={() => setShowCreate(false)}
                    className="px-3 py-1.5 rounded-lg text-sm text-gray-400 hover:text-gray-200 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!newName.trim() || creating}
                    className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-white hover:bg-white/90 text-black text-sm disabled:opacity-50 transition-colors"
                  >
                    {creating && <Loader2 size={13} className="animate-spin" />}
                    Create
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {vlogs.length === 0 ? (
        <div className="text-center py-20">
          <Clapperboard size={40} className="mx-auto text-gray-600 mb-3" />
          <p className="text-gray-400 text-sm">No vlog projects yet.</p>
          <p className="text-gray-600 text-xs mt-1">Click "New Vlog" to get started.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {vlogs.map(proj => (
            <motion.div
              key={proj.id}
              whileHover={{ y: -2 }}
              onClick={() => navigate(`/vlogs/${proj.id}`)}
              className="group relative bg-elevated border border-white/[0.06] hover:border-white/[0.12] rounded-xl p-4 cursor-pointer transition-colors"
            >
              <div className="flex items-start justify-between mb-3">
                <div className="w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center">
                  <Clapperboard size={16} className="text-white" />
                </div>
                <div className="flex items-center gap-2">
                  <span className={cn(
                    'text-[10px] px-1.5 py-0.5 rounded-md capitalize',
                    STATUS_COLOR[proj.status] ?? STATUS_COLOR.draft,
                  )}>
                    {proj.status}
                  </span>
                  <button
                    onClick={(e) => handleDelete(proj.id, e)}
                    className="opacity-0 group-hover:opacity-100 p-1 rounded text-gray-600 hover:text-red-400 transition-all"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>

              <p className="text-sm font-medium text-white truncate">{proj.name}</p>
              <p className="text-xs text-gray-500 mt-0.5">
                {proj.scenes.length} scene{proj.scenes.length !== 1 ? 's' : ''}
              </p>
              <p className="text-[10px] text-gray-600 mt-2">
                {new Date(proj.updatedAt).toLocaleDateString()}
              </p>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}
