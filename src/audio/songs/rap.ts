import { section as part, type Song } from "./score";

// Keep the gaps between piano attacks clear of sustained chords.
const piano =
  "Eb3+Eb4! Eb3+Eb4 . E3+E4 Eb3+Eb4! . . E3+E4 | Ab2+Ab3! Ab2+Ab3 . E3+E4 Eb3+Eb4 . . .";
const punches = "Db1 D1 Eb1:3 . Db1:2 | Db1:3 Gb1 F1:3 .";
const stomp = "K.h.h..kS.h.h.h. K.h.h.h.S.hk.hhh";

// Thumb and upper string fall on adjacent sixteenths. The second pair is delayed.
const plucks = "G4 B4:3 . E4 F#4 G4 B4:4 .:4 | G4 B4:3 .:2 E4 F#4 G4 B4:4 .:3";
const haze = "Am7@8:Bm7 Cmaj7 Am7@8:Bm7 D";
const slide = "A1:4 B1:4 | C2:6 . G1 | A1:4 B1:4 | D2:5 . D2 >A1";

// A sustained call, a close-spaced high turn, then the low pickup back into D.
const flute = "D4:5 . F4 G4 | A4!:2 F4 G4:2 A4 G4 F4 | E4:3 E4 D4:2 C4 A3 | D4:6 . .";
const minorTurn = "Dm Dm@8:Gm Am Dm";
const lowTurn = "D1:5 . D1 . | D1:4 . D1:3 | D1:6 . D1 | D1:4 B0:3 .";

// The string figure moves by a semitone while the low B holds under both chords.
const strings =
  "F#5!:2 . F#5:2 . F#5:2 G5!:2 . F#5:2 .:3 | F#5!:2 . F#5:2 .:3 G5!:2 . F#5:2 . F#5:2";
const stabs = "Bm@4:.@8:Em/B@11:. Bm@4:.@8:Em/B@11:. Bm@4:.@8:Em/B@11:. Bm@3:.@8:Em/B@10:.";
const bounce = "B1! . B1 F#2 . B1 . F#1 | B0:3 . . B1 F#2 .";
const snaps = "K.h.c.hK..h.c.h. K.h.c.h.k..hc.hh";

// Play the organ chords as short lead hits so the offbeats remain open.
const organD = "Bb3+D4+F4+A4! . . Bb3+D4+F4+A4 . . F4+A4 .";
const organA = "A3+C4+E4+G4! . . A3+C4+E4+G4 . . E4+G4 .";
const organ = [organD, organD, organA, organA].join(" | ");
const bass = "D1:3 . D2 . A1 C2 | D1:3 . F2 . A1 C2 | A1:3 . E2:2 . A1 | A1:3 . . E2 . C2";
const box = "k.t.b.thk.t.b.t. k.t.b.thk..tb.th";

export const rap: Song[] = [
  {
    id: "humble",
    title: "HUMBLE.",
    artist: "Kendrick Lamar",
    key: "Ebm",
    bpm: 150,
    instrument: "piano",
    harmony: "synth",
    harmonyDb: -13,
    drums: "trap",
    leadDb: 1.5,
    hook: "Clipped piano octaves, a semitone pickup and low 808 punches",
    sections: [
      part("Hook", ". . . .", piano, punches, `${stomp} K.h.h.h.S..kh.hh K..kh.h.S.hk.h.o`),
      part(
        "Verse",
        ". . . .",
        "Eb3! Eb3 . E3 Eb3 . . . | Ab2 Ab2 . . Eb3 . . E3 | Eb3 Eb3 . E3 Eb3 . . E3 | Ab2 . . . Eb3:2 . .",
        "Eb1:4 . . Bb1 . | Ab1:3 . Eb1:3 . | Eb1:5 . Eb1 . | Ab1:2 . . Eb1:2 . .",
        "K...h.h.S...h.h. K.h...h.S.h.k.h. K.h.h..kS.h.h.h. k.......s.......",
      ),
      part(
        "Break",
        ". Abm@4:. . Ebm@4:.",
        ". | Ab2+Ab3! . . E3 Eb3 . . . | Eb4? . Eb4? . . . E4 Eb4 | Eb3+Eb4!:2 . . . . . E3",
        "Eb1:6 . . | Ab1:3 . . . . . | . | Eb1:4 . . Bb1 .",
        "k.......s....... ....h...S...h... ..h...h...h...h. K.h.h.h.S.hh.hhh",
      ),
      part(
        "Return",
        ". . . Abm@4:.@8:Ebm@10:.",
        piano,
        punches,
        "K.h.h.hhS.h.hhho K.h.k.h.S.hk.hhh K.h.h.hkS.h.h.h. K.h...h.S.......",
      ),
    ],
  },
  {
    id: "goosebumps",
    title: "goosebumps",
    artist: "Travis Scott",
    key: "Em",
    bpm: 130,
    instrument: "pluck",
    leadDb: 4,
    harmony: "pad",
    harmonyDb: -6,
    drums: "trap",
    leadSteps: 16,
    swing: 0.025,
    hook: "A high plucked answer over hazy chords and a bending sub",
    sections: [
      part(
        "Hook",
        haze,
        plucks,
        ". | . | A1:4 B1:4 | D2:6 . >A1",
        ". ....h...s...h.hh K.h.h.h.S.hh.k.h K.h..kh.S.h.h.hh",
      ),
      part(
        "Verse",
        haze,
        `${plucks} | F#4 A4:3 .:4 E4 F#4 G4 A4:3 .:2 | F#4 B4:4 .:3 D#4:2 E4:2 F#4:3 .`,
        slide,
        "K.h...h.S.h.hk.h K.h.h.h.S..hh.hh K..hh.h.S.h.h.h. K.h.h.k.S.hhh.h.",
      ),
      part(
        "Break",
        "Cmaj7 Am7 D@8:. B7",
        "E5:4 .:4 B4:4 .:4 | C5:2 B4:2 G4:4 .:8 | . | .:4 D#4 E4 F#4 G4 B4:5 .:3",
        "C2:6 . . | A1:4 . E2:2 . | . | B1:4 . F#1:2 B1",
        "k.......s...h... k.h.....s.....h. ....t.......t... k...h...S.h.hhho",
      ),
      part(
        "Return",
        haze,
        plucks,
        slide,
        "K.h.h.h.S.hh.k.h K.h..kh.S.h.h.hh K.h.h.h.S.hk.h.h K...h...s.......",
      ),
    ],
  },
  {
    id: "mask-off",
    title: "Mask Off",
    artist: "Future",
    key: "Dm",
    bpm: 150,
    instrument: "flute",
    harmony: "strings",
    harmonyDb: -8,
    drums: "trap",
    hook: "Flute rising above low strings and a half-time trap kit",
    sections: [
      part(
        "Flute hook",
        minorTurn,
        flute,
        ". | . | D1:6 . C2 | D1:4 B0:3 .",
        ". ............h.h. K.h.h.h.S.h.h.h. K.h.h.h.S.h.hkho",
      ),
      part(
        "Verse",
        minorTurn,
        flute,
        lowTurn,
        "K.h.h.h.S.h.h.h. K.h.h.h.S.hk.hhh K.h.h.k.S.h.h.h. K.hhh.h.S.h.hkhh",
      ),
      part(
        "Break",
        "Dm Gm Am Dm",
        "D4:4 . . A3 C4 | D4:3 G4:2 . F4 D4 | E4:4 . C4:2 A3 | D4:3 . A3:2 . .",
        "D2:6 . . | G1:5 . A1 . | A1:3 . . . . . | .",
        "k.......s...h... k...h...S...h... k.......s....... ..h.h.h...h.hhho",
      ),
      part(
        "Return",
        minorTurn,
        flute,
        lowTurn,
        "K.h.h.h.S.h.hkhh K.h.hk.hS.h.h.hh K.h.h.h.S.hkh.h. K.h.....s.......",
      ),
    ],
  },
  {
    id: "not-like-us",
    title: "Not Like Us",
    artist: "Kendrick Lamar",
    key: "Bm",
    bpm: 101,
    instrument: "strings",
    harmony: "brass",
    harmonyDb: -9,
    drums: "boom-bap",
    bassStyle: "trap",
    leadSteps: 16,
    swing: 0.065,
    leadDb: 2,
    hook: "Short high string replies, handclaps and a bouncing B pedal",
    sections: [
      part("Hook", stabs, strings, bounce, `${snaps} K.h.c.hK..h.c.hk K.h.c.k.K..hc.go`),
      part(
        "Verse",
        ". . Bm@4:.@8:Em/B@11:. Bm@4:.",
        `F#5:2 . F#5:2 .:3 G5:2 .:6 | .:3 F#5:2 . F#5:2 G5:2 . F#5:2 .:3 | ${strings}`,
        `B1 . B1 . . B1 . . | B1 . . F#2 . B1 . F#1 | ${bounce}`,
        "k.h.c.h...h.c.h. K.h.c..kk.h.c.h. K.h.c.h...h.c.hk K.h.c.h.k..hc.hh",
      ),
      part(
        "Break",
        "G Bm/F#@8:F#7",
        "B4:3 D5:3 B4:2 D5:4 .:2 B4:2 | F#5:4 D5:2 B4:2 C#5:4 .:4",
        "G1:6 . . | F#1:4 . . F#2 .",
        "....c.......c... k...c...k...c.go",
      ),
      part(
        "Return",
        stabs,
        strings,
        bounce,
        "K.h.c.hK..h.c.ho K.h.c.h.K.h.c.hh K.h.c.hh..h.c.h. K...c..kk...c...",
      ),
    ],
  },
  {
    id: "hotline-bling",
    title: "Hotline Bling",
    artist: "Drake",
    key: "Dm",
    bpm: 135,
    instrument: "organ",
    harmony: "rhodes",
    harmonyDb: -12,
    drums: "bossa",
    bassStyle: "trap",
    swing: 0.035,
    drumsDb: -1.5,
    leadDb: 1.5,
    hook: "Short organ chords, bossa rhythm box and a rocking low bass",
    sections: [
      part(
        "Hook",
        ". . Am7@3:. .",
        organ,
        ". | D1:5 . A1 C2 | A1:3 . E2:2 . A1 | A1:3 . . E2 . C2",
        box,
      ),
      part(
        "Verse",
        ". . . .",
        `${organD} | Bb3+D4+F4+A4 . . D4+F4+A4 . F4 . D4 | ${organA} | A3+C4+E4+G4 . . C4+E4+G4 . . G4 E4`,
        bass,
        "K.t.b.thS.t.b.t. K.t.b.thS..tb.tk K.t.b.thS.t.b.t. K.t.b.thS.ktb.to",
      ),
      part(
        "Bridge",
        "Bbmaj7/D Am7 C/G D/A",
        "D4:3 F4 . A4:2 . | C4:3 E4 . G4:2 . | E4:2 . G4 E4 . C4 . | F#4:3 . A4 . E4 D4",
        "D2:4 . A1:2 . | A1:4 . E2:2 . | G1:3 . C2:3 . | A1:4 D2 . E2 .",
        "k.t.b...s.t.b... k.t.b...s..tb.t. k...b...k...b... ....b.ths.t.b.th",
      ),
      part(
        "Return",
        "Bbmaj7/D@3:. . Am7@3:. .",
        organ,
        bass,
        `K.t.b.thS.t.b.t. K.t.b.thS..tb.th ${box}`,
      ),
    ],
  },
];
