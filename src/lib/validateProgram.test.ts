import { describe, expect, it } from "vitest";
import {
  buildEditModePatch,
  CLEAN_SCRATCH_PROGRAM,
  resolveDemoOpenUIResponse,
  STARTER_PODCAST_PROGRAM,
} from "./rack-presets";
import { validateProgram, validateProgramPatch } from "./validateProgram";

const source =
  'groove = Groove("Line", 120, "piano", "none", "C5,~,.,.", "", ".", 0, "4/4", "piano", "none", "", "faithful", 0, 4, 1)';
const music = `${CLEAN_SCRATCH_PROGRAM.replace("[noteStart])", "[noteStart], groove)")}\n${source}`;

describe("final program validation", () => {
  it("accepts complete racks and requires a real source only for music requests", () => {
    expect(validateProgram(CLEAN_SCRATCH_PROGRAM)).toEqual({ ok: true });
    expect(validateProgram(STARTER_PODCAST_PROGRAM)).toEqual({ ok: true });
    expect(validateProgram(music, { requireMusic: true })).toEqual({ ok: true });
    expect(validateProgram(CLEAN_SCRATCH_PROGRAM, { requireMusic: true }).ok).toBe(false);
    expect(
      validateProgram(resolveDemoOpenUIResponse({ prompt: "Billie Jean", mode: "build" }).code, {
        requireMusic: true,
      }),
    ).toEqual({ ok: true });
  });

  it.each([
    "",
    "partial =",
    "Assistant text",
    'unused = Note("Hi", "There")',
    "broken = Module(",
    "$outputGain = 4",
  ])("rejects empty, orphaned, truncated or duplicate code %s", (suffix) => {
    expect(validateProgram(suffix ? `${music}\n${suffix}` : "").ok).toBe(false);
  });

  it("rejects missing modules, missing state and invalid controls", () => {
    expect(validateProgram(music.replace("modOut =", "orphan =")).ok).toBe(false);
    expect(validateProgram(music.replace("$outputGain = 0", "")).ok).toBe(false);
    expect(validateProgram(music.replace("-12, 12, 0.5", "12, 12, 0")).ok).toBe(false);
    expect(validateProgram(music.replace("$outputGain = 0", "$outputGain = 1500")).ok).toBe(false);
  });

  it.each([
    ["C5,~,.,.", "D0,~,.,."],
    ["C5,~,.,.", "G5,.,H4,."],
    ["C5,~,.,.", "C5+,~,.,."],
    ["C5,~,.,.", "~,.,.,."],
    ["C5,~,.,.", ".,.,.,."],
    ["C5,~,.,.", "C5,~,.,. D5,.,."],
    ["120,", "10,"],
    ['".", 0,', '"C->G", 0,'],
    ['"", "faithful"', '"x...?..", "faithful"'],
    ['".", 0,', `"${Array(31).fill("Am").join(",")}", 0,`],
  ])("rejects invalid or silent score fields %s -> %s", (before, after) => {
    expect(validateProgram(music.replace(before, after)).ok).toBe(false);
  });

  it("accepts real rests, explicit drum-only arrangements and supported notation", () => {
    expect(validateProgram(music.replace("C5,~,.,.", "C5+E5!,~,G5/F5?,."))).toEqual({ ok: true });
    expect(
      validateProgram(
        music.replace("C5,~,.,.", "").replace('"", "faithful"', '"K...S...........", "faithful"'),
      ),
    ).toEqual({ ok: true });
  });

  it("requires an audible, unmuted part and rejects out-of-range gain", () => {
    const levels = (lead: number, bass: number, harmony: number, drums: number) =>
      music.replace("4, 1)", `4, 1, "auto", ${lead}, ${bass}, ${harmony}, ${drums})`);
    expect(validateProgram(levels(0, -60, -60, -60))).toEqual({ ok: true });
    expect(validateProgram(levels(-60, 0, 0, 0)).ok).toBe(false);
    expect(validateProgram(levels(13, 0, 0, 0)).ok).toBe(false);
    const muted = levels(-60, -60, -60, -60)
      .replace('"none", "C5', '"rock", "C5')
      .replace('"", ".", 0', '"C2", "Cm", 0');
    expect(validateProgram(muted).ok).toBe(false);
    expect(validateProgram(muted.replace("-60)", "-5)"))).toEqual({ ok: true });
  });

  it("checks the merged rack but catches malformed, discarded or destructive patches before applying it", () => {
    const edit = buildEditModePatch(music, "hall-reverb");
    expect(validateProgramPatch(music, edit, "edit")).toEqual({ ok: true });
    expect(validateProgramPatch(music, "$outputGain = 3", "edit")).toEqual({ ok: true });
    expect(validateProgramPatch(music, "$outputGain = 3\nbad =", "edit").ok).toBe(false);
    expect(validateProgramPatch(music, "$unused = 4", "edit").ok).toBe(false);
    const changed = source.replace("C5", "D5");
    expect(validateProgramPatch(music, changed, "edit").ok).toBe(false);
    expect(validateProgramPatch(music, CLEAN_SCRATCH_PROGRAM, "edit").ok).toBe(false);
    expect(validateProgramPatch(music, changed, "arrange")).toEqual({ ok: true });
    expect(validateProgramPatch(music, `${changed}\n$outputGain = 3`, "arrange").ok).toBe(false);
    expect(validateProgramPatch(CLEAN_SCRATCH_PROGRAM, changed, "arrange").ok).toBe(false);
  });
});
