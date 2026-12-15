import {
  computeStandbySpectrumFromChannel,
  computeWaveformPeaksFromChannels,
  STANDBY_BANDS,
} from "./audioAnalysis";
import { DEMO_CLIP_SAMPLE_HINTS, type DemoClipId, synthesizeDemoClip } from "./demoClips";
import { measureToneDb } from "./faultAnalyzer";
import {
  assertNever,
  type CompiledGraphSpec,
  type CompiledStageSpec,
  clamp,
  EQ3,
  readEq3Settings,
  readFilterSettings,
  readNumParam,
  readReverbDecaySec,
} from "./graphCompiler";
import type { CompiledGrooveSpec } from "./grooveConstants";
import { grooveTiming } from "./grooveGrid";
import { synthesizeGrooveBuffer } from "./grooveSynth";
import { MATCH_WINDOW_SEC, measureBypass } from "./levelMatch";
import { grooveInstruments, preloadGrooveSamples, sampleBankVersion } from "./sampleBank";
import { songDemoSpec } from "./songCatalog";
import { synthWorkerClient, type WorkerSynthResult } from "./synthWorkerClient";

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
  comparisonGain: GainNode;
  postBus: GainNode;
  dcBlocker: BiquadFilterNode;
  preAnalyser: AnalyserNode;
  postAnalyser: AnalyserNode;
  inputMeters: AnalyserNode[];
  outputMeters: AnalyserNode[];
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
  previewBypass: (enabled: boolean, now: number, immediate: boolean) => void;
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

function dbToLinear(db: number): number {
  return 10 ** (db / 20);
}

// Web Audio uses dB for high/low-pass resonance. The rack's Q controls are linear.
function resonanceDb(linearQ: number): number {
  return 20 * Math.log10(linearQ);
}

export function readBool(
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

function reverbLength(decaySec: number) {
  return clamp(decaySec * 1.12, 0.4, 6.4);
}

const reverbIrCache = new WeakMap<BaseAudioContext, Map<number, AudioBuffer>>();

/**
 * Generates and caches a studio-grade stereo Hall/Plate impulse response using:
 * - Sparse Dark Velvet Noise (zero metallic comb-ringing, instant stereo decorrelation IACC ≈ 0)
 * - 3-band frequency-dependent RT60 (warm low tail 1.12×, natural mid 1.0×, silky air damping 0.42×)
 * - 2-stage Schroeder allpass diffusion + polarity-randomized filtered early reflections!
 * Precomputed once per decay length => ZERO extra real-time CPU overhead.
 */
function getStereoReverbIR(ctx: BaseAudioContext, decaySec: number): AudioBuffer {
  const safeDecay = clamp(decaySec, 0.3, 6);
  let map = reverbIrCache.get(ctx);
  if (!map) {
    map = new Map();
    reverbIrCache.set(ctx, map);
  }
  const cached = map.get(safeDecay);
  if (cached) return cached;

  const sr = ctx.sampleRate;
  const len = Math.floor(sr * reverbLength(safeDecay));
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

  // Limit retained 32-bit stereo impulses per context, even at high output rates.
  const frameBudget = (8 * 1024 * 1024) / (Float32Array.BYTES_PER_ELEMENT * 2);
  let frames = buf.length;
  for (const ir of map.values()) frames += ir.length;
  for (const [decay, ir] of map) {
    if (frames <= frameBudget) break;
    frames -= ir.length;
    map.delete(decay);
  }
  if (buf.length <= frameBudget) map.set(safeDecay, buf);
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

// A splitter routes discrete channels and would send mono to the left output only.
function configureStereoInput(input: GainNode) {
  input.channelCountMode = "explicit";
  input.channelCount = 2;
}

export function readDelay(params: CompiledStageSpec["params"]) {
  return {
    seconds: readNumParam(params, ["time", "delayMs"], 140, 10, 1400) / 1000,
    feedback: readNumParam(params, ["feedback"], 38, 0, 82) / 100,
    mix: readNumParam(params, ["mix"], 34, 0, 100) / 100,
    damp: readNumParam(params, ["damp", "tone"], 3600, 450, 14000),
  };
}

export function readPredelay(params: CompiledStageSpec["params"]) {
  return readNumParam(params, ["predelay", "preDelay"], 18, 0, 160) / 1000;
}

function wavLayout(buffer: AudioBuffer, graph: CompiledGraphSpec, includeTail: boolean) {
  let channels = Math.min(2, buffer.numberOfChannels);
  let tail = 0;
  for (const { stageType, bypassed, unsupported, params } of graph.stages) {
    if (bypassed || unsupported) continue;
    const mixKeys = stageType === "lofi" ? ["mix", "radioMix"] : ["mix"];
    if (readNumParam(params, mixKeys, 100, 0, 100) === 0) continue;
    switch (stageType) {
      case "delay": {
        // Count the first echo and repeats down to -60 dB. Serial effects add their tails.
        const { seconds, feedback } = readDelay(params);
        const echoes = feedback ? Math.ceil(Math.log(0.001) / Math.log(feedback)) : 1;
        tail += seconds * echoes;
        break;
      }
      case "reverb":
        channels = 2;
        tail += readPredelay(params) + reverbLength(readReverbDecaySec(params));
        break;
      case "chorus":
        channels = 2;
        tail += 0.027; // 21 ms base delay plus up to 6 ms of modulation
        break;
      case "tremolo":
        channels = 2;
        break;
      case "lofi":
        if (readBool(params, ["crackle", "lofiCrackle"], true)) channels = 2;
        break;
    }
  }
  // Allow time for the limiter and the last filter transients. Keep pathological
  // stacks from requesting an unbounded offline buffer.
  const extra = includeTail && tail > 0 ? Math.min(60, tail + 0.02) : 0;
  return { channels, frames: buffer.length + Math.ceil(buffer.sampleRate * extra) };
}

function instantiateStage(
  ctx: BaseAudioContext,
  spec: CompiledStageSpec,
  curves: Curves,
  getCrackleBuffer: () => AudioBuffer | null,
  inputDuration?: number,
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

  let preview = false;
  let bypass = spec.bypassed;
  const setBypassMix = (bypassed: boolean, now: number, immediate: boolean) => {
    bypass = bypassed;
    setSmooth(bypassDry.gain, bypass || preview ? 1 : 0, now, immediate, 0.01);
    setSmooth(bypassWet.gain, bypass || preview ? 0 : 1, now, immediate, 0.01);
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
    // Keep delay, modulation and reverb running while auditioning the dry path.
    previewBypass: (enabled, now, immediate) => {
      preview = enabled;
      setBypassMix(bypass, now, immediate);
    },
    getGainReductionDb:
      getGainReductionDb && (() => (bypass || preview ? 0 : getGainReductionDb())),
    dispose,
  });

  if (spec.unsupported) {
    input.connect(bypassWet);
    return makeRuntime((st, now, imm) => setBypassMix(st.bypassed, now, imm));
  }

  const maxFreq = Math.min(18500, ctx.sampleRate * 0.45);

  switch (spec.stageType) {
    case "highpass":
    case "lowpass":
    case "notch":
    case "peaking":
    case "lowshelf":
    case "highshelf": {
      const type = spec.stageType;
      const filters = Array.from({ length: type === "highpass" ? 2 : 1 }, () => {
        const filter = ctx.createBiquadFilter();
        filter.type = type;
        nodes.push(filter);
        return filter;
      });
      let previous: AudioNode = input;
      for (const filter of filters) {
        previous.connect(filter);
        previous = filter;
      }
      previous.connect(bypassWet);

      return makeRuntime((st, now, imm) => {
        setBypassMix(st.bypassed, now, imm);
        const { freq, q, gain } = readFilterSettings(type, st.params, ctx.sampleRate);
        for (const filter of filters) {
          setSmooth(filter.frequency, freq, now, imm);
          setSmooth(
            filter.Q,
            type === "highpass" || type === "lowpass" ? resonanceDb(q) : q,
            now,
            imm,
          );
          if (type === "peaking" || type === "lowshelf" || type === "highshelf") {
            setSmooth(filter.gain, gain, now, imm);
          }
        }
      });
    }

    case "eq3": {
      const lowShelf = ctx.createBiquadFilter();
      lowShelf.type = "lowshelf";
      lowShelf.frequency.value = EQ3.lowFreq;
      const midPeak = ctx.createBiquadFilter();
      midPeak.type = "peaking";
      midPeak.Q.value = EQ3.midQ;
      const highShelf = ctx.createBiquadFilter();
      highShelf.type = "highshelf";
      highShelf.frequency.value = EQ3.highFreq;
      input.connect(lowShelf);
      lowShelf.connect(midPeak);
      midPeak.connect(highShelf);
      highShelf.connect(bypassWet);
      nodes.push(lowShelf, midPeak, highShelf);

      return makeRuntime((st, now, imm) => {
        setBypassMix(st.bypassed, now, imm);
        const { lowGain, midFreq, midGain, highGain } = readEq3Settings(st.params);
        setSmooth(lowShelf.gain, lowGain, now, imm);
        setSmooth(midPeak.frequency, midFreq, now, imm);
        setSmooth(midPeak.gain, midGain, now, imm);
        setSmooth(highShelf.gain, highGain, now, imm);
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
      dcBlock.Q.value = resonanceDb(Math.SQRT1_2);
      const toneLP = ctx.createBiquadFilter();
      toneLP.type = "lowpass";
      toneLP.Q.value = resonanceDb(0.65);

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
      dampLP.Q.value = resonanceDb(0.65);

      input.connect(delayNode);
      delayNode.connect(dampLP);
      dampLP.connect(fbGain);
      fbGain.connect(delayNode);
      dampLP.connect(wetPath);
      nodes.push(delayNode, fbGain, dampLP);

      return makeRuntime((st, now, imm) => {
        setBypassMix(st.bypassed, now, imm);
        const { seconds, feedback, mix, damp } = readDelay(st.params);
        setSmooth(delayNode.delayTime, seconds, now, imm, 0.025);
        setSmooth(fbGain.gain, st.bypassed ? 0 : feedback, now, imm, 0.02);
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
      tailHP.Q.value = resonanceDb(Math.SQRT1_2);
      const dampLP = ctx.createBiquadFilter();
      dampLP.type = "lowpass";
      dampLP.Q.value = resonanceDb(0.6);

      const initDecay = readReverbDecaySec(spec.params);
      let lastDecay = initDecay;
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
        if (decaySec !== lastDecay) {
          lastDecay = decaySec;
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
        setSmooth(predelayNode.delayTime, readPredelay(st.params), now, imm, 0.02);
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
      toneLP.Q.value = resonanceDb(0.65);

      configureStereoInput(input);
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

      configureStereoInput(input);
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
      dcBlock.Q.value = resonanceDb(Math.SQRT1_2);
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.Q.value = resonanceDb(0.75);
      const crackleGain = ctx.createGain();
      crackleGain.gain.value = 0;

      input.connect(preGain);
      preGain.connect(shaper);
      shaper.connect(dcBlock);
      dcBlock.connect(lp);
      lp.connect(wetPath);
      crackleGain.connect(bypassWet);

      const crackleBuffer = getCrackleBuffer();
      if (crackleBuffer) {
        const cSrc = ctx.createBufferSource();
        cSrc.buffer = crackleBuffer;
        cSrc.loop = true;
        cSrc.connect(crackleGain);
        cSrc.start(0);
        if (inputDuration !== undefined) cSrc.stop(inputDuration);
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
        setSmooth(crackleGain.gain, !st.bypassed && crackle && isPlaying ? 0.1 * mix : 0, now, imm);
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
  getCrackleBuffer: () => AudioBuffer | null,
  inputDuration?: number,
): CompiledChainRuntime {
  const chainInput = ctx.createGain();
  const chainOutput = ctx.createGain();
  const stages = graph.stages.map((st) =>
    instantiateStage(ctx, st, curves, getCrackleBuffer, inputDuration),
  );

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

function createMasteringNodes(ctx: BaseAudioContext, safetyCurve: Float32Array<ArrayBuffer>) {
  // Master DC blocker (15Hz HPF) before limiter so asymmetric FX never bias limiter detection
  const dcBlocker = ctx.createBiquadFilter();
  dcBlocker.type = "highpass";
  dcBlocker.frequency.value = 15;
  dcBlocker.Q.value = resonanceDb(Math.SQRT1_2);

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

  dcBlocker.connect(ceilingLimiter);
  ceilingLimiter.connect(ceilingShaper);
  masterGain.connect(ctx.destination);
  return { dcBlocker, ceilingLimiter, ceilingShaper, masterGain };
}

function buildPermanentShell(
  ctx: BaseAudioContext,
  safetyCurve: Float32Array<ArrayBuffer>,
): PermanentShell {
  const input = ctx.createGain();
  const dryGain = ctx.createGain();
  const wetGain = ctx.createGain();
  const comparisonGain = ctx.createGain();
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
  // Separate left and right measurements keep phase cancellation out of the pin readout.
  const makeMeters = (tap: AudioNode) => {
    const stereo = ctx.createGain();
    configureStereoInput(stereo);
    const split = ctx.createChannelSplitter(2);
    tap.connect(stereo);
    stereo.connect(split);
    return [0, 1].map((ch) => {
      const meter = ctx.createAnalyser();
      meter.fftSize = ctx.sampleRate > 64000 ? 16384 : 8192;
      split.connect(meter, ch);
      return meter;
    });
  };
  const preAnalyser = makeAnalyser();
  const postAnalyser = makeAnalyser();
  const postBus = ctx.createGain();

  const { dcBlocker, ceilingLimiter, ceilingShaper, masterGain } = createMasteringNodes(
    ctx,
    safetyCurve,
  );

  input.connect(preAnalyser);
  input.connect(dryGain);
  dryGain.connect(postBus);
  wetGain.connect(comparisonGain);
  comparisonGain.connect(postBus);
  // Plot and measure only the rack, before the monitor limiter's automatic makeup gain.
  postBus.connect(postAnalyser);
  postAnalyser.connect(dcBlocker);
  ceilingShaper.connect(masterGain);

  return {
    input,
    dryGain,
    wetGain,
    comparisonGain,
    postBus,
    dcBlocker,
    preAnalyser,
    postAnalyser,
    inputMeters: makeMeters(input),
    outputMeters: makeMeters(postBus),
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

interface BufferAnalysis {
  peaks: number[];
  standby: Float32Array;
}

const bufferAnalysisCache = new WeakMap<AudioBuffer, BufferAnalysis>();

function getOrComputeBufferAnalysis(buffer: AudioBuffer): BufferAnalysis {
  const cached = bufferAnalysisCache.get(buffer);
  if (cached) return cached;
  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : ch0;
  const analysis: BufferAnalysis = {
    peaks: computeWaveformPeaksFromChannels(ch0, ch1, 128),
    standby: computeStandbySpectrumFromChannel(ch0, buffer.sampleRate),
  };
  bufferAnalysisCache.set(buffer, analysis);
  return analysis;
}

function bufferFromWorkerResult(ctx: AudioContext, res: WorkerSynthResult): AudioBuffer {
  const buffer = ctx.createBuffer(2, res.left.length, res.sampleRate);
  buffer.getChannelData(0).set(res.left);
  buffer.getChannelData(1).set(res.right);
  bufferAnalysisCache.set(buffer, { peaks: res.peaks, standby: res.standby });
  return buffer;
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

export interface EffectComparison {
  stageId: string;
  measuring: boolean;
  trimDb: number | null;
}

function mixKey(graph: CompiledGraphSpec): string {
  return JSON.stringify(graph.stages.map((s) => [s.id, s.stageType, s.bypassed, s.params]));
}

interface LoadedAudio {
  duration: number;
  peaks: number[];
  buffer: AudioBuffer;
}

type SynthSource = DemoClipId | CompiledGrooveSpec;
interface RenderRequest {
  source: SynthSource;
  key: string;
  instruments: readonly string[];
  drumStyle: string;
}

function renderRequest(source: SynthSource): RenderRequest {
  if (typeof source === "string") {
    const score = songDemoSpec(source);
    if (score) return { ...renderRequest(score), source };
    const hint = DEMO_CLIP_SAMPLE_HINTS[source];
    const instruments =
      source === "nu-disco-psych" ? ["guitar", "wurlitzer"] : hint ? [hint[0]] : [];
    return { source, key: `demo:${source}`, instruments, drumStyle: hint?.[1] ?? "none" };
  }
  return {
    source,
    key: `groove:${source.signature}`,
    instruments: grooveInstruments(source),
    drumStyle: source.drumStyle === "none" && source.drumPattern ? "custom" : source.drumStyle,
  };
}

interface CachedRender {
  buffer: AudioBuffer;
  version: string;
  bytes: number;
}

/** One least-recently-used budget for both demo and generated stereo PCM. */
class RenderCache {
  private readonly entries = new Map<string, CachedRender>();
  private used = 0;
  constructor(private readonly limit: number) {}

  get(key: string, version: string): AudioBuffer | undefined {
    const hit = this.entries.get(key);
    if (!hit) return;
    // A downloaded demo supersedes its synthesized placeholder.
    if (hit.version !== version && !(hit.version.startsWith("url:") && !version.startsWith("url:")))
      return;
    this.entries.delete(key);
    this.entries.set(key, hit);
    return hit.buffer;
  }

  private remove(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.used -= entry.bytes;
    this.entries.delete(key);
  }

  set(key: string, version: string, buffer: AudioBuffer): void {
    this.remove(key);
    const bytes = buffer.length * buffer.numberOfChannels * Float32Array.BYTES_PER_ELEMENT;
    if (bytes > this.limit) return;
    while (this.used + bytes > this.limit) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.remove(oldest);
    }
    this.entries.set(key, { version, buffer, bytes });
    this.used += bytes;
  }

  clear(): void {
    this.entries.clear();
    this.used = 0;
  }
}

export class DspEngine {
  private ctx: AudioContext | null = null;
  private shell: PermanentShell | null = null;
  private activeChain: CompiledChainRuntime | null = null;
  private sourceNode: AudioBufferSourceNode | null = null;
  private crackleBuffer: AudioBuffer | null = null;
  private currentBuffer: AudioBuffer | null = null;
  private readonly renderCache: RenderCache;
  private readonly inflightRenders = new Map<
    string,
    { token: number; job: Promise<AudioBuffer | null> }
  >();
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
  private looping = true;
  private playRequest = 0;
  private playbackListeners = new Set<() => void>();
  private pinSamples = new Float32Array(0);
  private rawBypass = false;
  private comparison: EffectComparison | null = null;
  private comparisonListeners = new Set<() => void>();
  private visualListeners = new Set<() => void>();
  private trimCache = new Map<string, { position: number; trimDb: number }>();
  private matchKey = "";
  private wasStreaming = false;
  private playOffsetSec = 0;
  private playStartedCtxTime = 0;
  private waveformPeaks: number[] = [];
  private standbySpectrumDb: Float32Array = new Float32Array(STANDBY_BANDS).fill(-68);
  private preFft = new Float32Array(1024).fill(-88);
  private postFft = new Float32Array(1024).fill(-88);
  private preTime = new Float32Array(1024);
  private postTime = new Float32Array(1024);
  private idleBuffersCleared = true;
  private cachedLiveTelemetry: DspTelemetry | null = null;
  private cachedLiveTelemetryAtMs = -1;
  private urlPrefetchPromises = new Map<string, Promise<ArrayBuffer | null>>();
  private selectionToken = 0;

  constructor(contextFactory?: () => AudioContext | null, maxCacheBytes = 64 * 1024 * 1024) {
    this.contextFactory = contextFactory;
    this.renderCache = new RenderCache(maxCacheBytes);
  }

  private getOrCreateCrackleBuffer(ctx: BaseAudioContext): AudioBuffer | null {
    if (ctx === this.ctx) {
      if (!this.crackleBuffer) {
        this.crackleBuffer = createVinylCrackleBuffer(ctx);
      }
      return this.crackleBuffer;
    }
    return createVinylCrackleBuffer(ctx);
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
      this.setBypass(this.rawBypass);
      this.mountGraph(this.compiledGraph, true);
      return this.ctx;
    } catch {
      // A failed node constructor must not leave the next call with a half-built graph.
      if (this.ctx && this.ctx.state !== "closed") void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.shell = null;
      this.crackleBuffer = null;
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

  public getSampleRate(): number {
    return this.ctx?.sampleRate ?? 48000;
  }

  public getLooping(): boolean {
    return this.looping;
  }

  public setLooping(enabled: boolean): void {
    if (this.looping === enabled) return;
    const position = this.getCurrentTime();
    this.looping = enabled;
    this.trimCache.clear();
    if (this.sourceNode && this.ctx) {
      this.sourceNode.loop = enabled;
      this.playOffsetSec = position;
      this.playStartedCtxTime = this.ctx.currentTime;
    }
    this.cachedLiveTelemetry = null;
  }

  public subscribePlayback = (listener: () => void) => {
    this.playbackListeners.add(listener);
    return () => {
      this.playbackListeners.delete(listener);
    };
  };

  private setPlaying(playing: boolean): void {
    if (this.isPlaying === playing) return;
    this.isPlaying = playing;
    this.cachedLiveTelemetry = null;
    this.activeChain?.update(this.compiledGraph, this.ctx?.currentTime ?? 0, false, playing);
    for (const listener of this.playbackListeners) listener();
    this.notifyVisualUpdate();
  }

  public cancelPendingSelection(): void {
    this.selectionToken += 1;
  }

  /** Passive, exact-frequency measurements. A missing input has no meaningful gain delta. */
  public getPinLevels(hz: number): { beforeDb: number; afterDb: number } | null {
    const shell = this.shell;
    const sr = this.getSampleRate();
    if (!shell || !this.isPlaying || !(hz > 0 && hz < sr / 2)) return null;
    const level = (meters: AnalyserNode[]) => {
      let power = 0;
      for (const meter of meters) {
        if (this.pinSamples.length !== meter.fftSize)
          this.pinSamples = new Float32Array(meter.fftSize);
        meter.getFloatTimeDomainData(this.pinSamples);
        power += 10 ** (measureToneDb(this.pinSamples, sr, hz) / 10);
      }
      return 10 * Math.log10(power / meters.length);
    };
    const beforeDb = level(shell.inputMeters);
    if (beforeDb < -80) return null;
    return { beforeDb, afterDb: level(shell.outputMeters) };
  }

  public getComparison = () => this.comparison;

  public subscribeComparison = (listener: () => void) => {
    this.comparisonListeners.add(listener);
    return () => this.comparisonListeners.delete(listener);
  };

  /** Notifies canvas visualizers when the active audio buffer or playhead changes while paused. */
  public subscribeVisualUpdate = (listener: () => void) => {
    this.visualListeners.add(listener);
    return () => {
      this.visualListeners.delete(listener);
    };
  };

  private notifyVisualUpdate(): void {
    for (const listener of this.visualListeners) listener();
  }

  private setComparison(next: EffectComparison | null) {
    const previous = this.comparison;
    this.comparison = next;
    if (this.ctx && this.shell) {
      const now = this.ctx.currentTime;
      const previousId = previous && !previous.measuring ? previous.stageId : null;
      const nextId = next && !next.measuring ? next.stageId : null;
      if (previousId !== nextId) {
        for (const stage of this.activeChain?.stages ?? []) {
          if (stage.id === previousId || stage.id === nextId) {
            stage.previewBypass(stage.id === nextId, now, false);
          }
        }
      }
      setSmooth(this.shell.comparisonGain.gain, dbToLinear(next?.trimDb ?? 0), now, false, 0.01);
    }
    for (const listener of this.comparisonListeners) listener();
  }

  public endComparison = () => {
    if (this.comparison) this.setComparison(null);
  };

  public async compareWithout(stageId: string): Promise<void> {
    const graph = this.compiledGraph;
    const stage = graph.stages.find((s) => s.id === stageId);
    const buffer = this.currentBuffer;
    if (
      !stage ||
      stage.unsupported ||
      stage.bypassed ||
      !this.ctx ||
      !buffer ||
      !this.isPlaying ||
      this.rawBypass
    )
      return;
    const key = mixKey(graph);
    if (this.matchKey !== key) {
      this.matchKey = key;
      this.trimCache.clear();
    }
    const position = this.getCurrentTime();
    const cached = this.trimCache.get(stageId);
    if (cached && Math.abs(position - cached.position) <= MATCH_WINDOW_SEC) {
      this.setComparison({ stageId, measuring: false, trimDb: cached.trimDb });
      return;
    }
    // Keep the current bypass audible while recalibrating after a stream.
    const pending =
      this.comparison?.stageId === stageId
        ? { ...this.comparison }
        : { stageId, measuring: true, trimDb: null };
    this.setComparison(pending);
    let trimDb: number | null = null;
    try {
      trimDb = await measureBypass(
        buffer,
        position,
        this.ctx.sampleRate,
        (ctx, input, bypass) => {
          const chain = instantiateCompiledChain(ctx, graph, this.curves, () =>
            this.getOrCreateCrackleBuffer(ctx),
          );
          chain.update(graph, 0, true, true);
          if (bypass) chain.stages.find((s) => s.id === stageId)?.previewBypass(true, 0, true);
          input.connect(chain.input);
          return chain.output;
        },
        this.looping,
      );
    } catch {
      // A browser without offline rendering can still do an untrimmed A/B.
    }
    // A new selection, raw mode or a replaced buffer supersedes pending renders.
    if (this.comparison !== pending) return;
    if (trimDb !== null) this.trimCache.set(stageId, { position, trimDb });
    this.setComparison({ stageId, measuring: false, trimDb });
  }

  /** Syncs WebAudio graph; holds active chain alive when streaming partial New Rack chunks. */
  public syncGraph(graph: CompiledGraphSpec, isStreaming = false): void {
    // The parser can deliver the last set of modules one render after the stream ends.
    const settled =
      !isStreaming &&
      (this.wasStreaming || graph.topologySignature !== this.compiledGraph.topologySignature);
    this.wasStreaming = isStreaming;
    if (graph.stages.length === 0) {
      if (isStreaming && this.activeChain) return;
      // A settled source-only rack needs the same pass-through chain as export.
      if (!this.ctx) {
        this.compiledGraph = graph;
        return;
      }
    }
    this.cachedLiveTelemetry = null;

    const comparedId = this.comparison?.stageId;
    if (comparedId) {
      const prev = this.compiledGraph.stages.find((s) => s.id === comparedId);
      const next = graph.stages.find((s) => s.id === comparedId);
      if (
        !next ||
        next.unsupported ||
        next.bypassed ||
        next.stageType !== prev?.stageType ||
        // A manual edit should be audible immediately, even on the previewed effect.
        (!isStreaming && !settled && mixKey(graph) !== this.matchKey)
      ) {
        this.endComparison();
      }
    }
    this.compiledGraph = graph;
    if (!this.ensureContext() || !this.ctx || !this.shell) return;

    if (!this.activeChain || this.activeChain.signature !== graph.topologySignature) {
      this.mountGraph(graph, !this.activeChain);
    } else {
      this.activeChain.update(graph, this.ctx.currentTime, false, this.isPlaying);
    }
    // Later streamed stages can change the relative level. Measure the settled
    // mix once, without launching a render for every incoming token.
    if (settled && this.comparison && mixKey(graph) !== this.matchKey) {
      void this.compareWithout(this.comparison.stageId);
    }
  }

  private mountGraph(graph: CompiledGraphSpec, immediate: boolean): void {
    if (!this.ctx || !this.shell) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const nextChain = instantiateCompiledChain(ctx, graph, this.curves, () =>
      this.getOrCreateCrackleBuffer(ctx),
    );
    nextChain.update(graph, now, true, this.isPlaying);
    if (this.comparison && !this.comparison.measuring) {
      const id = this.comparison.stageId;
      nextChain.stages.find((s) => s.id === id)?.previewBypass(true, now, true);
    }
    const input = this.shell.input;
    input.connect(nextChain.input);
    nextChain.output.connect(this.shell.wetGain);

    const prevChain = this.activeChain;
    this.activeChain = nextChain;

    const retirePrevious = () => {
      if (!prevChain) return;
      input.disconnect(prevChain.input);
      prevChain.dispose();
    };

    if (!prevChain || immediate) {
      nextChain.output.gain.setValueAtTime(1, now);
      retirePrevious();
      return;
    }

    const fadeSec = 0.02;
    nextChain.output.gain.cancelScheduledValues(now);
    nextChain.output.gain.setValueAtTime(0.0001, now);
    nextChain.output.gain.linearRampToValueAtTime(1, now + fadeSec);
    prevChain.output.gain.cancelScheduledValues(now);
    prevChain.output.gain.setValueAtTime(prevChain.output.gain.value, now);
    prevChain.output.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
    globalThis.setTimeout(retirePrevious, 65);
  }

  /** Starts fetching an audio URL immediately (before AudioContext/decode) so initial sample load is instant. */
  public prefetchAudioUrl(url: string): void {
    if (typeof fetch !== "function" || this.urlPrefetchPromises.has(url)) return;
    const p = fetch(url, { cache: "force-cache" })
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .catch(() => null);
    this.urlPrefetchPromises.set(url, p);
  }

  public isDemoClipCached(clipId: DemoClipId): boolean {
    const { key, instruments, drumStyle } = renderRequest(clipId);
    return !!this.renderCache.get(key, sampleBankVersion(instruments, drumStyle));
  }

  private renderSync(ctx: AudioContext, source: SynthSource): AudioBuffer {
    return typeof source === "string"
      ? synthesizeDemoClip(ctx, source)
      : synthesizeGrooveBuffer(ctx, source);
  }

  private renderAsync(
    ctx: AudioContext,
    request: RenderRequest,
    version: string,
  ): Promise<AudioBuffer | null> {
    const { source, key, instruments } = request;
    const jobKey = `${key}@${version}`;
    const pending = this.inflightRenders.get(jobKey);
    if (pending) {
      pending.token = this.selectionToken;
      return pending.job;
    }
    const render =
      typeof source === "string"
        ? synthWorkerClient.synthesizeDemo(source, ctx.sampleRate, instruments)
        : synthWorkerClient.synthesizeGroove(source, ctx.sampleRate);
    const job = render
      .then((result) => {
        // Skip the expensive main-thread fallback and PCM copy if the user has moved on.
        if (ctx !== this.ctx || this.inflightRenders.get(jobKey)?.token !== this.selectionToken)
          return null;
        return result ? bufferFromWorkerResult(ctx, result) : this.renderSync(ctx, source);
      })
      .finally(() => {
        if (this.inflightRenders.get(jobKey)?.job === job) this.inflightRenders.delete(jobKey);
      });
    this.inflightRenders.set(jobKey, { token: this.selectionToken, job });
    return job;
  }

  /** One selection owns both the initial render and its optional higher-quality replacement. */
  private startSelection(
    source: SynthSource,
    autoPlay = false,
    onUpgraded?: (loaded: LoadedAudio) => void,
    keepPositionFrom?: CompiledGrooveSpec,
  ) {
    const token = ++this.selectionToken;
    const ctx = this.ensureContext();
    if (!ctx) return null;
    const request = renderRequest(source);
    const { key, instruments, drumStyle } = request;
    const current = () => this.selectionToken === token && this.ctx === ctx;
    const version = sampleBankVersion(instruments, drumStyle);
    const cached = this.renderCache.get(key, version);
    // Download in parallel with the first pass. The sample bank may already have
    // changed while a previous request was waiting for its worker result.
    const samples =
      instruments.length || drumStyle !== "none"
        ? preloadGrooveSamples(ctx, instruments, drumStyle).catch(() => false)
        : null;
    const apply = (buffer: AudioBuffer) => {
      if (!current()) return false;
      if (!cached) this.renderCache.set(key, version, buffer);
      this.setBuffer(
        buffer,
        this.isPlaying || autoPlay,
        typeof source === "string" ? "replace" : "groove",
        typeof source !== "string" && keepPositionFrom
          ? grooveTiming(source.bpm, source.meter).barSec /
              grooveTiming(keepPositionFrom.bpm, keepPositionFrom.meter).barSec
          : 0,
      );
      if (samples)
        void samples
          .then(async () => {
            if (!current() || this.currentBuffer !== buffer) return;
            const nextVersion = sampleBankVersion(instruments, drumStyle);
            if (nextVersion === version) return;
            const upgraded = await this.renderAsync(ctx, request, nextVersion);
            if (!upgraded || !current() || this.currentBuffer !== buffer) return;
            this.renderCache.set(key, nextVersion, upgraded);
            this.setBuffer(upgraded, this.isPlaying, "upgrade");
            onUpgraded?.({
              duration: upgraded.duration,
              peaks: this.waveformPeaks,
              buffer: upgraded,
            });
          })
          .catch(() => {
            // A sample or render failure leaves the first pass playable.
          });
      return true;
    };
    return { ctx, request, version, cached, apply };
  }

  private loadSynth(source: SynthSource, autoPlay = false) {
    const selection = this.startSelection(source, autoPlay);
    if (!selection) return { duration: 8, peaks: new Array<number>(128).fill(0.35), buffer: null };
    const buffer = selection.cached ?? this.renderSync(selection.ctx, source);
    selection.apply(buffer);
    return { duration: buffer.duration, peaks: this.waveformPeaks, buffer };
  }

  private async loadSynthAsync(
    source: SynthSource,
    autoPlay: boolean,
    onUpgraded?: (loaded: LoadedAudio) => void,
    keepPositionFrom?: CompiledGrooveSpec,
  ) {
    const selection = this.startSelection(source, autoPlay, onUpgraded, keepPositionFrom);
    if (selection) {
      const { ctx, request, version, cached, apply } = selection;
      const buffer = cached ?? (await this.renderAsync(ctx, request, version));
      if (buffer && apply(buffer))
        return { duration: buffer.duration, peaks: this.waveformPeaks, buffer, applied: true };
    }
    return { duration: 8, peaks: new Array<number>(128).fill(0.35), buffer: null, applied: false };
  }

  public loadDemoClip(clipId: DemoClipId) {
    return this.loadSynth(clipId);
  }

  public loadDemoClipAsync(clipId: DemoClipId, onUpgraded?: (loaded: LoadedAudio) => void) {
    return this.loadSynthAsync(clipId, false, onUpgraded);
  }

  public loadGeneratedGroove(spec: CompiledGrooveSpec, autoPlay = false) {
    return this.loadSynth(spec, autoPlay);
  }

  public loadGeneratedGrooveAsync(
    spec: CompiledGrooveSpec,
    autoPlay = false,
    onUpgraded?: (loaded: LoadedAudio) => void,
    keepPositionFrom?: CompiledGrooveSpec,
  ) {
    return this.loadSynthAsync(spec, autoPlay, onUpgraded, keepPositionFrom);
  }

  public async loadDemoClipFromUrl(
    clipId: DemoClipId,
    url: string,
  ): Promise<{ duration: number; peaks: number[]; buffer: AudioBuffer } | null> {
    const token = ++this.selectionToken;
    const ctx = this.ensureContext();
    if (!ctx || typeof fetch === "undefined") return null;
    const previousBuffer = this.currentBuffer;
    const key = `demo:${clipId}`;
    const version = `url:${url}`;
    const cached = this.renderCache.get(key, version);
    if (cached) {
      this.setBuffer(cached, this.isPlaying, "upgrade");
      return { duration: cached.duration, peaks: this.waveformPeaks, buffer: cached };
    }
    try {
      const prefetched = this.urlPrefetchPromises.get(url);
      let arr: ArrayBuffer | null = null;
      if (prefetched) {
        this.urlPrefetchPromises.delete(url);
        arr = await prefetched;
      }
      if (!arr) {
        const res = await fetch(url, { cache: "force-cache" });
        if (!res.ok) return null;
        arr = await res.arrayBuffer();
      }
      if (this.ctx !== ctx || this.selectionToken !== token) return null;
      const decoded = await ctx.decodeAudioData(arr);
      if (
        this.ctx !== ctx ||
        this.selectionToken !== token ||
        this.currentBuffer !== previousBuffer
      )
        return null;
      this.renderCache.set(key, version, decoded);
      this.setBuffer(decoded, this.isPlaying, "upgrade");
      return { duration: decoded.duration, peaks: this.waveformPeaks, buffer: decoded };
    } catch {
      return null;
    }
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
    applied: boolean;
  }> {
    const token = ++this.selectionToken;
    const ctx = this.ensureContext();
    if (!ctx) throw new Error("WebAudio AudioContext unavailable in this browser.");
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
    if (this.ctx !== ctx || this.selectionToken !== token) {
      return {
        name,
        duration: decoded.duration,
        buffer: decoded,
        peaks: [],
        trimmed: false,
        applied: false,
      };
    }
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
      applied: true,
    };
  }

  public restoreAudioBuffer(buffer: AudioBuffer): { duration: number; peaks: number[] } {
    this.selectionToken += 1;
    this.setBuffer(buffer, this.isPlaying);
    return { duration: buffer.duration, peaks: this.waveformPeaks };
  }

  private setBuffer(
    buffer: AudioBuffer,
    resumePlayback: boolean,
    change: "replace" | "groove" | "upgrade" = "replace",
    timeScale = change === "upgrade" ? 1 : 0,
  ): void {
    // A generated groove can finish after its first effects are already audible.
    // Keep that selection, but never reuse a gain measurement from a different source.
    const compareId = change !== "replace" && this.comparison?.stageId;
    // Read at commit time. Starting at zero then seeking would play the opening twice.
    const offset = Math.min(this.getCurrentTime() * timeScale, buffer.duration);
    this.endComparison();
    this.trimCache.clear();
    this.stopSourceOnly();
    this.currentBuffer = buffer;
    this.playOffsetSec = offset;
    const analysis = getOrComputeBufferAnalysis(buffer);
    this.waveformPeaks = analysis.peaks;
    this.standbySpectrumDb = analysis.standby;
    this.cachedLiveTelemetry = null;
    this.notifyVisualUpdate();
    if (resumePlayback) {
      void this.startSourceAt(offset);
      if (compareId) void this.compareWithout(compareId);
    }
  }

  public async play(): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx || !this.currentBuffer || this.isPlaying) return;
    await this.startSourceAt(this.playOffsetSec);
  }

  public pause(): void {
    this.endComparison();
    this.playOffsetSec = this.getCurrentTime();
    this.stopSourceOnly();
    this.setPlaying(false);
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
    this.endComparison();
    this.trimCache.clear();
    const clamped = clamp(timeSec, 0, Math.max(0, this.getDuration() - 0.01));
    this.playOffsetSec = clamped;
    this.cachedLiveTelemetry = null;
    if (this.isPlaying) {
      this.stopSourceOnly();
      void this.startSourceAt(clamped);
    } else {
      this.notifyVisualUpdate();
    }
  }

  private async startSourceAt(offsetSec: number): Promise<void> {
    if (!this.ctx || !this.shell || !this.currentBuffer) return;
    const request = ++this.playRequest;
    if (this.ctx.state === "suspended") await this.ctx.resume();
    if (request !== this.playRequest) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.currentBuffer;
    src.loop = this.looping;
    src.loopStart = 0;
    src.loopEnd = this.currentBuffer.duration;
    src.connect(this.shell.input);
    const safeOffset = offsetSec < this.currentBuffer.duration ? offsetSec : 0;
    src.onended = () => {
      if (this.sourceNode !== src) return;
      src.disconnect();
      this.sourceNode = null;
      // Loop can be enabled after the last sample but before its end event is delivered.
      if (this.looping) {
        void this.startSourceAt(0);
        return;
      }
      this.endComparison();
      this.playOffsetSec = this.getDuration();
      this.setPlaying(false);
    };
    src.start(0, safeOffset);

    this.sourceNode = src;
    this.playOffsetSec = safeOffset;
    this.playStartedCtxTime = this.ctx.currentTime;
    this.setPlaying(true);
  }

  private stopSourceOnly(): void {
    this.playRequest += 1;
    if (!this.sourceNode) return;
    this.sourceNode.onended = null;
    try {
      this.sourceNode.stop();
      this.sourceNode.disconnect();
    } catch {
      // ignore
    }
    this.sourceNode = null;
  }

  public setBypass(rawBypass: boolean): void {
    if (rawBypass) this.endComparison();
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
    if (dur <= 0) return 0;
    const elapsed =
      this.isPlaying && this.ctx ? Math.max(0, this.ctx.currentTime - this.playStartedCtxTime) : 0;
    const position = this.playOffsetSec + elapsed;
    return this.looping ? position % dur : Math.min(position, dur);
  }

  public getTelemetry(): DspTelemetry {
    const duration = this.getDuration();
    const currentTime = this.getCurrentTime();
    const progress = duration > 0 ? currentTime / duration : 0;

    if (!this.ctx || !this.shell || !this.isPlaying) {
      if (!this.idleBuffersCleared) {
        this.preFft.fill(-88);
        this.postFft.fill(-88);
        this.preTime.fill(0);
        this.postTime.fill(0);
        this.idleBuffersCleared = true;
      }
      this.cachedLiveTelemetry = null;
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
        preHumDb: -72,
        postHumDb: -72,
        preMudDb: -72,
        postMudDb: -72,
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

    // Coalesce telemetry reads across all canvases/meters within the same animation frame (~8ms)
    const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (
      this.cachedLiveTelemetry &&
      this.cachedLiveTelemetry.rawBypass === this.rawBypass &&
      nowMs - this.cachedLiveTelemetryAtMs < 8
    ) {
      return this.cachedLiveTelemetry;
    }

    this.idleBuffersCleared = false;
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

    const snapshot: DspTelemetry = {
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
    this.cachedLiveTelemetry = snapshot;
    this.cachedLiveTelemetryAtMs = nowMs;
    return snapshot;
  }

  public async exportProcessedWav({
    includeTail = false,
  }: {
    includeTail?: boolean;
  } = {}): Promise<Blob> {
    const buffer = this.currentBuffer;
    if (!buffer) throw new Error("No audio clip loaded.");
    if (this.rawBypass) return encodeWav16(buffer);
    const graph = this.compiledGraph;
    const { channels, frames } = wavLayout(buffer, graph, includeTail);
    const offline = new OfflineAudioContext(channels, frames, buffer.sampleRate);
    let offlineCrackle: AudioBuffer | null = null;
    const chain = instantiateCompiledChain(
      offline,
      graph,
      this.curves,
      () => {
        if (!offlineCrackle) offlineCrackle = createVinylCrackleBuffer(offline);
        return offlineCrackle;
      },
      buffer.duration,
    );
    chain.update(graph, 0, true, true);
    const src = offline.createBufferSource();
    src.buffer = buffer;
    const master = createMasteringNodes(offline, this.curves.safetyCurve);
    src.connect(chain.input);
    chain.output.connect(master.dcBlocker);
    master.ceilingShaper.connect(master.masterGain);
    src.start(0);
    return encodeWav16(await offline.startRendering());
  }

  public dispose(): void {
    this.cancelPendingSelection();
    this.renderCache.clear();
    this.inflightRenders.clear();
    this.urlPrefetchPromises.clear();
    this.currentBuffer = null;
    this.crackleBuffer = null;
    this.endComparison();
    this.trimCache.clear();
    this.stopSourceOnly();
    this.setPlaying(false);
    this.activeChain?.dispose();
    this.activeChain = null;
    this.cachedLiveTelemetry = null;
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.shell = null;
  }
}

export const dspEngine = new DspEngine();
