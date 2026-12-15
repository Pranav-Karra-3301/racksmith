import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildGrooveGrid } from "../audio/grooveGrid";
import { signScore } from "../audio/grooveScore";
import { arrangeSong, SONGS } from "../audio/songCatalog";
import { Songbook } from "./Songbook";
import { catalogTake, matchingSongs, readReference, scoreLines } from "./SongbookModel";

const original = SONGS.find((s) => s.id === "billie-jean");
if (!original) throw Error("Billie Jean missing from catalog");

describe("Songbook", () => {
  it("searches both artist and title, ignoring case, apostrophes and accents", () => {
    expect(matchingSongs("")).toEqual(SONGS);
    expect(matchingSongs("  Jeán   JACKSON ")).toEqual([original]);
    expect(matchingSongs("BILLY JEAN")).toEqual([original]);
    expect(matchingSongs("a-ha")[0]?.title).toBe("Take On Me");
    expect(matchingSongs("no such song")).toEqual([]);
  });
  it("starts with each entire arrangement and selects later passages by their written bars, including loops", () => {
    for (const song of SONGS) {
      const take = catalogTake(song);
      expect(take.score, song.title).toEqual(arrangeSong(song));
      expect(take.warnings, song.title).toEqual([]);
      const source = buildGrooveGrid(take.score);
      expect(source.bars, song.title).toBe(song.sections.reduce((n, s) => n + s.chords.length, 0));
      let offset = 0;
      for (const [section, passage] of song.sections.entries()) {
        const { score } = catalogTake(song, {
          section,
          bpm: 104,
          performance: "loop",
          instrument: "marimba",
        });
        const grid = buildGrooveGrid(score);
        expect(score).toMatchObject({
          bpm: 104,
          performance: "loop",
          instrument: "marimba",
          meter: source.meter,
        });
        expect(score.signature).toBe(signScore(score).signature);
        expect(grid.chordSymbols).toEqual(passage.chords);
        expect(grid.melodyTokens).toEqual(
          source.melodyTokens.slice(
            offset * source.leadSteps,
            (offset + passage.chords.length) * source.leadSteps,
          ),
        );
        offset += passage.chords.length;
      }
    }
  });
  it("draws the selected notes including rests, ties, subdivisions and simultaneous pitches", () => {
    const grid = buildGrooveGrid({
      ...arrangeSong(original),
      melody: "C4+E4,~,.,D4/C4,.,.,.,.",
      bass: ".",
      chords: "C",
      drumPattern: undefined,
      leadSteps: 8,
      bassSteps: 8,
    });
    const lines = scoreLines(grid);
    expect(lines.bass).toHaveLength(0);
    expect(lines.melody.map(({ start, end }) => [start, end])).toEqual([
      [0, 0.25],
      [0, 0.25],
      [0.375, 0.4375],
      [0.4375, 0.5],
    ]);
    const hook = scoreLines(buildGrooveGrid(catalogTake(original, { section: 0 }).score));
    expect(hook.bass).toHaveLength(32);
  });

  it("keeps note previews aligned with the written bars for every catalog passage", () => {
    for (const song of SONGS) {
      const full = buildGrooveGrid(catalogTake(song).score);
      const arrangement = scoreLines(full);
      let bar = 0;
      for (const [section, passage] of song.sections.entries()) {
        const excerpt = scoreLines(buildGrooveGrid(catalogTake(song, { section }).score));
        const end = bar + passage.chords.length;
        const label = `${song.title} / ${passage.name}`;
        expect(excerpt.melody.length + excerpt.bass.length, label).toBeGreaterThan(0);
        for (const voice of ["melody", "bass"] as const) {
          const notes = excerpt[voice];
          const written = arrangement[voice].filter(
            (n) => n.start >= bar / full.bars && n.start < end / full.bars,
          );
          expect(notes, label).toHaveLength(written.length);
          for (const [i, note] of notes.entries()) {
            const source = written[i];
            if (!source) throw Error(label);
            expect(note.pitch, label).toBe(source.pitch);
            expect(note.start * passage.chords.length + bar, label).toBeCloseTo(
              source.start * full.bars,
              8,
            );
            expect(note.start >= 0 && note.start < note.end && note.end <= 1, label).toBe(true);
          }
        }
        bar = end;
      }
    }
  });

  it("keeps all bars in a full loop and discloses the playback limit when slowing a song", () => {
    const loop = catalogTake(original, { performance: "loop" }).score;
    expect(buildGrooveGrid(loop).bars).toBe(20);
    expect(catalogTake(original, { performance: "variation" }).score).toEqual(
      arrangeSong(original, "", "variation"),
    );
    const slow = catalogTake(original, { bpm: 54 });
    expect(buildGrooveGrid(slow.score).bars).toBe(13);
    expect(slow.warnings.join(" ")).toMatch(/13 of 20/);
  });
  it("rejects oversized MIDI before reading any bytes and distinguishes a local MIDI from audio", async () => {
    await expect(readReference({ name: "LOUD.MID", size: 4194305 } as File)).rejects.toThrow(
      /4 MiB/,
    );
    const bytes = Uint8Array.from([
      77, 84, 104, 100, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, 77, 84, 114, 107, 0, 0, 0, 12, 0, 144, 60,
      85, 96, 128, 60, 0, 0, 255, 47, 0,
    ]);
    await expect(readReference(new File([bytes], "test.midi"))).resolves.toMatchObject({
      kind: "midi",
      info: { bars: 1, meter: "4/4" },
    });
  });
  it("labels the native dialog, catalog choices, local file and all four faders", () => {
    const props = { onApply: () => {}, onClose: () => {} };
    const markup = renderToStaticMarkup(<Songbook {...props} current={arrangeSong(original)} />);
    expect(markup).toContain("<dialog");
    expect(markup).toContain('role="tablist"');
    expect(markup).toContain(original.hook);
    for (const song of SONGS) expect(markup).toContain(`value="${song.id}"`);
    expect(markup.match(/type="range"/g)).toHaveLength(4);
    expect(markup.match(/min="-60" max="12"/g)).toHaveLength(4);
    const file = renderToStaticMarkup(
      <Songbook {...props} initialFile={new File([], "song.mid")} />,
    );
    expect(file).toMatch(
      /<button[^>]*aria-selected="true"[^>]*>(?:(?!<\/button>).)*Reference<\/button>/s,
    );
    expect(file).toContain('type="file"');
  });
});

it.each(SONGS)(
  "keeps the $title hook on the chosen instrument across mixer roles and prompts",
  (song) => {
    const piano = catalogTake(song, { instrument: "piano", bpm: 87 }).score;
    expect(piano).toMatchObject({
      instrument: "piano",
      bassInstrument: "piano",
      harmonyInstrument: "piano",
    });
    expect(piano.signature === arrangeSong(song, "played on piano at 87 BPM").signature).toBe(true);
    const hook = catalogTake(song, {
      instrument: "piano",
      section: 0,
      muteDrums: true,
      bpm: 87,
    }).score;
    expect(hook.drumStyle).toBe("none");
    expect(hook.drumPattern).toBeUndefined();
    expect(
      hook.signature ===
        arrangeSong(song, "most iconic part on piano at 87 BPM without drums").signature,
    ).toBe(true);
  },
);
