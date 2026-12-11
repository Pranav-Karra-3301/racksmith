import { type DemoClipId, synthesizeDemoClip } from "./demoClips";
import type { CompiledGraphSpec, CompiledStageSpec } from "./graphCompiler";
import { synthesizeGrooveBuffer, type CompiledGrooveSpec } from "./grooveSynth";

export interface DspTelemetry {
  isPlaying: boolean;
  rawBypass: boolean;
  currentTime: number;
  duration: number;
  progress: number;
  continuousPlaySec: number;
  inputDb: number;
  outputDb: number;
  gainReductionDb: number;
  humDb: number;
  preHumDb: number;
  postHumDb: number;
  preMudDb: number;
  postMudDb: number;
  preClarityDb: number;
  postClarityDb: number;
  preFft: Float32Array;
  postFft: Float32Array;
  sampleRate: number;
  activeStageCount: number;
  activeNodeCount: number;
}

interface PermanentShell {
  input: GainNode;
  dryGain: GainNode;
  wetGain: GainNode;
  postBus: GainNode;
  preAnalyser: AnalyserNode;
  postAnalyser: AnalyserNode;
  masterGain: GainNode;
}

interface StageRuntime {
  id: string;
  stageType: CompiledStageSpec["stageType"];
  unsupported: boolean;
  input: GainNode;
  output: GainNode;
  instantiatedNodeCount: number;
  update: (stage: CompiledStageSpec, now: number, immediate: boolean, isPlaying: boolean) => void;
  getGainReductionDb?: () => number;
  dispose: () => void;
}

interface CompiledChainRuntime {
  signature: string;
  input: GainNode;
  output: GainNode;
  stages: StageRuntime[];
  instantiatedNodeCount: number;
  update: (graph: CompiledGraphSpec, now: number, immediate: boolean, isPlaying: boolean) => void;
  getTotalGainReductionDb: () => number;
  dispose: () => void;
}

function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

function readNum(
  params: Record<string, number | boolean>,
  keys: string[],
  fallback: number,
  min: number,
  max: number,
): number {
  for (const k of keys) {
    const val = params[k];
    if (typeof val === "number" && Number.isFinite(val)) {
      return clamp(val, min, max);
    }
  }
  return fallback;
}

function readBool(
  params: Record<string, number | boolean>,
  keys: string[],
  fallback: boolean,
): boolean {
  for (const k of keys) {
    const val = params[k];
    if (typeof val === "boolean") return val;
  }
  return fallback;
}

function setSmooth(param: AudioParam, value: number, now: number, immediate: boolean, tau = 0.015) {
  if (immediate) {
    param.cancelScheduledValues(now);
    param.setValueAtTime(value, now);
  } else {
    param.setTargetAtTime(value, now, tau);
  }
}

/** Asymmetric warm tape saturation curve (even + odd harmonics, zero hard digital clip) */
function makeTapeCurve(samples = 4096): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    const shaped = Math.tanh(x * 2.4 + 0.08 * x * x) / Math.tanh(2.4);
    curve[i] = shaped;
  }
  return curve;
}

/** Crisp narrowband AM / intercom carbon-mic saturation curve */
function makeRadioCurve(samples = 2048): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = Math.tanh(x * 3.8) * 0.92;
  }
  return curve;
}

/** Protective soft-clipper ceiling for master output safety */
function makeSafetyCurve(samples = 2048): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = Math.abs(x) < 0.85 ? x : Math.sign(x) * (0.85 + 0.15 * Math.tanh((Math.abs(x) - 0.85) * 4));
  }
  return curve;
}

/** Generates a seamless 6-second vinyl dust + crackle texture AudioBuffer */
function createVinylCrackleBuffer(ctx: BaseAudioContext): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * 6.0);
  const buf = ctx.createBuffer(2, len, sr);

  let seed = 31337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp = 0;
    let prevWhite = 0;
    for (let i = 0; i < len; i++) {
      const white = rand() * 2 - 1;
      lp = lp * 0.88 + white * 0.12;
      const surface = (white - prevWhite) * 0.032 + lp * 0.028;
      prevWhite = white;

      const r = rand();
      let pop = 0;
      if (r > 0.99945) {
        pop = (rand() > 0.5 ? 1 : -1) * (0.45 + rand() * 0.45);
      } else if (r > 0.9982) {
        pop = (rand() * 2 - 1) * 0.16;
      }

      data[i] = surface + pop;
    }
  }
  return buf;
}

const reverbIrCache = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>();

/**
 * Generates (and caches per AudioContext + quantized decay) a studio-grade stereo
 * algorithmic Hall/Plate impulse response with early reflections + warm diffuse tail.
 */
function getStereoReverbIR(ctx: BaseAudioContext, decaySec: number): AudioBuffer {
  const safeDecay = clamp(decaySec, 0.3, 6.0);
  const quantKey = `${ctx.sampleRate}:${Math.round(safeDecay * 4)}`;
  let ctxMap = reverbIrCache.get(ctx);
  if (!ctxMap) {
    ctxMap = new Map<string, AudioBuffer>();
    reverbIrCache.set(ctx, ctxMap);
  }
  const cached = ctxMap.get(quantKey);
  if (cached) return cached;

  const sr = ctx.sampleRate;
  const duration = clamp(safeDecay * 1.12, 0.4, 6.4);
  const len = Math.floor(sr * duration);
  const buf = ctx.createBuffer(2, len, sr);

  // Asymmetric early reflections (first ~58ms) for believable room/hall depth
  const earlyTaps = [
    { ms: 8.5, gainL: 0.42, gainR: 0.14 },
    { ms: 14.2, gainL: 0.16, gainR: 0.38 },
    { ms: 21.7, gainL: 0.31, gainR: 0.12 },
    { ms: 29.4, gainL: 0.11, gainR: 0.29 },
    { ms: 37.8, gainL: 0.24, gainR: 0.17 },
    { ms: 46.1, gainL: 0.13, gainR: 0.22 },
    { ms: 55.3, gainL: 0.18, gainR: 0.15 },
  ];

  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let seed = ch === 0 ? 192837465 : 987654321;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    // Soft one-pole darkening across the diffuse tail so reverb sounds silky, never harsh
    let lp1 = 0;
    let lp2 = 0;
    const attackSamples = Math.max(1, Math.floor(sr * 0.014));

    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const white = rand() * 2 - 1;
      // Progressive HF absorption as tail decays (just like air + walls in a real hall)
      const alpha = 0.28 + 0.42 * Math.exp(-t / Math.max(0.35, safeDecay * 0.55));
      lp1 += alpha * (white - lp1);
      lp2 += alpha * 0.85 * (lp1 - lp2);

      const env = Math.exp((-4.6 * t) / safeDecay) * Math.pow(Math.max(0, 1 - i / len), 1.35);
      const fadeIn = i < attackSamples ? i / attackSamples : 1;
      data[i] = lp2 * env * fadeIn * 0.62;
    }

    for (const tap of earlyTaps) {
      const idx = Math.floor((tap.ms / 1000) * sr);
      if (idx >= 0 && idx < len - 1) {
        const g = ch === 0 ? tap.gainL : tap.gainR;
        data[idx] += g * 0.48;
        data[idx + 1] += g * 0.22;
      }
    }
  }

  // Keep per-context cache bounded cleanly
  if (ctxMap.size > 24) {
    const firstKey = ctxMap.keys().next().value;
    if (firstKey) ctxMap.delete(firstKey);
  }
  ctxMap.set(quantKey, buf);
  return buf;
}

/**
 * Instantiates ONE real WebAudio DSP processing stage matching an OpenUI Module's stageType!
 * Every stage supports smooth per-module bypass crossfading without glitching the audio stream.
 */
function instantiateStage(
  ctx: BaseAudioContext,
  spec: CompiledStageSpec,
  curves: {
    tapeCurve: Float32Array<ArrayBuffer>;
    radioCurve: Float32Array<ArrayBuffer>;
    safetyCurve: Float32Array<ArrayBuffer>;
  },
  crackleBuffer: AudioBuffer | null,
): StageRuntime {
  const input = ctx.createGain();
  const output = ctx.createGain();
  const bypassDry = ctx.createGain();
  const bypassWet = ctx.createGain();
  const nodesToDisconnect: AudioNode[] = [input, output, bypassDry, bypassWet];
  const sourcesToStop: Array<AudioBufferSourceNode | OscillatorNode> = [];

  input.connect(bypassDry);
  bypassDry.connect(output);
  bypassWet.connect(output);

  const setBypassMix = (bypassed: boolean, now: number, immediate: boolean) => {
    setSmooth(bypassDry.gain, bypassed ? 1 : 0, now, immediate, 0.01);
    setSmooth(bypassWet.gain, bypassed ? 0 : 1, now, immediate, 0.01);
  };

  const cleanupAll = () => {
    for (const s of sourcesToStop) {
      try {
        s.stop();
        s.disconnect();
      } catch {
        // already stopped
      }
    }
    for (const n of nodesToDisconnect) {
      try {
        n.disconnect();
      } catch {
        // ignore
      }
    }
  };

  // Explicit unity passthrough for any unsupported stageType emitted by a live LLM (e.g. "granular")
  if (spec.unsupported) {
    input.connect(bypassWet);
    return {
      id: spec.id,
      stageType: spec.stageType,
      unsupported: true,
      input,
      output,
      instantiatedNodeCount: nodesToDisconnect.length,
      update: (st, now, immediate) => {
        setBypassMix(st.bypassed, now, immediate);
      },
      dispose: cleanupAll,
    };
  }

  switch (spec.stageType) {
    case "highpass": {
      // Steep 24 dB/oct dual-biquad Butterworth cascade (annihilates 60Hz & 120Hz laptop-audible hum!)
      const hpf1 = ctx.createBiquadFilter();
      hpf1.type = "highpass";
      const hpf2 = ctx.createBiquadFilter();
      hpf2.type = "highpass";
      input.connect(hpf1);
      hpf1.connect(hpf2);
      hpf2.connect(bypassWet);
      nodesToDisconnect.push(hpf1, hpf2);

      return {
        id: spec.id,
        stageType: "highpass",
        unsupported: false,
        input,
        output,
        instantiatedNodeCount: nodesToDisconnect.length + sourcesToStop.length,
        update: (st, now, immediate) => {
          setBypassMix(st.bypassed, now, immediate);
          const p = st.params;
          const fc = readNum(
            p,
            ["freq", "hpfFreq", "midFreq", "cutoff", "tone"],
            120,
            20,
            Math.min(18500, ctx.sampleRate * 0.45),
          );
          const q = readNum(p, ["q", "resonance"], 0.707, 0.25, 12);
          setSmooth(hpf1.frequency, fc, now, immediate);
          setSmooth(hpf2.frequency, fc, now, immediate);
          setSmooth(hpf1.Q, q, now, immediate);
          setSmooth(hpf2.Q, q, now, immediate);
        },
        dispose: cleanupAll,
      };
    }

    case "lowpass":
    case "notch":
    case "peaking":
    case "lowshelf":
    case "highshelf": {
      const biquad = ctx.createBiquadFilter();
      biquad.type = spec.stageType;
      input.connect(biquad);
      biquad.connect(bypassWet);
      nodesToDisconnect.push(biquad);

      return {
        id: spec.id,
        stageType: spec.stageType,
        unsupported: false,
        input,
        output,
        instantiatedNodeCount: nodesToDisconnect.length + sourcesToStop.length,
        update: (st, now, immediate) => {
          setBypassMix(st.bypassed, now, immediate);
          const p = st.params;
          const defaultFreq =
            st.stageType === "highpass"
              ? 85
              : st.stageType === "lowpass"
                ? 5000
                : st.stageType === "notch"
                  ? 60
                  : st.stageType === "lowshelf"
                    ? 180
                    : st.stageType === "highshelf"
                      ? 5500
                      : 1600;
          const fc = readNum(p, ["freq", "hpfFreq", "midFreq", "cutoff", "tone"], defaultFreq, 20, Math.min(18500, ctx.sampleRate * 0.45));
          const defaultQ = st.stageType === "notch" ? 8.5 : st.stageType === "peaking" ? 1.8 : 0.85;
          const q = readNum(p, ["q", "resonance"], defaultQ, 0.25, 22);
          const gain = readNum(p, ["gain", "midGain", "lowGain", "highGain"], 0, -24, 18);

          setSmooth(biquad.frequency, fc, now, immediate);
          setSmooth(biquad.Q, q, now, immediate);
          if (st.stageType === "peaking" || st.stageType === "lowshelf" || st.stageType === "highshelf") {
            setSmooth(biquad.gain, gain, now, immediate);
          }
        },
        dispose: cleanupAll,
      };
    }

    case "eq3": {
      const lowShelf = ctx.createBiquadFilter();
      lowShelf.type = "lowshelf";
      lowShelf.frequency.value = 220;

      const midPeak = ctx.createBiquadFilter();
      midPeak.type = "peaking";
      midPeak.Q.value = 1.4;

      const highShelf = ctx.createBiquadFilter();
      highShelf.type = "highshelf";
      highShelf.frequency.value = 5500;

      input.connect(lowShelf);
      lowShelf.connect(midPeak);
      midPeak.connect(highShelf);
      highShelf.connect(bypassWet);
      nodesToDisconnect.push(lowShelf, midPeak, highShelf);

      return {
        id: spec.id,
        stageType: "eq3",
        unsupported: false,
        input,
        output,
        instantiatedNodeCount: nodesToDisconnect.length + sourcesToStop.length,
        update: (st, now, immediate) => {
          setBypassMix(st.bypassed, now, immediate);
          const p = st.params;
          setSmooth(lowShelf.gain, readNum(p, ["lowGain", "low"], 0, -18, 15), now, immediate);
          setSmooth(midPeak.frequency, readNum(p, ["midFreq", "freq"], 1800, 200, 7500), now, immediate);
          setSmooth(midPeak.gain, readNum(p, ["midGain", "mid", "gain"], 0, -15, 15), now, immediate);
          setSmooth(highShelf.gain, readNum(p, ["highGain", "high"], 0, -15, 15), now, immediate);
        },
        dispose: cleanupAll,
      };
    }

    case "bandpass": {
      const dryPath = ctx.createGain();
      const wetPath = ctx.createGain();
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      const presence = ctx.createBiquadFilter();
      presence.type = "peaking";
      presence.Q.value = 1.6;
      presence.gain.value = 4.2;
      const preDrive = ctx.createGain();
      const shaper = ctx.createWaveShaper();
      shaper.curve = curves.radioCurve;
      shaper.oversample = "2x";

      input.connect(dryPath);
      dryPath.connect(bypassWet);

      input.connect(bp);
      bp.connect(presence);
      presence.connect(preDrive);
      preDrive.connect(shaper);
      shaper.connect(wetPath);
      wetPath.connect(bypassWet);
      nodesToDisconnect.push(dryPath, wetPath, bp, presence, preDrive, shaper);

      return {
        id: spec.id,
        stageType: "bandpass",
        unsupported: false,
        input,
        output,
        instantiatedNodeCount: nodesToDisconnect.length + sourcesToStop.length,
        update: (st, now, immediate) => {
          setBypassMix(st.bypassed, now, immediate);
          const p = st.params;
          const freq = readNum(p, ["freq"], 1350, 220, 6000);
          const q = readNum(p, ["q"], 2.2, 0.5, 10);
          const mix = readNum(p, ["mix", "radioMix"], 84, 0, 100) / 100;
          const drive = readNum(p, ["drive", "tapeDrive"], 40, 0, 100) / 100;

          setSmooth(bp.frequency, freq, now, immediate);
          setSmooth(bp.Q, q, now, immediate);
          setSmooth(presence.frequency, Math.min(8000, freq * 1.25), now, immediate);
          setSmooth(preDrive.gain, 1 + drive * 2.4, now, immediate);
          setSmooth(dryPath.gain, 1 - mix * 0.94, now, immediate);
          setSmooth(wetPath.gain, mix * 1.55, now, immediate);
        },
        dispose: cleanupAll,
      };
    }

    case "saturator": {
      const dryPath = ctx.createGain();
      const wetPath = ctx.createGain();
      const preGain = ctx.createGain();
      const shaper = ctx.createWaveShaper();
      shaper.curve = curves.tapeCurve;
      shaper.oversample = "2x";
      const toneLP = ctx.createBiquadFilter();
      toneLP.type = "lowpass";
      toneLP.Q.value = 0.65;

      input.connect(dryPath);
      dryPath.connect(bypassWet);

      input.connect(preGain);
      preGain.connect(shaper);
      shaper.connect(toneLP);
      toneLP.connect(wetPath);
      wetPath.connect(bypassWet);
      nodesToDisconnect.push(dryPath, wetPath, preGain, shaper, toneLP);

      return {
        id: spec.id,
        stageType: "saturator",
        unsupported: false,
        input,
        output,
        instantiatedNodeCount: nodesToDisconnect.length + sourcesToStop.length,
        update: (st, now, immediate) => {
          setBypassMix(st.bypassed, now, immediate);
          const p = st.params;
          const drive = readNum(p, ["drive", "tapeDrive"], 50, 0, 100) / 100;
          const mix = readNum(p, ["mix"], Math.min(100, drive * 105), 0, 100) / 100;
          const defaultTone = 17200 - drive * 9500;
          const tone = readNum(p, ["tone", "freq"], defaultTone, 1200, 18500);

          setSmooth(dryPath.gain, 1 - mix * 0.86, now, immediate);
          setSmooth(preGain.gain, 1 + drive * 4.2, now, immediate);
          setSmooth(wetPath.gain, mix * (0.96 - drive * 0.18), now, immediate);
          setSmooth(toneLP.frequency, tone, now, immediate);
        },
        dispose: cleanupAll,
      };
    }

    case "compressor": {
      const comp = ctx.createDynamicsCompressor();
      comp.knee.value = 12;
      comp.attack.value = 0.008;
      comp.release.value = 0.16;
      const makeup = ctx.createGain();

      input.connect(comp);
      comp.connect(makeup);
      makeup.connect(bypassWet);
      nodesToDisconnect.push(comp, makeup);

      return {
        id: spec.id,
        stageType: "compressor",
        unsupported: false,
        input,
        output,
        instantiatedNodeCount: nodesToDisconnect.length + sourcesToStop.length,
        update: (st, now, immediate) => {
          setBypassMix(st.bypassed, now, immediate);
          const p = st.params;
          const threshold = readNum(p, ["threshold", "compThreshold"], -20, -48, 0);
          const ratio = readNum(p, ["ratio", "compRatio"], 3.8, 1, 16);
          const mk = readNum(p, ["makeup", "gain"], 0, -12, 15);
          setSmooth(comp.threshold, threshold, now, immediate);
          setSmooth(comp.ratio, ratio, now, immediate);
          setSmooth(makeup.gain, dbToLinear(mk), now, immediate);
        },
        getGainReductionDb: () => Math.max(0, -(comp.reduction || 0)),
        dispose: cleanupAll,
      };
    }

    case "delay": {
      const dryPath = ctx.createGain();
      const wetPath = ctx.createGain();
      const delayNode = ctx.createDelay(2.0);
      const fbGain = ctx.createGain();
      const dampLP = ctx.createBiquadFilter();
      dampLP.type = "lowpass";
      dampLP.Q.value = 0.65;

      input.connect(dryPath);
      dryPath.connect(bypassWet);

      input.connect(delayNode);
      delayNode.connect(dampLP);
      dampLP.connect(fbGain);
      fbGain.connect(delayNode); // True recursive WebAudio feedback delay loop!
      dampLP.connect(wetPath);
      wetPath.connect(bypassWet);

      nodesToDisconnect.push(dryPath, wetPath, delayNode, fbGain, dampLP);

      return {
        id: spec.id,
        stageType: "delay",
        unsupported: false,
        input,
        output,
        instantiatedNodeCount: nodesToDisconnect.length + sourcesToStop.length,
        update: (st, now, immediate) => {
          setBypassMix(st.bypassed, now, immediate);
          const p = st.params;
          const timeMs = readNum(p, ["time", "delayMs"], 140, 10, 1400);
          const fb = readNum(p, ["feedback"], 38, 0, 82) / 100;
          const damp = readNum(p, ["damp", "tone"], 3600, 450, 14000);
          const mix = readNum(p, ["mix"], 34, 0, 100) / 100;

          setSmooth(delayNode.delayTime, timeMs / 1000, now, immediate, 0.025);
          setSmooth(fbGain.gain, st.bypassed ? 0 : fb, now, immediate, 0.02);
          setSmooth(dampLP.frequency, damp, now, immediate);
          setSmooth(dryPath.gain, 1 - mix * 0.45, now, immediate);
          setSmooth(wetPath.gain, mix * 0.95, now, immediate);
        },
        dispose: cleanupAll,
      };
    }

    case "reverb": {
      // True stereo algorithmic convolution reverb: pre-delay -> ConvolverNode -> warm HF damping -> wet/dry blend
      const dryPath = ctx.createGain();
      const wetPath = ctx.createGain();
      const predelayNode = ctx.createDelay(0.25);
      const convolver = ctx.createConvolver();
      const dampLP = ctx.createBiquadFilter();
      dampLP.type = "lowpass";
      dampLP.Q.value = 0.6;
      const tailHP = ctx.createBiquadFilter();
      tailHP.type = "highpass";
      tailHP.frequency.value = 110;
      tailHP.Q.value = 0.7;

      const initDecay = readNum(spec.params, ["decay", "size", "time"], 2.2, 0.3, 6.0);
      let lastQuantDecay = Math.round(initDecay * 4);
      convolver.buffer = getStereoReverbIR(ctx, initDecay);

      input.connect(dryPath);
      dryPath.connect(bypassWet);

      input.connect(predelayNode);
      predelayNode.connect(convolver);
      convolver.connect(tailHP);
      tailHP.connect(dampLP);
      dampLP.connect(wetPath);
      wetPath.connect(bypassWet);

      nodesToDisconnect.push(dryPath, wetPath, predelayNode, convolver, tailHP, dampLP);

      return {
        id: spec.id,
        stageType: "reverb",
        unsupported: false,
        input,
        output,
        instantiatedNodeCount: nodesToDisconnect.length + sourcesToStop.length,
        update: (st, now, immediate) => {
          setBypassMix(st.bypassed, now, immediate);
          const p = st.params;
          // Normalize percentage-style `size` (0..100) cleanly into seconds if emitted by an LLM
          const rawDecay = readNum(p, ["decay", "time"], -1, -1, 6.0);
          const decaySec =
            rawDecay > 0
              ? clamp(rawDecay, 0.3, 6.0)
              : 0.45 + (readNum(p, ["size"], 45, 0, 100) / 100) * 4.55;
          const quant = Math.round(decaySec * 4);
          if (quant !== lastQuantDecay) {
            lastQuantDecay = quant;
            convolver.buffer = getStereoReverbIR(ctx, decaySec);
          }

          const predelayMs = readNum(p, ["predelay", "preDelay"], 18, 0, 160);
          const damp = readNum(p, ["damp", "tone"], 6200, 1200, 14500);
          const mix = readNum(p, ["mix"], 36, 0, 100) / 100;

          setSmooth(predelayNode.delayTime, predelayMs / 1000, now, immediate, 0.02);
          setSmooth(dampLP.frequency, damp, now, immediate);
          setSmooth(dryPath.gain, 1 - mix * 0.42, now, immediate);
          setSmooth(wetPath.gain, mix * 1.15, now, immediate);
        },
        dispose: cleanupAll,
      };
    }

    case "chorus": {
      // True dual-voice quadrature-modulated stereo BBD chorus (Juno / CE-2 style wide shimmer)
      const dryPath = ctx.createGain();
      const wetPath = ctx.createGain();
      const delayL = ctx.createDelay(0.12);
      const delayR = ctx.createDelay(0.12);
      delayL.delayTime.value = 0.016;
      delayR.delayTime.value = 0.021;

      const lfo = ctx.createOscillator();
      lfo.type = "sine";
      lfo.frequency.value = 1.2;

      const depthGainL = ctx.createGain();
      const depthGainR = ctx.createGain();
      depthGainL.gain.value = 0.003;
      depthGainR.gain.value = -0.003;

      const merger = ctx.createChannelMerger(2);
      const toneLP = ctx.createBiquadFilter();
      toneLP.type = "lowpass";
      toneLP.Q.value = 0.65;

      input.connect(dryPath);
      dryPath.connect(bypassWet);

      input.connect(delayL);
      input.connect(delayR);
      lfo.connect(depthGainL);
      lfo.connect(depthGainR);
      depthGainL.connect(delayL.delayTime);
      depthGainR.connect(delayR.delayTime);

      delayL.connect(merger, 0, 0);
      delayR.connect(merger, 0, 1);
      merger.connect(toneLP);
      toneLP.connect(wetPath);
      wetPath.connect(bypassWet);

      lfo.start(0);
      sourcesToStop.push(lfo);
      nodesToDisconnect.push(
        dryPath,
        wetPath,
        delayL,
        delayR,
        depthGainL,
        depthGainR,
        merger,
        toneLP,
      );

      return {
        id: spec.id,
        stageType: "chorus",
        unsupported: false,
        input,
        output,
        instantiatedNodeCount: nodesToDisconnect.length + sourcesToStop.length,
        update: (st, now, immediate) => {
          setBypassMix(st.bypassed, now, immediate);
          const p = st.params;
          const rate = readNum(p, ["rate", "freq", "speed"], 1.2, 0.1, 6.0);
          const depthPct = readNum(p, ["depth", "width"], 55, 0, 100) / 100;
          const tone = readNum(p, ["tone", "damp"], 9500, 1500, 16000);
          const mix = readNum(p, ["mix"], 48, 0, 100) / 100;

          const swingSec = 0.0005 + depthPct * 0.0055;
          setSmooth(lfo.frequency, rate, now, immediate, 0.025);
          setSmooth(depthGainL.gain, swingSec, now, immediate, 0.025);
          setSmooth(depthGainR.gain, -swingSec, now, immediate, 0.025);
          setSmooth(toneLP.frequency, tone, now, immediate);
          setSmooth(dryPath.gain, 1 - mix * 0.35, now, immediate);
          setSmooth(wetPath.gain, mix * 0.92, now, immediate);
        },
        dispose: cleanupAll,
      };
    }

    case "lofi": {
      const dryPath = ctx.createGain();
      const wetPath = ctx.createGain();
      const preGain = ctx.createGain();
      const shaper = ctx.createWaveShaper();
      shaper.curve = curves.tapeCurve;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.Q.value = 0.75;
      const crackleGain = ctx.createGain();
      crackleGain.gain.value = 0;

      input.connect(dryPath);
      dryPath.connect(bypassWet);

      input.connect(preGain);
      preGain.connect(shaper);
      shaper.connect(lp);
      lp.connect(wetPath);
      wetPath.connect(bypassWet);
      crackleGain.connect(bypassWet);

      if (crackleBuffer) {
        const cSrc = ctx.createBufferSource();
        cSrc.buffer = crackleBuffer;
        cSrc.loop = true;
        cSrc.connect(crackleGain);
        cSrc.start(0);
        sourcesToStop.push(cSrc);
      }

      nodesToDisconnect.push(dryPath, wetPath, preGain, shaper, lp, crackleGain);

      return {
        id: spec.id,
        stageType: "lofi",
        unsupported: false,
        input,
        output,
        instantiatedNodeCount: nodesToDisconnect.length + sourcesToStop.length,
        update: (st, now, immediate, isPlaying) => {
          setBypassMix(st.bypassed, now, immediate);
          const p = st.params;
          const drive = readNum(p, ["drive", "tapeDrive"], 58, 0, 100) / 100;
          const tone = readNum(p, ["tone", "freq"], 3800, 900, 14000);
          const mix = readNum(p, ["mix", "radioMix"], 78, 0, 100) / 100;
          const crackle = readBool(p, ["crackle", "lofiCrackle"], true);

          setSmooth(preGain.gain, 1 + drive * 2.8, now, immediate);
          setSmooth(lp.frequency, tone, now, immediate);
          setSmooth(dryPath.gain, 1 - mix * 0.8, now, immediate);
          setSmooth(wetPath.gain, mix * 0.96, now, immediate);
          setSmooth(crackleGain.gain, !st.bypassed && crackle && isPlaying ? 0.14 : 0, now, immediate);
        },
        dispose: cleanupAll,
      };
    }

    case "gain":
    default: {
      const gainNode = ctx.createGain();
      const safety = ctx.createWaveShaper();
      safety.curve = curves.safetyCurve;
      input.connect(gainNode);
      gainNode.connect(safety);
      safety.connect(bypassWet);
      nodesToDisconnect.push(gainNode, safety);

      return {
        id: spec.id,
        stageType: "gain",
        unsupported: false,
        input,
        output,
        instantiatedNodeCount: nodesToDisconnect.length + sourcesToStop.length,
        update: (st, now, immediate) => {
          setBypassMix(st.bypassed, now, immediate);
          const gDb = readNum(st.params, ["gain", "outputGain", "makeup"], 0, -18, 15);
          setSmooth(gainNode.gain, dbToLinear(gDb), now, immediate);
        },
        dispose: cleanupAll,
      };
    }
  }
}

/** Instantiates a full ordered WebAudio signal chain directly from a CompiledGraphSpec! */
function instantiateCompiledChain(
  ctx: BaseAudioContext,
  graph: CompiledGraphSpec,
  curves: {
    tapeCurve: Float32Array<ArrayBuffer>;
    radioCurve: Float32Array<ArrayBuffer>;
    safetyCurve: Float32Array<ArrayBuffer>;
  },
  crackleBuffer: AudioBuffer | null,
): CompiledChainRuntime {
  const chainInput = ctx.createGain();
  const chainOutput = ctx.createGain();

  const stageRuntimes = graph.stages.map((st) => instantiateStage(ctx, st, curves, crackleBuffer));

  if (stageRuntimes.length === 0) {
    chainInput.connect(chainOutput);
  } else {
    chainInput.connect(stageRuntimes[0].input);
    for (let i = 0; i < stageRuntimes.length - 1; i++) {
      stageRuntimes[i].output.connect(stageRuntimes[i + 1].input);
    }
    stageRuntimes[stageRuntimes.length - 1].output.connect(chainOutput);
  }

  const instantiatedNodeCount =
    2 + stageRuntimes.reduce((total, st) => total + st.instantiatedNodeCount, 0);

  return {
    signature: graph.topologySignature,
    input: chainInput,
    output: chainOutput,
    stages: stageRuntimes,
    instantiatedNodeCount,
    update: (nextGraph, now, immediate, isPlaying) => {
      for (let i = 0; i < stageRuntimes.length && i < nextGraph.stages.length; i++) {
        stageRuntimes[i].update(nextGraph.stages[i], now, immediate, isPlaying);
      }
    },
    getTotalGainReductionDb: () => {
      let maxGr = 0;
      for (const st of stageRuntimes) {
        if (st.getGainReductionDb) {
          maxGr = Math.max(maxGr, st.getGainReductionDb());
        }
      }
      return maxGr;
    },
    dispose: () => {
      try {
        chainInput.disconnect();
      } catch {
        // ignore
      }
      try {
        chainOutput.disconnect();
      } catch {
        // ignore
      }
      for (const st of stageRuntimes) {
        st.dispose();
      }
    },
  };
}

function buildPermanentShell(ctx: BaseAudioContext): PermanentShell {
  const input = ctx.createGain();
  const dryGain = ctx.createGain();
  const wetGain = ctx.createGain();
  dryGain.gain.value = 0;
  wetGain.gain.value = 1;

  const preAnalyser = ctx.createAnalyser();
  preAnalyser.fftSize = 2048;
  preAnalyser.smoothingTimeConstant = 0.78;
  preAnalyser.minDecibels = -88;
  preAnalyser.maxDecibels = -6;

  const postAnalyser = ctx.createAnalyser();
  postAnalyser.fftSize = 2048;
  postAnalyser.smoothingTimeConstant = 0.78;
  postAnalyser.minDecibels = -88;
  postAnalyser.maxDecibels = -6;

  const postBus = ctx.createGain();
  const masterGain = ctx.createGain();
  masterGain.gain.value = 0.92;

  input.connect(preAnalyser);
  input.connect(dryGain);
  dryGain.connect(postBus);

  wetGain.connect(postBus);
  postBus.connect(postAnalyser);
  postAnalyser.connect(masterGain);
  masterGain.connect(ctx.destination);

  return {
    input,
    dryGain,
    wetGain,
    postBus,
    preAnalyser,
    postAnalyser,
    masterGain,
  };
}

function encodeWav16(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) {
    channels.push(buffer.getChannelData(c));
  }

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let c = 0; c < numChannels; c++) {
      const sample = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: "audio/wav" });
}

function computeWaveformPeaks(buffer: AudioBuffer, bars = 144): number[] {
  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : ch0;
  const step = Math.max(1, Math.floor(ch0.length / bars));
  const energies: number[] = [];
  let maxEnergy = 0.001;

  for (let b = 0; b < bars; b++) {
    const start = b * step;
    const end = Math.min(ch0.length, start + step);
    let sumSq = 0;
    let peak = 0;
    let count = 0;
    for (let i = start; i < end; i += 2) {
      const v = (Math.abs(ch0[i]) + Math.abs(ch1[i])) * 0.5;
      sumSq += v * v;
      if (v > peak) peak = v;
      count += 1;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, count));
    // True per-window RMS weighted slightly with transient crest so syllable/phrase dynamics read organically
    const energy = rms * 0.8 + peak * 0.2;
    energies.push(energy);
    if (energy > maxEnergy) maxEnergy = energy;
  }

  return energies.map((e) => {
    const norm = e / maxEnergy;
    return Math.max(0.08, Math.min(1, Math.pow(norm, 0.92)));
  });
}

function computeRmsDb(timeDomain: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < timeDomain.length; i++) {
    const v = timeDomain[i];
    sum += v * v;
  }
  const rms = Math.sqrt(sum / Math.max(1, timeDomain.length));
  if (rms < 1e-5) return -60;
  return Math.max(-60, Math.min(0, 20 * Math.log10(rms)));
}

function measureBandPeakDb(
  fft: Float32Array,
  sampleRate: number,
  fftSize: number,
  minHz: number,
  maxHz: number,
): number {
  const binHz = sampleRate / fftSize;
  const minBin = Math.max(1, Math.floor(minHz / binHz));
  const maxBin = Math.min(fft.length - 1, Math.ceil(maxHz / binHz));
  let peak = -84;
  for (let b = minBin; b <= maxBin; b++) {
    if (fft[b] > peak) peak = fft[b];
  }
  return Math.max(-72, Math.min(0, peak + 10));
}

export class DspEngine {
  private ctx: AudioContext | null = null;
  private shell: PermanentShell | null = null;
  private activeChain: CompiledChainRuntime | null = null;
  private sourceNode: AudioBufferSourceNode | null = null;
  private crackleBuffer: AudioBuffer | null = null;
  private currentBuffer: AudioBuffer | null = null;
  private clipCache = new Map<DemoClipId, AudioBuffer>();
  private grooveCache = new Map<string, AudioBuffer>();
  private readonly contextFactory?: () => AudioContext | null;

  constructor(contextFactory?: () => AudioContext | null) {
    this.contextFactory = contextFactory;
  }

  private curves = {
    tapeCurve: makeTapeCurve(),
    radioCurve: makeRadioCurve(),
    safetyCurve: makeSafetyCurve(),
  };

  private compiledGraph: CompiledGraphSpec = {
    topologySignature: "",
    stages: [],
    eqHandles: [],
    source: null,
  };

  private isPlaying = false;
  private rawBypass = false;
  private playOffsetSec = 0;
  private playStartedCtxTime = 0;
  private continuousStartedCtxTime = 0;
  private waveformPeaks: number[] = [];

  private preFft = new Float32Array(1024).fill(-88);
  private postFft = new Float32Array(1024).fill(-88);
  private preTime = new Float32Array(1024);
  private postTime = new Float32Array(1024);

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;

    try {
      if (this.contextFactory) {
        const created = this.contextFactory();
        if (!created) return null;
        this.ctx = created;
      } else {
        if (typeof window === "undefined") return null;
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }

      this.shell = buildPermanentShell(this.ctx);
      this.crackleBuffer = createVinylCrackleBuffer(this.ctx);
      this.setBypass(this.rawBypass);
      if (this.compiledGraph.stages.length > 0) {
        this.mountGraph(this.compiledGraph, true);
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  /**
   * Returns the EXACT count of real WebAudio AudioNode instances currently instantiated
   * inside the active compiled signal chain (zero lookup tables!).
   */
  public getInstantiatedNodeCount(): number {
    return this.activeChain?.instantiatedNodeCount ?? 0;
  }

  /**
   * Synchronizes the live WebAudio graph with an OpenUI AST-compiled graph specification.
   * - If the topology changed (e.g. a new module was spliced in via mergeStatements),
   *   compiles a fresh WebAudio node chain and performs a glitchless 20ms equal-power
   *   crossfade while the looping audio source NEVER stops or resets!
   * - If only knob parameters changed, smoothly ramps AudioParams in place (15ms tau).
   */
  public syncGraph(graph: CompiledGraphSpec): void {
    this.compiledGraph = graph;
    if (!this.ctx) {
      this.ensureContext();
    }
    if (!this.ctx || !this.shell) return;

    if (graph.stages.length === 0) {
      if (this.activeChain) {
        this.activeChain.dispose();
        this.activeChain = null;
      }
      return;
    }

    if (!this.activeChain || this.activeChain.signature !== graph.topologySignature) {
      this.mountGraph(graph, !this.activeChain);
    } else {
      this.activeChain.update(graph, this.ctx.currentTime, false, this.isPlaying);
    }
  }

  private mountGraph(graph: CompiledGraphSpec, immediate: boolean): void {
    if (!this.ctx || !this.shell) return;
    const now = this.ctx.currentTime;

    const nextChain = instantiateCompiledChain(this.ctx, graph, this.curves, this.crackleBuffer);
    nextChain.update(graph, now, true, this.isPlaying);

    this.shell.input.connect(nextChain.input);
    nextChain.output.connect(this.shell.wetGain);

    const prevChain = this.activeChain;
    this.activeChain = nextChain;

    if (!prevChain || immediate) {
      nextChain.output.gain.setValueAtTime(1, now);
      if (prevChain) prevChain.dispose();
      return;
    }

    // Smooth 20ms equal-power crossfade between old chain and newly compiled OpenUI chain!
    const fadeSec = 0.02;
    nextChain.output.gain.cancelScheduledValues(now);
    nextChain.output.gain.setValueAtTime(0.0001, now);
    nextChain.output.gain.linearRampToValueAtTime(1, now + fadeSec);

    prevChain.output.gain.cancelScheduledValues(now);
    prevChain.output.gain.setValueAtTime(prevChain.output.gain.value, now);
    prevChain.output.gain.linearRampToValueAtTime(0.0001, now + fadeSec);

    globalThis.setTimeout(() => {
      prevChain.dispose();
    }, 65);
  }

  public loadDemoClip(clipId: DemoClipId): { duration: number; peaks: number[]; buffer: AudioBuffer | null } {
    const ctx = this.ensureContext();
    if (!ctx) {
      return { duration: 8.0, peaks: new Array(128).fill(0.35), buffer: null };
    }

    let buffer = this.clipCache.get(clipId);
    if (!buffer) {
      buffer = synthesizeDemoClip(ctx, clipId);
      this.clipCache.set(clipId, buffer);
    }

    const wasPlaying = this.isPlaying;
    this.setBuffer(buffer, wasPlaying);
    return { duration: buffer.duration, peaks: this.waveformPeaks, buffer };
  }

  /**
   * Loads a real recorded WAV asset (e.g. real human spoken Podcast Mic clip) from public/audio/
   * and caches it under `clipId`, seamlessly replacing any procedural fallback buffer.
   */
  public async loadDemoClipFromUrl(
    clipId: DemoClipId,
    url: string,
  ): Promise<{ duration: number; peaks: number[]; buffer: AudioBuffer } | null> {
    const ctx = this.ensureContext();
    if (!ctx || typeof fetch === "undefined") return null;

    const cached = this.clipCache.get(`${clipId}:real` as DemoClipId);
    if (cached) {
      const wasPlaying = this.isPlaying;
      this.setBuffer(cached, wasPlaying);
      return { duration: cached.duration, peaks: this.waveformPeaks, buffer: cached };
    }

    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arr.slice(0));
      this.clipCache.set(`${clipId}:real` as DemoClipId, decoded);
      this.clipCache.set(clipId, decoded);
      const wasPlaying = this.isPlaying;
      this.setBuffer(decoded, wasPlaying);
      return { duration: decoded.duration, peaks: this.waveformPeaks, buffer: decoded };
    } catch {
      return null;
    }
  }

  public loadGeneratedGroove(
    spec: CompiledGrooveSpec,
    autoPlay = false,
  ): { duration: number; peaks: number[]; buffer: AudioBuffer | null } {
    const ctx = this.ensureContext();
    if (!ctx) {
      return { duration: 8.0, peaks: new Array(144).fill(0.42), buffer: null };
    }

    let buffer = this.grooveCache.get(spec.signature);
    if (!buffer) {
      buffer = synthesizeGrooveBuffer(ctx, spec);
      // Keep cache compact (last 12 generated grooves)
      if (this.grooveCache.size >= 12) {
        const firstKey = this.grooveCache.keys().next().value;
        if (firstKey) this.grooveCache.delete(firstKey);
      }
      this.grooveCache.set(spec.signature, buffer);
    }

    const shouldPlay = this.isPlaying || autoPlay;
    this.setBuffer(buffer, shouldPlay);
    return { duration: buffer.duration, peaks: this.waveformPeaks, buffer };
  }

  public async loadAudioFile(
    file: File,
  ): Promise<{ name: string; duration: number; peaks: number[]; buffer: AudioBuffer }> {
    const ctx = this.ensureContext();
    if (!ctx) throw new Error("WebAudio AudioContext unavailable in this browser.");

    const arrayBuffer = await file.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const wasPlaying = this.isPlaying;
    this.setBuffer(decoded, wasPlaying);
    return {
      name: file.name,
      duration: decoded.duration,
      peaks: this.waveformPeaks,
      buffer: decoded,
    };
  }

  private setBuffer(buffer: AudioBuffer, resumePlayback: boolean): void {
    this.stopSourceOnly();
    this.currentBuffer = buffer;
    this.playOffsetSec = 0;
    this.waveformPeaks = computeWaveformPeaks(buffer, 144);
    if (resumePlayback) {
      void this.startSourceAt(0);
    }
  }

  public getCurrentBuffer(): AudioBuffer | null {
    return this.currentBuffer;
  }

  public getWaveformPeaks(): number[] {
    return this.waveformPeaks;
  }

  public getDuration(): number {
    return this.currentBuffer?.duration ?? 8.0;
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  public getRawBypass(): boolean {
    return this.rawBypass;
  }

  public async play(): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx || !this.currentBuffer) return;
    if (ctx.state === "suspended") {
      await ctx.resume();
    }
    if (this.isPlaying) return;
    await this.startSourceAt(this.playOffsetSec);
  }

  public pause(): void {
    if (!this.isPlaying) return;
    this.playOffsetSec = this.getCurrentTime();
    this.stopSourceOnly();
    this.isPlaying = false;
    if (this.ctx && this.activeChain) {
      this.activeChain.update(this.compiledGraph, this.ctx.currentTime, false, false);
    }
  }

  public async togglePlay(): Promise<boolean> {
    if (this.isPlaying) {
      this.pause();
      return false;
    }
    await this.play();
    return this.isPlaying;
  }

  public seek(timeSec: number): void {
    const duration = this.getDuration();
    const clamped = Math.max(0, Math.min(duration - 0.01, timeSec));
    this.playOffsetSec = clamped;
    if (this.isPlaying) {
      this.stopSourceOnly();
      void this.startSourceAt(clamped);
    }
  }

  private async startSourceAt(offsetSec: number): Promise<void> {
    if (!this.ctx || !this.shell || !this.currentBuffer) return;
    if (this.ctx.state === "suspended") {
      await this.ctx.resume();
    }

    const src = this.ctx.createBufferSource();
    src.buffer = this.currentBuffer;
    src.loop = true;
    src.loopStart = 0;
    src.loopEnd = this.currentBuffer.duration;
    src.connect(this.shell.input);

    const safeOffset = offsetSec % Math.max(0.01, this.currentBuffer.duration);
    src.start(0, safeOffset);

    this.sourceNode = src;
    this.playOffsetSec = safeOffset;
    this.playStartedCtxTime = this.ctx.currentTime;
    this.continuousStartedCtxTime = this.ctx.currentTime;
    this.isPlaying = true;

    if (this.activeChain) {
      this.activeChain.update(this.compiledGraph, this.ctx.currentTime, false, true);
    }
  }

  private stopSourceOnly(): void {
    if (this.sourceNode) {
      try {
        this.sourceNode.stop();
        this.sourceNode.disconnect();
      } catch {
        // already stopped
      }
      this.sourceNode = null;
    }
  }

  /** Instant 20ms clickless crossfade between Processed Dynamic Chain and Raw Input */
  public setBypass(rawBypass: boolean): void {
    this.rawBypass = rawBypass;
    if (!this.ctx || !this.shell) return;
    const now = this.ctx.currentTime;
    const rampEnd = now + 0.02;

    this.shell.dryGain.gain.cancelScheduledValues(now);
    this.shell.wetGain.gain.cancelScheduledValues(now);
    this.shell.dryGain.gain.setValueAtTime(this.shell.dryGain.gain.value, now);
    this.shell.wetGain.gain.setValueAtTime(this.shell.wetGain.gain.value, now);

    this.shell.dryGain.gain.linearRampToValueAtTime(rawBypass ? 1 : 0, rampEnd);
    this.shell.wetGain.gain.linearRampToValueAtTime(rawBypass ? 0 : 1, rampEnd);
  }

  public getCurrentTime(): number {
    const dur = this.getDuration();
    if (!this.isPlaying || !this.ctx || dur <= 0) {
      return this.playOffsetSec % Math.max(0.01, dur);
    }
    const elapsed = Math.max(0, this.ctx.currentTime - this.playStartedCtxTime);
    return (this.playOffsetSec + elapsed) % dur;
  }

  public getTelemetry(): DspTelemetry {
    const duration = this.getDuration();
    const currentTime = this.getCurrentTime();
    const progress = duration > 0 ? currentTime / duration : 0;

    if (!this.ctx || !this.shell || !this.isPlaying) {
      this.preFft.fill(-88);
      this.postFft.fill(-88);
      return {
        isPlaying: false,
        rawBypass: this.rawBypass,
        currentTime,
        duration,
        progress,
        continuousPlaySec: 0,
        inputDb: -60,
        outputDb: -60,
        gainReductionDb: 0,
        humDb: -60,
        preHumDb: -17,
        postHumDb: -17,
        preMudDb: -18,
        postMudDb: -18,
        preClarityDb: 0,
        postClarityDb: 0,
        preFft: this.preFft,
        postFft: this.postFft,
        sampleRate: this.ctx?.sampleRate ?? 48000,
        activeStageCount: this.compiledGraph.stages.length,
        activeNodeCount: this.getInstantiatedNodeCount(),
      };
    }

    const { preAnalyser, postAnalyser } = this.shell;
    if (this.preFft.length !== preAnalyser.frequencyBinCount) {
      this.preFft = new Float32Array(preAnalyser.frequencyBinCount);
      this.postFft = new Float32Array(postAnalyser.frequencyBinCount);
    }
    if (this.preTime.length !== preAnalyser.fftSize) {
      this.preTime = new Float32Array(preAnalyser.fftSize);
      this.postTime = new Float32Array(postAnalyser.fftSize);
    }

    preAnalyser.getFloatFrequencyData(this.preFft);
    postAnalyser.getFloatFrequencyData(this.postFft);
    preAnalyser.getFloatTimeDomainData(this.preTime);
    postAnalyser.getFloatTimeDomainData(this.postTime);

    const sr = this.ctx.sampleRate;
    const fftSize = preAnalyser.fftSize;
    const inputDb = computeRmsDb(this.preTime);
    const outputDb = computeRmsDb(this.postTime);
    const gainReductionDb = this.rawBypass
      ? 0
      : (this.activeChain?.getTotalGainReductionDb() ?? 0);

    const preHumDb = measureBandPeakDb(this.preFft, sr, fftSize, 48, 74);
    const postHumDb = measureBandPeakDb(this.postFft, sr, fftSize, 48, 74);
    const preMudDb = measureBandPeakDb(this.preFft, sr, fftSize, 150, 225);
    const postMudDb = measureBandPeakDb(this.postFft, sr, fftSize, 150, 225);
    const prePresDb = measureBandPeakDb(this.preFft, sr, fftSize, 2000, 4800);
    const postPresDb = measureBandPeakDb(this.postFft, sr, fftSize, 2000, 4800);

    const preClarityDb = prePresDb - preMudDb;
    const postClarityDb = postPresDb - postMudDb;
    const humDb = Math.max(-60, Math.min(0, postHumDb));

    return {
      isPlaying: true,
      rawBypass: this.rawBypass,
      currentTime,
      duration,
      progress,
      continuousPlaySec: Math.max(0, this.ctx.currentTime - this.continuousStartedCtxTime),
      inputDb,
      outputDb,
      gainReductionDb,
      humDb,
      preHumDb,
      postHumDb,
      preMudDb,
      postMudDb,
      preClarityDb,
      postClarityDb,
      preFft: this.preFft,
      postFft: this.postFft,
      sampleRate: sr,
      activeStageCount: this.compiledGraph.stages.length,
      activeNodeCount: this.getInstantiatedNodeCount(),
    };
  }

  /** Renders the full loaded clip through OfflineAudioContext using the EXACT live OpenUI compiled chain! */
  public async exportProcessedWav(): Promise<Blob> {
    if (!this.currentBuffer) {
      throw new Error("No audio clip loaded.");
    }
    const sr = this.currentBuffer.sampleRate;
    const offline = new OfflineAudioContext(
      Math.min(2, this.currentBuffer.numberOfChannels),
      this.currentBuffer.length,
      sr,
    );

    const crackleBuf = createVinylCrackleBuffer(offline);
    const chain = instantiateCompiledChain(offline, this.compiledGraph, this.curves, crackleBuf);
    chain.update(this.compiledGraph, 0, true, true);

    const src = offline.createBufferSource();
    src.buffer = this.currentBuffer;

    if (this.rawBypass) {
      src.connect(offline.destination);
    } else {
      src.connect(chain.input);
      chain.output.connect(offline.destination);
    }
    src.start(0);

    const rendered = await offline.startRendering();
    return encodeWav16(rendered);
  }

  public dispose(): void {
    this.stopSourceOnly();
    if (this.activeChain) {
      this.activeChain.dispose();
      this.activeChain = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.shell = null;
  }
}

export const dspEngine = new DspEngine();
