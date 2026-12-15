import { expect, it } from "vitest";
import landmarks from "../../scripts/hook-checks.json";
import { editScore } from "../lib/score-edit";
import { buildGrooveGrid } from "./grooveGrid";
import { arrangeSong, SONGS } from "./songCatalog";

it("assigns every catalog entry a separate landmark check", () => {
  expect(Object.keys(landmarks).sort()).toEqual(SONGS.map((song) => song.id).sort());
});
it.each(SONGS)(
  "preserves the opening of $title at the original tempo and on piano at 87 BPM",
  (song) => {
    const [part, checks] = landmarks[song.id as keyof typeof landmarks];
    if (!checks) throw Error("Missing landmarks");
    for (const text of ["", "played on piano at 87 BPM"]) {
      const grid = buildGrooveGrid(arrangeSong(song, text));
      const tokens = part === "bass" ? grid.bassTokens : grid.melodyTokens;
      for (const entry of checks.split(" ")) {
        const [index, note] = entry.split(":");
        // "~Eb6" checks the end of a bend, still tied to the written attack.
        expect(
          tokens[Number(index)]?.replace(/!$/, ""),
          `${song.id} ${part} at step ${index}`,
        ).toBe(note?.startsWith("~") ? "~" : note);
      }
    }
  },
);

it.each(SONGS)("keeps the written hook intact when reducing repetition in $title", (song) => {
  const [lane] = landmarks[song.id as keyof typeof landmarks];
  const original = arrangeSong(song);
  const updated = editScore("make it less repetitive", original);
  expect(updated?.[lane === "bass" ? "bass" : "melody"]).toBe(
    original[lane === "bass" ? "bass" : "melody"],
  );
  expect(updated?.signature).not.toBe(original.signature);
  if (original.drumStyle === "none") expect(updated?.drumStyle).toBe("none");
});
