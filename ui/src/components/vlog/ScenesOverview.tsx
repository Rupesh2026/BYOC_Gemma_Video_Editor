import { useState, useEffect } from 'react';
import {
  X, ChevronDown, ChevronUp, Sparkles, Volume2,
  Loader2, Trash2, RefreshCw, Check,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { api } from '../../lib/api';
import type { VlogProject, VlogScene, LanguageOption } from '../../lib/api';

type Gender = 'female' | 'male';
type ScriptStyle = 'casual' | 'documentary' | 'energetic' | 'educational';

const STYLE_OPTIONS: { value: ScriptStyle; label: string }[] = [
  { value: 'casual',      label: 'Casual' },
  { value: 'documentary', label: 'Documentary' },
  { value: 'energetic',   label: 'Energetic' },
  { value: 'educational', label: 'Educational' },
];

const FALLBACK_FEMALE: Record<string, string> = {
  'en-us': 'af_heart', 'en-gb': 'bf_emma',
  'es': 'es_ES-mls-medium', 'hi': 'hi_IN-deepika-medium',
};
const FALLBACK_MALE: Record<string, string> = {
  'en-us': 'am_michael', 'en-gb': 'bm_george',
  'es': 'es_ES-mls-medium', 'hi': 'hi_IN-deepika-medium',
};

function wordsPerSecond(): number { return 150 / 60; }
function durationToMaxWords(dur: number): number { return Math.max(20, Math.round(dur * wordsPerSecond())); }
function sceneDuration(scene: VlogScene): number {
  const end = scene.trimEnd ?? scene.endTime;
  return end != null ? Math.max(end - scene.trimStart, 2) : 30;
}

function resolveVoice(language: string, gender: Gender, languages: LanguageOption[]): string {
  const lang = languages.find(l => l.code === language);
  if (lang) return gender === 'female' ? lang.femaleVoice : lang.maleVoice;
  return gender === 'female'
    ? (FALLBACK_FEMALE[language] ?? 'af_heart')
    : (FALLBACK_MALE[language]  ?? 'am_michael');
}

interface ScenesOverviewProps {
  vlogId: string;
  scenes: VlogScene[];
  onClose: () => void;
  onUpdate: (proj: VlogProject) => void;
  onSelectScene: (id: string) => void;
}

export function ScenesOverview({ vlogId, scenes, onClose, onUpdate, onSelectScene }: ScenesOverviewProps) {
  const [languages, setLanguages]     = useState<LanguageOption[]>([]);
  const [voiceStatus, setVoiceStatus] = useState<{ kokoroReady: boolean; piperVoices: string[] } | null>(null);
  const [expanded, setExpanded]       = useState<Set<string>>(new Set());
  const [localScripts, setLocalScripts] = useState<Record<string, string>>({});
  const [prompts, setPrompts]         = useState<Record<string, string>>({});
  const [style, setStyle]             = useState<ScriptStyle>('casual');
  const [language, setLanguage]       = useState('en-us');
  const [genders, setGenders]         = useState<Record<string, Gender>>({});
  const [showRegen, setShowRegen]     = useState<Set<string>>(new Set());
  const [generating, setGenerating]   = useState<string | null>(null);
  const [genAudio, setGenAudio]       = useState<string | null>(null);
  const [deletingTrack, setDeletingTrack] = useState<string | null>(null);
  const [errors, setErrors]           = useState<Record<string, string>>({});

  useEffect(() => {
    api.vlogs.listLanguages().then(setLanguages).catch(() => {});
    api.vlogs.voiceStatus().then(setVoiceStatus).catch(() => {});
  }, []);

  // Mirror scripts from backend (never overwrite user edits)
  useEffect(() => {
    setLocalScripts(prev => {
      const next = { ...prev };
      scenes.forEach(s => { if (s.script && !next[s.id]) next[s.id] = s.script; });
      return next;
    });
  }, [scenes]);

  function toggleExpanded(id: string) {
    setExpanded(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  function toggleRegen(id: string) {
    setShowRegen(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  function getGender(sceneId: string): Gender {
    return genders[sceneId] ?? 'female';
  }

  function setGender(sceneId: string, g: Gender) {
    setGenders(prev => ({ ...prev, [sceneId]: g }));
  }

  function clearError(id: string) {
    setErrors(prev => { const n = { ...prev }; delete n[id]; return n; });
  }

  async function persistScript(sceneId: string, script: string) {
    try {
      await api.vlogs.updateScene(vlogId, sceneId, { script });
      const proj = await api.vlogs.get(vlogId);
      onUpdate(proj);
    } catch {}
  }

  async function handleGenerate(scene: VlogScene) {
    setGenerating(scene.id);
    clearError(scene.id);
    const dur = sceneDuration(scene);
    const maxWords = durationToMaxWords(dur);
    try {
      const { script } = await api.vlogs.generateScript(vlogId, scene.id, {
        prompt: prompts[scene.id] || scene.videoFile,
        style,
        maxWords,
        language,
      });
      if (!script) throw new Error('Gemma returned an empty script. Try a different prompt.');
      setLocalScripts(p => ({ ...p, [scene.id]: script }));
      await persistScript(scene.id, script);
      setShowRegen(prev => { const n = new Set(prev); n.delete(scene.id); return n; });
    } catch (e: any) {
      setErrors(p => ({ ...p, [scene.id]: e.message ?? 'Generation failed' }));
    } finally {
      setGenerating(null);
    }
  }

  async function handleGenerateAudio(scene: VlogScene) {
    const script = localScripts[scene.id] ?? scene.script;
    if (!script?.trim()) {
      setErrors(p => ({ ...p, [scene.id]: 'Write a script first' }));
      return;
    }
    setGenAudio(scene.id);
    clearError(scene.id);
    const gender = getGender(scene.id);
    const voice  = resolveVoice(language, gender, languages);
    try {
      const proj = await api.vlogs.generateAudio(vlogId, scene.id, { language, voice });
      onUpdate(proj);
    } catch (e: any) {
      setErrors(p => ({ ...p, [scene.id]: e.message ?? 'Audio failed' }));
    } finally {
      setGenAudio(null);
    }
  }

  async function handleDeleteTrack(scene: VlogScene, trackId: string) {
    setDeletingTrack(trackId);
    try {
      await api.vlogs.deleteAudio(vlogId, scene.id, trackId);
      const proj = await api.vlogs.get(vlogId);
      onUpdate(proj);
    } catch {} finally {
      setDeletingTrack(null);
    }
  }

  async function handleActivateTrack(scene: VlogScene, trackId: string) {
    try {
      const proj = await api.vlogs.activateAudio(vlogId, scene.id, trackId);
      onUpdate(proj);
    } catch {}
  }

  return (
    <div className="fixed inset-y-0 left-0 z-40 flex" style={{ top: 44 }}>
      {/* Backdrop */}
      <div className="fixed inset-0 bg-black/40 backdrop-blur-[1px]" onClick={onClose} />

      {/* Panel */}
      <div className="relative z-10 w-96 bg-[#111] border-r border-white/[0.06] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center gap-2 px-4 py-3 border-b border-white/[0.06] flex-shrink-0">
          <span className="text-xs font-semibold text-gray-200 flex-1">All Scenes</span>
          {/* Global style selector */}
          <select
            value={style}
            onChange={e => setStyle(e.target.value as ScriptStyle)}
            className="text-[10px] bg-elevated border border-white/[0.08] rounded px-1.5 py-1 text-gray-400 focus:outline-none"
          >
            {STYLE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          {/* Global language */}
          <select
            value={language}
            onChange={e => setLanguage(e.target.value)}
            className="text-[10px] bg-elevated border border-white/[0.08] rounded px-1.5 py-1 text-gray-400 focus:outline-none"
          >
            {languages.length > 0
              ? languages.map(l => <option key={l.code} value={l.code}>{l.label}</option>)
              : <>
                  <option value="en-us">English (US)</option>
                  <option value="en-gb">English (UK)</option>
                  <option value="hi">Hindi</option>
                  <option value="es">Spanish</option>
                </>
            }
          </select>
          <button onClick={onClose} className="p-1 text-gray-600 hover:text-gray-300 transition-colors">
            <X size={14} />
          </button>
        </div>

        {/* Scene list */}
        <div className="flex-1 overflow-y-auto">
          {scenes.length === 0 && (
            <div className="flex items-center justify-center h-32">
              <p className="text-xs text-gray-600 italic">No scenes yet</p>
            </div>
          )}
          {scenes.map((scene, idx) => {
            const isExpanded  = expanded.has(scene.id);
            const isRegen     = showRegen.has(scene.id);
            const script      = localScripts[scene.id] ?? scene.script ?? '';
            const dur         = sceneDuration(scene);
            const maxWords    = durationToMaxWords(dur);
            const wordCount   = script.split(/\s+/).filter(Boolean).length;
            const gender      = getGender(scene.id);
            const hasAudio    = !!scene.activeAudioTrack;
            const activeTrack = scene.audioTracks.find(t => t.id === scene.activeAudioTrack);
            const isGenScript = generating === scene.id;
            const isGenAudio  = genAudio === scene.id;
            const langObj     = languages.find(l => l.code === language);
            const isKokoro    = langObj ? langObj.engine === 'Kokoro' : language.startsWith('en');
            const err         = errors[scene.id];

            return (
              <div key={scene.id} className="border-b border-white/[0.04]">
                {/* Card header */}
                <button
                  className="w-full flex items-center gap-2 px-4 py-3 hover:bg-white/[0.02] transition-colors text-left"
                  onClick={() => { toggleExpanded(scene.id); onSelectScene(scene.id); }}
                >
                  <span className="text-[10px] font-bold text-gray-500 w-6 flex-shrink-0">S{idx + 1}</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-gray-300 truncate">{scene.videoFile}</p>
                    <p className="text-[9px] text-gray-600 mt-0.5">
                      {dur.toFixed(0)}s · {wordCount} words
                      {hasAudio && <span className="ml-2 text-gray-300">♫ Audio</span>}
                    </p>
                  </div>
                  {isExpanded ? <ChevronUp size={12} className="text-gray-600" /> : <ChevronDown size={12} className="text-gray-600" />}
                </button>

                {isExpanded && (
                  <div className="px-4 pb-4 space-y-3">
                    {/* Script textarea */}
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[9px] uppercase tracking-wider text-gray-600">Script</span>
                        <span className={cn('text-[9px]', wordCount > maxWords ? 'text-amber-400' : 'text-gray-700')}>
                          {wordCount}/{maxWords} words
                        </span>
                      </div>
                      <textarea
                        value={script}
                        onChange={e => setLocalScripts(p => ({ ...p, [scene.id]: e.target.value }))}
                        onBlur={() => script && persistScript(scene.id, script)}
                        placeholder="Type or generate a script…"
                        rows={4}
                        className="w-full bg-[#0a0a0a] border border-white/[0.06] rounded-lg px-3 py-2 text-xs text-gray-200 placeholder-gray-700 resize-none focus:outline-none focus:border-white/20"
                      />
                    </div>

                    {/* Regen toggle */}
                    <button
                      onClick={() => toggleRegen(scene.id)}
                      className="flex items-center gap-1.5 text-[10px] text-gray-600 hover:text-gray-300 transition-colors"
                    >
                      <RefreshCw size={10} />
                      {isRegen ? 'Hide prompt' : 'Regenerate with new prompt'}
                    </button>

                    {isRegen && (
                      <div className="space-y-2">
                        <textarea
                          value={prompts[scene.id] ?? ''}
                          onChange={e => setPrompts(p => ({ ...p, [scene.id]: e.target.value }))}
                          placeholder="Describe the scene…"
                          rows={2}
                          className="w-full bg-[#0a0a0a] border border-white/[0.06] rounded-lg px-3 py-2 text-xs text-gray-200 placeholder-gray-700 resize-none focus:outline-none focus:border-white/20"
                        />
                        <button
                          onClick={() => handleGenerate(scene)}
                          disabled={isGenScript}
                          className={cn(
                            'w-full flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium border',
                            'bg-white/10 border-white/20 text-white hover:bg-white/20',
                            isGenScript && 'opacity-50 pointer-events-none',
                          )}
                        >
                          {isGenScript
                            ? <><Loader2 size={11} className="animate-spin" /> Generating…</>
                            : <><Sparkles size={11} /> Generate</>}
                        </button>
                      </div>
                    )}

                    {/* Audio section */}
                    <div className="pt-1 border-t border-white/[0.04] space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[9px] uppercase tracking-wider text-gray-600 flex items-center gap-1">
                          <Volume2 size={10} /> Audio
                        </span>
                        {/* Gender toggle */}
                        <div className="flex gap-1">
                          <button
                            onClick={() => setGender(scene.id, 'female')}
                            className={cn(
                              'px-1.5 py-0.5 rounded text-[9px] border transition-colors',
                              gender === 'female'
                                ? 'bg-white/5 border-white/10 text-gray-300'
                                : 'border-white/[0.08] text-gray-600 hover:text-gray-300',
                            )}
                          >♀</button>
                          <button
                            onClick={() => setGender(scene.id, 'male')}
                            className={cn(
                              'px-1.5 py-0.5 rounded text-[9px] border transition-colors',
                              gender === 'male'
                                ? 'bg-white/5 border-white/10 text-gray-300'
                                : 'border-white/[0.08] text-gray-600 hover:text-gray-300',
                            )}
                          >♂</button>
                        </div>
                      </div>

                      {voiceStatus && !isKokoro && (() => {
                        const v = resolveVoice(language, getGender(scene.id), languages);
                        const ok = voiceStatus.piperVoices.some(p => v.startsWith(p) || p.startsWith(v));
                        return ok
                          ? <p className="text-[8px] text-white/50">✓ Voice ready</p>
                          : <p className="text-[8px] text-amber-400/80">✗ Download {v}.onnx → scripts/voices/</p>;
                      })()}

                      {/* Active track */}
                      {hasAudio && activeTrack && (
                        <div className="flex items-center gap-2 px-2 py-1.5 rounded-md bg-white/5 border border-white/10">
                          <Check size={10} className="text-gray-300 flex-shrink-0" />
                          <span className="text-[10px] text-gray-300 flex-1 truncate">
                            {activeTrack.label ?? 'Active track'}
                            {activeTrack.durationS && ` · ${activeTrack.durationS.toFixed(1)}s`}
                          </span>
                          <button
                            onClick={() => handleDeleteTrack(scene, activeTrack.id)}
                            disabled={deletingTrack === activeTrack.id}
                            title="Remove audio"
                            className="p-0.5 rounded text-gray-600 hover:text-red-400 transition-colors"
                          >
                            {deletingTrack === activeTrack.id
                              ? <Loader2 size={10} className="animate-spin" />
                              : <Trash2 size={10} />}
                          </button>
                        </div>
                      )}

                      {/* Inactive tracks */}
                      {scene.audioTracks.filter(t => t.id !== scene.activeAudioTrack).map(t => (
                        <div key={t.id} className="flex items-center gap-2 px-2 py-1 rounded-md bg-white/[0.02] border border-white/[0.05]">
                          <span className="text-[10px] text-gray-500 flex-1 truncate">{t.label ?? t.file}</span>
                          <button
                            onClick={() => handleActivateTrack(scene, t.id)}
                            title="Set as active"
                            className="text-[8px] px-1.5 py-0.5 border border-white/20 text-white rounded hover:bg-white/100"
                          >
                            Use
                          </button>
                          <button
                            onClick={() => handleDeleteTrack(scene, t.id)}
                            disabled={deletingTrack === t.id}
                            className="p-0.5 rounded text-gray-700 hover:text-red-400 transition-colors"
                          >
                            {deletingTrack === t.id
                              ? <Loader2 size={9} className="animate-spin" />
                              : <Trash2 size={9} />}
                          </button>
                        </div>
                      ))}

                      {/* Generate audio button */}
                      <button
                        onClick={() => handleGenerateAudio(scene)}
                        disabled={isGenAudio || !!genAudio}
                        className={cn(
                          'w-full flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs border transition-colors',
                          hasAudio
                            ? 'bg-white/[0.02] border-white/[0.08] text-gray-500 hover:text-gray-300 hover:bg-white/[0.04]'
                            : 'bg-white/5 border-white/10 text-gray-300 hover:bg-white/5',
                          (isGenAudio || !!genAudio) && 'opacity-50 pointer-events-none',
                        )}
                      >
                        {isGenAudio
                          ? <><Loader2 size={11} className="animate-spin" /> Generating…</>
                          : <><Volume2 size={11} /> {hasAudio ? 'Replace Audio' : 'Generate Audio'}</>}
                      </button>
                    </div>

                    {err && (
                      <p className="text-[10px] text-red-400 bg-red-500/10 rounded px-2 py-1">{err}</p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
