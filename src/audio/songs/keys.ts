import { section as part, type Song } from "./score";

const clocks =
  "Eb5 Bb4 G4 Eb5 Bb4 G4 Eb5 Bb4 | Db5 Bb4 F4 Db5 Bb4 F4 Db5 Bb4 | Db5 Bb4 F4 Db5 Bb4 F4 Db5 Bb4 | C5 Ab4 F4 C5 Ab4 F4 C5 Ab4";
const clocksBass =
  "Eb2 . Eb2 . Eb2 . Eb2 . | Bb1 . Bb1 . Bb1 . Bb1 . | Bb1 . Bb1 . Bb1 . Bb1 . | F2 . F2 . F2 . F2 .";
const runningBeat = "K.h.S.h.K.h.S.h. K.h.S.h.K.h.S.ho";
const lights =
  "F5:4 F5:3 Eb5 | F5 G5:2 C5:2 Eb5 . . | F5:4 F5:3 Eb5 | F5 G5:2 C5:2 Eb5 . . | Bb5 G5:2 F5:2 Eb5 . . | Bb5 G5:2 F5:2 Eb5:2 F5 | F5:6 . . | .";
const lightBass =
  "F1 F2 F1 F2 F1 F2 F1 F2 | F1 F2 F1 F2 F1 F2 F1 F2 | C1 C2 C1 C2 C1 C2 C1 C2 | C1 C2 C1 C2 C1 C2 C1 C2 | Eb1 Eb2 Eb1 Eb2 Eb1 Eb2 Eb1 Eb2 | Eb1 Eb2 Eb1 Eb2 Eb1 Eb2 Eb1 Eb2 | Bb0 Bb1 Bb0 Bb1 Bb0 Bb1 Bb0 Bb1 | Bb0 Bb1 Bb0 Bb1 Bb0 Bb1 Bb0 Bb1";
const marimba =
  "C#5 . . E5 . . C#5 . C#5 . . E5 . . C#5 . | C#5 . . E5 . . C#5 . D#5 . . C#5 . . B4 .";
const edBass = "C#2:2 . C#2 F#2:2 . F#2 | A1:2 . A1 B1:2 . B1";
const badBass = "G1 . . G1 Bb1 G1 . . G1 . G1 G1 Bb1 . G1 F1";
const bad = "G4 . D5 . C5 C#5 D5 Bb4 | C5:2 G4 . G4 . F4 .";
const axel =
  "F4 . Ab4 F4 . F4 Bb4 F4 | Eb4 F4 . C5 F4 . F4 Db5 | C5 Ab4 F4 C5 F5 F4 Eb4 Eb4 | C4 G4 F4:4 . .";
const axelBass =
  "F1 F2 . F1 F2 . Eb2 . | F1 F2 . F1 F2 . Db2 . | Ab1 Ab2 . Ab1 Ab2 . C2 . | Bb1 Bb2 . C2 F1 . F2 .";
const fade =
  "F#4:2 F#4:2 F#4:2 Bb4:2 | Eb5:2 Eb5:2 Eb5:2 Db5:2 | Bb4:2 Bb4:2 Bb4:2 Bb4:2 | F4:2 F4:2 F4:2 Eb4:2";
const fadedBass =
  "Eb3 Bb3 Gb3 Bb3 Eb3 Bb3 Gb3 Bb3 | B2 Gb3 Eb3 Gb3 B2 Gb3 Eb3 Gb3 | Gb3 Db4 Bb3 Db4 Gb3 Db4 Bb3 Db4 | Db3 Ab3 F3 Ab3 Db3 Ab3 F3 Ab3";
const jump =
  "G4+B4+D5:2 G4+C5+E5:3 F4+A4+C5:3 | F4+A4+C5:3 G4+B4+D5:3 G4+B4+D5:2 | G4+C5+E5:3 F4+A4+C5:3 C4+F4+A4:2 | C4+E4+G4:3 C4+E4+G4:3 . .";
const dre =
  "C4+E4+A4 C4+E4+A4 C4+E4+A4 C4+E4+A4 C4+E4+A4 C4+E4+A4 C4+E4+A4 C4+E4+A4 | B3+E4+A4 B3+E4+A4 B3+E4+A4 B3+E4+A4 B3+E4+G4 B3+E4+G4 B3+E4+G4 B3+E4+G4";
const dreBass = "A1:3 . A1 . A1 . | B1:3 . E1 . E2 .";
const lose =
  "D3+A3 . D3+A3 D3+A3 . D3+A3 D3+A3 . | D3+A3 . D3+A3 D3+A3 . D3+A3 D3+A3 . | D3+Bb3 . D3+Bb3 D3+Bb3 . D3+Bb3 D3+Bb3 . | D3+Bb3 . D3+Bb3 D3+Bb3 . D3+Bb3 D3+Bb3 .";

export const keys: Song[] = [
  {
    id: "clocks",
    title: "Clocks",
    artist: "Coldplay",
    key: "Eb",
    bpm: 131,
    instrument: "piano",
    harmony: "pad",
    drums: "rock",
    hook: "Descending piano groups in a 3+3+2 rhythm",
    sections: [
      part("Piano", "Eb Bbm Bbm Fm", clocks, "Eb2:8 | Bb1:8 | Bb1:8 | F2:8", "."),
      part("Band", "Eb Bbm Bbm Fm", clocks, clocksBass, "K.h.S.h.Kkh.S.h."),
      part(
        "Bridge",
        "Gb Db Ab Ab",
        "Db5 Bb4 Gb4 Db5 Bb4 Gb4 Db5 Bb4 | Db5 Ab4 F4 Db5 Ab4 F4 Db5 Ab4 | C5 Ab4 Eb4 C5 Ab4 Eb4 C5 Ab4 | C5:3 Eb5:3 Ab5:2",
        "Gb2:4 Db3:4 | Db2:4 Ab2:4 | Ab1:4 Eb2:4 | Ab1:4 Eb2:4",
        "K.r.S.r.Kkr.S.r.",
      ),
      part("Return", "Eb Bbm Bbm Fm", clocks, clocksBass, "K.h.S.h.Kkh.S.h. K.h.S.h.K.h.S.o."),
    ],
  },
  {
    id: "lights",
    title: "Blinding Lights",
    artist: "The Weeknd",
    key: "Fm",
    bpm: 171,
    instrument: "saw",
    drumsDb: -1.5,
    harmony: "pad",
    drums: "rock",
    hook: "High syncopated synth and driving octave bass",
    sections: [
      part("Synth", "Fm Fm Cm Cm Eb Eb Bb Bb", lights, lightBass, runningBeat),
      part(
        "Vocal answer",
        "Fm Fm Cm Cm Eb Eb Bb Bb",
        "C5:4 Eb5:4 | F5:4 . Ab5 G5 F5 | G5:3 Eb5 C5:2 . Eb5 | G5:4 . . . . | Bb4:2 Eb5 F5 G5:3 Eb5 | Bb4:4 . . F5 . | F5:3 D5 Bb4:2 C5 . | D5:4 . . . .",
        "F2 . F3 . F2 . F3 . | F2 . C3 . F2 . C3 . | C2 . C3 . C2 . C3 . | C2 . G2 . C2 . G2 . | Eb2 . Eb3 . Eb2 . Eb3 . | Eb2 . Bb2 . Eb2 . Bb2 . | Bb1 . Bb2 . Bb1 . Bb2 . | Bb1 . F2 . Bb1 . F2 .",
        "k...s...k...s... k.h.S.h.k.h.S.h.",
      ),
      part(
        "Return",
        "Fm Fm Cm Cm Eb Eb Bb Bb",
        lights,
        lightBass,
        `${runningBeat} K.h.S.h.K.h.S.h. K.h.S.h.K.h.Ssss`,
      ),
    ],
  },
  {
    id: "shape",
    title: "Shape of You",
    artist: "Ed Sheeran",
    key: "C#m",
    bpm: 96,
    instrument: "marimba",
    harmony: "pluck",
    drums: "afro",
    leadSteps: 16,
    hook: "Three-sixteenth spacing in the pitched mallet pattern",
    sections: [
      part("Mallet", ". . . .", marimba, edBass, "k...b...k...b... k...b..tk...b.t."),
      part(
        "Verse",
        "C#m@8:F#m A@8:B C#m@8:F#m A@8:B",
        marimba,
        edBass,
        "K..tS..tK..tS.t. K..tS.tkK..tS.t.",
      ),
      part(
        "Break",
        ". . . .",
        "E4:3 C#4:3 B3:2 C#4:3 E4:3 F#4:2 | E4:3 C#4:3 B3:2 G#3:3 B3:3 C#4:2",
        "C#2 . G#2 C#2 F#2 . C#3 F#2 | A1 . E2 A1 B1 . F#2 B1",
        "k..tb..tk..tb.t.",
      ),
      part("Return", ". . . .", marimba, edBass, "K..tS..tK..tS.t. K..tS.tkK..tS.t."),
    ],
  },
  {
    id: "bad",
    hookPart: "bass",
    title: "bad guy",
    artist: "Billie Eilish",
    key: "Gm",
    bpm: 135,
    instrument: "synth",
    harmony: "synth",
    drums: "funk",
    bassStyle: "four-on-floor",
    bassSteps: 16,
    drumsDb: -1.5,
    hook: "Staggered sub-bass under the whistle-like synth response",
    sections: [
      part("Bass", ". . . .", `. | ${bad} | .`, badBass, "k...b...k...b..."),
      part("Riff", "Gm . Gm .", bad, badBass, "K.h.b.h.K.h.b.h."),
      part(
        "Answer",
        "Cm Cm D7 D7",
        "C5 . G5 . F5 F#5 G5 Eb5 | F5:2 C5 . C5 . Bb4 . | D5 . A5 . G5 G#5 A5 F#5 | G5:2 D5 . D5 . C5 .",
        "C2 . . C2 Eb2 C2 . . C2 . C2 C2 Eb2 . C2 Bb1 | C2 . . C2 Eb2 C2 . . C2 . C2 C2 Eb2 . C2 Bb1 | D2 . . D2 F#2 D2 . . D2 . D2 D2 F#2 . D2 C2 | D2:4 .:4 .:8",
        "K.h.b.h.K.h.b.h. K.h.b.h.K.h.b.o.",
      ),
      part("Return", ". . . .", bad, badBass, "K.h.b.h.K.h.b.h."),
    ],
  },
  {
    id: "axel",
    title: "Axel F",
    artist: "Harold Faltermeyer",
    aliases: ["beverly hills cop", "crazy frog"],
    key: "Fm",
    bpm: 117,
    instrument: "synth",
    harmony: "synth",
    drums: "funk",
    hook: "Leaping F minor lead with a low dip and high octave reply",
    sections: [
      part("Synth", "Fm . Ab Bbm", axel, axelBass),
      part(
        "Break",
        "Db Eb Fm Fm",
        "Ab4 . Db5 F5 . Db5 Ab4 . | Bb4 . Eb5 G5 . Eb5 Bb4 . | C5 . F5 Ab5 . F5 C5 . | F4 . . C5 . F4 . .",
        "Db2 . Ab2 Db3 . Ab2 Db2 . | Eb2 . Bb2 Eb3 . Bb2 Eb2 . | F2 . C3 F3 . C3 F2 . | F2 . . . . Eb2 C2 .",
      ),
      part("Return", "Fm . Ab Bbm", axel, axelBass),
    ],
  },
  {
    id: "faded",
    title: "Faded",
    artist: "Alan Walker",
    key: "Ebm",
    bpm: 90,
    instrument: "piano",
    bassInstrument: "piano",
    harmonyDb: -10,
    harmony: "pad",
    drums: "four-on-floor",
    hook: "Repeated piano notes above a broken-chord left hand",
    sections: [
      part("Intro", "Ebm B Gb Db", fade, fadedBass, "."),
      part(
        "Drop",
        "Ebm B Gb Db",
        "Eb5 Eb5 Eb5 Bb4:3 . . | Gb5 Gb5 Gb5 F5:3 . . | Eb5 Eb5 Eb5 Db5:3 . . | F5 F5 F5 Gb5:3 . .",
        "Eb2 Bb2 Eb3 Bb2 Eb2 Bb2 Eb3 Bb2 | B1 Gb2 B2 Gb2 B1 Gb2 B2 Gb2 | Gb2 Db3 Gb3 Db3 Gb2 Db3 Gb3 Db3 | Db2 Ab2 Db3 Ab2 Db2 Ab2 Db3 Ab2",
        "k.o.k.o.k.o.k.o.",
      ),
      part(
        "Answer",
        "Ebm B Gb Db",
        "Bb5:2 Gb5 Eb5 . Gb5 Bb5 . | B5:2 Gb5 Eb5 . Gb5 B5 . | Bb5:2 Gb5 Db5 . Gb5 Bb5 . | Ab5:2 F5 Db5 . F5 Ab5 .",
        fadedBass,
        "K.h.S.h.K.h.S.o.",
      ),
      part("Return", "Ebm B Gb Db", fade, fadedBass, "k.o.k.o.k.o.k.o."),
    ],
  },
  {
    id: "jump",
    title: "Jump",
    artist: "Van Halen",
    key: "C",
    bpm: 130,
    instrument: "saw",
    harmony: "pad",
    drums: "rock",
    hook: "Big inverted synth chords over a C pedal",
    sections: [
      part("Synth", ". . . .", jump, "C2:8", "."),
      part("Band", ". . . .", jump, "C2 C2 C2 C2 C2 C2 C2 C2", "K.h.S.h.Kkh.S.h."),
      part(
        "Lift",
        "Am G F G",
        "C5:3 E5:3 A5:2 | B4:3 D5:3 G5:2 | A4:3 C5:3 F5:2 | G4:4 . . . .",
        "A1 A1 A1 A1 A1 A1 A1 A1 | G1 G1 G1 G1 G1 G1 G1 G1 | F1 F1 F1 F1 F1 F1 F1 F1 | G1 G1 G1 G1 G1 G1 . .",
        "K.r.S.r.K.r.S.r. K.r.S.r.K.r.Ssss",
      ),
      part("Return", ". . . .", jump, "C2 C2 C2 C2 C2 C2 C2 C2", "K.h.S.h.Kkh.S.h."),
    ],
  },
  {
    id: "dre",
    tuningCents: 50,
    title: "Still D.R.E.",
    artist: "Dr. Dre",
    aliases: ["still dre", "still d r e"],
    key: "Am",
    bpm: 93,
    instrument: "piano",
    harmony: "strings",
    drums: "boom-bap",
    hook: "Repeated inverted piano triads with the top voice falling to G",
    sections: [
      part("Piano", ". . . .", dre, `. | . | ${dreBass}`, ". . K.h.S.h.K.h.S.h. K.h.S..kK.h.S.h."),
      part("Beat", "Am Em Am Em", dre, dreBass, "K.h.S.h.K.h.S.h. K.h.S..kK.h.S.h."),
      part(
        "Break",
        "Am Em Am Em",
        "C4+E4+A4 . . C4+E4+A4 . C4+E4+A4 . . | B3+E4+A4 . . B3+E4+A4 B3+E4+G4 . . .",
        "A1:3 . A1 . C2 . | B1:3 . E1 . E2 G2",
        "K.h.S.h.K.h.S.o. K.h.S..kK.h.S.hh",
      ),
      part("Return", ". . . .", dre, dreBass, "K.h.S.h.K.h.S.h. K.h.S..kK.h.S.h."),
    ],
  },
  {
    id: "lose",
    title: "Lose Yourself",
    artist: "Eminem",
    key: "Dm",
    bpm: 171,
    instrument: "guitar",
    harmony: "piano",
    drums: "boom-bap",
    hook: "Chopped D pedal guitar riff over a half-time backbeat",
    sections: [
      part("Guitar", ". . . .", lose, "D2:8", "K...h...S...h..."),
      part(
        "Verse",
        "Dm Dm Gm Gm",
        lose,
        "D2:4 D2 . A1 . | D2:4 D2 . A1 . | G1:4 G1 . D2 . | G1:4 G1 . D2 .",
        "K.h.h.h.S.h.h.h. K.h.hk.hS.h.h.h.",
      ),
      part(
        "Lift",
        "Bb C Dm Dm",
        "F4:2 Bb4 F4 . D4 Bb3 . | G4:2 C5 G4 . E4 C4 . | A4:2 D5 A4 . F4 D4 . | A4:4 . . D4 .",
        "Bb1 . Bb1 . F2 . Bb1 . | C2 . C2 . G2 . C2 . | D2 . D2 . A2 . D2 . | D2 . D2 . A2 . D2 .",
        "K.h.h.h.S.h.h.h. K.h.hk.hS.h.hkhh",
      ),
      part("Return", "Dm Dm Gm Gm", lose, "D2:4 D2 . A1 .", "K.h.h.h.S.h.h.h. K.h.hk.hS.h.h.h."),
    ],
  },
];
