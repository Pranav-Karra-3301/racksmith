import { describe, expect, it } from "vitest";
import { grooveStatement, signScore } from "../audio/grooveScore";
import { SONGS } from "../audio/songCatalog";
import { catalogTake } from "../components/SongbookModel";
import { classifyPromptMode, shouldSearch } from "./prompt-mode";
import { resolveDemoOpenUIResponse, STARTER_PODCAST_PROGRAM } from "./rack-presets";
import { readProgramScore, withProgramScore } from "./score-edit";
import { validateProgram, validateProgramPatch } from "./validateProgram";

const build = (prompt: string) => resolveDemoOpenUIResponse({ prompt, mode: "build" });
describe("catalog and mixer integration", () => {
  it.each(SONGS)(
    "matches all of $title's named passages to the corresponding picker buttons",
    (song) => {
      for (const [section, item] of song.sections.entries()) {
        const prompt = `${song.title} ${item.name} section`;
        const result = build(prompt);
        expect(result.kind, `${prompt} ${result.unavailable}`).toBe("catalog");
        expect(validateProgram(result.code, { requireMusic: true }), prompt).toEqual({ ok: true });
        expect(
          readProgramScore(result.code)?.score.signature ===
            catalogTake(song, { section }).score.signature,
          prompt,
        ).toBe(true);
      }
    },
  );
  it.each(SONGS)("honors an explicit effect without swapping $title for a blank bus", (song) => {
    const basic = build(song.title),
      wet = build(`${song.title} with reverb and echo`);
    expect(wet.kind).toBe("catalog");
    expect(validateProgram(wet.code)).toEqual({ ok: true });
    expect(readProgramScore(wet.code)?.score).toEqual(readProgramScore(basic.code)?.score);
    expect(wet.code.match(/Module\([^\n]*, "reverb",/g)?.length).toBe(1);
    expect(wet.code.match(/Module\([^\n]*, "delay",/g)?.length).toBe(1);
  });
  it("turns the recital room off when the listener asks for a dry guitar", () => {
    for (const prompt of [
      "Hotel California without reverb",
      "remove the reverb from Hotel California",
      "Hotel California with no effects",
    ]) {
      const result = build(prompt);
      expect(result.kind, prompt).toBe("catalog");
      expect(result.code, prompt).not.toContain('"reverb"');
    }
  });
  it.each([
    "add reverb to my Billie Jean cover",
    "EQ my Take On Me vocal",
    "make my guitar sound like Enter Sandman",
    "master this Billie Jean recording",
  ])("protects my live input in %s", (text) => {
    expect(classifyPromptMode(text, STARTER_PODCAST_PROGRAM)).toBe("edit");
    expect(shouldSearch(text)).toBe(false);
  });
  it("holds selected lanes on model edits", () => {
    const base = build("Billie Jean").code;
    const source = readProgramScore(base);
    if (!source) throw Error("fixture");
    const swap = (changes: Partial<typeof source.score>) =>
      grooveStatement(signScore({ ...source.score, ...changes }), source.id);
    for (const [instruction, patch] of [
      ["keep the bass", swap({ bass: source.score.bass.replace("F#2", "E2") })],
      ["change only the drums", swap({ instrument: "piano" })],
      [
        "keep the melody and make it jazzy",
        swap({ melody: source.score.melody.replace("F#4", "F4") }),
      ],
      ["make it feel warmer", swap({ title: "another song" })],
    ] as const)
      expect(validateProgramPatch(base, patch, "arrange", instruction).ok, instruction).toBe(false);
    expect(
      validateProgramPatch(base, swap({ variation: 4 }), "arrange", "change only the drums").ok,
    ).toBe(true);
  });
  it("keeps custom effects but updates reference labels when changing songs", () => {
    const base = build("Billie Jean").code.replace(
      'Rack("Billie Jean"',
      'Rack("Billie Jean · Live Patch"',
    );
    const target = readProgramScore(build("Levitating").code)?.score;
    if (!target) throw Error("fixture");
    const next = withProgramScore(base, target);
    expect(next).not.toContain("Billie Jean");
    expect(next).toContain("Levitating · Live Patch");
  });
});

it.each(SONGS)(
  "opens $title's signature part without looping, with or without an active score",
  (song) => {
    const prompt = `play the most recognizable part of ${song.title}`;
    const first = catalogTake(song, { section: 0 }).score;
    const program = build(song.title).code;
    expect(classifyPromptMode(prompt, program)).toBe("build");
    expect(readProgramScore(build(prompt).code)?.score.signature === first.signature).toBe(true);
    const repeat = "loop the most recognisable bit";
    expect(classifyPromptMode(repeat, program)).toBe("arrange");
    const edit = resolveDemoOpenUIResponse({
      mode: "arrange",
      prompt: repeat,
      currentProgram: program,
    });
    expect(edit.code === grooveStatement(signScore({ ...first, performance: "loop" }))).toBe(true);
  },
);
it.each(SONGS)(
  "varies $title without rewriting its lead instrument or mistaking fewer repeats for a loop",
  (song) => {
    const base = readProgramScore(build(song.title).code)?.score;
    const updated = readProgramScore(build(`make ${song.title} less repetitive`).code)?.score;
    expect(updated?.signature !== base?.signature).toBe(true);
    expect(updated?.performance).toBe("faithful");
    expect(updated?.instrument).toBe(base?.instrument);
    expect(updated?.melody === base?.melody).toBe(true);
    if (song.hookPart === "bass") expect(updated?.bass).toBe(base?.bass);
  },
);
