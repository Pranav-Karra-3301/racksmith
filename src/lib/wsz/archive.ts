import { unzipSync } from "fflate";
import { MAX_WSZ_BYTES } from "./museumClient";
import type { WszSkinSource } from "./types";

// Minimum usable content for each sheet. Tiny bitmaps with a matching
// filename cannot contribute a valid title, control, digit, or player.
const BITMAPS = new Map<string, readonly [number, number]>([
  ["main.bmp", [275, 116]],
  ["titlebar.bmp", [275, 14]],
  ["eqmain.bmp", [13, 18]],
  ["cbuttons.bmp", [114, 18]],
  ["posbar.bmp", [277, 1]],
  ["nums_ex.bmp", [9, 13]],
  ["numbers.bmp", [9, 13]],
  ["text.bmp", [155, 18]],
  ["shufrep.bmp", [75, 15]],
  ["balance.bmp", [68, 433]],
  ["volume.bmp", [68, 433]],
  ["monoster.bmp", [58, 24]],
  ["playpaus.bmp", [27, 9]],
]);
const TEXT = new Set(["viscolor.txt", "pledit.txt", "readme.txt", "skin.txt"]);
const MB = 1024 * 1024;

export function checkSkinSize(bytes: number) {
  if (bytes > MAX_WSZ_BYTES) throw new Error("Winamp skin exceeds the 8 MB size limit.");
  if (bytes < 22) throw new Error("Invalid .wsz file. Choose a Winamp 2.x skin archive.");
}

// Inspect dimensions before passing any file to the browser's native rasterizer.
// Support both the 12-byte OS/2 core header and Windows info headers.
function bitmapArea(bytes: Uint8Array, base: string) {
  if (bytes.length < 26 || bytes[0] !== 66 || bytes[1] !== 77) return 0;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const header = view.getUint32(14, true);
  if (header !== 12 && header < 40) return 0;
  const w = header === 12 ? view.getUint16(18, true) : view.getInt32(18, true);
  const h = header === 12 ? view.getUint16(20, true) : Math.abs(view.getInt32(22, true));
  if (w > 2048 || h > 2048 || w * h > 2 * MB) {
    throw new Error("Winamp bitmap dimensions exceed the skin size limit.");
  }
  const offset = view.getUint32(10, true);
  if (offset < 14 + header || offset >= bytes.length || w < 1 || h < 1) return 0;
  const bounds = BITMAPS.get(base);
  if (!bounds || w < bounds[0] || h < bounds[1]) return 0;
  const depth = view.getUint16(header === 12 ? 24 : 28, true);
  if (![1, 4, 8, 16, 24, 32].includes(depth)) return 0;
  if (header === 12 || view.getUint32(30, true) === 0) {
    const rowBytes = Math.ceil((w * depth) / 32) * 4;
    if (offset + rowBytes * h > bytes.length) return 0;
  }
  return w * h;
}

export function unpackSkin(bytes: Uint8Array) {
  checkSkinSize(bytes.byteLength);
  let count = 0;
  let total = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter({ name, originalSize, size }) {
        if (++count > 512) throw new Error("Too many files in this Winamp archive.");
        const base = name.split(/[\\/]/).pop()?.toLowerCase() ?? "";
        if (!BITMAPS.has(base) && !TEXT.has(base) && !base.endsWith(".cur")) return false;
        const budget = BITMAPS.has(base) ? 4 * MB : MB;
        const expanded = Math.max(size, originalSize);
        total += expanded;
        if (!Number.isSafeInteger(expanded) || expanded > budget || total > 12 * MB) {
          throw new Error("Uncompressed Winamp skin size exceeds the limit.");
        }
        return true;
      },
    });
  } catch (err) {
    throw new Error(
      `Invalid .wsz archive. ${err instanceof Error ? err.message : "Unable to unzip skin."}`,
    );
  }
  let pixels = 0;
  let hasBitmap = false;
  for (const [name, file] of Object.entries(files)) {
    if (!name.toLowerCase().endsWith(".bmp")) continue;
    const base = name.split(/[\\/]/).pop()?.toLowerCase() ?? "";
    const area = bitmapArea(file, base);
    if (
      area &&
      !["shufrep.bmp", "balance.bmp", "volume.bmp", "monoster.bmp", "playpaus.bmp"].includes(base)
    )
      hasBitmap = true;
    if (!area) delete files[name];
    pixels += area;
    if (pixels > 4 * MB)
      throw new Error("Combined Winamp bitmap dimensions exceed the size limit.");
  }
  return { files, hasBitmap };
}

// Hash raw bytes so renaming a .wsz does not lose an artwork override or create
// a second saved copy. Web Crypto is available on HTTPS and localhost.
export async function archiveDigest(bytes: Uint8Array): Promise<string | undefined> {
  if (!globalThis.crypto?.subtle) return undefined;
  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, "0")).join("");
}

// The Museum supplies an MD5 identity. For local imports identify the same
// exact archives without sending their names or bytes to the Museum.
const DETAILS = [
  [
    "3e5f4c237cbad07fce684f0e171abe6a",
    "f6aa2c1f89b331930e41bd234b8c0fcaccd89bdfea63bb2d458a8387f1d2f1cc",
    76,
    40,
  ],
  [
    "03a967351bc69b83a3c063782997d434",
    "4121ea409f9326d02bad9bbfcc6b62180f6c218bf6579c455e519f6a13d0e034",
    14,
    8,
  ],
  [
    "608de825ecf551b80a21a0191a023df2",
    "7db79e808f3fc1401917f0dc658cc0b0ab932394fd3fcff8403c838117c6d1e7",
    14,
    7,
  ],
  [
    "80fb8e391fc925f297174a8fd9c5b6ad",
    "a8fb3857454f37b0c4a543342fd28d4e1bfafcdce5d52da79373aa191b5346ac",
    14,
    10,
  ],
  [
    "971c1afc05b56f5160903d0748b73239",
    "3816308aa9df83cad4c69dd1dfac16289956c52999dc6eaa7b0f6de9bc03c941",
    14,
    4,
  ],
  [
    "d770a634cc1ab252cfb16c64f4f5f616",
    "cb2e66cb055a2724115a69d8db44b6bc43654eafe43813635ecec21a9440a9fe",
    76,
    40,
  ],
  [
    "f1dbdeec6110d8021c8b8ec47c00c3cb",
    "be6ea8e1d14d4335b141481a4973165ea7d343965ecfd33533659ec5496ecef6",
    76,
    40,
    "Fuuh - Ubuntu",
  ],
  [
    "2b1adc679f78a9c7749df7062d14552c",
    "849e4f647c8a689e4c74f26a2833abb5f25922be935b0411d29ba6af8bc016ac",
    69,
    45,
    "Ubuntu green",
  ],
] as const;

export function knownMuseumName(md5: string): string | undefined {
  return DETAILS.find(([id]) => id === md5.toLowerCase())?.[4];
}

export async function titlebarDetailFor(source: WszSkinSource, bytes: Uint8Array) {
  const digest = "md5" in source ? source.md5.toLowerCase() : await archiveDigest(bytes);
  const match = DETAILS.find(([md5, sha]) => digest === md5 || digest === sha);
  return match ? { y: match[2], height: match[3] } : undefined;
}
