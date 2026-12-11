export interface SharedRackPayload {
  program: string;
  state: Record<string, number | boolean>;
  skin?: string;
}

const HASH_PREFIX = "#rack=";
const MAX_HASH_CHARS = 12_000;
const BUILTIN_SKIN_IDS = new Set(["studio", "winamp", "te-silver", "vintage"]);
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

/** Encodes a live OpenUI Lang rack program + reactive $state (+ optional skin) into a compact stateless `#rack=...` URL hash. */
export function encodeRackToHash(
  program: string,
  state: Record<string, unknown>,
  skin?: string,
): string {
  const cleanState: Record<string, number | boolean> = {};
  for (const [k, v] of Object.entries(state)) {
    if (!k.startsWith("$")) continue;
    if (typeof v === "number" && Number.isFinite(v)) cleanState[k] = v;
    else if (typeof v === "boolean") cleanState[k] = v;
  }
  const trimmedSkin = typeof skin === "string" ? skin.trim() : "";
  const payload: { p: string; s: Record<string, number | boolean>; k?: string } = {
    p: program,
    s: cleanState,
  };
  if (trimmedSkin) {
    payload.k = trimmedSkin;
  }
  const json = JSON.stringify(payload);
  return `${HASH_PREFIX}${bytesToBase64Url(new TextEncoder().encode(json))}`;
}

/** Decodes a `#rack=...` hash safely, returning null for empty, unrelated, oversized, or corrupted hashes. */
export function decodeRackFromHash(hash: string): SharedRackPayload | null {
  if (!hash.startsWith(HASH_PREFIX) || hash.length > MAX_HASH_CHARS) return null;
  const encoded = hash.slice(HASH_PREFIX.length).trim();
  if (!encoded || !/^[A-Za-z0-9_-]+$/.test(encoded)) return null;

  try {
    const raw = new TextDecoder().decode(base64UrlToBytes(encoded));
    const parsed = JSON.parse(raw) as { p?: unknown; s?: unknown; k?: unknown };
    if (typeof parsed.p !== "string" || !parsed.p.includes("Rack(")) return null;

    const state: Record<string, number | boolean> = {};
    if (parsed.s && typeof parsed.s === "object" && !Array.isArray(parsed.s)) {
      for (const [k, v] of Object.entries(parsed.s as Record<string, unknown>)) {
        if (!k.startsWith("$")) continue;
        if (typeof v === "number" && Number.isFinite(v)) state[k] = v;
        else if (typeof v === "boolean") state[k] = v;
      }
    }

    const skin = parseSharedSkin(parsed.k);
    if (skin !== undefined) {
      return { program: parsed.p, state, skin };
    }
    return { program: parsed.p, state };
  } catch {
    return null;
  }
}
