# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Product

**Agentic Video Intelligence & Editing Engine (BYOC-first)**
Local-first AI system that ingests long-form video (podcasts, vlogs, interviews), automatically identifies high-performing clips, and produces clean structured content — all running on the user's own hardware.

---

## Commands

```bash
# Run the full end-to-end pipeline (requires test_input.mp4 in root)
npx tsx src/index.ts                          # normal clips (default)
npx tsx src/index.ts --reels                  # 9:16 reels only
npx tsx src/index.ts --both                   # landscape + reels
npx tsx src/index.ts --reels --source-type=screen  # screen recording with webcam detection

# NOTE: ts-node is broken on Node v24+. Always use tsx.

# Type-check without emitting
npx tsc --noEmit

# Compile to dist/
npx tsc
```

> **Critical:** Never commit compiled `.js`/`.d.ts`/`.js.map` files into `src/`. The tsconfig `outDir` is `./dist`. Stale compiled files in `src/` will shadow the live `.ts` sources and silently bypass new code — ts-node with `module: nodenext` resolves `.js`-extension imports to actual `.js` files if they exist.

---

## Architecture

### Module system gotcha
`tsconfig.json` uses `"module": "nodenext"` but `package.json` has `"type": "commonjs"`. Imports inside `src/` use explicit `.js` extensions (e.g. `import { Renderer } from '../services/renderer.js'`). ts-node maps these to their `.ts` counterparts at runtime — this only works cleanly if no compiled `.js` files exist alongside the sources.

### Core pipeline flow

```
src/index.ts
  └─ SysReporter          → detects OS/CPU/GPU → SystemProfile
  └─ JobManager           → creates Job (UUID, status, progress, hardware)
  └─ ModelManager         → singleton slot: only ONE model loaded at a time (RAM constraint)
  └─ Renderer             → FFmpeg wrapper with runtime NVENC probe + libx264 fallback
  └─ LifecycleController  → orchestrates the above in sequence:
        load Whisper → transcribe → unload Whisper
        load Gemma   → score     → unload Gemma
        render clip  → complete job
```

### Key design constraints

**Single-model-at-a-time** (`ModelManager`): The registry caps models at Whisper=1024MB, Gemma=2048MB, Llama=4096MB. Loading a new model auto-unloads the current one. This is not a bug — it is the core memory management strategy for 12GB RAM machines.

**GPU detection is heuristic** (`SysReporter`): `win32 → NVENC`, `darwin → Metal`, else `None`. It does NOT probe the CUDA driver. The `Renderer` compensates with a live `ffmpeg -f lavfi` probe before committing to `h264_nvenc`; if `nvcuda.dll` is missing it falls back to `libx264` automatically.

**Thermal awareness (Mac-only)** (`SysReporter.getThermalState`): Reads `sysctl -n kern.thermal_level` on `darwin` — maps `0→nominal`, `1→serious`, `≥2→critical`. Non-Mac always returns `'nominal'`. `recommendMode` treats `serious` or `critical` as an immediate SILENT override, regardless of GPU/CPU — this takes priority over all other signals.

**Cancellation is cooperative** (`LifecycleController`): `checkCancelled()` is polled between every step. Set `job.isCancelled = true` via `JobManager.cancelJob()` to stop the pipeline at the next checkpoint.

**Job hardware is optional**: `Job.hardware?: SystemProfile` — `exactOptionalPropertyTypes` is enabled in tsconfig, so always spread-assign: `...(hw !== undefined && { hardware: hw })`.

---

## Roadmap & planned modules

Implement new pipeline stages by adding a service in `src/services/`, wiring it into `LifecycleController`, and threading its output artifact through the job.

| Priority | Feature | Planned artifact | Notes |
|----------|---------|-----------------|-------|
| P1 | Transcription (faster-whisper) | `transcript.json` | Replace `simulateWork` in Step 2 |
| P1 | Segmentation Engine | `ContextSplitter` | Split on `silence_detected > 300ms` |
| P1 | Audio Signal Layer | `EnergyMap.json` | FFmpeg `astats` — laughter/applause/shouting |
| P2 | Hybrid Scoring Engine | `SegmentScores` | Gemma-2b scores text + energy for "Hook Strength" |
| P2 | Clip Selection Engine | `ClipPlanner` | Merge high-score Hooks with following Payoff segments |
| P2.5 | Basic Clip Cutting | `RawClips.mp4` | `libx264 ultrafast` low-res for instant preview |
| P3 | Clip Preview UI | `ReviewInterface` | Clip preview + AI reasoning + Accept button |
| P3 | Mode Selector UI | `PerfToggle` | TURBO (2 min) vs SILENT (6 min) |
| P4 | Integrated Rendering | `OnePassRender` | High-res + hardcoded captions via GPU |

TURBO/SILENT modes are already scaffolded in `SysReporter.recommendMode()` — downstream features should gate on this value to adjust model size, resolution, and FFmpeg preset.
