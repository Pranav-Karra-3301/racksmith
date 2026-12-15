import { createParser, mergeStatements } from "@openuidev/lang-core";
import { describe, expect, it } from "vitest";
import { compileRackGraph } from "../audio/graphCompiler";
import { buildGrooveGrid } from "../audio/grooveGrid";
import { scoreExcerpt } from "../audio/grooveScore";
import { classifyPromptMode } from "./prompt-mode";
import { resolveDemoOpenUIResponse } from "./rack-presets";
import { getRackLibrarySpec } from "./rack-schema";
import { validateProgram, validateProgramPatch } from "./validateProgram";

const { schema } = getRackLibrarySpec();
if (!schema) throw Error("schema");
const parser = createParser(schema, "Rack");
const build = (prompt: string) => resolveDemoOpenUIResponse({ mode: "build", prompt });
const base = build("Parcels disco funk").code;
function read(program: string) {
  const parsed = parser.parse(program);
  const graph = compileRackGraph(parsed, parsed.stateDeclarations);
  if (!graph.source) throw Error("no score");
  return { ...graph, source: graph.source, grid: buildGrooveGrid(graph.source) };
}
function change(prompt: string, rack = base) {
  const mode = classifyPromptMode(prompt, rack);
  if (mode === "build") throw Error(`expected a patch for ${prompt}`);
  const patch = resolveDemoOpenUIResponse({ prompt, currentProgram: rack, mode });
  expect(patch.unavailable).toBeUndefined();
  expect(patch.isEdit).toBe(true);
  const v = validateProgramPatch(rack, patch.code, mode);
  expect(v.ok, v.error).toBe(true);
  return read(mergeStatements(rack, patch.code));
}
describe("musical edits keep the active chain", () => {
  it.each([
    ["12-string guitar", "twelve"],
    ["twelve string acoustic guitar", "twelve"],
    ["acoustic guitar", "pluck"],
    ["clean electric guitar", "guitar"],
    ["distorted guitar", "distguitar"],
  ])("selects %s for both new and existing arrangements", (name, instrument) => {
    const original = build("Take On Me").code;
    const direct = read(build(`Take On Me on solo ${name}`).code).source;
    const edited = change(`switch to solo ${name}`, original).source;
    for (const spec of [direct, edited]) {
      expect(spec).toMatchObject({
        title: "Take On Me",
        instrument,
        bassInstrument: instrument,
        harmonyInstrument: instrument,
        melody: read(original).source.melody,
        drumStyle: "none",
      });
    }
  });
  it("retains the hook but varies the backing", () => {
    const a = read(base),
      b = change("less repetitive");
    expect(b.stages).toEqual(a.stages);
    expect(b.source.melody).toBe(a.source.melody);
    expect(b.source.bass.split(" ").slice(0, 4)).toEqual(a.source.bass.split(" ").slice(0, 4));
    expect(b.source.bass).not.toBe(a.source.bass);
    expect(b.source.variation).toBeGreaterThan(0);
  });
  it("inserts a different chorus rather than an effect", () => {
    const a = read(base),
      b = change("add a chorus after the verse");
    expect(b.grid.bars).toBe(a.grid.bars + 4);
    expect(b.stages).toEqual(a.stages);
    expect(b.source.melody.split(" ").slice(4, 8)).not.toEqual(
      a.source.melody.split(" ").slice(0, 4),
    );
  });
  it("lets the drummer change alone", () => {
    for (const start of [base, build("Billie Jean").code]) {
      const a = read(start).source,
        b = change("keep the hook but vary the drums", start).source;
      expect([b.bass, b.melody, b.chords, b.bassStyle, b.bpm, b.instrument]).toEqual([
        a.bass,
        a.melody,
        a.chords,
        a.bassStyle,
        a.bpm,
        a.instrument,
      ]);
      expect(b.variation).toBeGreaterThan(0);
      if (a.drumPattern) expect(b.drumPattern).not.toBe(a.drumPattern);
    }
  });
  it("locks other parts when changing bass", () => {
    const a = read(base).source,
      b = change("change the bassline").source;
    expect(b.bass).not.toBe(a.bass);
    expect([b.melody, b.chords, b.drumStyle, b.bpm, b.variation]).toEqual([
      a.melody,
      a.chords,
      a.drumStyle,
      a.bpm,
      a.variation,
    ]);
  });
  it("keeps the beat grid when changing tempo, voice or key", () => {
    const a = read(base).source,
      b = change("speed it up").source;
    expect(b.bpm).toBeGreaterThan(a.bpm);
    expect([b.melody, b.bass, b.chords]).toEqual([a.melody, a.bass, a.chords]);
    expect(change("switch to piano").source.instrument).toBe("piano");
    const transposed = change("transpose up 2 semitones", build("Billie Jean").code).source;
    expect(transposed.bass.startsWith("G#2,D#2,F#2")).toBe(true);
    expect(transposed.chords).toContain("A#m/G#");
    expect(read(build("Take On Me in G major").code).source.melody.startsWith("E5,E5,C5,A4")).toBe(
      true,
    );
  });
  it("mutes the drums including explicit hits", () => {
    const b = change("no drums", build("Billie Jean").code).source;
    expect(b.drumStyle).toBe("none");
    expect(b.drumPattern).toBeUndefined();
    expect(b.bassStyle).toBe("funk");
  });
  it("actually bypasses reverb, never adds a new hall", () => {
    const a = read(base),
      b = change("remove reverb");
    expect(a.source).toEqual(b.source);
    expect(b.stages.find((s) => s.stageType === "reverb")?.bypassed).toBe(true);
    expect(b.stages.length).toBe(a.stages.length);
    expect(
      resolveDemoOpenUIResponse({
        prompt: "remove reverb",
        mode: "edit",
        currentProgram: build("Billie Jean").code,
      }).unavailable,
    ).toBeTruthy();
  });
});
describe("local fallback", () => {
  it.each([
    "Parcels disco funk",
    "Tame Impala Currents",
    "a dreamy nu-disco groove",
    "overcooked music",
    "chill lo-fi beat",
    "8-bit chiptune",
    "an original synth pop song",
    "trap beat",
    "jazz piano in 3/4",
    "guitar ballad in 6/8",
  ])("develops a playable sketch for %s", (prompt) => {
    const res = build(prompt);
    expect(res.kind).toBe("sketch");
    const v = validateProgram(res.code, { requireMusic: true });
    expect(v.ok, v.error).toBe(true);
    const { grid } = read(res.code);
    expect(grid.bars).toBeGreaterThanOrEqual(12);
    expect(grid.issues).toEqual([]);
    if (prompt.includes("/")) expect(grid.meter).toBe(prompt.slice(-3));
  });
  it("respects timing and chooses an actual section", () => {
    expect(
      read(build("Create a 55 second original synth pop song at 120 BPM").code).grid.durationSec,
    ).toBe(56);
    expect(read(build("2 bar trap loop at 98 bpm").code).grid.bars).toBe(2);
    const verse = read(build("play the chorus of Take On Me").code);
    expect(verse.grid.bars).toBe(8);
    expect(verse.grid.chordSymbols[0]).toBe("A");
  });
  it.each([
    "Beyond These Clouds",
    "recreate Beyond These Clouds by Iron Hands",
    "Beyond These Clouds cover",
    "Beyond These Clouds played on piano at 87 BPM",
  ])("reports unavailable title %s without substituting a track", (prompt) => {
    expect(build(prompt).code).toBe("");
    expect(build(prompt).unavailable).toBeTruthy();
  });
});

describe("remembering the chosen song and section", () => {
  const song = build("Take On Me").code;
  it.each([
    "loop the chorus",
    "only the chorus",
    "repeat the chorus",
    "play the chorus",
    "give me just the chorus",
  ])("selects the actual chorus for %s", (text) => {
    expect(classifyPromptMode(text, song)).toBe("arrange");
    const b = change(text, song);
    expect(b.grid.chordSymbols).toEqual(["A", "E/G#", "F#m", "D", "A", "E/G#", "F#m", "D"]);
    expect(b.stages).toEqual(read(song).stages);
    expect(b.source.performance).toBe(/loop|repeat/.test(text) ? "loop" : "faithful");
    expect(b.source.title).toBe("Take On Me");
  });
  it("does not apply a chorus effect or return an unrelated passage for a missing section", () => {
    const billie = build("Billie Jean").code;
    const p = "loop the pre-chorus";
    expect(classifyPromptMode(p, billie)).toBe("arrange");
    expect(
      resolveDemoOpenUIResponse({ currentProgram: billie, mode: "arrange", prompt: p }).unavailable,
    ).toBeTruthy();
    expect(build("only the prechorus of Billie Jean").unavailable).toBeTruthy();
  });
  it("turns off repeat without cutting a full arrangement or introducing a new hook", () => {
    const a = read(song).source;
    const full = change("loop this whole song", song);
    expect(full.source.melody).toEqual(a.melody);
    for (const text of ["don't loop", "stop looping", "play once", "do not repeat", "no loop"]) {
      const plain = change(
        text,
        mergeStatements(
          song,
          resolveDemoOpenUIResponse({
            prompt: "loop this whole song",
            mode: "arrange",
            currentProgram: song,
          }).code,
        ),
      );
      expect(plain.source).toEqual(a);
    }
  });
  it("keeps a tempo amount separate from a transposition or target tempo", () => {
    const a = read(song).source;
    for (const [prompt, bpm] of [
      ["speed it up 10 BPM", 179],
      ["make it 10 BPM slower", 159],
      ["slow it down by 5 bpm", 164],
      ["speed it up to 180 BPM", 180],
    ] as const) {
      const b = change(prompt, song).source;
      expect(b.bpm, prompt).toBe(bpm);
      expect(b.melody, prompt).toBe(a.melody);
    }
  });
  it("changes instrument on a single part without changing notes or other voices", () => {
    const a = read(song).source;
    expect(change("make just the lead piano", song).source).toMatchObject({
      ...a,
      signature: expect.any(String),
      instrument: "piano",
    });
    expect(change("change the bass to synth", song).source).toMatchObject({
      ...a,
      signature: expect.any(String),
      bassInstrument: "synth",
    });
    expect(change("use flute for the melody", song).source).toMatchObject({
      ...a,
      signature: expect.any(String),
      instrument: "flute",
    });
  });
  it("holds a bass hook and retains the exact drum pattern when unmuted", () => {
    const billie = build("Billie Jean").code,
      a = read(billie).source;
    const varied = change("keep the hook and make it less repetitive", billie).source;
    expect(varied.bass).toBe(a.bass);
    expect(varied.drumPattern).not.toBe(a.drumPattern);
    const muted = mergeStatements(
      billie,
      resolveDemoOpenUIResponse({
        prompt: "mute the drums",
        currentProgram: billie,
        mode: "arrange",
      }).code,
    );
    expect(read(muted).source.drumsDb).toBe(-60);
    expect(change("restore the drums", muted).source).toEqual(a);
  });
  it("treats an explicit structural request independently of the instrument", () => {
    const a = read(build("Levitating Pre-Chorus section").code),
      b = read(build("Levitating chorus").code);
    expect(a.source.melody).not.toBe(b.source.melody);
    expect(read(build("Levitating prechorus").code).source).toEqual(a.source);
    const piano = build("Take On Me on piano at 87 bpm").code;
    const c = change("repeat the verse", piano);
    expect(c.source).toMatchObject({ bpm: 87, instrument: "piano", performance: "loop" });
    expect(c.grid.bars).toBe(4);
    expect(c.source.melody).toEqual(read(piano).source.melody.split(" ").slice(8, 12).join(" "));
  });
});

describe("performance directions", () => {
  const take = build("Take On Me").code;
  it("carries sustained notes across the cut when excerpting a reference", () => {
    const excerpt = scoreExcerpt(
      {
        ...read(take).source,
        melody: "C4,E4/G4+B4!,~,~ ~,~,D4,.",
        leadSteps: 4,
        bass: "E2>G2,~ ~,.",
        bassSteps: 2,
        chords: "C,G",
        drumPattern: undefined,
      },
      1,
      1,
    );
    expect(excerpt.melody).toBe("G4+B4!,~,D4,.");
    expect(excerpt.bass).toBe("G2,.");
  });
  it("distinguishes a synth riff from switching the entire song to synth", () => {
    expect(change("loop the synth riff", take).grid.bars).toBe(4);
    const flute = build("Mask Off played on piano").code;
    expect(change("repeat the flute hook", flute).source.instrument).toBe("piano");
  });
  it("keeps a post-chorus separate from a chorus", () => {
    expect(build("Take On Me post-chorus").unavailable).toBeTruthy();
    expect(
      resolveDemoOpenUIResponse({
        mode: "arrange",
        currentProgram: take,
        prompt: "play the postchorus",
      }).unavailable,
    ).toBeTruthy();
  });
  it("uses the chorus pedal only on an effects request", () => {
    const a = read(take);
    const b = read(build("Take On Me with chorus").code);
    expect(b.source).toEqual(a.source);
    expect(b.stages.some((s) => s.stageType === "chorus")).toBe(true);
    expect(read(build("Take On Me chorus").code).grid.bars).toBe(8);
  });
  it("respects a named transpose in the middle of the prompt", () => {
    const target = read(build("transpose Take On Me to E major").code).source;
    expect(target.chords.split(",").slice(0, 4)).toEqual(["F#m", "B", "E", "A"]);
  });
});

it("can return to concert pitch when playing along on a keyboard", () => {
  const album = build("Still D.R.E.").code;
  const a = read(album).source;
  expect(a.tuningCents).toBe(50);
  const normal = change("use standard tuning", album).source;
  expect(normal.tuningCents).toBe(0);
  expect(normal.melody).toBe(a.melody);
  expect(normal.bpm).toBe(a.bpm);
  expect(change("tune it down 20 cents", album).source).toMatchObject({
    tuningCents: 30,
    melody: a.melody,
  });
  const plain = read(build("Still D.R.E. at concert pitch").code).source;
  expect(plain.tuningCents).toBe(0);
});
it("aligns the bass entrances with each harmony in the Bad Romance chorus", () => {
  const grid = read(build("Bad Romance chorus").code).grid;
  for (const [i, chord] of grid.chordSymbols.entries()) {
    expect(grid.bassTokens[i * grid.bassSteps]?.[0]).toBe(chord[0]);
  }
});

it("can use a negative absolute pitch offset without accidentally transposing the notes", () => {
  const original = build("Billie Jean").code;
  expect(change("set tuning to -25 cents", original).source).toMatchObject({
    tuningCents: -25,
    melody: read(original).source.melody,
  });
});
it("follows the half-bar harmony changes of the second Bad Romance verse bar", () => {
  const verse = read(build("Bad Romance verse").code).grid;
  expect(verse.chordSymbols.slice(0, 4)).toEqual(["Am", "C@8:F", "Am", "C@8:G"]);
});
it("distinguishes the chant, the vocal chorus and its altered seventh on the repeat", () => {
  const chorus = read(build("Bad Romance chorus").code).grid;
  expect(chorus.melodyTokens.slice(1, 4)).toEqual(["A4", "A4", "A4"]);
  expect(chorus.melodyTokens[20]).toBe("G4");
  expect(chorus.melodyTokens[52]).toBe("G#4");
  const response = read(build("Bad Romance post-chorus").code).grid;
  expect(response.melodyTokens[0]).toBe("F4");
  expect(response.melodyTokens.slice(24, 28)).toEqual(["C4", "~", "~", "~"]);
});
it("keeps the opening bass and chorus changes independently selectable in Smooth Criminal", () => {
  const chorus = read(build("Smooth Criminal chorus").code).grid;
  expect(chorus.chordSymbols[0]).toBe("Am@8:G");
  expect(chorus.chordSymbols[1]).toBe("F@8:E7");
});
