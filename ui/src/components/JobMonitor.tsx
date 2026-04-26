import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronDown, ChevronUp, X, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { formatStepDuration, cn } from '../lib/utils';
import type { ActiveJob } from '../hooks/useJobSocket';
import { api } from '../lib/api';

interface Props {
  job: ActiveJob;
  onDismiss: () => void;
}

export function JobMonitor({ job, onDismiss }: Props) {
  const [expanded, setExpanded] = useState(true);

  const handleCancel = async () => {
    await api.jobs.cancel(job.jobId);
  };

  return (
    <motion.div
      initial={{ y: 120, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      exit={{ y: 120, opacity: 0 }}
      transition={{ type: 'spring', damping: 26, stiffness: 300 }}
      className="fixed bottom-4 right-4 w-[480px] bg-elevated border border-white/10 rounded-2xl shadow-2xl shadow-black/60 z-50 overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.06]">
        <div className="flex items-center gap-2.5">
          {job.status === 'running' && (
            <Loader2 size={15} className="animate-spin text-violet-400" />
          )}
          {job.status === 'complete' && (
            <CheckCircle2 size={15} className="text-emerald-400" />
          )}
          {job.status === 'error' && (
            <AlertCircle size={15} className="text-red-400" />
          )}
          <span className="text-sm font-medium text-white/90">
            {job.status === 'running' ? 'Pipeline running…' : job.status === 'complete' ? 'Complete' : 'Failed'}
          </span>
          <span className="text-xs text-gray-500 truncate max-w-[160px]">{job.videoId}</span>
        </div>
        <div className="flex items-center gap-1">
          {job.status === 'running' && (
            <button onClick={handleCancel} className="text-xs text-red-400/70 hover:text-red-400 px-2 py-1 rounded hover:bg-red-500/10 transition-colors">
              Cancel
            </button>
          )}
          <button onClick={() => setExpanded(e => !e)} className="p-1.5 rounded hover:bg-white/[0.06] text-gray-400 hover:text-white transition-colors">
            {expanded ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          </button>
          {job.status !== 'running' && (
            <button onClick={onDismiss} className="p-1.5 rounded hover:bg-white/[0.06] text-gray-400 hover:text-white transition-colors">
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Progress bar */}
      <div className="h-0.5 bg-white/[0.04]">
        <motion.div
          className={cn('h-full', job.status === 'error' ? 'bg-red-500' : 'bg-violet-500')}
          animate={{ width: `${job.progress}%` }}
          transition={{ duration: 0.4 }}
        />
      </div>

      {/* Step table */}
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ height: 0 }}
            animate={{ height: 'auto' }}
            exit={{ height: 0 }}
            className="overflow-hidden"
          >
            <div className="max-h-[280px] overflow-y-auto">
              {job.status === 'error' && (
                <div className="px-4 py-3 text-xs text-red-400 bg-red-500/5">{job.error}</div>
              )}
              {job.timings.length === 0 && job.status === 'running' && (
                <div className="px-4 py-3 text-xs text-gray-500">Initialising…</div>
              )}
              <table className="w-full text-xs">
                <tbody>
                  {job.timings.map((t, i) => {
                    const isActive = i === job.timings.length - 1 && job.status === 'running';
                    const dur = formatStepDuration(t.startMs, t.endMs);
                    return (
                      <tr key={i} className={cn('border-b border-white/[0.04]', isActive && 'bg-violet-500/[0.04]')}>
                        <td className="px-4 py-2 text-gray-300 flex items-center gap-2">
                          {isActive
                            ? <Loader2 size={11} className="animate-spin text-violet-400 shrink-0" />
                            : <CheckCircle2 size={11} className="text-emerald-500/60 shrink-0" />
                          }
                          {t.name}
                        </td>
                        <td className={cn('px-4 py-2 text-right tabular-nums', isActive ? 'text-violet-400' : 'text-gray-500')}>
                          {isActive ? 'running' : dur}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Current step pill when collapsed */}
      {!expanded && job.status === 'running' && (
        <div className="px-4 py-2 text-xs text-gray-400 truncate">{job.step}</div>
      )}
    </motion.div>
  );
}
