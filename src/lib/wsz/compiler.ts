import { unzipSync } from "fflate";
import { decodeCurToCssCursor } from "./curDecoder";
import {
  deriveWszPalette,
  relativeLuminance,
  rgbToHex,
  type SampledWszPixels,
} from "./paletteDeriver";
import { findZipEntry, parsePleditTxt, parseReadmeTxt, parseViscolorTxt } from "./textParsers";
import type {
  CompiledWszSkin,
  WszCursors,
  WszDigitKey,
  WszSkinSource,
  WszSpriteSheet,
  WszTransportSprites,
} from "./types";

interface DecodedRaster {
  width: number;
  height: number;
  draw(
    ctx: CanvasRenderingContext2D,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ): void;
  close(): void;
}

function canUseDomCanvas(): boolean {
  return typeof document !== "undefined" && typeof document.createElement === "function";
}

function loadViaImageElement(blob: Blob): Promise<DecodedRaster | undefined> {
  if (typeof Image === "undefined" || typeof URL === "undefined") {
    return Promise.resolve(undefined);
  }
  const objectUrl = URL.createObjectURL(blob);
  return new Promise((resolve) => {
    const img = new Image();
    const cleanup = () => {
      URL.revokeObjectURL(objectUrl);
    };
    img.onload = () => {
      cleanup();
      if (img.naturalWidth <= 0 || img.naturalHeight <= 0) {
        resolve(undefined);
        return;
      }
      resolve({
        width: img.naturalWidth,
        height: img.naturalHeight,
        draw(ctx, sx, sy, sw, sh, dx, dy, dw, dh) {
          ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
        },
        close() {
          // HTMLImageElement has no explicit close method.
        },
      });
    };
    img.onerror = () => {
      cleanup();
      resolve(undefined);
    };
    img.src = objectUrl;
  });
}

async function decodeBmpBytes(bytes: Uint8Array | undefined): Promise<DecodedRaster | undefined> {
  if (!bytes || bytes.length < 16 || !canUseDomCanvas() || typeof Blob === "undefined") {
    return undefined;
  }

  // Copy into a fresh ArrayBuffer-backed Uint8Array for strict BlobPart compatibility.
  const blob = new Blob([bytes.slice()], { type: "image/bmp" });

  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob);
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          width: bitmap.width,
          height: bitmap.height,
          draw(ctx, sx, sy, sw, sh, dx, dy, dw, dh) {
            ctx.drawImage(bitmap, sx, sy, sw, sh, dx, dy, dw, dh);
          },
          close() {
            bitmap.close();
          },
        };
      }
      bitmap.close();
    } catch {
      // Fall through to HTMLImageElement decoder (handles 24bpp / RLE8 BMP edge cases).
    }
  }

  return loadViaImageElement(blob);
}

function makeCanvas(
  width: number,
  height: number,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | undefined {
  if (!canUseDomCanvas() || width <= 0 || height <= 0) return undefined;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return undefined;
  ctx.imageSmoothingEnabled = false;
  return { canvas, ctx };
}

function sliceSprite(
  img: DecodedRaster | undefined,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  requireFullSize = false,
): string | undefined {
  if (!img || sx < 0 || sy < 0 || sw <= 0 || sh <= 0) return undefined;
  if (sx >= img.width || sy >= img.height) return undefined;

  const availW = Math.min(sw, img.width - sx);
  const availH = Math.min(sh, img.height - sy);
  if (availW <= 0 || availH <= 0) return undefined;
  if (requireFullSize && (availW < sw || availH < sh)) return undefined;

  const surface = makeCanvas(availW, availH);
  if (!surface) return undefined;
  img.draw(surface.ctx, sx, sy, availW, availH, 0, 0, availW, availH);
  return surface.canvas.toDataURL("image/png");
}

function drawClamped(
  img: DecodedRaster,
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
): boolean {
  if (sx < 0 || sy < 0 || sx >= img.width || sy >= img.height) return false;
  const clampedW = Math.min(sw, img.width - sx);
  const clampedH = Math.min(sh, img.height - sy);
  if (clampedW <= 0 || clampedH <= 0) return false;
  img.draw(ctx, sx, sy, clampedW, clampedH, dx, dy, dw, dh);
  return true;
}

/**
 * Builds the canonical 60x60 9-slice frame border composite from `pledit.bmp`
 * (`border-image-slice: 20 14 14 14`), leaving the center (14, 20, 32, 26)
 * transparent so the panel surface renders cleanly inside.
 */
function buildPleditFrameBorder(pleditImg: DecodedRaster | undefined): string | undefined {
  if (!pleditImg || pleditImg.width < 180 || pleditImg.height < 110) return undefined;
  const surface = makeCanvas(60, 60);
  if (!surface) return undefined;
  const { canvas, ctx } = surface;

  // Top-left (0, 0, 14, 20) -> (0, 0, 14, 20)
  drawClamped(pleditImg, ctx, 0, 0, 14, 20, 0, 0, 14, 20);
  // Top tile (127, 0, 25, 20) -> tiled cleanly across (14, 0, 32, 20)
  drawClamped(pleditImg, ctx, 127, 0, 25, 20, 14, 0, 25, 20);
  drawClamped(pleditImg, ctx, 127, 0, 7, 20, 39, 0, 7, 20);
  // Top-right (164, 0, 14, 20) -> (46, 0, 14, 20)
  drawClamped(pleditImg, ctx, 164, 0, 14, 20, 46, 0, 14, 20);

  // Left tile (0, 42, 12, 29) -> (0, 20, 14, 26)
  drawClamped(pleditImg, ctx, 0, 42, 12, 26, 0, 20, 14, 26);
  // Right tile (39, 42, 12, 29) outermost edge (avoids scrollbar) -> (46, 20, 14, 26)
  drawClamped(pleditImg, ctx, 39, 42, 12, 26, 46, 20, 14, 26);

  // Bottom-left (0, 96, 14, 14) -> (0, 46, 14, 14)
  drawClamped(pleditImg, ctx, 0, 96, 14, 14, 0, 46, 14, 14);
  // Bottom tile (179, 24, 25, 14) -> tiled cleanly across (14, 46, 32, 14)
  drawClamped(pleditImg, ctx, 179, 24, 25, 14, 14, 46, 25, 14);
  drawClamped(pleditImg, ctx, 179, 24, 7, 14, 39, 46, 7, 14);
  // Bottom-right (262, 96, 14, 14) -> (46, 46, 14, 14)
  drawClamped(pleditImg, ctx, 262, 96, 14, 14, 46, 46, 14, 14);

  return canvas.toDataURL("image/png");
}

function sampleAverageHex(
  img: DecodedRaster | undefined,
  rects: readonly (readonly [number, number, number, number])[],
): string | undefined {
  if (!img || !canUseDomCanvas()) return undefined;
  let totalR = 0;
  let totalG = 0;
  let totalB = 0;
  let count = 0;

  for (const [rx, ry, rw, rh] of rects) {
    if (rx >= img.width || ry >= img.height) continue;
    const w = Math.min(rw, img.width - rx);
    const h = Math.min(rh, img.height - ry);
    if (w <= 0 || h <= 0) continue;

    const surface = makeCanvas(w, h);
    if (!surface) continue;
    img.draw(surface.ctx, rx, ry, w, h, 0, 0, w, h);
    const data = surface.ctx.getImageData(0, 0, w, h).data;
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3] ?? 255;
      if (a < 128) continue;
      totalR += data[i] ?? 0;
      totalG += data[i + 1] ?? 0;
      totalB += data[i + 2] ?? 0;
      count++;
    }
  }

  if (count === 0) return undefined;
  return rgbToHex(totalR / count, totalG / count, totalB / count);
}

/**
 * Samples the most contrasting pixel color (farthest luminance from `bgHex`)
 * inside a region — useful for extracting titlebar foreground text/chrome color.
 */
function sampleContrastingHex(
  img: DecodedRaster | undefined,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  bgHex: string | undefined,
): string | undefined {
  if (!img || !bgHex || rx >= img.width || ry >= img.height) return undefined;
  const w = Math.min(rw, img.width - rx);
  const h = Math.min(rh, img.height - ry);
  if (w <= 0 || h <= 0) return undefined;

  const surface = makeCanvas(w, h);
  if (!surface) return undefined;
  img.draw(surface.ctx, rx, ry, w, h, 0, 0, w, h);
  const data = surface.ctx.getImageData(0, 0, w, h).data;

  const bgLum = relativeLuminance(bgHex);
  let bestHex: string | undefined;
  let bestDiff = 0;

  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] ?? 255;
    if (a < 128) continue;
    const hex = rgbToHex(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0);
    const diff = Math.abs(relativeLuminance(hex) - bgLum);
    if (diff > bestDiff) {
      bestDiff = diff;
      bestHex = hex;
    }
  }
  return bestDiff >= 0.15 ? bestHex : undefined;
}

function decodeFirstCur(
  files: Record<string, Uint8Array>,
  candidates: readonly string[],
  fallback: string,
): string | undefined {
  for (const filename of candidates) {
    const entry = findZipEntry(files, filename);
    if (!entry) continue;
    const css = decodeCurToCssCursor(entry, fallback);
    if (css) return css;
  }
  return undefined;
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function deriveSkinId(source: WszSkinSource): string {
  switch (source.kind) {
    case "curated":
    case "museum":
      return `wsz:${source.md5}`;
    case "upload":
      return `wsz:upload:${source.id}`;
    case "url":
      return `wsz:url:${fnv1aHex(source.url)}`;
  }
}

function cleanSkinName(rawName: string): string {
  const stripped = rawName
    .replace(/\.wsz$/i, "")
    .replace(/[_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return stripped || "Winamp Skin";
}

function makeShortLabel(name: string): string {
  if (name.length <= 14) return name;
  return `${name.slice(0, 13).trimEnd()}…`;
}

function deriveDescription(readme: string | undefined, source: WszSkinSource): string {
  if (readme) {
    const firstLine = readme
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l.length >= 6 && !/^[-=*_#]+$/.test(l));
    if (firstLine) {
      return firstLine.length > 120 ? `${firstLine.slice(0, 119).trimEnd()}…` : firstLine;
    }
  }
  if (source.kind === "museum") {
    return "Winamp Skin Museum archive (.wsz)";
  }
  if (source.kind === "upload") {
    return "Custom uploaded Winamp 2.x (.wsz) skin";
  }
  return "Classic Winamp 2.x (.wsz) skin";
}

function cssUrlOrNone(dataUrl: string | undefined): string {
  return dataUrl ? `url("${dataUrl}")` : "none";
}

/**
 * Compiles a raw Winamp 2.x `.wsz` zip archive into a complete `CompiledWszSkin`
 * containing sliced bitmap chrome sprites, decoded `.cur`/`ACON` cursors,
 * parsed `viscolor.txt`/`pledit.txt` palettes, CSS custom properties, and canvas tokens.
 */
export async function compileWszBytes(
  bytes: Uint8Array,
  source: WszSkinSource,
): Promise<CompiledWszSkin> {
  if (bytes.byteLength < 22) {
    throw new Error("Invalid .wsz archive: file is too small to be a valid ZIP archive.");
  }

  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to unzip .wsz archive (${source.name}): ${detail}`);
  }

  if (Object.keys(files).length === 0) {
    throw new Error(`Invalid .wsz archive (${source.name}): archive contains no files.`);
  }

  const decoder = new TextDecoder("utf-8", { fatal: false });
  const viscolorBytes = findZipEntry(files, "viscolor.txt");
  const pleditBytes = findZipEntry(files, "pledit.txt");

  const visColors = parseViscolorTxt(viscolorBytes ? decoder.decode(viscolorBytes) : undefined);
  const pledit = parsePleditTxt(pleditBytes ? decoder.decode(pleditBytes) : undefined);
  const readme = parseReadmeTxt(files);

  // Decode cursors (pure TS — works in both browser and Node/Vitest)
  const cursors: WszCursors = {
    normal: decodeFirstCur(files, ["normal.cur", "eqnormal.cur", "pnormal.cur"], "auto"),
    pointer: decodeFirstCur(
      files,
      ["winbut.cur", "mainmenu.cur", "mmenu.cur", "pwinbut.cur"],
      "pointer",
    ),
    slider: decodeFirstCur(files, ["eqslid.cur", "volbal.cur", "posbar.cur"], "ns-resize"),
    titlebar: decodeFirstCur(files, ["titlebar.cur", "eqtitle.cur", "ptbar.cur"], "grab"),
  };

  // Decode canonical Winamp 2.x BMP sprite sheets in parallel
  const [mainImg, titlebarImg, pleditImg, eqmainImg, cbuttonsImg, posbarImg, numsImg, textImg] =
    await Promise.all([
      decodeBmpBytes(findZipEntry(files, "main.bmp")),
      decodeBmpBytes(findZipEntry(files, "titlebar.bmp")),
      decodeBmpBytes(findZipEntry(files, "pledit.bmp")),
      decodeBmpBytes(findZipEntry(files, "eqmain.bmp")),
      decodeBmpBytes(findZipEntry(files, "cbuttons.bmp")),
      decodeBmpBytes(findZipEntry(files, "posbar.bmp")),
      decodeBmpBytes(findZipEntry(files, "nums_ex.bmp") ?? findZipEntry(files, "numbers.bmp")),
      decodeBmpBytes(findZipEntry(files, "text.bmp")),
    ]);

  const sampledPixels: SampledWszPixels = {};
  const transport: WszTransportSprites = {};
  const digits: Partial<Record<WszDigitKey, string>> = {};
  const eqSliderFrames: string[] = [];

  let titlebarLeftUrl: string | undefined;
  let titlebarCenterUrl: string | undefined;
  let titlebarRightUrl: string | undefined;
  let titlebarFullUrl: string | undefined;
  let frameBorderImageUrl: string | undefined;
  let mainBgUrl: string | undefined;
  let eqPanelBgUrl: string | undefined;
  let panelTileUrl: string | undefined;
  let eqThumbUrl: string | undefined;
  let eqThumbActiveUrl: string | undefined;
  let toggleOnUrl: string | undefined;
  let toggleOffUrl: string | undefined;
  let posbarTrackUrl: string | undefined;
  let posbarThumbUrl: string | undefined;
  let posbarThumbActiveUrl: string | undefined;
  let textSheetUrl: string | undefined;
  let textSheetWidth: number | undefined;
  let textSheetHeight: number | undefined;

  try {
    // 1. Titlebar (canonical active strip at (27, 0, 275, 14), fallback eqmain.bmp (0, 134, 275, 14))
    // Use x=196..244 (right-middle quiet zone) for repeating center tile so neither left-aligned Win95
    // titles ("BVAmp SE") nor centered "WINAMP" wordmarks repeat awkwardly across wide headers.
    if (titlebarImg && titlebarImg.width >= 100 && titlebarImg.height >= 14) {
      titlebarLeftUrl = sliceSprite(titlebarImg, 27, 0, 25, 14);
      titlebarCenterUrl =
        sliceSprite(titlebarImg, 196, 0, 48, 14, true) ?? sliceSprite(titlebarImg, 52, 0, 48, 14);
      titlebarRightUrl = sliceSprite(titlebarImg, 277, 0, 25, 14);
      titlebarFullUrl = sliceSprite(titlebarImg, 27, 0, 275, 14);
      sampledPixels.titlebarBg = sampleAverageHex(titlebarImg, [[196, 2, 48, 10]]);
      sampledPixels.titlebarFg = sampleContrastingHex(
        titlebarImg,
        110,
        2,
        105,
        10,
        sampledPixels.titlebarBg,
      );
    } else if (eqmainImg && eqmainImg.height >= 148) {
      titlebarLeftUrl = sliceSprite(eqmainImg, 0, 134, 25, 14);
      titlebarCenterUrl =
        sliceSprite(eqmainImg, 175, 134, 48, 14, true) ?? sliceSprite(eqmainImg, 25, 134, 48, 14);
      titlebarRightUrl = sliceSprite(eqmainImg, 250, 134, 25, 14);
      titlebarFullUrl = sliceSprite(eqmainImg, 0, 134, 275, 14);
      sampledPixels.titlebarBg = sampleAverageHex(eqmainImg, [[175, 136, 48, 10]]);
      sampledPixels.titlebarFg = sampleContrastingHex(
        eqmainImg,
        80,
        136,
        115,
        10,
        sampledPixels.titlebarBg,
      );
    }

    // 2. pledit.bmp 60x60 composite 9-slice border
    frameBorderImageUrl = buildPleditFrameBorder(pleditImg);

    // 3. main.bmp background & surface sampling
    if (mainImg) {
      mainBgUrl = sliceSprite(mainImg, 0, 0, mainImg.width, mainImg.height);
      sampledPixels.chassisSurface = sampleAverageHex(mainImg, [
        [4, 74, 266, 12],
        [4, 108, 266, 6],
      ]);
      sampledPixels.bevelHi = sampleAverageHex(mainImg, [[4, 0, 267, 2]]);
      sampledPixels.bevelLo = sampleAverageHex(mainImg, [
        [4, Math.max(0, mainImg.height - 2), 267, 2],
      ]);
      sampledPixels.buttonFace = sampleAverageHex(mainImg, [[16, 88, 114, 18]]);
    }

    // 4. eqmain.bmp panel, 28 slider frames, thumb & toggles
    if (eqmainImg) {
      eqPanelBgUrl = sliceSprite(eqmainImg, 0, 0, 275, 116);
      sampledPixels.eqPanelBg = sampleAverageHex(eqmainImg, [
        [4, 18, 10, 90],
        [261, 18, 10, 90],
        [20, 105, 235, 8],
      ]);

      for (let i = 0; i < 28; i++) {
        const col = i < 14 ? i : i - 14;
        const sx = 13 + col * 15;
        const sy = i < 14 ? 164 : 229;
        const frame = sliceSprite(eqmainImg, sx, sy, 14, 63, true);
        if (frame) {
          eqSliderFrames.push(frame);
        }
      }

      eqThumbUrl = sliceSprite(eqmainImg, 0, 164, 11, 11, true);
      eqThumbActiveUrl = sliceSprite(eqmainImg, 0, 176, 11, 11, true);
      toggleOffUrl = sliceSprite(eqmainImg, 10, 119, 25, 12, true);
      toggleOnUrl = sliceSprite(eqmainImg, 69, 119, 25, 12, true);
    }

    // 5. cbuttons.bmp transport controls & button face sampling
    if (cbuttonsImg) {
      transport.prev = sliceSprite(cbuttonsImg, 0, 0, 23, 18);
      transport.prevActive = sliceSprite(cbuttonsImg, 0, 18, 23, 18);
      transport.play = sliceSprite(cbuttonsImg, 23, 0, 23, 18);
      transport.playActive = sliceSprite(cbuttonsImg, 23, 18, 23, 18);
      transport.pause = sliceSprite(cbuttonsImg, 46, 0, 23, 18);
      transport.pauseActive = sliceSprite(cbuttonsImg, 46, 18, 23, 18);
      transport.stop = sliceSprite(cbuttonsImg, 69, 0, 23, 18);
      transport.stopActive = sliceSprite(cbuttonsImg, 69, 18, 23, 18);
      transport.next = sliceSprite(cbuttonsImg, 92, 0, 22, 18);
      transport.nextActive = sliceSprite(cbuttonsImg, 92, 18, 22, 18);
      transport.eject = sliceSprite(cbuttonsImg, 114, 0, 22, 16);
      transport.ejectActive = sliceSprite(cbuttonsImg, 114, 16, 22, 16);

      const cbtnFace = sampleAverageHex(cbuttonsImg, [[0, 0, 114, 18]]);
      if (cbtnFace) {
        sampledPixels.buttonFace = cbtnFace;
      }
    }

    // 6. posbar.bmp track & thumbs (guarded for narrow or thin posbar.bmp)
    if (posbarImg) {
      const trackH = Math.min(10, posbarImg.height);
      posbarTrackUrl = sliceSprite(posbarImg, 0, 0, Math.min(248, posbarImg.width), trackH);
      if (posbarImg.width >= 277) {
        posbarThumbUrl = sliceSprite(posbarImg, 248, 0, 29, trackH);
      }
      if (posbarImg.width >= 307) {
        posbarThumbActiveUrl = sliceSprite(posbarImg, 278, 0, 29, trackH);
      }
    }

    // 7. nums_ex.bmp / numbers.bmp bitmap digits (9x13)
    if (numsImg && numsImg.height >= 13) {
      const digitKeys: readonly WszDigitKey[] = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];
      for (let d = 0; d < digitKeys.length; d++) {
        const key = digitKeys[d];
        if (!key) continue;
        const url = sliceSprite(numsImg, d * 9, 0, 9, 13, true);
        if (url) digits[key] = url;
      }
      const blankUrl = sliceSprite(numsImg, 90, 0, 9, 13, true);
      if (blankUrl) digits[" "] = blankUrl;
      const minusUrl = sliceSprite(numsImg, 99, 0, 9, 13, true);
      if (minusUrl) digits["-"] = minusUrl;
    }

    // 8. text.bmp canonical top 155x18 glyph grid (crops taller sheets like 155x74)
    if (textImg) {
      const cropW = Math.min(155, textImg.width);
      const cropH = Math.min(18, textImg.height);
      textSheetUrl = sliceSprite(textImg, 0, 0, cropW, cropH);
      if (textSheetUrl) {
        textSheetWidth = cropW;
        textSheetHeight = cropH;
      }
    }

    // 9. Clean repeating surface tile from safe pledit.bmp / eqmain.bmp / main.bmp zones
    panelTileUrl =
      sliceSprite(pleditImg, 179, 24, 25, 14, true) ??
      sliceSprite(pleditImg, 127, 4, 25, 12, true) ??
      sliceSprite(eqmainImg, 4, 20, 10, 64, true) ??
      sliceSprite(mainImg, 6, 108, 64, 6);
  } finally {
    mainImg?.close();
    titlebarImg?.close();
    pleditImg?.close();
    eqmainImg?.close();
    cbuttonsImg?.close();
    posbarImg?.close();
    numsImg?.close();
    textImg?.close();
  }

  const hasSampledPixels = Object.values(sampledPixels).some((v) => v !== undefined);
  const derived = deriveWszPalette({
    visColors,
    pledit,
    sampledPixels: hasSampledPixels ? sampledPixels : undefined,
  });

  const sprites: WszSpriteSheet = {
    titlebarLeftUrl,
    titlebarCenterUrl,
    titlebarRightUrl,
    titlebarFullUrl,
    frameBorderImageUrl,
    mainBgUrl,
    eqPanelBgUrl,
    panelTileUrl,
    eqSliderFrames,
    eqThumbUrl,
    eqThumbActiveUrl,
    transport,
    toggleOnUrl,
    toggleOffUrl,
    posbarTrackUrl,
    posbarThumbUrl,
    posbarThumbActiveUrl,
    digits,
    textSheetUrl,
    textSheetWidth,
    textSheetHeight,
    cursors,
  };

  const cssVars: Record<string, string> = {
    ...derived.cssVars,
    "--wsz-border-img": cssUrlOrNone(frameBorderImageUrl),
    "--wsz-titlebar-left": cssUrlOrNone(titlebarLeftUrl),
    "--wsz-titlebar-center": cssUrlOrNone(titlebarCenterUrl),
    "--wsz-titlebar-right": cssUrlOrNone(titlebarRightUrl),
    "--wsz-main-bg": cssUrlOrNone(mainBgUrl),
    "--wsz-eq-bg": cssUrlOrNone(eqPanelBgUrl),
    "--wsz-panel-tile": cssUrlOrNone(panelTileUrl),
    "--wsz-cursor-normal": cursors.normal ?? "auto",
    "--wsz-cursor-pointer": cursors.pointer ?? "pointer",
    "--wsz-cursor-slider": cursors.slider ?? "ns-resize",
    "--wsz-cursor-titlebar": cursors.titlebar ?? "grab",
  };

  const name = cleanSkinName(source.name);

  return {
    id: deriveSkinId(source),
    name,
    shortLabel: makeShortLabel(name),
    description: deriveDescription(readme, source),
    source,
    swatch: derived.swatch,
    accentSwatch: derived.accentSwatch,
    isLight: derived.isLight,
    cssVars,
    canvas: derived.canvas,
    sprites,
    visColors,
    pledit,
    readme,
  };
}
