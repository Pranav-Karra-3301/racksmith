import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { compileWszBytes } from "./compiler";
import { decodeCur, decodeCurToCssCursor, encodeRgbaToPng } from "./curDecoder";
import { contrastRatio, deriveWszPalette } from "./paletteDeriver";
import {
  findZipEntriesByExt,
  findZipEntry,
  parsePleditTxt,
  parseReadmeTxt,
  parseViscolorTxt,
} from "./textParsers";

const SKINS_DIR = resolve(process.cwd(), "public/skins");

const ALL_BUNDLED_SKINS = [
  "bvamp-se.wsz",
  "deus-ex-amp.wsz",
  "microchip-2.wsz",
  "pip-boy-2000.wsz",
  "super-mario-gb.wsz",
  "winamp-base-291.wsz",
  "zelda-amp-3.wsz",
] as const;

const REQUIRED_BASE_CSS_VARS = [
  "--chassis-bg",
  "--chassis-glow",
  "--header-bg",
  "--panel-top",
  "--panel-mid",
  "--panel-bot",
  "--panel-border",
  "--panel-bevel-hi",
  "--panel-bevel-lo",
  "--panel-grain",
  "--well-bg",
  "--well-bg-2",
  "--well-border",
  "--btn-top",
  "--btn-bot",
  "--btn-border",
  "--chip-bg",
  "--chip-border",
  "--ink-primary",
  "--ink-secondary",
  "--ink-muted",
  "--screen-bg",
  "--screen-border",
  "--screw-hi",
  "--screw-lo",
  "--fader-slot",
  "--fader-cap-top",
  "--fader-cap-mid",
  "--fader-cap-bot",
  "--fader-line",
  "--radius-panel",
  "--radius-control",
] as const;

const REQUIRED_WSZ_CSS_VARS = [
  "--wsz-border-img",
  "--wsz-titlebar-left",
  "--wsz-titlebar-center",
  "--wsz-titlebar-right",
  "--wsz-main-bg",
  "--wsz-eq-bg",
  "--wsz-panel-tile",
  "--wsz-cursor-normal",
  "--wsz-cursor-pointer",
  "--wsz-cursor-slider",
  "--wsz-cursor-titlebar",
  "--wsz-scrim",
  "--wsz-header-ink",
] as const;

function loadBundledSkin(filename: string): Uint8Array {
  return new Uint8Array(readFileSync(resolve(SKINS_DIR, filename)));
}

function decodeText(bytes: Uint8Array | undefined): string | undefined {
  if (!bytes) return undefined;
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

function extractPngBytesFromCssCursor(cssCursor: string): Uint8Array {
  const match = /^url\("data:image\/png;base64,([A-Za-z0-9+/=]+)"\)\s+(\d+)\s+(\d+),\s+(.+)$/.exec(
    cssCursor,
  );
  expect(match).not.toBeNull();
  const b64 = match?.[1] ?? "";
  return new Uint8Array(Buffer.from(b64, "base64"));
}

describe("wsz text parsers & zip helpers", () => {
  it("finds zip entries case-insensitively across nested subfolders and Windows paths", () => {
    const payload = new Uint8Array([1, 2, 3]);
    const files: Record<string, Uint8Array> = {
      "MySkin/VISCOLOR.TXT": payload,
      "Sub\\Sub2\\PlEdit.txt": new Uint8Array([4, 5]),
      "MySkin/Cursors/NORMAL.CUR": new Uint8Array([6]),
      "MySkin/Cursors/": new Uint8Array(0),
    };

    expect(findZipEntry(files, "viscolor.txt")).toBe(payload);
    expect(findZipEntry(files, "pledit.txt")).toEqual(new Uint8Array([4, 5]));
    expect(findZipEntry(files, "missing.bmp")).toBeUndefined();

    const cursors = findZipEntriesByExt(files, ".cur");
    expect(cursors).toHaveLength(1);
    expect(cursors[0]?.basename).toBe("normal.cur");
  });

  it("parses pledit.txt with 3-digit hex, unprefixed hex, comments, and case-insensitive keys", () => {
    const parsed = parsePleditTxt(`
      [Text]
      normal = 0f0 // bright green
      CURRENT=#FFF
      normalbg = 112233
      SelectedBG = #456 ; selection
      font = "Tahoma"
      MBBG=#010203
      mbfg = abc
    `);

    expect(parsed.normal).toBe("#00ff00");
    expect(parsed.current).toBe("#ffffff");
    expect(parsed.normalBg).toBe("#112233");
    expect(parsed.selectedBg).toBe("#445566");
    expect(parsed.font).toBe("Tahoma");
    expect(parsed.mbBg).toBe("#010203");
    expect(parsed.mbFg).toBe("#aabbcc");
  });

  it("truncates long readme.txt files to at most 600 chars", () => {
    const longText = "Winamp skin notes. ".repeat(60);
    const files = { "README.TXT": new TextEncoder().encode(longText) };
    const readme = parseReadmeTxt(files);
    expect(readme).toBeDefined();
    expect((readme ?? "").length).toBeLessThanOrEqual(600);
    expect(readme?.endsWith("…")).toBe(true);
  });
});

describe("wsz real-skin suite across all 7 bundled archives", () => {
  for (const filename of ALL_BUNDLED_SKINS) {
    it(`parses, derives WCAG-compliant palette, and compiles ${filename}`, async () => {
      const bytes = loadBundledSkin(filename);
      const files = unzipSync(bytes);
      const visColors = parseViscolorTxt(decodeText(findZipEntry(files, "viscolor.txt")));
      const pledit = parsePleditTxt(decodeText(findZipEntry(files, "pledit.txt")));
      const derived = deriveWszPalette({ visColors, pledit });

      expect(visColors.bars).toHaveLength(16);
      expect(visColors.osc).toHaveLength(5);
      expect(visColors.bg).toMatch(/^#[0-9a-f]{6}$/);
      expect(visColors.peak).toMatch(/^#[0-9a-f]{6}$/);

      for (const cssVar of REQUIRED_BASE_CSS_VARS) {
        expect(derived.cssVars[cssVar], `missing ${cssVar} in ${filename}`).toBeDefined();
      }

      const panelMid = derived.cssVars["--panel-mid"] ?? "#000000";
      const wellBg = derived.cssVars["--well-bg"] ?? "#000000";
      const inkPrimary = derived.cssVars["--ink-primary"] ?? "#ffffff";
      const inkMuted = derived.cssVars["--ink-muted"] ?? "#ffffff";

      // WCAG readability guarantees
      expect(contrastRatio(inkPrimary, panelMid)).toBeGreaterThanOrEqual(5.5);
      expect(contrastRatio(inkPrimary, wellBg)).toBeGreaterThanOrEqual(5.5);
      expect(contrastRatio(inkMuted, panelMid)).toBeGreaterThanOrEqual(3.2);
      expect(contrastRatio(inkMuted, wellBg)).toBeGreaterThanOrEqual(3.2);

      // Canvas hardware tokens
      expect(derived.canvas.winampBars).toBe(true);
      expect(derived.canvas.isWsz).toBe(true);
      expect(derived.canvas.visBars).toHaveLength(16);
      expect(derived.canvas.visPeak).toMatch(/^#[0-9a-f]{6}$/);

      // End-to-end compileWszBytes (runs cleanly even in headless Node without DOM canvas)
      const compiled = await compileWszBytes(bytes, {
        kind: "upload",
        id: filename,
        name: filename,
      });
      expect(compiled.id).toBe(`wsz:upload:${filename}`);
      expect(compiled.isLight).toBe(derived.isLight);
      for (const wszVar of REQUIRED_WSZ_CSS_VARS) {
        expect(compiled.cssVars[wszVar], `missing ${wszVar} in ${filename}`).toBeDefined();
      }
    });
  }

  it("bvamp-se.wsz derives light theme and non-invisible contrasting bars despite flat viscolor", () => {
    const files = unzipSync(loadBundledSkin("bvamp-se.wsz"));
    const visColors = parseViscolorTxt(decodeText(findZipEntry(files, "viscolor.txt")));
    const pledit = parsePleditTxt(decodeText(findZipEntry(files, "pledit.txt")));
    const derived = deriveWszPalette({ visColors, pledit });

    expect(derived.isLight).toBe(true);
    expect(visColors.bg).toBe("#8f979f");

    // None of the 16 bars should be invisible against bg (#8f979f)
    for (const bar of visColors.bars) {
      expect(bar).not.toBe(visColors.bg);
      expect(contrastRatio(bar, visColors.bg)).toBeGreaterThanOrEqual(2.7);
    }
    // Peak should contrast sharply and not leak the trailing spare green block (#328000)
    expect(visColors.peak).not.toBe("#328000");
    expect(contrastRatio(visColors.peak, visColors.bg)).toBeGreaterThanOrEqual(3.5);
  });

  it("super-mario-gb.wsz derives light Game Boy theme, bottom->top green bars, and decodes static + RIFF ACON cursors", () => {
    const files = unzipSync(loadBundledSkin("super-mario-gb.wsz"));
    const visColors = parseViscolorTxt(decodeText(findZipEntry(files, "viscolor.txt")));
    const pledit = parsePleditTxt(decodeText(findZipEntry(files, "pledit.txt")));
    const derived = deriveWszPalette({ visColors, pledit });

    expect(derived.isLight).toBe(true);
    expect(visColors.bg).toBe("#d6fe5d");
    expect(visColors.bars).toHaveLength(16);
    // Stored BOTTOM -> TOP: viscolor[17] = (93,140,10) = #5d8c0a, viscolor[2] = (0,80,51) = #005033
    expect(visColors.bars[0]).toBe("#5d8c0a");
    expect(visColors.bars[15]).toBe("#005033");

    // Static .cur (NORMAL.CUR)
    const normalCurBytes = findZipEntry(files, "normal.cur");
    expect(normalCurBytes).toBeDefined();
    const normalCss = normalCurBytes ? decodeCurToCssCursor(normalCurBytes, "auto") : undefined;
    expect(normalCss).toBeDefined();
    expect(normalCss).toContain("data:image/png;base64,");
    const normalPng = extractPngBytesFromCssCursor(normalCss ?? "");
    expect(Array.from(normalPng.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);

    // Animated RIFF ACON cursors (Eqslid.cur & Posbar.cur)
    for (const animatedName of ["eqslid.cur", "posbar.cur", "titlebar.cur"]) {
      const curBytes = findZipEntry(files, animatedName);
      expect(curBytes, `missing ${animatedName}`).toBeDefined();
      const decoded = curBytes ? decodeCur(curBytes) : undefined;
      expect(decoded, `failed to decode RIFF ACON ${animatedName}`).toBeDefined();
      expect(decoded?.width).toBe(32);
      expect(decoded?.height).toBe(32);

      // Verify cursor has opaque pixels (not blank transparent image)
      let opaquePixels = 0;
      if (decoded?.rgba) {
        for (let i = 3; i < decoded.rgba.length; i += 4) {
          if ((decoded.rgba[i] ?? 0) > 0) opaquePixels++;
        }
      }
      expect(opaquePixels).toBeGreaterThan(10);

      const css = curBytes ? decodeCurToCssCursor(curBytes, "ns-resize") : undefined;
      expect(css).toBeDefined();
      expect(css).toContain("data:image/png;base64,");
      const png = extractPngBytesFromCssCursor(css ?? "");
      expect(Array.from(png.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    }
  });

  it("pip-boy-2000.wsz compiles cleanly without viscolor.txt or pledit.txt and decodes 8bpp cursors", async () => {
    const bytes = loadBundledSkin("pip-boy-2000.wsz");
    const files = unzipSync(bytes);
    expect(findZipEntry(files, "viscolor.txt")).toBeUndefined();
    expect(findZipEntry(files, "pledit.txt")).toBeUndefined();

    const compiled = await compileWszBytes(bytes, {
      kind: "curated",
      id: "pip-boy-2000",
      md5: "pipboytest",
      url: "/skins/pip-boy-2000.wsz",
      name: "Pip-Boy 2000",
      screenshotUrl: "/skins/pip-boy-2000.png",
    });

    expect(compiled.id).toBe("wsz:pipboytest");
    expect(compiled.isLight).toBe(false);
    expect(compiled.visColors.bg).toBe("#000000");
    expect(compiled.visColors.osc[0]).toBe("#00ff41");
    expect(compiled.visColors.bars).toHaveLength(16);
    expect(compiled.sprites.cursors.normal).toContain("data:image/png;base64,");
    expect(compiled.sprites.cursors.pointer).toContain("data:image/png;base64,");
    expect(compiled.sprites.cursors.slider).toContain("data:image/png;base64,");
    expect(compiled.sprites.cursors.titlebar).toContain("data:image/png;base64,");
  });

  it("microchip-2.wsz derives dark theme with high-contrast readable ink and preserves cyan/black bars", () => {
    const files = unzipSync(loadBundledSkin("microchip-2.wsz"));
    const visColors = parseViscolorTxt(decodeText(findZipEntry(files, "viscolor.txt")));
    const pledit = parsePleditTxt(decodeText(findZipEntry(files, "pledit.txt")));
    const derived = deriveWszPalette({ visColors, pledit });

    expect(derived.isLight).toBe(false);
    expect(visColors.bg).toBe("#000000");
    expect(visColors.bars[0]).toBe("#00c0c0");
    expect(visColors.bars[1]).toBe("#000000");

    const panelMid = derived.cssVars["--panel-mid"] ?? "#000000";
    const wellBg = derived.cssVars["--well-bg"] ?? "#000000";
    const inkPrimary = derived.cssVars["--ink-primary"] ?? "#ffffff";
    expect(contrastRatio(inkPrimary, panelMid)).toBeGreaterThanOrEqual(5.5);
    expect(contrastRatio(inkPrimary, wellBg)).toBeGreaterThanOrEqual(5.5);
  });

  it("zelda-amp-3.wsz preserves exact non-zero cursor hotspots", async () => {
    const bytes = loadBundledSkin("zelda-amp-3.wsz");
    const compiled = await compileWszBytes(bytes, {
      kind: "url",
      url: "https://example.com/zelda-amp-3.wsz",
      name: "zelda-amp-3.wsz",
    });

    expect(compiled.isLight).toBe(false);
    expect(compiled.sprites.cursors.slider).toContain(") 20 10, ns-resize");
    expect(compiled.sprites.cursors.normal).toContain(") 0 0, auto");
  });

  it("deus-ex-amp.wsz decodes RIFF ACON slider cursor and derives dark theme", async () => {
    const bytes = loadBundledSkin("deus-ex-amp.wsz");
    const compiled = await compileWszBytes(bytes, {
      kind: "museum",
      md5: "deusextest",
      url: "/skins/deus-ex-amp.wsz",
      name: "Deus Ex Amp",
      screenshotUrl: "/skins/deus-ex-amp.png",
    });

    expect(compiled.isLight).toBe(false);
    expect(compiled.sprites.cursors.slider).toContain("data:image/png;base64,");
    expect(compiled.sprites.cursors.normal).toContain("data:image/png;base64,");
  });
});

describe("curDecoder & compiler error handling", () => {
  it("handles PNG-in-CUR payloads directly and clamps hotspots", () => {
    const rgba = new Uint8ClampedArray(4 * 4 * 4).fill(255);
    const png = encodeRgbaToPng(rgba, 4, 4);

    // Build minimal .cur header (6 bytes) + 1 ICONDIRENTRY (16 bytes) + PNG payload
    const cur = new Uint8Array(22 + png.length);
    const dv = new DataView(cur.buffer);
    dv.setUint16(0, 0, true); // reserved
    dv.setUint16(2, 2, true); // type = CUR
    dv.setUint16(4, 1, true); // count = 1
    cur[6] = 4; // width
    cur[7] = 4; // height
    dv.setUint16(10, 99, true); // out-of-range hotspotX -> should clamp to 3
    dv.setUint16(12, 2, true); // hotspotY
    dv.setUint32(14, png.length, true);
    dv.setUint32(18, 22, true);
    cur.set(png, 22);

    const decoded = decodeCur(cur);
    expect(decoded).toBeDefined();
    expect(decoded?.width).toBe(4);
    expect(decoded?.height).toBe(4);
    expect(decoded?.hotspotX).toBe(3);
    expect(decoded?.hotspotY).toBe(2);
    expect(decoded?.pngBytes).toBeDefined();

    const css = decodeCurToCssCursor(cur, "pointer");
    expect(css).toMatch(/^url\("data:image\/png;base64,[A-Za-z0-9+/=]+"\) 3 2, pointer$/);
  });

  it("returns undefined for malformed cursor buffers and throws clean error for non-zip wsz", async () => {
    expect(decodeCur(new Uint8Array(0))).toBeUndefined();
    expect(decodeCur(new TextEncoder().encode("not a cursor file"))).toBeUndefined();
    expect(decodeCurToCssCursor(new Uint8Array([0, 1, 2, 3]), "auto")).toBeUndefined();

    await expect(
      compileWszBytes(new TextEncoder().encode("definitely not a zip archive!"), {
        kind: "upload",
        id: "bad",
        name: "bad.wsz",
      }),
    ).rejects.toThrow(/wsz/i);
  });
});
