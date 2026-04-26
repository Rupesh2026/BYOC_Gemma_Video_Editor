import { cn } from '../lib/utils';
import type { VideoStatus } from '../lib/api';

const CONFIG: Record<VideoStatus, { label: string; classes: string }> = {
  'unprocessed':  { label: 'Unprocessed',  classes: 'bg-white/5 text-gray-400 border-white/10' },
  'transcribed':  { label: 'Transcribed',  classes: 'bg-sky-500/10 text-sky-400 border-sky-500/20' },
  'scored':       { label: 'Scored',       classes: 'bg-amber-500/10 text-amber-400 border-amber-500/20' },
  'clipped':      { label: 'Clipped',      classes: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' },
  'reels-ready':  { label: 'Reels Ready',  classes: 'bg-violet-500/10 text-violet-400 border-violet-500/20' },
};

export function StatusBadge({ status }: { status: VideoStatus }) {
  const { label, classes } = CONFIG[status];
  return (
    <span className={cn('inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border', classes)}>
      {label}
    </span>
  );
}
