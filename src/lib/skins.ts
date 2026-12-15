export type RackSkinId = "studio" | "burn-the-chat" | "winamp" | "te-silver" | "vintage";

export interface SkinCanvasPalette {
  bg: string;
  bgGradientBottom: string;
  grid: string;
  gridText: string;
  rawStroke: string;
  postStroke: string;
  postFillTop: string;
  postFillBottom: string;
  curveStroke: string;
  curveGlow: string;
  bypassCurveStroke: string;
  scopeAccentFallback: string;
  scopeWave: string;
  scopeGrid: string;
  /** True on Winamp '98 and loaded .wsz skins to render iconic blocky segmented EQ & meter bars */
  winampBars: boolean;
  /** True on light-chassis skins (TE Silver or light Winamp .wsz skins like Win95 / Game Boy) */
  isLight: boolean;
  /** Optional 16-stop bottom-to-top analyzer colors extracted from viscolor.txt */
  visBars?: readonly string[];
  /** Optional peak-hold cap color extracted from viscolor.txt */
  visPeak?: string;
  /** Optional analyzer dot-grid color extracted from viscolor.txt */
  visDots?: string;
  /** Optional oscilloscope primary stroke extracted from viscolor.txt */
  visOsc?: string;
  /** True when palette originates from a compiled Winamp .wsz skin */
  isWsz?: boolean;
  /** Knob & VU styling tokens for SVG rendering */
  knobCapHi: string;
  knobCapLo: string;
  knobRim: string;
  knobTick: string;
  knobTrack: string;
  knobPointer: string;
  vuFaceHi: string;
  vuFaceLo: string;
  vuScale: string;
  vuDanger: string;
  vuNeedle: string;
  vuGlow: string;
}

export interface RackSkinMeta {
  id: RackSkinId;
  label: string;
  shortLabel: string;
  swatch: string;
  accentSwatch: string;
  description: string;
  canvas: SkinCanvasPalette;
}

export const RACK_SKINS: readonly [
  RackSkinMeta,
  RackSkinMeta,
  RackSkinMeta,
  RackSkinMeta,
  RackSkinMeta,
] = [
  {
    id: "studio",
    label: "Studio Dark",
    shortLabel: "Studio",
    swatch: "#1b1e24",
    accentSwatch: "#f59e0b",
    description: "Machined charcoal anodized aluminum & OLED precision scopes",
    canvas: {
      bg: "#0b0d11",
      bgGradientBottom: "#101319",
      grid: "rgba(255, 255, 255, 0.055)",
      gridText: "rgba(182, 180, 174, 0.56)",
      rawStroke: "rgba(165, 170, 182, 0.45)",
      postStroke: "#f59e0b",
      postFillTop: "rgba(245, 158, 11, 0.28)",
      postFillBottom: "rgba(245, 158, 11, 0.01)",
      curveStroke: "#34d399",
      curveGlow: "rgba(52, 211, 153, 0.35)",
      bypassCurveStroke: "rgba(248, 113, 113, 0.6)",
      scopeAccentFallback: "#f59e0b",
      scopeWave: "#f59e0b",
      scopeGrid: "rgba(255, 255, 255, 0.06)",
      winampBars: false,
      isLight: false,
      knobCapHi: "#3b404c",
      knobCapLo: "#181b21",
      knobRim: "#4d5362",
      knobTick: "rgba(255, 255, 255, 0.22)",
      knobTrack: "#242832",
      knobPointer: "#f8f6f0",
      vuFaceHi: "#24211b",
      vuFaceLo: "#171410",
      vuScale: "#d6cab2",
      vuDanger: "#f87171",
      vuNeedle: "#fbbf24",
      vuGlow: "rgba(245, 158, 11, 0.14)",
    },
  },
  {
    id: "burn-the-chat",
    label: "Burn The Chat",
    shortLabel: "Burn Chat",
    swatch: "#e2241b",
    accentSwatch: "#ffc531",
    description: "Crimson ember poster, cream paper cards, bold ink borders & flame scopes",
    canvas: {
      bg: "#140d0a",
      bgGradientBottom: "#22130c",
      grid: "rgba(255, 197, 49, 0.13)",
      gridText: "rgba(255, 243, 225, 0.78)",
      rawStroke: "rgba(255, 243, 225, 0.48)",
      postStroke: "#ffc531",
      postFillTop: "rgba(255, 77, 28, 0.56)",
      postFillBottom: "rgba(226, 36, 27, 0.06)",
      curveStroke: "#4d8bff",
      curveGlow: "rgba(77, 139, 255, 0.48)",
      bypassCurveStroke: "rgba(226, 36, 27, 0.85)",
      scopeAccentFallback: "#ff4d1c",
      scopeWave: "#ffc531",
      scopeGrid: "rgba(255, 197, 49, 0.14)",
      winampBars: false,
      isLight: true,
      knobCapHi: "#fff3e1",
      knobCapLo: "#ecd2ad",
      knobRim: "#140d0a",
      knobTick: "rgba(20, 13, 10, 0.58)",
      knobTrack: "#e5cba6",
      knobPointer: "#140d0a",
      vuFaceHi: "#fff3e1",
      vuFaceLo: "#f6e2c3",
      vuScale: "#140d0a",
      vuDanger: "#e2241b",
      vuNeedle: "#140d0a",
      vuGlow: "rgba(255, 197, 49, 0.25)",
    },
  },
  {
    id: "winamp",
    label: "Winamp '98",
    shortLabel: "Winamp",
    swatch: "#262a38",
    accentSwatch: "#00ff41",
    description: "Classic beveled gunmetal steel, black LCD & neon phosphor bars",
    canvas: {
      bg: "#000000",
      bgGradientBottom: "#030705",
      grid: "rgba(0, 255, 65, 0.12)",
      gridText: "rgba(0, 255, 65, 0.72)",
      rawStroke: "rgba(100, 180, 130, 0.45)",
      postStroke: "#00ff41",
      postFillTop: "rgba(0, 255, 65, 0.32)",
      postFillBottom: "rgba(0, 255, 65, 0.02)",
      curveStroke: "#ffde00",
      curveGlow: "rgba(255, 222, 0, 0.45)",
      bypassCurveStroke: "rgba(255, 59, 48, 0.75)",
      scopeAccentFallback: "#00ff41",
      scopeWave: "#00ff41",
      scopeGrid: "rgba(0, 255, 65, 0.14)",
      winampBars: true,
      isLight: false,
      knobCapHi: "#4c5468",
      knobCapLo: "#1e222e",
      knobRim: "#75809c",
      knobTick: "rgba(0, 255, 65, 0.35)",
      knobTrack: "#141820",
      knobPointer: "#00ff41",
      vuFaceHi: "#061208",
      vuFaceLo: "#000602",
      vuScale: "#00ff41",
      vuDanger: "#ff3b30",
      vuNeedle: "#ffde00",
      vuGlow: "rgba(0, 255, 65, 0.18)",
    },
  },
  {
    id: "te-silver",
    label: "TE Silver",
    shortLabel: "Silver",
    swatch: "#e5e3dc",
    accentSwatch: "#ff5500",
    description: "Bead-blasted Field aluminum, safety-orange hardware & jet OLED scopes",
    canvas: {
      bg: "#121418",
      bgGradientBottom: "#171a20",
      grid: "rgba(255, 255, 255, 0.075)",
      gridText: "rgba(218, 222, 230, 0.65)",
      rawStroke: "rgba(180, 188, 204, 0.46)",
      postStroke: "#ff5500",
      postFillTop: "rgba(255, 85, 0, 0.28)",
      postFillBottom: "rgba(255, 85, 0, 0.02)",
      curveStroke: "#00d48a",
      curveGlow: "rgba(0, 212, 138, 0.36)",
      bypassCurveStroke: "rgba(239, 68, 68, 0.72)",
      scopeAccentFallback: "#ff5500",
      scopeWave: "#ff5500",
      scopeGrid: "rgba(255, 255, 255, 0.08)",
      winampBars: false,
      isLight: true,
      knobCapHi: "#f7f5f0",
      knobCapLo: "#d2cfc6",
      knobRim: "#b4b0a5",
      knobTick: "rgba(24, 26, 32, 0.35)",
      knobTrack: "#c7c4bb",
      knobPointer: "#ff5500",
      vuFaceHi: "#f7f5ef",
      vuFaceLo: "#e4e0d5",
      vuScale: "#1b1d22",
      vuDanger: "#dc2626",
      vuNeedle: "#ff5500",
      vuGlow: "rgba(255, 85, 0, 0.08)",
    },
  },
  {
    id: "vintage",
    label: "Vintage Tape",
    shortLabel: "Vintage",
    swatch: "#2e251c",
    accentSwatch: "#f59e0b",
    description: "1974 bronze & walnut mastering console with glowing tungsten VU lamps",
    canvas: {
      bg: "#130f0b",
      bgGradientBottom: "#1a140e",
      grid: "rgba(255, 214, 153, 0.08)",
      gridText: "rgba(232, 206, 168, 0.62)",
      rawStroke: "rgba(214, 190, 158, 0.44)",
      postStroke: "#ffad33",
      postFillTop: "rgba(255, 173, 51, 0.3)",
      postFillBottom: "rgba(255, 173, 51, 0.02)",
      curveStroke: "#5eead4",
      curveGlow: "rgba(94, 234, 212, 0.34)",
      bypassCurveStroke: "rgba(248, 113, 113, 0.65)",
      scopeAccentFallback: "#ffad33",
      scopeWave: "#ffad33",
      scopeGrid: "rgba(255, 214, 153, 0.09)",
      winampBars: false,
      isLight: false,
      knobCapHi: "#514335",
      knobCapLo: "#241d16",
      knobRim: "#78624c",
      knobTick: "rgba(245, 224, 186, 0.3)",
      knobTrack: "#211b15",
      knobPointer: "#ffe7bd",
      vuFaceHi: "#fef0c7",
      vuFaceLo: "#f6d38b",
      vuScale: "#2d1f12",
      vuDanger: "#b91c1c",
      vuNeedle: "#1c130b",
      vuGlow: "rgba(255, 186, 73, 0.35)",
    },
  },
] as const;

export const SKIN_BY_ID: Record<RackSkinId, RackSkinMeta> = {
  studio: RACK_SKINS[0],
  "burn-the-chat": RACK_SKINS[1],
  winamp: RACK_SKINS[2],
  "te-silver": RACK_SKINS[3],
  vintage: RACK_SKINS[4],
};

const STORAGE_KEY = "racksmith:skin";

export function readSavedSkin(): RackSkinId {
  if (typeof window === "undefined") return "studio";
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (
      raw === "studio" ||
      raw === "burn-the-chat" ||
      raw === "winamp" ||
      raw === "te-silver" ||
      raw === "vintage"
    ) {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return "studio";
}

export function saveSkin(skin: RackSkinId): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, skin);
  } catch {
    // ignore storage errors
  }
}
