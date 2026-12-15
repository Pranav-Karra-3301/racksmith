import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { decodeRackFromHash, encodeRackToHash } from "../lib/share-hash";
import { coverLabel, parseCover, shareLink } from "../lib/share-preview";
import { discLabel, renderCover, sharePage } from "./sharePreview";

const origin = "https://racksmith.pranavkarra.me";
describe("shared rack artwork", () => {
  it("keeps the program, state and skin in the fragment and restores legacy links", () => {
    const program = 'root = Rack("A secret project")';
    const state = { $freq: 800, $bypass: false };
    const skin = "wsz:3e5f4c237cbad07fce684f0e171abe6a";
    const hash = encodeRackToHash(program, state, skin);
    const url = new URL(shareLink(origin, hash, "Redline Disco", 128));
    expect(url.href.split("#")[0]).toBe(`${origin}/share?mix=Redline+Disco&bpm=128`);
    expect(parseCover(url)).toEqual({ title: "Redline Disco", bpm: 128 });
    for (const link of [url, new URL(`${origin}/${hash}`)]) {
      expect(decodeRackFromHash(link.hash)).toEqual({ program, state, skin });
    }
  });

  it("normalizes labels, trims by code point and ignores invalid tempos", () => {
    expect(coverLabel("  A\t B \n C ", 0)).toEqual({ title: "A B C" });
    expect(coverLabel(null, 191)).toEqual({ title: "Studio Mix" });
    expect(coverLabel(`${"a".repeat(63)}♫🎧`)).toEqual({ title: `${"a".repeat(63)}♫` });
    expect(coverLabel(`${"a".repeat(63)}🎧♫`, 70.4).title).toBe(`${"a".repeat(63)}🎧`);
  });

  it("fits handwriting on the disc and uses a stable catalog number for missing glyphs", () => {
    expect(discLabel("Redline Disco")).toBe("REDLINE DISCO");
    expect(discLabel("Café – Bogotá")).toBe("CAFÉ – BOGOTÁ");
    expect(discLabel("W".repeat(64))).toHaveLength(32);
    expect(discLabel("夜的音樂")).toMatch(/^MIX #\d{5}$/);
    expect(discLabel("夜的音樂")).not.toBe(discLabel("夜の音楽"));
    expect(discLabel("夜的音樂")).toBe(discLabel("夜的音樂"));
  });

  it("escapes labels in the actual document and produces both crawler tags without JS", async () => {
    const html = await readFile("index.html", "utf8");
    expect(html).toContain("/art/channel-128.jpg");
    const url = new URL(shareLink(origin, "#rack=private", 'A&B "</title><script> $&', 128));
    const page = sharePage(html, url);
    expect(page).toContain("A&amp;B &quot;&lt;/title&gt;&lt;script&gt; $&amp; | RackSmith");
    expect(page).not.toContain("private");
    expect(page).not.toContain("</title><script>");
    for (const tag of ["twitter:image", "og:image"]) {
      expect(page).toContain(`"${tag}" content="${origin}/api/cover.png?mix=A%26B+`);
    }
    expect(page).toContain("&amp;bpm=128");
    expect(page).toContain('id="root"');
  });

  it("keeps canonical links, descriptions, image types and titles consistent without JavaScript", async () => {
    const home = await readFile("index.html", "utf8");
    const target = new URL(`${origin}/share/?mix=After%20Hours%E2%80%94Live&bpm=114#rack=hidden`);
    const shared = sharePage(home, target);
    const params = "mix=After+Hours+-+Live&amp;bpm=114";
    for (const [html, canonical, image, type] of [
      [home, `${origin}/`, `${origin}/art/channel-128.jpg`, "jpeg"],
      [shared, `${origin}/share?${params}`, `${origin}/api/cover.png?${params}`, "png"],
    ] as const) {
      const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
      const description = html.match(/name="description"\s+content="([^"]+)"/)?.[1];
      expect(title).toContain("RackSmith");
      expect(html).not.toMatch(/\u2014|#rack=hidden/);
      expect(html).toContain(`rel="canonical" href="${canonical}"`);
      expect(html).toContain(`property="og:url" content="${canonical}"`);
      expect(html).toContain(`property="og:image:type" content="image/${type}"`);
      expect(html).toContain(`property="og:image:secure_url" content="${image}"`);
      for (const key of ["og", "twitter"]) {
        expect(html).toContain(`"${key}:title" content="${title}"`);
        expect(html).toContain(`"${key}:image" content="${image}"`);
        expect(html).toContain(`"${key}:description" content="${description}"`);
      }
    }
  });

  it("rasterizes distinct 1200 × 630 CD covers with the production renderer", async () => {
    const wasm = await readFile(
      createRequire(import.meta.url).resolve("@resvg/resvg-wasm/index_bg.wasm"),
    );
    const cover = async (s: string) => {
      const response = await renderCover(new URL(`${origin}/api/cover.png?${s}`), wasm, (file) =>
        readFile(`public/art/${file}`),
      );
      expect(response.headers.get("Content-Type")).toBe("image/png");
      const bytes = await response.arrayBuffer();
      expect(new DataView(bytes).getUint32(16)).toBe(1200);
      expect(new DataView(bytes).getUint32(20)).toBe(630);
      return bytes;
    };
    const a = await cover("mix=Redline+Disco&bpm=128");
    const b = await cover("mix=Studio+Mix");
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
  });
});
