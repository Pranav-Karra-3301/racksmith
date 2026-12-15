import { describe, expect, it } from "vitest";
import { importClipReference, inspectClipReference } from "./clipReference";
import { buildGrooveGrid } from "./grooveGrid";
import { parseNoteToHz } from "./grooveNotation";

function clip(seconds: number, sampleRate = 16000, channels = 1) {
  const length = Math.round(sampleRate * seconds);
  const data = Array.from({ length: channels }, () => new Float32Array(length));
  return {
    numberOfChannels: channels,
    duration: length / sampleRate,
    sampleRate,
    length,
    getChannelData: (i: number) => data[i],
  } as AudioBuffer;
}

function tone(
  buffer: AudioBuffer,
  hz: number,
  start = 0,
  seconds = buffer.duration,
  gain = 0.3,
  channel = 0,
) {
  const data = buffer.getChannelData(channel);
  const from = Math.round(start * buffer.sampleRate);
  const end = Math.min(data.length, Math.round((start + seconds) * buffer.sampleRate));
  for (let i = from; i < end; i++) {
    data[i] = (data[i] ?? 0) + gain * Math.sin(((i - from) * 2 * Math.PI * hz) / buffer.sampleRate);
  }
}

function pulses(bpm: number, offset: number, rate: number) {
  const track = clip(offset + (60 / bpm) * 12, rate, 2);
  for (let i = 0; i < 12; i++) tone(track, 1100, offset + (i * 60) / bpm, 0.013, 0.55, 1);
  return track;
}

describe("editable reference beat grid", () => {
  it.each([
    [40, 0.15, 16000],
    [53, 0.05, 44100],
    [54, 0.21, 8000],
    [90, 0.79, 44100],
    [117, 0.137, 48000],
    [144, 0, 16000],
    [190, 0.11, 44100],
  ] as const)("recovers a %i BPM right-channel pulse, including its pickup", (bpm, offset, sr) => {
    const input = pulses(bpm, offset, sr);
    const estimate = inspectClipReference(input);
    expect(estimate.bpm).toBe(bpm);
    expect(estimate.offsetSec).toBeCloseTo(offset, 2);
    expect(estimate.durationSec).toBe(input.duration);
    expect(estimate.confidence).toBeGreaterThan(0.8);
    expect(estimate.confidence).toBeLessThanOrEqual(1);
  });

  it("keeps quieter subdivisions from doubling the beat", () => {
    const input = pulses(80, 0.19, 16000);
    for (let i = 0; i < 12; i++) tone(input, 1700, 0.19 + (i + 0.5) * 0.75, 0.008, 0.12, 1);
    expect(inspectClipReference(input).bpm).toBe(80);
  });

  it("warns when a steady tone has no beat and still recovers its pitch", () => {
    const input = clip(2, 44100);
    tone(input, 440);
    const estimate = inspectClipReference(input);
    expect(estimate).toMatchObject({ bpm: 120, offsetSec: 0, confidence: 0 });
    expect(estimate.warnings.join(" ")).toMatch(/beat|tempo/i);
    const { score } = importClipReference(input, estimate);
    expect(score.melody).toBe("A4,~,~,~,~,~,~,~");
    expect(score).toMatchObject({
      bass: "",
      chords: "",
      drumStyle: "none",
      performance: "faithful",
      meter: "4/4",
    });
  });

  it("rejects silence, and does not convert isolated clicks or noise to notes", () => {
    const input = clip(2);
    const options = { bpm: 120, offsetSec: 0 };
    expect(() => inspectClipReference(input)).toThrow(/silence|signal|quiet|audio/i);
    expect(() => importClipReference(input, options)).toThrow(/silence|signal|quiet|audio|pitch/i);
    expect(() => importClipReference(pulses(120, 0, 16000), options)).toThrow(/note|pitch/i);
    let state = 2026;
    input.getChannelData(0).forEach((_, i, array) => {
      state = (Math.imul(1664525, state) + 1013904223) | 0;
      array[i] = state / 2 ** 33;
    });
    expect(() => importClipReference(input, options)).toThrow(/note|pitch/i);
  });
});

describe("monophonic reference sketch", () => {
  it.each([8000, 44100, 48000])(
    "uses the edited downbeat and tempo for pitches, holds, rests and reattacks at %i Hz",
    (sr) => {
      const offset = 0.37;
      const input = clip(2.5 + offset, sr, 2);
      tone(input, 110, 0, 0.3);
      tone(input, 261.6256, offset, 0.625, 0.18, 0);
      tone(input, 261.6256, offset, 0.625, -0.18, 1);
      tone(input, 440, offset + 0.9375, 0.21, 0.26, 1);
      tone(input, 440, offset + 1.25, 0.225, 0.26, 1);
      tone(input, 369.9944, offset + 1.5625, 0.3125);
      tone(input, 329.6276, offset + 2.1875, 0.31);
      const { score } = importClipReference(input, {
        bpm: 96,
        offsetSec: offset,
        title: "My take",
      });
      expect(score.title).toBe("My take");
      expect(score.melody).toBe("C4,~,.,A4,A4,F#4,.,E4");
      const grid = buildGrooveGrid(score);
      expect(grid.issues).toEqual([]);
      expect(grid.bars).toBe(1);
      expect(grid.durationSec).toBeCloseTo(2.5);
      expect(
        grid.melodyTokens.filter((t) => /[A-G]/.test(t)).every((t) => !!parseNoteToHz(t)),
      ).toBe(true);
    },
  );

  it("follows the fundamental of a harmonic note and preserves silence in partial bars", () => {
    const input = clip(1, 48000);
    tone(input, 220, 0, 0.5, 0.16);
    tone(input, 440, 0, 0.5, 0.21);
    tone(input, 660, 0, 0.5, 0.06);
    const { score } = importClipReference(input, { bpm: 120, offsetSec: 0 });
    expect(score.melody).toBe("A3,~,.,.,.,.,.,.");
  });

  it("limits analysis to 30 seconds, and allows an excerpt late in a longer file", () => {
    const input = clip(45, 8000);
    tone(input, 220, 0, 30);
    tone(input, 392, 36, 4);
    const preview = inspectClipReference(input);
    expect(preview.durationSec).toBe(45);
    expect(preview.warnings.join(" ")).toContain("30");
    const full = importClipReference(input, { bpm: 120, offsetSec: 0, bars: 100 });
    expect(buildGrooveGrid(full.score).durationSec).toBe(30);
    expect(full.warnings.join(" ")).toContain("30");
    const excerpt = importClipReference(input, { bpm: 120, offsetSec: 36, bars: 1 });
    expect(excerpt.score.melody).toBe("G4,~,~,~,~,~,~,~");
    expect(excerpt.score.signature).not.toBe(full.score.signature);
  });

  it.each([
    { bpm: 0, offsetSec: 0 },
    { bpm: 191, offsetSec: 0 },
    { bpm: NaN, offsetSec: 0 },
    { bpm: 120, offsetSec: -1 },
    { bpm: 120, offsetSec: 2 },
    { bpm: 120, offsetSec: 0, bars: 0 },
  ])("rejects invalid manual grids %o", (options) => {
    const input = clip(2);
    tone(input, 440);
    expect(() => importClipReference(input, options)).toThrow(/tempo|bpm|beat|offset|bar/i);
  });
});

it.each([8000, 44100, 48000])("keeps a high register guide up through A6 at %i Hz", (sr) => {
  const input = clip(2, sr);
  const notes = ["D6", "D#6", "E6", "F6", "F#6", "G6", "G#6", "A6"];
  for (const [i, symbol] of notes.entries())
    tone(input, parseNoteToHz(symbol) ?? 0, i * 0.25, 0.25);
  const { score } = importClipReference(input, { bpm: 120, offsetSec: 0 });
  expect(score.melody).toBe(notes.join(","));
});

it("captures a short delayed note inside a slow grid cell", () => {
  const input = clip(2, 44100);
  tone(input, 392, 0.11, 0.105);
  const { score } = importClipReference(input, { bpm: 54, offsetSec: 0 });
  expect(score.melody).toBe("G4,.,.,.,.,.,.,.");
});

it("keeps a pitched last partial slot without adding a bar for a tiny encoder pad", () => {
  const input = clip(2.12, 16000);
  tone(input, 261.6256, 0, 0.22);
  tone(input, 440, 2, 0.12);
  const { score } = importClipReference(input, { bpm: 120, offsetSec: 0 });
  expect(score.melody).toBe("C4,.,.,.,.,.,.,. A4,.,.,.,.,.,.,.");
  const padded = clip(2.01, 16000);
  tone(padded, 261.6256, 0, 0.22);
  expect(buildGrooveGrid(importClipReference(padded, { bpm: 120, offsetSec: 0 }).score).bars).toBe(
    1,
  );
});
