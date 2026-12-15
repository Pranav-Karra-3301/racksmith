import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SkinController } from "./controller";
import { CURATED_WSZ_SKINS } from "./curated";
import { readPersistedSkinSelection, savePersistedSkinSelection } from "./selection";
import { listUploadedWsz, loadUploadedWszBytes, saveUploadedWsz } from "./storage";

const [preset] = CURATED_WSZ_SKINS;
if (!preset) throw new Error("The bundled Winamp collection is empty");
const archive = readFileSync(`public${preset.url}`);
const curated = { kind: "curated", id: preset.id, md5: preset.md5 } as const;
const builtin = { kind: "builtin", id: "te-silver" } as const;
const response = () => new Response(new Uint8Array(archive));
const offline = async () => {
  throw new Error("Offline");
};

beforeEach(() => {
  const memory = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (k: string, v: string) => memory.set(k, v),
  });
  vi.stubGlobal("fetch", async () => response());
  savePersistedSkinSelection(builtin);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("theme selection", () => {
  it("keeps a shared skin temporary until explicitly saved", async () => {
    const c = new SkinController(`wsz:${preset.md5}`);
    await c.restore();
    expect(c.snapshot().wszSkin?.name).toBe(preset.label);
    expect(c.snapshot().temporary).toBe(true);
    expect(readPersistedSkinSelection()).toEqual(builtin);
    await c.save();
    expect(readPersistedSkinSelection()).toEqual(curated);
    expect(c.snapshot().temporary).toBe(false);
  });
  it.each([
    ["2b1adc679f78a9c7749df7062d14552c", "Ubuntu green"],
    ["f1dbdeec6110d8021c8b8ec47c00c3cb", "Fuuh - Ubuntu"],
  ])(
    "uses the reviewed display name for %s when the Museum has no metadata",
    async (md5, label) => {
      const c = new SkinController(`wsz:${md5}`);
      await c.restore();
      expect(c.snapshot().wszSkin?.name).toBe(label);
    },
  );
  it("leaves the user's saved skin intact for built-in shared themes too", async () => {
    const c = new SkinController("vintage");
    await c.restore();
    expect(c.snapshot().temporary).toBe(true);
    expect(c.snapshot().skin).toBe("vintage");
    expect(readPersistedSkinSelection()).toEqual(builtin);
  });
  it("reports an unavailable shared theme once and keeps the saved theme and rack usable", async () => {
    vi.stubGlobal("fetch", offline);
    const notify = vi.fn();
    const c = new SkinController("wsz:2b1adc679f78a9c7749df7062d14552c");
    await c.restore(notify);
    expect(notify).toHaveBeenCalledOnce();
    expect(notify).toHaveBeenCalledWith(expect.stringMatching(/shared theme/i));
    expect(c.snapshot()).toMatchObject({
      skin: builtin.id,
      temporary: false,
      loadingLabel: null,
      errorMessage: notify.mock.calls[0]?.[0],
    });
    expect(readPersistedSkinSelection()).toEqual(builtin);
    await c.select({ kind: "builtin", id: "studio" });
    expect(c.snapshot().errorMessage).toBeNull();
  });
  it("does not report a shared theme superseded by an explicit selection", async () => {
    const notify = vi.fn();
    vi.stubGlobal("fetch", offline);
    const c = new SkinController("wsz:2b1adc679f78a9c7749df7062d14552c");
    const pending = c.restore(notify);
    await c.select({ kind: "builtin", id: "vintage" });
    await pending;
    expect(notify).not.toHaveBeenCalled();
    expect(c.snapshot()).toMatchObject({ skin: "vintage", errorMessage: null });
  });
  it("preserves a working local choice on a failed load and restores cached bytes offline", async () => {
    const c = new SkinController();
    await c.select(curated);
    vi.stubGlobal("fetch", offline);
    await c.select({ kind: "input", input: "https://example.com/unavailable.wsz" });
    expect(c.snapshot().wszSkin?.name).toBe(preset.label);
    expect(c.snapshot().errorMessage).toMatch(/Offline/);
    expect(readPersistedSkinSelection()).toEqual(curated);
    const reopened = new SkinController();
    await reopened.restore();
    expect(reopened.snapshot().wszSkin?.name).toBe(preset.label);
    const brokenLink = new SkinController(`wsz:${"d".repeat(32)}`);
    await brokenLink.restore();
    expect(brokenLink.snapshot().wszSkin?.name).toBe(preset.label);
    expect(readPersistedSkinSelection()).toEqual(curated);
  });
  it("caches a previously saved URL on its first successful restore after upgrade", async () => {
    savePersistedSkinSelection({
      kind: "url",
      name: "Prior choice",
      url: "https://example.org/prior.wsz",
    });
    const first = new SkinController();
    await first.restore();
    expect(first.snapshot().wszSkin?.name).toBe("Prior choice");
    vi.stubGlobal("fetch", offline);
    const offlineCopy = new SkinController();
    await offlineCopy.restore();
    expect(offlineCopy.snapshot().wszSkin?.name).toBe("Prior choice");
  });

  it("deduplicates equal bytes even when Web Crypto is unavailable", async () => {
    vi.stubGlobal("crypto", undefined);
    const contents = new Uint8Array([1, 2, 3, 4]);
    const a = await saveUploadedWsz("example", contents);
    const b = await saveUploadedWsz("renamed", contents);
    const c = await saveUploadedWsz("different", contents.slice().reverse());
    expect(a.id).toEqual(b.id);
    expect(a.id).not.toEqual(c.id);
  });

  it("honors the latest choice before hydration, file reads, saved loads or random selection finish", async () => {
    const saved = await saveUploadedWsz("Test", archive);
    for (const intent of [
      curated,
      { kind: "upload", id: saved.id, name: saved.name },
      { kind: "surprise" },
      { kind: "file", file: new File([new Uint8Array(archive)], "x.wsz") },
      { kind: "input", input: "https://example.com/test.wsz" },
    ] as const) {
      const c = new SkinController(`wsz:${preset.md5}`);
      const restore = c.restore();
      const slow = c.select(intent);
      await c.select(builtin);
      await Promise.all([restore, slow]);
      expect(c.snapshot()).toMatchObject({
        skin: builtin.id,
        wszSkin: null,
        loadingLabel: null,
        errorMessage: null,
      });
      expect(readPersistedSkinSelection()).toEqual(builtin);
    }
  });
  it("aborts in-flight fetches and ignores their late completion", async () => {
    let finish!: (response: Response) => void;
    let signal: AbortSignal | undefined;
    vi.stubGlobal("fetch", (_url: string, options: RequestInit) => {
      signal = options.signal ?? undefined;
      return new Promise<Response>((resolve) => {
        finish = resolve;
      });
    });
    const c = new SkinController();
    const pending = c.select({ kind: "input", input: "https://example.com/theme.wsz" });
    await vi.waitFor(() => expect(signal).toBeDefined());
    await c.select(builtin);
    expect(signal?.aborted).toBe(true);
    finish(response());
    await pending;
    expect(c.snapshot().wszSkin).toBeNull();
    expect(readPersistedSkinSelection()).toEqual(builtin);
  });
  it("does not remember unusable browser storage or invalid archives", async () => {
    const c = new SkinController();
    await c.select({ kind: "file", file: new File([new Uint8Array(archive)], "import.wsz") });
    expect(c.snapshot().wszSkin).not.toBeNull();
    expect(c.snapshot().savedUploads[0]?.sessionOnly).toBe(true);
    expect(readPersistedSkinSelection()).toEqual(builtin);
    await c.select({ kind: "file", file: new File(["x"], "broken.wsz") });
    expect(c.snapshot().errorMessage).toBeTruthy();
    expect(c.snapshot().wszSkin).not.toBeNull();
  });
});

it("merges a failed IndexedDB save into later successful reads", async () => {
  // The browser still allows reads when a write fails due to quota.
  const read = (result: unknown) => {
    const req = { result, onsuccess: () => {} };
    queueMicrotask(() => req.onsuccess());
    return req;
  };
  const db = {
    transaction: (_: string, mode: string) => {
      if (mode === "readwrite") throw new Error("quota");
      return { objectStore: () => ({ getAll: () => read([]), get: () => read(undefined) }) };
    },
  };
  vi.stubGlobal("indexedDB", { open: () => read(db) });
  const saved = await saveUploadedWsz("restricted", archive);
  expect(saved.sessionOnly).toBe(true);
  expect(await listUploadedWsz()).toContainEqual(saved);
  expect(await loadUploadedWszBytes(saved.id)).toEqual(new Uint8Array(archive));
});
