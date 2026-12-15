import { titlebarDetailFor, unpackSkin } from "./archive";
import { decodeCurToCssCursor } from "./curDecoder";
import { deriveWszPalette, rgbToHex, type SampledWszPixels } from "./paletteDeriver";
import {
  findZipEntry,
  hasViscolorPalette,
  parsePleditTxt,
  parseReadmeTxt,
  parseViscolorTxt,
} from "./textParsers";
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

// One intact title, with extra rows only where an inspected archive needs them.
// Never use a fixed horizontal slice as a repeating wallpaper.
function composeTitle(
  title: DecodedRaster | undefined,
  main: DecodedRaster | undefined,
  eq: DecodedRaster | undefined,
  detail?: { y: number; height: number },
) {
  const original = title && (title.width >= 302 || title.width === 275) && title.height >= 14;
  const fallback = eq && eq.width >= 275 && eq.height >= 148;
  const image = original ? title : fallback ? eq : undefined;
  if (!image) return undefined;
  const rows =
    original && main && main.width >= 275 && detail && main.height >= detail.y + detail.height
      ? detail
      : undefined;
  const surface = makeCanvas(275, 14 + (rows?.height ?? 0));
  if (!surface) return undefined;
  image.draw(
    surface.ctx,
    original && image.width >= 302 ? 27 : 0,
    original ? 0 : 134,
    275,
    14,
    0,
    0,
    275,
    14,
  );
  if (rows && main) main.draw(surface.ctx, 0, rows.y, 275, rows.height, 0, 14, 275, rows.height);
  return surface.canvas.toDataURL("image/png");
}

/** A static preview at Winamp's native 275×116. The title, transport and
 * mixer are distinct sheets in many archives. Do not leave the empty cutouts
 * from main.bmp visible, or use this composite behind interactive controls. */
async function playerPreview(
  files: Record<string, Uint8Array>,
  main: DecodedRaster,
  title?: DecodedRaster,
  buttons?: DecodedRaster,
  position?: DecodedRaster,
  digits?: DecodedRaster,
) {
  const surface = makeCanvas(275, 116);
  if (!surface) return undefined;
  const { ctx } = surface;
  const layers = await Promise.all(
    ["shufrep.bmp", "volume.bmp", "balance.bmp", "monoster.bmp", "playpaus.bmp"].map((name) =>
      decodeBmpBytes(findZipEntry(files, name)),
    ),
  );
  const [switches, volume, balance, stereo, status] = layers;
  function place(
    sheet: DecodedRaster | undefined,
    x: number,
    y: number,
    w: number,
    h: number,
    left: number,
    top: number,
  ) {
    if (sheet && x + w <= sheet.width && y + h <= sheet.height)
      sheet.draw(ctx, x, y, w, h, left, top, w, h);
  }
  try {
    place(main, 0, 0, 275, 116, 0, 0);
    place(title, title?.width === 275 ? 0 : 27, 0, 275, 14, 0, 0);
    place(title, 304, 0, 8, 43, 10, 22);
    for (const x of [48, 60, 78, 90]) place(digits, 0, 0, 9, 13, x, 26);
    place(status, 18, 0, 9, 9, 26, 28);
    place(stereo, 29, 12, 29, 12, 212, 41);
    place(stereo, 0, 0, 29, 12, 239, 41);
    place(volume, 0, 300, 68, 13, 107, 57);
    place(volume, 15, 422, 14, 11, 145, 58);
    place(balance, 9, 210, 38, 13, 177, 57);
    place(balance, 15, 422, 14, 11, 189, 58);
    place(switches, 0, 61, 46, 12, 219, 58);
    place(position, 0, 0, 248, 10, 16, 72);
    place(position, 248, 0, 29, 10, 16, 72);
    place(buttons, 0, 0, 114, 18, 16, 88);
    place(buttons, 114, 0, 22, 16, 136, 89);
    place(switches, 28, 0, 47, 15, 164, 89);
    place(switches, 0, 0, 28, 15, 210, 89);
    return surface.canvas.toDataURL("image/png");
  } finally {
    for (const layer of layers) layer?.close();
  }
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

/**
 * Compiles a raw Winamp 2.x `.wsz` zip archive into a complete `CompiledWszSkin`
 * containing sliced bitmap chrome sprites, decoded `.cur`/`ACON` cursors,
 * parsed `viscolor.txt`/`pledit.txt` palettes, CSS custom properties, and canvas tokens.
 */
export async function compileWszBytes(
  bytes: Uint8Array,
  source: WszSkinSource,
): Promise<CompiledWszSkin> {
  const { files, hasBitmap } = unpackSkin(bytes);
  const titlebarDetail = await titlebarDetailFor(source, bytes);

  const decoder = new TextDecoder("utf-8", { fatal: false });
  const viscolorBytes = findZipEntry(files, "viscolor.txt");
  const pleditBytes = findZipEntry(files, "pledit.txt");

  const visText = viscolorBytes ? decoder.decode(viscolorBytes) : "";
  const playlistText = pleditBytes ? decoder.decode(pleditBytes) : "";
  const hasColors =
    hasViscolorPalette(visText) ||
    /^[ \t]*(?:normal|current|normalbg|selectedbg)[ \t]*=[ \t]*["']?#?(?:[a-f\d]{3}){1,2}\b/im.test(
      playlistText,
    );
  const visColors = parseViscolorTxt(visText);
  const pledit = parsePleditTxt(playlistText);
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
  const [mainImg, titlebarImg, eqmainImg, cbuttonsImg, posbarImg, numsImg, textImg] =
    await Promise.all([
      decodeBmpBytes(findZipEntry(files, "main.bmp")),
      decodeBmpBytes(findZipEntry(files, "titlebar.bmp")),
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

  let titlebarFullUrl: string | undefined;
  let mainBgUrl: string | undefined;
  let eqThumbUrl: string | undefined;
  let eqThumbActiveUrl: string | undefined;
  let posbarTrackUrl: string | undefined;
  let posbarThumbUrl: string | undefined;
  let posbarThumbActiveUrl: string | undefined;
  let textSheetUrl: string | undefined;
  let textSheetWidth: number | undefined;
  let textSheetHeight: number | undefined;

  try {
    titlebarFullUrl = composeTitle(titlebarImg, mainImg, eqmainImg, titlebarDetail);
    // main.bmp background & surface sampling
    if (mainImg && mainImg.width >= 275 && mainImg.height >= 116) {
      mainBgUrl = await playerPreview(files, mainImg, titlebarImg, cbuttonsImg, posbarImg, numsImg);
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

    // eqmain.bmp panel, 28 slider frames and thumb
    if (eqmainImg) {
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
    }

    // cbuttons.bmp transport controls & button face sampling
    if (cbuttonsImg && cbuttonsImg.width >= 114 && cbuttonsImg.height >= 18) {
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

    // posbar.bmp track & thumbs (guarded for narrow or thin posbar.bmp)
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

    // nums_ex.bmp / numbers.bmp bitmap digits (9x13)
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

    // text.bmp canonical top 155x18 glyph grid (crops taller sheets like 155x74)
    if (textImg && textImg.width >= 155 && textImg.height >= 18) {
      const cropW = Math.min(155, textImg.width);
      const cropH = Math.min(18, textImg.height);
      textSheetUrl = sliceSprite(textImg, 0, 0, cropW, cropH);
      if (textSheetUrl) {
        textSheetWidth = cropW;
        textSheetHeight = cropH;
      }
    }

    const usableBitmap =
      mainBgUrl ||
      titlebarFullUrl ||
      eqSliderFrames.length ||
      digits["0"] ||
      transport.play ||
      posbarThumbUrl ||
      textSheetUrl;
    if (!hasColors && !(canUseDomCanvas() ? usableBitmap : hasBitmap)) {
      throw new Error("No usable Winamp artwork or palette found. Choose a classic .wsz skin.");
    }
  } finally {
    mainImg?.close();
    titlebarImg?.close();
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
    titlebarFullUrl,
    titlebarDetail,
    mainBgUrl,
    eqSliderFrames,
    eqThumbUrl,
    eqThumbActiveUrl,
    transport,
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
