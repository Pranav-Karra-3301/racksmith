import { expect, it } from "vitest";
import { arrangeSong, findSong, songDemoSpec } from "../audio/songCatalog";
import {
  CLEAN_SCRATCH_PROGRAM,
  extractPatchedStateLiterals,
  resolveDemoOpenUIResponse,
  STARTER_PODCAST_PROGRAM,
} from "./rack-presets";
import { readProgramScore } from "./score-edit";
import { programForTake } from "./selection";
import { validateProgram } from "./validateProgram";

it("never filters the default picker bass through podcast repair, keeps manual edits", () => {
  const score = songDemoSpec("billie-jean");
  if (!score) throw Error("demo");
  const starter = extractPatchedStateLiterals(STARTER_PODCAST_PROGRAM);
  const defaults = programForTake(STARTER_PODCAST_PROGRAM, starter, score);
  expect(defaults.program).not.toContain('"highpass"');
  expect(defaults.program).toBe(resolveDemoOpenUIResponse({ prompt: "Billie Jean" }).code);
  const custom = programForTake(STARTER_PODCAST_PROGRAM, { ...starter, $hpfFreq: 80 }, score);
  expect(custom.program).toContain('"highpass"');
  expect(custom.state?.$hpfFreq).toBe(80);
  expect(readProgramScore(custom.program)?.score).toEqual(score);
  const unrelated = programForTake(custom.program, custom.state ?? {}, null);
  expect(unrelated.program).not.toContain("Groove(");
  expect(unrelated.state?.$hpfFreq).toBe(80);
});

it("uses the same song name, tempo and effects when moving between unmodified arrangements", () => {
  const song = findSong("Hotel California");
  if (!song) throw Error("Missing song");
  const next = arrangeSong(song);
  const billie = resolveDemoOpenUIResponse({ prompt: "Billie Jean" }).code;
  const original = extractPatchedStateLiterals(billie);
  const loaded = programForTake(billie, original, next);
  expect(loaded.program).toBe(resolveDemoOpenUIResponse({ prompt: "Hotel California" }).code);
  const patched = programForTake(
    billie,
    { ...original, $tapeDrive: 44 },
    arrangeSong(song, "at 93 BPM"),
  );
  expect(patched.state?.$tapeDrive).toBe(44);
  expect(patched.program).not.toContain("Billie Jean");
  expect(patched.program).toContain('Rack("Hotel California"');
  expect(patched.program).toContain("93 BPM");
  const removed = programForTake(patched.program, patched.state ?? {}, null);
  expect(validateProgram(removed.program)).toEqual({ ok: true });
  expect(removed.program).not.toContain("Hotel California");
});
it("refreshes the tempo on a changed score without renaming a custom rack", () => {
  const source = resolveDemoOpenUIResponse({ prompt: "Billie Jean" }).code.replace(
    'Rack("Billie Jean"',
    'Rack("Custom mix"',
  );
  const song = findSong("Billie Jean");
  if (!song) throw Error("Missing song");
  const { program } = programForTake(source, {}, arrangeSong(song, "at 87 BPM"));
  expect(program).toContain('Rack("Custom mix"');
  expect(program).toContain("87 BPM");
  expect(program).not.toContain("117 BPM");
});

it("restores a podcast or neutral preset after a song before loading the next score", () => {
  const hotel = findSong("Hotel California");
  if (!hotel) throw Error("Missing song");
  const a = resolveDemoOpenUIResponse({ prompt: "Billie Jean" }).code;
  const direct = resolveDemoOpenUIResponse({ prompt: "Hotel California" }).code;
  for (const id of ["podcast-mic", "custom"] as const) {
    const podcast = programForTake(a, extractPatchedStateLiterals(a), null, id);
    if (id === "podcast-mic") expect(podcast.program).toBe(STARTER_PODCAST_PROGRAM);
    else expect(podcast.program).not.toContain("modTape");
    const back = programForTake(
      podcast.program,
      extractPatchedStateLiterals(podcast.program),
      arrangeSong(hotel),
    );
    expect(back.program).toBe(direct);
    const mixed = programForTake(a, { $tapeDrive: 42 }, null, id);
    expect(mixed.program).toContain("modTape");
    expect(mixed.state).toMatchObject({ $tapeDrive: 42 });
  }
});

it("leaves a manually chosen blank bus blank", () => {
  const full = songDemoSpec("billie-jean");
  if (!full) throw Error("Missing song");
  const target = programForTake(CLEAN_SCRATCH_PROGRAM, {}, full);
  expect(target.program).not.toContain("modTape");
  expect(readProgramScore(target.program)?.score.title).toBe("Billie Jean");
});
