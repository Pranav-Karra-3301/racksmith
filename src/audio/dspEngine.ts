import { type DemoClipId, synthesizeDemoClip } from "./demoClips";
import {
  assertNever,
  type CompiledGraphSpec,
  type CompiledStageSpec,
  clamp,
  readNumParam,
} from "./graphCompiler";
import { type CompiledGrooveSpec, synthesizeGrooveBuffer } from "./grooveSynth";
import { preloadDrumSamples, preloadGrooveSamples } from "./sampleBank";

export interface DspTelemetry {
  isPlaying: boolean;
  rawBypass: boolean;
  currentTime: number;
  duration: number;
  progress: number;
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
  preTime: Float32Array;
  postTime: Float32Array;
  stageGrDb: Record<string, number>;
  sampleRate: number;
  activeStageCount: number;
  activeNodeCount: number;
}

interface PermanentShell {
  input: GainNode;
  dryGain: GainNode;
  wetGain: GainNode;
  postBus: GainNode;
  dcBlocker: BiquadFilterNode;
  preAnalyser: AnalyserNode;
  postAnalyser: AnalyserNode;
  ceilingLimiter: DynamicsCompressorNode;
  ceilingShaper: WaveShaperNode;
  masterGain: GainNode;
}

interface StageRuntime {
  id: string;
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
  getStageGainReductionMap: () => Record<string, number>;
  dispose: () => void;
}

interface Curves {
  tapeCurve: Float32Array<ArrayBuffer>;
  radioCurve: Float32Array<ArrayBuffer>;
  safetyCurve: Float32Array<ArrayBuffer>;
}

export const MAX_UPLOAD_SEC = 300; // 5 minutes max uploaded audio buffer

const STANDBY_BANDS = 64;
const STANDBY_MIN_HZ = 35;
const STANDBY_MAX_HZ = 16000;

function dbToLinear(db: number): number {
  return 10 ** (db / 20);
}

function readBool(
  params: Record<string, number | boolean>,
  keys: readonly string[],
  fallback: boolean,
): boolean {
  for (const k of keys) {
    if (typeof params[k] === "boolean") return params[k] as boolean;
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

function makeCurve(samples: number, fn: (x: number) => number): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  for (let i = 0; i < samples; i++) {
    curve[i] = fn((i * 2) / (samples - 1) - 1);
  }
  return curve;
}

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
    let prev = 0;
    for (let i = 0; i < len; i++) {
      const w = rand() * 2 - 1;
      lp = lp * 0.88 + w * 0.12;
      const r = rand();
      const pop =
        r > 0.99945
          ? (rand() > 0.5 ? 1 : -1) * (0.45 + rand() * 0.45)
          : r > 0.9982
            ? (rand() * 2 - 1) * 0.16
            : 0;
      data[i] = (w - prev) * 0.032 + lp * 0.028 + pop;
      prev = w;
    }
  }
  return buf;
}

const reverbIrCache = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>();

/**
 * Generates and caches a studio-grade stereo Hall/Plate impulse response using:
 * - Sparse Dark Velvet Noise (zero metallic comb-ringing, instant stereo decorrelation IACC ≈ 0)
 * - 3-band frequency-dependent RT60 (warm low tail 1.12×, natural mid 1.0×, silky air damping 0.42×)
 * - 2-stage Schroeder allpass diffusion + polarity-randomized filtered early reflections!
 * Precomputed once per decay length => ZERO extra real-time CPU overhead.
 */
function getStereoReverbIR(ctx: BaseAudioContext, decaySec: number): AudioBuffer {
  const safeDecay = clamp(decaySec, 0.3, 6.0);
  const key = `${ctx.sampleRate}:${Math.round(safeDecay * 4)}`;
  let map = reverbIrCache.get(ctx);
  if (!map) {
    map = new Map();
    reverbIrCache.set(ctx, map);
  }
  const cached = map.get(key);
  if (cached) return cached;

  const sr = ctx.sampleRate;
  const len = Math.floor(sr * clamp(safeDecay * 1.12, 0.4, 6.4));
  const buf = ctx.createBuffer(2, len, sr);
  const erTaps = [
    [7.4, 0.4, 0.14, 1],
    [13.1, 0.15, 0.38, -1],
    [19.8, 0.32, 0.12, 1],
    [27.3, 0.12, 0.28, -1],
    [34.9, 0.24, 0.16, 1],
    [43.6, 0.13, 0.23, -1],
    [52.4, 0.18, 0.14, 1],
    [61.2, 0.11, 0.17, -1],
  ] as const;

  const td = Math.max(8, Math.round(sr / 2200)); // ~2200 velvet pulses/sec
  const lateStart = Math.floor(sr * 0.016);
  const swellLen = Math.max(1, Math.floor(sr * 0.022));
  const apLen1 = Math.max(32, Math.floor(sr * 0.0047));
  const apLen2 = Math.max(32, Math.floor(sr * 0.0113));

  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let seed = ch === 0 ? 192837465 : 987654321;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    // 1. Sparse Dark Velvet Noise pulse train (independent L/R seeds)
    const pulses = new Float32Array(len);
    for (let m = 0; m * td < len; m++) {
      const idx = m * td + Math.floor(rand() * (td - 1));
      if (idx >= lateStart && idx < len) {
        pulses[idx] = rand() < 0.5 ? 1 : -1;
      }
    }

    // 2. 3-band frequency-dependent RT60 (Low <350Hz, Mid 350–3500Hz, High >3500Hz decays 2.4x faster)
    const alphaLow = 1 - Math.exp((-2 * Math.PI * 350) / sr);
    const alphaHigh = 1 - Math.exp((-2 * Math.PI * 3500) / sr);
    let lpLow = 0;
    let lpMid = 0;
    const ap1 = new Float32Array(apLen1);
    const ap2 = new Float32Array(apLen2);
    let p1 = 0;
    let p2 = 0;

    for (let i = 0; i < len; i++) {
      const x = pulses[i] ?? 0;
      lpLow += alphaLow * (x - lpLow);
      lpMid += alphaHigh * (x - lpMid);
      const low = lpLow;
      const mid = lpMid - lpLow;
      const high = x - lpMid;

      const t = i / sr;
      const tailFade = Math.max(0, 1 - i / len) ** 1.3;
      const envL = Math.exp((-5.2 * t) / (safeDecay * 1.12));
      const envM = Math.exp((-5.6 * t) / safeDecay);
      const envH = Math.exp((-5.8 * t) / Math.max(0.18, safeDecay * 0.42));
      const onset =
        i < lateStart
          ? 0
          : i < lateStart + swellLen
            ? 0.5 - 0.5 * Math.cos(((i - lateStart) / swellLen) * Math.PI)
            : 1;
      const shaped = (low * envL * 0.85 + mid * envM + high * envH * 0.65) * tailFade * onset;

      // 2-stage Schroeder allpass diffusion (g = 0.6) smooths micro-grain on sharp drum clicks
      const d1 = ap1[p1] ?? 0;
      const v1 = shaped + d1 * 0.6;
      const o1 = d1 - v1 * 0.6;
      ap1[p1] = v1;
      p1 = (p1 + 1) % apLen1;

      const d2 = ap2[p2] ?? 0;
      const v2 = o1 + d2 * 0.6;
      const o2 = d2 - v2 * 0.6;
      ap2[p2] = v2;
      p2 = (p2 + 1) % apLen2;

      data[i] = o2 * 2.1;
    }

    // 3. Wall-absorbed filtered early reflections
    const erBuf = new Float32Array(Math.min(len, Math.floor(sr * 0.08)));
    for (const [ms, gL, gR, sign] of erTaps) {
      const idx = Math.floor((ms / 1000) * sr);
      if (idx >= 0 && idx < erBuf.length) {
        erBuf[idx] = (erBuf[idx] ?? 0) + (ch === 0 ? gL : gR) * sign * 0.44;
      }
    }
    const erAlpha = 1 - Math.exp((-2 * Math.PI * 5200) / sr);
    let erLp = 0;
    for (let i = 0; i < erBuf.length; i++) {
      erLp += erAlpha * ((erBuf[i] ?? 0) - erLp);
      data[i] = (data[i] ?? 0) + erLp;
    }
  }

  if (map.size > 24) {
    const first = map.keys().next().value;
    if (first) map.delete(first);
  }
  map.set(key, buf);
  return buf;
}

/** Shared dry/wet parallel bus helper used by bandpass, saturator, delay, reverb, chorus, and lofi. */
function makeDryWetBus(
  ctx: BaseAudioContext,
  input: GainNode,
  bypassWet: GainNode,
  nodes: AudioNode[],
): { dryPath: GainNode; wetPath: GainNode } {
  const dryPath = ctx.createGain();
  const wetPath = ctx.createGain();
  input.connect(dryPath);
  dryPath.connect(bypassWet);
  wetPath.connect(bypassWet);
  nodes.push(dryPath, wetPath);
  return { dryPath, wetPath };
}

function readReverbDecaySec(params: Record<string, number | boolean>): number {
  const raw = readNumParam(params, ["decay", "time"], -1, -1, 6.0);
  if (raw > 0) return clamp(raw, 0.3, 6.0);
  return 0.45 + (readNumParam(params, ["size"], 45, 0, 100) / 100) * 4.55;
}

function instantiateStage(
  ctx: BaseAudioContext,
  spec: CompiledStageSpec,
  curves: Curves,
  crackleBuffer: AudioBuffer | null,
): StageRuntime {
  const input = ctx.createGain();
  const output = ctx.createGain();
  const bypassDry = ctx.createGain();
  const bypassWet = ctx.createGain();
  const nodes: AudioNode[] = [input, output, bypassDry, bypassWet];
  const sources: Array<AudioBufferSourceNode | OscillatorNode> = [];

  input.connect(bypassDry);
  bypassDry.connect(output);
  bypassWet.connect(output);

  const setBypassMix = (bypassed: boolean, now: number, immediate: boolean) => {
    setSmooth(bypassDry.gain, bypassed ? 1 : 0, now, immediate, 0.01);
    setSmooth(bypassWet.gain, bypassed ? 0 : 1, now, immediate, 0.01);
  };

  const dispose = () => {
    for (const s of sources) {
      try {
        s.stop();
        s.disconnect();
      } catch {
        // already stopped
      }
    }
    for (const n of nodes) {
      try {
        n.disconnect();
      } catch {
        // already disconnected
      }
    }
  };

  const makeRuntime = (
    update: StageRuntime["update"],
    getGainReductionDb?: () => number,
  ): StageRuntime => ({
    id: spec.id,
    input,
    output,
    instantiatedNodeCount: nodes.length + sources.length,
    update,
    getGainReductionDb,
    dispose,
  });

  if (spec.unsupported) {
    input.connect(bypassWet);
    return makeRuntime((st, now, imm) => setBypassMix(st.bypassed, now, imm));
  }

  const maxFreq = Math.min(18500, ctx.sampleRate * 0.45);

  switch (spec.stageType) {
    case "highpass": {
      // Steep 24 dB/oct dual-biquad Butterworth cascade
      const hpf1 = ctx.createBiquadFilter();
      const hpf2 = ctx.createBiquadFilter();
      hpf1.type = "highpass";
      hpf2.type = "highpass";
      input.connect(hpf1);
      hpf1.connect(hpf2);
      hpf2.connect(bypassWet);
      nodes.push(hpf1, hpf2);

      return makeRuntime((st, now, imm) => {
        setBypassMix(st.bypassed, now, imm);
        const fc = readNumParam(st.params, ["freq", "hpfFreq", "cutoff"], 120, 20, maxFreq);
        const q = readNumParam(st.params, ["q", "resonance"], Math.SQRT1_2, 0.25, 12);
        setSmooth(hpf1.frequency, fc, now, imm);
        setSmooth(hpf2.frequency, fc, now, imm);
        setSmooth(hpf1.Q, q, now, imm);
        setSmooth(hpf2.Q, q, now, imm);
      });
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
      nodes.push(biquad);

      const defaultFreq =
        spec.stageType === "lowpass"
          ? 5000
          : spec.stageType === "notch"
            ? 60
            : spec.stageType === "lowshelf"
              ? 180
              : spec.stageType === "highshelf"
                ? 5500
                : 1600;
      const defaultQ = spec.stageType === "notch" ? 8.5 : spec.stageType === "peaking" ? 1.8 : 0.85;
      const usesGain =
        spec.stageType === "peaking" ||
        spec.stageType === "lowshelf" ||
        spec.stageType === "highshelf";

      return makeRuntime((st, now, imm) => {
        setBypassMix(st.bypassed, now, imm);
        setSmooth(
          biquad.frequency,
          readNumParam(st.params, ["freq", "midFreq", "cutoff", "tone"], defaultFreq, 20, maxFreq),
          now,
          imm,
        );
        setSmooth(
          biquad.Q,
          readNumParam(st.params, ["q", "resonance"], defaultQ, 0.25, 22),
          now,
          imm,
        );
        if (usesGain) {
          setSmooth(
            biquad.gain,
            readNumParam(st.params, ["gain", "midGain", "lowGain", "highGain"], 0, -24, 18),
            now,
            imm,
          );
        }
      });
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
      nodes.push(lowShelf, midPeak, highShelf);

      return makeRuntime((st, now, imm) => {
        setBypassMix(st.bypassed, now, imm);
        setSmooth(lowShelf.gain, readNumParam(st.params, ["lowGain", "low"], 0, -18, 15), now, imm);
        setSmooth(
          midPeak.frequency,
          readNumParam(st.params, ["midFreq", "freq"], 1800, 200, 7500),
          now,
          imm,
        );
        setSmooth(
          midPeak.gain,
          readNumParam(st.params, ["midGain", "mid", "gain"], 0, -15, 15),
          now,
          imm,
        );
        setSmooth(
          highShelf.gain,
          readNumParam(st.params, ["highGain", "high"], 0, -15, 15),
          now,
          imm,
        );
      });
    }

    case "bandpass": {
      const { dryPath, wetPath } = makeDryWetBus(ctx, input, bypassWet, nodes);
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

      input.connect(bp);
      bp.connect(presence);
      presence.connect(preDrive);
      preDrive.connect(shaper);
      shaper.connect(wetPath);
      nodes.push(bp, presence, preDrive, shaper);

      return makeRuntime((st, now, imm) => {
        setBypassMix(st.bypassed, now, imm);
        const freq = readNumParam(st.params, ["freq"], 1350, 220, 6000);
        const mix = readNumParam(st.params, ["mix", "radioMix"], 84, 0, 100) / 100;
        const drive = readNumParam(st.params, ["drive", "tapeDrive"], 40, 0, 100) / 100;
        setSmooth(bp.frequency, freq, now, imm);
        setSmooth(bp.Q, readNumParam(st.params, ["q"], 2.2, 0.5, 10), now, imm);
        setSmooth(presence.frequency, Math.min(8000, freq * 1.25), now, imm);
        setSmooth(preDrive.gain, 1 + drive * 1.9, now, imm);
        setSmooth(dryPath.gain, 1 - mix * 0.94, now, imm);
        setSmooth(wetPath.gain, mix * 1.05, now, imm);
      });
    }

    case "saturator": {
      const { dryPath, wetPath } = makeDryWetBus(ctx, input, bypassWet, nodes);
      const preGain = ctx.createGain();
      const shaper = ctx.createWaveShaper();
      shaper.curve = curves.tapeCurve;
      shaper.oversample = "4x";
      // Post-shaper 18Hz DC blocker removes asymmetric even-harmonic DC offset before downstream compressors!
      const dcBlock = ctx.createBiquadFilter();
      dcBlock.type = "highpass";
      dcBlock.frequency.value = 18;
      dcBlock.Q.value = Math.SQRT1_2;
      const toneLP = ctx.createBiquadFilter();
      toneLP.type = "lowpass";
      toneLP.Q.value = 0.65;

      input.connect(preGain);
      preGain.connect(shaper);
      shaper.connect(dcBlock);
      dcBlock.connect(toneLP);
      toneLP.connect(wetPath);
      nodes.push(preGain, shaper, dcBlock, toneLP);

      return makeRuntime((st, now, imm) => {
        setBypassMix(st.bypassed, now, imm);
        const drive = readNumParam(st.params, ["drive", "tapeDrive"], 50, 0, 100) / 100;
        const mix = readNumParam(st.params, ["mix"], Math.min(100, drive * 105), 0, 100) / 100;
        const tone = readNumParam(st.params, ["tone", "freq"], 17200 - drive * 9500, 1200, maxFreq);
        setSmooth(dryPath.gain, 1 - mix * 0.86, now, imm);
        setSmooth(preGain.gain, 1 + drive * 3.4, now, imm);
        setSmooth(wetPath.gain, mix * (0.86 - drive * 0.24), now, imm);
        setSmooth(toneLP.frequency, tone, now, imm);
      });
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
      nodes.push(comp, makeup);

      return makeRuntime(
        (st, now, imm) => {
          setBypassMix(st.bypassed, now, imm);
          setSmooth(
            comp.threshold,
            readNumParam(st.params, ["threshold", "compThreshold"], -20, -48, 0),
            now,
            imm,
          );
          setSmooth(
            comp.ratio,
            readNumParam(st.params, ["ratio", "compRatio"], 3.8, 1, 16),
            now,
            imm,
          );
          setSmooth(
            makeup.gain,
            dbToLinear(readNumParam(st.params, ["makeup", "gain"], 0, -12, 15)),
            now,
            imm,
          );
        },
        () => Math.max(0, -(comp.reduction || 0)),
      );
    }

    case "delay": {
      const { dryPath, wetPath } = makeDryWetBus(ctx, input, bypassWet, nodes);
      const delayNode = ctx.createDelay(2.0);
      const fbGain = ctx.createGain();
      const dampLP = ctx.createBiquadFilter();
      dampLP.type = "lowpass";
      dampLP.Q.value = 0.65;

      input.connect(delayNode);
      delayNode.connect(dampLP);
      dampLP.connect(fbGain);
      fbGain.connect(delayNode);
      dampLP.connect(wetPath);
      nodes.push(delayNode, fbGain, dampLP);

      return makeRuntime((st, now, imm) => {
        setBypassMix(st.bypassed, now, imm);
        const timeMs = readNumParam(st.params, ["time", "delayMs"], 140, 10, 1400);
        const fb = readNumParam(st.params, ["feedback"], 38, 0, 82) / 100;
        const damp = readNumParam(st.params, ["damp", "tone"], 3600, 450, 14000);
        const mix = readNumParam(st.params, ["mix"], 34, 0, 100) / 100;
        setSmooth(delayNode.delayTime, timeMs / 1000, now, imm, 0.025);
        setSmooth(fbGain.gain, st.bypassed ? 0 : fb, now, imm, 0.02);
        setSmooth(dampLP.frequency, damp, now, imm);
        setSmooth(dryPath.gain, 1 - mix * 0.45, now, imm);
        setSmooth(wetPath.gain, mix * 0.72, now, imm);
      });
    }

    case "reverb": {
      // Clickless dual-convolver stereo hall/plate reverb: crossfades cleanly when Decay changes
      const { dryPath, wetPath } = makeDryWetBus(ctx, input, bypassWet, nodes);
      const predelayNode = ctx.createDelay(0.25);
      const convA = ctx.createConvolver();
      const convB = ctx.createConvolver();
      const gainA = ctx.createGain();
      const gainB = ctx.createGain();
      gainA.gain.value = 1;
      gainB.gain.value = 0;

      const tailHP = ctx.createBiquadFilter();
      tailHP.type = "highpass";
      tailHP.frequency.value = 110;
      const dampLP = ctx.createBiquadFilter();
      dampLP.type = "lowpass";
      dampLP.Q.value = 0.6;

      const initDecay = readReverbDecaySec(spec.params);
      let lastQuant = Math.round(initDecay * 4);
      let activeSlot: "A" | "B" = "A";
      const initIr = getStereoReverbIR(ctx, initDecay);
      convA.buffer = initIr;
      convB.buffer = initIr;

      input.connect(predelayNode);
      predelayNode.connect(convA);
      predelayNode.connect(convB);
      convA.connect(gainA);
      convB.connect(gainB);
      gainA.connect(tailHP);
      gainB.connect(tailHP);
      tailHP.connect(dampLP);
      dampLP.connect(wetPath);
      nodes.push(predelayNode, convA, convB, gainA, gainB, tailHP, dampLP);

      return makeRuntime((st, now, imm) => {
        setBypassMix(st.bypassed, now, imm);
        const decaySec = readReverbDecaySec(st.params);
        const quant = Math.round(decaySec * 4);
        if (quant !== lastQuant) {
          lastQuant = quant;
          const nextIr = getStereoReverbIR(ctx, decaySec);
          if (activeSlot === "A") {
            convB.buffer = nextIr;
            activeSlot = "B";
            setSmooth(gainA.gain, 0, now, imm, 0.035);
            setSmooth(gainB.gain, 1, now, imm, 0.035);
          } else {
            convA.buffer = nextIr;
            activeSlot = "A";
            setSmooth(gainA.gain, 1, now, imm, 0.035);
            setSmooth(gainB.gain, 0, now, imm, 0.035);
          }
        }
        const mix = readNumParam(st.params, ["mix"], 36, 0, 100) / 100;
        setSmooth(
          predelayNode.delayTime,
          readNumParam(st.params, ["predelay", "preDelay"], 18, 0, 160) / 1000,
          now,
          imm,
          0.02,
        );
        setSmooth(
          dampLP.frequency,
          readNumParam(st.params, ["damp", "tone"], 4600, 1000, 12500),
          now,
          imm,
        );
        // Unity-balanced wet/dry headroom so stacking hall reverb never boosts bus loudness +6dB
        setSmooth(dryPath.gain, 1 - mix * 0.5, now, imm);
        setSmooth(wetPath.gain, mix * 0.82, now, imm);
      });
    }

    case "chorus": {
      // True stereo 90° quadrature-LFO BBD chorus preserving BOTH left and right stereo input channels
      const { dryPath, wetPath } = makeDryWetBus(ctx, input, bypassWet, nodes);
      const splitter = ctx.createChannelSplitter(2);
      const merger = ctx.createChannelMerger(2);
      const delayL = ctx.createDelay(0.12);
      const delayR = ctx.createDelay(0.12);
      delayL.delayTime.value = 0.016;
      delayR.delayTime.value = 0.021;

      const lfoSin = ctx.createOscillator();
      const lfoCos = ctx.createOscillator();
      if (
        typeof ctx.createPeriodicWave === "function" &&
        typeof lfoCos.setPeriodicWave === "function"
      ) {
        // Cosine wave (real[1] = 1) vs Sine wave (imag[1] = 1) => exact 90° quadrature phase shift!
        lfoSin.setPeriodicWave(
          ctx.createPeriodicWave(new Float32Array([0, 0]), new Float32Array([0, 1])),
        );
        lfoCos.setPeriodicWave(
          ctx.createPeriodicWave(new Float32Array([0, 1]), new Float32Array([0, 0])),
        );
      } else {
        lfoSin.type = "sine";
        lfoCos.type = "sine";
      }

      const depthL = ctx.createGain();
      const depthR = ctx.createGain();
      const toneLP = ctx.createBiquadFilter();
      toneLP.type = "lowpass";
      toneLP.Q.value = 0.65;

      input.connect(splitter);
      splitter.connect(delayL, 0);
      splitter.connect(delayR, 1);
      lfoSin.connect(depthL);
      lfoCos.connect(depthR);
      depthL.connect(delayL.delayTime);
      depthR.connect(delayR.delayTime);
      delayL.connect(merger, 0, 0);
      delayR.connect(merger, 0, 1);
      merger.connect(toneLP);
      toneLP.connect(wetPath);

      lfoSin.start(0);
      lfoCos.start(0);
      sources.push(lfoSin, lfoCos);
      nodes.push(splitter, merger, delayL, delayR, depthL, depthR, toneLP);

      return makeRuntime((st, now, imm) => {
        setBypassMix(st.bypassed, now, imm);
        const rate = readNumParam(st.params, ["rate", "freq", "speed"], 1.2, 0.1, 6.0);
        const depth = readNumParam(st.params, ["depth", "width"], 55, 0, 100) / 100;
        const tone = readNumParam(st.params, ["tone", "damp"], 7600, 1500, 14000);
        const mix = readNumParam(st.params, ["mix"], 48, 0, 100) / 100;
        const swingSec = 0.0005 + depth * 0.0055;
        setSmooth(lfoSin.frequency, rate, now, imm, 0.025);
        setSmooth(lfoCos.frequency, rate, now, imm, 0.025);
        setSmooth(depthL.gain, swingSec, now, imm, 0.025);
        setSmooth(depthR.gain, swingSec, now, imm, 0.025);
        setSmooth(toneLP.frequency, tone, now, imm);
        setSmooth(dryPath.gain, 1 - mix * 0.46, now, imm);
        setSmooth(wetPath.gain, mix * 0.68, now, imm);
      });
    }

    case "phaser": {
      // Classic 4-stage cascading analog allpass phaser (EHX Small Stone / French-Touch swirl)
      const { dryPath, wetPath } = makeDryWetBus(ctx, input, bypassWet, nodes);
      const sumIn = ctx.createGain();
      const baseFreqs = [390, 720, 1340, 2460] as const;
      const allpasses = baseFreqs.map((f) => {
        const ap = ctx.createBiquadFilter();
        ap.type = "allpass";
        ap.frequency.value = f;
        ap.Q.value = 1.15;
        return ap;
      });
      const fbGain = ctx.createGain();
      fbGain.gain.value = 0.52;

      const lfo = ctx.createOscillator();
      lfo.type = "sine";
      const depthGains = baseFreqs.map(() => ctx.createGain());

      input.connect(sumIn);
      const firstAp = allpasses[0];
      const lastAp = allpasses[allpasses.length - 1];
      if (firstAp && lastAp) {
        sumIn.connect(firstAp);
        for (let i = 0; i < allpasses.length - 1; i++) {
          const a = allpasses[i];
          const b = allpasses[i + 1];
          if (a && b) a.connect(b);
        }
        lastAp.connect(fbGain);
        fbGain.connect(sumIn);
        lastAp.connect(wetPath);
      }
      for (let i = 0; i < allpasses.length; i++) {
        const dg = depthGains[i];
        const ap = allpasses[i];
        if (dg && ap) {
          lfo.connect(dg);
          dg.connect(ap.frequency);
        }
      }

      lfo.start(0);
      sources.push(lfo);
      nodes.push(sumIn, fbGain, ...allpasses, ...depthGains);

      return makeRuntime((st, now, imm) => {
        setBypassMix(st.bypassed, now, imm);
        const rate = readNumParam(st.params, ["rate", "freq", "speed"], 0.45, 0.06, 6.0);
        const depth = readNumParam(st.params, ["depth", "width"], 72, 0, 100) / 100;
        const fb = readNumParam(st.params, ["feedback", "resonance"], 58, 0, 82) / 100;
        const mix = readNumParam(st.params, ["mix"], 62, 0, 100) / 100;
        setSmooth(lfo.frequency, rate, now, imm, 0.03);
        setSmooth(fbGain.gain, st.bypassed ? 0 : fb * 0.78, now, imm, 0.025);
        for (let i = 0; i < allpasses.length; i++) {
          const ap = allpasses[i];
          const dg = depthGains[i];
          const base = baseFreqs[i] ?? 720;
          if (ap && dg) {
            setSmooth(ap.frequency, base, now, imm, 0.025);
            setSmooth(ap.Q, 0.85 + fb * 1.45, now, imm, 0.025);
            setSmooth(dg.gain, base * 0.62 * depth, now, imm, 0.025);
          }
        }
        // Keep dry + phase-shifted wet blended so deep allpass cancellation notches stay vivid at 100% mix
        setSmooth(dryPath.gain, 1 - mix * 0.48, now, imm);
        setSmooth(wetPath.gain, mix * 0.56, now, imm);
      });
    }

    case "tremolo": {
      // Dual-mode stereo modulator: stereo=0% => French-Touch sidechain pump; stereo=100% => 180° psychedelic autopan
      const { dryPath, wetPath } = makeDryWetBus(ctx, input, bypassWet, nodes);
      const splitter = ctx.createChannelSplitter(2);
      const merger = ctx.createChannelMerger(2);
      const gainL = ctx.createGain();
      const gainR = ctx.createGain();
      const lfo = ctx.createOscillator();
      lfo.type = "sine";
      const lfoDepthL = ctx.createGain();
      const lfoDepthR = ctx.createGain();

      input.connect(splitter);
      splitter.connect(gainL, 0);
      splitter.connect(gainR, 1);
      lfo.connect(lfoDepthL);
      lfo.connect(lfoDepthR);
      lfoDepthL.connect(gainL.gain);
      lfoDepthR.connect(gainR.gain);
      gainL.connect(merger, 0, 0);
      gainR.connect(merger, 0, 1);
      merger.connect(wetPath);

      lfo.start(0);
      sources.push(lfo);
      nodes.push(splitter, merger, gainL, gainR, lfoDepthL, lfoDepthR);

      return makeRuntime((st, now, imm) => {
        setBypassMix(st.bypassed, now, imm);
        const rate = readNumParam(st.params, ["rate", "freq", "speed"], 2.0, 0.25, 12.0);
        const depth = readNumParam(st.params, ["depth"], 58, 0, 100) / 100;
        const stereo = readNumParam(st.params, ["stereo", "width"], 50, 0, 100) / 100;
        const mix = readNumParam(st.params, ["mix"], 75, 0, 100) / 100;
        const swing = depth * 0.44;
        const center = 1 - swing;
        setSmooth(lfo.frequency, rate, now, imm, 0.025);
        setSmooth(gainL.gain, center, now, imm, 0.02);
        setSmooth(gainR.gain, center, now, imm, 0.02);
        setSmooth(lfoDepthL.gain, swing, now, imm, 0.025);
        setSmooth(lfoDepthR.gain, swing * (1 - 2 * stereo), now, imm, 0.025);
        setSmooth(dryPath.gain, 1 - mix, now, imm);
        setSmooth(wetPath.gain, mix, now, imm);
      });
    }

    case "lofi": {
      const { dryPath, wetPath } = makeDryWetBus(ctx, input, bypassWet, nodes);
      const preGain = ctx.createGain();
      const shaper = ctx.createWaveShaper();
      shaper.curve = curves.tapeCurve;
      shaper.oversample = "2x";
      const dcBlock = ctx.createBiquadFilter();
      dcBlock.type = "highpass";
      dcBlock.frequency.value = 18;
      dcBlock.Q.value = Math.SQRT1_2;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.Q.value = 0.75;
      const crackleGain = ctx.createGain();
      crackleGain.gain.value = 0;

      input.connect(preGain);
      preGain.connect(shaper);
      shaper.connect(dcBlock);
      dcBlock.connect(lp);
      lp.connect(wetPath);
      crackleGain.connect(bypassWet);

      if (crackleBuffer) {
        const cSrc = ctx.createBufferSource();
        cSrc.buffer = crackleBuffer;
        cSrc.loop = true;
        cSrc.connect(crackleGain);
        cSrc.start(0);
        sources.push(cSrc);
      }
      nodes.push(preGain, shaper, dcBlock, lp, crackleGain);

      return makeRuntime((st, now, imm, isPlaying) => {
        setBypassMix(st.bypassed, now, imm);
        const drive = readNumParam(st.params, ["drive", "tapeDrive"], 58, 0, 100) / 100;
        const tone = readNumParam(st.params, ["tone", "freq"], 3800, 900, 14000);
        const mix = readNumParam(st.params, ["mix", "radioMix"], 78, 0, 100) / 100;
        const crackle = readBool(st.params, ["crackle", "lofiCrackle"], true);
        setSmooth(preGain.gain, 1 + drive * 2.3, now, imm);
        setSmooth(lp.frequency, tone, now, imm);
        setSmooth(dryPath.gain, 1 - mix * 0.8, now, imm);
        setSmooth(wetPath.gain, mix * 0.82, now, imm);
        setSmooth(crackleGain.gain, !st.bypassed && crackle && isPlaying ? 0.1 : 0, now, imm);
      });
    }

    case "gain": {
      const gainNode = ctx.createGain();
      const safety = ctx.createWaveShaper();
      safety.curve = curves.safetyCurve;
      safety.oversample = "2x";
      input.connect(gainNode);
      gainNode.connect(safety);
      safety.connect(bypassWet);
      nodes.push(gainNode, safety);

      return makeRuntime((st, now, imm) => {
        setBypassMix(st.bypassed, now, imm);
        setSmooth(
          gainNode.gain,
          dbToLinear(readNumParam(st.params, ["gain", "outputGain", "makeup"], 0, -18, 15)),
          now,
          imm,
        );
      });
    }

    default:
      return assertNever(spec.stageType);
  }
}

function instantiateCompiledChain(
  ctx: BaseAudioContext,
  graph: CompiledGraphSpec,
  curves: Curves,
  crackleBuffer: AudioBuffer | null,
): CompiledChainRuntime {
  const chainInput = ctx.createGain();
  const chainOutput = ctx.createGain();
  const stages = graph.stages.map((st) => instantiateStage(ctx, st, curves, crackleBuffer));

  const first = stages[0];
  const last = stages[stages.length - 1];
  if (!first || !last) {
    chainInput.connect(chainOutput);
  } else {
    chainInput.connect(first.input);
    for (let i = 0; i < stages.length - 1; i++) {
      const a = stages[i];
      const b = stages[i + 1];
      if (a && b) a.output.connect(b.input);
    }
    last.output.connect(chainOutput);
  }

  return {
    signature: graph.topologySignature,
    input: chainInput,
    output: chainOutput,
    stages,
    instantiatedNodeCount: 2 + stages.reduce((sum, s) => sum + s.instantiatedNodeCount, 0),
    update: (nextGraph, now, imm, isPlaying) => {
      for (let i = 0; i < stages.length && i < nextGraph.stages.length; i++) {
        const rt = stages[i];
        const st = nextGraph.stages[i];
        if (rt && st) rt.update(st, now, imm, isPlaying);
      }
    },
    getTotalGainReductionDb: () =>
      stages.reduce((max, s) => Math.max(max, s.getGainReductionDb?.() ?? 0), 0),
    getStageGainReductionMap: () => {
      const map: Record<string, number> = {};
      for (const s of stages) {
        if (s.getGainReductionDb) map[s.id] = s.getGainReductionDb();
      }
      return map;
    },
    dispose: () => {
      try {
        chainInput.disconnect();
        chainOutput.disconnect();
      } catch {
        // ignore
      }
      for (const s of stages) s.dispose();
    },
  };
}

function buildPermanentShell(
  ctx: BaseAudioContext,
  safetyCurve: Float32Array<ArrayBuffer>,
): PermanentShell {
  const input = ctx.createGain();
  const dryGain = ctx.createGain();
  const wetGain = ctx.createGain();
  dryGain.gain.value = 0;
  wetGain.gain.value = 1;

  const makeAnalyser = () => {
    const a = ctx.createAnalyser();
    a.fftSize = 2048;
    a.smoothingTimeConstant = 0.78;
    a.minDecibels = -88;
    a.maxDecibels = -6;
    return a;
  };
  const preAnalyser = makeAnalyser();
  const postAnalyser = makeAnalyser();
  const postBus = ctx.createGain();

  // Master DC blocker (15Hz HPF) before limiter so asymmetric FX never bias limiter detection
  const dcBlocker = ctx.createBiquadFilter();
  dcBlocker.type = "highpass";
  dcBlocker.frequency.value = 15;
  dcBlocker.Q.value = Math.SQRT1_2;

  // Transparent brickwall safety limiter + 2x-oversampled C2 soft cushion so stacked AI FX never clip
  const ceilingLimiter = ctx.createDynamicsCompressor();
  ceilingLimiter.threshold.value = -4.5;
  ceilingLimiter.knee.value = 4.0;
  ceilingLimiter.ratio.value = 16;
  ceilingLimiter.attack.value = 0.003;
  ceilingLimiter.release.value = 0.09;

  const ceilingShaper = ctx.createWaveShaper();
  ceilingShaper.curve = safetyCurve;
  ceilingShaper.oversample = "2x";

  const masterGain = ctx.createGain();
  masterGain.gain.value = 0.76;

  input.connect(preAnalyser);
  input.connect(dryGain);
  dryGain.connect(postBus);
  wetGain.connect(postBus);
  postBus.connect(dcBlocker);
  dcBlocker.connect(ceilingLimiter);
  ceilingLimiter.connect(ceilingShaper);
  ceilingShaper.connect(postAnalyser);
  postAnalyser.connect(masterGain);
  masterGain.connect(ctx.destination);

  return {
    input,
    dryGain,
    wetGain,
    postBus,
    dcBlocker,
    preAnalyser,
    postAnalyser,
    ceilingLimiter,
    ceilingShaper,
    masterGain,
  };
}

function encodeWav16(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const blockAlign = numChannels * 2;
  const dataSize = numFrames * blockAlign;
  const ab = new ArrayBuffer(44 + dataSize);
  const view = new DataView(ab);
  const writeStr = (off: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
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

  const channels = Array.from({ length: numChannels }, (_, c) => buffer.getChannelData(c));
  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let c = 0; c < numChannels; c++) {
      const sample = Math.max(-1, Math.min(1, channels[c]?.[i] ?? 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([ab], { type: "audio/wav" });
}

function computeWaveformPeaks(buffer: AudioBuffer, bars = 128): number[] {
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
      const v = (Math.abs(ch0[i] ?? 0) + Math.abs(ch1[i] ?? 0)) * 0.5;
      sumSq += v * v;
      if (v > peak) peak = v;
      count += 1;
    }
    const energy = Math.sqrt(sumSq / Math.max(1, count)) * 0.8 + peak * 0.2;
    energies.push(energy);
    if (energy > maxEnergy) maxEnergy = energy;
  }
  return energies.map((e) => Math.max(0.08, Math.min(1, (e / maxEnergy) ** 0.92)));
}

/** Computes a real 64-band log-spaced spectral snapshot (35Hz–16kHz) directly from the loaded AudioBuffer. */
function computeStandbySpectrumDb(buffer: AudioBuffer): Float32Array {
  const out = new Float32Array(STANDBY_BANDS).fill(-72);
  const ch = buffer.getChannelData(0);
  const sr = buffer.sampleRate;
  if (ch.length < 512) return out;

  // Sample 5 evenly-spaced 2048-sample windows across the clip and take RMS energy per band
  const winLen = Math.min(2048, ch.length);
  const winCount = Math.min(5, Math.max(1, Math.floor(ch.length / winLen)));
  const logMin = Math.log10(STANDBY_MIN_HZ);
  const logMax = Math.log10(STANDBY_MAX_HZ);

  // Precompute Hann window
  const hann = new Float32Array(winLen);
  for (let i = 0; i < winLen; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (winLen - 1)));
  }

  for (let b = 0; b < STANDBY_BANDS; b++) {
    const freq = 10 ** (logMin + (b / (STANDBY_BANDS - 1)) * (logMax - logMin));
    const omega = (2 * Math.PI * freq) / sr;
    const coeff = 2 * Math.cos(omega);
    let maxMag = 1e-6;

    for (let w = 0; w < winCount; w++) {
      const start = Math.floor(((w + 0.5) / winCount) * (ch.length - winLen));
      let q1 = 0;
      let q2 = 0;
      for (let i = 0; i < winLen; i++) {
        const q0 = coeff * q1 - q2 + (ch[start + i] ?? 0) * (hann[i] ?? 1);
        q2 = q1;
        q1 = q0;
      }
      const power = q1 * q1 + q2 * q2 - q1 * q2 * coeff;
      const mag = Math.sqrt(Math.max(0, power)) / (winLen * 0.25);
      if (mag > maxMag) maxMag = mag;
    }

    // Calibrate gently toward WebAudio AnalyserNode visual range (-70..-10 dB)
    const tilt = 2.5 * Math.log2(Math.max(50, freq) / 220);
    out[b] = clamp(20 * Math.log10(maxMag) + 8 + tilt, -70, -10);
  }
  return out;
}

function computeRmsDb(timeDomain: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < timeDomain.length; i++) {
    const v = timeDomain[i] ?? 0;
    sum += v * v;
  }
  const rms = Math.sqrt(sum / Math.max(1, timeDomain.length));
  return rms < 1e-5 ? -60 : clamp(20 * Math.log10(rms), -60, 0);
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
    const val = fft[b] ?? -84;
    if (val > peak) peak = val;
  }
  return clamp(peak + 10, -72, 0);
}

export class DspEngine {
  private ctx: AudioContext | null = null;
  private shell: PermanentShell | null = null;
  private activeChain: CompiledChainRuntime | null = null;
  private sourceNode: AudioBufferSourceNode | null = null;
  private crackleBuffer: AudioBuffer | null = null;
  private currentBuffer: AudioBuffer | null = null;
  private clipCache = new Map<string, AudioBuffer>();
  private grooveCache = new Map<string, AudioBuffer>();
  private readonly contextFactory?: () => AudioContext | null;

  private curves: Curves = {
    tapeCurve: makeCurve(4096, (x) => Math.tanh(x * 2.4 + 0.08 * x * x) / Math.tanh(2.4)),
    radioCurve: makeCurve(2048, (x) => Math.tanh(x * 3.8) * 0.92),
    // Exact C2-smooth knee at x0=0.85, ceiling=1.0 (h=0.15 => 1/h = 6.6667 => exact f'(0.85)=1.0, f''(0.85)=0!)
    safetyCurve: makeCurve(2048, (x) =>
      Math.abs(x) <= 0.85
        ? x
        : Math.sign(x) * (0.85 + 0.15 * Math.tanh((Math.abs(x) - 0.85) / 0.15)),
    ),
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
  private waveformPeaks: number[] = [];
  private standbySpectrumDb: Float32Array = new Float32Array(STANDBY_BANDS).fill(-68);
  private preFft = new Float32Array(1024).fill(-88);
  private postFft = new Float32Array(1024).fill(-88);
  private preTime = new Float32Array(1024);
  private postTime = new Float32Array(1024);

  constructor(contextFactory?: () => AudioContext | null) {
    this.contextFactory = contextFactory;
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    try {
      if (this.contextFactory) {
        const created = this.contextFactory();
        if (!created) return null;
        this.ctx = created;
      } else {
        if (typeof window === "undefined") return null;
        const Ctor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return null;
        this.ctx = new Ctor();
      }
      this.shell = buildPermanentShell(this.ctx, this.curves.safetyCurve);
      this.crackleBuffer = createVinylCrackleBuffer(this.ctx);
      // Warm up bundled 80 KB CC0/PD studio drum samples asynchronously on first browser AudioContext
      void preloadDrumSamples(this.ctx);
      this.setBypass(this.rawBypass);
      if (this.compiledGraph.stages.length > 0) {
        this.mountGraph(this.compiledGraph, true);
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  public getInstantiatedNodeCount(): number {
    return this.activeChain?.instantiatedNodeCount ?? 0;
  }

  public getStandbySpectrumDb(): Float32Array {
    return this.standbySpectrumDb;
  }

  public getCurrentBuffer(): AudioBuffer | null {
    return this.currentBuffer;
  }

  public getDuration(): number {
    return this.currentBuffer?.duration ?? 8.0;
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  /** Syncs WebAudio graph; holds active chain alive when streaming partial New Rack chunks. */
  public syncGraph(graph: CompiledGraphSpec, isStreaming = false): void {
    if (graph.stages.length === 0) {
      if (isStreaming && this.activeChain) return;
      this.compiledGraph = graph;
      if (this.activeChain) {
        this.activeChain.dispose();
        this.activeChain = null;
      }
      return;
    }

    this.compiledGraph = graph;
    if (!this.ensureContext() || !this.ctx || !this.shell) return;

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
      prevChain?.dispose();
      return;
    }

    const fadeSec = 0.02;
    nextChain.output.gain.cancelScheduledValues(now);
    nextChain.output.gain.setValueAtTime(0.0001, now);
    nextChain.output.gain.linearRampToValueAtTime(1, now + fadeSec);
    prevChain.output.gain.cancelScheduledValues(now);
    prevChain.output.gain.setValueAtTime(prevChain.output.gain.value, now);
    prevChain.output.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
    globalThis.setTimeout(() => prevChain.dispose(), 65);
  }

  public loadDemoClip(clipId: DemoClipId): {
    duration: number;
    peaks: number[];
    buffer: AudioBuffer | null;
  } {
    const ctx = this.ensureContext();
    if (!ctx) return { duration: 8.0, peaks: new Array(128).fill(0.35), buffer: null };
    let buffer = this.clipCache.get(clipId);
    if (!buffer) {
      buffer = synthesizeDemoClip(ctx, clipId);
      this.clipCache.set(clipId, buffer);
    }
    this.setBuffer(buffer, this.isPlaying);

    // Lazily upgrade Groove-based iconic song samples with real FluidR3_GM + CC0/PD drums on first click!
    const sampleHints: Partial<Record<DemoClipId, [string, string]>> = {
      "bohemian-rhapsody": ["piano", "none"],
      "billie-jean": ["synth", "funk"],
      "hotel-california": ["piano", "none"],
      copacabana: ["brass", "disco"],
      "nu-disco-psych": ["guitar", "disco"],
    };
    const hint = sampleHints[clipId];
    if (hint) {
      const prevBuf = buffer;
      void preloadGrooveSamples(ctx, hint[0], hint[1]).then((loadedNew) => {
        if (!loadedNew || this.ctx !== ctx) return;
        const upgraded = synthesizeDemoClip(ctx, clipId);
        this.clipCache.set(clipId, upgraded);
        if (this.currentBuffer === prevBuf) {
          this.setBuffer(upgraded, this.isPlaying);
        }
      });
    }

    return { duration: buffer.duration, peaks: this.waveformPeaks, buffer };
  }

  public async loadDemoClipFromUrl(
    clipId: DemoClipId,
    url: string,
  ): Promise<{ duration: number; peaks: number[]; buffer: AudioBuffer } | null> {
    const ctx = this.ensureContext();
    if (!ctx || typeof fetch === "undefined") return null;
    const realKey = `${clipId}:real`;
    const cached = this.clipCache.get(realKey);
    if (cached) {
      this.setBuffer(cached, this.isPlaying);
      return { duration: cached.duration, peaks: this.waveformPeaks, buffer: cached };
    }
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const decoded = await ctx.decodeAudioData((await res.arrayBuffer()).slice(0));
      this.clipCache.set(realKey, decoded);
      this.clipCache.set(clipId, decoded);
      this.setBuffer(decoded, this.isPlaying);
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
    if (!ctx) return { duration: 8.0, peaks: new Array(128).fill(0.4), buffer: null };
    let buffer = this.grooveCache.get(spec.signature);
    if (!buffer) {
      buffer = synthesizeGrooveBuffer(ctx, spec);
      if (this.grooveCache.size >= 12) {
        const first = this.grooveCache.keys().next().value;
        if (first) this.grooveCache.delete(first);
      }
      this.grooveCache.set(spec.signature, buffer);
    }
    this.setBuffer(buffer, this.isPlaying || autoPlay);

    // Lazily upgrade generated Groove tracks with real CC0/PD drums + sparse FluidR3_GM studio samples!
    const prevBuf = buffer;
    void preloadGrooveSamples(ctx, spec.instrument, spec.drumStyle).then((loadedNew) => {
      if (!loadedNew || this.ctx !== ctx) return;
      const upgraded = synthesizeGrooveBuffer(ctx, spec);
      this.grooveCache.set(spec.signature, upgraded);
      if (this.currentBuffer === prevBuf) {
        this.setBuffer(upgraded, this.isPlaying);
      }
    });

    return { duration: buffer.duration, peaks: this.waveformPeaks, buffer };
  }

  public async loadAudioBlob(
    blob: Blob,
    name: string,
  ): Promise<{
    name: string;
    duration: number;
    peaks: number[];
    buffer: AudioBuffer;
    trimmed: boolean;
  }> {
    const ctx = this.ensureContext();
    if (!ctx) throw new Error("WebAudio AudioContext unavailable in this browser.");
    const decoded = await ctx.decodeAudioData((await blob.arrayBuffer()).slice(0));
    let finalBuffer = decoded;
    let trimmed = false;

    if (decoded.duration > MAX_UPLOAD_SEC) {
      trimmed = true;
      const maxFrames = Math.floor(MAX_UPLOAD_SEC * decoded.sampleRate);
      const channels = Math.min(2, decoded.numberOfChannels);
      const sliced = ctx.createBuffer(channels, maxFrames, decoded.sampleRate);
      const fadeLen = Math.min(Math.floor(decoded.sampleRate * 0.06), Math.floor(maxFrames / 10));
      for (let c = 0; c < channels; c++) {
        const src = decoded.getChannelData(c).subarray(0, maxFrames);
        const dst = sliced.getChannelData(c);
        dst.set(src);
        for (let i = 0; i < fadeLen; i++) {
          const tail = maxFrames - 1 - i;
          dst[tail] = (dst[tail] ?? 0) * (i / fadeLen);
        }
      }
      finalBuffer = sliced;
    }

    this.setBuffer(finalBuffer, this.isPlaying);
    return {
      name,
      duration: finalBuffer.duration,
      peaks: this.waveformPeaks,
      buffer: finalBuffer,
      trimmed,
    };
  }

  public restoreAudioBuffer(buffer: AudioBuffer): { duration: number; peaks: number[] } {
    this.setBuffer(buffer, this.isPlaying);
    return { duration: buffer.duration, peaks: this.waveformPeaks };
  }

  private setBuffer(buffer: AudioBuffer, resumePlayback: boolean): void {
    this.stopSourceOnly();
    this.currentBuffer = buffer;
    this.playOffsetSec = 0;
    this.waveformPeaks = computeWaveformPeaks(buffer, 128);
    this.standbySpectrumDb = computeStandbySpectrumDb(buffer);
    if (resumePlayback) void this.startSourceAt(0);
  }

  public async play(): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx || !this.currentBuffer) return;
    if (ctx.state === "suspended") await ctx.resume();
    if (!this.isPlaying) await this.startSourceAt(this.playOffsetSec);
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
    const clamped = clamp(timeSec, 0, Math.max(0, this.getDuration() - 0.01));
    this.playOffsetSec = clamped;
    if (this.isPlaying) {
      this.stopSourceOnly();
      void this.startSourceAt(clamped);
    }
  }

  private async startSourceAt(offsetSec: number): Promise<void> {
    if (!this.ctx || !this.shell || !this.currentBuffer) return;
    if (this.ctx.state === "suspended") await this.ctx.resume();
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
    this.isPlaying = true;
    this.activeChain?.update(this.compiledGraph, this.ctx.currentTime, false, true);
  }

  private stopSourceOnly(): void {
    if (!this.sourceNode) return;
    try {
      this.sourceNode.stop();
      this.sourceNode.disconnect();
    } catch {
      // ignore
    }
    this.sourceNode = null;
  }

  public setBypass(rawBypass: boolean): void {
    this.rawBypass = rawBypass;
    if (!this.ctx || !this.shell) return;
    const now = this.ctx.currentTime;
    this.shell.dryGain.gain.cancelScheduledValues(now);
    this.shell.wetGain.gain.cancelScheduledValues(now);
    this.shell.dryGain.gain.setValueAtTime(this.shell.dryGain.gain.value, now);
    this.shell.wetGain.gain.setValueAtTime(this.shell.wetGain.gain.value, now);
    this.shell.dryGain.gain.linearRampToValueAtTime(rawBypass ? 1 : 0, now + 0.02);
    this.shell.wetGain.gain.linearRampToValueAtTime(rawBypass ? 0 : 1, now + 0.02);
  }

  public getCurrentTime(): number {
    const dur = this.getDuration();
    if (!this.isPlaying || !this.ctx || dur <= 0) return this.playOffsetSec % Math.max(0.01, dur);
    return (this.playOffsetSec + Math.max(0, this.ctx.currentTime - this.playStartedCtxTime)) % dur;
  }

  public getTelemetry(): DspTelemetry {
    const duration = this.getDuration();
    const currentTime = this.getCurrentTime();
    const progress = duration > 0 ? currentTime / duration : 0;

    if (!this.ctx || !this.shell || !this.isPlaying) {
      this.preFft.fill(-88);
      this.postFft.fill(-88);
      this.preTime.fill(0);
      this.postTime.fill(0);
      return {
        isPlaying: false,
        rawBypass: this.rawBypass,
        currentTime,
        duration,
        progress,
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
        preTime: this.preTime,
        postTime: this.postTime,
        stageGrDb: {},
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
    const preHumDb = measureBandPeakDb(this.preFft, sr, fftSize, 48, 74);
    const postHumDb = measureBandPeakDb(this.postFft, sr, fftSize, 48, 74);
    const preMudDb = measureBandPeakDb(this.preFft, sr, fftSize, 150, 225);
    const postMudDb = measureBandPeakDb(this.postFft, sr, fftSize, 150, 225);
    const prePresDb = measureBandPeakDb(this.preFft, sr, fftSize, 2000, 4800);
    const postPresDb = measureBandPeakDb(this.postFft, sr, fftSize, 2000, 4800);

    return {
      isPlaying: true,
      rawBypass: this.rawBypass,
      currentTime,
      duration,
      progress,
      inputDb: computeRmsDb(this.preTime),
      outputDb: computeRmsDb(this.postTime),
      gainReductionDb: this.rawBypass ? 0 : (this.activeChain?.getTotalGainReductionDb() ?? 0),
      humDb: clamp(postHumDb, -60, 0),
      preHumDb,
      postHumDb,
      preMudDb,
      postMudDb,
      preClarityDb: prePresDb - preMudDb,
      postClarityDb: postPresDb - postMudDb,
      preFft: this.preFft,
      postFft: this.postFft,
      preTime: this.preTime,
      postTime: this.postTime,
      stageGrDb: this.rawBypass ? {} : (this.activeChain?.getStageGainReductionMap() ?? {}),
      sampleRate: sr,
      activeStageCount: this.compiledGraph.stages.length,
      activeNodeCount: this.getInstantiatedNodeCount(),
    };
  }

  public async exportProcessedWav(): Promise<Blob> {
    if (!this.currentBuffer) throw new Error("No audio clip loaded.");
    const offline = new OfflineAudioContext(
      Math.min(2, this.currentBuffer.numberOfChannels),
      this.currentBuffer.length,
      this.currentBuffer.sampleRate,
    );
    const chain = instantiateCompiledChain(
      offline,
      this.compiledGraph,
      this.curves,
      createVinylCrackleBuffer(offline),
    );
    chain.update(this.compiledGraph, 0, true, true);
    const src = offline.createBufferSource();
    src.buffer = this.currentBuffer;
    if (this.rawBypass) {
      src.connect(offline.destination);
    } else {
      // Exact parity with live PermanentShell safety mastering bus (DC blocker + ceiling limiter + C2 shaper)
      const dcBlocker = offline.createBiquadFilter();
      dcBlocker.type = "highpass";
      dcBlocker.frequency.value = 15;
      dcBlocker.Q.value = Math.SQRT1_2;

      const ceilingLimiter = offline.createDynamicsCompressor();
      ceilingLimiter.threshold.value = -4.5;
      ceilingLimiter.knee.value = 4.0;
      ceilingLimiter.ratio.value = 16;
      ceilingLimiter.attack.value = 0.003;
      ceilingLimiter.release.value = 0.09;

      const ceilingShaper = offline.createWaveShaper();
      ceilingShaper.curve = this.curves.safetyCurve;
      ceilingShaper.oversample = "2x";

      const masterGain = offline.createGain();
      masterGain.gain.value = 0.76;

      src.connect(chain.input);
      chain.output.connect(dcBlocker);
      dcBlocker.connect(ceilingLimiter);
      ceilingLimiter.connect(ceilingShaper);
      ceilingShaper.connect(masterGain);
      masterGain.connect(offline.destination);
    }
    src.start(0);
    return encodeWav16(await offline.startRendering());
  }

  public dispose(): void {
    this.stopSourceOnly();
    this.activeChain?.dispose();
    this.activeChain = null;
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.shell = null;
  }
}

export const dspEngine = new DspEngine();
