import { createContext, useContext } from "react";
import type { EffectComparison } from "../audio/dspEngine";
import type { CompiledGraphSpec, ModuleAccent } from "../audio/graphCompiler";
import { type RackSkinId, SKIN_BY_ID, type SkinCanvasPalette } from "./skins";
import type { CompiledWszSkin } from "./wsz/types";

export type { ModuleAccent };

export interface RackRuntimeContextValue {
  /** Statement IDs or module IDs modified/added in the most recent edit-mode patch */
  patchedIds: ReadonlySet<string>;
  /** Increments on every live edit patch to re-trigger the subtle patch-flash CSS animation */
  patchGeneration: number;
  /** Program-declared $variable defaults for double-click knob reset */
  declaredDefaults: Record<string, unknown>;
  /** Whether the whole console is currently in A/B Raw Bypass mode */
  rawBypass: boolean;
  comparison: EffectComparison | null;
  canCompare: boolean;
  onCompare: (stageId: string) => void;
  onStageToggle: (id: string, binding: string | null, bypassed: boolean) => void;
  /** Whether audio playback is currently running (animates signal flow cables) */
  isPlaying: boolean;
  /** Whether OpenUI Gateway is actively streaming a new rack or live edit patch */
  isStreaming: boolean;
  /** Live compiled WebAudio DSP graph parsed directly from the OpenUI AST */
  compiledGraph: CompiledGraphSpec;
  /** Exact count of real WebAudio AudioNode instances currently instantiated in DspEngine */
  liveNodeCount: number;
  /** Registers a two-way setter for an OpenUI reactive $variable so Spectrum EQ handles turn hardware Knobs */
  registerVarSetter: (varName: string, setter: (value: number) => void) => () => void;
  /** Optional focused EQ stage ID while dragging its node on the spectrum */
  activeStageId: string | null;
  /** Active visual hardware skin */
  skin: RackSkinId;
  /** Compiled Winamp .wsz skin when active (null for built-in hardware skins) */
  wszSkin: CompiledWszSkin | null;
  /** Resolved canvas & SVG hardware palette (from active .wsz or built-in skin) */
  canvasPalette: SkinCanvasPalette;
  /** Remaining seconds during Play Demo raw-preview intro (null when inactive) */
  demoRevealSecLeft: number | null;
  /** Immediately engages processed rack during raw preview */
  onEngageNow: () => void;
}

export const EMPTY_COMPILED_GRAPH: CompiledGraphSpec = {
  topologySignature: "",
  stages: [],
  eqHandles: [],
  source: null,
};

export const RackRuntimeContext = createContext<RackRuntimeContextValue>({
  patchedIds: new Set(),
  patchGeneration: 0,
  declaredDefaults: {},
  rawBypass: false,
  comparison: null,
  canCompare: false,
  onCompare: () => {},
  onStageToggle: () => {},
  isPlaying: false,
  isStreaming: false,
  compiledGraph: EMPTY_COMPILED_GRAPH,
  liveNodeCount: 0,
  registerVarSetter: () => () => {},
  activeStageId: null,
  skin: "studio",
  wszSkin: null,
  canvasPalette: SKIN_BY_ID.studio.canvas,
  demoRevealSecLeft: null,
  onEngageNow: () => {},
});

export function useRackRuntime(): RackRuntimeContextValue {
  return useContext(RackRuntimeContext);
}

export interface ModuleVisualContextValue {
  accent: ModuleAccent;
  bypassed: boolean;
  stageId: string;
  controlCount: number;
  splitFader: boolean;
}

export const ModuleVisualContext = createContext<ModuleVisualContextValue>({
  accent: "amber",
  bypassed: false,
  stageId: "",
  controlCount: 2,
  splitFader: false,
});

export function useModuleVisual(): ModuleVisualContextValue {
  return useContext(ModuleVisualContext);
}

export const ACCENT_TOKENS: Record<
  ModuleAccent,
  {
    hex: string;
    glow: string;
    stripClass: string;
    badgeClass: string;
    ledClass: string;
    ringClass: string;
  }
> = {
  amber: {
    hex: "#f59e0b",
    glow: "rgba(245, 158, 11, 0.55)",
    stripClass: "bg-amber-500",
    badgeClass: "border-amber-500/35 bg-amber-500/12 text-amber-300",
    ledClass: "bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.85)]",
    ringClass: "text-amber-400",
  },
  vermilion: {
    hex: "#f97316",
    glow: "rgba(249, 115, 22, 0.55)",
    stripClass: "bg-orange-500",
    badgeClass: "border-orange-500/35 bg-orange-500/12 text-orange-300",
    ledClass: "bg-orange-400 shadow-[0_0_8px_rgba(249,115,22,0.85)]",
    ringClass: "text-orange-400",
  },
  emerald: {
    hex: "#10b981",
    glow: "rgba(16, 185, 129, 0.55)",
    stripClass: "bg-emerald-500",
    badgeClass: "border-emerald-500/35 bg-emerald-500/12 text-emerald-300",
    ledClass: "bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.85)]",
    ringClass: "text-emerald-400",
  },
  cyan: {
    hex: "#22d3ee",
    glow: "rgba(34, 211, 238, 0.55)",
    stripClass: "bg-cyan-400",
    badgeClass: "border-cyan-400/35 bg-cyan-400/12 text-cyan-300",
    ledClass: "bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.85)]",
    ringClass: "text-cyan-400",
  },
  violet: {
    hex: "#a78bfa",
    glow: "rgba(167, 139, 250, 0.55)",
    stripClass: "bg-violet-400",
    badgeClass: "border-violet-400/35 bg-violet-400/12 text-violet-300",
    ledClass: "bg-violet-400 shadow-[0_0_8px_rgba(167,139,250,0.85)]",
    ringClass: "text-violet-400",
  },
};
