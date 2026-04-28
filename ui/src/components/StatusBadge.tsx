import { cn } from '../lib/utils';
import type { VideoStatus } from '../lib/api';

const CONFIG: Record<VideoStatus, { label: string; classes: string }> = {
  'unprocessed':  { label: 'Unprocessed',  classes: 'bg-gray-100 text-gray-500 border-gray-200' },
  'transcribed':  { label: 'Transcribed',  classes: 'bg-sky-50 text-sky-600 border-sky-200' },
  'scored':       { label: 'Scored',       classes: 'bg-amber-50 text-amber-600 border-amber-200' },
  'clipped':      { label: 'Clipped',      classes: 'bg-green-50 text-green-600 border-green-200' },
  'reels-ready':  { label: 'Reels Ready',  classes: 'bg-purple-50 text-purple-600 border-purple-200' },
};

export function StatusBadge({ status }: { status: VideoStatus }) {
  const { label, classes } = CONFIG[status];
  return (
    <span className={cn('inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border', classes)}>
      {label}
    </span>
  );
}
