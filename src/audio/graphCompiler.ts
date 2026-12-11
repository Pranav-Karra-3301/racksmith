import {
  type ASTNode,
  type ElementNode,
  evaluate,
  isElementNode,
  type ParseResult,
} from "@openuidev/lang-core";
import {
  type DspStageType,
  type ModuleAccent,
  VALID_ACCENT_SET,
  VALID_DSP_STAGE_SET,
} from "../lib/rack-schema";
import {
  type CompiledGrooveSpec,
  type GrooveDrumStyle,
  type GrooveInstrument,
  VALID_GROOVE_DRUM_SET,
  VALID_GROOVE_INSTRUMENT_SET,
} from "./grooveSynth";

export { DSP_STAGE_TYPES, VALID_DSP_STAGE_SET } from "../lib/rack-schema";
export type { DspStageType, ModuleAccent };

export function assertNever(x: never): never {
  throw new Error(`Unhandled case: ${String(x)}`);
}

export interface CompiledStageControl {
  kind: "Knob" | "Fader" | "Toggle";
  param: string;
  varName: string | null;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  value: number | boolean;
}

export interface CompiledStageSpec {
  id: string;
  statementId: string;
  name: string;
  accent: ModuleAccent;
  stageType: DspStageType;
  unsupported: boolean;
  requestedStageType?: string;
  bypassed: boolean;
  bypassVarName: string | null;
  params: Record<string, number | boolean>;
  controls: CompiledStageControl[];
}

export interface SpectrumEqHandle {
  id: string;
  stageId: string;
  stageName: string;
  stageType: DspStageType;
  accent: ModuleAccent;
  label: string;
  bypassed: boolean;
  freqHz: number;
  freqVar: string | null;
  freqMin: number;
  freqMax: number;
  freqStep: number;
  gainDb: number;
  gainVar: string | null;
  gainMin: number;
  gainMax: number;
  gainStep: number;
  hasVerticalGain: boolean;
  q: number;
}

export interface CompiledGraphSpec {
  topologySignature: string;
  stages: CompiledStageSpec[];
  eqHandles: SpectrumEqHandle[];
  source: CompiledGrooveSpec | null;
}

export interface CreativeTopologySummary {
  stageCount: number;
  bandwidthLabel: string;
  fxTag: string;
}

export function clamp(v: number, min: number, max: number): number {
  return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : min;
}

export function readNumParam(
  params: Record<string, number | boolean>,
  keys: readonly string[],
  fallback: number,
  min = -Infinity,
  max = Infinity,
): number {
  for (const k of keys) {
    const val = params[k];
    if (typeof val === "number" && Number.isFinite(val)) {
      return clamp(val, min, max);
    }
  }
  return fallback;
}

function unwrapStateVal(raw: unknown): unknown {
  if (raw && typeof raw === "object" && !Array.isArray(raw) && "value" in raw) {
    return (raw as { value: unknown }).value;
  }
  return raw;
}

function isAstNode(val: unknown): val is ASTNode {
  return Boolean(val && typeof val === "object" && "k" in (val as Record<string, unknown>));
}

function extractVarName(propVal: unknown): string | null {
  return isAstNode(propVal) && propVal.k === "StateRef" ? propVal.n : null;
}

function evalProp(
  propVal: unknown,
  liveState: Record<string, unknown>,
  defaults: Record<string, unknown>,
): unknown {
  if (propVal === undefined || propVal === null) return propVal;

  const getState = (name: string): unknown => {
    if (name in liveState && liveState[name] !== undefined) return unwrapStateVal(liveState[name]);
    if (name in defaults && defaults[name] !== undefined) return unwrapStateVal(defaults[name]);
    return undefined;
  };

  if (isAstNode(propVal)) {
    try {
      return evaluate(propVal, { getState, resolveRef: () => undefined });
    } catch {
      return propVal.k === "StateRef" ? getState(propVal.n) : undefined;
    }
  }
  return propVal;
}

const ID_HINT_PATTERNS: ReadonlyArray<readonly [RegExp, DspStageType]> = [
  [/notch|hum/, "notch"],
  [/hpf|highpass/, "highpass"],
  [/lpf|lowpass/, "lowpass"],
  [/reverb|hall|plate|verb/, "reverb"],
  [/phaser|phase|stone|swirl/, "phaser"],
  [/trem|autopan|pumper|sidechain|pulse/, "tremolo"],
  [/chorus|flang|shimmer|ensemble/, "chorus"],
  [/delay|echo|slap/, "delay"],
  [/radio|band/, "bandpass"],
  [/tape|sat|tube/, "saturator"],
  [/comp|limit/, "compressor"],
  [/lofi|vinyl/, "lofi"],
  [/out|master|gain/, "gain"],
  [/eq|peak/, "peaking"],
];

function resolveStageType(
  rawStageType: unknown,
  id: string,
  controls: CompiledStageControl[],
): { stageType: DspStageType; unsupported: boolean; requestedStageType?: string } {
  if (typeof rawStageType === "string") {
    const trimmed = rawStageType.trim();
    if (VALID_DSP_STAGE_SET.has(trimmed)) {
      return { stageType: trimmed as DspStageType, unsupported: false };
    }
    if (trimmed.length > 0) {
      return { stageType: "gain", unsupported: true, requestedStageType: trimmed };
    }
  }

  const lower = id.toLowerCase();
  for (const [pattern, stageType] of ID_HINT_PATTERNS) {
    if (pattern.test(lower)) return { stageType, unsupported: false };
  }
  if (controls.some((c) => c.param === "lowGain" || c.param === "highGain")) {
    return { stageType: "eq3", unsupported: false };
  }
  return { stageType: "gain", unsupported: false };
}

function findControl(
  controls: CompiledStageControl[],
  paramNames: readonly string[],
): CompiledStageControl | undefined {
  for (const name of paramNames) {
    const found = controls.find((c) => c.param === name);
    if (found) return found;
  }
  return undefined;
}

function numVal(ctrl: CompiledStageControl | undefined, fallback: number): number {
  return ctrl && typeof ctrl.value === "number" ? ctrl.value : fallback;
}

function deriveStageHandles(stage: CompiledStageSpec): SpectrumEqHandle[] {
  if (stage.unsupported) return [];
  const { id, name, accent, bypassed, controls, stageType } = stage;
  const base = { stageId: id, stageName: name, accent, bypassed };

  switch (stageType) {
    case "highpass":
    case "lowpass":
    case "notch": {
      const freq = findControl(controls, ["freq", "hpfFreq", "cutoff"]);
      if (!freq?.varName) return [];
      const q = numVal(findControl(controls, ["q", "resonance"]), stageType === "notch" ? 8 : 0.85);
      return [
        {
          ...base,
          id: `${id}-freq`,
          stageType,
          label: stageType === "highpass" ? "HPF" : stageType === "lowpass" ? "LPF" : "NOTCH",
          freqHz: numVal(freq, 95),
          freqVar: freq.varName,
          freqMin: freq.min,
          freqMax: freq.max,
          freqStep: freq.step,
          gainDb: stageType === "notch" ? -14 : -3,
          gainVar: null,
          gainMin: -18,
          gainMax: 12,
          gainStep: 0.5,
          hasVerticalGain: false,
          q,
        },
      ];
    }

    case "peaking":
    case "lowshelf":
    case "highshelf": {
      const freq = findControl(controls, ["freq", "midFreq"]);
      const gain = findControl(controls, ["gain", "midGain", "lowGain", "highGain"]);
      if (!freq?.varName && !gain?.varName) return [];
      const defaultFreq = stageType === "lowshelf" ? 180 : stageType === "highshelf" ? 5500 : 1400;
      return [
        {
          ...base,
          id: `${id}-band`,
          stageType,
          label: stageType === "lowshelf" ? "LO" : stageType === "highshelf" ? "HI" : "MID",
          freqHz: numVal(freq, defaultFreq),
          freqVar: freq?.varName ?? null,
          freqMin: freq?.min ?? 40,
          freqMax: freq?.max ?? 12000,
          freqStep: freq?.step ?? 10,
          gainDb: numVal(gain, 0),
          gainVar: gain?.varName ?? null,
          gainMin: gain?.min ?? -14,
          gainMax: gain?.max ?? 14,
          gainStep: gain?.step ?? 0.5,
          hasVerticalGain: Boolean(gain?.varName),
          q: numVal(findControl(controls, ["q"]), 1.6),
        },
      ];
    }

    case "bandpass": {
      const freq = findControl(controls, ["freq"]);
      const mix = findControl(controls, ["mix", "radioMix"]);
      if (!freq?.varName && !mix?.varName) return [];
      return [
        {
          ...base,
          id: `${id}-bp`,
          stageType,
          label: "BP",
          freqHz: numVal(freq, 1350),
          freqVar: freq?.varName ?? null,
          freqMin: freq?.min ?? 300,
          freqMax: freq?.max ?? 4500,
          freqStep: freq?.step ?? 20,
          gainDb: 3,
          gainVar: null,
          gainMin: -12,
          gainMax: 12,
          gainStep: 0.5,
          hasVerticalGain: false,
          q: numVal(findControl(controls, ["q"]), 2.2),
        },
      ];
    }

    case "eq3": {
      const out: SpectrumEqHandle[] = [];
      const low = findControl(controls, ["lowGain", "low"]);
      const midFreq = findControl(controls, ["midFreq"]);
      const midGain = findControl(controls, ["midGain", "mid"]);
      const high = findControl(controls, ["highGain", "high"]);

      if (low?.varName) {
        out.push({
          ...base,
          id: `${id}-low`,
          stageType: "lowshelf",
          label: "LO",
          freqHz: 180,
          freqVar: null,
          freqMin: 180,
          freqMax: 180,
          freqStep: 1,
          gainDb: numVal(low, 0),
          gainVar: low.varName,
          gainMin: low.min,
          gainMax: low.max,
          gainStep: low.step,
          hasVerticalGain: true,
          q: 0.9,
        });
      }
      if (midFreq?.varName || midGain?.varName) {
        out.push({
          ...base,
          id: `${id}-mid`,
          stageType: "peaking",
          label: "MID",
          freqHz: numVal(midFreq, 1800),
          freqVar: midFreq?.varName ?? null,
          freqMin: midFreq?.min ?? 300,
          freqMax: midFreq?.max ?? 6500,
          freqStep: midFreq?.step ?? 50,
          gainDb: numVal(midGain, 0),
          gainVar: midGain?.varName ?? null,
          gainMin: midGain?.min ?? -12,
          gainMax: midGain?.max ?? 12,
          gainStep: midGain?.step ?? 0.5,
          hasVerticalGain: Boolean(midGain?.varName),
          q: 1.4,
        });
      }
      if (high?.varName) {
        out.push({
          ...base,
          id: `${id}-high`,
          stageType: "highshelf",
          label: "HI",
          freqHz: 5500,
          freqVar: null,
          freqMin: 5500,
          freqMax: 5500,
          freqStep: 1,
          gainDb: numVal(high, 0),
          gainVar: high.varName,
          gainMin: high.min,
          gainMax: high.max,
          gainStep: high.step,
          hasVerticalGain: true,
          q: 0.9,
        });
      }
      return out;
    }

    case "saturator":
    case "compressor":
    case "delay":
    case "reverb":
    case "chorus":
    case "phaser":
    case "tremolo":
    case "lofi":
    case "gain":
      return [];
    default:
      return assertNever(stageType);
  }
}

/** Compiles an OpenUI Lang ParseResult AST + live reactive $state into an ordered WebAudio DSP graph. */
export function compileRackGraph(
  parseResult: ParseResult | null,
  liveState: Record<string, unknown>,
): CompiledGraphSpec {
  if (parseResult?.root?.typeName !== "Rack") {
    return { topologySignature: "", stages: [], eqHandles: [], source: null };
  }

  const defaults = (parseResult.stateDeclarations ?? {}) as Record<string, unknown>;
  const rawModules = parseResult.root.props.modules;
  const moduleNodes: ElementNode[] = Array.isArray(rawModules)
    ? rawModules.filter((n): n is ElementNode => isElementNode(n) && n.typeName === "Module")
    : [];

  const stages: CompiledStageSpec[] = [];
  const eqHandles: SpectrumEqHandle[] = [];

  for (let idx = 0; idx < moduleNodes.length; idx++) {
    const mod = moduleNodes[idx];
    if (!mod) continue;

    const idVal = evalProp(mod.props.id, liveState, defaults);
    const id = typeof idVal === "string" && idVal.trim() ? idVal.trim() : `stage_${idx}`;
    const statementId = mod.statementId ?? id;

    const nameVal = evalProp(mod.props.name, liveState, defaults);
    const name = typeof nameVal === "string" && nameVal.trim() ? nameVal.trim() : id.toUpperCase();

    const accentVal = evalProp(mod.props.accent, liveState, defaults);
    const accent: ModuleAccent =
      typeof accentVal === "string" && VALID_ACCENT_SET.has(accentVal)
        ? (accentVal as ModuleAccent)
        : "amber";

    const bypassVarName = extractVarName(mod.props.bypassed);
    let bypassed = Boolean(evalProp(mod.props.bypassed, liveState, defaults));
    if (!bypassVarName && liveState[`bypass_${id}`] !== undefined) {
      bypassed = Boolean(unwrapStateVal(liveState[`bypass_${id}`]));
    }

    const rawControls = Array.isArray(mod.props.controls) ? mod.props.controls : [];
    const controls: CompiledStageControl[] = [];
    const params: Record<string, number | boolean> = {};

    for (const ctrl of rawControls) {
      if (!isElementNode(ctrl)) continue;
      const param = String(evalProp(ctrl.props.param, liveState, defaults) ?? "");
      if (!param) continue;

      if (ctrl.typeName === "Knob" || ctrl.typeName === "Fader") {
        const min = Number(evalProp(ctrl.props.min, liveState, defaults) ?? 0);
        const max = Number(evalProp(ctrl.props.max, liveState, defaults) ?? 100);
        const step = Number(evalProp(ctrl.props.step, liveState, defaults) ?? 1);
        const rawEval = evalProp(ctrl.props.value, liveState, defaults);
        const fallbackForm = unwrapStateVal(liveState[param]);
        const numeric =
          typeof rawEval === "number" && Number.isFinite(rawEval)
            ? rawEval
            : typeof fallbackForm === "number"
              ? fallbackForm
              : min;
        const clamped = clamp(
          numeric,
          Number.isFinite(min) ? min : -100,
          Number.isFinite(max) ? max : 20000,
        );
        params[param] = clamped;
        controls.push({
          kind: ctrl.typeName,
          param,
          varName: extractVarName(ctrl.props.value),
          label: String(evalProp(ctrl.props.label, liveState, defaults) ?? param),
          unit: String(evalProp(ctrl.props.unit, liveState, defaults) ?? ""),
          min: Number.isFinite(min) ? min : 0,
          max: Number.isFinite(max) ? max : 100,
          step: Number.isFinite(step) && step > 0 ? step : 1,
          value: clamped,
        });
      } else if (ctrl.typeName === "Toggle") {
        const boolVal = Boolean(evalProp(ctrl.props.value, liveState, defaults));
        params[param] = boolVal;
        controls.push({
          kind: "Toggle",
          param,
          varName: extractVarName(ctrl.props.value),
          label: String(evalProp(ctrl.props.label, liveState, defaults) ?? param),
          unit: "",
          min: 0,
          max: 1,
          step: 1,
          value: boolVal,
        });
      }
    }

    const resolved = resolveStageType(
      evalProp(mod.props.stageType, liveState, defaults),
      id,
      controls,
    );
    const stage: CompiledStageSpec = {
      id,
      statementId,
      name,
      accent,
      stageType: resolved.stageType,
      unsupported: resolved.unsupported,
      requestedStageType: resolved.requestedStageType,
      bypassed,
      bypassVarName,
      params,
      controls,
    };
    stages.push(stage);
    eqHandles.push(...deriveStageHandles(stage));
  }

  // Optional procedural Groove(...) source
  let source: CompiledGrooveSpec | null = null;
  const rawSource = parseResult.root.props.source;
  if (isElementNode(rawSource) && rawSource.typeName === "Groove") {
    const titleVal = evalProp(rawSource.props.title, liveState, defaults);
    const bpmVal = evalProp(rawSource.props.bpm, liveState, defaults);
    const instVal = evalProp(rawSource.props.instrument, liveState, defaults);
    const drumVal = evalProp(rawSource.props.drumStyle, liveState, defaults);
    const melody = String(evalProp(rawSource.props.melody, liveState, defaults) ?? "").trim();
    const bass = String(evalProp(rawSource.props.bass, liveState, defaults) ?? "").trim();
    const chords = String(evalProp(rawSource.props.chords, liveState, defaults) ?? "").trim();
    const swingVal = evalProp(rawSource.props.swing, liveState, defaults);

    if (melody.length > 0 || chords.length > 0) {
      const title = typeof titleVal === "string" && titleVal.trim() ? titleVal.trim() : "AI Groove";
      const bpm =
        typeof bpmVal === "number" && Number.isFinite(bpmVal)
          ? clamp(Math.round(bpmVal), 68, 180)
          : 124;
      const instrument: GrooveInstrument =
        typeof instVal === "string" && VALID_GROOVE_INSTRUMENT_SET.has(instVal)
          ? (instVal as GrooveInstrument)
          : "synth";
      const drumStyle: GrooveDrumStyle =
        typeof drumVal === "string" && VALID_GROOVE_DRUM_SET.has(drumVal)
          ? (drumVal as GrooveDrumStyle)
          : "swing";
      const swing =
        typeof swingVal === "number" && Number.isFinite(swingVal) ? clamp(swingVal, 0, 0.5) : 0;

      source = {
        signature: [title, bpm, instrument, drumStyle, melody, bass, chords, swing.toFixed(2)].join(
          "|",
        ),
        title,
        bpm,
        instrument,
        drumStyle,
        melody,
        bass,
        chords,
        swing,
      };
    }
  }

  const topologySignature = stages
    .map(
      (s) =>
        `${s.id}:${s.unsupported ? `unsupported(${s.requestedStageType ?? "?"})` : s.stageType}`,
    )
    .join(">");

  return { topologySignature, stages, eqHandles, source };
}

/** Exact 2nd-order RBJ biquad magnitude response (dB) matching WebAudio BiquadFilterNode. */
function biquadMagDb(
  type: "highpass" | "lowpass" | "notch" | "peaking" | "lowshelf" | "highshelf" | "bandpass",
  freqHz: number,
  fc: number,
  q: number,
  gainDb = 0,
  sampleRate = 48000,
): number {
  const safeFc = clamp(fc, 15, sampleRate * 0.46);
  const safeQ = clamp(q, 0.2, 24);
  const w0 = (2 * Math.PI * safeFc) / sampleRate;
  const cosw0 = Math.cos(w0);
  const sinw0 = Math.sin(w0);
  const alpha = sinw0 / (2 * safeQ);
  const A = 10 ** (gainDb / 40);

  let b0 = 1;
  let b1 = 0;
  let b2 = 0;
  let a0 = 1;
  let a1 = 0;
  let a2 = 0;

  switch (type) {
    case "highpass":
      b0 = (1 + cosw0) / 2;
      b1 = -(1 + cosw0);
      b2 = (1 + cosw0) / 2;
      a0 = 1 + alpha;
      a1 = -2 * cosw0;
      a2 = 1 - alpha;
      break;
    case "lowpass":
      b0 = (1 - cosw0) / 2;
      b1 = 1 - cosw0;
      b2 = (1 - cosw0) / 2;
      a0 = 1 + alpha;
      a1 = -2 * cosw0;
      a2 = 1 - alpha;
      break;
    case "notch":
      b0 = 1;
      b1 = -2 * cosw0;
      b2 = 1;
      a0 = 1 + alpha;
      a1 = -2 * cosw0;
      a2 = 1 - alpha;
      break;
    case "bandpass":
      b0 = alpha;
      b1 = 0;
      b2 = -alpha;
      a0 = 1 + alpha;
      a1 = -2 * cosw0;
      a2 = 1 - alpha;
      break;
    case "peaking":
      b0 = 1 + alpha * A;
      b1 = -2 * cosw0;
      b2 = 1 - alpha * A;
      a0 = 1 + alpha / A;
      a1 = -2 * cosw0;
      a2 = 1 - alpha / A;
      break;
    case "lowshelf": {
      const beta = Math.sqrt(Math.max(0.01, A)) / safeQ;
      b0 = A * (A + 1 - (A - 1) * cosw0 + beta * sinw0);
      b1 = 2 * A * (A - 1 - (A + 1) * cosw0);
      b2 = A * (A + 1 - (A - 1) * cosw0 - beta * sinw0);
      a0 = A + 1 + (A - 1) * cosw0 + beta * sinw0;
      a1 = -2 * (A - 1 + (A + 1) * cosw0);
      a2 = A + 1 + (A - 1) * cosw0 - beta * sinw0;
      break;
    }
    case "highshelf": {
      const beta = Math.sqrt(Math.max(0.01, A)) / safeQ;
      b0 = A * (A + 1 + (A - 1) * cosw0 + beta * sinw0);
      b1 = -2 * A * (A - 1 + (A + 1) * cosw0);
      b2 = A * (A + 1 + (A - 1) * cosw0 - beta * sinw0);
      a0 = A + 1 - (A - 1) * cosw0 + beta * sinw0;
      a1 = 2 * (A - 1 - (A + 1) * cosw0);
      a2 = A + 1 - (A - 1) * cosw0 - beta * sinw0;
      break;
    }
  }

  const w = (2 * Math.PI * clamp(freqHz, 10, sampleRate * 0.49)) / sampleRate;
  const cw = Math.cos(w);
  const c2w = Math.cos(2 * w);
  const sw = Math.sin(w);
  const s2w = Math.sin(2 * w);

  const numRe = (b0 + b1 * cw + b2 * c2w) / a0;
  const numIm = -(b1 * sw + b2 * s2w) / a0;
  const denRe = 1 + (a1 * cw + a2 * c2w) / a0;
  const denIm = -((a1 * sw + a2 * s2w) / a0);

  const magSq = (numRe * numRe + numIm * numIm) / Math.max(1e-12, denRe * denRe + denIm * denIm);
  return 10 * Math.log10(Math.max(1e-6, magSq));
}

/** Evaluates a single compiled DSP stage's frequency response (dB) at freqHz. */
export function evaluateStageTransferCurveDb(freqHz: number, stage: CompiledStageSpec): number {
  if (stage.bypassed || stage.unsupported) return 0;
  const p = stage.params;
  let db = 0;

  switch (stage.stageType) {
    case "highpass": {
      const fc = readNumParam(p, ["freq", "hpfFreq", "cutoff"], 120, 20, 4000);
      const q = readNumParam(p, ["q", "resonance"], Math.SQRT1_2, 0.3, 12);
      if (fc > 22) db += 2 * biquadMagDb("highpass", freqHz, fc, q);
      break;
    }
    case "lowpass": {
      const fc = readNumParam(p, ["freq", "cutoff", "tone"], 6000, 120, 18000);
      const q = readNumParam(p, ["q", "resonance"], 0.85, 0.3, 12);
      if (fc < 17500) db += biquadMagDb("lowpass", freqHz, fc, q);
      break;
    }
    case "notch":
      db += biquadMagDb(
        "notch",
        freqHz,
        readNumParam(p, ["freq", "cutoff"], 60, 25, 16000),
        readNumParam(p, ["q", "resonance"], 8, 1, 24),
      );
      break;
    case "peaking": {
      const gain = readNumParam(p, ["gain", "midGain"], 0, -24, 18);
      if (Math.abs(gain) > 0.05) {
        db += biquadMagDb(
          "peaking",
          freqHz,
          readNumParam(p, ["freq", "midFreq"], 1500, 35, 16000),
          readNumParam(p, ["q"], 1.8, 0.3, 16),
          gain,
        );
      }
      break;
    }
    case "lowshelf": {
      const gain = readNumParam(p, ["gain", "lowGain"], 0, -18, 15);
      if (Math.abs(gain) > 0.05) {
        db += biquadMagDb("lowshelf", freqHz, readNumParam(p, ["freq"], 180, 40, 1000), 0.75, gain);
      }
      break;
    }
    case "highshelf": {
      const gain = readNumParam(p, ["gain", "highGain"], 0, -18, 15);
      if (Math.abs(gain) > 0.05) {
        db += biquadMagDb(
          "highshelf",
          freqHz,
          readNumParam(p, ["freq"], 5500, 1500, 14000),
          0.75,
          gain,
        );
      }
      break;
    }
    case "bandpass": {
      const mix = readNumParam(p, ["mix", "radioMix"], 82, 0, 100) / 100;
      if (mix > 0.01) {
        const bpDb =
          biquadMagDb(
            "bandpass",
            freqHz,
            readNumParam(p, ["freq"], 1350, 200, 6000),
            readNumParam(p, ["q"], 2.2, 0.5, 10),
          ) + 3.5;
        const blended = 1 - mix * 0.92 + mix * 10 ** (bpDb / 20);
        db += 20 * Math.log10(Math.max(0.03, blended));
      }
      break;
    }
    case "eq3": {
      const low = readNumParam(p, ["lowGain", "low"], 0, -18, 15);
      const midF = readNumParam(p, ["midFreq"], 1800, 250, 6500);
      const mid = readNumParam(p, ["midGain", "mid"], 0, -15, 15);
      const high = readNumParam(p, ["highGain", "high"], 0, -15, 15);
      if (Math.abs(low) > 0.05) db += biquadMagDb("lowshelf", freqHz, 220, 0.75, low);
      if (Math.abs(mid) > 0.05) db += biquadMagDb("peaking", freqHz, midF, 1.4, mid);
      if (Math.abs(high) > 0.05) db += biquadMagDb("highshelf", freqHz, 5500, 0.75, high);
      break;
    }
    case "saturator": {
      const drive = readNumParam(p, ["drive", "tapeDrive"], 45, 0, 100) / 100;
      const tone = readNumParam(p, ["tone"], 17500 - drive * 9200, 1200, 18000);
      if (drive > 0.02) {
        const oct = Math.log2(freqHz / 220);
        db += drive * 1.8 * Math.exp(-(oct * oct) / 0.85);
        if (tone < 16500)
          db += biquadMagDb("lowpass", freqHz, tone, 0.65) * Math.min(1, drive * 1.15);
      }
      break;
    }
    case "lofi": {
      const drive = readNumParam(p, ["drive", "tapeDrive"], 55, 0, 100) / 100;
      const tone = readNumParam(p, ["tone"], 4200, 900, 14000);
      const oct = Math.log2(freqHz / 240);
      db +=
        biquadMagDb("lowpass", freqHz, tone, 0.7) * 0.75 +
        drive * 1.5 * Math.exp(-(oct * oct) / 0.9);
      break;
    }
    case "delay": {
      const mix = readNumParam(p, ["mix"], 30, 0, 100) / 100;
      const timeMs = readNumParam(p, ["time"], 120, 10, 900);
      const damp = readNumParam(p, ["damp"], 3800, 400, 14000);
      if (mix > 0.05 && freqHz < damp) {
        db += Math.cos((2 * Math.PI * freqHz * timeMs) / 1000) * mix * 1.4;
      }
      break;
    }
    case "reverb": {
      const mix = readNumParam(p, ["mix"], 36, 0, 100) / 100;
      const damp = readNumParam(p, ["damp", "tone"], 6200, 1200, 14000);
      if (mix > 0.04) {
        const oct = Math.log2(freqHz / 420);
        db += mix * 1.35 * Math.exp(-(oct * oct) / 1.6);
        if (damp < 13000) db += biquadMagDb("lowpass", freqHz, damp, 0.65) * mix * 0.42;
      }
      break;
    }
    case "chorus": {
      const mix = readNumParam(p, ["mix"], 48, 0, 100) / 100;
      const depth = readNumParam(p, ["depth"], 55, 0, 100) / 100;
      const tone = readNumParam(p, ["tone", "damp"], 9500, 1500, 16000);
      if (mix > 0.04) {
        db += Math.cos(Math.log2(Math.max(40, freqHz) / 180) * Math.PI * 1.8) * mix * depth * 1.1;
        if (tone < 15000) db += biquadMagDb("lowpass", freqHz, tone, 0.7) * mix * 0.3;
      }
      break;
    }
    case "phaser": {
      const mix = readNumParam(p, ["mix"], 62, 0, 100) / 100;
      const fb = readNumParam(p, ["feedback"], 58, 0, 82) / 100;
      const depth = readNumParam(p, ["depth"], 72, 0, 100) / 100;
      if (mix > 0.04) {
        const notches = [420, 1120, 2450];
        for (const nhz of notches) {
          const oct = Math.log2(Math.max(40, freqHz) / nhz);
          db -= Math.exp(-(oct * oct) / 0.09) * mix * (2.8 + fb * 5.2) * (0.45 + depth * 0.55);
        }
      }
      break;
    }
    case "tremolo": {
      const mix = readNumParam(p, ["mix"], 75, 0, 100) / 100;
      const depth = readNumParam(p, ["depth"], 58, 0, 100) / 100;
      db -= mix * depth * 1.6;
      break;
    }
    case "gain":
      db += readNumParam(p, ["gain", "outputGain"], 0, -18, 15) * 0.45;
      break;
    case "compressor":
      break;
    default:
      assertNever(stage.stageType);
  }

  return clamp(db, -34, 18);
}

/** Evaluates summed frequency response (dB) of a compiled OpenUI DSP graph at freqHz. */
export function evaluateCompiledTransferCurveDb(freqHz: number, graph: CompiledGraphSpec): number {
  let db = 0;
  for (const stage of graph.stages) {
    db += evaluateStageTransferCurveDb(freqHz, stage);
  }
  return clamp(db, -34, 18);
}

const CREATIVE_STAGE_SET = new Set<DspStageType>([
  "bandpass",
  "delay",
  "reverb",
  "chorus",
  "phaser",
  "tremolo",
  "lofi",
]);

export function isCreativeFxGraph(graph: CompiledGraphSpec): boolean {
  const active = graph.stages.filter((s) => !s.bypassed && !s.unsupported);
  return (
    active.some((s) => CREATIVE_STAGE_SET.has(s.stageType)) ||
    active.filter((s) => s.stageType === "lowpass").length >= 2
  );
}

function formatCompactHz(hz: number): string {
  return hz >= 1000
    ? `${(hz / 1000).toFixed(hz >= 10000 ? 0 : 1)}kHz`
    : `${Math.round(hz / 10) * 10}Hz`;
}

export function summarizeCreativeTopology(graph: CompiledGraphSpec): CreativeTopologySummary {
  const active = graph.stages.filter((s) => !s.bypassed && !s.unsupported);
  const steps = 64;
  const logMin = Math.log10(35);
  const logMax = Math.log10(16000);
  const freqs: number[] = [];
  const mags: number[] = [];
  let peakDb = -Infinity;

  for (let i = 0; i <= steps; i++) {
    const f = 10 ** (logMin + (i / steps) * (logMax - logMin));
    const m = evaluateCompiledTransferCurveDb(f, graph);
    freqs.push(f);
    mags.push(m);
    if (m > peakDb) peakDb = m;
  }

  const threshold = peakDb - 9;
  const lowIdx = mags.findIndex((m) => m >= threshold);
  let highIdx = steps;
  for (let i = steps; i >= 0; i--) {
    if ((mags[i] ?? -100) >= threshold) {
      highIdx = i;
      break;
    }
  }
  const lowHz = freqs[Math.max(lowIdx, 0)] ?? 35;
  const highHz = freqs[highIdx] ?? 16000;

  const find = (t: DspStageType) => active.find((s) => s.stageType === t);
  const reverb = find("reverb");
  const phaser = find("phaser");
  const tremolo = find("tremolo");
  const chorus = find("chorus");
  const delay = find("delay");
  const lofi = find("lofi");
  const bp = find("bandpass");
  const sat = find("saturator");

  let fxTag = "CREATIVE FX";
  if (phaser)
    fxTag = `PHASER ${readNumParam(phaser.params, ["rate", "freq"], 0.45, 0.06, 6).toFixed(2)}Hz`;
  else if (tremolo)
    fxTag = `${readNumParam(tremolo.params, ["stereo"], 50, 0, 100) <= 20 ? "PUMP" : "AUTOPAN"} ${readNumParam(tremolo.params, ["rate", "freq"], 2.0, 0.25, 12).toFixed(1)}Hz`;
  else if (reverb)
    fxTag = `REVERB ${readNumParam(reverb.params, ["decay", "size", "time"], 2.2, 0.3, 6).toFixed(1)}s`;
  else if (chorus)
    fxTag = `CHORUS ${readNumParam(chorus.params, ["rate", "freq"], 1.2, 0.1, 6).toFixed(1)}Hz`;
  else if (delay)
    fxTag = `DELAY ${Math.round(readNumParam(delay.params, ["time", "delayMs"], 140, 10, 1400))}ms`;
  else if (lofi)
    fxTag = `LO-FI ${Math.round(readNumParam(lofi.params, ["drive", "tapeDrive"], 58, 0, 100))}%`;
  else if (bp) {
    fxTag = `BP ${formatCompactHz(readNumParam(bp.params, ["freq"], 1350, 220, 6000))} Q${readNumParam(bp.params, ["q"], 2.2, 0.5, 10).toFixed(1)}`;
  } else if (sat) {
    fxTag = `DRIVE ${Math.round(readNumParam(sat.params, ["drive", "tapeDrive"], 50, 0, 100))}%`;
  }

  return {
    stageCount: graph.stages.length,
    bandwidthLabel: `${formatCompactHz(lowHz)}–${formatCompactHz(highHz)}`,
    fxTag,
  };
}
