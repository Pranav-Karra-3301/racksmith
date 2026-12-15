import { readFileSync } from "node:fs";
import { createParser } from "@openuidev/lang-core";
import { Renderer } from "@openuidev/react-lang";
import { strToU8, zipSync } from "fflate";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { compileRackGraph } from "../../audio/graphCompiler";
import { scopeDriveSettings, scopeMarkerHz } from "../../components/ModuleScope";
import { SkinBrowserModal } from "../../components/SkinBrowserModal";
import { groupWaveformPeaks } from "../../components/SpectrumDeck";
import { rackLibrary } from "../openui";
import { RackRuntimeContext, useRackRuntime } from "../rack-context";
import { STARTER_PODCAST_PROGRAM } from "../rack-presets";
import { getRackLibrarySpec } from "../rack-schema";
import { compileWszBytes } from "./compiler";
import { CURATED_WSZ_SKINS } from "./curated";
import { contrastRatio } from "./paletteDeriver";
import type { CompiledWszSkin } from "./types";

const source = { kind: "upload", name: "Local skin", id: "local" } as const;

function RackUnderTest({ skin }: { skin: CompiledWszSkin }) {
  const runtime = useRackRuntime();
  const program = STARTER_PODCAST_PROGRAM.replace("$bypassHpf = false", "$bypassHpf = true");
  const schema = getRackLibrarySpec().schema;
  if (!schema) throw new Error("Missing Rack schema");
  const parsed = createParser(schema, "Rack").parse(program);
  const compiledGraph = compileRackGraph(parsed, parsed.stateDeclarations);
  return (
    <RackRuntimeContext.Provider
      value={{ ...runtime, compiledGraph, wszSkin: skin, canvasPalette: skin.canvas }}
    >
      <Renderer.Root library={rackLibrary} response={program}>
        <Renderer.Content />
      </Renderer.Root>
    </RackRuntimeContext.Provider>
  );
}

describe("Winamp artwork", () => {
  it("renders one intact banner and uses just the live label for every switch", async () => {
    const skin = await compileWszBytes(readFileSync("public/skins/pip-boy-2000.wsz"), source);
    Object.assign(skin.sprites, {
      titlebarFullUrl: "data:image/png;base64,QUJD",
      titlebarLeftUrl: "tile",
      toggleOnUrl: "on-bitmap",
      toggleOffUrl: "off-bitmap",
    });
    const html = renderToStaticMarkup(<RackUnderTest skin={skin} />);
    expect(html.match(/<img[^>]*src="data:image\/png;base64,QUJD"/g)).toHaveLength(1);
    expect(html).toContain("Local skin");
    expect(html).not.toContain("-14 dB");
    expect(html).not.toMatch(/wsz-titlebar-strip|on-bitmap|off-bitmap/);
    const switches = html.match(/<button[^>]+role="switch".*?<\/button>/g) ?? [];
    expect(switches).toHaveLength(4);
    for (const [i, button] of switches.entries()) {
      expect(button).toContain(`aria-checked="${i !== 0}"`);
      expect(button.replace(/<[^>]*>/g, "").trim()).toBe(i ? "ON" : "OFF");
    }
  });

  it("offers an explicit save for shared themes without blocking a newer choice", () => {
    const noop = () => {};
    const html = renderToStaticMarkup(
      <SkinBrowserModal
        open
        temporary
        sessionOnly={false}
        onSave={noop}
        onClose={noop}
        activeBuiltinSkin="te-silver"
        activeWszSkin={null}
        savedUploads={[]}
        loadingLabel="Surprise Me"
        isLoadingSkin
        errorMessage={null}
        onClearError={noop}
        onSelectBuiltin={noop}
        onSelectCurated={noop}
        onSelectMuseumItem={noop}
        onLoadFromUrl={noop}
        onUploadFile={noop}
        onSelectUpload={noop}
        onDeleteUpload={noop}
        onSurpriseMuseum={noop}
      />,
    );
    expect(html).toContain("Save theme");
    expect(html).toMatch(/<button[^>]*aria-label="Studio Dark"[^>]*>/);
    expect(html).not.toMatch(/<button[^>]*aria-label="Studio Dark"[^>]*disabled/);
  });

  it.each(CURATED_WSZ_SKINS)("preserves readable live telemetry on $id", async ({ url }) => {
    const { canvas, cssVars } = await compileWszBytes(readFileSync(`public${url}`), source);
    for (const color of [canvas.visOsc, canvas.visPeak, ...(canvas.visBars ?? [])]) {
      expect(contrastRatio(color ?? "", canvas.bg)).toBeGreaterThanOrEqual(3);
    }
    expect(canvas.postStroke).not.toBe(canvas.curveStroke);
    for (const ink of [
      canvas.postStroke,
      canvas.curveStroke,
      canvas.gridText,
      canvas.bypassCurveStroke,
    ]) {
      expect(contrastRatio(ink, canvas.bg)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrastRatio(canvas.rawStroke, canvas.bg)).toBeGreaterThanOrEqual(3);
    expect(
      contrastRatio(cssVars["--wsz-accent"] ?? "", cssVars["--wsz-on-accent"] ?? ""),
    ).toBeGreaterThanOrEqual(4.5);
    for (const bg of [
      "--panel-mid",
      "--panel-top",
      "--panel-bot",
      "--well-bg",
      "--well-bg-2",
      "--chip-bg",
    ]) {
      expect(
        contrastRatio(cssVars["--panel-border"] ?? "", cssVars[bg] ?? ""),
      ).toBeGreaterThanOrEqual(3);
      for (const ink of ["--ink-primary", "--ink-secondary", "--ink-muted", "--wsz-accent"]) {
        expect(
          contrastRatio(cssVars[ink] ?? "", cssVars[bg] ?? ""),
          `${ink} on ${bg}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
    for (const stop of ["--btn-top", "--btn-bot"]) {
      expect(
        contrastRatio(cssVars["--ink-primary"] ?? "", cssVars[stop] ?? ""),
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("keeps transient spikes, the first and last sample, and visible gaps on narrow seek bars", () => {
    const samples = Array.from({ length: 128 }, () => 0);
    samples[0] = 0.7;
    samples[67] = 1;
    samples[127] = 0.9;
    const bars = groupWaveformPeaks(samples, 114);
    expect(bars.length).toBeLessThanOrEqual(57);
    expect(bars[0]).toBe(0.7);
    expect(bars.at(-1)).toBe(0.9);
    expect(Math.max(...bars)).toBe(1);
    expect(groupWaveformPeaks(samples, 720)).toEqual(samples);
  });
});

describe("Winamp import validation", () => {
  it.each(["README.txt", "viscolor.txt", "pledit.txt", "main.bmp"])(
    "rejects unusable %s",
    async (name) => {
      await expect(
        compileWszBytes(zipSync({ [name]: strToU8("unrelated notes") }), source),
      ).rejects.toThrow(/Winamp|bitmap/i);
    },
  );

  it("rejects a bitmap that cannot supply even one usable Winamp sprite", async () => {
    const bitmap = new Uint8Array(58);
    const view = new DataView(bitmap.buffer);
    bitmap.set([0x42, 0x4d]);
    view.setUint32(2, 58, true);
    view.setUint32(10, 54, true);
    view.setUint32(14, 40, true);
    view.setInt32(18, 1, true);
    view.setInt32(22, 1, true);
    view.setUint16(26, 1, true);
    view.setUint16(28, 24, true);
    await expect(compileWszBytes(zipSync({ "main.bmp": bitmap }), source)).rejects.toThrow(
      /Winamp/,
    );
  });

  it("rejects out-of-range palette values that would otherwise synthesize a default theme", async () => {
    const bytes = zipSync({ "viscolor.txt": strToU8("300,400,500\n900,800,700") });
    await expect(compileWszBytes(bytes, source)).rejects.toThrow(/Winamp/);
  });

  it("accepts a real palette-only skin", async () => {
    const skin = await compileWszBytes(
      zipSync({ "WINAMP/pledit.txt": strToU8("[Text]\nNormal=#00ffff\nNormalBG=#000000") }),
      source,
    );
    expect(skin.pledit.normal).toBe("#00ffff");
  });

  it("limits uncompressed resources before decoding", async () => {
    const zip = zipSync({ "main.bmp": new Uint8Array(10 * 1024 * 1024) });
    await expect(compileWszBytes(zip, source)).rejects.toThrow(/size|limit/i);
  });

  it("rejects unbounded image dimensions before a browser tries to rasterize", async () => {
    const bitmap = new Uint8Array(64);
    const data = new DataView(bitmap.buffer);
    bitmap.set([0x42, 0x4d]);
    data.setUint32(10, 54, true);
    data.setUint32(14, 40, true);
    data.setInt32(18, 12000, true);
    data.setInt32(22, 12000, true);
    await expect(compileWszBytes(zipSync({ "main.bmp": bitmap }), source)).rejects.toThrow(
      /dimensions|size|limit/i,
    );
  });
});

describe("single title strip", () => {
  it.each([
    ["super-mario-gb", 76, 40],
    ["microchip-2", 14, 8],
    ["bvamp-se", 14, 7],
    ["pip-boy-2000", 14, 10],
    ["deus-ex-amp", 14, 4],
    ["zelda-amp-3", 76, 40],
  ] as const)("recognizes local uploads by bytes, not filename: %s", async (id, y, height) => {
    const { sprites } = await compileWszBytes(readFileSync(`public/skins/${id}.wsz`), source);
    expect(sprites.titlebarDetail).toEqual({ y, height });
  });

  it("uses only the complete title strip when an archive has no reviewed crop", async () => {
    const { sprites } = await compileWszBytes(readFileSync("public/skins/winamp-base-291.wsz"), {
      ...source,
      name: "super-mario-gb.wsz",
    });
    expect(sprites.titlebarDetail).toBeUndefined();
  });

  it("keeps each Ubuntu Winamp artwork override separate", async () => {
    const bytes = readFileSync("public/skins/winamp-base-291.wsz");
    for (const [md5, y, height] of [
      ["f1dbdeec6110d8021c8b8ec47c00c3cb", 76, 40],
      ["2b1adc679f78a9c7749df7062d14552c", 69, 45],
    ] as const) {
      const { sprites } = await compileWszBytes(bytes, {
        kind: "museum",
        name: "test",
        md5,
        url: "",
        screenshotUrl: "",
      });
      expect(sprites.titlebarDetail).toEqual({ y, height });
    }
  });
});

describe("effect display values", () => {
  it("uses the same marker frequencies, aliases and Nyquist cap as the live filters", () => {
    expect(scopeMarkerHz("eq3", {}, 48000)).toBe(1800);
    expect(scopeMarkerHz("eq3", { freq: 1240 }, 48000)).toBe(1240);
    expect(scopeMarkerHz("lowpass", { tone: 10000 }, 16000)).toBe(7200);
    expect(scopeMarkerHz("highpass", { hpfFreq: 90 }, 48000)).toBe(90);
    expect(scopeMarkerHz("notch", {}, 48000)).toBe(60);
  });
  it("honors drive defaults and suppresses visual crackle at a dry mix", () => {
    expect(scopeDriveSettings("lofi", {})).toMatchObject({ drive: 0.58, crackle: true });
    expect(scopeDriveSettings("saturator", {})).toMatchObject({ drive: 0.5, crackle: false });
    expect(scopeDriveSettings("lofi", { mix: 0 }).crackle).toBe(false);
    expect(scopeDriveSettings("lofi", { lofiCrackle: false }).crackle).toBe(false);
  });
});
