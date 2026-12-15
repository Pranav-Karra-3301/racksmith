import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { decodeRackFromHash, encodeRackToHash } from "../share-hash";
import { CURATED_WSZ_SKINS, findCuratedWszById, findCuratedWszByMd5 } from "./curated";
import {
  buildMuseumDownloadUrl,
  buildMuseumScreenshotUrl,
  fetchMuseumPage,
  fetchMuseumSkinMeta,
  fetchPopularMuseumSkins,
  fetchRandomMuseumSkin,
  fetchWszBytes,
  formatSkinDisplayName,
  MAX_WSZ_BYTES,
  MUSEUM_GRAPHQL_URL,
  parseSkinInput,
  searchMuseumSkins,
} from "./museumClient";
import {
  ACTIVE_SKIN_STORAGE_KEY,
  deleteUploadedWsz,
  listUploadedWsz,
  loadUploadedWszBytes,
  MAX_UPLOADED_WSZ,
  type PersistedSkinSelection,
  readPersistedSkinSelection,
  savePersistedSkinSelection,
  saveUploadedWsz,
} from "./storage";

const originalFetch = globalThis.fetch;
const originalWindow = globalThis.window;

function createMockStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

function makeFakeZipBytes(extraPayload = "winamp-skin"): Uint8Array<ArrayBuffer> {
  const payload = new TextEncoder().encode(extraPayload);
  const out = new Uint8Array(new ArrayBuffer(4 + payload.length));
  out[0] = 0x50; // P
  out[1] = 0x4b; // K
  out[2] = 0x03;
  out[3] = 0x04;
  out.set(payload, 4);
  return out;
}

afterEach(async () => {
  globalThis.fetch = originalFetch;
  if (originalWindow === undefined) {
    Reflect.deleteProperty(globalThis, "window");
  } else {
    Object.defineProperty(globalThis, "window", {
      value: originalWindow,
      configurable: true,
      writable: true,
    });
  }
  const uploads = await listUploadedWsz();
  for (const item of uploads) {
    await deleteUploadedWsz(item.id);
  }
});

describe("Curated WSZ Skin Catalog", () => {
  it("exposes all 7 bundled curated skins in expected order with valid MD5s and local archives", () => {
    expect(CURATED_WSZ_SKINS.map((s) => s.id)).toEqual([
      "super-mario-gb",
      "microchip-2",
      "bvamp-se",
      "winamp-base-291",
      "pip-boy-2000",
      "deus-ex-amp",
      "zelda-amp-3",
    ]);

    const seenIds = new Set<string>();
    const seenMd5s = new Set<string>();

    for (const skin of CURATED_WSZ_SKINS) {
      expect(seenIds.has(skin.id)).toBe(false);
      expect(seenMd5s.has(skin.md5)).toBe(false);
      seenIds.add(skin.id);
      seenMd5s.add(skin.md5);

      expect(skin.md5).toMatch(/^[a-f0-9]{32}$/);
      expect(skin.url).toBe(`/skins/${skin.id}.wsz`);
      expect(skin.screenshotUrl).toBe(`https://r2.webampskins.org/screenshots/${skin.md5}.png`);
      expect(skin.swatch).toMatch(/^#[0-9a-f]{6}$/i);
      expect(skin.accentSwatch).toMatch(/^#[0-9a-f]{6}$/i);
      expect(skin.label.length).toBeGreaterThan(2);
      expect(skin.shortLabel.length).toBeGreaterThan(2);
      expect(skin.description.length).toBeGreaterThan(10);
      expect(skin.tag).toBeTruthy();

      const diskPath = resolve(process.cwd(), "public", skin.url.slice(1));
      expect(existsSync(diskPath), `${skin.url} should exist in public/skins`).toBe(true);
      const header = readFileSync(diskPath).subarray(0, 2);
      expect(header[0]).toBe(0x50);
      expect(header[1]).toBe(0x4b);
    }
  });

  it("looks up curated skins case-insensitively by MD5 or ID", () => {
    const microchip = findCuratedWszByMd5("  03A967351BC69B83A3C063782997D434  ");
    expect(microchip?.id).toBe("microchip-2");
    expect(findCuratedWszByMd5("00000000000000000000000000000000")).toBeUndefined();

    const mario = findCuratedWszById("SUPER-MARIO-GB");
    expect(mario?.md5).toBe("3e5f4c237cbad07fce684f0e171abe6a");
    expect(findCuratedWszById("nonexistent")).toBeUndefined();
  });
});

describe("Winamp Skin Museum Client & Input Parsing", () => {
  it("parses skins.webamp.org URLs, R2 URLs, bare MD5s, and direct .wsz/.zip URLs while rejecting unsafe schemes", () => {
    const md5 = "03a967351bc69b83a3c063782997d434";

    expect(parseSkinInput(`https://skins.webamp.org/skin/${md5}/Microchip_2.wsz/`)).toEqual({
      kind: "md5",
      md5,
    });
    expect(parseSkinInput(`http://skins.webamp.org/skin/${md5.toUpperCase()}?ref=share`)).toEqual({
      kind: "md5",
      md5,
    });
    expect(parseSkinInput(`https://r2.webampskins.org/skins/${md5}.wsz`)).toEqual({
      kind: "md5",
      md5,
    });
    expect(parseSkinInput(`  ${md5.toUpperCase()}  `)).toEqual({
      kind: "md5",
      md5,
    });

    expect(parseSkinInput("https://example.com/archive/Retro_Amp[1].wsz?download=1")).toEqual({
      kind: "url",
      url: "https://example.com/archive/Retro_Amp[1].wsz?download=1",
      name: "Retro Amp",
    });
    expect(parseSkinInput("http://files.example.org/pack/Classic_Skin.ZIP")).toEqual({
      kind: "url",
      url: "http://files.example.org/pack/Classic_Skin.ZIP",
      name: "Classic Skin",
    });

    // Reject unsafe schemes, non-archive web pages, and garbage
    expect(parseSkinInput("javascript:alert(1)")).toBeNull();
    expect(parseSkinInput("data:application/zip;base64,UEsDBAo=")).toBeNull();
    expect(parseSkinInput("ftp://example.com/skin.wsz")).toBeNull();
    expect(parseSkinInput("file:///tmp/skin.wsz")).toBeNull();
    expect(parseSkinInput("https://example.com/not-a-skin.html")).toBeNull();
    expect(parseSkinInput("https://skins.webamp.org/skin/not-valid-md5/")).toBeNull();
    expect(parseSkinInput("")).toBeNull();
    expect(parseSkinInput("not an md5 or url")).toBeNull();
    expect(parseSkinInput(md5.slice(0, 31))).toBeNull();
  });

  it("formats skin display names and builds canonical R2 URLs", () => {
    expect(formatSkinDisplayName("Super_Mario_Land_GB[1].wsz")).toBe("Super Mario Land GB");
    expect(formatSkinDisplayName("Microchip__2[2].ZIP")).toBe("Microchip 2");
    expect(formatSkinDisplayName("skins/Deus%20Ex_Amp.wsz")).toBe("Deus Ex Amp");
    expect(formatSkinDisplayName("   .wsz  ")).toBe("Winamp Skin");

    expect(buildMuseumDownloadUrl("5E4F10275DCB1FB211D4A8B4F1BDA236")).toBe(
      "https://r2.webampskins.org/skins/5e4f10275dcb1fb211d4a8b4f1bda236.wsz",
    );
    expect(buildMuseumScreenshotUrl("5E4F10275DCB1FB211D4A8B4F1BDA236")).toBe(
      "https://r2.webampskins.org/screenshots/5e4f10275dcb1fb211d4a8b4f1bda236.png",
    );
  });

  it("queries popular & searched museum skins cleanly without invalid filter combos and deduplicates by MD5", async () => {
    const requests: Array<{ url: string; body: { query: string; variables: unknown } }> = [];
    const md5A = "03a967351bc69b83a3c063782997d434";
    const md5B = "608de825ecf551b80a21a0191a023df2";

    globalThis.fetch = (async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        query: string;
        variables: unknown;
      };
      requests.push({ url, body });

      if (body.query.includes("skins(sort: MUSEUM")) {
        return new Response(
          JSON.stringify({
            data: {
              skins: {
                nodes: [
                  {
                    md5: md5A,
                    filename: "Microchip_2[1].wsz",
                    download_url: `https://r2.webampskins.org/skins/${md5A}.wsz`,
                    screenshot_url: `https://r2.webampskins.org/screenshots/${md5A}.png`,
                  },
                  {
                    // Duplicate MD5 (uppercase) should be deduplicated
                    md5: md5A.toUpperCase(),
                    filename: "Microchip_2_dup.wsz",
                    download_url: null,
                    screenshot_url: null,
                  },
                  {
                    md5: md5B,
                    filename: "BVAmp_SE.wsz",
                    download_url: null,
                    screenshot_url: null,
                  },
                ],
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (body.query.includes("search_classic_skins")) {
        return new Response(
          JSON.stringify({
            data: {
              search_classic_skins: [
                {
                  md5: md5B,
                  filename: "BVAmp_SE.wsz",
                  download_url: `https://r2.webampskins.org/skins/${md5B}.wsz`,
                  screenshot_url: `https://r2.webampskins.org/screenshots/${md5B}.png`,
                },
                {
                  md5: md5B,
                  filename: "BVAmp_SE_dup.wsz",
                  download_url: `https://r2.webampskins.org/skins/${md5B}.wsz`,
                  screenshot_url: `https://r2.webampskins.org/screenshots/${md5B}.png`,
                },
              ],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (body.query.includes("fetch_skin_by_md5")) {
        return new Response(
          JSON.stringify({
            data: {
              fetch_skin_by_md5: {
                md5: md5A,
                filename: "Microchip_2.wsz",
                download_url: `https://r2.webampskins.org/skins/${md5A}.wsz`,
                screenshot_url: `https://r2.webampskins.org/screenshots/${md5A}.png`,
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const popular = await fetchPopularMuseumSkins(12, 0);
    expect(requests[0]?.url).toBe(MUSEUM_GRAPHQL_URL);
    expect(requests[0]?.body.query).toContain("sort: MUSEUM");
    expect(requests[0]?.body.query).not.toContain("filter:");
    expect(popular).toHaveLength(2);
    expect(popular[0]?.displayName).toBe("Microchip 2");
    expect(popular[1]?.downloadUrl).toBe(buildMuseumDownloadUrl(md5B));
    expect(popular[1]?.screenshotUrl).toBe(buildMuseumScreenshotUrl(md5B));

    // Blank search short-circuits without hitting network
    expect(await searchMuseumSkins("   ")).toEqual([]);
    expect(requests).toHaveLength(1);

    const searched = await searchMuseumSkins("win95", 10, 0);
    expect(requests[1]?.body.query).toContain("nsfw: false");
    expect(searched).toHaveLength(1);
    expect(searched[0]?.md5).toBe(md5B);

    const meta = await fetchMuseumSkinMeta(md5A.toUpperCase());
    expect(meta?.displayName).toBe("Microchip 2");
    expect(await fetchMuseumSkinMeta("bad-md5")).toBeNull();

    const randomSkin = await fetchRandomMuseumSkin();
    expect(randomSkin).not.toBeNull();
    expect([md5A, md5B]).toContain(randomSkin?.md5);
  });

  it("validates ZIP magic bytes, HTTP errors, HTML responses, and 8 MB size cap in fetchWszBytes", async () => {
    const validBytes = makeFakeZipBytes("test-skin-content");

    globalThis.fetch = (async () =>
      new Response(validBytes, {
        status: 200,
        headers: { "Content-Type": "application/octet-stream" },
      })) as typeof fetch;

    const downloaded = await fetchWszBytes("https://r2.webampskins.org/skins/test.wsz");
    expect(downloaded).toEqual(validBytes);

    // Rejects HTML page with helpful error message
    globalThis.fetch = (async () =>
      new Response("<!DOCTYPE html><html><body>404 Page</body></html>", {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      })) as typeof fetch;
    await expect(fetchWszBytes("https://example.com/skin.wsz")).rejects.toThrow(/HTML/i);

    // Rejects non-ZIP binary
    globalThis.fetch = (async () =>
      new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]), {
        status: 200,
        headers: { "Content-Type": "image/png" },
      })) as typeof fetch;
    await expect(fetchWszBytes("https://example.com/fake.wsz")).rejects.toThrow(/ZIP/i);

    // Rejects HTTP 404
    globalThis.fetch = (async () =>
      new Response("Not Found", { status: 404, statusText: "Not Found" })) as typeof fetch;
    await expect(fetchWszBytes("https://example.com/missing.wsz")).rejects.toThrow(/HTTP 404/);

    // Rejects files declaring Content-Length > 8 MB
    globalThis.fetch = (async () =>
      new Response(validBytes, {
        status: 200,
        headers: { "Content-Length": String(MAX_WSZ_BYTES + 1024) },
      })) as typeof fetch;
    await expect(fetchWszBytes("https://example.com/huge.wsz")).rejects.toThrow(/8 MB/);

    // Rejects streamed bodies exceeding 8 MB even without Content-Length
    globalThis.fetch = (async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            const chunk = new Uint8Array(1024 * 1024);
            chunk[0] = 0x50;
            chunk[1] = 0x4b;
            for (let i = 0; i < 9; i++) {
              controller.enqueue(chunk);
            }
            controller.close();
          },
        }),
        { status: 200 },
      )) as typeof fetch;
    await expect(fetchWszBytes("https://example.com/stream-huge.wsz")).rejects.toThrow(/8 MB/);
  });
});

describe("Skin Selection Persistence & Uploaded WSZ Storage", () => {
  it("saves and restores all PersistedSkinSelection variants and preserves legacy racksmith:skin fallback", () => {
    const mockStorage = createMockStorage();
    Object.defineProperty(globalThis, "window", {
      value: { localStorage: mockStorage },
      configurable: true,
      writable: true,
    });

    // Legacy fallback before v2 key exists
    mockStorage.setItem("racksmith:skin", "winamp");
    expect(readPersistedSkinSelection()).toEqual({ kind: "builtin", id: "winamp" });

    const cases: PersistedSkinSelection[] = [
      { kind: "builtin", id: "vintage" },
      { kind: "curated", id: "microchip-2", md5: "03a967351bc69b83a3c063782997d434" },
      {
        kind: "museum",
        md5: "608de825ecf551b80a21a0191a023df2",
        name: "BVAmp SE",
        screenshotUrl:
          "https://r2.webampskins.org/screenshots/608de825ecf551b80a21a0191a023df2.png",
      },
      { kind: "url", url: "https://example.com/custom.wsz", name: "Custom" },
      { kind: "upload", id: "upload-123", name: "My Skin" },
    ];

    for (const sel of cases) {
      savePersistedSkinSelection(sel);
      expect(readPersistedSkinSelection()).toEqual(sel);
    }

    // Corrupt v2 payload falls back gracefully to legacy skin ("vintage" written during builtin case above)
    mockStorage.setItem(ACTIVE_SKIN_STORAGE_KEY, "{not-json");
    expect(readPersistedSkinSelection()).toEqual({ kind: "builtin", id: "vintage" });
  });

  it("stores, lists newest-first, loads, deletes, enforces 8 MB limit, and caps at 12 uploads in fallback store", async () => {
    await expect(saveUploadedWsz("empty.wsz", new Uint8Array(0))).rejects.toThrow(/empty/i);
    await expect(saveUploadedWsz("giant.wsz", new Uint8Array(MAX_WSZ_BYTES + 1))).rejects.toThrow(
      /8 MB/,
    );

    const savedIds: string[] = [];
    for (let i = 1; i <= MAX_UPLOADED_WSZ + 3; i++) {
      const meta = await saveUploadedWsz(`Skin ${i}`, makeFakeZipBytes(`payload-${i}`));
      savedIds.push(meta.id);
    }

    const listed = await listUploadedWsz();
    expect(listed).toHaveLength(MAX_UPLOADED_WSZ);
    // Newest upload is first; oldest 3 were evicted
    expect(listed[0]?.name).toBe(`Skin ${MAX_UPLOADED_WSZ + 3}`);
    expect(listed[listed.length - 1]?.name).toBe("Skin 4");

    // Evicted oldest upload returns null
    expect(await loadUploadedWszBytes(savedIds[0] ?? "")).toBeNull();

    // Retained upload returns exact bytes
    const newestId = listed[0]?.id ?? "";
    const loaded = await loadUploadedWszBytes(newestId);
    expect(loaded).toEqual(makeFakeZipBytes(`payload-${MAX_UPLOADED_WSZ + 3}`));

    // Delete removes it cleanly
    await deleteUploadedWsz(newestId);
    expect(await loadUploadedWszBytes(newestId)).toBeNull();
    expect((await listUploadedWsz()).length).toBe(MAX_UPLOADED_WSZ - 1);
  });
});

describe("Stateless #rack= Share Hash Skin Support", () => {
  const sampleProgram = `root = Rack("Test", "Sub", "48kHz", [m1], [])\n$gain = 0\nm1 = Module("out", "OUT", "amber", "gain", false, [])`;
  const sampleState = { $gain: -3.5, $bypass: false };

  it("stays backwards compatible with 2-argument calls (omits skin)", () => {
    const hash = encodeRackToHash(sampleProgram, sampleState);
    const decoded = decodeRackFromHash(hash);
    expect(decoded).toEqual({ program: sampleProgram, state: sampleState });
    expect(decoded && "skin" in decoded).toBe(false);
  });

  it("round-trips built-in skins and wsz:<md5> skins", () => {
    for (const skin of [
      "studio",
      "burn-the-chat",
      "winamp",
      "te-silver",
      "vintage",
      "wsz:03a967351bc69b83a3c063782997d434",
    ]) {
      const hash = encodeRackToHash(sampleProgram, sampleState, skin);
      const decoded = decodeRackFromHash(hash);
      expect(decoded).toEqual({ program: sampleProgram, state: sampleState, skin });
    }

    // Normalizes uppercase wsz:<MD5> to lowercase
    const upperHash = encodeRackToHash(
      sampleProgram,
      sampleState,
      "WSZ:03A967351BC69B83A3C063782997D434",
    );
    expect(decodeRackFromHash(upperHash)?.skin).toBe("wsz:03a967351bc69b83a3c063782997d434");
  });

  it("ignores invalid or oversized skin values without failing rack decoding", () => {
    for (const invalidSkin of [
      "javascript:alert(1)",
      "wsz:not-a-valid-md5",
      "wsz:03a967351bc69b83a3c063782997d43", // 31 hex chars
      "unknown-skin",
      "x".repeat(200),
    ]) {
      const hash = encodeRackToHash(sampleProgram, sampleState, invalidSkin);
      const decoded = decodeRackFromHash(hash);
      expect(decoded).toEqual({ program: sampleProgram, state: sampleState });
      expect(decoded?.skin).toBeUndefined();
    }
  });
});

describe("Museum page boundaries and recent picks", () => {
  const md5 = "0".repeat(32);
  it.each(["", "ubuntu"])("keeps the raw count after filtering %s", async (query) => {
    const nodes = Array.from({ length: 24 }, () => ({ md5 }));
    globalThis.fetch = async () =>
      Response.json({ data: { skins: { nodes }, search_classic_skins: nodes } });
    const page = await fetchMuseumPage(query, 24, 0);
    expect(page.items).toHaveLength(1);
    expect(page.rawCount).toBe(24);
  });
  it("skips the current and recent skins even if the whole page contains repeats", async () => {
    globalThis.fetch = async () => Response.json({ data: { skins: { nodes: [{ md5 }] } } });
    expect(await fetchRandomMuseumSkin(undefined, new Set([md5]))).toBeNull();
  });
});

describe("Import persistence", () => {
  it("deduplicates renamed uploads using the archive bytes", async () => {
    const a = await saveUploadedWsz("One", makeFakeZipBytes());
    const b = await saveUploadedWsz("Two", makeFakeZipBytes());
    expect(b.id).toEqual(a.id);
    expect(await listUploadedWsz()).toHaveLength(1);
    expect(b.sessionOnly).toBe(true);
  });
  it("reports a blocked localStorage write", () => {
    const storage = createMockStorage();
    storage.setItem = () => {
      throw new Error("quota");
    };
    Object.defineProperty(globalThis, "window", {
      value: { localStorage: storage },
      configurable: true,
    });
    expect(savePersistedSkinSelection({ kind: "builtin", id: "vintage" })).toBe(false);
  });
});
