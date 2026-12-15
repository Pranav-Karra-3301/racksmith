import type { MuseumSkinItem } from "./types";

export const MUSEUM_GRAPHQL_URL = "https://skins.webamp.org/graphql";
export const MAX_WSZ_BYTES = 8 * 1024 * 1024;

const MD5_RE = /^[a-f0-9]{32}$/i;
const MUSEUM_PAGE_PATH_RE = /^\/skin\/([a-f0-9]{32})(?:\/|$)/i;
const R2_SKIN_PATH_RE = /^\/skins\/([a-f0-9]{32})\.wsz$/i;
const ARCHIVE_EXT_RE = /\.(wsz|zip)$/i;

export type ParsedSkinInput =
  | { kind: "md5"; md5: string }
  | { kind: "url"; url: string; name: string };

const POPULAR_MUSEUM_QUERY = `query PopularMuseumSkins($first: Int!, $offset: Int!) {
  skins(sort: MUSEUM, first: $first, offset: $offset) {
    nodes {
      md5
      filename
      download_url
      screenshot_url
    }
  }
}`;

const SEARCH_MUSEUM_QUERY = `query SearchMuseumSkins($query: String!, $first: Int!, $offset: Int!) {
  search_classic_skins(query: $query, first: $first, offset: $offset, nsfw: false) {
    md5
    filename
    download_url
    screenshot_url
  }
}`;

const FETCH_BY_MD5_QUERY = `query FetchMuseumSkinByMd5($md5: String!) {
  fetch_skin_by_md5(md5: $md5) {
    md5
    filename
    download_url
    screenshot_url
  }
}`;

export function buildMuseumDownloadUrl(md5: string): string {
  return `https://r2.webampskins.org/skins/${md5.trim().toLowerCase()}.wsz`;
}

export function buildMuseumScreenshotUrl(md5: string): string {
  return `https://r2.webampskins.org/screenshots/${md5.trim().toLowerCase()}.png`;
}

export function formatSkinDisplayName(filename: string): string {
  let cleaned = filename.trim();
  if (!cleaned) return "Winamp Skin";

  try {
    cleaned = decodeURIComponent(cleaned);
  } catch {
    // Keep raw string if percent-encoding is malformed
  }

  const lastSlash = Math.max(cleaned.lastIndexOf("/"), cleaned.lastIndexOf("\\"));
  if (lastSlash >= 0) {
    cleaned = cleaned.slice(lastSlash + 1);
  }

  cleaned = cleaned
    .replace(ARCHIVE_EXT_RE, "")
    .replace(/\[\d+\]/g, " ")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return cleaned || "Winamp Skin";
}

export function parseSkinInput(raw: string): ParsedSkinInput | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (MD5_RE.test(trimmed)) {
    return { kind: "md5", md5: trimmed.toLowerCase() };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return null;
  }

  const host = parsed.hostname.toLowerCase();

  if (host === "skins.webamp.org" || host === "www.skins.webamp.org") {
    const match = MUSEUM_PAGE_PATH_RE.exec(parsed.pathname);
    if (match?.[1]) {
      return { kind: "md5", md5: match[1].toLowerCase() };
    }
  }

  if (host === "r2.webampskins.org" || host === "cdn.webampskins.org") {
    const match = R2_SKIN_PATH_RE.exec(parsed.pathname);
    if (match?.[1]) {
      return { kind: "md5", md5: match[1].toLowerCase() };
    }
  }

  if (ARCHIVE_EXT_RE.test(parsed.pathname)) {
    const segments = parsed.pathname.split("/").filter(Boolean);
    const basename = segments[segments.length - 1] ?? "Winamp Skin";
    return {
      kind: "url",
      url: parsed.toString(),
      name: formatSkinDisplayName(basename),
    };
  }

  return null;
}

function isHttpUrl(value: unknown): value is string {
  return typeof value === "string" && /^https?:\/\//i.test(value);
}

function normalizeMuseumNode(raw: unknown): MuseumSkinItem | null {
  if (!raw || typeof raw !== "object") return null;
  const node = raw as Record<string, unknown>;
  const rawMd5 = typeof node.md5 === "string" ? node.md5.trim().toLowerCase() : "";
  if (!MD5_RE.test(rawMd5)) return null;

  const rawFilename =
    typeof node.filename === "string" && node.filename.trim()
      ? node.filename.trim()
      : `${rawMd5}.wsz`;

  return {
    md5: rawMd5,
    filename: rawFilename,
    displayName: formatSkinDisplayName(rawFilename),
    downloadUrl: isHttpUrl(node.download_url) ? node.download_url : buildMuseumDownloadUrl(rawMd5),
    screenshotUrl: isHttpUrl(node.screenshot_url)
      ? node.screenshot_url
      : buildMuseumScreenshotUrl(rawMd5),
  };
}

function dedupeMuseumNodes(nodes: unknown): MuseumSkinItem[] {
  if (!Array.isArray(nodes)) return [];
  const seen = new Set<string>();
  const out: MuseumSkinItem[] = [];
  for (const raw of nodes) {
    const item = normalizeMuseumNode(raw);
    if (!item || seen.has(item.md5)) continue;
    seen.add(item.md5);
    out.push(item);
  }
  return out;
}

interface GraphQLResponse<T> {
  data?: T;
  errors?: Array<{ message?: string }>;
}

async function postMuseumGraphQL<T>(
  query: string,
  variables: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<T> {
  const res = await fetch(MUSEUM_GRAPHQL_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ query, variables }),
    signal,
  });

  if (!res.ok) {
    throw new Error(`Winamp Skin Museum request failed (HTTP ${res.status})`);
  }

  const json = (await res.json()) as GraphQLResponse<T>;
  if (!json.data && json.errors && json.errors.length > 0) {
    const message = json.errors[0]?.message || "Winamp Skin Museum returned a GraphQL error";
    throw new Error(message);
  }

  if (!json.data) {
    throw new Error("Winamp Skin Museum returned an empty response");
  }

  return json.data;
}

function clampCount(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.floor(value)));
}

/** Keep the server count separate from the usable, unique results. A full
 * page can contain duplicates or invalid entries and still have a next page. */
export async function fetchMuseumPage(query: string, first = 24, offset = 0, signal?: AbortSignal) {
  const trimmed = query.trim();
  const page = {
    first: clampCount(first, 1, 100),
    offset: clampCount(offset, 0, 100_000),
  };
  const nodes = trimmed
    ? (
        await postMuseumGraphQL<{ search_classic_skins?: unknown }>(
          SEARCH_MUSEUM_QUERY,
          { ...page, query: trimmed },
          signal,
        )
      ).search_classic_skins
    : (await postMuseumGraphQL<{ skins?: { nodes?: unknown } }>(POPULAR_MUSEUM_QUERY, page, signal))
        .skins?.nodes;
  return { items: dedupeMuseumNodes(nodes), rawCount: Array.isArray(nodes) ? nodes.length : 0 };
}

export async function fetchPopularMuseumSkins(first = 24, offset = 0, signal?: AbortSignal) {
  return (await fetchMuseumPage("", first, offset, signal)).items;
}

export async function searchMuseumSkins(
  query: string,
  first = 24,
  offset = 0,
  signal?: AbortSignal,
) {
  if (!query.trim()) return [];
  return (await fetchMuseumPage(query, first, offset, signal)).items;
}

export async function fetchMuseumSkinMeta(
  md5: string,
  signal?: AbortSignal,
): Promise<MuseumSkinItem | null> {
  const normalized = md5.trim().toLowerCase();
  if (!MD5_RE.test(normalized)) return null;

  const data = await postMuseumGraphQL<{ fetch_skin_by_md5?: unknown }>(
    FETCH_BY_MD5_QUERY,
    { md5: normalized },
    signal,
  );
  return normalizeMuseumNode(data.fetch_skin_by_md5);
}

export async function fetchRandomMuseumSkin(
  signal?: AbortSignal,
  excluded: ReadonlySet<string> = new Set(),
): Promise<MuseumSkinItem | null> {
  const offset = Math.floor(Math.random() * 1201);
  for (const page of [offset, offset === 0 ? 12 : 0]) {
    signal?.throwIfAborted();
    const batch = await fetchPopularMuseumSkins(12, page, signal);
    const candidates = batch.filter((item) => !excluded.has(item.md5));
    if (candidates.length) return candidates[Math.floor(Math.random() * candidates.length)] ?? null;
  }
  return null;
}

export function isZipArchiveBytes(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
}

function looksLikeHtml(bytes: Uint8Array, contentType: string | null): boolean {
  if (contentType?.toLowerCase().includes("text/html")) return true;
  const prefix = new TextDecoder().decode(bytes.subarray(0, 64)).trimStart().toLowerCase();
  return prefix.startsWith("<!doctype") || prefix.startsWith("<html") || prefix.startsWith("<head");
}

async function readResponseBytesWithCap(res: Response, maxBytes: number): Promise<Uint8Array> {
  const contentLengthHeader = res.headers.get("content-length");
  if (contentLengthHeader) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      throw new Error(
        `Skin archive is too large (${(declaredLength / (1024 * 1024)).toFixed(1)} MB; limit is ${Math.round(maxBytes / (1024 * 1024))} MB).`,
      );
    }
  }

  if (res.body && typeof res.body.getReader === "function") {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new Error(
            `Skin archive exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB download limit.`,
          );
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }

    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  }

  const buffer = await res.arrayBuffer();
  if (buffer.byteLength > maxBytes) {
    throw new Error(
      `Skin archive exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB download limit.`,
    );
  }
  return new Uint8Array(buffer);
}

export async function fetchWszBytes(url: string, signal?: AbortSignal): Promise<Uint8Array> {
  const res = await fetch(url, { signal });
  if (!res.ok) {
    const statusLabel = res.statusText ? `${res.status} ${res.statusText}` : `${res.status}`;
    throw new Error(`Failed to fetch .wsz skin (HTTP ${statusLabel}).`);
  }

  const bytes = await readResponseBytesWithCap(res, MAX_WSZ_BYTES);
  if (!isZipArchiveBytes(bytes)) {
    if (looksLikeHtml(bytes, res.headers.get("content-type"))) {
      throw new Error(
        "URL returned an HTML page instead of a Winamp .wsz archive. Use a direct .wsz link or a skins.webamp.org URL.",
      );
    }
    throw new Error("Downloaded file is not a valid Winamp .wsz ZIP archive.");
  }

  return bytes;
}
