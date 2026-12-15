import { type RackSkinId, readSavedSkin, SKIN_BY_ID, saveSkin } from "../skins";

export type PersistedSkinSelection =
  | { kind: "builtin"; id: RackSkinId }
  | { kind: "curated"; id: string; md5: string }
  | { kind: "museum"; md5: string; name: string; screenshotUrl: string }
  | { kind: "url"; url: string; name: string }
  | { kind: "upload"; id: string; name: string };

export const ACTIVE_SKIN_STORAGE_KEY = "racksmith:active-skin-v2";
const LEGACY_SKIN_STORAGE_KEY = "racksmith:skin";
const MD5_RE = /^[a-f0-9]{32}$/i;
function getLocalStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore SecurityError in restricted contexts
  }
  try {
    if (typeof globalThis !== "undefined" && "localStorage" in globalThis) {
      const storage = (globalThis as { localStorage?: Storage }).localStorage;
      if (storage && typeof storage.getItem === "function") {
        return storage;
      }
    }
  } catch {
    // ignore SecurityError in restricted contexts
  }
  return null;
}

export function isBuiltinSkinId(value: unknown): value is RackSkinId {
  return typeof value === "string" && Object.hasOwn(SKIN_BY_ID, value);
}

function fallbackMuseumScreenshotUrl(md5: string): string {
  return `https://r2.webampskins.org/screenshots/${md5.toLowerCase()}.png`;
}

function parsePersistedSelection(raw: unknown): PersistedSkinSelection | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;

  switch (obj.kind) {
    case "builtin":
      if (isBuiltinSkinId(obj.id)) {
        return { kind: "builtin", id: obj.id };
      }
      return null;

    case "curated":
      if (
        typeof obj.id === "string" &&
        obj.id.trim().length > 0 &&
        typeof obj.md5 === "string" &&
        MD5_RE.test(obj.md5.trim())
      ) {
        return {
          kind: "curated",
          id: obj.id.trim(),
          md5: obj.md5.trim().toLowerCase(),
        };
      }
      return null;

    case "museum":
      if (
        typeof obj.md5 === "string" &&
        MD5_RE.test(obj.md5.trim()) &&
        typeof obj.name === "string" &&
        obj.name.trim().length > 0
      ) {
        const md5 = obj.md5.trim().toLowerCase();
        const screenshotUrl =
          typeof obj.screenshotUrl === "string" && /^https?:\/\//i.test(obj.screenshotUrl)
            ? obj.screenshotUrl
            : fallbackMuseumScreenshotUrl(md5);
        return {
          kind: "museum",
          md5,
          name: obj.name.trim(),
          screenshotUrl,
        };
      }
      return null;

    case "url":
      if (
        typeof obj.url === "string" &&
        /^https?:\/\//i.test(obj.url.trim()) &&
        typeof obj.name === "string" &&
        obj.name.trim().length > 0
      ) {
        return {
          kind: "url",
          url: obj.url.trim(),
          name: obj.name.trim(),
        };
      }
      return null;

    case "upload":
      if (
        typeof obj.id === "string" &&
        obj.id.trim().length > 0 &&
        typeof obj.name === "string" &&
        obj.name.trim().length > 0
      ) {
        return {
          kind: "upload",
          id: obj.id.trim(),
          name: obj.name.trim(),
        };
      }
      return null;

    default:
      return null;
  }
}

function readLegacyBuiltinSkin(storage: Storage | null): RackSkinId {
  if (typeof window !== "undefined") {
    return readSavedSkin();
  }
  if (storage) {
    try {
      const legacy = storage.getItem(LEGACY_SKIN_STORAGE_KEY);
      if (isBuiltinSkinId(legacy)) return legacy;
    } catch {
      // ignore storage errors
    }
  }
  return "studio";
}

export function readPersistedSkinSelection(): PersistedSkinSelection {
  const storage = getLocalStorage();
  if (storage) {
    try {
      const raw = storage.getItem(ACTIVE_SKIN_STORAGE_KEY);
      if (raw) {
        const parsed = parsePersistedSelection(JSON.parse(raw));
        if (parsed) return parsed;
      }
    } catch {
      // Fall through to legacy key on corrupt JSON or storage errors
    }
  }
  return { kind: "builtin", id: readLegacyBuiltinSkin(storage) };
}

export function savePersistedSkinSelection(sel: PersistedSkinSelection): boolean {
  const storage = getLocalStorage();
  if (!storage) return false;
  try {
    storage.setItem(ACTIVE_SKIN_STORAGE_KEY, JSON.stringify(sel));
    if (sel.kind === "builtin") {
      if (typeof window !== "undefined") {
        saveSkin(sel.id);
      } else {
        storage.setItem(LEGACY_SKIN_STORAGE_KEY, sel.id);
      }
    }
  } catch {
    return false;
  }
  return true;
}
