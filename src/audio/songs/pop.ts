import { section as part, type Song } from "./score";

// Concert Ab. Eb7sus4 and Fm enter three eighths before the next bar.
const viva =
  "F3+Ab3+Db4:2 F3+Ab3+Db4:2 F3+Ab3+Db4 Eb3+Ab3+Bb3+Db4:2 Eb3+Ab3+Bb3+Db4 | ~ Eb3+Ab3+Bb3+Db4:2 Eb3+Ab3+Bb3+Db4 Eb3+Ab3+Bb3+Db4:2 Eb3+Ab3+Bb3+Db4 Eb3+Ab3+Bb3+Db4 | Eb3+Ab3+C4:2 Eb3+Ab3+C4:2 Eb3+Ab3+C4 F3+Ab3+C4:2 F3+Ab3+C4 | ~ F3+Ab3+C4:2 F3+Ab3+C4 F3+Ab3+C4:2 F3+Ab3+C4 F3+Ab3+C4";
const vivaBass =
  "Db2 . Db2 . Db2 Eb2 . Eb2 | . Eb2 . Eb2 Eb2 . Eb2 Eb2 | Ab2 . Ab2 . Ab2 F2 . F2 | . F2 . F2 F2 . F2 F2";
const vivaChanges = "Db@10:Eb7sus4 Eb7sus4 Ab@10:Fm Fm";
const star =
  "A1 . . A1 . A1 . A1 A1 . . A1 . A1 . A1 | G1 . . G1 . G1 . G1 G1 . . G1 . G1 . G1 | F1 . . F1 . F1 . F1 F1 . . F1 . F1 . F1 | G1 . . G1 . G1 . G1 G1 . . G1 . G1 . G1";
const starPedal = "A1 . . A1 . A1 . A1 A1 . . A1 . A1 . A1";
const starKeys =
  "E4+A4 . . . E4+A4 . . . | D4+G4 . . . D4+G4 . . . | C4+F4 . . . C4+F4 . . . | D4+G4 . . . D4+G4 . . .";
// Separate the low, percussive turn from the high violin answer. The half-step
// at the end of the second slide needs to land before the final C.
const lowTurn = "C4!:2 C4:2 Eb4 D4 C4 D4 Eb4:2 . C4 Eb4 D4 C4:2";
const highFall = "F#6>Eb6:4 D6:4 Eb6>D6:4 C6:4";
const toxic = [lowTurn, highFall, lowTurn, "F#6>Eb6:4 D6:3 . Eb6>D6:4 C6:3 ."].join(" | ");
const britBass = "C2 . C2 . C2 . G2 . | C2:2 . G2 C2 . Bb1 B1";
const stringBeat = "k...s.k...k.s... k.h.s.h.kkh.s.h.";
const gaga =
  "A3!:2 A3:2 E4 E4 F4 E4 | . A3 A3:2 E4 E4 F4 E4 | A3!:2 A3:2 E4 E4 F4 E4 | . C4 C4 A3 C4 A3 C4:2";
const gagaBass =
  "A1 . A2 . E2 . A2 . | A1 . A2 . E2 . G2 . | A1 . A2 . E2 . A2 . | C2 . C3 . G2 . C3 .";
const romanceCall = ". A4 A4 A4 A4 A4 A4 G4 | G4 G4 G4 D4:3 D4 E4";
const romanceBass =
  "F1 . F2 . C2 . F2 . | G1 . G2 . D2 . G2 . | A1 . A2 . E2 . A2 . | C2 . C3 . G2 . C3 .";
const rick =
  "Ab4 Bb4 Db5 Bb4 F5:2 F5 Eb5 | Ab4 Bb4 Db5 Bb4 Eb5:2 Eb5 Db5 | Ab4 Bb4 Db5 Bb4 Db5:2 Eb5 C5 | Bb4 Ab4:2 . Ab4 Eb5 Db5 .";
const rickBass =
  "Eb2 . Eb3 . Bb2 . Eb3 . | Ab1 . Ab2 . Eb2 . Ab2 . | F2 . F3 . C3 . F3 . | Bb1 . Bb2 . F2 . Bb2 .";
const dance =
  "C#5:3 B4 A4:2 E4 . | F#4 A4 D5:2 C#5:2 B4 . | C#5:3 B4 A4:2 E4 . | F#4 A4 D5:2 C#5 B4 A4 .";
const abba = "A1 . E2 A2 C#3 . B2 A2 | A1 . F#2 A2 D3 . C#3 B2";
const money =
  "E5 E5 E5 . E5 E5 E5 . | E5 E5 E5 . F5:2 E5 D5 | C5 C5 C5 . C5 C5 C5 . | B4:3 G#4 A4:3 .";
const cash =
  "A1 . E2 A2 A1 . E2 A2 | D2 . A2 D3 D2 . A2 D3 | E2 . B2 E3 E2 . B2 E3 | A1 . E2 A2 A1 . E2 A2";

export const pop: Song[] = [
  {
    id: "viva",
    title: "Viva La Vida",
    artist: "Coldplay",
    key: "Ab",
    harmonyDb: -8,
    bpm: 138,
    instrument: "strings",
    harmony: "bell",
    drums: "rock",
    leadDb: 1.5,
    hook: "Anticipated string changes with a steady orchestral pulse",
    sections: [
      part("Strings", ". . . .", viva, vivaBass, "."),
      part("Band", vivaChanges, viva, vivaBass, "k...k...k...k... k...k...k...k.t."),
      part(
        "Lift",
        vivaChanges,
        "Ab4:2 F4 . Db4 F4 . Ab4 | Bb4:3 Ab4 . Eb4:2 . | C5:2 Ab4 . Eb4 Ab4 . C5 | C5:3 Ab4 . F4:2 .",
        vivaBass,
        "K.h.S.h.K.h.S.h. K.h.S.h.Kkh.S.o.",
      ),
      part("Return", vivaChanges, viva, vivaBass, "K.r.S.r.K.r.S.r."),
    ],
  },
  {
    id: "star",
    hookPart: "bass",
    title: "Starboy",
    artist: "The Weeknd",
    aliases: ["star boy"],
    key: "Am",
    bpm: 93,
    instrument: "piano",
    harmony: "pad",
    drums: "trap",
    bassSteps: 16,
    hook: "Off-beat synth bass under spacious piano chords",
    sections: [
      part("Bass", ". . . .", starKeys, starPedal, "K.h.S..hK.h.S.h."),
      part(
        "Verse",
        "Am G/A F/A G/A",
        "E4 . A4 B4 C5 . B4 A4 | D4 . G4 A4 B4 . A4 G4 | C4 . F4 G4 A4 . G4 F4 | B3 . D4 G4 B4 . A4 G4",
        starPedal,
        "K.h.S..hK.h.S.h. K.hhS..hK.h.S.ho",
      ),
      part(
        "Break",
        "Am G F G",
        "A4:4 . . E4 . | G4:4 . . D4 . | F4:4 . . C4 . | B4:4 . A4 G4 .",
        "A1:12 .:4 | G1:12 .:4 | F1:12 .:4 | G1:12 .:4",
        "k...s.......s...",
      ),
      part("Return", "Am G F G", starKeys, star, "K.h.S..hK.h.S.h. K.hhS..hK.h.S.ho"),
    ],
  },
  {
    id: "toxic",
    title: "Toxic",
    artist: "Britney Spears",
    key: "Cm",
    bpm: 143,
    instrument: "strings",
    harmony: "guitar",
    drums: "funk",
    leadSteps: 16,
    drumsDb: -3,
    hook: "A quick low C minor turn answered by two falling violin slides",
    sections: [
      part(
        "Strings",
        ". . . .",
        toxic,
        `. | C2:2 . G2 C2 . Bb1 B1 | ${britBass}`,
        `. k...s...k.k.s... ${stringBeat}`,
      ),
      part(
        "Verse",
        "Cm@4:. Cm@4:. Eb@8:G Cm",
        "C5 D5 Eb5:4 D5:2 C5:2 .:2 C5:2 Eb5 C5 | C5:2 Eb5:3 D5 C5:2 C5:2 .:2 C5:2 Eb5 C5 | Bb4:4 D5:2 C5 Bb4 Ab4:3 Bb4:3 Ab4:2 | C5:6 .:2 Eb5:2 D5:2 C5:3 .",
        "C2 . . G2 C2 . G2 . | C2 . . G2 C2 . G2 . | Eb2 . Bb2 . G1 . D2 . | C2:3 . . . Bb1 B1",
        stringBeat,
      ),
      part(
        "Chorus",
        "Cm Eb7 Ab G7",
        "G5:2 Bb5:2 C6:4 .:2 G5:2 F5:2 Eb5:2 | G5:4 Eb5:2 .:2 Db5:2 Bb4:2 .:2 Eb5:2 | Ab5:4 Eb5:2 C5:2 .:2 Eb5:2 C5:2 .:2 | D5:2 F5:2 F#5:2 G5:2 G4:4 .:4",
        "C2 . C3 . G2 . C3 . | Eb2 . Eb3 . Bb2 . Eb3 . | Ab1 . Ab2 . Eb2 . Ab2 . | G1 . G2 . D2 . G2 .",
        "K.h.S.h.Kkh.S.h. K.h.S.h.Kkh.S..o",
      ),
      part(
        "Return",
        "Cm@4:. . Cm@4:. .",
        toxic,
        britBass,
        `${stringBeat} K.h.S.h.Kkh.S.h. k...s...k.......`,
      ),
    ],
  },
  {
    id: "badromance",
    title: "Bad Romance",
    artist: "Lady Gaga",
    key: "Am",
    bpm: 119,
    instrument: "saw",
    harmony: "choir",
    drums: "four-on-floor",
    harmonyDb: -6,
    drumsDb: -3,
    hook: "Low chant, a leap up a fifth and a chorus that changes on the return",
    sections: [
      part("Chant", "Am Am Am C", gaga, gagaBass),
      part(
        "Verse",
        "Am C@8:F Am C@8:G",
        ". A3 A3 A3 A3 A3:2 A3 | C4 A3 G3 A3 A3:4 | . A3 A3 A3 A3 A3:2 A3 | C4 A3 G3 A3 . E4 G4 A4",
        "A1 A2 A1 A2 A1 A2 A1 A2 | C2 C3 C2 C3 F1 F2 F1 F2 | A1 A2 A1 A2 A1 A2 A1 A2 | C2 C3 C2 C3 G1 G2 G1 G2",
      ),
      part(
        "Chorus",
        "F G Am C F G E Am",
        [
          romanceCall,
          "~ E4 E4 E4 G4:2 D4 D4 | C4:4 C4 D4 E4 C4",
          romanceCall,
          "~ E4 E4 E4 G#4:2 D4 D4 | C4:4 C4 D4 E4 C4",
        ].join(" | "),
        romanceBass +
          " | F1 . F2 . F1 . C2 . | G1 . G2 . G1 . D2 . | E1 . E2 . B1 . E2 . | A1 . A2 . A1 . A2 .",
      ),
      part(
        "Post-chorus",
        "F G Am C",
        "F4:3 E4 F4 E4 D4:2 | ~:3 B3 C4:2 D4:2 | E4:2 E4 E4 E4 D4:2 C4 | C4:5 . . .",
        romanceBass,
      ),
      part("Return", "Am Am Am C", gaga, gagaBass),
    ],
  },
  {
    id: "rick",
    title: "Never Gonna Give You Up",
    artist: "Rick Astley",
    aliases: ["rickroll", "rick roll"],
    key: "Db",
    bpm: 114,
    instrument: "brass",
    harmony: "synth",
    drums: "disco",
    hook: "Sixth-leap chorus figure over a syncopated dance bass",
    sections: [
      part("Chorus", "Ebm9 Ab Fm7 Bbm7", rick, rickBass),
      part(
        "Response",
        "Ebm9 Ab Fm7 Bbm7",
        "Ab4 Bb4 Db5 Bb4 F5:2 F5 Eb5 | Ab4 Bb4 Db5 Bb4 Ab5:2 C5 Db5 | Db5 Eb5 F5 Db5 C5:2 Ab4 . | Bb4:3 Db5:2 . . .",
        rickBass,
      ),
      part(
        "Break",
        "Gb Ab Fm Bbm",
        "Bb4:2 . Db5 . Bb4 . Gb4 | C5:2 . Eb5 . C5 . Ab4 | Ab4:2 . C5 . Ab4 . F4 | Bb4:2 . F5 Eb5 Db5 Bb4 .",
        "Gb2 . Gb3 F3 Eb3 . Db3 . | Ab1 . Ab2 . Eb2 . Ab2 . | F2 . F3 . C3 . F3 . | Bb1 . Bb2 . F2 . Bb2 .",
      ),
      part("Return", "Ebm9 Ab Fm7 Bbm7", rick, rickBass),
    ],
  },
  {
    id: "dance",
    title: "Dancing Queen",
    artist: "ABBA",
    key: "A",
    bpm: 101,
    instrument: "piano",
    harmony: "strings",
    drums: "disco",
    leadDb: 1.5,
    hook: "Piano response and major chords over an A pedal",
    sections: [
      part("Chorus", "A D/A A D/A", dance, abba),
      part(
        "Lift",
        "A E/G# D/F# A/E",
        "E5:3 C#5 B4 A4 . E4 | G#4:3 B4 E5 . D5 C#5 | A4:2 D5:2 C#5:2 B4 . | A4:3 E4 C#5:2 . .",
        "A1 . E2 A2 C#3 . B2 A2 | G#1 . E2 G#2 B2 . G#2 E2 | F#1 . D2 F#2 A2 . F#2 D2 | E1 . C#2 E2 A2 . G#2 E2",
      ),
      part(
        "Piano",
        "F#m B7 D E",
        "F#4 A4 C#5 E5 C#5 A4 F#4 . | F#4 B4 D#5 F#5 D#5 B4 F#4 . | F#4 A4 D5 F#5 D5 A4 F#4 . | G#4 B4 E5 G#5 E5 D5 B4 .",
        "F#1 . C#2 F#2 A2 . C#3 . | B1 . F#2 B2 D#3 . F#3 . | D2 . A2 D3 F#3 . A3 . | E2 . B2 E3 G#3 . B3 .",
      ),
      part("Return", "A D/A A D/A", dance, abba),
    ],
  },
  {
    id: "money",
    title: "Money, Money, Money",
    artist: "ABBA",
    key: "Am",
    bpm: 120,
    instrument: "piano",
    harmony: "strings",
    drums: "disco",
    drumsDb: -2,
    hook: "Triplets of repeated notes and a minor-key piano turnaround",
    sections: [
      part("Chorus", "Am Dm E7 Am", money, cash),
      part(
        "Response",
        "Am Dm E7 Am",
        "E5 E5 E5 . E5 E5 E5 . | F5 F5 F5 . A5:2 F5 D5 | G#4 B4 D5 . E5:2 D5 B4 | A4:4 . . . .",
        cash,
      ),
      part(
        "Break",
        "F Dm E7 Am",
        "C5:2 A4 F4 . A4 C5 . | D5:2 A4 F4 . A4 D5 . | E5:2 D5 B4 . G#4 E4 . | A4 . C5 . E5:2 . .",
        "F2 . C3 . F2 . C3 . | D2 . A2 . D2 . A2 . | E2 . B2 . E2 . B2 . | A1 . E2 . A1 . E2 .",
      ),
      part("Return", "Am Dm E7 Am", money, cash),
    ],
  },
];
