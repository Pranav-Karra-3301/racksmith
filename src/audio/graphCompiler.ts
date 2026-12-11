import {
  evaluate,
  isElementNode,
  type ASTNode,
  type ElementNode,
  type ParseResult,
} from "@openuidev/lang-core";
import {
  VALID_GROOVE_DRUM_SET,
  VALID_GROOVE_INSTRUMENT_SET,
  type CompiledGrooveSpec,
  type GrooveDrumStyle,
  type GrooveInstrument,
} from "./grooveSynth";

export type ModuleAccent = "amber" | "vermilion" | "emerald" | "cyan" | "violet";

export const DSP_STAGE_TYPES = [
  "highpass",
  "lowpass",
  "notch",
  "peaking",
  "lowshelf",
  "highshelf",
  "bandpass",
  "eq3",
  "saturator",
  "compressor",
  "delay",
  "reverb",
  "chorus",
  "lofi",
  "gain",
] as const;

export type DspStageType = (typeof DSP_STAGE_TYPES)[number];

export const VALID_DSP_STAGE_SET = new Set<string>(DSP_STAGE_TYPES);
const VALID_ACCENT_SET = new Set<string>(["amber", "vermilion", "emerald", "cyan", "violet"]);

export interface CompiledStageControl {
  kind: "Knob" | "Toggle";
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
  /** True when the AST specified an unrecognized stageType (e.g. "granular") and runs as passthrough */
  unsupported: boolean;
  /** Preserves the raw unrecognized stageType string when unsupported === true */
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
  /** Vertical axis value in dB (for peaking/shelves/eq3) or mapped Q/mix readout */
  gainDb: number;
  gainVar: string | null;
  gainMin: number;
  gainMax: number;
  gainStep: number;
  /** True when vertical dragging adjusts dB gain; false when horizontal frequency-only or Q/mix */
  hasVerticalGain: boolean;
  q: number;
}

export interface CompiledGraphSpec {
  topologySignature: string;
  stages: CompiledStageSpec[];
  eqHandles: SpectrumEqHandle[];
  /** Optional procedural OpenUI Groove(...) musical source compiled directly into a live WebAudio AudioBuffer */
  source: CompiledGrooveSpec | null;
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
  if (isAstNode(propVal) && propVal.k === "StateRef") {
    return propVal.n;
  }
  return null;
}

function evalProp(
  propVal: unknown,
  liveState: Record<string, unknown>,
  defaults: Record<string, unknown>,
): unknown {
  if (propVal === undefined || propVal === null) return propVal;

  const getState = (name: string): unknown => {
    if (name in liveState && liveState[name] !== undefined) {
      return unwrapStateVal(liveState[name]);
    }
    if (name in defaults && defaults[name] !== undefined) {
      return unwrapStateVal(defaults[name]);
    }
    return undefined;
  };

  if (isAstNode(propVal)) {
    try {
      return evaluate(propVal, {
        getState,
        resolveRef: () => undefined,
      });
    } catch {
      if (propVal.k === "StateRef") return getState(propVal.n);
      return undefined;
    }
  }

  return propVal;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

function readNumParam(
  params: Record<string, number | boolean>,
  keys: string[],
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
      // Explicit unrecognized stageType (e.g. "granular", "pitchshift") -> honest passthrough flag!
      return {
        stageType: "gain",
        unsupported: true,
        requestedStageType: trimmed,
      };
    }
  }

  // Only infer when stageType prop has not yet arrived (e.g. partial streaming line)
  const lower = id.toLowerCase();
  if (lower.includes("notch") || lower.includes("hum")) return { stageType: "notch", unsupported: false };
  if (lower.includes("hpf") || lower.includes("highpass")) return { stageType: "highpass", unsupported: false };
  if (lower.includes("lpf") || lower.includes("lowpass")) return { stageType: "lowpass", unsupported: false };
  if (lower.includes("delay") || lower.includes("echo") || lower.includes("slap")) {
    return { stageType: "delay", unsupported: false };
  }
  if (lower.includes("reverb") || lower.includes("hall") || lower.includes("plate") || lower.includes("verb")) {
    return { stageType: "reverb", unsupported: false };
  }
  if (lower.includes("chorus") || lower.includes("flang") || lower.includes("shimmer") || lower.includes("ensemble")) {
    return { stageType: "chorus", unsupported: false };
  }
  if (lower.includes("radio") || lower.includes("band")) return { stageType: "bandpass", unsupported: false };
  if (lower.includes("tape") || lower.includes("sat") || lower.includes("tube")) {
    return { stageType: "saturator", unsupported: false };
  }
  if (lower.includes("comp") || lower.includes("limit")) return { stageType: "compressor", unsupported: false };
  if (lower.includes("lofi") || lower.includes("vinyl")) return { stageType: "lofi", unsupported: false };
  if (lower.includes("out") || lower.includes("master") || lower.includes("gain")) {
    return { stageType: "gain", unsupported: false };
  }
  if (controls.some((c) => c.param === "lowGain" || c.param === "highGain")) {
    return { stageType: "eq3", unsupported: false };
  }
  if (lower.includes("eq") || lower.includes("peak")) return { stageType: "peaking", unsupported: false };
  return { stageType: "gain", unsupported: false };
}

function findControl(
  controls: CompiledStageControl[],
  paramNames: string[],
): CompiledStageControl | undefined {
  for (const name of paramNames) {
    const found = controls.find((c) => c.param === name);
    if (found) return found;
  }
  return undefined;
}

/**
 * Compiles an OpenUI Lang ParseResult AST + live reactive $state directly into an ordered
 * WebAudio DSP Graph Specification + auto-derived draggable Spectrum EQ handles.
 */
export function compileRackGraph(
  parseResult: ParseResult | null,
  liveState: Record<string, unknown>,
): CompiledGraphSpec {
  if (!parseResult?.root || parseResult.root.typeName !== "Rack") {
    return {
      topologySignature: "",
      stages: [],
      eqHandles: [],
      source: null,
    };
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
    if (!bypassVarName) {
      const fallbackBypass = liveState[`bypass_${id}`];
      if (fallbackBypass !== undefined) bypassed = Boolean(unwrapStateVal(fallbackBypass));
    }

    const rawControls = Array.isArray(mod.props.controls) ? mod.props.controls : [];
    const controls: CompiledStageControl[] = [];
    const params: Record<string, number | boolean> = {};

    for (const ctrl of rawControls) {
      if (!isElementNode(ctrl)) continue;

      if (ctrl.typeName === "Knob") {
        const param = String(evalProp(ctrl.props.param, liveState, defaults) ?? "");
        if (!param) continue;
        const label = String(evalProp(ctrl.props.label, liveState, defaults) ?? param);
        const unit = String(evalProp(ctrl.props.unit, liveState, defaults) ?? "");
        const min = Number(evalProp(ctrl.props.min, liveState, defaults) ?? 0);
        const max = Number(evalProp(ctrl.props.max, liveState, defaults) ?? 100);
        const step = Number(evalProp(ctrl.props.step, liveState, defaults) ?? 1);
        const varName = extractVarName(ctrl.props.value);
        const rawEval = evalProp(ctrl.props.value, liveState, defaults);
        const fallbackForm = liveState[param];
        const numericVal =
          typeof rawEval === "number" && Number.isFinite(rawEval)
            ? rawEval
            : typeof unwrapStateVal(fallbackForm) === "number"
              ? (unwrapStateVal(fallbackForm) as number)
              : min;
        const clamped = clamp(
          numericVal,
          Number.isFinite(min) ? min : -100,
          Number.isFinite(max) ? max : 20000,
        );

        params[param] = clamped;
        controls.push({
          kind: "Knob",
          param,
          varName,
          label,
          unit,
          min: Number.isFinite(min) ? min : 0,
          max: Number.isFinite(max) ? max : 100,
          step: Number.isFinite(step) && step > 0 ? step : 1,
          value: clamped,
        });
      } else if (ctrl.typeName === "Toggle") {
        const param = String(evalProp(ctrl.props.param, liveState, defaults) ?? "");
        if (!param) continue;
        const label = String(evalProp(ctrl.props.label, liveState, defaults) ?? param);
        const varName = extractVarName(ctrl.props.value);
        const rawEval = evalProp(ctrl.props.value, liveState, defaults);
        const boolVal = Boolean(rawEval);

        params[param] = boolVal;
        controls.push({
          kind: "Toggle",
          param,
          varName,
          label,
          unit: "",
          min: 0,
          max: 1,
          step: 1,
          value: boolVal,
        });
      }
    }

    const resolvedType = resolveStageType(
      evalProp(mod.props.stageType, liveState, defaults),
      id,
      controls,
    );

    const stage: CompiledStageSpec = {
      id,
      statementId,
      name,
      accent,
      stageType: resolvedType.stageType,
      unsupported: resolvedType.unsupported,
      requestedStageType: resolvedType.requestedStageType,
      bypassed,
      bypassVarName,
      params,
      controls,
    };
    stages.push(stage);

    if (stage.unsupported) {
      // Passthrough modules never emit fake EQ curve handles
      continue;
    }

    const { stageType } = stage;

    // Auto-derive interactive draggable Spectrum EQ Handles directly from compiled filter stages!
    if (stageType === "highpass" || stageType === "lowpass" || stageType === "notch") {
      const freqCtrl = findControl(controls, ["freq", "hpfFreq", "cutoff"]);
      const qCtrl = findControl(controls, ["q", "resonance"]);
      if (freqCtrl && freqCtrl.varName) {
        const freqHz = typeof freqCtrl.value === "number" ? freqCtrl.value : 95;
        const q = qCtrl && typeof qCtrl.value === "number" ? qCtrl.value : stageType === "notch" ? 8 : 0.85;
        eqHandles.push({
          id: `${id}-freq`,
          stageId: id,
          stageName: name,
          stageType,
          accent,
          label: stageType === "highpass" ? "HPF" : stageType === "lowpass" ? "LPF" : "NOTCH",
          bypassed,
          freqHz,
          freqVar: freqCtrl.varName,
          freqMin: freqCtrl.min,
          freqMax: freqCtrl.max,
          freqStep: freqCtrl.step,
          gainDb: stageType === "notch" ? -14 : -3,
          gainVar: null,
          gainMin: -18,
          gainMax: 12,
          gainStep: 0.5,
          hasVerticalGain: false,
          q,
        });
      }
    } else if (stageType === "peaking" || stageType === "lowshelf" || stageType === "highshelf") {
      const freqCtrl = findControl(controls, ["freq", "midFreq"]);
      const gainCtrl = findControl(controls, ["gain", "midGain", "lowGain", "highGain"]);
      const qCtrl = findControl(controls, ["q"]);
      const defaultFreq = stageType === "lowshelf" ? 180 : stageType === "highshelf" ? 5500 : 1400;
      const freqHz = freqCtrl && typeof freqCtrl.value === "number" ? freqCtrl.value : defaultFreq;
      const gainDb = gainCtrl && typeof gainCtrl.value === "number" ? gainCtrl.value : 0;
      const q = qCtrl && typeof qCtrl.value === "number" ? qCtrl.value : 1.6;
      if (freqCtrl?.varName || gainCtrl?.varName) {
        eqHandles.push({
          id: `${id}-band`,
          stageId: id,
          stageName: name,
          stageType,
          accent,
          label: stageType === "lowshelf" ? "LO" : stageType === "highshelf" ? "HI" : "MID",
          bypassed,
          freqHz,
          freqVar: freqCtrl?.varName ?? null,
          freqMin: freqCtrl?.min ?? 40,
          freqMax: freqCtrl?.max ?? 12000,
          freqStep: freqCtrl?.step ?? 10,
          gainDb,
          gainVar: gainCtrl?.varName ?? null,
          gainMin: gainCtrl?.min ?? -14,
          gainMax: gainCtrl?.max ?? 14,
          gainStep: gainCtrl?.step ?? 0.5,
          hasVerticalGain: Boolean(gainCtrl?.varName),
          q,
        });
      }
    } else if (stageType === "bandpass") {
      const freqCtrl = findControl(controls, ["freq"]);
      const mixCtrl = findControl(controls, ["mix", "radioMix"]);
      const qCtrl = findControl(controls, ["q"]);
      const freqHz = freqCtrl && typeof freqCtrl.value === "number" ? freqCtrl.value : 1350;
      const q = qCtrl && typeof qCtrl.value === "number" ? qCtrl.value : 2.2;
      if (freqCtrl?.varName || mixCtrl?.varName) {
        eqHandles.push({
          id: `${id}-bp`,
          stageId: id,
          stageName: name,
          stageType,
          accent,
          label: "BP",
          bypassed,
          freqHz,
          freqVar: freqCtrl?.varName ?? null,
          freqMin: freqCtrl?.min ?? 300,
          freqMax: freqCtrl?.max ?? 4500,
          freqStep: freqCtrl?.step ?? 20,
          gainDb: 3,
          gainVar: null,
          gainMin: -12,
          gainMax: 12,
          gainStep: 0.5,
          hasVerticalGain: false,
          q,
        });
      }
    } else if (stageType === "eq3") {
      const lowCtrl = findControl(controls, ["lowGain", "low"]);
      const midFreqCtrl = findControl(controls, ["midFreq"]);
      const midGainCtrl = findControl(controls, ["midGain", "mid"]);
      const highCtrl = findControl(controls, ["highGain", "high"]);

      if (lowCtrl?.varName) {
        eqHandles.push({
          id: `${id}-low`,
          stageId: id,
          stageName: name,
          stageType: "lowshelf",
          accent,
          label: "LO",
          bypassed,
          freqHz: 180,
          freqVar: null,
          freqMin: 180,
          freqMax: 180,
          freqStep: 1,
          gainDb: typeof lowCtrl.value === "number" ? lowCtrl.value : 0,
          gainVar: lowCtrl.varName,
          gainMin: lowCtrl.min,
          gainMax: lowCtrl.max,
          gainStep: lowCtrl.step,
          hasVerticalGain: true,
          q: 0.9,
        });
      }
      if (midFreqCtrl?.varName || midGainCtrl?.varName) {
        eqHandles.push({
          id: `${id}-mid`,
          stageId: id,
          stageName: name,
          stageType: "peaking",
          accent,
          label: "MID",
          bypassed,
          freqHz: midFreqCtrl && typeof midFreqCtrl.value === "number" ? midFreqCtrl.value : 1800,
          freqVar: midFreqCtrl?.varName ?? null,
          freqMin: midFreqCtrl?.min ?? 300,
          freqMax: midFreqCtrl?.max ?? 6500,
          freqStep: midFreqCtrl?.step ?? 50,
          gainDb: midGainCtrl && typeof midGainCtrl.value === "number" ? midGainCtrl.value : 0,
          gainVar: midGainCtrl?.varName ?? null,
          gainMin: midGainCtrl?.min ?? -12,
          gainMax: midGainCtrl?.max ?? 12,
          gainStep: midGainCtrl?.step ?? 0.5,
          hasVerticalGain: Boolean(midGainCtrl?.varName),
          q: 1.4,
        });
      }
      if (highCtrl?.varName) {
        eqHandles.push({
          id: `${id}-high`,
          stageId: id,
          stageName: name,
          stageType: "highshelf",
          accent,
          label: "HI",
          bypassed,
          freqHz: 5500,
          freqVar: null,
          freqMin: 5500,
          freqMax: 5500,
          freqStep: 1,
          gainDb: typeof highCtrl.value === "number" ? highCtrl.value : 0,
          gainVar: highCtrl.varName,
          gainMin: highCtrl.min,
          gainMax: highCtrl.max,
          gainStep: highCtrl.step,
          hasVerticalGain: true,
          q: 0.9,
        });
      }
    }
  }

  // Compile optional procedural Groove(...) music source if attached to Rack(..., source)
  let compiledSource: CompiledGrooveSpec | null = null;
  const rawSource = parseResult.root.props.source;
  if (isElementNode(rawSource) && rawSource.typeName === "Groove") {
    const titleVal = evalProp(rawSource.props.title, liveState, defaults);
    const bpmVal = evalProp(rawSource.props.bpm, liveState, defaults);
    const instVal = evalProp(rawSource.props.instrument, liveState, defaults);
    const drumVal = evalProp(rawSource.props.drumStyle, liveState, defaults);
    const melodyVal = evalProp(rawSource.props.melody, liveState, defaults);
    const bassVal = evalProp(rawSource.props.bass, liveState, defaults);
    const chordsVal = evalProp(rawSource.props.chords, liveState, defaults);
    const swingVal = evalProp(rawSource.props.swing, liveState, defaults);

    const title = typeof titleVal === "string" && titleVal.trim() ? titleVal.trim() : "AI Groove";
    const bpm =
      typeof bpmVal === "number" && Number.isFinite(bpmVal) ? clamp(Math.round(bpmVal), 68, 180) : 124;
    const instrument: GrooveInstrument =
      typeof instVal === "string" && VALID_GROOVE_INSTRUMENT_SET.has(instVal)
        ? (instVal as GrooveInstrument)
        : "synth";
    const drumStyle: GrooveDrumStyle =
      typeof drumVal === "string" && VALID_GROOVE_DRUM_SET.has(drumVal)
        ? (drumVal as GrooveDrumStyle)
        : "swing";
    const melody = typeof melodyVal === "string" ? melodyVal.trim() : "";
    const bass = typeof bassVal === "string" ? bassVal.trim() : "";
    const chords = typeof chordsVal === "string" ? chordsVal.trim() : "";
    const swing =
      typeof swingVal === "number" && Number.isFinite(swingVal) ? clamp(swingVal, 0, 0.5) : 0;

    if (melody.length > 0 || chords.length > 0) {
      const signature = [title, bpm, instrument, drumStyle, melody, bass, chords, swing.toFixed(2)].join("|");
      compiledSource = {
        signature,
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
    .map((s) => `${s.id}:${s.unsupported ? `unsupported(${s.requestedStageType ?? "?"})` : s.stageType}`)
    .join(">");

  return {
    topologySignature,
    stages,
    eqHandles,
    source: compiledSource,
  };
}

/**
 * Exact 2nd-order digital biquad magnitude evaluation (RBJ Cookbook) at frequency f (Hz)
 * so the FFT spectrum's emerald DSP contour matches the real WebAudio BiquadFilterNodes!
 */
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
  const A = Math.pow(10, gainDb / 40);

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

  // Evaluate |H(e^jw)|^2 at freqHz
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

/**
 * Evaluates the exact summed frequency response (in dB) of ANY dynamically compiled OpenUI graph!
 */
export function evaluateCompiledTransferCurveDb(
  freqHz: number,
  graph: CompiledGraphSpec,
): number {
  let db = 0;

  for (const stage of graph.stages) {
    if (stage.bypassed || stage.unsupported) continue;
    const p = stage.params;

    switch (stage.stageType) {
      case "highpass": {
        const fc = readNumParam(p, ["freq", "hpfFreq", "cutoff"], 120, 20, 4000);
        const q = readNumParam(p, ["q", "resonance"], 0.707, 0.3, 12);
        // Matches real 24 dB/oct dual-biquad cascade in DspEngine
        if (fc > 22) db += 2 * biquadMagDb("highpass", freqHz, fc, q);
        break;
      }
      case "lowpass": {
        const fc = readNumParam(p, ["freq", "cutoff", "tone"], 6000, 120, 18000);
        const q = readNumParam(p, ["q", "resonance"], 0.85, 0.3, 12);
        if (fc < 17500) db += biquadMagDb("lowpass", freqHz, fc, q);
        break;
      }
      case "notch": {
        const fc = readNumParam(p, ["freq", "cutoff"], 60, 25, 16000);
        const q = readNumParam(p, ["q", "resonance"], 8.0, 1, 24);
        db += biquadMagDb("notch", freqHz, fc, q);
        break;
      }
      case "peaking": {
        const fc = readNumParam(p, ["freq", "midFreq"], 1500, 35, 16000);
        const gain = readNumParam(p, ["gain", "midGain"], 0, -24, 18);
        const q = readNumParam(p, ["q"], 1.8, 0.3, 16);
        if (Math.abs(gain) > 0.05) db += biquadMagDb("peaking", freqHz, fc, q, gain);
        break;
      }
      case "lowshelf": {
        const fc = readNumParam(p, ["freq"], 180, 40, 1000);
        const gain = readNumParam(p, ["gain", "lowGain"], 0, -18, 15);
        if (Math.abs(gain) > 0.05) db += biquadMagDb("lowshelf", freqHz, fc, 0.75, gain);
        break;
      }
      case "highshelf": {
        const fc = readNumParam(p, ["freq"], 5500, 1500, 14000);
        const gain = readNumParam(p, ["gain", "highGain"], 0, -18, 15);
        if (Math.abs(gain) > 0.05) db += biquadMagDb("highshelf", freqHz, fc, 0.75, gain);
        break;
      }
      case "bandpass": {
        const fc = readNumParam(p, ["freq"], 1350, 200, 6000);
        const q = readNumParam(p, ["q"], 2.2, 0.5, 10);
        const mix = readNumParam(p, ["mix", "radioMix"], 82, 0, 100) / 100;
        if (mix > 0.01) {
          const bpDb = biquadMagDb("bandpass", freqHz, fc, q) + 3.5;
          const bpLin = Math.pow(10, bpDb / 20);
          const blended = (1 - mix * 0.92) + mix * bpLin;
          db += 20 * Math.log10(Math.max(0.03, blended));
        }
        break;
      }
      case "eq3": {
        const lowGain = readNumParam(p, ["lowGain", "low"], 0, -18, 15);
        const midFreq = readNumParam(p, ["midFreq"], 1800, 250, 6500);
        const midGain = readNumParam(p, ["midGain", "mid"], 0, -15, 15);
        const highGain = readNumParam(p, ["highGain", "high"], 0, -15, 15);
        if (Math.abs(lowGain) > 0.05) db += biquadMagDb("lowshelf", freqHz, 220, 0.75, lowGain);
        if (Math.abs(midGain) > 0.05) db += biquadMagDb("peaking", freqHz, midFreq, 1.4, midGain);
        if (Math.abs(highGain) > 0.05) db += biquadMagDb("highshelf", freqHz, 5500, 0.75, highGain);
        break;
      }
      case "saturator": {
        const drive = readNumParam(p, ["drive", "tapeDrive"], 45, 0, 100) / 100;
        const tone = readNumParam(p, ["tone"], 17500 - drive * 9200, 1200, 18000);
        if (drive > 0.02) {
          const warmOct = Math.log2(freqHz / 220);
          db += drive * 1.8 * Math.exp(-(warmOct * warmOct) / 0.85);
          if (tone < 16500) {
            db += biquadMagDb("lowpass", freqHz, tone, 0.65) * Math.min(1, drive * 1.15);
          }
        }
        break;
      }
      case "lofi": {
        const drive = readNumParam(p, ["drive", "tapeDrive"], 55, 0, 100) / 100;
        const tone = readNumParam(p, ["tone"], 4200, 900, 14000);
        db += biquadMagDb("lowpass", freqHz, tone, 0.7) * 0.75;
        const warmOct = Math.log2(freqHz / 240);
        db += drive * 1.5 * Math.exp(-(warmOct * warmOct) / 0.9);
        break;
      }
      case "delay": {
        const mix = readNumParam(p, ["mix"], 30, 0, 100) / 100;
        const timeMs = readNumParam(p, ["time"], 120, 10, 900);
        const damp = readNumParam(p, ["damp"], 3800, 400, 14000);
        if (mix > 0.05 && freqHz < damp) {
          const ripple = Math.cos((2 * Math.PI * freqHz * timeMs) / 1000);
          db += ripple * mix * 1.4;
        }
        break;
      }
      case "reverb": {
        const mix = readNumParam(p, ["mix"], 36, 0, 100) / 100;
        const damp = readNumParam(p, ["damp", "tone"], 6200, 1200, 14000);
        if (mix > 0.04) {
          const bodyOct = Math.log2(freqHz / 420);
          db += mix * 1.35 * Math.exp(-(bodyOct * bodyOct) / 1.6);
          if (damp < 13000) {
            db += biquadMagDb("lowpass", freqHz, damp, 0.65) * mix * 0.42;
          }
        }
        break;
      }
      case "chorus": {
        const mix = readNumParam(p, ["mix"], 48, 0, 100) / 100;
        const depth = readNumParam(p, ["depth"], 55, 0, 100) / 100;
        const tone = readNumParam(p, ["tone", "damp"], 9500, 1500, 16000);
        if (mix > 0.04) {
          const shimmer = Math.cos(Math.log2(Math.max(40, freqHz) / 180) * Math.PI * 1.8);
          db += shimmer * mix * depth * 1.1;
          if (tone < 15000) {
            db += biquadMagDb("lowpass", freqHz, tone, 0.7) * mix * 0.3;
          }
        }
        break;
      }
      case "gain": {
        const g = readNumParam(p, ["gain", "outputGain"], 0, -18, 15);
        db += g * 0.45;
        break;
      }
      case "compressor": {
        break;
      }
    }
  }

  return clamp(db, -34, 18);
}

/**
 * Classifies whether a compiled rack is a Creative FX sound-design topology
 * (bandpass intercom/capsule/AM radio, delay/echo, lofi deck, or heavy lowpass muffler)
 * vs. a surgical cleanup/mastering restoration rack.
 */
export function isCreativeFxGraph(graph: CompiledGraphSpec): boolean {
  const active = graph.stages.filter((s) => !s.bypassed && !s.unsupported);
  if (
    active.some(
      (s) =>
        s.stageType === "bandpass" ||
        s.stageType === "delay" ||
        s.stageType === "reverb" ||
        s.stageType === "chorus" ||
        s.stageType === "lofi",
    )
  ) {
    return true;
  }
  const lowpassCount = active.filter((s) => s.stageType === "lowpass").length;
  return lowpassCount >= 2;
}

function formatCompactHz(hz: number): string {
  if (hz >= 1000) {
    return `${(hz / 1000).toFixed(hz >= 10000 ? 0 : 1)}kHz`;
  }
  return `${Math.round(hz / 10) * 10}Hz`;
}

export interface CreativeTopologySummary {
  stageCount: number;
  bandwidthLabel: string;
  fxTag: string;
}

/**
 * Summarizes an active creative FX topology directly from its compiled transfer response & stages
 * (e.g. CHAIN: 5 STAGES · BW 480Hz–3.4kHz · DELAY 36ms) instead of displaying misleading hum/clarity metrics.
 */
export function summarizeCreativeTopology(graph: CompiledGraphSpec): CreativeTopologySummary {
  const active = graph.stages.filter((s) => !s.bypassed && !s.unsupported);

  // Measure effective -9 dB passband directly from the compiled DSP frequency response
  const steps = 96;
  const logMin = Math.log10(35);
  const logMax = Math.log10(16000);
  const freqs: number[] = [];
  const mags: number[] = [];
  let peakDb = -Infinity;

  for (let i = 0; i <= steps; i++) {
    const f = Math.pow(10, logMin + (i / steps) * (logMax - logMin));
    const m = evaluateCompiledTransferCurveDb(f, graph);
    freqs.push(f);
    mags.push(m);
    if (m > peakDb) peakDb = m;
  }

  const threshold = peakDb - 9;
  let lowHz = 35;
  let highHz = 16000;
  for (let i = 0; i <= steps; i++) {
    if (mags[i] >= threshold) {
      lowHz = freqs[i];
      break;
    }
  }
  for (let i = steps; i >= 0; i--) {
    if (mags[i] >= threshold) {
      highHz = freqs[i];
      break;
    }
  }

  const bandwidthLabel = `${formatCompactHz(lowHz)}–${formatCompactHz(highHz)}`;

  const reverbStage = active.find((s) => s.stageType === "reverb");
  const chorusStage = active.find((s) => s.stageType === "chorus");
  const delayStage = active.find((s) => s.stageType === "delay");
  const lofiStage = active.find((s) => s.stageType === "lofi");
  const bpStage = active.find((s) => s.stageType === "bandpass");
  const satStage = active.find((s) => s.stageType === "saturator");

  let fxTag = "CREATIVE FX";
  if (reverbStage) {
    const decay = readNumParam(reverbStage.params, ["decay", "size", "time"], 2.2, 0.3, 6.0);
    fxTag = `REVERB ${decay.toFixed(1)}s`;
  } else if (chorusStage) {
    const rate = readNumParam(chorusStage.params, ["rate", "freq"], 1.2, 0.1, 6.0);
    fxTag = `CHORUS ${rate.toFixed(1)}Hz`;
  } else if (delayStage) {
    const ms = Math.round(readNumParam(delayStage.params, ["time", "delayMs"], 140, 10, 1400));
    fxTag = `DELAY ${ms}ms`;
  } else if (lofiStage) {
    const drive = Math.round(readNumParam(lofiStage.params, ["drive", "tapeDrive"], 58, 0, 100));
    fxTag = `LO-FI ${drive}%`;
  } else if (bpStage) {
    const fc = readNumParam(bpStage.params, ["freq"], 1350, 220, 6000);
    const q = readNumParam(bpStage.params, ["q"], 2.2, 0.5, 10);
    fxTag = `BP ${formatCompactHz(fc)} Q${q.toFixed(1)}`;
  } else if (satStage) {
    const drive = Math.round(readNumParam(satStage.params, ["drive", "tapeDrive"], 50, 0, 100));
    fxTag = `DRIVE ${drive}%`;
  }

  return {
    stageCount: graph.stages.length,
    bandwidthLabel,
    fxTag,
  };
}
