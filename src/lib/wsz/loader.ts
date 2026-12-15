import { checkSkinSize, knownMuseumName } from "./archive";
import { compileWszBytes } from "./compiler";
import { findCuratedWszById, findCuratedWszByMd5 } from "./curated";
import {
  buildMuseumDownloadUrl,
  buildMuseumScreenshotUrl,
  fetchMuseumSkinMeta,
  fetchRandomMuseumSkin,
  fetchWszBytes,
  formatSkinDisplayName,
  parseSkinInput,
} from "./museumClient";
import type { PersistedSkinSelection } from "./selection";
import {
  cacheSkinArchive,
  loadCachedSkinArchive,
  loadUploadedWszBytes,
  saveUploadedWsz,
} from "./storage";
import type { CompiledWszSkin, MuseumSkinItem, WszSkinSource } from "./types";

export type ArchiveRequest =
  | Exclude<PersistedSkinSelection, { kind: "builtin" }>
  | { kind: "file"; file: File }
  | { kind: "item"; item: MuseumSkinItem }
  | { kind: "input"; input: string }
  | { kind: "surprise" };

export interface LoadedSkin {
  selection: PersistedSkinSelection;
  compiled: CompiledWszSkin | null;
  sessionOnly?: boolean;
  cache?: () => Promise<void>;
}

function museumSource(item: MuseumSkinItem) {
  return {
    kind: "museum",
    md5: item.md5,
    name: item.displayName,
    screenshotUrl: item.screenshotUrl,
    url: item.downloadUrl,
  } as const;
}

async function resolveRemote(
  request: Exclude<ArchiveRequest, { kind: "file" | "upload" }>,
  signal: AbortSignal,
  recent: ReadonlySet<string>,
) {
  if (request.kind === "url") return request;
  if (request.kind === "curated") {
    const preset = findCuratedWszByMd5(request.md5) ?? findCuratedWszById(request.id);
    if (!preset) throw new Error("This bundled Winamp skin is unavailable.");
    return {
      kind: "curated",
      id: preset.id,
      md5: preset.md5,
      url: preset.url,
      name: preset.label,
      screenshotUrl: preset.screenshotUrl,
    } as const;
  }
  if (request.kind === "museum") return { ...request, url: buildMuseumDownloadUrl(request.md5) };
  if (request.kind === "item") return museumSource(request.item);
  if (request.kind === "surprise") {
    const item = await fetchRandomMuseumSkin(signal, recent);
    if (!item) throw new Error("No new Winamp skin was available. Try again.");
    return museumSource(item);
  }
  const parsed = parseSkinInput(request.input);
  if (!parsed)
    throw new Error("Paste a Winamp Museum link, 32-character MD5 or direct .wsz or .zip URL.");
  if (parsed.kind === "url") return parsed;
  const { md5 } = parsed;
  const knownName = knownMuseumName(md5);
  const meta =
    knownName || findCuratedWszByMd5(md5)
      ? null
      : await fetchMuseumSkinMeta(md5, signal).catch(() => null);
  return meta
    ? museumSource(meta)
    : ({
        kind: "museum",
        md5,
        name: knownName ?? `Winamp ${md5.slice(0, 8)}`,
        url: buildMuseumDownloadUrl(md5),
        screenshotUrl: buildMuseumScreenshotUrl(md5),
      } as const);
}

export async function loadSkin(
  request: ArchiveRequest,
  signal: AbortSignal,
  recent: ReadonlySet<string>,
  sessionOnly = false,
): Promise<LoadedSkin> {
  signal.throwIfAborted();
  if (request.kind === "file") {
    checkSkinSize(request.file.size);
    const name = formatSkinDisplayName(request.file.name);
    const bytes = new Uint8Array(await request.file.arrayBuffer());
    signal.throwIfAborted();
    // Never put an invalid or unusable archive in the library.
    const compiled = await compileWszBytes(bytes, { kind: "upload", id: "pending", name });
    signal.throwIfAborted();
    const saved = await saveUploadedWsz(name, bytes, signal);
    const selection = { kind: "upload", id: saved.id, name } as const;
    return {
      compiled: { ...compiled, id: `wsz:upload:${saved.id}`, source: selection },
      selection,
      sessionOnly: saved.sessionOnly,
    };
  }
  if (request.kind === "upload") {
    const bytes = await loadUploadedWszBytes(request.id);
    signal.throwIfAborted();
    if (!bytes) throw new Error(`Saved skin “${request.name}” is unavailable in this browser.`);
    return { selection: request, compiled: await compileWszBytes(bytes, request), sessionOnly };
  }
  let source: Exclude<WszSkinSource, { kind: "upload" }> = await resolveRemote(
    request,
    signal,
    recent,
  );
  signal.throwIfAborted();
  if (source.kind === "museum") {
    const preset = findCuratedWszByMd5(source.md5);
    if (preset)
      source = {
        kind: "curated",
        id: preset.id,
        md5: preset.md5,
        url: preset.url,
        name: preset.label,
        screenshotUrl: preset.screenshotUrl,
      };
  }
  const selection =
    source.kind === "curated"
      ? ({ kind: "curated", id: source.id, md5: source.md5 } as const)
      : source.kind === "museum"
        ? ({
            kind: "museum",
            md5: source.md5,
            name: source.name,
            screenshotUrl: source.screenshotUrl,
          } as const)
        : source;
  const key = source.kind === "url" ? source.url : source.md5;
  try {
    const bytes = await fetchWszBytes(source.url, signal);
    signal.throwIfAborted();
    const compiled = await compileWszBytes(bytes, source);
    return { compiled, selection, cache: () => cacheSkinArchive(key, bytes) };
  } catch (error) {
    signal.throwIfAborted();
    const bytes = await loadCachedSkinArchive(key);
    signal.throwIfAborted();
    if (!bytes) throw error;
    return { compiled: await compileWszBytes(bytes, source), selection };
  }
}
