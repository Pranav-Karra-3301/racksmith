import { mergeStatements } from "@openuidev/lang-core";
import { expect, it } from "vitest";
import type { CompiledGrooveSpec } from "../audio/grooveConstants";
import { signScore } from "../audio/grooveScore";
import { SONGS } from "../audio/songCatalog";
import { catalogTake } from "../components/SongbookModel";
import { classifyPromptMode, shouldSearch } from "./prompt-mode";
import { resolveDemoOpenUIResponse } from "./rack-presets";
import { editScore, readProgramScore } from "./score-edit";
import { validateProgramPatch } from "./validateProgram";

const song = (prompt: string) => resolveDemoOpenUIResponse({ prompt, mode: "build" });
const read = (program: string) => {
  const result = readProgramScore(program);
  if (!result) throw Error("Missing score");
  return result.score;
};
function change(currentProgram: string, prompt: string) {
  const mode = classifyPromptMode(prompt, currentProgram);
  if (mode !== "arrange") throw Error(`Unexpected ${mode} for ${prompt}`);
  const patch = resolveDemoOpenUIResponse({ currentProgram, prompt, mode });
  expect(patch.unavailable).toBeUndefined();
  const check = validateProgramPatch(currentProgram, patch.code, mode, prompt);
  expect(check.ok, check.error).toBe(true);
  return mergeStatements(currentProgram, patch.code);
}
const take = song("Take On Me").code;

it.each(SONGS.filter((s) => s.drums !== "none"))(
  "restores the exact percussion after soloing a $title passage",
  (song) => {
    for (const [section] of song.sections.entries()) {
      const options = { section, instrument: "piano" as const, bpm: 87 };
      const stripped = catalogTake(song, { ...options, muteDrums: true }).score;
      const backed = catalogTake(song, options).score;
      expect(
        editScore("bring the drums back", stripped)?.signature === backed.signature,
        song.sections[section]?.name,
      ).toBe(true);
      expect(editScore("restore drums", stripped)?.signature === backed.signature).toBe(true);
    }
  },
);
it("brings back the original drum pattern after a short solo on the current take", () => {
  const chorus = change(take, "play the chorus");
  const solo = change(chorus, "solo twelve-string guitar");
  const restored = read(change(solo, "bring back the drums"));
  expect(restored).toMatchObject({
    instrument: "twelve",
    bassInstrument: "twelve",
    drumStyle: "rock",
  });
  expect(restored.melody).toBe(read(chorus).melody);
});
it("never restores catalog percussion into a same-name reference recording", () => {
  const muted = read(song("Billie Jean solo piano").code);
  const copy = signScore({ ...muted, catalogBar: undefined, catalogShift: undefined });
  expect(editScore("restore drums", copy)).toBeUndefined();
});

it.each(SONGS)(
  "selects each $title passage from another passage and returns to its hook",
  (song) => {
    let current: CompiledGrooveSpec = catalogTake(song, { section: 0 }).score;
    for (const index of [...song.sections.keys()].slice(1).concat(0)) {
      const label = song.sections[index]?.name;
      if (!label) throw Error("Missing section");
      const selected = editScore(`play the ${label} section`, current);
      const expected = catalogTake(song, { section: index }).score;
      expect(selected?.signature === expected.signature, `${song.title} ${label}`).toBe(true);
      if (!selected) throw Error("Missing selection");
      current = selected;
    }
  },
);

it("reopens actual sections after tempo, mix, key, instrument and tuning changes", () => {
  let rack = change(take, "play the chorus");
  rack = change(rack, "transpose up 2 semitones");
  rack = change(rack, "switch to piano");
  rack = change(rack, "bass down 4 dB");
  rack = change(rack, "set tuning to -15 cents");
  rack = change(rack, "set tempo to 87 bpm");
  const same = change(rack, "loop the chorus");
  expect(read(same).melody).toEqual(read(rack).melody);
  const riff = change(same, "play the synth riff");
  expect(read(riff)).toMatchObject({
    bpm: 87,
    instrument: "piano",
    harmonyInstrument: "piano",
    bassDb: -4,
    tuningCents: -15,
    chords: "C#m,F#,B,E",
  });
  expect(read(riff).melody).toEqual(
    read(song("play the synth riff of Take On Me up 2 semitones").code).melody,
  );
  const full = change(riff, "play the whole song");
  expect(read(full).chords.split(",")).toHaveLength(21);
  expect(read(full).bpm).toBe(87);
});
it("can revisit an already selected chorus without inventing a new arrangement", () => {
  const chorus = change(take, "play the chorus");
  expect(read(change(chorus, "play the chorus"))).toEqual(read(chorus));
});
it("keeps a named reference from borrowing the score of a MIDI with the same title", () => {
  const midi = signScore({ ...read(take), catalogBar: undefined, catalogShift: undefined });
  expect(editScore("play the chorus", midi)).toBeUndefined();
});
it("preserves the bass riff while selecting it", () => {
  const source = song("Billie Jean").code;
  const riff = read(change(source, "play the bass riff"));
  expect(riff.bass).toEqual(read(source).bass.split(" ").slice(0, 4).join(" "));
});
it.each([
  "play the most recognizable part of Sweet Dreams by Beyoncé",
  "loop the chorus of Another Song",
  "play the hook from Moon River",
  "play the riff of Billie Jean by The Police",
])("never uses the current score for %s", (prompt) => {
  expect(classifyPromptMode(prompt, take)).toBe("build");
  expect(shouldSearch(prompt)).toBe(true);
  expect(song(prompt).unavailable).toBeTruthy();
});
it.each([
  "play the hook of this song",
  "play the chorus of the current song",
  "loop the chorus from this take",
])("keeps %s on the current song", (prompt) => {
  expect(classifyPromptMode(prompt, take)).toBe("arrange");
});
it.each(SONGS)("plays $title as solo piano without substituting an original sketch", (item) => {
  const r = song(`${item.title} solo piano`);
  expect(r.kind).toBe("catalog");
  expect(read(r.code)).toMatchObject({
    title: item.title,
    instrument: "piano",
    bassInstrument: "piano",
    harmonyInstrument: "piano",
    drumStyle: "none",
  });
});
it.each([
  "Billie Jean solo piano",
  "Billie Jean piano only",
  "Billie Jean on solo piano",
  "Billie Jean on piano without drums",
])("keeps both the score and voice for %s", (prompt) => {
  const r = song(prompt);
  expect(r.kind).toBe("catalog");
  expect(read(r.code)).toMatchObject({
    title: "Billie Jean",
    instrument: "piano",
    bassInstrument: "piano",
    harmonyInstrument: "piano",
    drumStyle: "none",
  });
});
it.each(["play it on piano without drums", "switch to solo piano", "piano only"])(
  "makes a piano-only edit for %s",
  (prompt) => {
    const updated = change(song("Billie Jean").code, prompt);
    expect(read(updated)).toMatchObject({
      instrument: "piano",
      harmonyInstrument: "piano",
      bassInstrument: "piano",
      drumStyle: "none",
    });
  },
);
it("uses loop even with an explicit request for original instrumentation", () => {
  expect(
    read(song("Loop the chorus of Take On Me with original instrumentation").code).performance,
  ).toBe("loop");
});
it.each(["without chorus", "with no chorus", "without the chorus effect"])(
  "removes the chorus module from One More Time %s",
  (p) => {
    const r = song(`One More Time ${p}`);
    expect(r.kind).toBe("catalog");
    expect(r.code).not.toContain('"chorus"');
  },
);

it.each(SONGS)(
  "honors the plural request for $title even with artist, tempo and kit changes",
  (item) => {
    for (const prompt of [
      `Can you recreate the most recognizable parts of ${item.title} by ${item.artist} on piano at 87 BPM with no percussion?`,
      `Play ${item.title}’s most iconic riff on piano at 87 BPM without drums`,
      `Play the part everyone knows from ${item.title} on piano at 87 BPM with no beat`,
    ]) {
      const r = song(prompt);
      expect(r.kind, prompt).toBe("catalog");
      const score = read(r.code);
      const opening = catalogTake(item, { section: 0, bpm: 87 }).score;
      expect(score.title, prompt).toBe(item.title);
      expect(score.chords === opening.chords, prompt).toBe(true);
      expect(score.melody === opening.melody, prompt).toBe(true);
      expect(score.bass === opening.bass, prompt).toBe(true);
      expect(score.drumStyle, prompt).toBe("none");
      expect(score.instrument, prompt).toBe("piano");
      expect(score.harmonyInstrument, prompt).toBe("piano");
      expect(score.bassInstrument, prompt).toBe("piano");
      expect(score.bpm, prompt).toBe(87);
    }
  },
);
it.each([
  "play the chorus of This Is How We Do It",
  "play the most recognizable parts of It Must Have Been Love",
  "play the riff from That Thing You Do",
])("never borrows notes for a title beginning with a pronoun in %s", (prompt) => {
  expect(classifyPromptMode(prompt, take)).toBe("build");
  expect(song(prompt).unavailable).toBeTruthy();
});
