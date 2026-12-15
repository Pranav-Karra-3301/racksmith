import { section as part, type Song } from "./score";

const billie = "F#2 C#2 E2 F#2 E2 C#2 B1 C#2";
const bMinor = "B2 F#2 A2 B2 A2 F#2 E2 F#2";
const pocket = "K.h.S.h.K.h.S.h.";
const stabs = "F#4+A4:2 . G#4+B4:2 . . . | A4+C#5:2 . G#4+B4:2 . . .";
const take =
  "F#5 F#5 D5 B4 . B4 . E5 | . E5 . E5 G#5 G#5 A5 B5 | A5 A5 A5 E5 . D5 . F#5 | . F#5 . F#5 E5 E5 F#5 E5";
const takeBass =
  "B1 B2 F#2 B2 B1 B2 F#2 B2 | E2 E3 B2 E3 E2 E3 B2 E3 | A1 A2 E2 A2 A1 A2 E2 A2 | D2 D3 A2 D3 C#2 C#3 A2 C#3";
const teen =
  "F2+C3!:3 F2+C3 F2+C3:2 F2+C3? . Bb2+F3!:3 . Bb2+F3? . Bb2+F3? . | Ab2+Eb3!:3 Ab2+Eb3 Ab2+Eb3:2 Ab2+Eb3? . Db3+Ab3!:3 . Db3+Ab3? . Db3+Ab3? .";
const teenBass = "F1 F1 F1 . Bb1 Bb1 Bb1 Bb1 | Ab1 Ab1 Ab1 . Db2 Db2 Db2 Db2";
const hotel = "Bm F#7 Asus2 E9/G# G D Em7 F#7";
const hotelBass =
  "B2:2 . F#2 | F#2:2 . C#3 | A2:2 . E2 | E2:2 B2 G#2 | G2:2 . D2 | D2:2 A2 F#2 | E2:2 B2 G2 | F#2:2 C#3 A#2";
const latin = "Gm9@14:Gbm9 Fm9@14:Gbm9 Gm9@14:Gbm9 Fm9@14:Gbm9";
const conga = "G2 D2 G3 D2 G2 D2 G3 Gb2 | F2 C2 F3 C2 F2 C2 F3 Gb2";
const horn =
  "D5 . F5 G5 . D5 Bb4 Db5 | C5 . Eb5 F5 . C5 Ab4 Db5 | D5 . F5 A5 . G5 F5 E5 | Eb5 . C5 F5 . G5 F5 Gb5";
// Let the chord sit under the picking. The first two bars leave the high
// B and the A-sharp in the bass ringing for different lengths.
const guitarIntro = [
  "B2+F#3+D4+F#4:2 B3 D4 B3 F#4 B3 D4 B4:4 D4:2 E4+F#4:2",
  "A#3:2 E4 F#4 F#3 C#5 E4 F#4 A#3:8",
  "A3:2 E4 E5 A4:2 B4 A4 A3:2 E4 A4 E3:2 E4 F#4",
  "G#3:2 B4 D4 B3 F#4 D4 D4 B4:8",
  "G3:2 B4 D4 B4 G4 B3 D4 B4:2 G3 G4 A3 B3 D4:2",
  "D3:2 D4 F#4 D4 D5 A3 F#4 F#3:2 D4 F#4 D3:2 A3 F#4",
  "E3:2 B4 D4 B3 G4 B3 G4 B4:2 B3 D4 E3:2 B3 F#4",
  "F#3:2 A#3 E4 E4 F#4 A#3 E4 C#5:6 F#4 E4",
].join(" | ");
// The response uses eighths over the same sixteenth grid.
function eighths(line: string) {
  return line.replace(
    /([A-G][b#]?\d)(?::(\d+))?/g,
    (_, note, n) => `${note}:${2 * Number(n ?? 1)}`,
  );
}
const metro =
  "Ab3+C4!:4 F3:2 C3 . | Bb3!:4 Ab2:2 G2 . | Ab3+C4:4 G3 Eb3 C3:2 | F3 Bb3:3 Ab3 F3:2 .";
// The first answer stays above the F pedal. The sub drops late in bar two
// and stays high on the second pass.
const sub = "F1:2 F1:3 . F1:2 | ~:3 D1 >Db1:2 >C1 Eb1 | F1:2 F1:3 . F1:2 | ~:2 F1:5 .";
const trap = "K.h.h.h.S.h.hkhh K.h.hKhhS.hk.hhh";
const pulse = "A3 E4 E4 E4 E4 E4 | B3 E4 E4 E4 E4 E4 | C4 E4 E4 E4 E4 E4 | B3 E4 E4 E4 E4 E4";
const disco =
  "B3+D4! . B3+D4 . B3+D4:2 A3+D4 . | B3+D4 . B3+D4 . A3+E4:2 B3+D4 . | A3+F#4! . A3+F#4 . A3+F#4:2 A3+E4 . | A3+F#4 . A3+F#4 . A3+E4 B3+E4 . A3+D4";
const discoBass =
  "G1 G2 G1 G2 G1 G2 G1 G2 | G1 G2 G1 G2 G1 A1 B1 A1 | F#1 F#2 F#1 F#2 F#1 F#2 F#1 F#2 | F#1 F#2 F#1 F#2 A1 A2 A1 A2";
const parcels =
  "C2 . G2 C3 Bb2 G2 C2 D2 | Eb2 Bb1 Eb2 . G1 Bb1 Eb2 C2 | F2 . C2 F1 F1 G1 Ab1 A1 | Bb1 . F2 Bb1 Bb1 G1 Bb1 B1";
const scenic =
  "A3 C4 E4 A4 E5 B4 E5 B4 | E5:2 E4 B4 D5:2 G5 D5 | D4 A4 D5 A4 F#4 A4 B4 F#5 | F#5:2 B4 A4 G4 A4 D4 A3";
const scenicChanges = "Am9 Am7@8:G6 Dadd9 D6";

export const featured: Song[] = [
  {
    id: "billie-jean",
    hookPart: "bass",
    title: "Billie Jean",
    artist: "Michael Jackson",
    aliases: ["Billy Jean"],
    key: "F#m",
    bpm: 117,
    instrument: "synth",
    harmony: "strings",
    drums: "funk",
    hook: "Eight-note bass ostinato and clipped string answers",
    sections: [
      part("Bass hook", ". . F#m G#m/F#", `. | . | ${stabs}`, billie, pocket),
      part(
        "Verse",
        "F#m G#m/F# F#m7 G#m/F#",
        stabs,
        billie,
        `${pocket} ${pocket} ${pocket} K.h.S.h.K.h.S.ho`,
      ),
      part(
        "Answer",
        "Bm7 Bm7 F#m G#m/F#",
        `D5:2 . F#5:2 . E5 . | D5:2 . B4:2 . . . | ${stabs}`,
        [bMinor, bMinor, billie, billie].join("|"),
        pocket,
      ),
      part(
        "Lift",
        "D F#m D C#7",
        "F#5:3 A5 . F#5 E5 D5 | C#5:2 . A4:2 . B4 . | D5:2 F#5 E5 D5:2 . A4 | G#4:3 B4 C#5:2 . .",
        "D2 . D2 A2 D3 A2 F#2 A2 | " +
          billie +
          " | D2 . D2 A2 D3 A2 F#2 A2 | C#2 . C#2 G#2 C#3 G#2 B2 G#2",
        `${pocket} K.h.S.h.K.h.Ssho`,
      ),
      part(
        "Return",
        "F#m G#m/F# F#m7 F#m",
        `${stabs} | C#5:2 . D#5:2 . F#5 . | E5:2 . C#5:3 . .`,
        billie,
        pocket,
      ),
    ],
  },
  {
    id: "take-on-me",
    title: "Take On Me",
    artist: "a-ha",
    key: "A",
    bpm: 169,
    instrument: "synth",
    harmony: "pad",
    drums: "rock",
    drumsDb: -2,
    leadDb: 1,
    hook: "Syncopated high synth riff with a rising answer",
    sections: [
      part("Synth riff", "Bm E A D", take, takeBass),
      part("Repeat", "Bm7 E7 A D", take, takeBass),
      part(
        "Verse",
        "Bm E A D",
        "D5:3 C#5 . B4 . D5 | E5:3 . B4 . E5 . | C#5:2 E5 A5 . G#5 F#5 E5 | F#5:4 . D5 C#5 A4",
        takeBass,
      ),
      part(
        "Chorus",
        "A E/G# F#m D A E/G# F#m D",
        "A4:3 E5:3 . . | G#5:6 . . | A4:3 E5:3 . . | F#5:6 . . | C#5:2 E5:4 . . | G#5:3 F#5 E5:3 . | F#5:3 E5 A5:3 . | D6:5 . . .",
        "A1 . A2 . E2 . A2 . | G#1 . G#2 . E2 . G#2 . | F#1 . F#2 . C#2 . F#2 . | D2 . D3 . A2 . D3 .",
      ),
      part("Return", "Bm E A D", take, takeBass),
    ],
  },
  {
    id: "teen-spirit",
    title: "Smells Like Teen Spirit",
    artist: "Nirvana",
    aliases: ["Teen Spirit"],
    key: "Fm",
    bpm: 117,
    instrument: "distguitar",
    harmony: "guitar",
    drums: "rock",
    leadSteps: 16,
    hook: "Muted sixteenth-note scratches between power chords",
    sections: [
      part("Riff", ". . . .", teen, ".", ". . . ............ssss"),
      part("Full band", ". . . .", teen, teenBass, "K.h.S.h.Kkh.S.h. K.h.S.khK.h.S.o."),
      part("Verse", ". . . .", ".:3 C4:5 F4:8 | .", teenBass, "K.h.S.h.K.h.S.h."),
      part("Return", ". . . .", teen, teenBass, "K.r.S.r.Kkr.S.r. K.r.S.krK.r.Ssoo"),
    ],
  },
  {
    id: "superhero",
    title: "Superhero",
    artist: "Metro Boomin & Future",
    aliases: ["heroes and villains", "super hero by metro boomin"],
    key: "Fm",
    bpm: 117,
    instrument: "brass",
    harmony: "choir",
    drums: "trap",
    leadDb: 4,
    drumsDb: -2,
    harmonyDb: -6,
    hook: "Sustained horns over an F pedal and a sliding 808 response",
    sections: [
      part("Horns", "Fm Bbm/F@8:Db Fm Bbm/F", metro, sub, trap),
      part("Drop", "Fm Bbm/F@8:Db Fm Fm", metro, sub, `${trap} K.hh.hhkS.h.hkhh K.h.h.h.S.hhh.h.`),
      part(
        "Break",
        "Db Bbm Fm Fm",
        "Ab4:3 . F4:2 C4 . | Bb3:4 . Db4 C4 . | F3:6 . . | .",
        "Db2:4 .:2 Ab1 . | Bb1:4 .:2 Db2 C2 | F1:7 . | .:4 F1:2 C2 Eb2",
        "k.......s....... . K.h.h.h.S.h.h.h. K.h.h.h.S.hhkhhh",
      ),
      part("Return", "Fm Bbm Fm Fm", metro, sub, trap),
    ],
  },
  {
    id: "hotel-california",
    title: "Hotel California",
    artist: "Eagles",
    key: "Bm",
    bpm: 75,
    instrument: "twelve",
    harmony: "pluck",
    drums: "none",
    bassSteps: 4,
    leadSteps: 16,
    harmonyDb: -17,
    bassDb: -5,
    hook: "A ringing 12-string chord, picked answers and a descending bass line",
    sections: [
      part("Intro", hotel, guitarIntro, "."),
      part(
        "Answer",
        hotel,
        eighths(
          "F#5:2 D5 B4 D5 F#5 E5 D5 | C#5:2 A#4 F#4 A#4 C#5 D5 C#5 | E5:2 C#5 A4 C#5 E5 D5 C#5 | B4:2 G#4 E4 G#4 B4 C#5 B4 | D5:2 B4 G4 B4 D5 C#5 B4 | A4:2 F#4 D4 F#4 A4 B4 A4 | G4 B4 E5:2 G5 F#5 E5 D5 | C#5:2 A#4 C#5 F#5:2 D5 B4",
        ),
        hotelBass,
      ),
    ],
  },
  {
    id: "bohemian-rhapsody",
    title: "Bohemian Rhapsody",
    artist: "Queen",
    key: "Bb",
    bpm: 72,
    instrument: "piano",
    harmony: "piano",
    drums: "none",
    bassSteps: 4,
    harmonyDb: -11,
    bassDb: -3,
    hook: "Ballad piano figure, vocal-shaped answer and inverted chords",
    sections: [
      part(
        "Piano",
        "Bb Bb Gm F7",
        "Bb4+D5 F4 G5+G6 F4 Bb4+D5 F4 D5 F4 | Bb4+D5 F4 G5+G6 F4 Bb4+D5 F4 C5 Bb4 | G4+Bb4 D4 G5+G6 D4 G4+Bb4 D4 Bb4 D5 | A4 C5 F5 C5 A4 C5 Eb5 C5",
        "Bb2:2 Bb1 Bb2 | Bb2:2 Bb1 A1 | G2:2 G1 Bb1 | F2 C2 F2 A2",
      ),
      part(
        "Ballad",
        "Bb Gm Cm F7",
        "D5:2 C5 Bb4 D5:2 F5 . | G5:3 F5 D5:2 . D5 | Eb5:2 D5 C5 Eb5 G5 F5 Eb5 | F5:2 C5 A4 C5 Eb5 D5 C5",
        "Bb2 F2 Bb2 A2 | G2 D2 G2 Bb2 | C2 G2 C3 Eb2 | F2 C2 F2 A2",
      ),
      part(
        "Lift",
        "Bb7 Bb7/Ab Eb Bb/D",
        "D5 F5 Bb5:2 Ab5 G5 F5 D5 | Ab5:2 F5 D5 Bb4 D5 F5 Ab5 | G5:2 Eb5 Bb4 Eb5 G5 Bb5 G5 | F5:2 D5 Bb4 D5 F5 G5 F5",
        "Bb2 F2 Bb2 F2 | Ab2 F2 Ab2 F2 | Eb2 Bb2 Eb3 Bb2 | D2 F2 Bb2 F2",
      ),
      part(
        "Resolve",
        "Cm Db F7 Bb",
        "Eb5:2 C5 G4 C5 Eb5 G5 Eb5 | F5:2 Db5 Ab4 Db5 F5 Ab5 F5 | A5:2 G5 F5 Eb5 D5 C5 A4 | Bb4:2 D5 F5 Bb5:3 .",
        "C2 G2 C3 G2 | Db2 Ab2 Db3 Ab2 | F2 C3 F2 Eb2 | Bb2 F2 Bb1:2",
      ),
    ],
  },
  {
    id: "copacabana",
    hookPart: "bass",
    title: "Copacabana",
    artist: "Barry Manilow",
    aliases: ["at the copa"],
    key: "Gm",
    bpm: 116,
    instrument: "brass",
    harmony: "piano",
    drums: "disco",
    swing: 0.03,
    bassSteps: 8,
    bassDb: 1.5,
    drumsDb: -1.5,
    hook: "Chromatic brass vamp, octave bass and a Latin turnaround",
    sections: [
      part("Vamp", latin, horn, conga),
      part(
        "Answer",
        latin,
        "D5 . G5 A5 . G5 D5 Db5 | C5 . F5 G5 . F5 C5 Db5 | D5 F5 G5 Bb5 . A5 G5 Gb5 | F5 Ab5 G5 F5 . Eb5 C5 Db5",
        conga,
      ),
      part(
        "Verse",
        "Cm9 F13 Bbmaj7 Ebmaj7",
        "G5:2 Eb5 C5 Eb5 G5 Bb5 G5 | A5:2 G5 F5 D5 C5 A4 . | F5:2 D5 Bb4 D5 F5 A5 F5 | G5:2 F5 Eb5 C5 Bb4 G4 .",
        "C2 . G2 C3 . G2 C3 G2 | F2 . C2 F3 . C2 F3 C2 | Bb1 . F2 Bb2 . F2 Bb2 F2 | Eb2 . Bb2 Eb3 . Bb2 Eb3 Bb2",
      ),
      part(
        "Chorus",
        "Fm7 Ab/Bb Ebmaj7 C9",
        "C5:2 C5 Db5 C5:2 Ab4 . | Bb4:2 Bb4 C5 Db5:2 Eb5 . | G5:2 F5 Eb5 Bb4 Eb5 G5 Bb5 | G5:2 E5 G5 Bb5 G5 E5 C5",
        "F2 . C2 F3 . C2 F3 C2 | Bb1 . F2 Bb2 . F2 Bb2 F2 | Eb2 . Bb2 Eb3 . Bb2 Eb3 Bb2 | C2 . G2 C3 . G2 C3 G2",
      ),
      part("Return", latin, horn, conga),
    ],
  },
  {
    id: "interstellar",
    title: "Interstellar",
    artist: "Hans Zimmer",
    aliases: ["cornfield chase"],
    key: "Am",
    bpm: 96,
    meter: "3/4",
    instrument: "organ",
    harmony: "strings",
    drums: "none",
    hook: "Moving inner voice against an E pedal in three",
    sections: [
      part("Pulse", ". . . .", pulse, "F2:6 | G2:6 | A2:6 | G2:6"),
      part(
        "Build",
        "Fmaj7 Fmaj7 G6 G6 Am Am G6 G6",
        "A3 E4 A3 E4 A3 E4 | A3 E4 A3 E4 A3 E4 | B3 E4 B3 E4 B3 E4 | B3 E4 B3 E4 B3 E4 | C4 E4 C4 E4 C4 E4 | C4 E4 C4 E4 C4 E4 | B3 E4 B3 E4 B3 E4 | B3 E4 B3 E4 B3 E4",
        "F2:6 | F2:6 | G2:6 | G2:6 | A2:6 | A2:6 | G2:6 | G2:6",
      ),
      part(
        "Lift",
        "Fmaj7 G6 Am G6",
        "A3+F4 E4 E4 E4 F4 E4 | B3+G4 E4 E4 E4 G4 E4 | C4+A4 E4 E4 E4 A4 E4 | D4+B4 E4 E4 E4 B4 E4",
        "F2 C3 F3 C3 F2 C3 | G2 D3 G3 D3 G2 D3 | A2 E3 A3 E3 A2 E3 | G2 D3 G3 D3 G2 D3",
      ),
      part("Return", "Fmaj7 G6 Am Am", pulse, "F2:6 | G2:6 | A2:6 | A1:6"),
    ],
  },
  {
    id: "one-more-time",
    title: "One More Time",
    artist: "Daft Punk",
    key: "D",
    bpm: 123,
    instrument: "brass",
    harmony: "rhodes",
    drums: "four-on-floor",
    leadDb: 2,
    drumsDb: -1,
    hook: "Chopped horn stabs over alternating G and F-sharp bass",
    sections: [
      part("Horns", "G G D/F# D/F#", disco, discoBass),
      part(
        "Chant",
        "Gmaj7 A F#m7 A",
        "B4:2 . D5:2 . E5 D5 | B4:4 . . A4 . | A4:2 . D5:2 . E5 D5 | A4:4 . F#4 A4 .",
        "G1 G2 G1 G2 G1 G2 G1 G2 | A1 A2 A1 A2 A1 A2 B1 A1 | F#1 F#2 F#1 F#2 F#1 F#2 F#1 F#2 | A1 A2 A1 A2 A1 A2 A1 A2",
      ),
      part(
        "Bridge",
        "G D/F# Em7 G/A",
        "B4:4 A4:2 . . | F#4:4 A4 D5 . . | E5:4 B4:2 . . | D5:2 E5 D5 B4:2 A4 .",
        "G1:3 G2 G1 . D2 . | F#1:3 F#2 F#1 . A1 . | E1:3 E2 E1 . B1 . | A1:3 A2 A1 . F#1 .",
      ),
      part("Return", "G G D/F# D/F#", disco, discoBass),
    ],
  },
  {
    id: "tieduprightnow",
    hookPart: "bass",
    title: "Tieduprightnow",
    artist: "Parcels",
    aliases: ["tied up right now"],
    key: "Cm",
    bpm: 102,
    instrument: "guitar",
    harmony: "rhodes",
    drums: "disco",
    swing: 0.06,
    bassDb: 1.5,
    drumsDb: -1,
    hook: "Clipped funk guitar and a climbing bass pickup",
    sections: [
      part(
        "Chops",
        "Cm7 Eb6 Fm7 Bb7",
        "G4+Bb4 . . Eb4+G4 . G4+Bb4 . G4 | G4+Bb4 . . Bb4+C5 . G4 . Eb4 | Ab4+C5 . . C5+Eb5 . F4 . Ab4 | F4+Ab4 . . D4+F4 . F4 . Bb4",
        parcels,
      ),
      part(
        "Break",
        "Cm7 Eb6 Fm7 Bb7",
        ". | . G4 . Bb4 G4 . Eb4 . | . | F4 . D4 F4 . G4 . Bb4",
        parcels,
      ),
      part(
        "Chorus",
        "Cm7 Eb6 Fm7 Bb7",
        "C5:2 G4 . Eb4 G4 Bb4 . | C5:2 Bb4 G4 . Eb4 . G4 | Ab4:2 C5 . Eb5 C5 Ab4 . | Bb4:2 F4 . G4 F4 D4 .",
        parcels,
      ),
    ],
  },
  {
    id: "mesmerised",
    title: "Mesmerised",
    artist: "Scenic",
    aliases: ["mesmerized by scenic"],
    key: "D",
    bpm: 117,
    instrument: "arp",
    harmony: "pad",
    drums: "disco",
    swing: 0.04,
    drumsDb: -1.5,
    hook: "An A minor arpeggio rises to high E, then falls back through G to D",
    sections: [
      part(
        "Arp",
        scenicChanges,
        scenic,
        "A2:2 A2 E2 A2:2 . G2 | A2:2 A2 E2 G2:2 . A2 | D2:2 D3 D2 . A2 . D2 | D2 A2 D3 . D2 A2 D2 E2",
      ),
      part(
        "Break",
        "Am7 Am9@8:G D D6",
        "A3+C4:4 E5:3 G4 | E5:4 D5:2 G5:2 | D4+D5:4 A4:2 B4 F#5 | F#5:3 . . . D4 A3",
        ". | . | G2 . . D2:3 . . | . . . . . . D2 E2",
      ),
      part(
        "Return",
        scenicChanges,
        scenic,
        "A2 E2 A2 . A2 E2 A2 G2 | A2 E2 A2 . G2 D2 G2 A2 | D2 A2 D3 . D2 A2 D3 . | D2 A2 D3 . D2:4",
      ),
    ],
  },
];
