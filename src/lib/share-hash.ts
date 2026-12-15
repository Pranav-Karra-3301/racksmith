import { deflateSync, inflateSync } from "fflate";
import { DEMO_CLIPS, type DemoClipId } from "../audio/demoCatalog";

export interface SharedTransport {
  clip?: DemoClipId | "custom" | "generated";
  loop?: boolean;
  raw?: boolean;
  tail?: boolean;
  omittedSkin?: boolean;
}
export interface SharedRackPayload extends SharedTransport {
  program: string;
  state: Record<string, number | boolean>;
  skin?: string;
}

const HASH_PREFIX = "#rack=";
const MAX_HASH_CHARS = 32_768;
const MAX_DECODED = 65_536;
const BUILTIN_SKIN_IDS = new Set(["studio", "burn-the-chat", "winamp", "te-silver", "vintage"]);
const WSZ_MD5_SKIN_RE = /^wsz:[a-f0-9]{32}$/i;

function parseSharedSkin(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 64) return undefined;
  if (BUILTIN_SKIN_IDS.has(value)) return value;
  if (WSZ_MD5_SKIN_RE.test(value)) return value.toLowerCase();
  return undefined;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(input: string): Uint8Array {
  const padded =
    input.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function cleanState(input: unknown) {
  const state: Record<string, number | boolean> = {};
  if (input && typeof input === "object" && !Array.isArray(input)) {
    for (const [k, v] of Object.entries(input)) {
      if (!/^\$[\w-]{1,128}$/.test(k)) continue;
      if (typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v))) state[k] = v;
    }
  }
  return state;
}
function transport(input: unknown): SharedTransport {
  if (!input || typeof input !== "object") return {};
  const value = input as SharedTransport;
  const result: SharedTransport = {};
  if (
    value.clip === "custom" ||
    value.clip === "generated" ||
    DEMO_CLIPS.some((c) => c.id === value.clip)
  )
    result.clip = value.clip;
  for (const key of ["loop", "raw", "tail", "omittedSkin"] as const) {
    if (typeof value[key] === "boolean") result[key] = value[key];
  }
  return result;
}

// Detect incomplete clipboard copies, including a truncated final DEFLATE block.
function checksum(bytes: Uint8Array) {
  let hash = 0x811c9dc5;
  for (const n of bytes) hash = Math.imul(hash ^ n, 0x01000193);
  return (hash >>> 0).toString(36);
}

/** All rack data stays in the URL fragment. Never serialize a filename, audio bytes or a private skin URL. */
export function encodeRackToHash(
  program: string,
  state: Record<string, unknown>,
  skin?: string,
  selection?: SharedTransport,
): string {
  const s = cleanState(state);
  const k = parseSharedSkin(skin?.trim());
  const t = transport(selection);
  const bytes = new TextEncoder().encode(JSON.stringify({ p: program, s, k, t }));
  const tooLarge =
    "This rack is too large for a share link. Shorten the arrangement or remove unused effects.";
  if (bytes.length > MAX_DECODED) throw new Error(tooLarge);
  const packed = deflateSync(bytes, { level: 6 });
  const hash = `${HASH_PREFIX}v2.${bytes.length}.${checksum(packed)}.${bytesToBase64Url(packed)}`;
  if (hash.length > MAX_HASH_CHARS) throw new Error(tooLarge);
  const roundTrip = decodeRackFromHash(hash);
  if (
    !roundTrip ||
    roundTrip.program !== program ||
    roundTrip.skin !== k ||
    JSON.stringify(roundTrip.state) !== JSON.stringify(s) ||
    JSON.stringify(transport(roundTrip)) !== JSON.stringify(t)
  )
    throw new Error("Could not verify this share link.");
  return hash;
}

/** Legacy links contain plain base64url-encoded JSON. v2 carries a bounded byte count. */
export function decodeRackFromHash(hash: string): SharedRackPayload | null {
  if (!hash.startsWith(HASH_PREFIX) || hash.length > MAX_HASH_CHARS) return null;
  try {
    const encoded = hash.slice(HASH_PREFIX.length);
    let bytes: Uint8Array;
    if (encoded.startsWith("v2.")) {
      const fields = encoded.match(/^v2\.(\d{1,5})\.([a-z0-9]{1,7})\.([A-Za-z0-9_-]+)$/);
      const size = Number(fields?.[1]);
      if (!fields?.[3] || !(size > 0 && size <= MAX_DECODED)) return null;
      const data = base64UrlToBytes(fields[3]);
      if (checksum(data) !== fields[2]) return null;
      bytes = inflateSync(data, { out: new Uint8Array(size + 1) });
      if (bytes.length !== size) return null;
    } else {
      if (!/^[A-Za-z0-9_-]+$/.test(encoded)) return null;
      bytes = base64UrlToBytes(encoded);
    }
    const parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (typeof parsed?.p !== "string" || !/\bRack\s*\(/.test(parsed.p)) return null;
    const skin = parseSharedSkin(parsed.k);
    return {
      program: parsed.p,
      state: cleanState(parsed.s),
      ...(skin ? { skin } : {}),
      ...transport(parsed.t),
    };
  } catch {
    return null;
  }
}
