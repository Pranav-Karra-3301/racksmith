import { createParser } from "@openuidev/lang-core";
import { expect, it } from "vitest";
import { getRackLibrarySpec } from "../lib/rack-schema";
import { compileRackGraph } from "./graphCompiler";
import { grooveStatement, signScore } from "./grooveScore";
import { synthesizeGrooveChannels } from "./grooveSynth";

const source = signScore({
  title: "Test band",
  bpm: 110,
  meter: "4/4",
  instrument: "piano",
  harmonyInstrument: "organ",
  drumStyle: "rock",
  chords: "Am",
  melody: "E4,~,A4,~",
  bass: "C2,C2,A2,G2",
  swing: 0,
  performance: "faithful",
  leadSteps: 4,
  bassSteps: 4,
  variation: 0,
  bassStyle: "funk",
});
const muted = { leadDb: -60, bassDb: -60, harmonyDb: -60, drumsDb: -60 };
it("preserves separate mix levels and the requested bass instrument", () => {
  const { schema } = getRackLibrarySpec();
  if (!schema) throw Error("schema");
  const parsed = createParser(schema, "Rack").parse(
    'root = Rack("a","b","x",[],[],groove)\n' +
      grooveStatement({ ...source, ...muted, bassInstrument: "rhodes" }),
  );
  expect(compileRackGraph(parsed, {}).source).toMatchObject({ ...muted, bassInstrument: "rhodes" });
});
it("mutes all four parts, including their reverb sends, and solos each separately", () => {
  const render = (mix: Partial<typeof muted>) =>
    synthesizeGrooveChannels(12000, signScore({ ...source, ...muted, ...mix }))[0].some(
      (s) => Math.abs(s) > 0.001,
    );
  expect(render({})).toBe(false);
  for (const part of Object.keys(muted)) expect(render({ [part]: 0 })).toBe(true);
});
it("changes the actual bass notes' voice when an alternate piano part is requested", () => {
  const render = (bassInstrument: "auto" | "piano") =>
    synthesizeGrooveChannels(
      12000,
      signScore({ ...source, ...muted, bassDb: 0, bassInstrument }),
    )[0];
  const normal = render("auto");
  expect(render("piano").some((s, i) => s !== normal[i])).toBe(true);
});

it("matches a quarter-tone-sharp recording in the lead, bass and chords without retuning the drums", () => {
  const rate = 12000;
  const render = (cents: number, field: keyof typeof muted) => {
    const g = signScore({
      ...source,
      ...muted,
      melody: "A4,~,~,~",
      bass: "A2,~,~,~",
      instrument: "piano",
      chords: "Am",
      [field]: 0,
      tuningCents: cents,
    });
    return synthesizeGrooveChannels(rate, g)[0];
  };
  const power = (data: Float32Array, freq: number) => {
    let r = 0,
      i = 0;
    for (let k = rate * 0.06; k < rate * 0.94; k++) {
      const p = (2 * Math.PI * k * freq) / rate;
      r += (data[k] ?? 0) * Math.cos(p);
      i += (data[k] ?? 0) * Math.sin(p);
    }
    return Math.hypot(r, i);
  };
  for (const [part, hz] of [
    ["leadDb", 440],
    ["bassDb", 110],
  ] as const) {
    const sharp = render(50, part),
      normal = render(0, part);
    expect(sharp.length).toEqual(normal.length);
    expect(power(sharp, hz * 2 ** (50 / 1200))).toBeGreaterThan(power(sharp, hz) * 2);
    expect(power(normal, hz)).toBeGreaterThan(power(normal, hz * 2 ** (50 / 1200)) * 2);
  }
  const tuned = render(50, "harmonyDb");
  expect(render(0, "harmonyDb").some((v, i) => v !== tuned[i])).toBe(true);
  expect(render(0, "drumsDb")).toEqual(render(50, "drumsDb"));
});
