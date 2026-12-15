/**
 * Offline regression sweep: bun scripts/check-songs.ts <output directory> [sample rate] [FluidR3 root]
 * No network calls. Optional root contains e.g. acoustic_grand_piano-mp3/C2.mp3.
 * With samples supplied, ffmpeg decodes the same files used by the browser loader.
 * RACKSMITH_SAVE_PCM=1 saves full and solo hook mixes for scripts/check-hooks.py.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { createParser } from "@openuidev/lang-core";
import { SONGS, arrangeSong } from "../src/audio/songCatalog";
import {
  grooveInstruments,
  preloadGrooveSamples,
  getDecodedInstrumentEntries,
  getLoadedDrumSampleCount,
} from "../src/audio/sampleBank";
import { getRackLibrarySpec } from "../src/lib/rack-schema";
import { resolveDemoOpenUIResponse } from "../src/lib/rack-presets";
import { validateProgram } from "../src/lib/validateProgram";
import { compileRackGraph } from "../src/audio/graphCompiler";
import { buildGrooveGrid } from "../src/audio/grooveGrid";
import { synthesizeGrooveChannels } from "../src/audio/grooveSynth";
import { signScore } from "../src/audio/grooveScore";
import landmarks from "./hook-checks.json";

const [out, rate, sampleRoot] = process.argv.slice(2);
assert(out, "Supply an output directory");
const sampleRate = Number(rate ?? 44100);
assert(sampleRate >= 12000 && sampleRate <= 96000);
mkdirSync(out, { recursive: true });
const parser = createParser(getRackLibrarySpec().schema, "Rack");
const scores = SONGS.map((song) => arrangeSong(song));
if (sampleRoot) {
  // Run the real priming, normalization, root selection and worker cache code.
  Object.defineProperty(globalThis, "document", { value: {} });
  globalThis.fetch = async (url) => {
    const asset = String(url);
    const path = asset.startsWith("/samples/")
      ? join("public", asset)
      : join(sampleRoot, ...asset.split("/").slice(-2));
    return new Response(readFileSync(path));
  };
  const decodeAudioData = async (input: ArrayBuffer) => {
    const bytes = execFileSync(
      "ffmpeg",
      [
        "-loglevel",
        "error",
        "-nostdin",
        "-i",
        "pipe:0",
        "-ac",
        "1",
        "-ar",
        String(sampleRate),
        "-f",
        "f32le",
        "pipe:1",
      ],
      { input: new Uint8Array(input), maxBuffer: 5e6 },
    );
    const data = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
    return { numberOfChannels: 1, length: data.length, sampleRate, getChannelData: () => data };
  };
  const instruments = [...new Set(scores.flatMap(grooveInstruments))];
  await preloadGrooveSamples({ decodeAudioData }, instruments, "rock");
  assert.equal(getLoadedDrumSampleCount(), 14);
  for (const instrument of instruments) {
    if (["arp", "synth", "saw", "pad", "chiptune", "bell"].includes(instrument)) continue;
    assert.equal(getDecodedInstrumentEntries(instrument)?.length, 8, instrument);
  }
}
const cases = [];
const hashes = new Set<string>();
for (const song of SONGS) {
  const before = performance.now();
  const prompts = [
    song.title,
    "recreate " + song.title,
    song.title + " cover",
    song.title + " played on piano at 87 BPM",
  ];
  const original = arrangeSong(song);
  for (const prompt of prompts) {
    const response = resolveDemoOpenUIResponse({ prompt, mode: "build" });
    const valid = validateProgram(response.code, { requireMusic: true });
    assert(valid.ok, prompt + " " + valid.error);
    const parsed = parser.parse(response.code);
    const spec = compileRackGraph(parsed, parsed.stateDeclarations).source;
    assert(spec, prompt);
    assert.equal(spec.title, song.title);
    assert.equal(
      spec.instrument,
      prompt.includes("87 BPM") ? "piano" : original.instrument,
      prompt,
    );
    assert.equal(spec.bpm, prompt.includes("87 BPM") ? 87 : original.bpm, prompt);
    if (!prompt.includes("87 BPM")) assert.equal(spec.signature, original.signature, prompt);
  }
  const g = buildGrooveGrid(original);
  assert.deepEqual(g.issues, []);
  const [left, right] = synthesizeGrooveChannels(sampleRate, original);
  assert(Math.abs(left.length - g.durationSec * sampleRate) <= 1 && left.length === right.length);
  const mono = new Float32Array(left.length);
  const bars = new Float64Array(g.bars);
  let energy = 0,
    peak = 0,
    opening = 0,
    stereo = 0;
  for (let i = 0; i < left.length; i++) {
    const l = left[i],
      r = right[i],
      a = (l * l + r * r) / 2;
    mono[i] = (l + r) / 2;
    peak = Math.max(peak, Math.abs(l), Math.abs(r));
    energy += a;
    stereo += (l - r) ** 2;
    if (i < 0.75 * sampleRate) opening += a;
    bars[Math.floor((i * g.bars) / left.length)] += a;
  }
  const db = (power: number) => +(10 * Math.log10(Math.max(1e-15, power))).toFixed(2);
  const dbfs = db(energy / left.length);
  assert(
    Number.isFinite(peak) && peak <= 1 && dbfs > -40 && db(opening / (sampleRate * 0.75)) > -50,
    song.title + " " + dbfs,
  );
  const hash = createHash("sha256")
    .update(new Uint8Array(mono.buffer, 0, sampleRate * 4 * 4))
    .digest("hex");
  assert(!hashes.has(hash), song.title + " duplicate opening");
  hashes.add(hash);
  const m = {
    id: song.id,
    title: original.title,
    artist: song.artist,
    hook: song.hook,
    key: song.key,
    bpm: g.bpm,
    sections: song.sections.map((s) => ({ name: s.name, bars: s.chords.length })),
    meter: g.meter,
    voices: grooveInstruments(original),
    bars: g.bars,
    barSec: g.barSec,
    seconds: g.durationSec,
    peak,
    dbfs,
    sideDb: db(stereo / left.length),
    firstBarDb: db((bars[0] * g.bars) / left.length),
    lastBarDb: db((bars[g.bars - 1] * g.bars) / left.length),
    hash,
    renderMs: Math.round(performance.now() - before),
  };
  cases.push(m);
  if (process.env.RACKSMITH_SAVE_PCM) {
    writeFileSync(join(out, song.id + ".f32"), new Uint8Array(mono.buffer));
    writeFileSync(
      join(out, song.id + ".json"),
      JSON.stringify({ ...original, signature: undefined }),
    );
    // Keep every bar and all original pitches. Only use the landmark file to
    // choose the solo part. Pitch and timing checks run on its actual PCM.
    const part = landmarks[song.id as keyof typeof landmarks]?.[0];
    assert(part === "bass" || part === "melody", "Missing hook part for " + song.id);
    const solo = signScore({
      ...original,
      drumsDb: -60,
      harmonyDb: -60,
      bassDb: part === "bass" ? original.bassDb : -60,
      leadDb: part === "melody" ? original.leadDb : -60,
    });
    const [soloL, soloR] = synthesizeGrooveChannels(sampleRate, solo);
    assert(soloL.length === mono.length && soloR.length === mono.length);
    for (let i = 0; i < mono.length; i++) mono[i] = (soloL[i] + soloR[i]) / 2;
    writeFileSync(join(out, song.id + ".hook.f32"), new Uint8Array(mono.buffer));
  }
  console.log(m.title, m.bpm, m.bars, m.dbfs, m.renderMs);
}
writeFileSync(
  join(out, "results.json"),
  JSON.stringify(
    { sampleRate, voices: sampleRoot ? "sampled" : "procedural", prompts: cases.length * 4, cases },
    null,
    2,
  ) + "\n",
);
console.log(cases.length, "renders", 4 * cases.length, "routes", hashes.size, "different openings");
