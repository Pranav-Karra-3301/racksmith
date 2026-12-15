import { archiveDigest } from "./archive";
import { MAX_WSZ_BYTES } from "./museumClient";
import type { SavedUploadMeta } from "./types";

export {
  ACTIVE_SKIN_STORAGE_KEY,
  type PersistedSkinSelection,
  readPersistedSkinSelection,
  savePersistedSkinSelection,
} from "./selection";

const IDB_NAME = "racksmith-wsz-db";
const IDB_STORE = "uploads";
const IDB_VERSION = 2;
const CACHE_STORE = "activeArchive";
export const MAX_UPLOADED_WSZ = 12;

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
        if (!db.objectStoreNames.contains(CACHE_STORE)) db.createObjectStore(CACHE_STORE);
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
    ...(record.sessionOnly ? { sessionOnly: true } : {}),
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

// Older libraries used random IDs. Compare bytes when migrating one of
// those records or running outside a secure context without Web Crypto.
function sameUpload(record: StoredUploadRecord, candidate: StoredUploadRecord) {
  if (record.id === candidate.id) return true;
  if (
    record.sizeBytes !== candidate.sizeBytes ||
    (record.id.startsWith("sha256-") && candidate.id.startsWith("sha256-"))
  )
    return false;
  return record.bytes.every((byte, index) => byte === candidate.bytes[index]);
}

function saveToMemory(record: StoredUploadRecord): SavedUploadMeta {
  record.sessionOnly = true;
  memoryUploads.set(record.id, record);
  if (memoryUploads.size > MAX_UPLOADED_WSZ) {
    const sorted = sortRecordsNewestFirst(Array.from(memoryUploads.values()));
    for (const stale of sorted.slice(MAX_UPLOADED_WSZ)) {
      memoryUploads.delete(stale.id);
    }
  }
  return toMeta(record);
}

export async function saveUploadedWsz(
  name: string,
  bytes: Uint8Array,
  signal?: AbortSignal,
): Promise<SavedUploadMeta> {
  if (bytes.byteLength === 0) {
    throw new Error("Uploaded .wsz file is empty.");
  }
  if (bytes.byteLength > MAX_WSZ_BYTES) {
    throw new Error(
      `Uploaded .wsz file exceeds the ${Math.round(MAX_WSZ_BYTES / (1024 * 1024))} MB size limit.`,
    );
  }

  const digest = await archiveDigest(bytes);
  signal?.throwIfAborted();
  const record: StoredUploadRecord = {
    id: digest ? `sha256-${digest}` : generateUploadId(),
    name: name.trim() || "Custom Winamp Skin",
    sizeBytes: bytes.byteLength,
    addedAt: nextTimestamp(),
    bytes: new Uint8Array(bytes),
  };

  const previous = [...memoryUploads.values()].find((item) => sameUpload(record, item));
  if (previous) record.id = previous.id;
  const db = await openUploadDb();
  signal?.throwIfAborted();
  if (!db) {
    return saveToMemory(record);
  }

  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      const store = tx.objectStore(IDB_STORE);
      const getAllReq = store.getAll();
      const abort = () => {
        try {
          tx.abort();
        } catch {
          // The database has already committed. The selection will still be ignored.
        }
      };
      signal?.addEventListener("abort", abort, { once: true });
      getAllReq.onsuccess = () => {
        const all = (getAllReq.result as StoredUploadRecord[] | undefined) ?? [];
        const previous = all.find((item) => sameUpload(record, item));
        if (previous) record.id = previous.id;
        store.put(record);
        const older = sortRecordsNewestFirst(all.filter((item) => item.id !== record.id));
        for (const stale of older.slice(MAX_UPLOADED_WSZ - 1)) store.delete(stale.id);
      };

      tx.oncomplete = () => {
        signal?.removeEventListener("abort", abort);
        resolve();
      };
      tx.onerror = tx.onabort = () => {
        signal?.removeEventListener("abort", abort);
        reject(tx.error ?? new Error("Failed to store uploaded .wsz skin."));
      };
    });
    memoryUploads.delete(record.id);
    return toMeta(record);
  } catch {
    signal?.throwIfAborted();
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
    const merged = new Map(records.map((record) => [record.id, toMeta(record)]));
    for (const record of memoryUploads.values()) merged.set(record.id, toMeta(record));
    return sortRecordsNewestFirst([...merged.values()]);
  } catch {
    return sortRecordsNewestFirst(Array.from(memoryUploads.values()).map(toMeta));
  }
}

export async function loadUploadedWszBytes(id: string): Promise<Uint8Array | null> {
  const trimmedId = id.trim();
  if (!trimmedId) return null;

  const session = memoryUploads.get(trimmedId);
  if (session) return new Uint8Array(session.bytes);
  const db = await openUploadDb();
  if (!db) return null;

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

  const session = memoryUploads.delete(trimmedId);
  const db = await openUploadDb();
  if (!db) {
    if (session) return;
    throw new Error("Browser storage is unavailable. Could not delete this skin.");
  }

  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      const store = tx.objectStore(IDB_STORE);
      store.delete(trimmedId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to delete uploaded .wsz skin."));
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted."));
    });
  } catch (error) {
    if (!session) throw error;
  }
}

// Cache just the last saved public or direct-link archive. A shared preview
// never evicts it. Match the source before reuse so a failed load cannot show
// another skin under a new name.
interface CachedArchive {
  key: string;
  bytes: Uint8Array;
}
let sessionArchive: CachedArchive | undefined;
export async function cacheSkinArchive(key: string, bytes: Uint8Array): Promise<void> {
  const archive = { key, bytes };
  sessionArchive = archive;
  try {
    const db = await openUploadDb();
    if (!db || sessionArchive !== archive) return;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CACHE_STORE, "readwrite");
      tx.objectStore(CACHE_STORE).put(archive, "current");
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } catch {
    // The active selection still works without offline storage.
  }
}
export async function loadCachedSkinArchive(key: string): Promise<Uint8Array | null> {
  if (sessionArchive?.key === key) return new Uint8Array(sessionArchive.bytes);
  try {
    const db = await openUploadDb();
    if (!db) return null;
    const record = await new Promise<CachedArchive | undefined>((resolve, reject) => {
      const req = db.transaction(CACHE_STORE, "readonly").objectStore(CACHE_STORE).get("current");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return record?.key === key ? normalizeRecordBytes(record.bytes) : null;
  } catch {
    return null;
  }
}
