import { useNavigate } from 'react-router-dom';
import { Film, Clock, Scissors, Smartphone } from 'lucide-react';
import { motion } from 'framer-motion';
import { StatusBadge } from './StatusBadge';
import { formatDuration, cn } from '../lib/utils';
import type { VideoInfo } from '../lib/api';

export function VideoCard({ video }: { video: VideoInfo }) {
  const navigate = useNavigate();

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      whileHover={{ y: -2 }}
      transition={{ duration: 0.18 }}
      onClick={() => navigate(`/video/${video.id}`)}
      className={cn(
        'group relative bg-surface border border-white/[0.07] rounded-xl p-4 cursor-pointer',
        'hover:border-violet-500/30 hover:bg-elevated transition-all duration-200',
      )}
    >
      {/* Thumbnail placeholder */}
      <div className="w-full aspect-video bg-white/[0.04] rounded-lg mb-3 flex items-center justify-center overflow-hidden border border-white/[0.05]">
        <Film size={28} className="text-white/20" />
      </div>

      {/* Info */}
      <div className="space-y-2">
        <div className="flex items-start justify-between gap-2">
          <p className="text-sm font-medium text-white/90 truncate leading-tight" title={video.name}>
            {video.name}
          </p>
          <StatusBadge status={video.status} />
        </div>

        <div className="flex items-center gap-3 text-xs text-gray-500">
          {video.durationS !== null && (
            <span className="flex items-center gap-1">
              <Clock size={11} />
              {formatDuration(video.durationS)}
            </span>
          )}
          {video.clipCount > 0 && (
            <span className="flex items-center gap-1">
              <Scissors size={11} />
              {video.clipCount} clips
            </span>
          )}
          {video.reelCount > 0 && (
            <span className="flex items-center gap-1">
              <Smartphone size={11} />
              {video.reelCount} reels
            </span>
          )}
        </div>

        {/* Cache pills */}
        <div className="flex gap-1 flex-wrap">
          {video.cacheFlags.hasTranscript && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-500/70 border border-sky-500/10">transcript</span>
          )}
          {video.cacheFlags.hasScores && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-500/70 border border-amber-500/10">scores</span>
          )}
          {video.cacheFlags.hasPlannedClips && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-500/70 border border-emerald-500/10">planned</span>
          )}
        </div>
      </div>

      {/* Hover arrow */}
      <div className="absolute right-3 top-3 opacity-0 group-hover:opacity-100 transition-opacity">
        <div className="w-6 h-6 rounded-full bg-violet-600/20 flex items-center justify-center">
          <span className="text-violet-400 text-xs">→</span>
        </div>
      </div>
    </motion.div>
  );
}
