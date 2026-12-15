import { describe, expect, it } from "vitest";
import { buildGrooveGrid } from "./grooveGrid";
import { parseChordToFreqs, parseNoteToHz } from "./grooveSynth";
import { grooveInstruments } from "./sampleBank";
import { arrangeSong, findSong, SONGS, songDemoSpec } from "./songCatalog";

describe("songbook", () => {
  it("keeps distinct artist/title identities and handles common spellings", () => {
    expect(new Set(SONGS.map((s) => s.id)).size).toBe(SONGS.length);
    expect(SONGS.length).toBeGreaterThanOrEqual(50);
    for (const s of SONGS) {
      expect(findSong(`${s.title} by ${s.artist}`)?.id, s.title).toBe(s.id);
      expect(findSong(`recreate “${s.title.toUpperCase()}” on piano`)?.id).toBe(s.id);
    }
    expect(findSong("take-on-me by A-ha")?.title).toBe("Take On Me");
    expect(findSong("billie jean — michael jackson")?.id).toBe("billie-jean");
    expect(findSong("tied up right now")?.artist).toBe("Parcels");
    expect(findSong("please just jump ahead")).toBeUndefined();
    expect(findSong("one more time, turn the volume down")).toBeUndefined();
    expect(findSong("compress my Hotel California recording")).toBeUndefined();
  });
  it.each(SONGS)("plays $title with complete lead, bass and drum grids", (song) => {
    const s = arrangeSong(song);
    const g = buildGrooveGrid(s);
    expect(g.issues).toEqual([]);
    expect(g.bars).toBeGreaterThanOrEqual(8);
    expect(g.durationSec).toBeLessThanOrEqual(60);
    const pitched = [...g.melodyTokens, ...g.bassTokens]
      .flatMap((token) => token.replace(/[!?]/g, "").split(/[+/>]/))
      .filter((token) => token && token !== "." && token !== "~");
    expect(pitched.filter((n) => !parseNoteToHz(n))).toEqual([]);
    expect(
      g.chordEvents.map((e) => e.symbol).filter((c) => c !== "." && !parseChordToFreqs(c).length),
    ).toEqual([]);
    expect(
      g.melodyTokens
        .slice(0, g.leadSteps * 2)
        .concat(g.bassTokens.slice(0, g.bassSteps * 2))
        .some((t) => /[A-G]/.test(t)),
    ).toBe(true);
    const phrases = new Set(
      Array.from({ length: g.bars }, (_, b) =>
        [s.melody.split(" ")[b], s.bass.split(" ")[b], g.chordSymbols[b], g.drumBars[b]].join("|"),
      ),
    );
    expect(phrases.size).toBeGreaterThanOrEqual(5);
    const loop = arrangeSong(song, "loop the hook");
    expect(loop.performance).toBe("loop");
    expect(buildGrooveGrid(loop).bars).toBeLessThan(g.bars);
    expect(loop.melody.split(" ")[0]).toBe(s.melody.split(" ")[0]);
    const flip = arrangeSong(song, "as a chiptune at 72 bpm");
    expect(flip.instrument).toBe("chiptune");
    expect(flip.bpm).toBe(72);
    expect(flip.bass.split(" ")[0]).toBe(s.bass.split(" ")[0]);
    expect(buildGrooveGrid(flip).issues).toEqual([]);
  });
  it("loads both voices on demos and shares a single acoustic bank for paired strings", () => {
    const hotel = songDemoSpec("hotel-california");
    const copa = songDemoSpec("copacabana");
    if (!hotel || !copa) throw Error("Missing song demos");
    expect(hotel).toMatchObject({ instrument: "twelve", harmonyInstrument: "pluck" });
    expect(grooveInstruments(hotel)).toEqual(["pluck"]);
    expect(grooveInstruments(copa)).toEqual(["brass", "piano"]);
    expect(songDemoSpec("podcast-mic")).toBeUndefined();
  });
  it("opens with the intended bass, key, meter and off-beat landmarks", () => {
    const by = (name: string) => {
      const song = findSong(name);
      if (!song) throw Error(name);
      return buildGrooveGrid(arrangeSong(song));
    };
    expect(by("Billie Jean").bassTokens.slice(0, 8)).toEqual(
      "F#2 C#2 E2 F#2 E2 C#2 B1 C#2".split(" "),
    );
    expect(by("Hotel California").chordSymbols.slice(0, 8)).toEqual(
      "Bm F#7 Asus2 E9/G# G D Em7 F#7".split(" "),
    );
    expect(
      by("Copacabana")
        .chordEvents.slice(0, 4)
        .map((e) => e.symbol),
    ).toEqual(["Gm9", "Gbm9", "Fm9", "Gbm9"]);
    expect(by("Interstellar")).toMatchObject({ beatsPerBar: 3, meter: "3/4" });
    expect(by("Superhero").drumBars[0]?.[8]).toMatch(/[sS]/);
    expect(
      by("Take On Me")
        .melodyTokens.filter((n) => /[A-G]/.test(n))
        .slice(0, 6),
    ).toEqual(["F#5", "F#5", "D5", "B4", "B4", "E5"]);
    expect(by("Smells Like Teen Spirit").melodyTokens[0]).toContain("F2+C3");
    expect(
      by("Seven Nation Army")
        .bassTokens.filter((t) => /[A-G]/.test(t))
        .slice(0, 7),
    ).toEqual("E2 E2 G2 E2 D2 C2 B1".split(" "));
  });
});

it("each hook survives a bare title, cover and piano prompt", () => {
  for (const song of SONGS) {
    const score = arrangeSong(song);
    for (const prompt of [
      song.title,
      `${song.title} cover`,
      `${song.title} played on piano at 87 BPM`,
    ]) {
      const take = arrangeSong(song, prompt);
      for (const part of ["melody", "bass"] as const)
        expect(take[part].split(" ")[0], prompt).toBe(score[part].split(" ")[0]);
    }
  }
});
it("resolves a named passage without mistaking instruments for section names", () => {
  const dance = findSong("Dancing Queen");
  if (!dance) throw Error("missing song");
  const first = arrangeSong(dance);
  const piano = arrangeSong(dance, "play on piano");
  expect(piano.melody).toBe(first.melody);
  expect(arrangeSong(dance, "loop the piano section").melody).not.toBe(first.melody);
  expect(buildGrooveGrid(arrangeSong(dance, "play the chorus")).bars).toBe(4);
  expect(buildGrooveGrid(arrangeSong(dance, "the hook only")).bars).toBe(4);
});
