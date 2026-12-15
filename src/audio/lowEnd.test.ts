import { expect, it } from "vitest";
import { transposeScore } from "./arrangement";
import { buildGrooveGrid } from "./grooveGrid";
import { parseNoteToHz } from "./grooveNotation";
import { arrangeSong, findSong } from "./songCatalog";

function catalog(title: string) {
  const song = findSong(title);
  if (!song) throw Error(title);
  return arrangeSong(song);
}
function line(title: string) {
  return buildGrooveGrid(catalog(title)).bassTokens;
}

it("retains the bottom of the piano range when transposing and rejects subsonic pitches", () => {
  expect(parseNoteToHz("A0")).toBe(27.5);
  expect(parseNoteToHz("B0")).toBeCloseTo(30.87, 2);
  expect(parseNoteToHz("G#0")).toBeNull();
  expect(transposeScore(catalog("Starboy"), -12).bass.startsWith("A0")).toBe(true);
});
it("leaves the pedal note under Starboy's changing piano before following the chords", () => {
  const s = line("Starboy");
  const attacks = s.slice(0, 8 * 16).filter((n) => ![".", "~"].includes(n));
  expect([...new Set(attacks)]).toEqual(["A1"]);
  expect(s.slice(8 * 16)).toContain("G1");
});
it("anticipates changes on beat three of the goosebumps verse", () => {
  const s = line("goosebumps").slice(4 * 8);
  expect([s[0], s[4], s[8], s[16], s[20], s[24]]).toEqual(["A1", "B1", "C2", "A1", "B1", "D2"]);
});
it("holds both chord families for two bars in Hotline Bling", () => {
  const s = line("Hotline Bling").slice(4 * 8);
  expect([s[0], s[8], s[16], s[24]]).toEqual(["D1", "D1", "A1", "A1"]);
});
it("keeps the Superhero sub on F under the horn answer, then slides down", () => {
  const sub = line("Superhero");
  expect(sub.slice(6, 11)).toEqual(["F1", "~", "~", "~", "~"]);
  expect(sub.slice(11, 16)).toEqual(["D1", ">Db1", "~", ">C1", "Eb1"]);
  expect(sub.slice(24, 30)).not.toContain("D1");
});
it.each([
  ["Mask Off", "D1"],
  ["HUMBLE.", "Db1"],
  ["Not Like Us", "B0"],
  ["Blinding Lights", "C1"],
])("keeps the low %s sub at %s", (song, note) => {
  expect(line(song)).toContain(note);
});
