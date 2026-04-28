import { useState, useEffect, useRef } from 'react';
import {
  Sparkles, Volume2, Loader2, ChevronLeft, ChevronRight,
  RefreshCw, Trash2, Check,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { api } from '../../lib/api';
import type { VlogProject, VlogScene, LanguageOption } from '../../lib/api';

const STYLE_OPTIONS = [
  { value: 'casual',      label: 'Casual' },
  { value: 'documentary', label: 'Documentary' },
  { value: 'energetic',   label: 'Energetic' },
  { value: 'educational', label: 'Educational' },
] as const;
type ScriptStyle = typeof STYLE_OPTIONS[number]['value'];

type Gender = 'female' | 'male';

const FALLBACK_FEMALE: Record<string, string> = {
  'en-us': 'af_heart',
  'en-gb': 'bf_emma',
};
const FALLBACK_MALE: Record<string, string> = {
  'en-us': 'am_michael',
  'en-gb': 'bm_george',
};

function wordsPerSecond() { return 150 / 60; }
function durationToMaxWords(dur: number) { return Math.max(60, Math.round(dur * wordsPerSecond())); }
function sceneDuration(scene: VlogScene): number {
  const end = scene.trimEnd ?? scene.endTime;
  return end != null ? Math.max(end - scene.trimStart, 2) : 30;
}

interface ScriptPanelProps {
  vlogId: string;
  scenes: VlogScene[];
  onSelectScene: (id: string) => void;
  onUpdate: (proj: VlogProject) => void;
}

export function ScriptPanel({ vlogId, scenes, onSelectScene, onUpdate }: ScriptPanelProps) {
  // ── Global audio settings (affect all scenes) ────────────────────────────
  const [language, setLanguage]   = useState('en-us');
  const [gender, setGender]       = useState<Gender>('female');
  const [voice, setVoice]         = useState(FALLBACK_FEMALE['en-us']!);
  const [languages, setLanguages] = useState<LanguageOption[]>([]);
  const [voiceStatus, setVoiceStatus] = useState<{ kokoroReady: boolean; piperVoices: string[] } | null>(null);

  // ── Per-scene state ───────────────────────────────────────────────────────
  const [activeIdx, setActiveIdx]       = useState(0);
  const [localScripts, setLocalScripts] = useState<Record<string, string>>({});
  const [prompts, setPrompts]           = useState<Record<string, string>>({});
  const [style, setStyle]               = useState<ScriptStyle>('casual');

  // ── Loading states ────────────────────────────────────────────────────────
  const [generating, setGenerating] = useState<string | null>(null); // sceneId
  const [genElapsed, setGenElapsed] = useState(0); // seconds elapsed while generating
  const genTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [genAudio, setGenAudio]     = useState<string | null>(null); // sceneId
  const [deletingTrack, setDeletingTrack] = useState<string | null>(null);
  const [scriptError, setScriptError] = useState<string | null>(null);
  const [audioError, setAudioError]   = useState<string | null>(null);

  // ── Boot ──────────────────────────────────────────────────────────────────
  useEffect(() => {
    api.vlogs.listLanguages().then(setLanguages).catch(() => {});
    api.vlogs.voiceStatus().then(setVoiceStatus).catch(() => {});
  }, []);

  // Mirror scripts from backend without clobbering user edits
  useEffect(() => {
    setLocalScripts(prev => {
      const next = { ...prev };
      scenes.forEach(s => { if (s.script && !next[s.id]) next[s.id] = s.script; });
      return next;
    });
  }, [scenes]);

  // Derive voice whenever language or gender changes
  useEffect(() => {
    const lang = languages.find(l => l.code === language);
    if (lang) {
      setVoice(gender === 'female' ? lang.femaleVoice : lang.maleVoice);
    } else {
      setVoice(gender === 'female'
        ? (FALLBACK_FEMALE[language] ?? '')
        : (FALLBACK_MALE[language]  ?? ''));
    }
  }, [language, gender, languages]);

  // ── Helpers ───────────────────────────────────────────────────────────────
  const safeIdx     = Math.min(activeIdx, Math.max(scenes.length - 1, 0));
  const activeScene = scenes[safeIdx] ?? null;
  const script      = localScripts[activeScene?.id ?? ''] ?? '';
  const dur         = activeScene ? sceneDuration(activeScene) : 30;
  const maxWords    = durationToMaxWords(dur);
  const wordCount   = script.split(/\s+/).filter(Boolean).length;

  const langObj   = languages.find(l => l.code === language);
  const engine    = langObj?.engine ?? (language.startsWith('en') ? 'Kokoro' : 'Piper');
  const isKokoro  = engine === 'Kokoro';

  const activeTrack = activeScene
    ? activeScene.audioTracks.find(t => t.id === activeScene.activeAudioTrack)
    : null;
  const hasAudio = !!activeTrack;

  function goTo(idx: number) {
    const clamped = Math.max(0, Math.min(idx, scenes.length - 1));
    setActiveIdx(clamped);
    const s = scenes[clamped];
    if (s) onSelectScene(s.id);
    setScriptError(null);
    setAudioError(null);
  }

  async function persistScript(sceneId: string, text: string) {
    try {
      await api.vlogs.updateScene(vlogId, sceneId, { script: text });
      const proj = await api.vlogs.get(vlogId);
      onUpdate(proj);
    } catch {}
  }

  // ── Generate script (any time, overwrites) ───────────────────────────────
  async function handleGenerate() {
    if (!activeScene) return;
    const sceneId = activeScene.id;
    setGenerating(sceneId);
    setGenElapsed(0);
    setScriptError(null);
    genTimerRef.current = setInterval(() => setGenElapsed(s => s + 1), 1000);
    try {
      const { script: newScript } = await api.vlogs.generateScript(vlogId, sceneId, {
        prompt: prompts[sceneId] || activeScene.videoFile,
        style,
        maxWords,
        language,
      });
      if (!newScript) throw new Error('Gemma returned an empty script. Try a different prompt.');
      setLocalScripts(p => ({ ...p, [sceneId]: newScript }));
      await persistScript(sceneId, newScript);
    } catch (e: any) {
      setScriptError(e.message ?? 'Generation failed');
    } finally {
      if (genTimerRef.current) { clearInterval(genTimerRef.current); genTimerRef.current = null; }
      setGenerating(null);
    }
  }

  // ── Generate / Replace audio ──────────────────────────────────────────────
  async function handleGenerateAudio() {
    if (!activeScene) return;
    const currentScript = localScripts[activeScene.id] ?? activeScene.script;
    if (!currentScript?.trim()) {
      setAudioError('Write or generate a script first'); return;
    }
    setGenAudio(activeScene.id);
    setAudioError(null);
    try {
      const proj = await api.vlogs.generateAudio(vlogId, activeScene.id, { language, voice });
      onUpdate(proj);
    } catch (e: any) {
      setAudioError(e.message ?? 'Audio generation failed');
    } finally {
      setGenAudio(null);
    }
  }

  async function handleDeleteTrack(sceneId: string, trackId: string) {
    setDeletingTrack(trackId);
    setAudioError(null);
    try {
      await api.vlogs.deleteAudio(vlogId, sceneId, trackId);
      const proj = await api.vlogs.get(vlogId);
      onUpdate(proj);
    } catch (e: any) {
      setAudioError(e.message ?? 'Delete failed');
    } finally {
      setDeletingTrack(null);
    }
  }

  async function handleActivateTrack(sceneId: string, trackId: string) {
    try {
      const proj = await api.vlogs.activateAudio(vlogId, sceneId, trackId);
      onUpdate(proj);
    } catch {}
  }

  // ── Empty state ───────────────────────────────────────────────────────────
  if (scenes.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-3 p-6 text-center">
        <Sparkles size={20} className="text-gray-700" />
        <p className="text-xs text-gray-500">Add videos to begin scripting</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">

      {/* ── Voice settings — always visible at top ── */}
      <div className="px-4 pt-3 pb-3 border-b border-white/[0.06] flex-shrink-0 space-y-2.5">
        <p className="text-[9px] uppercase tracking-wider text-gray-600">Voice Settings</p>

        {/* Language */}
        <div>
          <label className="block text-[9px] text-gray-600 mb-1">Language</label>
          <select
            value={language}
            onChange={e => setLanguage(e.target.value)}
            className="w-full text-xs bg-[#0a0a0a] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-gray-200 focus:outline-none focus:border-white/20"
          >
            {languages.length > 0
              ? languages.map(l => (
                  <option key={l.code} value={l.code}>{l.label} · {l.engine}</option>
                ))
              : <>
                  <option value="en-us">English (US) · Kokoro</option>
                  <option value="en-gb">English (UK) · Kokoro</option>
                </>
            }
          </select>
        </div>

        {/* Gender + voice ID */}
        <div className="flex gap-2">
          <div className="flex gap-1 flex-shrink-0">
            <button
              onClick={() => setGender('female')}
              className={cn(
                'px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors',
                gender === 'female'
                  ? 'bg-white/5 border-white/10 text-gray-300'
                  : 'border-white/[0.08] text-gray-500 hover:text-gray-300',
              )}
            >♀ F</button>
            <button
              onClick={() => setGender('male')}
              className={cn(
                'px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors',
                gender === 'male'
                  ? 'bg-white/5 border-white/10 text-gray-300'
                  : 'border-white/[0.08] text-gray-500 hover:text-gray-300',
              )}
            >♂ M</button>
          </div>
          <input
            type="text"
            value={voice}
            onChange={e => setVoice(e.target.value)}
            title="Voice ID"
            placeholder="voice ID"
            className="flex-1 min-w-0 text-[10px] bg-[#0a0a0a] border border-white/[0.06] rounded px-2 py-1.5 text-gray-400 focus:outline-none focus:border-white/20 truncate"
          />
          <span className={cn(
            'self-center text-[8px] px-1.5 py-0.5 rounded font-medium flex-shrink-0',
            isKokoro ? 'bg-white text-black' : 'bg-white/5 text-gray-300',
          )}>
            {engine}
          </span>
        </div>

        {/* Voice readiness status */}
        {voiceStatus && (() => {
          if (isKokoro) {
            return voiceStatus.kokoroReady
              ? <p className="text-[8px] text-white/50">✓ Kokoro ready</p>
              : <p className="text-[8px] text-red-400/80">
                  ✗ Kokoro model missing — place kokoro-v1.0.onnx + voices-v1.0.bin in scripts/kokoro/
                </p>;
          }
          // Piper — check if the selected voice file exists
          const voiceInstalled = voiceStatus.piperVoices.some(v => voice.startsWith(v) || v.startsWith(voice));
          return voiceInstalled
            ? <p className="text-[8px] text-white/50">✓ Voice model ready</p>
            : <p className="text-[8px] text-amber-400/80">
                ✗ Voice model not found — download <strong>{voice}.onnx</strong> + <strong>{voice}.onnx.json</strong> from{' '}
                <a href="https://huggingface.co/rhasspy/piper-voices" target="_blank" rel="noreferrer"
                   className="underline text-amber-300">HuggingFace rhasspy/piper-voices</a>{' '}
                → place in scripts/voices/
              </p>;
        })()}
      </div>

      {/* ── Scene selector dots ── */}
      <div className="px-4 py-2.5 border-b border-white/[0.06] flex-shrink-0">
        <div className="flex items-center gap-1.5 flex-wrap">
          {scenes.map((scene, i) => {
            const done    = !!scene.activeAudioTrack;
            const hasScript = !!(localScripts[scene.id] || scene.script);
            const isActive = i === safeIdx;
            return (
              <button
                key={scene.id}
                onClick={() => goTo(i)}
                title={`Scene ${i + 1}${done ? ' · audio ready' : hasScript ? ' · scripted' : ''}`}
                className={cn(
                  'rounded-full flex items-center justify-center text-[9px] font-bold select-none transition-all',
                  isActive ? 'w-6 h-6 ring-2 ring-offset-1 ring-offset-[#111]' : 'w-5 h-5',
                  done     ? 'bg-white text-black ring-white/30'
                  : hasScript ? 'bg-white/20 text-white ring-white/30'
                  : isActive  ? 'bg-white text-black ring-white/30'
                  : 'bg-white/[0.06] text-gray-500 hover:bg-white/[0.10]',
                )}
              >
                {done ? '✓' : i + 1}
              </button>
            );
          })}
          <span className="text-[9px] text-gray-700 ml-1">
            {scenes.filter(s => s.activeAudioTrack).length}/{scenes.length} with audio
          </span>
        </div>
      </div>

      {/* ── Scene content ── */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {activeScene && (
          <>
            {/* Scene info */}
            <div className="flex items-center justify-between">
              <p className="text-[10px] text-gray-500 uppercase tracking-wider">
                Scene {safeIdx + 1} of {scenes.length}
              </p>
              <span className="text-[9px] text-gray-600 bg-white/[0.04] px-1.5 py-0.5 rounded">
                {dur.toFixed(0)}s → ~{maxWords} words
              </span>
            </div>
            <p className="text-[11px] text-gray-500 truncate -mt-2">{activeScene.videoFile}</p>

            {/* Prompt */}
            <div>
              <label className="block text-[9px] uppercase tracking-wider text-gray-600 mb-1.5">
                Scene description <span className="normal-case text-gray-700">(optional)</span>
              </label>
              <textarea
                value={prompts[activeScene.id] ?? ''}
                onChange={e => setPrompts(p => ({ ...p, [activeScene.id]: e.target.value }))}
                placeholder={`Describe the scene in detail — what's happening, the mood, key moments, what you want viewers to feel…`}
                rows={4}
                className="w-full bg-[#0a0a0a] border border-white/[0.08] rounded-lg px-3 py-2 text-xs text-gray-200 placeholder-gray-700 resize-y focus:outline-none focus:border-white/20"
              />
            </div>

            {/* Style + Generate */}
            <div className="flex gap-2">
              <select
                value={style}
                onChange={e => setStyle(e.target.value as ScriptStyle)}
                className="flex-1 text-xs bg-[#0a0a0a] border border-white/[0.08] rounded px-2 py-1.5 text-gray-300 focus:outline-none"
              >
                {STYLE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <button
                onClick={handleGenerate}
                disabled={generating === activeScene.id}
                className={cn(
                  'flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium flex-shrink-0 border transition-colors',
                  'bg-white/10 border-white/20 text-white hover:bg-white/20',
                  generating === activeScene.id && 'opacity-50 pointer-events-none',
                )}
              >
                {generating === activeScene.id
                  ? <><Loader2 size={11} className="animate-spin" /> Gemma writing… {genElapsed}s</>
                  : script
                    ? <><RefreshCw size={11} /> Regenerate</>
                    : <><Sparkles size={11} /> Generate</>}
              </button>
            </div>

            {scriptError && (
              <p className="text-xs text-red-400 bg-red-500/10 rounded px-3 py-2">{scriptError}</p>
            )}

            {/* Script textarea */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-[9px] uppercase tracking-wider text-gray-600">Script</label>
                <span className={cn('text-[9px]', wordCount > maxWords ? 'text-amber-400' : 'text-gray-600')}>
                  {wordCount}/{maxWords} words
                </span>
              </div>
              <textarea
                value={script}
                onChange={e => setLocalScripts(p => ({ ...p, [activeScene.id]: e.target.value }))}
                onBlur={() => script && persistScript(activeScene.id, script)}
                placeholder={`Type or generate a script…${langObj && !langObj.label.toLowerCase().startsWith('english') ? ` (in ${langObj.label})` : ''}`}
                rows={6}
                className="w-full bg-[#0a0a0a] border border-white/[0.08] rounded-lg px-3 py-2.5 text-sm text-gray-200 placeholder-gray-600 resize-none focus:outline-none focus:border-white/20"
              />
              {wordCount > maxWords && (
                <p className="text-[9px] text-gray-600 mt-1">
                  ~{Math.round(wordCount / (150 / 60))}s of audio estimated
                </p>
              )}
            </div>

            {/* ── Audio section ── */}
            <div className="space-y-2.5 pt-1 border-t border-white/[0.05]">
              <p className="text-[9px] uppercase tracking-wider text-gray-600 flex items-center gap-1.5 pt-1">
                <Volume2 size={10} /> Audio
                {hasAudio && (
                  <span className="text-gray-300 text-[8px] normal-case ml-1">● Ready</span>
                )}
              </p>

              {/* Active track */}
              {hasAudio && activeTrack && (
                <div className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-white/5 border border-white/10">
                  <Check size={11} className="text-gray-300 flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-[10px] text-gray-300 truncate">{activeTrack.label ?? 'AI Voice'}</p>
                    {activeTrack.durationS && (
                      <p className="text-[8px] text-gray-400">{activeTrack.durationS.toFixed(1)}s</p>
                    )}
                  </div>
                  <audio
                    src={api.streamUrl(`vlogs/${vlogId}/audio/${activeTrack.file}`)}
                    controls
                    className="h-6 w-20 flex-shrink-0"
                  />
                  <button
                    onClick={() => handleDeleteTrack(activeScene.id, activeTrack.id)}
                    disabled={deletingTrack === activeTrack.id}
                    title="Delete audio"
                    className="p-1 rounded text-gray-600 hover:text-red-400 transition-colors flex-shrink-0"
                  >
                    {deletingTrack === activeTrack.id
                      ? <Loader2 size={11} className="animate-spin" />
                      : <Trash2 size={11} />}
                  </button>
                </div>
              )}

              {/* Inactive tracks */}
              {activeScene.audioTracks.filter(t => t.id !== activeScene.activeAudioTrack).map(t => (
                <div key={t.id} className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white/[0.02] border border-white/[0.05]">
                  <span className="text-[9px] text-gray-500 flex-1 truncate">{t.label ?? t.file}</span>
                  <button
                    onClick={() => handleActivateTrack(activeScene.id, t.id)}
                    className="text-[8px] px-1.5 py-0.5 border border-white/20 text-white rounded hover:bg-white/100"
                  >Use</button>
                  <button
                    onClick={() => handleDeleteTrack(activeScene.id, t.id)}
                    disabled={deletingTrack === t.id}
                    className="p-0.5 rounded text-gray-700 hover:text-red-400 transition-colors"
                  >
                    {deletingTrack === t.id
                      ? <Loader2 size={9} className="animate-spin" />
                      : <Trash2 size={9} />}
                  </button>
                </div>
              ))}

              {/* Generate / Replace audio */}
              <button
                onClick={handleGenerateAudio}
                disabled={genAudio === activeScene.id || !script.trim()}
                className={cn(
                  'w-full flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-medium border transition-colors',
                  hasAudio
                    ? 'bg-white/[0.03] border-white/[0.08] text-gray-400 hover:text-gray-200 hover:bg-white/[0.06]'
                    : 'bg-white/5 border-white/10 text-gray-300 hover:bg-white/5',
                  (genAudio === activeScene.id || !script.trim()) && 'opacity-40 pointer-events-none',
                )}
              >
                {genAudio === activeScene.id
                  ? <><Loader2 size={12} className="animate-spin" /> Generating audio…</>
                  : <><Volume2 size={12} /> {hasAudio ? 'Replace Audio' : 'Generate Audio'}</>}
              </button>
              {!script.trim() && (
                <p className="text-[8px] text-gray-700 text-center">Generate or write a script first</p>
              )}

              {audioError && (
                <p className="text-xs text-red-400 bg-red-500/10 rounded px-3 py-2">{audioError}</p>
              )}
            </div>

            {/* ── Navigation ── */}
            <div className="flex items-center gap-2 pt-2">
              <button
                onClick={() => goTo(safeIdx - 1)}
                disabled={safeIdx === 0}
                className="flex items-center gap-1 px-2 py-1.5 text-xs text-gray-500 hover:text-gray-200 border border-white/[0.06] rounded-md disabled:opacity-30 disabled:pointer-events-none"
              >
                <ChevronLeft size={12} /> Prev
              </button>
              <div className="flex-1 text-center text-[9px] text-gray-700">
                {safeIdx + 1} / {scenes.length}
              </div>
              <button
                onClick={() => goTo(safeIdx + 1)}
                disabled={safeIdx >= scenes.length - 1}
                className="flex items-center gap-1 px-2 py-1.5 text-xs text-gray-500 hover:text-gray-200 border border-white/[0.06] rounded-md disabled:opacity-30 disabled:pointer-events-none"
              >
                Next <ChevronRight size={12} />
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
