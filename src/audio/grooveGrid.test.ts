import { describe, expect, it } from "vitest";
import { buildGrooveGrid, grooveTiming } from "./grooveGrid";

const score = { bpm: 120, chords: "A,B,C,D", melody: "", bass: "" };

describe("groove grid", () => {
  it("computes the time limit with whole beats before dividing", () => {
    expect(grooveTiming(116).maxBars).toBe(29);
    expect(grooveTiming(120, "3/4")).toMatchObject({
      beatsPerBar: 3,
      barSec: 1.5,
      maxBars: 40,
      eighthsPerBar: 6,
      sixteenthsPerBar: 12,
    });
    expect(grooveTiming(120, "6/8")).toMatchObject({
      beatsPerBar: 2,
      barSec: 1,
      maxBars: 60,
      eighthsPerBar: 6,
      sixteenthsPerBar: 12,
    });
  });

  it("keeps the following bar on the downbeat after short or long written bars", () => {
    const grid = buildGrooveGrid({ ...score, melody: "A4,.,. B4,.,.,.,. C4,.,.,. D4,.,.,." });
    expect(grid.leadSteps).toBe(4);
    expect(grid.melodyTokens.join(",")).toBe("A4,.,.,.,B4,.,.,.,C4,.,.,.,D4,.,.,.");
    expect(grid.issues).toHaveLength(2);
  });

  it("recognizes sixteenth-note bars and leaves rests between attacks", () => {
    const full = Array(16).fill("C4").join(",");
    const grid = buildGrooveGrid({ ...score, melody: [full, ".", full, full].join(" ") });
    expect(grid.leadSteps).toBe(16);
    expect(grid.bars).toBe(4);
    expect(grid.melodyTokens.slice(16, 32)).toEqual(Array(16).fill("."));
    expect(grid.issues).toEqual([]);
  });

  it("preserves legacy comma grids with spaces and single bass notes per bar", () => {
    const grid = buildGrooveGrid({
      ...score,
      melody: Array(16).fill("E5").join(", "),
      bass: "A1,B1,C2,D2",
    });
    expect(grid).toMatchObject({ leadSteps: 4, bassSteps: 1, bars: 4, issues: [] });
  });

  it("keeps a single 16th-note bar intact in a one-bar modern score", () => {
    const clip = { ...score, melody: Array(16).fill("G5").join(","), chords: "G" };
    expect(buildGrooveGrid({ ...clip, performance: "faithful" })).toMatchObject({
      leadSteps: 16,
      bars: 1,
      durationSec: 2,
    });
    expect(buildGrooveGrid(clip)).toMatchObject({ leadSteps: 4, bars: 4 });
  });

  it("keeps the last note of an incomplete legacy eighth-note line", () => {
    const grid = buildGrooveGrid({ ...score, melody: [...Array(23).fill("."), "E4"].join(",") });
    expect(grid.melodyTokens[23]).toBe("E4");
  });

  it("does not double the speed of a 16-bar bass part with one extra slot", () => {
    const grid = buildGrooveGrid({
      ...score,
      chords: Array(16).fill("C").join(","),
      bass: Array(65).fill("C2").join(","),
    });
    expect(grid).toMatchObject({ bassSteps: 4, bars: 16 });
    expect(grid.bassTokens).toHaveLength(64);
    expect(grid.issues).toHaveLength(1);
  });

  it("respects explicit steps before applying the 60 second limit", () => {
    const grid = buildGrooveGrid({
      ...score,
      leadSteps: 16,
      melody: Array(32 * 16)
        .fill("E5")
        .join(","),
    });
    expect(grid).toMatchObject({ leadSteps: 16, bars: 30, intendedBars: 32, durationSec: 60 });
    expect(grid.melodyTokens).toHaveLength(30 * 16);
  });

  it("keeps short lanes silent except for explicit whole-bar loops", () => {
    const partial = {
      ...score,
      chords: "C,,G",
      melody: "C4,.,D4",
      leadSteps: 4,
      bass: "A1 B1 C2 D2",
      bassSteps: 1,
    };
    expect(buildGrooveGrid(partial).melodyTokens.slice(3)).toEqual(Array(13).fill("."));
    const loop = buildGrooveGrid({ ...partial, performance: "loop" });
    expect(loop.melodyTokens.slice(0, 8)).toEqual(["C4", ".", "D4", ".", "C4", ".", "D4", "."]);
    expect(loop.chordSymbols).toEqual(["C", ".", "G", "C"]);
  });

  it("repeats drum bars in all modes and keeps invalid hits in their own slots", () => {
    const grid = buildGrooveGrid({
      ...score,
      meter: "6/8",
      performance: "faithful",
      drumPattern: "K.?..s...... .",
    });
    expect(grid.drumBars).toEqual(["K....s......", "............", "K....s......", "............"]);
    expect(grid.issues).toHaveLength(1);
  });
});

it("keeps slow compound-meter songs in dotted beats without speeding them up", () => {
  expect(grooveTiming(53, "6/8")).toMatchObject({
    bpm: 53,
    beatsPerBar: 2,
    maxBars: 26,
    barSec: 120 / 53,
  });
  expect(grooveTiming(40, "4/4")).toMatchObject({ bpm: 40, barSec: 6, maxBars: 10 });
});
