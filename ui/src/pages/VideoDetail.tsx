import { useEffect, useState, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Play, Film, Smartphone, Monitor, Loader2, Database } from 'lucide-react';
import { motion } from 'framer-motion';
import { StatusBadge } from '../components/StatusBadge';
import { ClipCard } from '../components/ClipCard';
import { api, type VideoInfo, type ClipInfo, type OutputMode, type SourceType } from '../lib/api';
import { formatDuration, cn } from '../lib/utils';

type ClipTab = 'clips' | 'reels';

interface Props { onJobStarted: () => void; }

export function VideoDetail({ onJobStarted }: Props) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [video, setVideo] = useState<VideoInfo | null>(null);
  const [clips, setClips] = useState<ClipInfo[]>([]);
  const [tab, setTab] = useState<ClipTab>('clips');
  const [outputMode, setOutputMode] = useState<OutputMode>('normal');
  const [sourceType, setSourceType] = useState<SourceType>('camera');
  const [starting, setStarting] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    const [v, c] = await Promise.all([api.videos.get(id), api.clips.list(id)]);
    setVideo(v);
    setClips(c);
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const startJob = async () => {
    if (!video) return;
    setStarting(true);
    try {
      await api.jobs.start(video.id, video.path, outputMode, sourceType);
      onJobStarted();
    } finally {
      setStarting(false);
    }
  };

  const landscapeClips = clips.filter(c => c.type === 'landscape');
  const reelClips = clips.filter(c => c.type === 'reels');
  const displayClips = tab === 'clips' ? landscapeClips : reelClips;

  if (!video) {
    return (
      <div className="flex items-center justify-center h-full">
        <Loader2 size={24} className="animate-spin text-violet-400" />
      </div>
    );
  }

  return (
    <div className="p-8">
      {/* Back */}
      <button onClick={() => navigate('/')} className="flex items-center gap-1.5 text-sm text-gray-400 hover:text-white mb-6 transition-colors">
        <ArrowLeft size={15} /> Library
      </button>

      {/* Header */}
      <div className="flex items-start justify-between mb-8">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-violet-600/15 flex items-center justify-center">
            <Film size={18} className="text-violet-400" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-white">{video.name}</h1>
            <div className="flex items-center gap-2 mt-0.5">
              <StatusBadge status={video.status} />
              {video.durationS && <span className="text-xs text-gray-500">{formatDuration(video.durationS)}</span>}
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_320px] gap-6">
        {/* Clips area */}
        <div>
          {/* Tabs */}
          <div className="flex gap-1 mb-4 border-b border-white/[0.06] pb-3">
            {[
              { key: 'clips' as ClipTab, label: `Clips (${landscapeClips.length})`, icon: Monitor },
              { key: 'reels' as ClipTab, label: `Reels (${reelClips.length})`, icon: Smartphone },
            ].map(({ key, label, icon: Icon }) => (
              <button key={key} onClick={() => setTab(key)}
                className={cn('flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm transition-colors',
                  tab === key ? 'bg-violet-600/15 text-violet-300' : 'text-gray-400 hover:text-white hover:bg-white/[0.04]')}>
                <Icon size={14} />{label}
              </button>
            ))}
          </div>

          {displayClips.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center border border-dashed border-white/10 rounded-xl">
              <Film size={28} className="text-gray-600 mb-3" />
              <p className="text-sm text-gray-400 mb-1">No {tab} generated yet</p>
              <p className="text-xs text-gray-600">Run the pipeline to generate {tab}</p>
            </div>
          ) : (
            <motion.div
              key={tab}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className={cn('grid gap-3', tab === 'reels'
                ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-3'
                : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3')}
            >
              {displayClips.map(c => <ClipCard key={`${c.type}-${c.index}`} clip={c} />)}
            </motion.div>
          )}
        </div>

        {/* Pipeline controls */}
        <div className="space-y-4">
          <div className="bg-surface border border-white/[0.07] rounded-xl p-5">
            <h2 className="text-sm font-semibold text-white/90 mb-4">Run Pipeline</h2>

            {/* Cache status */}
            <div className="mb-4 space-y-1.5">
              {[
                { flag: video.cacheFlags.hasTranscript, label: 'Transcript cached', icon: Database },
                { flag: video.cacheFlags.hasScores, label: 'Scores cached', icon: Database },
                { flag: video.cacheFlags.hasPlannedClips, label: 'Clips planned', icon: Database },
              ].map(({ flag, label }) => (
                <div key={label} className={cn('flex items-center gap-2 text-xs',
                  flag ? 'text-emerald-400' : 'text-gray-600')}>
                  <div className={cn('w-1.5 h-1.5 rounded-full', flag ? 'bg-emerald-400' : 'bg-white/10')} />
                  {label}
                </div>
              ))}
              {video.cacheFlags.hasPlannedClips && (
                <p className="text-[11px] text-violet-400/70 mt-2 pl-3.5">
                  Clips cached — will skip straight to render
                </p>
              )}
            </div>

            {/* Output mode */}
            <div className="mb-4">
              <label className="text-xs text-gray-400 mb-2 block font-medium">Output</label>
              <div className="grid grid-cols-3 gap-1.5">
                {(['normal', 'reels', 'both'] as OutputMode[]).map(m => (
                  <button key={m} onClick={() => setOutputMode(m)}
                    className={cn('py-1.5 rounded-lg text-xs font-medium capitalize transition-colors border',
                      outputMode === m
                        ? 'bg-violet-600/20 border-violet-500/40 text-violet-300'
                        : 'border-white/[0.08] text-gray-400 hover:text-white hover:border-white/20')}>
                    {m}
                  </button>
                ))}
              </div>
            </div>

            {/* Source type */}
            <div className="mb-5">
              <label className="text-xs text-gray-400 mb-2 block font-medium">Source Type</label>
              <div className="grid grid-cols-2 gap-1.5">
                {(['camera', 'screen'] as SourceType[]).map(s => (
                  <button key={s} onClick={() => setSourceType(s)}
                    className={cn('py-1.5 rounded-lg text-xs font-medium capitalize transition-colors border',
                      sourceType === s
                        ? 'bg-violet-600/20 border-violet-500/40 text-violet-300'
                        : 'border-white/[0.08] text-gray-400 hover:text-white hover:border-white/20')}>
                    {s === 'camera' ? '📷 Camera' : '🖥️ Screen'}
                  </button>
                ))}
              </div>
            </div>

            {/* Run button */}
            <button onClick={startJob} disabled={starting}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors">
              {starting ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} fill="white" />}
              {starting ? 'Starting…' : 'Run Pipeline'}
            </button>
          </div>

          {/* Stats */}
          {(video.clipCount > 0 || video.reelCount > 0) && (
            <div className="bg-surface border border-white/[0.07] rounded-xl p-4">
              <h3 className="text-xs font-semibold text-gray-400 mb-3 uppercase tracking-wider">Output</h3>
              <div className="grid grid-cols-2 gap-3">
                <div className="text-center p-3 bg-white/[0.03] rounded-lg">
                  <p className="text-2xl font-bold text-white">{video.clipCount}</p>
                  <p className="text-xs text-gray-500 mt-0.5">Clips</p>
                </div>
                <div className="text-center p-3 bg-white/[0.03] rounded-lg">
                  <p className="text-2xl font-bold text-violet-400">{video.reelCount}</p>
                  <p className="text-xs text-gray-500 mt-0.5">Reels</p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
