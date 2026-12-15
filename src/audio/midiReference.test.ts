import { describe, expect, it } from "vitest";
import { buildGrooveGrid } from "./grooveGrid";
import { importMidiReference, inspectMidiReference } from "./midiReference";

const ascii = (s: string) => [...new TextEncoder().encode(s)];
const name = (s: string) => [0, 255, 3, ascii(s).length, ...ascii(s)];
const meter = (n: number, exponent: number) => [0, 255, 88, 4, n, exponent, 24, 8];
const end = (delta = 0) => [...vlq(delta), 255, 47, 0];
function vlq(n: number) {
  const result = [n & 127];
  for (let x = n >> 7; x; x >>= 7) result.unshift((x & 127) | 128);
  return result;
}
function midi(...tracks: number[][]) {
  const chunks = tracks.flatMap((t) => [
    ...ascii("MTrk"),
    0,
    0,
    t.length >> 8,
    t.length & 255,
    ...t,
  ]);
  return new Uint8Array([
    ...ascii("MThd"),
    0,
    0,
    0,
    6,
    0,
    tracks.length > 1 ? 1 : 0,
    0,
    tracks.length,
    0,
    96,
    ...chunks,
  ]).buffer;
}
const song = midi(
  [...name("June"), ...meter(4, 2), 0, 255, 81, 3, 7, 161, 32, ...end(768)],
  [
    ...name("Keys"),
    0,
    192,
    4,
    0,
    144,
    60,
    90,
    0,
    64,
    80,
    96,
    60,
    0,
    0,
    64,
    0,
    ...vlq(240),
    67,
    110,
    96,
    67,
    0,
    ...end(),
  ],
  [...name("Bass"), 0, 145, 36, 85, ...vlq(384), 129, 36, 0, ...end()],
  [...name("Kit"), 0, 153, 36, 96, 0, 42, 90, 96, 38, 88, 0, 42, 76, ...end(288)],
);

describe("local MIDI references", () => {
  it.each([
    [24, "pluck"],
    [25, "pluck"],
    [27, "guitar"],
    [30, "distguitar"],
    [72, "flute"],
    [73, "flute"],
  ] as const)("maps melodic GM program %i to %s", (program, expected) => {
    const file = midi([0, 192, program, 0, 144, 72, 90, 96, 128, 72, 0, ...end(288)]);
    expect(importMidiReference(file).score.instrument).toBe(expected);
  });
  it("recognizes sustained major, inverted and minor seventh chords without doubling them on the lead", () => {
    const stack = (pitches: number[], duration: number) => [
      ...pitches.flatMap((p) => [0, 144, p, 84]),
      ...pitches.flatMap((p, i) => [...vlq(i ? 0 : duration), 128, p, 0]),
    ];
    const file = midi([
      ...stack([60, 64, 67], 384),
      ...stack([64, 67, 72], 384),
      ...stack([57, 60, 64, 67], 384),
      ...end(),
    ]);
    const { score } = importMidiReference(file);
    expect(score.chords).toBe("C,C/E,Am7");
    expect(score.melody).toBe("");
    expect(score.bass).toBe("");
    const short = importMidiReference(midi([...stack([60, 64, 67], 96), ...end(288)]));
    expect(short.score.chords).toBe(".");
    expect(short.score.melody.split(",").slice(0, 5)).toEqual(["C4+E4+G4", "~", "~", "~", "."]);
  });

  it("keeps lead rests, bass and a separate harmony track, and warns when dropping another voice", () => {
    const file = midi(
      [96, 144, 79, 80, 96, 128, 79, 0, ...end(192)],
      [0, 144, 36, 80, ...vlq(384), 128, 36, 0, ...end()],
      [
        0,
        192,
        48,
        0,
        144,
        60,
        80,
        0,
        64,
        80,
        0,
        67,
        80,
        ...vlq(384),
        128,
        60,
        0,
        0,
        64,
        0,
        0,
        67,
        0,
        ...end(),
      ],
      [0, 144, 54, 80, 96, 128, 54, 0, ...end()],
    );
    const { score, warnings } = importMidiReference(file);
    expect(score.harmonyInstrument).toBe("strings");
    expect(score.chords).toBe("C");
    expect(score.bass.startsWith("C2,")).toBe(true);
    expect(score.melody.split(",").slice(0, 5)).toEqual([".", ".", ".", ".", "G5"]);
    expect(warnings.join(" ")).toMatch(/omitted|dropped/i);
  });

  it("keeps the bass in its own lane when chords consume a separate keyboard part", () => {
    const file = midi(
      [0, 192, 33, 0, 144, 36, 80, ...vlq(384), 128, 36, 0, ...end()],
      [0, 144, 60, 80, 0, 64, 80, 0, 67, 80, ...vlq(384), 128, 60, 0, 0, 64, 0, 0, 67, 0, ...end()],
    );
    const { score } = importMidiReference(file);
    expect(score.chords).toBe("C");
    expect(score.melody).toBe("");
    expect(score.bass.startsWith("C2,")).toBe(true);
  });

  it("does not move a muted lead into an empty bass lane", () => {
    const file = midi([0, 144, 69, 92, 96, 128, 69, 0, 0, 153, 36, 80, ...end()]);
    const { score } = importMidiReference(file, { leadTrack: -1 });
    expect(score.melody).toBe("");
    expect(score.bass).toBe("");
    expect(score.drumPattern).toContain("k");
  });

  it("holds notes through the sustain pedal and reattacks a repeated pitch", () => {
    const file = midi([
      0,
      176,
      64,
      127,
      0,
      144,
      60,
      90,
      24,
      128,
      60,
      0,
      24,
      144,
      60,
      85,
      24,
      128,
      60,
      0,
      24,
      176,
      64,
      0,
      ...end(),
    ]);
    const { score } = importMidiReference(file);
    expect(score.melody.split(",").slice(0, 5)).toEqual(["C4", "~", "C4", "~", "."]);
  });

  it("reports timing, tempo and pitch changes and rejects excessive timelines", () => {
    const file = midi([
      0,
      255,
      81,
      3,
      3,
      208,
      144,
      0,
      144,
      12,
      80,
      0,
      64,
      80,
      17,
      64,
      0,
      7,
      12,
      0,
      ...end(),
    ]);
    const { score, warnings } = importMidiReference(file);
    expect(score.bpm).toBe(190);
    expect(warnings.join(" ")).toMatch(/tempo/i);
    expect(warnings.join(" ")).toMatch(/sixteenth/i);
    expect(warnings.join(" ")).toMatch(/pitch/i);
    expect(() => inspectMidiReference(midi([0, 144, 60, 80, ...end(0x0fffffff)]))).toThrow(/bars/i);
  });

  it("inspects tempo and selectable note tracks without including the conductor", () => {
    const info = inspectMidiReference(song);
    expect(info).toMatchObject({ name: "June", bpm: 120, meter: "4/4", bars: 2 });
    expect(info.tracks.map(({ name, noteCount, drums }) => [name, noteCount, drums])).toEqual([
      ["Keys", 3, false],
      ["Bass", 1, false],
      ["Kit", 4, true],
    ]);
  });

  it("uses running status, chords, accents, rests and simultaneous hats without adding harmony", () => {
    const { score } = importMidiReference(song);
    const grid = buildGrooveGrid(score);
    expect(score).toMatchObject({
      title: "June",
      bpm: 120,
      meter: "4/4",
      performance: "faithful",
      instrument: "rhodes",
      chords: ".,.",
      leadSteps: 16,
      bassSteps: 16,
    });
    expect(grid.issues).toEqual([]);
    expect(grid.melodyTokens.slice(0, 5)).toEqual(["C4+E4", "~", "~", "~", "."]);
    expect(grid.melodyTokens.slice(14, 19)).toEqual(["G4!", "~", "~", "~", "."]);
    expect(grid.bassTokens.slice(0, 17)).toEqual(["C2", ...Array(15).fill("~"), "."]);
    expect(grid.drumBars).toEqual(["K...S...........", "................"]);
  });

  it("starts on the selected bar even when a note began earlier", () => {
    const { score } = importMidiReference(song, { startBar: 1, bars: 1, title: "Hold" });
    expect(score.title).toBe("Hold");
    expect(buildGrooveGrid(score)).toMatchObject({ bars: 1, durationSec: 2 });
    expect(score.melody.split(",").slice(0, 3)).toEqual(["G4!", "~", "."]);
    expect(score.drumStyle).toBe("none");
  });

  it("separates the channels of a format-zero file and allows manual lead, bass and mute", () => {
    const file = midi([0, 144, 36, 90, 0, 145, 76, 90, 96, 128, 36, 0, 0, 129, 76, 0, ...end()]);
    const tracks = inspectMidiReference(file).tracks;
    expect(tracks).toHaveLength(2);
    const { score } = importMidiReference(file, {
      leadTrack: tracks[0]?.id,
      bassTrack: tracks[1]?.id,
    });
    expect(score.melody.startsWith("C2,")).toBe(true);
    expect(score.bass.startsWith("E5,")).toBe(true);
    expect(importMidiReference(file, { bassTrack: -1 }).score.bass).toBe("");
    expect(() => importMidiReference(file, { leadTrack: -1, bassTrack: -1 })).toThrow(/no notes/i);
    expect(() => importMidiReference(file, { leadTrack: 77 })).toThrow(/track/i);
  });

  it.each([
    [3, 2, "3/4", 120],
    [6, 3, "6/8", 80],
  ] as const)("converts %i over 2^%i to %s", (n, p, m, bpm) => {
    const file = midi([...meter(n, p), 0, 144, 69, 70, ...vlq(288), 128, 69, 0, ...end()]);
    expect(inspectMidiReference(file)).toMatchObject({ meter: m, bpm, bars: 1 });
    const { score } = importMidiReference(file);
    expect(buildGrooveGrid(score)).toMatchObject({ bars: 1, durationSec: 1.5, leadSteps: 12 });
  });

  it("uses the tempo at the selected bar and reports a whole-bar trim", () => {
    const file = midi([
      0,
      144,
      64,
      90,
      ...vlq(384),
      255,
      81,
      3,
      15,
      66,
      64,
      ...vlq(384 * 32),
      128,
      64,
      0,
      ...end(),
    ]);
    const { score, warnings } = importMidiReference(file, { startBar: 1 });
    expect(score.bpm).toBe(60);
    expect(buildGrooveGrid(score)).toMatchObject({ bars: 15, durationSec: 60 });
    expect(warnings.join(" ")).toMatch(/tempo/i);
    expect(warnings.join(" ")).toMatch(/60/);
  });

  it("keeps percussion only clips and maps ghost notes", () => {
    const file = midi([0, 153, 38, 28, 96, 49, 95, 96, 46, 95, ...end(192)]);
    expect(importMidiReference(file).score).toMatchObject({
      melody: "",
      bass: "",
      chords: ".",
      drumPattern: "g...x...o.......",
    });
  });

  it("rejects corrupt, excessive, unsupported and empty inputs in readable terms", () => {
    expect(() => inspectMidiReference(new ArrayBuffer(4 * 1024 * 1024 + 1))).toThrow(/4 MB|4 MiB/);
    expect(() => inspectMidiReference(new ArrayBuffer(4))).toThrow(/MIDI/i);
    expect(() => inspectMidiReference(song.slice(0, -1))).toThrow(/truncat|incomplete/i);
    expect(() => inspectMidiReference(midi([0, 61, 100, ...end()]))).toThrow(/status/i);
    expect(() => inspectMidiReference(midi([255, 255, 255, 255, 1, ...end()]))).toThrow(
      /length|delta/i,
    );
    expect(() => inspectMidiReference(midi(end()))).toThrow(/no notes/i);
    expect(() => inspectMidiReference(midi([...meter(5, 2), ...end()]))).toThrow(
      /meter|signature/i,
    );
    expect(() => inspectMidiReference(midi([...meter(4, 2), ...meter(3, 2), ...end()]))).toThrow(
      /meter|signature/i,
    );
    const smpte = song.slice(0);
    new Uint8Array(smpte)[12] = 255;
    expect(() => inspectMidiReference(smpte)).toThrow(/SMPTE/i);
    const fmt = song.slice(0);
    new Uint8Array(fmt)[9] = 2;
    expect(() => inspectMidiReference(fmt)).toThrow(/format/i);
    expect(() => importMidiReference(song, { startBar: 2 })).toThrow(/bar/i);
  });
});
