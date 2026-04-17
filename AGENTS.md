# AGENTS.md

This file provides guidance to coding agents working with code in this repository.

## Product

**Agentic Video Intelligence & Editing Engine (BYOC-first)**
Local-first AI system that ingests long-form video (podcasts, vlogs, interviews), automatically identifies high-performing clips, and produces clean structured content, all running on the user's own hardware.

## Commands

```bash
# Run the full end-to-end pipeline (requires test_input.mp4 in root)
npx ts-node src/index.ts

# Type-check without emitting
npx tsc --noEmit

# Compile to dist/
npx tsc
```

Critical: Never commit compiled `.js`/`.d.ts`/`.js.map` files into `src/`. The tsconfig `outDir` is `./dist`. Stale compiled files in `src/` will shadow the live `.ts` sources and silently bypass new code. With `ts-node` and `module: nodenext`, `.js`-extension imports resolve to actual `.js` files if they exist.

## Architecture

### Module system gotcha

`tsconfig.json` uses `"module": "nodenext"` but `package.json` has `"type": "commonjs"`. Imports inside `src/` use explicit `.js` extensions, for example `import { Renderer } from '../services/renderer.js'`. `ts-node` maps these to their `.ts` counterparts at runtime. That only works cleanly if no compiled `.js` files exist alongside the sources.

### Core pipeline flow

```text
src/index.ts
  -> SysReporter          -> detects OS/CPU/GPU -> SystemProfile
  -> JobManager           -> creates Job (UUID, status, progress, hardware)
  -> ModelManager         -> singleton slot: only ONE model loaded at a time (RAM constraint)
  -> Renderer             -> FFmpeg wrapper with runtime NVENC probe + libx264 fallback
  -> LifecycleController  -> orchestrates the above in sequence:
        load Whisper -> transcribe -> unload Whisper
        load Gemma   -> score     -> unload Gemma
        render clip  -> complete job
```

### Key design constraints

**Single-model-at-a-time** (`ModelManager`): The registry caps models at Whisper=1024MB, Gemma=2048MB, Llama=4096MB. Loading a new model auto-unloads the current one. This is intentional and is the core memory-management strategy for 12GB RAM machines.

**GPU detection is heuristic** (`SysReporter`): `win32 -> NVENC`, `darwin -> Metal`, else `None`. It does not probe the CUDA driver. `Renderer` compensates with a live `ffmpeg -f lavfi` probe before committing to `h264_nvenc`; if `nvcuda.dll` is missing it falls back to `libx264` automatically.

**Thermal awareness (Mac-only)** (`SysReporter.getThermalState`): Reads `sysctl -n kern.thermal_level` on `darwin` and maps `0 -> nominal`, `1 -> serious`, `>=2 -> critical`. Non-Mac always returns `'nominal'`. `recommendMode` treats `serious` or `critical` as an immediate `SILENT` override regardless of GPU or CPU, and that priority is intentional.

**Cancellation is cooperative** (`LifecycleController`): `checkCancelled()` is polled between every step. Set `job.isCancelled = true` via `JobManager.cancelJob()` to stop the pipeline at the next checkpoint.

**Job hardware is optional**: `Job.hardware?: SystemProfile` and `exactOptionalPropertyTypes` is enabled in `tsconfig.json`, so assign it with spread syntax:

```ts
...(hw !== undefined && { hardware: hw })
```

## Roadmap And Planned Modules

Implement new pipeline stages by adding a service in `src/services/`, wiring it into `LifecycleController`, and threading its output artifact through the job.

| Priority | Feature | Planned artifact | Notes |
|----------|---------|------------------|-------|
| P1 | Transcription (faster-whisper) | `transcript.json` | Replace `simulateWork` in Step 2 |
| P1 | Segmentation Engine | `ContextSplitter` | Split on `silence_detected > 300ms` |
| P1 | Audio Signal Layer | `EnergyMap.json` | FFmpeg `astats` for laughter, applause, shouting |
| P2 | Hybrid Scoring Engine | `SegmentScores` | Gemma-2b scores text plus energy for hook strength |
| P2 | Clip Selection Engine | `ClipPlanner` | Merge high-score hooks with following payoff segments |
| P2.5 | Basic Clip Cutting | `RawClips.mp4` | `libx264 ultrafast` low-res for instant preview |
| P3 | Clip Preview UI | `ReviewInterface` | Clip preview plus AI reasoning plus accept button |
| P3 | Mode Selector UI | `PerfToggle` | `TURBO` (2 min) vs `SILENT` (6 min) |
| P4 | Integrated Rendering | `OnePassRender` | High-res plus hardcoded captions via GPU |

`TURBO` and `SILENT` modes are already scaffolded in `SysReporter.recommendMode()`. Downstream features should gate on this value to adjust model size, resolution, and FFmpeg preset.
