import type { SkinCanvasPalette } from "../skins";
import type { WszPleditColors, WszVisColors } from "./types";

export interface SampledWszPixels {
  /** Average chassis/body surface color from main.bmp */
  chassisSurface?: string;
  /** Bright bevel highlight sampled from main.bmp */
  bevelHi?: string;
  /** Dark bevel shadow sampled from main.bmp */
  bevelLo?: string;
  /** Button face average sampled from cbuttons.bmp / main.bmp */
  buttonFace?: string;
  /** Active titlebar fill sampled from titlebar.bmp */
  titlebarBg?: string;
  /** Contrasting ink/accent sampled from titlebar.bmp */
  titlebarFg?: string;
  /** EQ faceplate body average sampled from eqmain.bmp */
  eqPanelBg?: string;
}

export interface DeriveWszPaletteInput {
  visColors: WszVisColors;
  pledit: WszPleditColors;
  sampledPixels?: SampledWszPixels;
}

export interface DerivedWszPalette {
  isLight: boolean;
  swatch: string;
  accentSwatch: string;
  cssVars: Record<string, string>;
  canvas: SkinCanvasPalette;
}

export type RgbTuple = readonly [number, number, number];

function clampByte(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(255, Math.round(n)));
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

export function rgbToHex(r: number, g: number, b: number): string {
  const rr = clampByte(r).toString(16).padStart(2, "0");
  const gg = clampByte(g).toString(16).padStart(2, "0");
  const bb = clampByte(b).toString(16).padStart(2, "0");
  return `#${rr}${gg}${bb}`;
}

export function normalizeHex(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().replace(/^#/, "");
  const match6 = /^([0-9a-fA-F]{6})/.exec(cleaned);
  if (match6?.[1]) {
    return `#${match6[1].toLowerCase()}`;
  }
  const match3 = /^([0-9a-fA-F]{3})(?![0-9a-fA-F])/.exec(cleaned);
  if (match3?.[1]) {
    const s = match3[1].toLowerCase();
    const r = s[0] ?? "0";
    const g = s[1] ?? "0";
    const b = s[2] ?? "0";
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return undefined;
}

export function parseHex(hex: string): RgbTuple {
  const norm = normalizeHex(hex) ?? "#000000";
  const r = Number.parseInt(norm.slice(1, 3), 16);
  const g = Number.parseInt(norm.slice(3, 5), 16);
  const b = Number.parseInt(norm.slice(5, 7), 16);
  return [r, g, b];
}

function srgbChannelToLinear(c255: number): number {
  const c = clamp01(c255 / 255);
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG 2.1 relative luminance in [0, 1]. */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return (
    0.2126 * srgbChannelToLinear(r) +
    0.7152 * srgbChannelToLinear(g) +
    0.0722 * srgbChannelToLinear(b)
  );
}

/** WCAG 2.1 contrast ratio in [1, 21]. */
export function contrastRatio(hexA: string, hexB: string): number {
  const la = relativeLuminance(hexA);
  const lb = relativeLuminance(hexB);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Linear RGB interpolation between hexA (t=0) and hexB (t=1). */
export function mixHex(hexA: string, hexB: string, t: number): string {
  const k = clamp01(t);
  const [ra, ga, ba] = parseHex(hexA);
  const [rb, gb, bb] = parseHex(hexB);
  return rgbToHex(ra + (rb - ra) * k, ga + (gb - ga) * k, ba + (bb - ba) * k);
}

/** Shift a hex color brighter (delta > 0) or darker (delta < 0). */
export function shiftLuminance(hex: string, delta: number): string {
  if (delta >= 0) {
    return mixHex(hex, "#ffffff", clamp01(delta));
  }
  return mixHex(hex, "#000000", clamp01(-delta));
}

export function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = parseHex(hex);
  const a = Math.round(clamp01(alpha) * 1000) / 1000;
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

/** Saturation / chroma metric in [0, 1]. */
export function colorSaturation(hex: string): number {
  const [r, g, b] = parseHex(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === 0) return 0;
  return (max - min) / 255;
}

/**
 * Adjusts `fg` minimally toward white or black until it satisfies `minRatio`
 * against every background in `backgrounds`.
 */
export function ensureContrast(
  fg: string,
  backgrounds: string | readonly string[],
  minRatio: number,
  preferLight?: boolean,
): string {
  const bgs = typeof backgrounds === "string" ? [backgrounds] : backgrounds;
  const minContrastOf = (candidate: string): number => {
    let worst = 21;
    for (const bg of bgs) {
      const ratio = contrastRatio(candidate, bg);
      if (ratio < worst) worst = ratio;
    }
    return worst;
  };

  if (minContrastOf(fg) >= minRatio) {
    return normalizeHex(fg) ?? fg;
  }

  const avgBgLum =
    bgs.reduce((acc, bg) => acc + relativeLuminance(bg), 0) / Math.max(1, bgs.length);
  const primaryPole = (preferLight ?? avgBgLum < 0.28) ? "#ffffff" : "#000000";
  const secondaryPole = primaryPole === "#ffffff" ? "#000000" : "#ffffff";

  const solveTowards = (pole: string): { hex: string; ratio: number } => {
    let lo = 0;
    let hi = 1;
    let bestHex = pole;
    let bestRatio = minContrastOf(pole);
    if (bestRatio < minRatio) {
      return { hex: pole, ratio: bestRatio };
    }
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2;
      const candidate = mixHex(fg, pole, mid);
      const ratio = minContrastOf(candidate);
      if (ratio >= minRatio) {
        bestHex = candidate;
        bestRatio = ratio;
        hi = mid;
      } else {
        lo = mid;
      }
    }
    return { hex: bestHex, ratio: bestRatio };
  };

  const first = solveTowards(primaryPole);
  if (first.ratio >= minRatio) {
    return first.hex;
  }
  const second = solveTowards(secondaryPole);
  if (second.ratio >= minRatio || second.ratio > first.ratio) {
    return second.hex;
  }
  return first.hex;
}

/** Clamps a surface hex color so its WCAG relative luminance lies in [minLum, maxLum]. */
function clampSurfaceLuminance(hex: string, minLum: number, maxLum: number): string {
  const lum = relativeLuminance(hex);
  if (lum >= minLum && lum <= maxLum) return hex;
  const pole = lum < minLum ? "#ffffff" : "#000000";
  const target = lum < minLum ? minLum : maxLum;
  let lo = 0;
  let hi = 1;
  let best = hex;
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2;
    const candidate = mixHex(hex, pole, mid);
    const cLum = relativeLuminance(candidate);
    if ((pole === "#ffffff" && cLum >= target) || (pole === "#000000" && cLum <= target)) {
      best = candidate;
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return best;
}

function pickVividAccent(
  visColors: WszVisColors,
  pledit: WszPleditColors,
  panelMid: string,
  screenBg: string,
): string {
  const candidates: string[] = [];
  const topBar = visColors.bars[visColors.bars.length - 1];
  const highBar = visColors.bars[Math.max(0, visColors.bars.length - 4)];
  const midBar = visColors.bars[Math.floor(visColors.bars.length / 2)];
  const osc0 = visColors.osc[0];

  for (const c of [
    topBar,
    highBar,
    midBar,
    pledit.current,
    pledit.selectedBg,
    pledit.normal,
    osc0,
    visColors.peak,
  ]) {
    const norm = normalizeHex(c);
    if (norm && !candidates.includes(norm)) {
      candidates.push(norm);
    }
  }

  let best = "#00ff41";
  let bestScore = -1;
  for (const c of candidates) {
    const sat = colorSaturation(c);
    const cPanel = contrastRatio(c, panelMid);
    const cScreen = contrastRatio(c, screenBg);
    const score = sat * 3.2 + Math.min(cPanel, 6) * 0.45 + Math.min(cScreen, 6) * 0.55;
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

function pickSecondaryCurveColor(
  visColors: WszVisColors,
  pledit: WszPleditColors,
  primary: string,
  screenBg: string,
): string {
  const candidates = [
    pledit.current,
    pledit.selectedBg,
    visColors.peak,
    visColors.bars[0],
    visColors.osc[0],
    "#ffde00",
    "#34d399",
  ];
  const [pr, pg, pb] = parseHex(primary);
  let best = "#ffde00";
  let bestScore = -1;
  for (const raw of candidates) {
    const c = normalizeHex(raw);
    if (!c) continue;
    const [r, g, b] = parseHex(c);
    const dist = (Math.abs(r - pr) + Math.abs(g - pg) + Math.abs(b - pb)) / 765;
    const sat = colorSaturation(c);
    const cr = contrastRatio(c, screenBg);
    const score = dist * 2.2 + sat * 1.4 + Math.min(cr, 7) * 0.5;
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return ensureContrast(best, screenBg, 3.8);
}

/**
 * Pure color & theme derivation from parsed Winamp .wsz metadata and optional
 * sampled BMP pixels. Zero DOM dependency so it runs identically in browser & Node.
 */
export function deriveWszPalette(input: DeriveWszPaletteInput): DerivedWszPalette {
  const { visColors, pledit, sampledPixels } = input;

  const pleditBg = normalizeHex(pledit.normalBg) ?? "#000000";
  const visBg = normalizeHex(visColors.bg) ?? "#000000";
  const pleditNormal = normalizeHex(pledit.normal) ?? "#00ff00";
  const pleditCurrent = normalizeHex(pledit.current) ?? "#ffffff";
  const pleditSelected = normalizeHex(pledit.selectedBg) ?? "#0000c6";

  const pleditBgLum = relativeLuminance(pleditBg);
  const visBgLum = relativeLuminance(visBg);
  const pleditNormalLum = relativeLuminance(pleditNormal);
  const pleditInkIsDark = pleditNormalLum < pleditBgLum - 0.04;

  const sampledBody = normalizeHex(sampledPixels?.eqPanelBg ?? sampledPixels?.chassisSurface);
  const surfaceLum = sampledBody ? relativeLuminance(sampledBody) : undefined;
  const bgLum = (pleditBgLum + visBgLum) / 2;

  const isLight =
    (bgLum >= 0.26 && pleditInkIsDark) ||
    bgLum >= 0.42 ||
    (surfaceLum !== undefined && surfaceLum >= 0.55 && pleditBgLum >= 0.2);

  // Determine authentic base surface color before contrast-safe clamping
  let rawPanelBase: string;
  if (isLight) {
    rawPanelBase = sampledBody
      ? mixHex(sampledBody, pleditBg, 0.35)
      : mixHex(pleditBg, visBg, 0.25);
  } else if (sampledBody) {
    rawPanelBase = mixHex(sampledBody, pleditBg, 0.35);
  } else if (pleditBgLum > 0.025) {
    rawPanelBase = mixHex(pleditBg, pleditSelected, 0.22);
  } else {
    // Classic black-bg skins without BMP sampling (e.g. Winamp Base, Pip-Boy, Zelda)
    const tintSource =
      colorSaturation(pleditSelected) > 0.15
        ? pleditSelected
        : colorSaturation(visBg) > 0.1
          ? visBg
          : (visColors.bars[0] ?? "#2d3244");
    rawPanelBase = mixHex("#202430", tintSource, 0.24);
  }

  // Clamp panel & well luminance so ink is ALWAYS crisp and WCAG-readable
  const panelMid = isLight
    ? clampSurfaceLuminance(rawPanelBase, 0.34, 0.84)
    : clampSurfaceLuminance(rawPanelBase, 0.022, 0.115);

  const panelTop = isLight ? shiftLuminance(panelMid, 0.18) : shiftLuminance(panelMid, 0.1);
  const panelBot = isLight ? shiftLuminance(panelMid, -0.1) : shiftLuminance(panelMid, -0.26);

  const chassisBg = isLight
    ? clampSurfaceLuminance(
        mixHex(sampledPixels?.chassisSurface ?? panelBot, panelBot, 0.5),
        0.22,
        0.74,
      )
    : clampSurfaceLuminance(
        mixHex(sampledPixels?.chassisSurface ?? panelBot, "#080a0e", 0.55),
        0.008,
        0.055,
      );

  const rawWell = isLight ? mixHex(pleditBg, panelBot, 0.25) : mixHex(pleditBg, visBg, 0.55);
  const wellBg = isLight
    ? clampSurfaceLuminance(rawWell, 0.28, 0.84)
    : clampSurfaceLuminance(rawWell, 0.004, 0.075);
  const wellBg2 = isLight ? shiftLuminance(wellBg, 0.06) : shiftLuminance(wellBg, 0.04);

  const screenBg = visBg;
  const isScreenLight = relativeLuminance(screenBg) > 0.28;

  const accent = pickVividAccent(visColors, pledit, panelMid, screenBg);
  const accentSafeOnPanel = ensureContrast(accent, panelMid, 3.0, !isLight);

  const rawHeader = normalizeHex(sampledPixels?.titlebarBg);
  const headerBg = rawHeader
    ? rawHeader
    : isLight
      ? shiftLuminance(panelMid, -0.06)
      : shiftLuminance(panelTop, -0.04);

  const panelBorder = isLight ? shiftLuminance(panelBot, -0.24) : shiftLuminance(panelTop, 0.18);
  const wellBorder = isLight ? shiftLuminance(wellBg, -0.22) : shiftLuminance(panelTop, 0.12);

  const rawButton = normalizeHex(sampledPixels?.buttonFace);
  const btnMid = rawButton
    ? isLight
      ? clampSurfaceLuminance(mixHex(rawButton, panelMid, 0.45), 0.34, 0.88)
      : clampSurfaceLuminance(mixHex(rawButton, panelTop, 0.45), 0.03, 0.14)
    : isLight
      ? shiftLuminance(panelMid, 0.08)
      : shiftLuminance(panelTop, 0.06);
  const btnTop = isLight ? shiftLuminance(btnMid, 0.18) : shiftLuminance(btnMid, 0.12);
  const btnBot = isLight ? shiftLuminance(btnMid, -0.1) : shiftLuminance(btnMid, -0.2);
  const btnBorder = isLight ? shiftLuminance(btnBot, -0.24) : shiftLuminance(btnTop, 0.18);

  const chipBg = isLight ? shiftLuminance(wellBg, -0.04) : shiftLuminance(panelBot, -0.2);
  const chipBorder = panelBorder;

  // Guaranteed WCAG-readable typography across BOTH panelMid and wellBg
  const inkSeed = isLight ? pleditCurrent : pleditCurrent;
  const inkPrimary = ensureContrast(inkSeed, [panelMid, wellBg], 5.8, !isLight);
  const inkSecondary = ensureContrast(
    isLight ? pleditNormal : mixHex(pleditNormal, inkPrimary, 0.45),
    [panelMid, wellBg],
    4.5,
    !isLight,
  );
  const inkMuted = ensureContrast(
    mixHex(inkPrimary, panelMid, 0.36),
    [panelMid, wellBg],
    3.4,
    !isLight,
  );

  const headerInk = ensureContrast(
    normalizeHex(sampledPixels?.titlebarFg) ?? inkPrimary,
    headerBg,
    5.5,
  );

  const bevelHi = isLight
    ? hexToRgba(normalizeHex(sampledPixels?.bevelHi) ?? "#ffffff", 0.85)
    : hexToRgba(normalizeHex(sampledPixels?.bevelHi) ?? "#ffffff", 0.28);
  const bevelLo = isLight
    ? hexToRgba(normalizeHex(sampledPixels?.bevelLo) ?? "#181c22", 0.32)
    : hexToRgba(normalizeHex(sampledPixels?.bevelLo) ?? "#000000", 0.88);

  const faderSlot = isLight ? shiftLuminance(wellBg, -0.58) : "#000000";
  const faderCapTop = isLight ? shiftLuminance(panelTop, 0.32) : shiftLuminance(panelTop, 0.24);
  const faderCapMid = isLight ? panelMid : shiftLuminance(panelMid, 0.08);
  const faderCapBot = isLight ? shiftLuminance(panelBot, -0.18) : shiftLuminance(panelBot, -0.25);
  const faderLine = ensureContrast(accent, faderCapMid, 3.2, !isLight);

  const screwHi = isLight ? "#ffffff" : shiftLuminance(panelTop, 0.28);
  const screwLo = isLight ? shiftLuminance(panelBot, -0.32) : shiftLuminance(panelBot, -0.45);

  const scrim = hexToRgba(panelMid, isLight ? 0.72 : 0.76);

  const cssVars: Record<string, string> = {
    "--chassis-bg": chassisBg,
    "--chassis-glow": hexToRgba(accentSafeOnPanel, isLight ? 0.08 : 0.11),
    "--header-bg": headerBg,
    "--panel-top": panelTop,
    "--panel-mid": panelMid,
    "--panel-bot": panelBot,
    "--panel-border": panelBorder,
    "--panel-bevel-hi": bevelHi,
    "--panel-bevel-lo": bevelLo,
    "--panel-grain": isLight ? "rgba(0, 0, 0, 0.022)" : "rgba(255, 255, 255, 0.028)",
    "--well-bg": wellBg,
    "--well-bg-2": wellBg2,
    "--well-border": wellBorder,
    "--btn-top": btnTop,
    "--btn-bot": btnBot,
    "--btn-border": btnBorder,
    "--chip-bg": chipBg,
    "--chip-border": chipBorder,
    "--ink-primary": inkPrimary,
    "--ink-secondary": inkSecondary,
    "--ink-muted": inkMuted,
    "--screen-bg": screenBg,
    "--screen-border": wellBorder,
    "--screw-hi": screwHi,
    "--screw-lo": screwLo,
    "--fader-slot": faderSlot,
    "--fader-cap-top": faderCapTop,
    "--fader-cap-mid": faderCapMid,
    "--fader-cap-bot": faderCapBot,
    "--fader-line": faderLine,
    "--radius-panel": "3px",
    "--radius-control": "2px",
    "--wsz-scrim": scrim,
    "--wsz-header-ink": headerInk,
  };

  // Canvas / hardware scope & meter palette
  const screenInk = ensureContrast(
    isScreenLight ? "#101814" : "#e8f8ee",
    screenBg,
    6.0,
    !isScreenLight,
  );
  const dotsContrast = contrastRatio(visColors.dots, screenBg);
  const grid =
    dotsContrast >= 1.5
      ? hexToRgba(visColors.dots, isScreenLight ? 0.22 : 0.42)
      : hexToRgba(screenInk, isScreenLight ? 0.14 : 0.12);

  const postStroke = ensureContrast(accent, screenBg, 3.4, !isScreenLight);
  const curveStroke = pickSecondaryCurveColor(visColors, pledit, postStroke, screenBg);
  const scopeWave = ensureContrast(visColors.osc[0] ?? postStroke, screenBg, 3.6, !isScreenLight);
  const vuFaceHi = isLight ? shiftLuminance(screenBg, 0.08) : shiftLuminance(screenBg, 0.06);
  const vuFaceLo = isLight ? shiftLuminance(screenBg, -0.06) : screenBg;
  const vuScale = ensureContrast(screenInk, [vuFaceHi, vuFaceLo], 5.0, !isScreenLight);
  const vuDanger = ensureContrast("#ef4444", [vuFaceHi, vuFaceLo], 3.2, !isScreenLight);
  const vuNeedle = ensureContrast(curveStroke, [vuFaceHi, vuFaceLo], 3.5, !isScreenLight);

  const canvas: SkinCanvasPalette = {
    bg: screenBg,
    bgGradientBottom: isScreenLight
      ? shiftLuminance(screenBg, -0.05)
      : shiftLuminance(screenBg, 0.03),
    grid,
    gridText: hexToRgba(ensureContrast(screenInk, screenBg, 4.5, !isScreenLight), 0.78),
    rawStroke: hexToRgba(ensureContrast(screenInk, screenBg, 3.0, !isScreenLight), 0.46),
    postStroke,
    postFillTop: hexToRgba(postStroke, isScreenLight ? 0.28 : 0.32),
    postFillBottom: hexToRgba(postStroke, 0.02),
    curveStroke,
    curveGlow: hexToRgba(curveStroke, 0.42),
    bypassCurveStroke: hexToRgba(ensureContrast("#ef4444", screenBg, 3.0), 0.75),
    scopeAccentFallback: scopeWave,
    scopeWave,
    scopeGrid: grid,
    winampBars: true,
    isLight,
    isWsz: true,
    visBars: visColors.bars,
    visPeak: visColors.peak,
    visDots: visColors.dots,
    visOsc: visColors.osc[0] ?? scopeWave,
    knobCapHi: isLight ? shiftLuminance(panelTop, 0.25) : shiftLuminance(panelTop, 0.16),
    knobCapLo: isLight ? shiftLuminance(panelBot, -0.08) : shiftLuminance(panelBot, -0.22),
    knobRim: panelBorder,
    knobTick: hexToRgba(inkPrimary, isLight ? 0.42 : 0.32),
    knobTrack: isLight ? shiftLuminance(panelBot, -0.14) : shiftLuminance(wellBg, 0.04),
    knobPointer: ensureContrast(accent, isLight ? panelTop : panelMid, 3.5, !isLight),
    vuFaceHi,
    vuFaceLo,
    vuScale,
    vuDanger,
    vuNeedle,
    vuGlow: hexToRgba(postStroke, isScreenLight ? 0.12 : 0.18),
  };

  return {
    isLight,
    swatch: panelMid,
    accentSwatch: accentSafeOnPanel,
    cssVars,
    canvas,
  };
}
