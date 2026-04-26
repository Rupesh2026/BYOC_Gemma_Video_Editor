import { useEffect, useState, useCallback } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { VideoCard } from '../components/VideoCard';
import { UploadZone } from '../components/UploadZone';
import { api, type VideoInfo, type VideoStatus } from '../lib/api';

const FILTERS: { label: string; value: VideoStatus | 'all' }[] = [
  { label: 'All', value: 'all' },
  { label: 'Unprocessed', value: 'unprocessed' },
  { label: 'Transcribed', value: 'transcribed' },
  { label: 'Scored', value: 'scored' },
  { label: 'Clipped', value: 'clipped' },
  { label: 'Reels Ready', value: 'reels-ready' },
];

export function Library({ refreshSignal }: { refreshSignal: number }) {
  const [videos, setVideos] = useState<VideoInfo[]>([]);
  const [filter, setFilter] = useState<VideoStatus | 'all'>('all');
  const [showUpload, setShowUpload] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.videos.list();
      setVideos(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load, refreshSignal]);

  const filtered = filter === 'all' ? videos : videos.filter(v => v.status === filter);

  return (
    <div className="p-8">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-semibold text-white">Library</h1>
          <p className="text-sm text-gray-500 mt-0.5">{videos.length} video{videos.length !== 1 ? 's' : ''} in workspace</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={load} className="w-8 h-8 rounded-lg border border-white/10 flex items-center justify-center text-gray-400 hover:text-white hover:border-white/20 transition-colors">
            <RefreshCw size={14} />
          </button>
          <button
            onClick={() => setShowUpload(s => !s)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm font-medium transition-colors"
          >
            <Plus size={14} />
            Add Video
          </button>
        </div>
      </div>

      {/* Upload zone */}
      <AnimatePresence>
        {showUpload && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="mb-6 overflow-hidden">
            <UploadZone onUploaded={() => { load(); setShowUpload(false); }} />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Filter tabs */}
      <div className="flex gap-1 mb-6 flex-wrap">
        {FILTERS.map(f => (
          <button
            key={f.value}
            onClick={() => setFilter(f.value)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              filter === f.value
                ? 'bg-violet-600/20 text-violet-300 border border-violet-500/30'
                : 'text-gray-400 hover:text-white border border-transparent hover:border-white/10'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Grid */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="bg-surface border border-white/[0.07] rounded-xl h-48 animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-24 text-center">
          <div className="w-14 h-14 rounded-2xl bg-white/[0.04] flex items-center justify-center mb-4">
            <Plus size={22} className="text-gray-500" />
          </div>
          <p className="text-white/70 font-medium mb-1">No videos yet</p>
          <p className="text-sm text-gray-500">Upload a video or drop a .mp4 file in the root folder</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filtered.map(v => <VideoCard key={v.id} video={v} />)}
        </div>
      )}
    </div>
  );
}
