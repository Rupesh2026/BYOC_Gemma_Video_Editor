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
        'group relative bg-white border border-gray-200 rounded-xl p-4 cursor-pointer',
        'hover:border-gray-300 hover:shadow-sm transition-all duration-200',
      )}
    >
      {/* Thumbnail placeholder */}
      <div className="w-full aspect-video bg-gray-100 rounded-lg mb-3 flex items-center justify-center overflow-hidden border border-gray-200">
        <Film size={28} className="text-gray-300" />
      </div>

      {/* Info */}
      <div className="space-y-2">
        <div className="flex items-start justify-between gap-2">
          <p className="text-sm font-medium text-gray-900 truncate leading-tight" title={video.name}>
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
            <span className="flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-gray-100 text-gray-600 border border-gray-200">
              <Scissors size={11} />
              {video.clipCount} clips
            </span>
          )}
          {video.reelCount > 0 && (
            <span className="flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-gray-100 text-gray-600 border border-gray-200">
              <Smartphone size={11} />
              {video.reelCount} reels
            </span>
          )}
        </div>

        {/* Cache pills */}
        <div className="flex gap-1 flex-wrap">
          {video.cacheFlags.hasTranscript && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-50 text-sky-600 border border-sky-200">transcript</span>
          )}
          {video.cacheFlags.hasScores && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-600 border border-amber-200">scores</span>
          )}
          {video.cacheFlags.hasPlannedClips && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-gray-100 text-gray-500 border border-gray-200">planned</span>
          )}
        </div>
      </div>

      {/* Hover arrow */}
      <div className="absolute right-3 top-3 opacity-0 group-hover:opacity-100 transition-opacity">
        <div className="w-6 h-6 rounded-full bg-gray-100 flex items-center justify-center">
          <span className="text-gray-600 text-xs">→</span>
        </div>
      </div>
    </motion.div>
  );
}
