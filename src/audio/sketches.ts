import {
  changeMeter,
  fitLength,
  requestedBars,
  requestedMeter,
  requestedTranspose,
  transposeScore,
} from "./arrangement";
import type { GrooveDrumStyle, GrooveInstrument, GroovePerformance } from "./grooveConstants";
import { grooveTiming } from "./grooveGrid";
import { scoreExcerpt, signScore } from "./grooveScore";
import { requestedInstrument, requestedPerformance, requestedTempo } from "./songCatalog";
import { fullScore, section } from "./songs/score";

interface Palette {
  title: string;
  key: string;
  bpm: number;
  voice: GrooveInstrument;
  harmony: GrooveInstrument;
  kit: GrooveDrumStyle;
  swing: number;
  chords: string;
  hook: string;
  answer: string;
  roots: string;
}

// Each sketch has a four-bar motif and an independent reply. The return changes
// the bass rhythm, so a long request never just tiles the same four-bar mix.
const palettes = {
  psych: {
    title: "Currents Drift",
    key: "Em",
    bpm: 112,
    voice: "pad",
    harmony: "rhodes",
    kit: "psych",
    swing: 0.08,
    chords: "Cmaj9 Bm7 Am9 Em7",
    roots: "C2 B1 A1 E2",
    hook: "E5:2 D5 B4 | . G4 A4 B4 | D5:2 B4 A4 | . E4 G4 A4",
    answer: ". G4 . E4 | F#4 . D4 . | A4 C5 B4 . | G4:3 .",
  },
  disco: {
    title: "Berlin Night Disco",
    key: "G",
    bpm: 118,
    voice: "guitar",
    harmony: "wurlitzer",
    kit: "disco",
    swing: 0.12,
    chords: "Gmaj9 Em9 Cmaj9 D9",
    roots: "G2 E2 C2 D2",
    hook: "D5 . B4 G4 | A4 . B4 D5 | E5 . D5 B4 | A4 G4 F#4 A4",
    answer: ". . B4 . | . G4 . . | . . E5 . | D5 . A4 .",
  },
  scenic: {
    title: "Sunset Drive",
    key: "G",
    bpm: 117,
    voice: "arp",
    harmony: "pad",
    kit: "disco",
    swing: 0.05,
    chords: "Gmaj7 Em9 Cmaj7 D6",
    roots: "G2 E2 C2 D2",
    hook: "B4:2 D5 . | E5 D5 B4 . | A4:2 B4 . | G4 . E4 .",
    answer: ". D5 G5 F#5 | . E5 . B4 | G4 E4 . C4 | D4:3 .",
  },
  lofi: {
    title: "Midnight Study",
    key: "C",
    bpm: 84,
    voice: "rhodes",
    harmony: "guitar",
    kit: "boom-bap",
    swing: 0.28,
    chords: "Fmaj7 Em7 Dm7 Cmaj7",
    roots: "F2 E2 D2 C2",
    hook: "E5:2 D5 C5 | B4 . G4 A4 | C5:2 B4 A4 | G4 . E4 G4",
    answer: "A4 . C5 . | . G4 B4 . | A4:2 . F4 | E4:3 .",
  },
  chip: {
    title: "Pixel Boss Theme",
    key: "Em",
    bpm: 152,
    voice: "chiptune",
    harmony: "chiptune",
    kit: "chiptune",
    swing: 0,
    chords: "Em D Cmaj7 B7",
    roots: "E2 D2 C2 B1",
    hook: "E5 E5 G5 B5 | A5 G5 F#5 E5 | D5 D5 F#5 A5 | G5 F#5 E5 D5",
    answer: "B5:2 . E6 | . D6 A5 F#5 | G5 C6 . E6 | D#6:2 F#5 .",
  },
  kitchen: {
    title: "Kitchen Rush Beat",
    key: "C",
    bpm: 138,
    voice: "marimba",
    harmony: "piano",
    kit: "swing",
    swing: 0.34,
    chords: "Cmaj7 Am7 Dm7 G7",
    roots: "C2 A1 D2 G2",
    hook: "C5 E5 G5 A5 G5 . E5 D5 | C5 E5 G5 C6 A5 G5 E5 D5 | F5 A5 C6 B5 A5 . G5 E5 | D5 F5 A5 G5 F5 E5 D5 B4",
    answer:
      "C5 . E5 . G5 . G4 . | A4 . E5 . C6:2 . . | F5 E5 D5 . A4 . F4 . | G4 B4 D5 F5 G5 . . .",
  },
  neon: {
    title: "Night Drive",
    key: "Fm",
    bpm: 120,
    voice: "synth",
    harmony: "pad",
    kit: "four-on-floor",
    swing: 0,
    chords: "Fm7 Ab Eb Dbmaj7",
    roots: "F2 Ab1 Eb2 Db2",
    hook: "C5:2 . Ab4 C5 Eb5 F5 . | Eb5:2 C5 . Ab4 . C5 . | Bb4 . G4 Bb4 Eb5:2 . Bb4 | Ab4:2 F4 . Ab4 Bb4 C5 .",
    answer:
      "F4:2 . C5 . F5 . . | Eb5 . . Ab4 . Eb4 . . | G4 Bb4 . G5 . Eb5 . . | F5 Eb5 C5 . Ab4:3 .",
  },
  trap: {
    title: "Night Shift",
    key: "Fm",
    bpm: 140,
    voice: "brass",
    harmony: "choir",
    kit: "trap",
    swing: 0.02,
    chords: "Fm Fm Db C7",
    roots: "F1 F1 Db2 C2",
    hook: "C4:2 Ab3 . | . C4 . F3 | F4 . Db4 Ab3 | G3:3 .",
    answer: ". . C4:2 | . F4 . Ab4 | Ab4:2 F4 . | E4 G4 . .",
  },
  rock: {
    title: "Overpass",
    key: "Em",
    bpm: 128,
    voice: "distguitar",
    harmony: "guitar",
    kit: "rock",
    swing: 0,
    chords: "E5 G5 A5 C5",
    roots: "E2 G2 A2 C2",
    hook: "E3+B3 . E3 G3 | G3+D4 . D4 B3 | A3+E4 A3 . C4 | E4 D4 C4 .",
    answer: "B4 G4 E4 . | G4:3 . | A4 C5 B4 . | G4 E4 D4 .",
  },
  scoring: {
    title: "Observatory",
    key: "Am",
    bpm: 80,
    voice: "piano",
    harmony: "strings",
    kit: "none",
    swing: 0,
    chords: "Am Fmaj7 C G",
    roots: "A1 F2 C2 G1",
    hook: "E4 A4 C5 E5 | F4 A4 C5 E5 | G4 C5 E5 G5 | B4 D5 G5 .",
    answer: "A5:3 E5 | C5 A4 . E4 | G4:2 C5 . | D5 G4:3",
  },
} satisfies Record<string, Palette>;

function selectPalette(text: string) {
  if (/overcooked|kitchen/.test(text)) return "kitchen";
  if (/chiptune|8[ -]?bit|pixel|boss|arcade/.test(text)) return "chip";
  if (/tame impala|psych|currents|khruangbin|mac demarco|men i trust|dream pop/.test(text))
    return "psych";
  if (/scenic|nu[- ]?disco|balearic|chillwave/.test(text)) return "scenic";
  if (/parcels|daft punk|disco|funk|nile rodgers|french touch/.test(text)) return "disco";
  if (/lo[- ]?fi|jazz|chill|study|bossa|neo[- ]?soul|r&b|rnb|boom[- ]?bap/.test(text))
    return "lofi";
  if (/trap|hip[- ]?hop|drill|808|phonk|metro boomin/.test(text)) return "trap";
  if (/rock|metal|grunge|punk/.test(text)) return "rock";
  if (/piano|ambient|ballad|cinematic|soundtrack|orchestra|classical|waltz/.test(text))
    return "scoring";
  return "neon";
}

export function createSketch(prompt: string, mode?: GroovePerformance) {
  const text = prompt.toLowerCase();
  const palette = selectPalette(text);
  const p = palettes[palette];
  const roots = p.roots.split(" ");
  const bass = (n: number) =>
    roots
      .map((r, i) => {
        const octave = r.slice(0, -1) + (Number(r.slice(-1)) + 1);
        const pickup = roots[(i + 1) % 4];
        if (n === 0)
          return p.kit === "disco"
            ? [r, octave, ".", r]
            : p.kit === "none"
              ? [r, "~", "~", "~"]
              : [r, ".", octave, "."];
        if (n === 1) return i % 2 ? [r, ".", octave, pickup] : [r, octave, r, "."];
        return i === 3 ? [r, "~", "~", "."] : [r, ".", r, octave];
      })
      .map((notes) => notes.join(" "))
      .join(" | ");
  const bpm = requestedTempo(text) ?? p.bpm;
  const override = requestedInstrument(text);
  const instrument =
    palette === "psych" && override === "synth"
      ? "pad"
      : palette === "disco" && /rhythm guitar/.test(text)
        ? "guitar"
        : (override ?? p.voice);
  const drums = /no drums|without drums/.test(text)
    ? "none"
    : /bossa/.test(text)
      ? "bossa"
      : /jazz/.test(text)
        ? "swing"
        : /dnb|drum and bass/.test(text)
          ? "dnb"
          : /afro|reggaeton/.test(text)
            ? "afro"
            : p.kit;
  const leadSteps = palette === "kitchen" || palette === "neon" ? 8 : 4;
  const source = fullScore({
    id: palette,
    title: p.title,
    artist: "Racksmith",
    key: p.key,
    bpm: Math.max(60, bpm),
    instrument,
    harmony: p.harmony,
    drums,
    swing: p.swing,
    hook: "Original sketch",
    leadSteps,
    bassSteps: 4,
    sections: [
      section("Hook", p.chords, p.hook, bass(0)),
      section("Answer", p.chords, p.answer, bass(1)),
      section("Return", p.chords, p.hook, bass(2)),
    ],
  });
  const performance = requestedPerformance(text) ?? mode ?? "variation";
  const meter = requestedMeter(text) ?? "4/4";
  const requested = requestedBars(text, grooveTiming(bpm, meter).barSec);
  const placed = scoreExcerpt(changeMeter(source, meter), 0, undefined, bpm);
  const shaped = fitLength(placed, requested ?? (performance === "loop" ? 4 : 12));
  return {
    palette,
    score: signScore({ ...transposeScore(shaped, requestedTranspose(text, p.key)), performance }),
  };
}
