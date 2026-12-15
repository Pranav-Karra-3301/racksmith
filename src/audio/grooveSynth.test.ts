import { describe, expect, it, vi } from "vitest";
import type { CompiledGrooveSpec } from "./grooveConstants";
import { parseChordToFreqs, scheduleGrooveDrums, synthesizeGrooveChannels } from "./grooveSynth";
import * as samples from "./sampleBank";

const sampleRate = 12000;
const base: CompiledGrooveSpec = {
  signature: "test",
  title: "Test",
  bpm: 120,
  meter: "4/4",
  instrument: "piano",
  drumStyle: "none",
  melody: "",
  bass: "",
  chords: ".,.,.,.",
  swing: 0,
  performance: "faithful",
};

function render(changes: Partial<CompiledGrooveSpec>) {
  return synthesizeGrooveChannels(sampleRate, { ...base, ...changes })[0];
}

function audible(audio: Float32Array, from = 0, to = audio.length / sampleRate) {
  return audio.subarray(from * sampleRate, to * sampleRate).some((x) => Math.abs(x) > 0.0001);
}

function sameAudio(a: Float32Array, b: Float32Array) {
  return a.length === b.length && a.every((sample, i) => sample === b[i]);
}

describe("groove score playback", () => {
  it("keeps all 29 bars at 116 BPM", () => {
    expect(render({ bpm: 116, chords: Array(29).fill(".").join(",") }).length).toBe(
      60 * sampleRate,
    );
  });

  it.each([
    ["3/4", 6],
    ["6/8", 4],
  ] as const)("times four bars in %s", (meter, seconds) => {
    expect(render({ meter }).length).toBe(seconds * sampleRate);
  });

  it("places a written sixteenth inside its bar", () => {
    const bar = Array(16).fill(".");
    bar[1] = "E5";
    const lead = render({ melody: Array(4).fill(bar.join(",")).join(" "), leadSteps: 16 });
    expect(lead.length).toBe(8 * sampleRate);
    expect(audible(lead, 0, 0.12)).toBe(false);
    expect(audible(lead, 0.125, 0.22)).toBe(true);
  });

  it("leaves an empty score silent", () => {
    expect(audible(render({ chords: "" }))).toBe(false);
  });

  it("leaves hook bars without harmony or bass until the written entrance", () => {
    const backing = render({
      chords: ".,.,G,C",
      bass: ". . G2 C2",
      bassSteps: 1,
      drumPattern: ".",
    });
    expect(audible(backing, 0, 4)).toBe(false);
    expect(audible(backing, 4, 4.2)).toBe(true);
  });

  it("does not substitute major chords for malformed symbols", () => {
    expect(parseChordToFreqs("C->G")).toEqual([]);
    expect(parseChordToFreqs("D/no")).toEqual([]);
    expect(parseChordToFreqs("CM7")).toEqual(parseChordToFreqs("Cmaj7"));
    expect(parseChordToFreqs("Bm7b5/F")).toHaveLength(5);
  });

  it("does not replay missing bars unless a loop was requested", () => {
    const part = { melody: "C5,.,.,.", leadSteps: 4 };
    const once = render(part);
    expect(audible(once, 0, 0.5)).toBe(true);
    expect(audible(once, 4, 8)).toBe(false);
    expect(audible(render({ ...part, performance: "loop" }), 4, 8)).toBe(true);
  });

  it("renders a literal loop with the same voicing, pitch and attacks as the written hook", () => {
    const hook = {
      instrument: "brass",
      harmonyInstrument: "distguitar",
      bassStyle: "trap",
      chords: "Am7",
      bass: "A2,~,.,.",
      melody: "A4!,.,C5?,E5",
      drumStyle: "rock",
      drumPattern: "K.h.S.h.K.h.S.h.",
      swing: 0.24,
    } as const;
    expect(sameAudio(render(hook), render({ ...hook, performance: "loop" }))).toBe(true);
  });

  it.each(["bass", "melody"] as const)("ends a tied %s at the following rest", (lane) => {
    const sustained = [lane === "bass" ? "A2" : "A4", ...Array(15).fill("~")].join(",");
    const audio = render({
      instrument: "chiptune",
      bassStyle: "trap",
      leadSteps: 16,
      bassSteps: 16,
      chords: ".,.",
      [lane]: `${sustained} .`,
    });
    expect(audible(audio, 1.9, 1.99)).toBe(true);
    expect(audible(audio, 2.06, 2.08)).toBe(false);
  });

  it("repeats an explicit drum pattern in whole bars, including its rests", () => {
    const drums = render({ drumPattern: "....K........... ................", drumStyle: "rock" });
    expect(audible(drums, 0, 0.49)).toBe(false);
    expect(audible(drums, 0.5, 0.6)).toBe(true);
    expect(audible(drums, 2, 4)).toBe(false);
    expect(audible(drums, 4.5, 4.6)).toBe(true);
  });

  it("keeps the performance stable on rename", () => {
    const spec = { melody: "D5,.,C5,.", drumStyle: "trap", performance: "variation" } as const;
    expect(
      sameAudio(render(spec), render({ ...spec, title: "Renamed", signature: "changed" })),
    ).toBe(true);
  });

  it("changes only the drum performance when a variation seed is changed", () => {
    const song = {
      melody: "D5,.,C5,.",
      chords: "Dm,G,C,A7",
      instrument: "guitar",
      performance: "variation",
    } as const;
    expect(sameAudio(render(song), render({ ...song, variation: 2, signature: "v2" }))).toBe(true);
    const beat = { ...song, drumStyle: "disco" } as const;
    expect(sameAudio(render(beat), render({ ...beat, variation: 2 }))).toBe(false);
  });

  it("honors the selected harmony instrument and preserves a minor third on distorted guitar", () => {
    const major = { chords: "C", harmonyInstrument: "distguitar" } as const;
    expect(sameAudio(render(major), render({ chords: "C" }))).toBe(false);
    expect(sameAudio(render(major), render({ ...major, chords: "Cm" }))).toBe(false);
    expect(sameAudio(render(major), render({ ...major, instrument: "brass" }))).toBe(true);
    expect(sameAudio(render(major), render({ ...major, instrument: "chiptune" }))).toBe(true);
  });

  it("plays a written A2 over a trap bass sound without folding to A1 in faithful mode", () => {
    const bass = { bass: "A2", bassSteps: 1, chords: "." };
    const audio = render({ ...bass, bassStyle: "trap" });
    expect(sameAudio(audio, render(bass))).toBe(false);
    function strength(frequency: number) {
      let re = 0;
      let im = 0;
      for (let n = sampleRate / 4; n < (sampleRate * 3) / 4; n++) {
        const phase = (2 * Math.PI * n * frequency) / sampleRate;
        re += (audio[n] ?? 0) * Math.cos(phase);
        im += (audio[n] ?? 0) * Math.sin(phase);
      }
      return Math.hypot(re, im);
    }
    expect(strength(110)).toBeGreaterThan(strength(55) * 5);
  });
});

describe("groove drum arrangements", () => {
  it("always synthesizes chiptune drums even if a kit was cached earlier", () => {
    const read = vi.spyOn(samples, "getDrumSample");
    try {
      expect(audible(render({ drumStyle: "chiptune", chords: "." }))).toBe(true);
      expect(read).not.toHaveBeenCalled();
      render({ drumStyle: "rock", chords: "." });
      expect(read).toHaveBeenCalled();
    } finally {
      read.mockRestore();
    }
  });

  it("preserves a faithful performance through a score with the default seed", () => {
    const song = { ...base, drumStyle: "rock" } as const;
    expect(scheduleGrooveDrums({ ...song, variation: 0 })).toEqual(scheduleGrooveDrums(song));
    expect(scheduleGrooveDrums({ ...song, variation: 1 })).not.toEqual(scheduleGrooveDrums(song));
  });

  it("renders only the written hits with simultaneous closed hats", () => {
    const drums = scheduleGrooveDrums({
      ...base,
      drumStyle: "rock",
      chords: ".",
      drumPattern: "K...S...o..c.r..",
    });
    expect(drums.map(({ kind, t }) => [kind, t])).toEqual([
      ["kick", 0],
      ["hat", 0],
      ["snare", 0.5],
      ["hat", 0.5],
      ["openhat", 1],
      ["clap", 1.375],
      ["ride", 1.625],
    ]);
    expect(scheduleGrooveDrums({ ...base, drumStyle: "rock", drumPattern: "." })).toEqual([]);
  });

  it("distinguishes a waltz pulse from compound meter", () => {
    const groove = { ...base, drumStyle: "rock", chords: "." } as const;
    for (const meter of ["3/4", "6/8"] as const) {
      const drums = scheduleGrooveDrums({ ...groove, meter });
      const snares = drums.filter((d) => d.kind === "snare").map((d) => d.t);
      expect(snares).toEqual(meter === "3/4" ? [0.5, 1] : [0.5]);
      expect(drums.every((d) => d.t >= 0 && d.t < (meter === "3/4" ? 1.5 : 1))).toBe(true);
    }
  });

  it("adds phrase pickups and dynamic contrast in variation mode only", () => {
    const song = { ...base, drumStyle: "boom-bap", chords: Array(12).fill(".").join(",") } as const;
    const steady = scheduleGrooveDrums(song);
    const varied = scheduleGrooveDrums({ ...song, performance: "variation" });
    const pickups = (drums: typeof steady) => drums.filter((d) => d.t > 7.8 && d.t < 7.97);
    expect(pickups(steady)).toHaveLength(0);
    expect(pickups(varied).length).toBeGreaterThan(0);
    expect(steady.filter((d) => d.kind === "crash")).toHaveLength(0);
    const first = varied.find((d) => d.kind === "kick")?.amp;
    const next = varied.find((d) => d.kind === "kick" && Math.abs(d.t - 8) < 0.01)?.amp;
    expect(first).not.toBe(next);
    const renamed = scheduleGrooveDrums({
      ...song,
      performance: "variation",
      melody: "G5",
      signature: "edited",
    });
    expect(renamed).toEqual(varied);
  });
});

it("leaves the sampled sixteenth-note shaker below the quarter-note kick", () => {
  // Equal source levels isolate the differences applied by the mixer.
  const data = Float32Array.from(
    { length: sampleRate * 0.06 },
    (_, i) => Math.sin((i * 2 * Math.PI * 330) / sampleRate) * 0.3,
  );
  const read = vi.spyOn(samples, "getDrumSample").mockReturnValue({ data, sampleRate });
  try {
    const pcm = render({
      drumStyle: "disco",
      drumPattern: "k.......t.......",
      chords: ".",
      performance: "faithful",
    });
    function rms(at: number) {
      const a = pcm.slice(Math.round(at * sampleRate), Math.round((at + 0.035) * sampleRate));
      return Math.sqrt(a.reduce((x, v) => x + v * v, 0) / a.length);
    }
    expect(rms(0)).toBeGreaterThan(0.015);
    expect(rms(1) / rms(0)).toBeGreaterThan(0.05);
    expect(rms(1) / rms(0)).toBeLessThan(0.22);
  } finally {
    read.mockRestore();
  }
});
