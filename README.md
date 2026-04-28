# BYOC_Gemma_Video_Editor

> **Local-first AI video editing engine — no cloud, no subscriptions, runs entirely on your own hardware.**

Transform long-form video into polished short-form clips and compose narrated vlogs with AI scriptwriting, voiceover, and auto-subtitles. All inference runs locally via Ollama (Gemma) and faster-whisper.

---

## Features

### Clips Pipeline
Ingests a long podcast, interview, or vlog and automatically produces ready-to-post short clips.

- **AI Transcription** — faster-whisper with word-level timestamps
- **Smart Clip Detection** — Gemma scores segments on hook strength + audio energy (laughter, applause, shouting)
- **Filler & Silence Removal** — strips `um`, `uh`, `er`, dead air with frame-accurate cuts
- **Animated Captions** — ASS karaoke subtitles with 3 motion styles (slide, pop, slide+pop)
- **GPU Accelerated** — NVENC on Windows, Metal on macOS, auto-fallback to libx264
- **Reels Mode** — outputs 9:16 vertical clips for Instagram / YouTube Shorts

<img width="1536" height="1024" alt="Clips_Architecture" src="https://github.com/user-attachments/assets/0487b548-4cae-4472-8110-e7b3928fde5c" />


### Vlogs Editor
Scene-by-scene vlog composer with a full UI.

- **AI Scriptwriting** — describe your scene, Gemma writes viral narration in seconds
- **AI Voiceover** — Kokoro TTS synthesizes studio-quality English narration (20+ voices)
- **Auto-Subtitles** — Whisper transcribes your audio and generates synced karaoke captions
- **Multi-track Audio** — record in-browser, upload your own audio, or use AI voiceover
- **Non-destructive Editing** — trim, reorder, replace scenes without re-encoding until export
- **Quick Export** — stream-copy export (no re-encode) or full quality render with subtitle burn-in

<img width="1536" height="1024" alt="Vlogs_architecture" src="https://github.com/user-attachments/assets/9e300f97-5362-4c38-a479-0fb4bdfd5671" />


### Infrastructure
- **BYOC** — Bring Your Own Computer. Zero external API calls
- **Single-model memory discipline** — Whisper and Gemma take turns; runs on 12 GB RAM
- **Hardware-aware** — auto-selects TURBO (GPU, ~2 min) or SILENT (CPU, ~6 min) mode
- **Real-time progress** — WebSocket pushes pipeline events to the React UI

---

## Requirements

| Dependency | Version | Notes |
|---|---|---|
| Node.js | 20+ | Use `tsx` — ts-node is broken on Node 24 |
| Python | 3.9+ | For faster-whisper and Kokoro TTS |
| FFmpeg | 6+ | Must be on system `PATH` |
| Ollama | latest | Local LLM server |

> **RAM:** 12 GB minimum. 16 GB recommended for smooth model switching.
> **GPU:** Optional but recommended. NVIDIA (NVENC) and Apple Silicon (Metal) supported.

---

## Installation

### 1. Clone

```bash
git clone https://github.com/your-username/agentic-video-editor.git
cd agentic-video-editor
```

### 2. Install Node dependencies

```bash
npm install
cd ui && npm install && cd ..
```

### 3. Install FFmpeg

**Windows** (via winget):
```bash
winget install Gyan.FFmpeg
```

**macOS** (via Homebrew):
```bash
brew install ffmpeg
```

**Linux**:
```bash
sudo apt install ffmpeg        # Debian/Ubuntu
sudo dnf install ffmpeg        # Fedora
```

Verify: `ffmpeg -version`

### 4. Install Ollama + Gemma

Download Ollama from [ollama.com](https://ollama.com) and install it, then pull the model:

```bash
ollama pull gemma4:e2b
```

Verify Ollama is running: `ollama list`

> The server expects Ollama at `http://127.0.0.1:11434`. This is the default — no config needed.

### 5. Install Python dependencies

```bash
pip install faster-whisper
pip install kokoro-onnx soundfile
```

> If you have multiple Python versions, use `pip3` or `python -m pip`.

### 6. Download Kokoro TTS model files

Download these two files from the [kokoro-onnx releases page](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files):

- `kokoro-v1.0.onnx`
- `voices-v1.0.bin`

Place both files in `scripts/kokoro/`:

```
scripts/
  kokoro/
    kokoro-v1.0.onnx    ← download this
    voices-v1.0.bin     ← download this
  tts.py
  tts_kokoro.py
  transcribe.py
```

### 7. Build the UI

```bash
cd ui && npm run build && cd ..
```

---

## Running

### Full Stack (Server + UI — recommended)

```bash
npm run dev
```

Opens the server at **http://localhost:3006** with the React UI served from the same port.
Hot-reloads the UI in dev mode (Vite) at **http://localhost:5173** for frontend development.

Viral clips UI Screen:


<img width="1662" height="852" alt="Clip_UI" src="https://github.com/user-attachments/assets/77a6adc9-1a10-4a2c-a33a-592f9a85557e" />

Vlogs clip UI Screen:

<img width="1672" height="852" alt="UI_Vlog" src="https://github.com/user-attachments/assets/cf76484d-dbad-41f4-aab6-645be09f9844" />


### Server only

```bash
npm run server
```

### CLI Pipeline (no UI)

Place your video in the `input/` directory, then:

```bash
# Landscape clips (default)
npx tsx src/index.ts

# 9:16 vertical reels only
npx tsx src/index.ts --reels

# Both landscape + reels
npx tsx src/index.ts --both

# Screen recording mode (detects webcam overlay)
npx tsx src/index.ts --reels --source-type=screen
```

> Always use `tsx`, never `ts-node` — ts-node is broken on Node.js 24+.

---

## Project Structure

```
agentic-video-editor/
├── src/
│   ├── server/
│   │   ├── index.ts          # Fastify HTTP server (port 3006)
│   │   ├── vlogRoutes.ts     # All /api/vlogs/** routes
│   │   ├── pipelineRunner.ts # Clips job runner
│   │   └── wsHandler.ts      # WebSocket broadcast
│   ├── core/
│   │   ├── lifecycleController.ts  # 7-stage clips pipeline
│   │   ├── vlogTypes.ts            # VlogProject / VlogScene types
│   │   └── types.ts                # Shared Job / SystemProfile types
│   └── services/
│       ├── scriptService.ts    # Gemma scriptwriting (Vlogs)
│       ├── ttsService.ts       # Kokoro TTS voiceover (Vlogs)
│       ├── vlogService.ts      # Vlog project CRUD (file-based JSON)
│       ├── vlogRenderer.ts     # FFmpeg scene render + concat
│       ├── transcriptionService.ts  # faster-whisper wrapper
│       ├── scorer.ts           # LLM segment scoring (Clips)
│       ├── renderer.ts         # Final clip encoder (NVENC/libx264)
│       └── ...                 # audioAnalyzer, segmenter, subtitleService, etc.
├── scripts/
│   ├── transcribe.py     # faster-whisper transcription
│   ├── tts.py            # TTS router (Kokoro / Piper)
│   ├── tts_kokoro.py     # Kokoro ONNX synthesis
│   └── kokoro/           # Model files (you download these)
├── ui/                   # React + TypeScript frontend (Vite)
│   └── src/
│       ├── pages/
│       │   ├── VlogEditor.tsx    # Vlog composer
│       │   ├── VlogLibrary.tsx   # Project list
│       │   ├── VideoDetail.tsx   # Clips viewer
│       │   └── Library.tsx       # Video library
│       └── components/vlog/
│           └── ScriptPanel.tsx   # AI script generation UI
├── videos/               # Uploaded source videos
├── output/               # Clips pipeline output
├── vlogs/                # Vlog project storage
└── architecture.txt      # Full system architecture docs
```

---

## How Each Feature Works

### Clips Pipeline

```
Video → Whisper (transcribe) → Gemma (score segments) → ClipPlanner
      → SubtitleService → VideoCutter → AudioCleanup → Renderer
```

Output lands in `output/<video_name>/`:
- `clips/clip_N.mp4` — preview quality
- `<jobId>_clip_N_clean.mp4` — final deliverable with captions + audio cleanup

### Vlogs Editor

```
Scene video + Gemma script → Kokoro TTS → Whisper subtitles → FFmpeg render
```

Project state persisted at `vlogs/<vlogId>/timeline.json`.
Final output: `vlogs/<vlogId>/<vlogId>_final.mp4`

---

## Processing Modes

| Mode | Condition | Whisper model | Encoder | Time |
|---|---|---|---|---|
| **TURBO** | GPU present or ≥8 CPU cores | `tiny` | `h264_nvenc` / libx264 ultrafast | ~2 min |
| **SILENT** | CPU-only or macOS thermal warning | `base` | libx264 ultrafast | ~6 min |

Mode is selected automatically at startup. macOS thermal override: `kern.thermal_level ≥ 1` forces SILENT regardless of GPU.

---

## Available Voices (Kokoro TTS)

| Voice | Accent | Gender |
|---|---|---|
| `af_heart`, `af_bella`, `af_sarah`, `af_sky`, `af_nova`, `af_alloy`, `af_jessica`, `af_river` | American | Female |
| `am_adam`, `am_michael`, `am_echo`, `am_eric`, `am_liam`, `am_onyx` | American | Male |
| `bf_emma`, `bf_isabella`, `bf_alice`, `bf_lily` | British | Female |
| `bm_george`, `bm_lewis`, `bm_daniel`, `bm_fable` | British | Male |

---

## API Reference

The server exposes a REST API at `http://localhost:3006`:

```
# Clips
POST   /api/jobs                         Start a clip pipeline job
GET    /api/jobs/:id                     Poll job progress
DELETE /api/jobs/:id                     Cancel job

# Vlogs
POST   /api/vlogs                        Create vlog project
GET    /api/vlogs/:id                    Get project
POST   /api/vlogs/:id/scenes             Add scene (by local path)
POST   /api/vlogs/:id/scenes/upload      Add scene (file upload)
POST   /api/vlogs/:id/scenes/:id/script  Generate AI script
POST   /api/vlogs/:id/scenes/:id/audio/generate   Synthesize voiceover
POST   /api/vlogs/:id/scenes/:id/subtitles        Generate subtitles
POST   /api/vlogs/:id/render             Full quality render (async)
POST   /api/vlogs/:id/export             Quick stream-copy export (async)
GET    /api/vlogs/:id/download           Download rendered output

# Streaming (range-request safe)
GET    /api/stream?p=<encoded-path>      Video playback
```

---

## Troubleshooting

**"Ollama connection refused"**
Make sure Ollama is running: `ollama serve` (or it starts automatically on install).

**"Failed to fetch" when generating scripts**
The server must be bound to `::` (not just `127.0.0.1`) to handle both IPv4 and IPv6 on Windows. This is already the default. Check the server is running: `curl http://localhost:3006/api/vlogs`.

**"Python not found"**
The server tries `python`, `py -3`, and `py` in order. Make sure one of these resolves to Python 3.9+: `python --version`.

**Gemma takes too long / times out**
The server has no request timeout and the Gemma safety net is 10 minutes. If generation is still slow, try a smaller Ollama model: `ollama pull gemma2:2b` and update `scriptService.ts` accordingly.

**NVENC not detected on Windows**
The encoder is probed at runtime. If `nvcuda.dll` is missing or CUDA is not installed, FFmpeg automatically falls back to `libx264`. Install [CUDA Toolkit](https://developer.nvidia.com/cuda-downloads) to enable GPU encoding.

**Kokoro TTS fails**
Verify both model files exist in `scripts/kokoro/` and that `kokoro-onnx` is installed:
```bash
python -c "import kokoro_onnx; print('ok')"
```

---

## Tech Stack

| Layer | Technology |
|---|---|
| Backend | Node.js 24, TypeScript, Fastify 5 |
| Frontend | React 19, TypeScript, Vite 6, Tailwind CSS |
| AI — Transcription | faster-whisper (Python) |
| AI — LLM | Gemma 4 via Ollama (`gemma4:e2b`) |
| AI — TTS | Kokoro 82M (ONNX runtime) |
| Video | FFmpeg (encode, decode, concat, subtitle burn-in) |
| Real-time | WebSocket (`@fastify/websocket`) |

---

## Contributing

Pull requests welcome. A few things to know before diving in:

- `tsx` only — never `ts-node`. ts-node is broken on Node.js 24+.
- Never commit compiled `.js` / `.d.ts` / `.js.map` files into `src/`. The `outDir` is `dist/`. Stale compiled files silently shadow live TypeScript sources.
- Imports inside `src/` use explicit `.js` extensions (e.g. `import { Foo } from './foo.js'`). This is required by `"module": "nodenext"` — tsx resolves them to `.ts` at runtime.
- Type-check before opening a PR: `npx tsc --noEmit`

```bash
# Type check
npx tsc --noEmit

# Build UI
cd ui && npm run build
```

---

## License
MIT 
