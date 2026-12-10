# Racksmith

**Describe any audio problem, vibe, or beat — OpenUI compiles a live 500-series WebAudio studio rack in real time.**

- **Live Demo:** [https://racksmith.pranavkarra.me](https://racksmith.pranavkarra.me)
- **Built for:** [Burn The Chat](https://burnthechat.com) (Application Track)

## What Makes It Different

Racksmith doesn't render chat cards or mock sliders — every OpenUI Lang statement compiles directly into **real live WebAudio DSP nodes** (and optional procedural 4-bar stereo grooves) wired in series order:

- **OpenUI AST → Live WebAudio Graph (`src/audio/graphCompiler.ts`, `src/audio/dspEngine.ts`)** — `Module(..., stageType, ...)` compiles into real `BiquadFilterNode` stages (`highpass`, `lowpass`, `notch`, `peaking`, `lowshelf`, `highshelf`, `bandpass`, `eq3`), `WaveShaperNode` (`saturator`), `DynamicsCompressorNode` (`compressor`), feedback `DelayNode` (`delay`), vinyl crackle (`lofi`), and master `gain` with calibrated 60fps LED telemetry meters.
- **Zero-Drop Mid-Loop Patching (`mergeStatements`)** — In **Live Edit** mode (or when clicking a red `⚡` spectral fault pin), OpenUI streams only the changed/added statements and crossfades the live WebAudio chain in ~35ms with **0ms playhead interruption**.
- **Two-Way Reactive `$variables` (`useStateField` + `useDataSources`)** — Dragging glowing EQ handles on the Dual-Trace FFT spectrum rotates the OpenUI hardware knobs in sync, and turning any knob updates the real WebAudio `AudioParam`s and transfer curve immediately.
- **Procedural Music & Beats (`Groove(...)`)** — In **New Rack** mode, describe a musical vibe or beat (e.g. `"overcooked music"`, `"rainy lo-fi hip hop beat"`, `"8-bit boss battle"`) and the model emits an OpenUI `Groove(...)` component that synthesizes a fresh 4-bar stereo 48kHz loop (`marimba`, `brass`, `piano`, `rhodes`, `synth`, `chiptune`, `pluck`, `organ` + 7 drum grooves) and pipes it straight into the freshly compiled studio rack.
- **Bring Your Own Audio + WAV Export** — Drag & drop any `.wav`, `.mp3`, or `.m4a` onto the window, compare **Processed vs. Raw Input (`B`)**, inspect live streaming tokens & AST diffs in **Inspector (`I`)**, and bounce a processed 16-bit WAV offline.

## Quick Start

```bash
pnpm install
cp .env.example .env.local
# Add your OpenUI Gateway key (THESYS_API_KEY) to .env.local
pnpm dev
```

Open [http://localhost:5173](http://localhost:5173).

- **With `THESYS_API_KEY` set in `.env.local`:** streams live OpenUI Lang via the OpenUI Gateway (`https://api.thesys.dev/v1`, default model `google/gemini-3.6-flash-free`, overrideable via `OPENUI_MODEL`). The API key stays strictly server-side in Vite middleware (`/api/rack`).
- **Without an API key:** automatically falls back to built-in local OpenUI Lang streaming so every demo clip, fault pin, creative prompt, and groove works out of the box.

## Scripts

```bash
pnpm dev       # Start local dev server + /api/rack OpenUI Gateway middleware
pnpm test      # Run Vitest suite (OpenUI schema sync, AST compiler, DSP nodes & Groove synth)
pnpm build     # Type-check (tsc -b) and build production bundle
pnpm preview   # Preview production build with /api/rack middleware
```

## Architecture

| File | Responsibility |
| --- | --- |
| `src/lib/rack-spec.ts` | Server-safe OpenUI library spec (`Rack`, `Module`, `Knob`, `Toggle`, `Meter`, `Note`, `Groove`) for `generateSystemPrompt` |
| `src/lib/openui.tsx` | Browser OpenUI React components (machined 500-series modules, rotary encoders, 60fps LED meters, animated SVG patch rail) |
| `src/lib/prompt-options.ts` | OpenUI system prompt rules, DSP parameter contract, and few-shot examples |
| `src/audio/graphCompiler.ts` | Compiles parsed OpenUI AST + live `$state` into ordered DSP stages, draggable EQ handles, and `Groove` specs |
| `src/audio/dspEngine.ts` | Real WebAudio engine with clickless chain crossfading, dual-trace FFT telemetry, A/B bypass, and offline WAV export |
| `src/audio/grooveSynth.ts` | Deterministic 4-bar stereo procedural synthesizer for OpenUI `Groove(...)` tracks |
| `src/components/SpectrumDeck.tsx` | Dual-trace Raw/Post FFT canvas, interactive EQ curve handles, click-to-fix fault pins, and seekable waveform |
| `src/components/OpenUIInspector.tsx` | Live token stream feed, syntax-highlighted OpenUI Lang code, green diff highlights, and reactive `$state` telemetry |
| `vite.config.ts` | Server-side `/api/rack` streaming endpoint (OpenUI Gateway + local fallback) |
