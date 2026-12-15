import {
  contrastRatio,
  ensureContrast,
  mixHex,
  normalizeHex,
  parseHex,
  relativeLuminance,
  rgbToHex,
} from "./paletteDeriver";
import type { WszPleditColors, WszVisColors } from "./types";

const CLASSIC_FALLBACK_BARS: readonly string[] = [
  "#188408",
  "#299400",
  "#319c08",
  "#39b510",
  "#32be10",
  "#29ce10",
  "#94de21",
  "#bdde29",
  "#d6b521",
  "#dea518",
  "#c67b08",
  "#d67300",
  "#d66600",
  "#d65a00",
  "#ce2910",
  "#ef3110",
];

const CLASSIC_FALLBACK_OSC: readonly string[] = [
  "#00ff41",
  "#38e862",
  "#2cc252",
  "#209940",
  "#16702e",
];

export const DEFAULT_VIS_COLORS: WszVisColors = {
  bg: "#000000",
  dots: "#183018",
  bars: CLASSIC_FALLBACK_BARS,
  osc: CLASSIC_FALLBACK_OSC,
  peak: "#ffffff",
};

export const DEFAULT_PLEDIT_COLORS: WszPleditColors = {
  normal: "#00ff00",
  current: "#ffffff",
  normalBg: "#000000",
  selectedBg: "#0000c6",
  font: "Arial",
};

function getNormalizedBasename(entryPath: string): string {
  const normalized = entryPath.replace(/\\/g, "/");
  if (normalized.endsWith("/")) return "";
  const idx = normalized.lastIndexOf("/");
  return (idx >= 0 ? normalized.slice(idx + 1) : normalized).toLowerCase();
}

/**
 * Case-insensitive zip entry lookup matching basename even when entries
 * are nested inside a subfolder (e.g. `myskin/VISCOLOR.TXT`).
 */
export function findZipEntry(
  files: Record<string, Uint8Array>,
  targetBasename: string,
): Uint8Array | undefined {
  const wanted = targetBasename.toLowerCase();
  let nestedMatch: Uint8Array | undefined;

  for (const [entryPath, bytes] of Object.entries(files)) {
    const base = getNormalizedBasename(entryPath);
    if (base !== wanted) continue;
    const isRoot = !entryPath.replace(/\\/g, "/").includes("/");
    if (isRoot) return bytes;
    if (nestedMatch === undefined) {
      nestedMatch = bytes;
    }
  }
  return nestedMatch;
}

export interface ZipExtEntry {
  path: string;
  basename: string;
  bytes: Uint8Array;
}

/** Finds all non-directory zip entries ending with `ext` (case-insensitive). */
export function findZipEntriesByExt(files: Record<string, Uint8Array>, ext: string): ZipExtEntry[] {
  const normalizedExt = (ext.startsWith(".") ? ext : `.${ext}`).toLowerCase();
  const matches: ZipExtEntry[] = [];
  for (const [entryPath, bytes] of Object.entries(files)) {
    const basename = getNormalizedBasename(entryPath);
    if (!basename?.endsWith(normalizedExt)) continue;
    matches.push({ path: entryPath, basename, bytes });
  }
  matches.sort((a, b) => a.basename.localeCompare(b.basename));
  return matches;
}

const RGB_LINE_RE = /^\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,?)/;

function parseRgbLine(line: string): string | undefined {
  const stripped = line.replace(/\/\/.*$/, "").trim();
  if (!stripped) return undefined;
  const match = RGB_LINE_RE.exec(stripped);
  if (!match) return undefined;
  const r = Number.parseInt(match[1] ?? "0", 10);
  const g = Number.parseInt(match[2] ?? "0", 10);
  const b = Number.parseInt(match[3] ?? "0", 10);
  if (r > 255 || g > 255 || b > 255) return undefined;
  return rgbToHex(r, g, b);
}

export function hasViscolorPalette(raw: string) {
  let count = 0;
  for (const line of raw.split(/\r?\n/)) {
    if (parseRgbLine(line) && ++count === 2) return true;
  }
  return false;
}

function rgbManhattanDistance(hexA: string, hexB: string): number {
  const [ra, ga, ba] = parseHex(hexA);
  const [rb, gb, bb] = parseHex(hexB);
  return Math.abs(ra - rb) + Math.abs(ga - gb) + Math.abs(ba - bb);
}

function buildContrastingBarGradient(
  bg: string,
  dots: string,
  oscPrimary: string | undefined,
): string[] {
  const isBgLight = relativeLuminance(bg) > 0.25;
  let highEnd: string;
  if (contrastRatio(dots, bg) >= 3.0) {
    highEnd = dots;
  } else if (oscPrimary && contrastRatio(oscPrimary, bg) >= 3.0) {
    highEnd = oscPrimary;
  } else {
    highEnd = isBgLight ? "#10161e" : "#00ff41";
  }

  highEnd = ensureContrast(highEnd, bg, 4.5, !isBgLight);
  const lowEnd = ensureContrast(mixHex(highEnd, bg, 0.36), bg, 2.8, !isBgLight);
  const peakEnd = ensureContrast(
    mixHex(highEnd, isBgLight ? "#000000" : "#ffffff", 0.22),
    bg,
    5.2,
    !isBgLight,
  );

  const gradient: string[] = [];
  for (let i = 0; i < 16; i++) {
    const t = i / 15;
    if (t < 0.72) {
      gradient.push(mixHex(lowEnd, highEnd, t / 0.72));
    } else {
      gradient.push(mixHex(highEnd, peakEnd, (t - 0.72) / 0.28));
    }
  }
  return gradient;
}

/**
 * Parses Winamp `viscolor.txt` into normalized hex strings.
 * Stores `bars` ordered BOTTOM -> TOP (index 0 = bottom, index 15 = top).
 */
export function parseViscolorTxt(raw: string | undefined): WszVisColors {
  if (!raw?.trim()) {
    return {
      bg: DEFAULT_VIS_COLORS.bg,
      dots: DEFAULT_VIS_COLORS.dots,
      bars: [...DEFAULT_VIS_COLORS.bars],
      osc: [...DEFAULT_VIS_COLORS.osc],
      peak: DEFAULT_VIS_COLORS.peak,
    };
  }

  const lines = raw.split(/\r?\n/);
  const entries: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const stripped = line.replace(/\/\/.*$/, "").trim();

    if (!stripped) {
      // Some skins (e.g. bvamp-se.wsz) omit line 23 (peak) and keep an alternate
      // commented/scratch palette block after a blank line. Don't ingest that block.
      if (entries.length >= 23) {
        // Scan the tail only once, even with a very long block of blank lines.
        let peak: string | undefined;
        for (let j = i + 1; j < lines.length; j++) {
          const color = parseRgbLine(lines[j] ?? "");
          if (!color) continue;
          if (peak) {
            peak = undefined;
            break;
          }
          peak = color;
        }
        if (peak) entries.push(peak);
        break;
      }
      continue;
    }

    const parsed = parseRgbLine(stripped);
    if (parsed) {
      entries.push(parsed);
      if (entries.length >= 24) {
        break;
      }
    }
  }

  if (entries.length < 2) {
    return {
      bg: DEFAULT_VIS_COLORS.bg,
      dots: DEFAULT_VIS_COLORS.dots,
      bars: [...DEFAULT_VIS_COLORS.bars],
      osc: [...DEFAULT_VIS_COLORS.osc],
      peak: DEFAULT_VIS_COLORS.peak,
    };
  }

  const bg = entries[0] ?? DEFAULT_VIS_COLORS.bg;
  const dots = entries[1] ?? DEFAULT_VIS_COLORS.dots;

  // Winamp entries[2..17] run TOP -> BOTTOM. Collect 16 and reverse to BOTTOM -> TOP.
  const rawTopToBottom: string[] = [];
  for (let i = 2; i <= 17; i++) {
    const color = entries[i] ?? rawTopToBottom[rawTopToBottom.length - 1] ?? bg;
    rawTopToBottom.push(color);
  }
  let bars = rawTopToBottom.reverse();

  // Oscilloscope entries[18..22] run brightest -> dimmest.
  const osc: string[] = [];
  for (let i = 18; i <= 22; i++) {
    const color = entries[i] ?? osc[osc.length - 1];
    if (color) {
      osc.push(color);
    }
  }
  if (osc.length === 0) {
    const fallbackOsc = ensureContrast(
      relativeLuminance(bg) > 0.25 ? "#101820" : "#00ff41",
      bg,
      4.5,
    );
    for (let i = 0; i < 5; i++) {
      osc.push(mixHex(fallbackOsc, bg, i * 0.14));
    }
  } else {
    while (osc.length < 5) {
      osc.push(osc[osc.length - 1] ?? "#00ff41");
    }
  }

  // Real-world quirk fix (e.g. bvamp-se.wsz): if all 16 bar entries equal `bg`,
  // synthesize a crisp contrasting 16-step gradient so analyzer bars are never invisible.
  const allBarsHidden = bars.every((c) => rgbManhattanDistance(c, bg) < 8);
  if (allBarsHidden) {
    bars = buildContrastingBarGradient(bg, dots, osc[0]);
  }

  // Peak cap (entry 23): synthesize a crisp contrasting peak if missing or hidden on bg.
  let peak = entries[23];
  if (!peak || contrastRatio(peak, bg) < 2.2) {
    const topBar = bars[15] ?? bars[bars.length - 1];
    if (topBar && contrastRatio(topBar, bg) >= 3.2) {
      peak = topBar;
    } else if (contrastRatio(dots, bg) >= 3.5) {
      peak = dots;
    } else if (osc[0] && contrastRatio(osc[0], bg) >= 3.5) {
      peak = osc[0];
    } else {
      peak = relativeLuminance(bg) > 0.25 ? "#0b0e14" : "#ffffff";
    }
  }

  return { bg, dots, bars, osc, peak };
}

/**
 * Case-insensitive INI parser for Winamp `pledit.txt`.
 */
export function parsePleditTxt(raw: string | undefined): WszPleditColors {
  const result: WszPleditColors = { ...DEFAULT_PLEDIT_COLORS };
  if (!raw?.trim()) {
    return result;
  }

  const lines = raw.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("[") || line.startsWith(";") || line.startsWith("//")) {
      continue;
    }
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;

    const key = line.slice(0, eqIdx).trim().toLowerCase();
    const val = line
      .slice(eqIdx + 1)
      .replace(/\/\/.*$/, "")
      .replace(/;.*$/, "")
      .trim()
      .replace(/^["']|["']$/g, "");
    if (!val) continue;

    switch (key) {
      case "normal": {
        const hex = normalizeHex(val);
        if (hex) result.normal = hex;
        break;
      }
      case "current": {
        const hex = normalizeHex(val);
        if (hex) result.current = hex;
        break;
      }
      case "normalbg": {
        const hex = normalizeHex(val);
        if (hex) result.normalBg = hex;
        break;
      }
      case "selectedbg": {
        const hex = normalizeHex(val);
        if (hex) result.selectedBg = hex;
        break;
      }
      case "font": {
        result.font = val;
        break;
      }
      case "mbbg": {
        const hex = normalizeHex(val);
        if (hex) result.mbBg = hex;
        break;
      }
      case "mbfg": {
        const hex = normalizeHex(val);
        if (hex) result.mbFg = hex;
        break;
      }
      default:
        break;
    }
  }

  return result;
}

const README_MAX_CHARS = 600;

/**
 * Extracts `readme.txt` or `skin.txt` from a `.wsz` archive, normalized and
 * truncated to at most 600 characters.
 */
export function parseReadmeTxt(files: Record<string, Uint8Array>): string | undefined {
  const bytes = findZipEntry(files, "readme.txt") ?? findZipEntry(files, "skin.txt");
  if (!bytes || bytes.length === 0) return undefined;

  const decoded = new TextDecoder("utf-8", { fatal: false })
    .decode(bytes)
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (!decoded) return undefined;
  if (decoded.length <= README_MAX_CHARS) return decoded;
  return `${decoded.slice(0, README_MAX_CHARS - 1).trimEnd()}…`;
}
