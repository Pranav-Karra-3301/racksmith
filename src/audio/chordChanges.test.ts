import { describe, expect, it } from "vitest";
import { changeMeter, transposeScore } from "./arrangement";
import { buildGrooveGrid } from "./grooveGrid";
import { signScore } from "./grooveScore";
import { synthesizeGrooveChannels } from "./grooveSynth";
import { arrangeSong, findSong } from "./songCatalog";

const source = signScore({
  bpm: 120,
  drumStyle: "none",
  title: "Changes",
  instrument: "piano",
  meter: "4/4",
  performance: "faithful",
  melody: "",
  bass: "",
  swing: 0,
  chords: ".@14:Gbm9,Gm9@4:Eb/Bb@12:D7b9",
});
describe("within-bar changes", () => {
  it("places a passing chord on the final eighth without stretching it to a full bar", () => {
    const grid = buildGrooveGrid(source);
    expect(grid.chordEvents.map((e) => [e.bar, e.step, e.steps, e.symbol])).toEqual([
      [0, 0, 14, "."],
      [0, 14, 2, "Gbm9"],
      [1, 0, 4, "Gm9"],
      [1, 4, 8, "Eb/Bb"],
      [1, 12, 4, "D7b9"],
    ]);
    const left = synthesizeGrooveChannels(12000, source)[0];
    expect(left.subarray(0, 12000 * 1.74).every((s) => Math.abs(s) < 0.001)).toBe(true);
    expect(left.subarray(12000 * 1.75, 12000 * 2).some((s) => Math.abs(s) > 0.01)).toBe(true);
    expect(transposeScore(source, 2).chords).toBe(".@14:G#m9,Am9@4:F/C@12:E7b9");
    expect(buildGrooveGrid(changeMeter(source, "3/4")).issues).toEqual([]);
  });
  it.each(["A@14:B@12:C", "A@16:B", "A@0:B", "A@14:", "A@maybe:G"])(
    "rejects bad change times in %s",
    (chords) => {
      expect(buildGrooveGrid({ ...source, chords }).issues.length).toBeGreaterThan(0);
    },
  );
  it("places the featured guitar entry, piano octave and passing chord at their written times", () => {
    const grid = (name: string) => {
      const s = findSong(name);
      if (!s) throw Error(name);
      return buildGrooveGrid(arrangeSong(s));
    };
    expect(
      grid("Smells Like Teen Spirit")
        .bassTokens.slice(0, 32)
        .every((n) => n === "."),
    ).toBe(true);
    expect(grid("Bohemian Rhapsody").melodyTokens.slice(0, 16)).toContain("G5+G6");
    expect(grid("Copacabana").chordEvents[1]).toMatchObject({ bar: 0, step: 14, steps: 2 });
    const h = grid("Hotel California");
    expect(h.leadSteps).toBe(16);
    expect(h.melodyTokens[1]).toBe("~");
  });
});
