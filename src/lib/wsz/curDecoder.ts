import { zlibSync } from "fflate";

export interface DecodedRgbaCursor {
  width: number;
  height: number;
  hotspotX: number;
  hotspotY: number;
  rgba: Uint8ClampedArray;
  pngBytes?: undefined;
}

export interface DecodedPngCursor {
  width: number;
  height: number;
  hotspotX: number;
  hotspotY: number;
  pngBytes: Uint8Array;
  rgba?: undefined;
}

export type DecodedCursor = DecodedRgbaCursor | DecodedPngCursor;

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function bytesToBase64(bytes: Uint8Array): string {
  let out = "";
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i] ?? 0;
    const b1 = i + 1 < len ? (bytes[i + 1] ?? 0) : 0;
    const b2 = i + 2 < len ? (bytes[i + 2] ?? 0) : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64_ALPHABET[(triplet >> 18) & 0x3f] ?? "";
    out += BASE64_ALPHABET[(triplet >> 12) & 0x3f] ?? "";
    out += i + 1 < len ? (BASE64_ALPHABET[(triplet >> 6) & 0x3f] ?? "") : "=";
    out += i + 2 < len ? (BASE64_ALPHABET[triplet & 0x3f] ?? "") : "=";
  }
  return out;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    const byte = data[i] ?? 0;
    const entry = CRC32_TABLE[(c ^ byte) & 0xff] ?? 0;
    c = entry ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function writeUint32BE(target: Uint8Array, offset: number, value: number): void {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

function makePngChunk(type: string, payload: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + payload.length);
  writeUint32BE(chunk, 0, payload.length);
  chunk[4] = type.charCodeAt(0) & 0xff;
  chunk[5] = type.charCodeAt(1) & 0xff;
  chunk[6] = type.charCodeAt(2) & 0xff;
  chunk[7] = type.charCodeAt(3) & 0xff;
  chunk.set(payload, 8);
  const crc = crc32(chunk.subarray(4, 8 + payload.length));
  writeUint32BE(chunk, 8 + payload.length, crc);
  return chunk;
}

/**
 * Pure-TS minimal RGBA PNG encoder using fflate.zlibSync + CRC32.
 * Works identically in browser and Node/Vitest without Canvas.
 */
export function encodeRgbaToPng(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): Uint8Array {
  const rowBytes = width * 4;
  const raw = new Uint8Array(height * (1 + rowBytes));
  for (let y = 0; y < height; y++) {
    const dstOff = y * (1 + rowBytes);
    raw[dstOff] = 0; // Filter type 0 (None)
    const srcOff = y * rowBytes;
    raw.set(rgba.subarray(srcOff, srcOff + rowBytes), dstOff + 1);
  }

  const compressed = zlibSync(raw, { level: 6 });

  const ihdr = new Uint8Array(13);
  writeUint32BE(ihdr, 0, width);
  writeUint32BE(ihdr, 4, height);
  ihdr[8] = 8; // Bit depth
  ihdr[9] = 6; // Color type: RGBA
  ihdr[10] = 0; // Compression
  ihdr[11] = 0; // Filter
  ihdr[12] = 0; // Interlace

  const ihdrChunk = makePngChunk("IHDR", ihdr);
  const idatChunk = makePngChunk("IDAT", compressed);
  const iendChunk = makePngChunk("IEND", new Uint8Array(0));

  const out = new Uint8Array(
    PNG_SIGNATURE.length + ihdrChunk.length + idatChunk.length + iendChunk.length,
  );
  let cursor = 0;
  out.set(PNG_SIGNATURE, cursor);
  cursor += PNG_SIGNATURE.length;
  out.set(ihdrChunk, cursor);
  cursor += ihdrChunk.length;
  out.set(idatChunk, cursor);
  cursor += idatChunk.length;
  out.set(iendChunk, cursor);

  return out;
}

export function encodeRgbaToPngDataUrl(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): string {
  const png = encodeRgbaToPng(rgba, width, height);
  return `data:image/png;base64,${bytesToBase64(png)}`;
}

function readFourCC(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset] ?? 0,
    bytes[offset + 1] ?? 0,
    bytes[offset + 2] ?? 0,
    bytes[offset + 3] ?? 0,
  );
}

function clampHotspot(value: number, dim: number): number {
  if (!Number.isFinite(value) || dim <= 0) return 0;
  return Math.max(0, Math.min(dim - 1, Math.trunc(value)));
}

function isPngPayload(data: Uint8Array): boolean {
  return (
    data.length >= 24 &&
    data[0] === 0x89 &&
    data[1] === 0x50 &&
    data[2] === 0x4e &&
    data[3] === 0x47
  );
}

function decodePngEntry(
  data: Uint8Array,
  dirWidth: number,
  dirHeight: number,
  rawHotspotX: number,
  rawHotspotY: number,
): DecodedPngCursor | undefined {
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const width = dv.getUint32(16, false) || dirWidth;
  const height = dv.getUint32(20, false) || dirHeight;
  if (width <= 0 || height <= 0 || width > 512 || height > 512) return undefined;
  return {
    width,
    height,
    hotspotX: clampHotspot(rawHotspotX, width),
    hotspotY: clampHotspot(rawHotspotY, height),
    pngBytes: data.slice(),
  };
}

function decodeDibEntry(
  data: Uint8Array,
  dirWidth: number,
  dirHeight: number,
  rawHotspotX: number,
  rawHotspotY: number,
): DecodedRgbaCursor | undefined {
  if (data.length < 40) return undefined;
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);

  const biSize = dv.getUint32(0, true);
  if (biSize < 40 || biSize > data.length) return undefined;

  const biWidth = dv.getInt32(4, true);
  const biHeight = dv.getInt32(8, true);
  const biBitCount = dv.getUint16(14, true);
  const biCompression = dv.getUint32(16, true);
  const biClrUsed = dv.getUint32(32, true);

  if (biCompression !== 0) return undefined;
  if (
    biBitCount !== 1 &&
    biBitCount !== 4 &&
    biBitCount !== 8 &&
    biBitCount !== 24 &&
    biBitCount !== 32
  ) {
    return undefined;
  }

  const bottomUp = biHeight > 0;
  const absBiHeight = Math.abs(biHeight);
  const width = biWidth > 0 ? biWidth : dirWidth;
  const height =
    dirHeight > 0 && absBiHeight === dirHeight * 2 ? dirHeight : Math.floor(absBiHeight / 2);

  if (width <= 0 || height <= 0 || width > 256 || height > 256) return undefined;

  const paletteCount = biBitCount <= 8 ? (biClrUsed > 0 ? biClrUsed : 1 << biBitCount) : 0;
  const paletteOffset = biSize;
  const xorOffset = paletteOffset + paletteCount * 4;
  if (xorOffset > data.length) return undefined;

  const xorRowStride = Math.floor((width * biBitCount + 31) / 32) * 4;
  const xorTotalBytes = xorRowStride * height;
  if (xorOffset + xorTotalBytes > data.length) return undefined;

  const andOffset = xorOffset + xorTotalBytes;
  const andRowStride = Math.floor((width + 31) / 32) * 4;
  const hasAndMask = andOffset + andRowStride * height <= data.length;

  const rgba = new Uint8ClampedArray(width * height * 4);
  let anyNonZeroAlpha = false;

  for (let y = 0; y < height; y++) {
    const srcRow = bottomUp ? height - 1 - y : y;
    const xorRow = xorOffset + srcRow * xorRowStride;
    const andRow = andOffset + srcRow * andRowStride;

    for (let x = 0; x < width; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 255;

      if (biBitCount === 1) {
        const byte = data[xorRow + (x >> 3)] ?? 0;
        const idx = (byte >> (7 - (x & 7))) & 1;
        const pOff = paletteOffset + idx * 4;
        b = data[pOff] ?? 0;
        g = data[pOff + 1] ?? 0;
        r = data[pOff + 2] ?? 0;
      } else if (biBitCount === 4) {
        const byte = data[xorRow + (x >> 1)] ?? 0;
        const idx = (x & 1) === 0 ? (byte >> 4) & 0x0f : byte & 0x0f;
        const pOff = paletteOffset + idx * 4;
        b = data[pOff] ?? 0;
        g = data[pOff + 1] ?? 0;
        r = data[pOff + 2] ?? 0;
      } else if (biBitCount === 8) {
        const idx = data[xorRow + x] ?? 0;
        const pOff = paletteOffset + idx * 4;
        b = data[pOff] ?? 0;
        g = data[pOff + 1] ?? 0;
        r = data[pOff + 2] ?? 0;
      } else if (biBitCount === 24) {
        const pOff = xorRow + x * 3;
        b = data[pOff] ?? 0;
        g = data[pOff + 1] ?? 0;
        r = data[pOff + 2] ?? 0;
      } else {
        const pOff = xorRow + x * 4;
        b = data[pOff] ?? 0;
        g = data[pOff + 1] ?? 0;
        r = data[pOff + 2] ?? 0;
        a = data[pOff + 3] ?? 0;
        if (a !== 0) anyNonZeroAlpha = true;
      }

      if (biBitCount < 32 && hasAndMask) {
        const maskByte = data[andRow + (x >> 3)] ?? 0;
        const andBit = (maskByte >> (7 - (x & 7))) & 1;
        if (andBit === 1) {
          a = 0;
        }
      }

      const dst = (y * width + x) * 4;
      rgba[dst] = r;
      rgba[dst + 1] = g;
      rgba[dst + 2] = b;
      rgba[dst + 3] = a;
    }
  }

  // For 32bpp cursors whose alpha byte is all zero (legacy XP/2000 tools), apply AND mask.
  if (biBitCount === 32 && !anyNonZeroAlpha && hasAndMask) {
    for (let y = 0; y < height; y++) {
      const srcRow = bottomUp ? height - 1 - y : y;
      const andRow = andOffset + srcRow * andRowStride;
      for (let x = 0; x < width; x++) {
        const maskByte = data[andRow + (x >> 3)] ?? 0;
        const andBit = (maskByte >> (7 - (x & 7))) & 1;
        rgba[(y * width + x) * 4 + 3] = andBit === 1 ? 0 : 255;
      }
    }
  }

  return {
    width,
    height,
    hotspotX: clampHotspot(rawHotspotX, width),
    hotspotY: clampHotspot(rawHotspotY, height),
    rgba,
  };
}

function decodeRiffAcon(bytes: Uint8Array, depth: number): DecodedCursor | undefined {
  if (bytes.length < 20 || depth > 3) return undefined;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const chunkId = readFourCC(bytes, offset);
    const chunkSize = dv.getUint32(offset + 4, true);
    const payloadStart = offset + 8;
    const payloadEnd = Math.min(bytes.length, payloadStart + chunkSize);

    if (chunkId === "LIST" && payloadStart + 4 <= payloadEnd) {
      const formType = readFourCC(bytes, payloadStart);
      if (formType === "fram") {
        let sub = payloadStart + 4;
        while (sub + 8 <= payloadEnd) {
          const subId = readFourCC(bytes, sub);
          const subSize = dv.getUint32(sub + 4, true);
          const subStart = sub + 8;
          const subEnd = Math.min(payloadEnd, subStart + subSize);
          if (subId === "icon" && subEnd > subStart) {
            const decoded = decodeCurInternal(bytes.subarray(subStart, subEnd), depth + 1);
            if (decoded) return decoded;
          }
          const subStep = 8 + subSize + (subSize & 1);
          if (subStep <= 8) break;
          sub += subStep;
        }
      }
    }

    const step = 8 + chunkSize + (chunkSize & 1);
    if (step <= 8) break;
    offset += step;
  }

  return undefined;
}

function decodeCurInternal(bytes: Uint8Array, depth: number): DecodedCursor | undefined {
  if (bytes.length < 12) return undefined;

  // Handle RIFF ACON (.ani animated cursors stored under .cur extension)
  if (readFourCC(bytes, 0) === "RIFF" && readFourCC(bytes, 8) === "ACON") {
    return decodeRiffAcon(bytes, depth);
  }

  if (bytes.length < 22) return undefined;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const reserved = dv.getUint16(0, true);
  const type = dv.getUint16(2, true);
  const count = dv.getUint16(4, true);

  if (reserved !== 0 || (type !== 1 && type !== 2) || count < 1) {
    return undefined;
  }

  const maxEntries = Math.min(count, Math.floor((bytes.length - 6) / 16));
  let fallbackDecoded: DecodedCursor | undefined;

  for (let i = 0; i < maxEntries; i++) {
    const entryOff = 6 + i * 16;
    const rawW = bytes[entryOff] ?? 0;
    const rawH = bytes[entryOff + 1] ?? 0;
    const dirWidth = rawW === 0 ? 256 : rawW;
    const dirHeight = rawH === 0 ? 256 : rawH;
    const hotspotX = type === 2 ? dv.getUint16(entryOff + 4, true) : 0;
    const hotspotY = type === 2 ? dv.getUint16(entryOff + 6, true) : 0;
    const bytesInRes = dv.getUint32(entryOff + 8, true);
    const imageOffset = dv.getUint32(entryOff + 12, true);

    if (imageOffset >= bytes.length) continue;
    const end = bytesInRes > 0 ? Math.min(bytes.length, imageOffset + bytesInRes) : bytes.length;
    if (end <= imageOffset + 8) continue;

    const payload = bytes.subarray(imageOffset, end);
    const decoded = isPngPayload(payload)
      ? decodePngEntry(payload, dirWidth, dirHeight, hotspotX, hotspotY)
      : decodeDibEntry(payload, dirWidth, dirHeight, hotspotX, hotspotY);

    if (!decoded) continue;
    if (decoded.width <= 64 && decoded.height <= 64) {
      return decoded;
    }
    if (fallbackDecoded === undefined) {
      fallbackDecoded = decoded;
    }
  }

  return fallbackDecoded;
}

/**
 * Decodes a Win32 `.cur`, `.ico`, or `RIFF` `ACON` animated cursor buffer.
 */
export function decodeCur(bytes: Uint8Array): DecodedCursor | undefined {
  return decodeCurInternal(bytes, 0);
}

function downsampleRgbaCursor(cursor: DecodedRgbaCursor, maxDim: number): DecodedRgbaCursor {
  const scale = Math.min(maxDim / cursor.width, maxDim / cursor.height);
  const newW = Math.max(1, Math.round(cursor.width * scale));
  const newH = Math.max(1, Math.round(cursor.height * scale));
  const out = new Uint8ClampedArray(newW * newH * 4);

  for (let y = 0; y < newH; y++) {
    const srcY = Math.min(cursor.height - 1, Math.floor((y * cursor.height) / newH));
    for (let x = 0; x < newW; x++) {
      const srcX = Math.min(cursor.width - 1, Math.floor((x * cursor.width) / newW));
      const s = (srcY * cursor.width + srcX) * 4;
      const d = (y * newW + x) * 4;
      out[d] = cursor.rgba[s] ?? 0;
      out[d + 1] = cursor.rgba[s + 1] ?? 0;
      out[d + 2] = cursor.rgba[s + 2] ?? 0;
      out[d + 3] = cursor.rgba[s + 3] ?? 0;
    }
  }

  return {
    width: newW,
    height: newH,
    hotspotX: clampHotspot(Math.round(cursor.hotspotX * scale), newW),
    hotspotY: clampHotspot(Math.round(cursor.hotspotY * scale), newH),
    rgba: out,
  };
}

const MAX_CSS_CURSOR_DIM = 64;

/**
 * Converts a Win32 `.cur` or `RIFF` `ACON` buffer into a ready-to-use CSS
 * `cursor` declaration (`url("data:image/png;base64,...") <hotX> <hotY>, <fallback>`).
 */
export function decodeCurToCssCursor(bytes: Uint8Array, fallback = "auto"): string | undefined {
  const decoded = decodeCur(bytes);
  if (!decoded) return undefined;

  if (decoded.pngBytes) {
    // Browsers reject CSS cursors > 128px; clamp PNG entries strictly.
    if (decoded.width > 128 || decoded.height > 128) return undefined;
    const dataUrl = `data:image/png;base64,${bytesToBase64(decoded.pngBytes)}`;
    return `url("${dataUrl}") ${decoded.hotspotX} ${decoded.hotspotY}, ${fallback}`;
  }

  const sized =
    decoded.width > MAX_CSS_CURSOR_DIM || decoded.height > MAX_CSS_CURSOR_DIM
      ? downsampleRgbaCursor(decoded, MAX_CSS_CURSOR_DIM)
      : decoded;

  const dataUrl = encodeRgbaToPngDataUrl(sized.rgba, sized.width, sized.height);
  return `url("${dataUrl}") ${sized.hotspotX} ${sized.hotspotY}, ${fallback}`;
}
