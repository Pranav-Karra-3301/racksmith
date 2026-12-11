import { type RackSkinId, readSavedSkin, saveSkin } from "../skins";
import { buildMuseumScreenshotUrl, MAX_WSZ_BYTES } from "./museumClient";
import type { SavedUploadMeta } from "./types";

export type PersistedSkinSelection =
  | { kind: "builtin"; id: RackSkinId }
  | { kind: "curated"; id: string; md5: string }
  | { kind: "museum"; md5: string; name: string; screenshotUrl: string }
  | { kind: "url"; url: string; name: string }
  | { kind: "upload"; id: string; name: string };

export const ACTIVE_SKIN_STORAGE_KEY = "racksmith:active-skin-v2";
const LEGACY_SKIN_STORAGE_KEY = "racksmith:skin";
const IDB_NAME = "racksmith-wsz-db";
const IDB_STORE = "uploads";
const IDB_VERSION = 1;
export const MAX_UPLOADED_WSZ = 12;

const MD5_RE = /^[a-f0-9]{32}$/i;
const BUILTIN_IDS = new Set<RackSkinId>(["studio", "winamp", "te-silver", "vintage"]);

interface StoredUploadRecord extends SavedUploadMeta {
  bytes: Uint8Array;
}

const memoryUploads = new Map<string, StoredUploadRecord>();
let dbPromise: Promise<IDBDatabase | null> | null = null;
let lastTimestamp = 0;

function nextTimestamp(): number {
  const now = Date.now();
  lastTimestamp = now > lastTimestamp ? now : lastTimestamp + 1;
  return lastTimestamp;
}

function generateUploadId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `wsz-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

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

function isBuiltinSkinId(value: unknown): value is RackSkinId {
  return typeof value === "string" && BUILTIN_IDS.has(value as RackSkinId);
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
            : buildMuseumScreenshotUrl(md5);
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

export function savePersistedSkinSelection(sel: PersistedSkinSelection): void {
  const storage = getLocalStorage();
  if (!storage) return;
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
    // ignore storage quota / private mode errors
  }
}

function openUploadDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = indexedDB.open(IDB_NAME, IDB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: "id" });
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        db.onclose = () => {
          dbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      request.onblocked = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

function toMeta(record: StoredUploadRecord): SavedUploadMeta {
  return {
    id: record.id,
    name: record.name,
    sizeBytes: record.sizeBytes,
    addedAt: record.addedAt,
  };
}

function sortRecordsNewestFirst<T extends { addedAt: number }>(items: T[]): T[] {
  return items.sort((a, b) => b.addedAt - a.addedAt);
}

function normalizeRecordBytes(raw: unknown): Uint8Array | null {
  if (raw instanceof Uint8Array) {
    return new Uint8Array(raw);
  }
  if (raw instanceof ArrayBuffer) {
    return new Uint8Array(raw.slice(0));
  }
  if (ArrayBuffer.isView(raw)) {
    return new Uint8Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  }
  return null;
}

function saveToMemory(record: StoredUploadRecord): SavedUploadMeta {
  memoryUploads.set(record.id, record);
  if (memoryUploads.size > MAX_UPLOADED_WSZ) {
    const sorted = sortRecordsNewestFirst(Array.from(memoryUploads.values()));
    for (const stale of sorted.slice(MAX_UPLOADED_WSZ)) {
      memoryUploads.delete(stale.id);
    }
  }
  return toMeta(record);
}

export async function saveUploadedWsz(name: string, bytes: Uint8Array): Promise<SavedUploadMeta> {
  if (bytes.byteLength === 0) {
    throw new Error("Uploaded .wsz file is empty.");
  }
  if (bytes.byteLength > MAX_WSZ_BYTES) {
    throw new Error(
      `Uploaded .wsz file exceeds the ${Math.round(MAX_WSZ_BYTES / (1024 * 1024))} MB size limit.`,
    );
  }

  const record: StoredUploadRecord = {
    id: generateUploadId(),
    name: name.trim() || "Custom Winamp Skin",
    sizeBytes: bytes.byteLength,
    addedAt: nextTimestamp(),
    bytes: new Uint8Array(bytes),
  };

  const db = await openUploadDb();
  if (!db) {
    return saveToMemory(record);
  }

  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      const store = tx.objectStore(IDB_STORE);
      store.put(record);

      const getAllReq = store.getAll();
      getAllReq.onsuccess = () => {
        const all = (getAllReq.result as StoredUploadRecord[] | undefined) ?? [];
        if (all.length > MAX_UPLOADED_WSZ) {
          const sorted = sortRecordsNewestFirst([...all]);
          for (const stale of sorted.slice(MAX_UPLOADED_WSZ)) {
            store.delete(stale.id);
          }
        }
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to store uploaded .wsz skin."));
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted."));
    });
    return toMeta(record);
  } catch {
    return saveToMemory(record);
  }
}

export async function listUploadedWsz(): Promise<SavedUploadMeta[]> {
  const db = await openUploadDb();
  if (!db) {
    return sortRecordsNewestFirst(Array.from(memoryUploads.values()).map(toMeta));
  }

  try {
    const records = await new Promise<StoredUploadRecord[]>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const store = tx.objectStore(IDB_STORE);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as StoredUploadRecord[] | undefined) ?? []);
      req.onerror = () => reject(req.error ?? new Error("Failed to list uploaded .wsz skins."));
    });
    return sortRecordsNewestFirst(records.map(toMeta));
  } catch {
    return sortRecordsNewestFirst(Array.from(memoryUploads.values()).map(toMeta));
  }
}

export async function loadUploadedWszBytes(id: string): Promise<Uint8Array | null> {
  const trimmedId = id.trim();
  if (!trimmedId) return null;

  const db = await openUploadDb();
  if (!db) {
    const found = memoryUploads.get(trimmedId);
    return found ? new Uint8Array(found.bytes) : null;
  }

  try {
    const record = await new Promise<StoredUploadRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(trimmedId);
      req.onsuccess = () => resolve(req.result as StoredUploadRecord | undefined);
      req.onerror = () => reject(req.error ?? new Error("Failed to load uploaded .wsz skin."));
    });
    if (!record) return null;
    return normalizeRecordBytes(record.bytes);
  } catch {
    const found = memoryUploads.get(trimmedId);
    return found ? new Uint8Array(found.bytes) : null;
  }
}

export async function deleteUploadedWsz(id: string): Promise<void> {
  const trimmedId = id.trim();
  if (!trimmedId) return;

  memoryUploads.delete(trimmedId);

  const db = await openUploadDb();
  if (!db) return;

  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      const store = tx.objectStore(IDB_STORE);
      store.delete(trimmedId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to delete uploaded .wsz skin."));
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted."));
    });
  } catch {
    // ignore cleanup failures
  }
}
