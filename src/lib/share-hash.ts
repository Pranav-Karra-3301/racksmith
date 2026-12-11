export interface SharedRackPayload {
  program: string;
  state: Record<string, number | boolean>;
}

const HASH_PREFIX = "#rack=";
const MAX_HASH_CHARS = 12_000;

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

/** Encodes a live OpenUI Lang rack program + reactive $state into a compact stateless `#rack=...` URL hash. */
export function encodeRackToHash(program: string, state: Record<string, unknown>): string {
  const cleanState: Record<string, number | boolean> = {};
  for (const [k, v] of Object.entries(state)) {
    if (!k.startsWith("$")) continue;
    if (typeof v === "number" && Number.isFinite(v)) cleanState[k] = v;
    else if (typeof v === "boolean") cleanState[k] = v;
  }
  const json = JSON.stringify({ p: program, s: cleanState });
  return `${HASH_PREFIX}${bytesToBase64Url(new TextEncoder().encode(json))}`;
}

/** Decodes a `#rack=...` hash safely, returning null for empty, unrelated, oversized, or corrupted hashes. */
export function decodeRackFromHash(hash: string): SharedRackPayload | null {
  if (!hash.startsWith(HASH_PREFIX) || hash.length > MAX_HASH_CHARS) return null;
  const encoded = hash.slice(HASH_PREFIX.length).trim();
  if (!encoded || !/^[A-Za-z0-9_-]+$/.test(encoded)) return null;

  try {
    const raw = new TextDecoder().decode(base64UrlToBytes(encoded));
    const parsed = JSON.parse(raw) as { p?: unknown; s?: unknown };
    if (typeof parsed.p !== "string" || !parsed.p.includes("Rack(")) return null;

    const state: Record<string, number | boolean> = {};
    if (parsed.s && typeof parsed.s === "object" && !Array.isArray(parsed.s)) {
      for (const [k, v] of Object.entries(parsed.s as Record<string, unknown>)) {
        if (!k.startsWith("$")) continue;
        if (typeof v === "number" && Number.isFinite(v)) state[k] = v;
        else if (typeof v === "boolean") state[k] = v;
      }
    }
    return { program: parsed.p, state };
  } catch {
    return null;
  }
}
