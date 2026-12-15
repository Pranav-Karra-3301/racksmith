import { section as part, type Song } from "./score";

// The first two bars leave the offbeat synth alone. Keep its repeated B
// attacks distinct even when a piano replaces the lead.
const stylesCall = "A4 B4 C#5 B4:2 B4:2 B4 | ~ B4:2 A4 E5:2 C#5:2";
const stylesReply = "A4 B4 C#5 B4:2 B4:2 B4 | ~ B4:2 A4 B4:2 A4 .";
const stylesBass = "B1:3 . B1 F#2 B1 . | B1:2 F#2 . B1:2 C#2 D2";

// Two changes per bar, even under the more spacious pre-chorus.
const duaChanges = "Bm7@8:F#m7 Em7@8:Bm7";
const duaFour = `${duaChanges} ${duaChanges}`;
const duaBass =
  "B1:2 . B2 . B1 . F2? F#2:2 . F#3 . F#2 . D#2? | " + "E2:2 . E3 . E2 . A#1? B1:2 . B2 . B1 . A1";
const duaOctaves =
  "B1 . B2 . B1 . B2 . F#2 . F#3 . F#2 . F#3 . | " + "E2 . E3 . E2 . E3 . B1 . B2 . B1 . B2 .";

// Leave space before beat two for the lead. The second bar's A and C
// bass attacks move under a stationary Em7 upper voicing.
const coffeeChops =
  "Dm7@2:.@3:Dm7@5:.@6:Dm7@8:.@10:Dm7@12:. Em7@2:.@3:Em7@5:.@6:Em7@8:.@10:Em7@12:.";
const coffeeBass =
  "D2:2 . D2 . . D3 . F2:2 . . D2:2 . F2? | " + "E2:2 . E2 . . E3 . A1:3 . C2:2 . C2?";
const coffeeHook = ".:4 C5 C5 C5 . E5:2 . . A4 A4 A4 B4 | " + ".:4 G4 G4 G4 . B4:2 D5 C5 B4 . A4:2";

const flowersBass =
  "A1:3 . A1 C2 E2 C2 | D2:3 . D2 E2 D2 C2 | " + "G1:3 . G1 A1 B1 G1 | C2:2 C2 . C3 . B2 B1";

// The reference counts 158 eighth notes per minute. A dotted beat in 6/8
// spans three of them, so use the nearest whole dotted-quarter tempo, 53.
const smileBass = "B1:3 F#2:2 B2 | E2:3 B1:2 E2 | C#2:3 G#2:2 C#3 | F#2:3 C#2:2 E2";
const smileBeat = "K.h.h.S.h.h. K.h.hkS.h.o.";

const summerHook = "C#5:3 B4:3 . B4 | . B4 B4 . B4 A4 A4 .";
const summerCry = "C#5 E5 C#5 . B4 A4 B4 . | F#4:2 A4:4 . A4";
const summerBass =
  "A1 . A1 . A1 . A1 . | A1 . E2 . A1 . G#1 B1 | " +
  "C#2 . C#2 . C#2 . C#2 . | C#2 . G#2 . C#2 . E2 C#2";

export const modernPop: Song[] = [
  {
    id: "as-it-was",
    title: "As It Was",
    artist: "Harry Styles",
    key: "A",
    bpm: 174,
    instrument: "arp",
    harmony: "guitar",
    drums: "rock",
    harmonyDb: -3,
    hook: "An exposed synth pickup, repeated offbeat B notes and a leap to high E",
    sections: [
      part(
        "Intro",
        ". . Bm Bm",
        `${stylesCall} | ${stylesReply}`,
        `. | . | ${stylesBass}`,
        ". . K.h.S.h.K.h.S.h. K.h.S.h.K.k.S.to",
      ),
      part(
        "Verse",
        "E E A A D D",
        "E4 . G#4 B4:2 . B4 . | C#5 B4:2 . G#4:2 . E4 | " +
          "A4 C#5 B4:2 A4 G#4 E4 . | E4:2 . A4:2 . B4 C#5 | " +
          "D5:3 C#5 B4:2 A4 . | F#4 . A4 . D5 C#5 B4 .",
        "E2:2 . B2 E2:2 D2 . | E2:3 . B1 D2 E2 G#1 | " +
          "A1:2 A2 . A1:2 E2 . | A1 . E2 . A1 B1 C#2 . | " +
          "D2:2 A2 . D2:2 F#2 . | D2:3 . A1:2 A#1 B1",
        "K.h.b.h.K.h.b.h. K.h.b.h.k.h.S.o.",
      ),
      part(
        "Chorus",
        "Bm Bm E E A A D D",
        "D5:3 C#5:3 B4:2 | ~:2 . F#4 B4 C#5 D5 . | " +
          "B4:2 G#4 A4:2 B4:2 . | B4 . E5:2 D5 C#5 B4 . | " +
          "A4:3 C#5 E5:2 . E5 | G#5 A5:2 G#5 F#5:2 E5:2 | " +
          "D5:3 C#5:3 B4:2 | A4 . F#4:2 A4:3 .",
        stylesBass +
          " | E2 E2 B2 . E2 . G#2 . | E2:2 B1 E2 G#2 . B2 G#2 | " +
          "A1 A1 E2 . A2 . E2 . | A1 E2 A2 . E2 C#2 B1 A1 | " +
          "D2 D2 A2 . D2 . F#2 . | D2:2 A2 . F#2 E2 D2 C#2",
        "K.h.S.h.K.h.S.h. K.h.S.h.Kkh.S.h. K.h.S.h.K.h.S.h. K.h.S.h.K.thSogo",
      ),
      part(
        "Tag",
        "Bm E@8:A",
        stylesCall,
        "B1:2 . B2 F#2 . C#2 . | E2:3 . A1:4",
        "K.h.S.h.K.h.S.h. K...s...x.......",
      ),
    ],
  },
  {
    id: "levitating",
    hookPart: "bass",
    title: "Levitating",
    artist: "Dua Lipa",
    key: "Bm",
    bpm: 103,
    instrument: "synth",
    harmony: "wurlitzer",
    drums: "disco",
    bassDb: 1.5,
    leadSteps: 16,
    bassSteps: 16,
    drumsDb: -1,
    leadDb: 1,
    hook: "Octave bass anticipations and a descending pentatonic answer",
    sections: [
      part(
        "Chorus",
        duaFour,
        "D5 D5 F#5:2 . E5:3 . . E5:2 . E5:2 . | " +
          "E5:2 . E5 . . E5:2 . E5 E5 . E5 . D5 . | " +
          "D5 . F#5:2 . E5:2 . E5:2 . E5 . E5 D5 . | " +
          "B4:3 . . F#5 E5 D5 B4 A4 B4:3 . . .",
        duaBass,
        "K.o.S.h.K.o.S.h. K.o.S.h.K.o.S.th",
      ),
      part(
        "Riff",
        duaChanges,
        "D5:2 . . D5:2 . . C#5:2 . . C#5:2 . . | B5:2 . . B5:2 . . F#5:2 . . F#5:2 . .",
        duaBass,
        "k.t.b.t.k.t.b.t.",
      ),
      part(
        "Verse",
        duaFour,
        "F#4 F#4 F#4 F#4 E4 E4 E4 E4 D4 D4 D4 D4 C#4 C#4 C#4 C#4 | " +
          "B3:2 B3 B3 B3 . A3 . B3:4 .:4 | " +
          "B3:2 . C#4 . D4 D4 D4 E4 . F#4:2 . A4 . F#4 | " +
          "E4:3 . D4:2 B3 . F#4 E4 D4 . B3:3 .",
        "B1:3 B2 .:4 F#2:3 F#3 . . . D#2 | E2:3 E3 .:4 B1:3 B2 . . . A#1",
        "K.h.b.h.K.h.b.h. K.h.b.hhK.h.b.o.",
      ),
      part(
        "Pre-Chorus",
        duaChanges,
        "F#4 . E4 . D4:3 . . . F#4 E4 D4 B3 A3 . | B3:4 . . D4 E4 F#4:2 A4 B4 A4 G4 F#4 .",
        "B1:6 . . F#2:6 . . | E2:6 . . B1:4 .:4",
        "k...c...k...c... k...c...k..tSggo",
      ),
      part(
        "Outro",
        duaFour,
        "F#5:2 . E5 . . E5 . F#5:2 . E5:3 . . | G5:2 . F#5 E5 . D5 . F#5 E5 D5 B4 A4 B4:2 . | " +
          "D5:2 . D5 . F#5 . E5:2 . C#5 . E5:2 . . | E5:2 . G5 . . F#5 E5 D5 B4 A4 B4:4 .",
        duaOctaves +
          " | B1 . B2 . B1 . B2 . F#2 . F#3 . F#2 . F2 . | E2 . E3 . E2 . E3 . F#3 E3 D3 B2 A2 B2:3",
        "K.o.S.o.K.o.S.o. K.o.S.h.K.o.S.th K.o.S.o.K.o.S.o. K.o.S.h.k..s.k..",
      ),
    ],
  },
  {
    id: "espresso",
    title: "Espresso",
    artist: "Sabrina Carpenter",
    key: "Am",
    bpm: 104,
    instrument: "rhodes",
    harmony: "guitar",
    drums: "funk",
    leadSteps: 16,
    bassSteps: 16,
    swing: 0.1,
    harmonyDb: -2,
    hook: "A late Rhodes entrance over clipped guitar sevenths and a moving bass",
    sections: [
      part(
        "Chorus",
        `${coffeeChops} Dm7@10:Dm7 Em7@10:Em7`,
        `${coffeeHook} | .:4 C5:2 C5 . E5:2 . . A4 . A4 B4 | .:4 G4:2 G4 . B4:2 C5 C5 B4 . A4:2`,
        coffeeBass,
        "K.h.S.h.K.h.S.h. K.h.S.thK.h.S.ht",
      ),
      part(
        "Verse",
        "Dm7 Em7 Dm7 Em7",
        ".:8 . . E4 E4 C5:2 G4 . | G4:2 . . A4 . C5 D5 C5:2 . . E4 E4 . . | " +
          "F4 E4 C4 . A3 . G3 . E4:2 . . F4 E4 . C4 | " +
          "G4:2 . . A4 . C5 D5 E5:3 . .:4",
        "D2:3 D2 . . A2 . D3:2 . . F2:2 . . | E2:2 . E2 . . B2 . A1:2 A2 . C2 . G2 .",
        "k.h.b.thk.h.b.ht K.h.b.h.K.thb.ht",
      ),
      part(
        "Pre-Chorus",
        "Dm7@6:Dm7 Em7@6:Em7 Dm7 Em7",
        ".:6 F4:2 A4 . C5 E5:2 D5 . . | .:6 E4:2 G4 . B4 D5:2 C5 . . | " +
          ".:6 A4 . C5 . E5 F5:2 E5 D5 . | C5:3 . B4 . A4:4 . . . D5 A4 .",
        "D2:5 . D3 . F2:5 A2 . . | E2:5 . E3 . A1:4 C2:3 . | D2:6 A2 . F2:4 D3 . A2 . | E2:6 B2 . A1:3 . C2 . . .",
        "K.t.c.t.K.t.c.t. K.t.c.t.K.t.c.gt K.t.c.t.K.t.c.t. k...c...k..g....",
      ),
      part(
        "Return",
        `${coffeeChops} Dm7@10:Dm7 Em7`,
        coffeeHook +
          " | .:4 A4+C5 . C5 . A4+E5:3 . A4 . B4 . | .:4 G4+B4 G4 . . B4 C5 B4 . E4+A4:4",
        `${coffeeBass} | D2:3 D3 . . C3 . A2:2 . F2 D2:3 . | E2:3 E3 . . B2 . A1:4 C2:4`,
        "K.h.S.thK.h.S.h. K.h.S.h.K.thS.ht K.h.S.thK.h.S.h. K.h.S.h.K...c...",
      ),
    ],
  },
  {
    id: "flowers",
    hookPart: "bass",
    title: "Flowers",
    artist: "Miley Cyrus",
    key: "Am",
    bpm: 118,
    instrument: "wurlitzer",
    harmony: "strings",
    drums: "disco",
    bassDb: 2,
    harmonyDb: -4,
    hook: "A skipping A minor bass figure with an octave walk down into the next phrase",
    sections: [
      part(
        "Chorus",
        "Am Dm G C@12:C/B",
        "E4 E4 E4 D4 C4 E4 F4:2 | ~:3 . . A4 G4 . | " + "D4 D4 D4 C4 A3 E4:3 | ~:2 . . G4 E4 C4 .",
        flowersBass,
        "K.o.S.h.K.o.S.h. K.o.S.h.K.o.S.ht",
      ),
      part(
        "Verse",
        "Am Dm G C",
        "C4 B3 A3:3 . . . | C4 . B3 A3:2 . . . | " + "C4 A3 B3:2 . G3 B3 . | G3:2 E3:3 . G3 A3",
        "A1:2 . A1 . C2 E2 C2 | D2:2 . D2 . E2 D2 C2 | " +
          "G1:2 . G1 . A1 D2 G1 | C2:2 . C2 . D2 C2 B1",
        "k...b.h.k...b.h. k.t.b.h.k.t.b.ht",
      ),
      part(
        "Pre-Chorus",
        "Am Dm E7 E7",
        "D4 . D4 . D4 D4 C4 A3 | D4:2 . D4 D4 E4 D4 . | " +
          "B3 . C4 A3 B3:2 . B3 | D4:4 . B3 C4 D4",
        "A1:2 . A1:2 C2 E2 C2 | D2:2 . D2:2 E2 D2 C2 | E2:6 . . | E2:3 . . B1 C2 E2",
        "k.h.b.h.k.h.b.h. k.h.b.h.k.h.b.o. k.......c....... k.......k..gSgto",
      ),
      part(
        "Return",
        "Am Dm G C@12:C/B",
        "C4+E4 E4 E4 D4 C4 E4 D4+F4:2 | ~:2 . A4 . F4 E4 C4 | " +
          "B3+D4 D4 . C4 A3 E4 D4 . | C4+E4:3 . G4 E4 C4:2",
        flowersBass,
        "K.o.S.o.K.o.S.h. K.o.S.o.K.thS.o.",
      ),
      part(
        "Coda",
        "F E7 Am",
        "A4:2 . G4 F4 . E4 D4 | B3:2 . D4 C4 B3 G#3 . | A3+C4+E4:6 . .",
        "F2:3 . C2 A1 C2 F2 | E2:2 E2 . B1 D2 C2 B1 | A1:6 . .",
        "K.h.S.h.K.h.S.h. K.h.S.h.k...g... x...k...........",
      ),
    ],
  },
  {
    id: "die-with-a-smile",
    title: "Die With a Smile",
    artist: "Lady Gaga & Bruno Mars",
    key: "A",
    bpm: 53,
    meter: "6/8",
    instrument: "guitar",
    harmony: "piano",
    drums: "rock",
    drumsDb: -5,
    harmonyDb: -2,
    leadSteps: 12,
    hook: "A guitar call and a harmonized answer in a slow six-eight ballad",
    sections: [
      part(
        "Chorus",
        "Bm7 E C#m7 F#m",
        "A4:4 F#4:2 A4:4 F#4:2 | G#4:3 G#4 G#4:2 A4:2 B4:3 E4 | " +
          "G#4:6 . C#5:2 G#4:3 | F#4:7 . E4:2 C#4:2",
        smileBass,
        smileBeat,
      ),
      part(
        "Verse",
        "Amaj7 Amaj7 Dmaj7 Dmaj7",
        "E4:2 B3 C#4:5 . E4 C#4:2 | C#4:3 . E4:2 F#4:2 G#4:3 F#4 | " +
          "C#4:5 . A3:2 D4 F#4 A4:2 | D4+F#4:4 . E4 C#4:4 . A3",
        "A1:5 E2 | A1:3 E2:2 C#2 | D2:5 A1 | D2:3 A2:2 E2",
        ". . k.....b..... k...h.b...h.",
      ),
      part(
        "Pre-Chorus",
        "Amaj7 C#m7 F#sus4 F#",
        "A3 C#4 B3:2 C#4:4 B3:2 A3:2 | E4:6 C#4:4 . E4 | " +
          "F#4:2 G#4 F#4 G#4:2 F#4:2 B4:3 . | A#4:4 G#4:2 F#4:2 . F#4 F#4:2",
        "A1:3 E2:2 B1 | C#2:3 G#2:2 E2 | F#2:3 C#2:2 F#2 | F#2:3 . C#2 A#1",
        "k...h.b...h. k.h.h.b.h.h. K.h.h.S.h.h. K.h.h.S.ghgo",
      ),
      part(
        "Duet",
        "Bm7 E C#m7 F#m",
        "F#4+A4:4 F#4:2 D4+F#4:2 F#4+A4:2 F#4:2 | E4+G#4:3 . G#4:2 A4:2 G#4+B4:4 | " +
          "E4+G#4:6 C#5:3 G#4:2 . | C#4+F#4:7 . F#4:2 E4:2",
        smileBass,
        "K.r.r.S.r.r. K.r.rkS.r.o.",
      ),
      part(
        "Coda",
        "Bm7 E Amaj7 Dmaj7@6:A",
        "F#4:5 . D4:3 B3 A3:2 | G#3:6 B3:2 C#4 D4 E4:2 | " +
          "C#4+E4:4 G#4:2 E4:2 C#4:3 . | D4+F#4:5 . C#4+E4+A4:6",
        "B1:4 F#2 D2 | E2:3 B1:2 G#1 | A1:4 E2 C#2 | D2:3 A1:3",
        "K.h.h.S.h.h. k...h.S...h. k.....b..... .",
      ),
    ],
  },
  {
    id: "cruel-summer",
    title: "Cruel Summer",
    artist: "Taylor Swift",
    key: "A",
    bpm: 170,
    instrument: "synth",
    harmony: "pad",
    drums: "rock",
    bassStyle: "four-on-floor",
    harmonyDb: -2,
    hook: "A high syncopated chorus over pulsing low synth and a half-time snare",
    sections: [
      part(
        "Chorus",
        "A A C#m C#m F#m F#m D D",
        summerHook +
          " | C#5:3 B4:3 . B4 | . B4 B4 . B4 A4 A4 . | " +
          summerCry +
          " | C#5 E5 C#5 . B4 A4 B4 . | F#4:2 A4:5 .",
        summerBass +
          " | F#2 . F#2 . F#2 . F#2 . | F#2 . C#2 . F#2 . A2 E2 | " +
          "D2 . D2 . D2 . D2 . | D2 . A1 . D2 E2 F#2 .",
        "K.h.h.h.S.h.h.h. K.h.hk.hS.h.h.o. K.h.h.h.S.h.h.h. K.h.h.k.S.h.t.to",
      ),
      part(
        "Verse",
        "D E C#m F#m",
        "B3 B3 . B3 . B3 A3 B3 | B3:2 . B3 B3 . A3 . | " +
          "G#3 A3 . B3 B3 . B3 A3 | F#3 . A3 . E4 . A4 .",
        "D2:3 . A1:2 D2 . | E2:3 . B1:2 E2 . | C#2:3 . G#1:2 B1 . | F#2:3 . C#2:2 F#2 .",
        "k...t...b...t... k..kt...b...t.t.",
      ),
      part(
        "Pre-Chorus",
        "D E C#m F#m",
        "A4 . A4 A4 . E4 . A4 | A4 A4 . E4:2 E4 D4 C#4 | " +
          "G#4 . A4 B4 C#5:2 . C#5 | C#5 . B4 . B4 A4 A4 .",
        "D2 . D2 . A2 . D2 . | E2 . E2 . B2 . E2 . | C#2 . C#2 . G#2 . C#2 . | F#2:3 . .:4",
        "K.h.h.h.S.h.h.h. K.h.h.h.S.h.h.hh K.h.h.h.S.h.h.th k...s...g.......",
      ),
      part(
        "Return",
        "A C#m F#m D@12:A",
        "A4+C#5:3 B4:2 . B4 A4 | G#4+C#5:3 B4:2 . A4 A4 | " +
          "C#5 E5 C#5 . B4 A4 B4 . | F#4:2 A4:3 . A4+E5:2",
        "A1 . A1 . E2 . A1 B1 | C#2 . C#2 . G#2 . C#2 . | F#2 . F#2 . C#2 . F#2 E2 | D2:3 . E2 . A1:2",
        "K.o.h.h.S.h.h.h. K.h.h.khS.h.h.o. K.o.h.h.S.h.t.th K...h...S...x...",
      ),
    ],
  },
];
