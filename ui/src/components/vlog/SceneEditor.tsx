import { useState, useEffect } from 'react';
import { Sparkles, Volume2, Subtitles, Loader2, ChevronDown } from 'lucide-react';
import { cn } from '../../lib/utils';
import { api } from '../../lib/api';
import type { VlogProject, VlogScene, LanguageOption } from '../../lib/api';
import { AudioPanel } from './AudioPanel';

interface SceneEditorProps {
  vlogId: string;
  scene: VlogScene;
  onUpdate: (proj: VlogProject) => void;
}

type ScriptStyle = 'casual' | 'documentary' | 'energetic' | 'educational';

const STYLE_OPTIONS: { value: ScriptStyle; label: string }[] = [
  { value: 'casual',       label: 'Casual' },
  { value: 'documentary',  label: 'Documentary' },
  { value: 'energetic',    label: 'Energetic' },
  { value: 'educational',  label: 'Educational' },
];

// Default voice per language — mirrors ttsService.ts DEFAULT_VOICE
const DEFAULT_VOICE: Record<string, string> = {
  'en-us': 'af_heart',
  'en-gb': 'bf_emma',
  'es':    'es_ES-mls-medium',
  'hi':    'hi_IN-deepika-medium',
  'ta':    'ta_IN-',
  'te':    'te_IN-',
  'kn':    'kn_IN-',
  'ml':    'ml_IN-',
  'bn':    'bn_IN-',
  'gu':    'gu_IN-',
  'mr':    'mr_IN-',
  'pa':    'pa_IN-',
};

export function SceneEditor({ vlogId, scene, onUpdate }: SceneEditorProps) {
  const [script, setScript]         = useState(scene.script ?? '');
  const [prompt, setPrompt]         = useState('');
  const [style, setStyle]           = useState<ScriptStyle>('casual');
  const [language, setLanguage]     = useState(scene.language ?? 'en-us');
  const [voice, setVoice]           = useState(DEFAULT_VOICE[scene.language ?? 'en-us'] ?? 'af_heart');
  const [languages, setLanguages]   = useState<LanguageOption[]>([]);
  const [generating, setGenerating] = useState<'script' | 'audio' | 'subtitles' | null>(null);
  const [error, setError]           = useState<string | null>(null);
  const [saved, setSaved]           = useState(false);

  // Sync when scene changes (different scene selected)
  useEffect(() => {
    setScript(scene.script ?? '');
    setLanguage(scene.language ?? 'en-us');
    setVoice(DEFAULT_VOICE[scene.language ?? 'en-us'] ?? 'af_heart');
    setError(null);
  }, [scene.id]);

  // Load language options from backend once
  useEffect(() => {
    api.vlogs.listLanguages().then(setLanguages).catch(() => {});
  }, []);

  function handleLanguageChange(code: string) {
    setLanguage(code);
    setVoice(DEFAULT_VOICE[code] ?? '');
    // Persist immediately on the scene
    api.vlogs.updateScene(vlogId, scene.id, { language: code }).catch(() => {});
  }

  async function handleGenerateScript() {
    setGenerating('script');
    setError(null);
    try {
      const { script: generated } = await api.vlogs.generateScript(vlogId, scene.id, {
        prompt: prompt || scene.videoFile,
        style,
        maxWords: 80,
      });
      setScript(generated);
      const proj = await api.vlogs.get(vlogId);
      onUpdate(proj);
    } catch (e: any) {
      setError(e.message ?? 'Script generation failed');
    } finally {
      setGenerating(null);
    }
  }

  async function handleSaveScript() {
    setError(null);
    try {
      await api.vlogs.updateScene(vlogId, scene.id, { script });
      const proj = await api.vlogs.get(vlogId);
      onUpdate(proj);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (e: any) {
      setError(e.message ?? 'Save failed');
    }
  }

  async function handleGenerateAudio() {
    if (!script.trim()) { setError('Write or generate a script first'); return; }
    setGenerating('audio');
    setError(null);
    try {
      const proj = await api.vlogs.generateAudio(vlogId, scene.id, { language, voice });
      onUpdate(proj);
    } catch (e: any) {
      setError(e.message ?? 'Audio generation failed');
    } finally {
      setGenerating(null);
    }
  }

  async function handleGenerateSubtitles() {
    setGenerating('subtitles');
    setError(null);
    try {
      await api.vlogs.generateSubtitles(vlogId, scene.id);
      const proj = await api.vlogs.get(vlogId);
      onUpdate(proj);
    } catch (e: any) {
      setError(e.message ?? 'Subtitle generation failed');
    } finally {
      setGenerating(null);
    }
  }

  const selectedLang = languages.find(l => l.code === language);
  const engineLabel  = selectedLang?.engine ?? (language.startsWith('en') ? 'Kokoro' : 'Piper');

  return (
    <div className="flex flex-col h-full overflow-y-auto p-4 space-y-4">
      {/* Video preview */}
      <div className="w-full aspect-video bg-black rounded-lg overflow-hidden border border-white/[0.06]">
        <video
          key={scene.id}
          src={api.streamUrl(`vlogs/${vlogId}/videos/${scene.videoFile}`)}
          className="w-full h-full object-contain"
          controls
          preload="metadata"
        />
      </div>

      {/* Language selector */}
      <div className="flex items-center gap-3 p-3 rounded-lg bg-white/[0.02] border border-white/[0.06]">
        <div className="flex-1">
          <label className="block text-[10px] uppercase tracking-wider text-gray-500 mb-1">
            Scene Language
          </label>
          <div className="relative">
            <select
              value={language}
              onChange={e => handleLanguageChange(e.target.value)}
              className="w-full appearance-none bg-elevated border border-white/[0.08] rounded-lg px-3 py-1.5 pr-8 text-sm text-gray-200 focus:outline-none focus:border-white/20"
            >
              {languages.length > 0
                ? languages.map(l => (
                    <option key={l.code} value={l.code}>{l.label}</option>
                  ))
                : (
                  <>
                    <option value="en-us">English (US)</option>
                    <option value="en-gb">English (UK)</option>
                    <option value="es">Spanish</option>
                    <option value="hi">Hindi</option>
                    <option value="ta">Tamil</option>
                    <option value="te">Telugu</option>
                    <option value="kn">Kannada</option>
                    <option value="ml">Malayalam</option>
                    <option value="bn">Bengali</option>
                    <option value="gu">Gujarati</option>
                    <option value="mr">Marathi</option>
                    <option value="pa">Punjabi</option>
                  </>
                )
              }
            </select>
            <ChevronDown size={12} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
          </div>
        </div>
        <div className="text-right">
          <p className="text-[10px] uppercase tracking-wider text-gray-500 mb-1">Engine</p>
          <span className={cn(
            'text-xs font-medium px-2 py-0.5 rounded-md',
            engineLabel === 'Kokoro'
              ? 'bg-white/10 text-white'
              : 'bg-white/5 text-gray-300',
          )}>
            {engineLabel}
          </span>
        </div>
      </div>

      {/* Script section */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-gray-400">Script</span>
          <div className="flex items-center gap-2">
            <select
              value={style}
              onChange={e => setStyle(e.target.value as ScriptStyle)}
              className="text-xs bg-elevated border border-white/[0.08] rounded px-2 py-1 text-gray-300"
            >
              {STYLE_OPTIONS.map(o => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
            <button
              onClick={handleGenerateScript}
              disabled={generating === 'script'}
              className={cn(
                'flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs transition-colors',
                'bg-white/10 border border-white/20 text-white hover:bg-white/20',
                generating === 'script' && 'opacity-50 pointer-events-none',
              )}
            >
              {generating === 'script'
                ? <><Loader2 size={11} className="animate-spin" /> Generating…</>
                : <><Sparkles size={11} /> AI Script</>}
            </button>
          </div>
        </div>

        <input
          type="text"
          value={prompt}
          onChange={e => setPrompt(e.target.value)}
          placeholder="Describe this scene for better AI script (optional)"
          className="w-full bg-elevated border border-white/[0.08] rounded-lg px-3 py-2 text-xs text-gray-300 placeholder-gray-600 focus:outline-none focus:border-white/20"
        />

        <textarea
          value={script}
          onChange={e => setScript(e.target.value)}
          rows={4}
          placeholder="Script narration will appear here. Click AI Script to generate, or type your own."
          className="w-full bg-elevated border border-white/[0.08] rounded-lg px-3 py-2.5 text-sm text-gray-200 placeholder-gray-600 resize-none focus:outline-none focus:border-white/20"
        />

        <div className="flex items-center justify-between">
          <button
            onClick={handleSaveScript}
            disabled={!script.trim()}
            className="text-xs text-gray-400 hover:text-gray-200 disabled:opacity-40 transition-colors"
          >
            {saved ? '✓ Saved' : 'Save Script'}
          </button>
          <span className="text-[11px] text-gray-600">
            {script.split(/\s+/).filter(Boolean).length} words
          </span>
        </div>
      </div>

      {/* AI Voiceover generation */}
      <div className="space-y-2 p-3 rounded-lg border border-white/[0.06] bg-white/[0.01]">
        <div className="flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold text-gray-300">AI Voiceover</span>
            <p className="text-[10px] text-gray-500 mt-0.5">
              {engineLabel === 'Kokoro' ? 'Kokoro-82M · fast, high quality' : 'Piper · fast, offline'}
            </p>
          </div>
          <button
            onClick={handleGenerateAudio}
            disabled={generating === 'audio' || !script.trim()}
            className={cn(
              'flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs transition-colors',
              'bg-white/5 border border-white/10 text-gray-300 hover:bg-white/5',
              (generating === 'audio' || !script.trim()) && 'opacity-50 pointer-events-none',
            )}
          >
            {generating === 'audio'
              ? <><Loader2 size={11} className="animate-spin" /> Generating…</>
              : <><Volume2 size={11} /> Generate</>}
          </button>
        </div>

        {/* Voice selector */}
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-gray-500 flex-shrink-0">Voice:</span>
          <input
            type="text"
            value={voice}
            onChange={e => setVoice(e.target.value)}
            placeholder={DEFAULT_VOICE[language] ?? 'voice name'}
            className="flex-1 text-xs bg-elevated border border-white/[0.06] rounded px-2 py-1 text-gray-300 placeholder-gray-600 focus:outline-none focus:border-white/20"
          />
          {engineLabel === 'Kokoro' && (
            <a
              href="https://huggingface.co/hexgrad/Kokoro-82M"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[10px] text-white hover:underline flex-shrink-0"
            >
              voice list ↗
            </a>
          )}
          {engineLabel === 'Piper' && (
            <a
              href="https://huggingface.co/rhasspy/piper-voices"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[10px] text-gray-300 hover:underline flex-shrink-0"
            >
              voice list ↗
            </a>
          )}
        </div>

        {engineLabel === 'Piper' && language !== 'es' && language !== 'hi' && (
          <p className="text-[10px] text-amber-400/80">
            Download the {selectedLang?.label ?? language} voice model from Piper and place in scripts/voices/
          </p>
        )}
      </div>

      {/* Audio tracks */}
      <AudioPanel vlogId={vlogId} scene={scene} onUpdate={onUpdate} />

      {/* Subtitles */}
      <div className="flex items-center justify-between py-2 border-t border-white/[0.06]">
        <div className="flex items-center gap-2">
          <Subtitles size={13} className="text-gray-500" />
          <span className="text-xs text-gray-400">
            {scene.subtitleFile
              ? <span className="text-amber-400">Subtitles ready</span>
              : 'No subtitles'}
          </span>
        </div>
        <button
          onClick={handleGenerateSubtitles}
          disabled={generating === 'subtitles' || !scene.activeAudioTrack}
          className={cn(
            'flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs transition-colors border',
            scene.activeAudioTrack
              ? 'border-amber-500/30 text-amber-300 hover:bg-amber-500/10'
              : 'border-white/[0.06] text-gray-600 cursor-not-allowed',
            generating === 'subtitles' && 'opacity-50 pointer-events-none',
          )}
        >
          {generating === 'subtitles'
            ? <><Loader2 size={11} className="animate-spin" /> Generating…</>
            : 'Generate Subtitles'}
        </button>
      </div>

      {error && (
        <p className="text-xs text-red-400 rounded-lg bg-red-500/10 px-3 py-2">{error}</p>
      )}
    </div>
  );
}
