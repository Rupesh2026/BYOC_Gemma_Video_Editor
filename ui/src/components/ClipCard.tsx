import { useState } from 'react';
import { Play, X, Smartphone, Monitor } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { formatDuration, cn } from '../lib/utils';
import { api } from '../lib/api';
import type { ClipInfo } from '../lib/api';

export function ClipCard({ clip }: { clip: ClipInfo }) {
  const [playing, setPlaying] = useState(false);
  const streamUrl = api.streamUrl(clip.filePath);
  const isReel = clip.type === 'reels';

  return (
    <>
      <motion.div
        initial={{ opacity: 0, scale: 0.97 }}
        animate={{ opacity: 1, scale: 1 }}
        className={cn(
          'bg-surface border border-white/[0.07] rounded-xl overflow-hidden',
          'hover:border-violet-500/30 transition-colors group cursor-pointer',
        )}
        onClick={() => setPlaying(true)}
      >
        {/* Thumbnail */}
        <div className={cn('relative bg-white/[0.03] flex items-center justify-center', isReel ? 'aspect-[9/16] max-h-48' : 'aspect-video')}>
          <div className="absolute inset-0 flex items-center justify-center">
            {isReel ? <Smartphone size={24} className="text-white/15" /> : <Monitor size={24} className="text-white/15" />}
          </div>
          <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
            <div className="w-10 h-10 rounded-full bg-violet-600/80 flex items-center justify-center backdrop-blur-sm">
              <Play size={16} className="text-white ml-0.5" fill="white" />
            </div>
          </div>
          {/* Score badge */}
          {clip.score !== null && (
            <div className="absolute top-2 right-2 bg-black/60 backdrop-blur-sm border border-white/10 rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-amber-400">
              {clip.score.toFixed(1)}
            </div>
          )}
        </div>

        {/* Info */}
        <div className="px-3 py-2.5 space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-white/80">
              {isReel ? 'Reel' : 'Clip'} {clip.index + 1}
            </span>
            <span className="text-[11px] text-gray-500 tabular-nums">{formatDuration(clip.durationS)}</span>
          </div>
          <div className="text-[11px] text-gray-500">
            Starts {formatDuration(clip.startS)}
          </div>
        </div>
      </motion.div>

      {/* Full-screen player modal */}
      <AnimatePresence>
        {playing && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
            onClick={() => setPlaying(false)}
          >
            <button
              onClick={() => setPlaying(false)}
              className="absolute top-4 right-4 w-9 h-9 rounded-full bg-white/10 flex items-center justify-center hover:bg-white/20 transition-colors"
            >
              <X size={16} className="text-white" />
            </button>
            <motion.video
              initial={{ scale: 0.9 }}
              animate={{ scale: 1 }}
              src={streamUrl}
              controls
              autoPlay
              className={cn('rounded-xl', isReel ? 'h-[85vh]' : 'w-full max-w-4xl')}
              onClick={e => e.stopPropagation()}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
