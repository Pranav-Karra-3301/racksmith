# Racksmith

**Describe any audio problem, vibe, or beat — OpenUI compiles a live 500-series WebAudio studio rack in real time.**

- **Live Demo:** [https://racksmith.pranavkarra.me](https://racksmith.pranavkarra.me)
- **Built for:** [Burn The Chat](https://burnthechat.com) (Application Track)

![Racksmith live studio interface](public/og-card.png)

## What Makes It Different

Racksmith doesn't render chat cards or mock sliders — every OpenUI Lang statement compiles directly into **real live WebAudio DSP nodes** (and optional procedural 4-bar stereo grooves) wired in series order:

- **OpenUI AST → Live WebAudio Graph (`src/audio/graphCompiler.ts`, `src/audio/dspEngine.ts`)** — `Module(..., stageType, ...)` compiles into real `BiquadFilterNode` stages (`highpass`, `lowpass`, `notch`, `peaking`, `lowshelf`, `highshelf`, `bandpass`, `eq3`), `WaveShaperNode` (`saturator`), `DynamicsCompressorNode` (`compressor`), feedback `DelayNode` (`delay`), clickless dual-`ConvolverNode` stereo hall (`reverb`), true 90° quadrature-LFO stereo BBD (`chorus`), 4-stage cascading allpass analog (`phaser`), dual-mode stereo autopan / French-touch sidechain pump (`tremolo`), vinyl crackle (`lofi`), and master `gain` — controlled by container-queried OpenUI `Knob`, vertical `Fader`, `Toggle`, backlit analog VU needle (`gr`), and 20-segment peak-hold LED bridges.
- **Per-Module Live Visualizers & 4 Hardware Skins (`src/components/ModuleScope.tsx`, `src/lib/skins.ts`)** — Every module embeds its own live 60fps screen (live FFT + filter transfer curves, FabFilter-style rolling gain-reduction history, tape waveshaper + audio waveform, reverb decay tail, delay echo taps, 90° quadrature chorus LFOs, animated 4-notch phaser comb sweep, dual L/R tremolo/sidechain waves, and master oscilloscope), with 1-click live skin switching between **Studio Dark**, **Winamp '98** (beveled steel + segmented phosphor peak-cap bars), **TE Silver**, and **Vintage Tape**.
- **Zero-Drop Mid-Loop Patching (`mergeStatements`)** — Type any edit (or click a red `⚡` spectral fault pin) and OpenUI streams only the changed/added statements, crossfading the live WebAudio chain in 20ms with **0ms playhead interruption**.
- **Two-Way Reactive `$variables` (`useStateField` + `useDataSources`)** — Dragging glowing EQ handles on the real-time Dual-Trace FFT spectrum rotates the OpenUI hardware knobs in sync, and turning any knob updates the WebAudio `AudioParam`s and transfer curve immediately.
- **Studio-Grade Procedural Music & Full Multi-Section Songs (`Groove(...)`, `src/lib/dsp-playbook.ts`)** — Describe a quick beat, artist feel, or full song reimagining (e.g. `"Bohemian Rhapsody in synth pop"`, `"Hotel California piano"`, `"Tame Impala Currents psych synth"`, `"Parcels French-touch disco funk"`, `"Mesmerised by Scenic dreamy nu-disco"`) and the model emits an OpenUI `Groove(...)` component synthesizing a fresh stereo 48kHz track dynamically from 4 bars (~8s) up to **60s max multi-section arrangements** across **12 instruments** (`marimba`, `brass`, `piano`, `rhodes`, `wurlitzer`, `guitar`, `pad`, `arp`, `synth`, `chiptune`, `pluck`, `organ`), **9 drum grooves**, and extended jazz/indie harmony (`maj9`, `m9`, `add9`, `6`, `7sus4`) — plus 7 built-in demo clips (`Podcast Mic`, `Sunlit Nu-Disco`, `Raw Synth Arp`, `8-Bit Platformer`, `Retro Maze Chase`, `Funk Rhodes`, `Bedroom Acoustic`).
- **Record Your Mic (3 min max), Bring Your Own Audio (5 min max), Share Live Racks & Export WAV** — Record up to a 3-minute live mic take with **Mic**, drag & drop any `.wav`, `.mp3`, or `.m4a` (up to 5 minutes), copy a stateless **`#rack=` share link** preserving the exact OpenUI program + knob `$state`, undo rack + audio atomically (`⌘Z`), compare **Processed vs. Raw Input (`B`)**, inspect live streaming tokens & AST diffs in **Inspector (`I`)**, and bounce a 16-bit processed WAV offline.

## Quick Start

```bash
pnpm install
cp .env.example .env.local
# Add your OpenUI Gateway key (THESYS_API_KEY) to .env.local
pnpm dev
```

Open [http://localhost:5173](http://localhost:5173).

- **With `THESYS_API_KEY` set in `.env.local`:** streams live OpenUI Lang via the OpenUI Gateway (`https://api.thesys.dev/v1`, fast `google/gemini-4-hydrogen-free` with `reasoning_effort: "low"` for mid-loop edits and `google/gemini-4-neon-free` with `reasoning_effort: "minimal"` for fresh racks/beats, with automatic multi-model failover). The API key stays strictly server-side in `src/server/rackApi.ts` (shared by Vite dev middleware and the Cloudflare Worker).
- **Without an API key:** automatically falls back to built-in local OpenUI Lang streaming so every demo clip, fault pin, creative prompt, and groove works out of the box.

## Scripts

```bash
pnpm dev        # Start local dev server + /api/rack OpenUI Gateway middleware
pnpm lint       # Run strict Biome lint + format checks across app, worker, and tests
pnpm typecheck  # Run strict TypeScript check (tsc -b) across browser + worker
pnpm test       # Run Vitest suite (schema sync, DSP nodes, standby FFT, server API, share links)
pnpm build      # Type-check (tsc -b) and build production bundle
pnpm preview    # Preview production build with /api/rack middleware
```

## Architecture

| File | Responsibility |
| --- | --- |
| `src/lib/rack-schema.ts` | Single source of truth for OpenUI component schemas (`Rack`, `Module`, `Knob`, `Fader`, `Toggle`, `Meter`, `Note`, `Groove`) shared by browser & server |
| `src/lib/openui.tsx` | Browser OpenUI React components (machined 500-series modules, auto-scaled rotary encoders, vertical studio faders, backlit analog VU meters, peak-hold LED bridges) |
| `src/components/ModuleScope.tsx` | Per-module 60fps live visualizers driven by real DSP math and WebAudio telemetry |
| `src/lib/skins.ts` | 4-skin hardware theme registry (`Studio Dark`, `Winamp '98`, `TE Silver`, `Vintage Tape`) |
| `src/lib/prompt-options.ts` & `src/lib/dsp-playbook.ts` | OpenUI system prompt rules, research-backed sound design & composition playbook, and few-shot examples |
| `src/lib/share-hash.ts` | Stateless base64url `#rack=...` URL encoder/decoder for sharing live racks & knob states |
| `src/server/rackApi.ts` | Unified Web-Standard `/api/rack` & `/api/rack/status` handler (smart mode classifier, fast `reasoning_effort`, SSE error detection, failover) |
| `src/audio/graphCompiler.ts` | Compiles parsed OpenUI AST + live `$state` into ordered DSP stages, draggable EQ handles, and `Groove` specs |
| `src/audio/dspEngine.ts` | Real WebAudio engine with clickless crossfading, dual-convolver reverb, 90° quadrature stereo chorus, Goertzel standby FFT, and WAV export |
| `src/audio/grooveSynth.ts` | Deterministic 4-bar stereo procedural synthesizer for OpenUI `Groove(...)` tracks |
| `src/components/SpectrumDeck.tsx` | Dual-trace Raw/Post FFT canvas, interactive EQ curve handles, collision-free fault pins, and seekable waveform |
| `src/components/OpenUIInspector.tsx` | Live token stream feed, syntax-highlighted OpenUI Lang code, green diff highlights, and reactive `$state` telemetry |
| `worker/index.ts` & `vite.config.ts` | Thin Cloudflare Worker & Vite middleware wrappers delegating directly to `src/server/rackApi.ts` |
