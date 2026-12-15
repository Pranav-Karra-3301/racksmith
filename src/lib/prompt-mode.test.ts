import { describe, expect, it } from "vitest";
import { classifyPromptMode, isMusicPrompt, shouldSearch } from "./prompt-mode";
import {
  CLEAN_SCRATCH_PROGRAM,
  resolveDemoOpenUIResponse,
  STARTER_PODCAST_PROGRAM,
} from "./rack-presets";

const rack = resolveDemoOpenUIResponse({ prompt: "Take On Me" }).code;
describe("score, rack and build intent", () => {
  it.each([
    "vary the drums only",
    "keep the hook but change the bass",
    "add a chorus after the verse",
    "make this 101 bpm",
    "switch to piano",
    "speed it up",
    "transpose up 2 semitones",
    "less repetitive",
    "no drums",
    "loop the riff",
  ])("treats %s as a score edit", (prompt) => {
    expect(classifyPromptMode(prompt, rack)).toBe("arrange");
    expect(classifyPromptMode(prompt, STARTER_PODCAST_PROGRAM)).not.toBe("arrange");
  });
  it.each([
    "add chorus",
    "add a stereo chorus",
    "remove reverb",
    "bypass tape",
    "add warmth",
    "cut 1.3kHz",
    "compress my Hotel California recording",
  ])("keeps music when patching %s", (prompt) => {
    expect(classifyPromptMode(prompt, rack)).toBe("edit");
    expect(shouldSearch(prompt)).toBe(false);
  });
  it.each([
    "make the song Billie Jean",
    "Take On Me played on piano at 87 BPM",
    "Bohemian Rhapsody",
    "create a trap beat",
    "a bossa nova groove",
  ])("recognizes %s without stale context", (prompt) => {
    expect(classifyPromptMode(prompt, rack)).toBe("build");
    expect(isMusicPrompt(prompt)).toBe(true);
    expect(shouldSearch(prompt)).toBe(false);
  });
  it("searches outside the songbook and never searches the user's FX instructions", () => {
    expect(shouldSearch("recreate Beyond These Clouds by Iron Hands")).toBe(true);
    expect(shouldSearch("Beyond These Clouds")).toBe(true);
    expect(shouldSearch("fix the muddiness of my podcast")).toBe(false);
    expect(shouldSearch("1969 Apollo capsule")).toBe(false);
    expect(isMusicPrompt("through a wall")).toBe(false);
  });
});

it("can build a fresh blank-bus effect with no stale source", () => {
  const mode = classifyPromptMode("add warmth", CLEAN_SCRATCH_PROGRAM);
  expect(mode).toBe("build");
  expect(resolveDemoOpenUIResponse({ prompt: "add warmth", mode }).code).toContain('"saturator"');
});
it.each([
  "play City of Silver on piano",
  "Play City of Silver",
  "City of Silver on piano",
  "Northern Shores played on synth at 120 BPM",
  "recreate Another Castle by Hitter",
  "One More Time by Britney Spears",
  "Sweet Dreams by Beyoncé",
])(
  "never swaps an unknown title or version for a sketch or a different artist for %s",
  (prompt) => {
    expect(shouldSearch(prompt)).toBe(true);
    expect(resolveDemoOpenUIResponse({ prompt, mode: "build" }).unavailable).toMatch(
      /local score/i,
    );
  },
);
it.each([
  "make it less repetitive",
  "change to 3/4",
  "put it in G major",
  "keep the melody and add drums",
  "play on guitar",
  "switch to a piano",
  "only the hook",
  "repeat the verse",
])("preserves the score during %s", (text) => {
  expect(classifyPromptMode(text, rack)).toBe("arrange");
});
it.each([
  "switch to my next cover",
  "make the voice clearer",
  "make it warmer",
  "turn off the chorus",
  "cut 2 dB at 150 Hz",
])("does not turn a routine edit into a title search for %s", (text) => {
  expect(shouldSearch(text)).toBe(false);
});
