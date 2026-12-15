import { section as part, type Song } from "./score";

const seven = "E2:3 E2 G2:2 E2 D2 | C2:4 B1:4";
const sevenReply = "E2:3 E2 G2:2 E2 D2 | C2 D2 C2 B1:5";
const sevenLead = "E3:3 E3 G3:2 E3 D3 | C3:4 B2:4";
const dust = "E1:2 .:2 E1:2 .:2 E1:2 .:5 E1? | E1 . E1 . G1 . E1 A1:3 .:6";
const sweet = "C2 C3 G2 C3 C2 C3 G2 C3 | Ab1 Ab2 Eb2 Ab2 G1 G2 D2 G2";
const less =
  "C#2:3 C#2 C#2:2 .:2 C#3:2 >D#3:2 C#3:3 . | C#3:2 >D#3:2 C#3:3 . B2:4 G#2:3 . | E2:3 E2 E2:2 .:2 E3:2 >F#3:2 E3:3 . | G#1:4 C#3:2 >D#3:2 C#3:2 B2:2 G#2:2 B2:2";
const slash = "C#4 C#5 G#4 F#4 F#5 G#4 F5 G#4";
const purple =
  "D3+G3:2 F3+Bb3:2 G3+C4:3 D3+G3 | . F3+Bb3 . Ab3+Db4 G3+C4:4 | D3+G3:2 F3+Bb3:2 G3+C4:3 F3+Bb3 | . D3+G3:6 .";
const beat =
  "Eb2:2 Gb2 Bb2 Eb3 Db3:2 Bb2>Db3 | Db3 Bb2 Ab2 . Ab2 . . . | Eb2:2 Gb2 Bb2 Eb3 Db3:2 Bb2>Db3 | Db3 Bb2 Ab2:4 . .";
const crazy = "F#2 F#2 C#3 F#2 D3 F#2 C#3 F#2 | B2 A2 G#2 A2 B2 A2 G#2 E2";
const sand = "E2:2 E3 G3 Bb2 A2:2 E3";
const smooth = ".:2 A1:2 A1:2 E1 A1 B1:2 B1:2 .:2 A1 B1 | C2:2 C2:2 .:2 A1 C2 B1:2 G1:2 .:2 A1:2";
const bee = "F2 . F2 Ab2 Bb2 . C3 Eb3 | F3 Eb3 C3 Bb2 Ab2 . F2 .";
const lucky =
  "B1 . B2 A2 B2 . F#2 A2 | D2 . D3 C#3 D3 . F#2 A2 | F#1 . F#2 E2 F#2 . C#2 E2 | E2 . E3 D3 E3 . F#2 A2";
const nile =
  ". F#4+A4 . D4+F#4 . F#4+A4 F#4+A4 . | . F#4+A4 . D4+A4 . F#4+A4 F#4+A4 . | . A4+C#5 . F#4+A4 . A4+C#5 A4+C#5 . | . G#4+B4 . E4+G#4 . G#4+B4 G#4+B4 .";

export const riffs: Song[] = [
  {
    id: "seven",
    hookPart: "bass",
    title: "Seven Nation Army",
    artist: "The White Stripes",
    aliases: ["7 nation army"],
    key: "Em",
    bpm: 124,
    instrument: "distguitar",
    harmony: "guitar",
    drums: "rock",
    hook: "Seven-note octave riff with the extra turnaround",
    sections: [
      part("Riff", ". . . .", ".", `${seven} | ${sevenReply}`, "k...k...k...k..."),
      part("Band", ". . . .", sevenLead, `${seven} | ${sevenReply}`, "K.h.S.h.K.h.S.h."),
      part(
        "Break",
        "G G A A",
        "G2+D3:2 G2+D3 . G2+D3:2 G2+D3 . | G2+D3:2 . G2+D3 G2+D3 . G2+D3 . | A2+E3:2 A2+E3 . A2+E3:2 A2+E3 . | A2+E3:3 . A2+E3:2 . .",
        "G1 . G1 . G1 . G1 . | G1 . G1 . G1 . G1 . | A1 . A1 . A1 . A1 . | A1 . A1 . A1 . . .",
        "K.h.S.h.K.h.S.h. K.h.S.h.K.h.ssss",
      ),
      part(
        "Return",
        "Em . Em .",
        `${sevenLead} | E3:3 E3 G3:2 E3 D3 | C3 D3 C3 B2:5`,
        `${seven} | ${sevenReply}`,
        "K.r.S.r.K.r.S.r.",
      ),
    ],
  },
  {
    id: "dust",
    tuningCents: 59,
    bassDb: 3,
    drumsDb: -2,
    hookPart: "bass",
    title: "Another One Bites the Dust",
    artist: "Queen",
    key: "Em",
    bpm: 110,
    instrument: "guitar",
    harmony: "rhodes",
    drums: "funk",
    bassSteps: 16,
    hook: "Three spaced low Es and a syncopated G–A answer",
    sections: [
      part("Bass", ". . . .", ".", dust, "K.h.S.h.K.h.S.h."),
      part(
        "Guitar",
        "Em . Em .",
        ". . G4+B4 . . G4+B4 . E4+A4 | . . G4+B4 . . . E4 G4",
        dust,
        "K.h.S.h.K.h.S.h.",
      ),
      part(
        "Break",
        "Am Am B7 B7",
        "C5:2 B4 A4 . G4 . E4 | C5:3 . A4 . C5 . | D#5:2 . F#5 . B4 A4 . | F#4:2 . . . F#4 A4 B4",
        "A1:4 A1:4 A1 . A1 A1 C2 . D2 . | A1:4 A1:4 A1 . A1 A1 D2 . C2 . | B1:4 B1:4 B1 . B1 B1 D#2 . F#2 . | B1:4 B1:4 B1:4 . . G2 A2",
        "K.h.S.h.K.h.S.ho",
      ),
      part("Return", ". Em . Em", "E4 . . . E4 G4 A4 . | .", dust, "K.h.S.h.K.h.S.h."),
    ],
  },
  {
    id: "sweet",
    hookPart: "bass",
    title: "Sweet Dreams (Are Made of This)",
    aliases: ["sweet dreams"],
    artist: "Eurythmics",
    key: "Cm",
    bpm: 125,
    instrument: "synth",
    harmony: "pad",
    drums: "four-on-floor",
    drumsDb: -1.5,
    hook: "Octave synth bass and descending C minor responses",
    sections: [
      part(
        "Bass",
        ". . Cm .",
        ". | . | G4 C5 G4 Eb5 C5 G4 Eb5 C5 | Ab4 C5 Eb5 C5 G4 B4 D5 B4",
        sweet,
      ),
      part(
        "Lead",
        "Cm . Cm .",
        "G4:2 C5 . G4:2 Eb5 C5 | Ab4:2 C5 . G4 F4 D4 . | C5:2 C5 Bb4 G4 . Eb4 . | F4:2 G4 . D4 G4 B4 .",
        sweet,
      ),
      part(
        "Lift",
        "Ab G Cm Eb6 Fm Ab G G",
        "C5:3 Bb4 Ab4 . Eb5 . | B4:3 . D5:2 . . | C5:2 G4 Eb4 C5:2 . . | Bb4:2 G4 . Eb4 G4 . . | Ab4:2 C5:2 F5:2 Eb5 C5 | C5:3 Eb5:3 . . | B4:4 . D5 G5 . | G4:4 . . . .",
        "Ab1 . Ab2 . Eb2 . Ab2 . | G1 . G2 . D2 . G2 . | C2 . C3 . G2 . C3 . | Eb2 . Eb3 . Bb2 . Eb3 . | F2 . F3 . C3 . F3 . | Ab1 . Ab2 . Eb2 . Ab2 . | G1 . G2 . D2 . G2 . | G1:4 . . . .",
      ),
      part("Return", "Cm . Cm .", "G4 C5 G4 Eb5 C5 G4 Eb5 C5 | Ab4 C5 Eb5 C5 G4 B4 D5 B4", sweet),
    ],
  },
  {
    id: "less",
    hookPart: "bass",
    title: "The Less I Know the Better",
    artist: "Tame Impala",
    aliases: ["less i know the better"],
    key: "C#m",
    bpm: 117,
    instrument: "guitar",
    harmony: "pad",
    drums: "psych",
    bassSteps: 16,
    swing: 0.04,
    drumsDb: -1.5,
    hook: "Sliding psych bass with a high guitar reply",
    sections: [
      part("Bass", ". . E G#m", ". | . | G#4:2 . B4 . G#4 . E4 | B4:3 . G#4 . . .", less),
      part(
        "Verse",
        "C#m C#m@8:B E G#m",
        ". E4 C#4 . E4:2 G#4 . | B4:3 . F#4:2 . . | E4:2 . G#4 B4:2 G#4 . | B4 . D#5 . B4 G#4 . .",
        less,
      ),
      part(
        "Lift",
        "E C#m B A",
        "E5:2 B4 . G#4:2 . B4 | C#5:3 . E5:2 . C#5 | B4:2 F#4 . D#4:2 . F#4 | E4:3 C#4 . E4:2 .",
        "E2:4 E3:2 .:2 B2:2 .:2 E2:2 G#2:2 | C#2:4 C#3:2 .:2 G#2:2 .:2 C#2:2 B1:2 | B1:4 B2:2 .:2 F#2:2 .:2 B1:2 A1:2 | A1:4 A2:2 .:2 E2:2 .:2 A1:2 B1:2",
      ),
      part("Return", "C#m C#m@8:B E G#m", ".", less),
    ],
  },
  {
    id: "sc",
    title: "Sweet Child O' Mine",
    artist: "Guns N' Roses",
    aliases: ["sweet child of mine", "sweet child o mine"],
    key: "Db",
    bpm: 126,
    instrument: "distguitar",
    harmony: "guitar",
    drums: "rock",
    hook: "Wide string skips in the half-step-down opening riff",
    sections: [
      part(
        "Intro",
        ". . . .",
        slash +
          " | " +
          slash +
          " | Eb4 C#5 G#4 F#4 F#5 G#4 F5 G#4 | Eb4 C#5 G#4 F#4 F#5 G#4 F5 G#4",
        ".",
        ".",
      ),
      part(
        "Answer",
        "Gb Gb Db Db",
        "F#4 C#5 G#4 F#4 F#5 G#4 F5 G#4 | F#4 C#5 G#4 F#4 F#5 G#4 F5 G#4 | " +
          slash +
          " | " +
          slash,
        "Gb2 . Db3 . Gb2 . Db3 . | Gb2 . Db3 . Gb2 . Db3 . | Db2 . Ab2 . Db2 . Ab2 . | Db2 . Ab2 . Db2 . Ab2 .",
        "K.h.S.h.K.h.S.h.",
      ),
      part(
        "Chorus",
        "Ab B Db Db",
        `Ab4:2 Bb4:2 C5:2 . Db5 | B4:2 . Gb4 . B4 . Db5 | F5:3 Db5 . Ab4:2 . | ${slash}`,
        "Ab1 . Ab2 . Eb2 . Ab2 . | B1 . B2 . F#2 . B2 . | Db2 . Db3 . Ab2 . Db3 . | Db2 . Db3 . Ab2 . Db3 .",
        "K.r.S.r.Kkr.S.r.",
      ),
    ],
  },
  {
    id: "smoke",
    title: "Smoke on the Water",
    artist: "Deep Purple",
    key: "Gm",
    bpm: 112,
    instrument: "distguitar",
    harmony: "organ",
    drums: "rock",
    hook: "Parallel fourths, including the flat-five detour",
    sections: [
      part("Guitar", ". . . .", purple, ".", ". . h.h.h.h.h.h.h.h. h.h.h.h.h.h.h.h."),
      part(
        "Band",
        ". . . .",
        purple,
        "G1 G1 G1 G1 G1 G1 G1 G1 | G1 G1 G1 G1 G1 G1 G1 F1",
        "K.h.S.h.K.h.S.h.",
      ),
      part(
        "Chorus",
        "C Ab Gm Gm",
        "G4:2 E4 . C4 . E4 G4 | Ab4:3 . Eb4:2 . . | G4:3 F4 D4 Bb3 . . | D3+G3:2 F3+Bb3:2 G3+C4:2 F3+Bb3:2",
        "C2 C2 G2 C3 C2 C2 G2 C3 | Ab1 Ab1 Eb2 Ab2 Ab1 Ab1 Eb2 Ab2 | G1 G1 D2 G2 G1 G1 D2 G2 | G1 G1 D2 G2 G1 . G1 .",
        "K.r.S.r.Kkr.S.r. K.r.S.r.K.r.Ssss",
      ),
      part("Return", ". . . .", purple, "G1 G1 G1 G1 G1 G1 G1 G1", "K.h.S.h.K.h.S.h."),
    ],
  },
  {
    id: "beat",
    title: "Beat It",
    artist: "Michael Jackson",
    key: "Ebm",
    bpm: 139,
    instrument: "distguitar",
    harmony: "synth",
    drums: "rock",
    hook: "Syncopated ascending guitar line and two different cadences",
    sections: [
      part("Riff", ". . . .", beat, "Eb2 . Gb2 Bb2 Eb3 Db3 Bb2 . | Bb2 Ab2:3 . . . ."),
      part("Band", "Ebm Db Ebm Db", beat, "Eb2 . Eb2 Bb1 Eb2 . Bb1 . | Db2 . Db2 Ab1 Db2 . Ab1 ."),
      part(
        "Break",
        "B Db Ebm Db",
        "Gb4 . Eb4 . B3 . Db4 Eb4 | F4:2 . Ab4 . F4 . Db4 | Gb4:2 Eb4 . Bb3:2 . Eb4 | F4 Ab4 . F4 Db4 . Bb3 .",
        "B1 . B2 . Gb2 . B2 . | Db2 . Db3 . Ab2 . Db3 . | Eb2 . Eb3 . Bb2 . Eb3 . | Db2 . Db3 . Ab2 . Db3 .",
      ),
      part("Return", ". . . .", beat, "Eb2 . Gb2 Bb2 Eb3 Db3 Bb2 . | Bb2 Ab2:3 . . . ."),
    ],
  },
  {
    id: "crazy",
    title: "Crazy Train",
    artist: "Ozzy Osbourne",
    key: "F#m",
    bpm: 138,
    instrument: "distguitar",
    harmony: "guitar",
    drums: "rock",
    hook: "Palm-muted low F-sharp under a moving eighth-note riff",
    sections: [
      part("Riff", ". . . .", crazy, "F#1:4 F#1:4 | B1:2 A1:2 B1:2 E2:2"),
      part("Band", "F#m . F#m .", crazy, crazy),
      part(
        "Verse",
        "A E/G# D/F# A",
        "A2 A2 C#4+E4 A2 A2 A2 C#4+E4 A2 | G#2 G#2 B3+E4 G#2 G#2 G#2 B3+E4 G#2 | F#2 F#2 A3+D4 F#2 F#2 F#2 A3+D4 F#2 | A2 A2 C#4+E4 A2 E3 D3 C#3 B2",
        "A1 . A1 . A1 . A1 . | G#1 . G#1 . G#1 . G#1 . | F#1 . F#1 . F#1 . F#1 . | A1 . A1 . E2 . D2 .",
      ),
      part("Return", ". . . .", crazy, "F#1 . F#1 . F#1 . F#1 . | B1 A1 G#1 A1 B1 A1 G#1 E1"),
    ],
  },
  {
    id: "sand",
    title: "Enter Sandman",
    artist: "Metallica",
    key: "Em",
    bpm: 123,
    instrument: "guitar",
    harmony: "distguitar",
    drums: "rock",
    hook: "Low open E and a tritone pull back to A",
    sections: [
      part("Intro", ". . . .", sand, ".", "."),
      part(
        "Build",
        ". . Em Em",
        sand,
        "E1:4 E1:4 | E1:4 Bb1 A1 E2 .",
        "k...k...k...k... k...k...k...ssss",
      ),
      part(
        "Riff",
        ". . . .",
        "E2+B2 . E2 E2 E3 G3 Bb2 A2 | E2+B2 . E2 E2 Bb2+F3 A2+E3 E2+B2 . | E2+B2 . E2 E2 E3 G3 Bb2 A2 | F#2+C#3 . G2+D3 . F#2+C#3 . G2+D3 .",
        "E1 . E1 E1 E2 G2 Bb1 A1 | E1 . E1 E1 Bb1 A1 E1 . | E1 . E1 E1 E2 G2 Bb1 A1 | F#1 . G1 . F#1 . G1 .",
        "K.h.S.h.Kkh.S.h. K.h.S.h.K.h.S.o.",
      ),
      part("Return", "Em . Em .", sand, "E1 . E1 . E1 . E1 .", "K.r.S.r.Kkr.S.r."),
    ],
  },
  {
    id: "smooth",
    tuningCents: 40,
    bassDb: 2,
    leadDb: -1,
    drumsDb: -3,
    hookPart: "bass",
    title: "Smooth Criminal",
    artist: "Michael Jackson",
    key: "Am",
    bpm: 118,
    instrument: "synth",
    harmony: "strings",
    drums: "funk",
    bassSteps: 16,
    hook: "Offbeat A bass pickup and a quick climb to C",
    sections: [
      part(
        "Bass",
        ". . Am Am",
        ". A2 A2 E2/A2 B2 B2 . A2/B2 | C3 C3 . A2/C3 B2 G2 . A2 | A4 . E5 . . C5 B4 . | A4 . E5 . . B4 C5 .",
        smooth,
      ),
      part("Verse", "Am Am Am Am", "C5 B4 A4 A4 . E4 A4 . | C5 B4 A4 . A4 . G4 .", smooth),
      part(
        "Pre-Chorus",
        "F Ab@8:F F Ab@8:F F Ab@8:F F E7",
        "A3+C4:2 . C4 . A3+C4:2 . | Ab3+Eb4:3 . A3+C4:2 . . | A3+C4:2 . C4 . A3+C4:2 . | Ab3+Eb4:3 . A3+C4:2 A3 G3 | A3+C4:2 . C4 . A3+C4:2 . | Ab3+Eb4:3 . A3+C4:2 . . | A3+C4:3 . A3+C4:3 . | G#3+D4:3 . D4:2 E4 .",
        ".:2 F1:2 F1:2 .:2 F2:4 F1:2 C1:2 | Ab1:6 G1:2 F1:4 .:2 F1:2 | .:2 F1:2 F1:2 .:2 F2:4 F1:2 C1:2 | Ab1:6 G1:2 F1:4 .:2 C2:2 | .:2 F1:2 F1:2 .:2 F2:4 F1:2 C1:2 | Ab1:6 G1:2 F1:4 .:2 F1:2 | F1:4 F1:2 C2:2 F1:4 F1:2 C2:2 | E1:4 .:4 E1:4 E1:2 G#1:2",
      ),
      part(
        "Chorus",
        "Am@8:G F@8:E7 Am@8:G F@8:E7",
        "A4 E4 A4 . G4 D4 G4 . | F4 C4 F4 . E4 B3 E4 G#4 | A4 E4 A4 . G4 D4 G4 B4 | A4 C5 A4 . G#4:2 . .",
        "A1:2 A1 A1 A1:2 A1:2 G1:2 G1:2 .:2 G1:2 | F1:2 F1:2 .:2 F1 F1 E1:2 E1:2 E1:2 G#1:2 | A1:2 A1 A1 A1:2 A1:2 G1:2 G1:2 .:2 G1:2 | F1:2 F1:2 .:2 F1 F1 E1:2 E1:2 G#1:2 A1:2",
      ),
      part("Return", ". Am . Am", "E4 . . . B4 A4 . .", smooth),
    ],
  },
  {
    id: "stayin",
    title: "Stayin' Alive",
    artist: "Bee Gees",
    aliases: ["staying alive"],
    key: "Fm",
    bpm: 104,
    instrument: "guitar",
    harmony: "strings",
    drums: "disco",
    swing: 0.03,
    leadSteps: 16,
    hook: "Syncopated F minor guitar doubled by the bass",
    sections: [
      part(
        "Riff",
        "Fm . Fm .",
        "F3:2 Ab3:2 Bb3:2 Ab3:2 F3:3 Eb3 C3:2 F3:2 | F3:2 Ab3 Bb3 . Ab3:2 F3:3 . F3 Ab3 Bb3 C4:2",
        bee,
      ),
      part(
        "Verse",
        "Fm Fm Bb Bb",
        ".:2 C5:2 Ab4:2 F4:2 .:2 C5:2 Ab4:2 F4:2 | .:2 Ab4:2 F4:2 .:2 Ab4:2 F4:2 Eb4:2 F4:2 | .:2 D5:2 Bb4:2 F4:2 .:2 D5:2 Bb4:2 F4:2 | .:2 Bb4:2 F4:2 .:2 Bb4:2 F4:2 Eb4:2 .:2",
        `${bee} | Bb1 . Bb2 F2 Bb1 . Bb2 F2 | Bb1 . Bb2 F2 Ab2 G2 F2 Eb2`,
      ),
      part(
        "Chorus",
        "Ab Bb Fm Fm",
        "C5:2 .:2 C5:2 .:2 C5:2 .:2 C5:2 .:2 | Bb4:4 Ab4:2 F4:2 .:2 Eb4:2 F4:2 .:2 | F4:6 Ab4:2 .:2 F4:4 .:2 | F4:2 Eb4:2 C4:2 Bb3:2 Ab3:2 .:2 F3:2 .:2",
        `Ab1 . Ab2 . Eb2 . Ab2 . | Bb1 . Bb2 . F2 . Bb2 . | ${bee}`,
      ),
    ],
  },
  {
    id: "lucky",
    title: "Get Lucky",
    artist: "Daft Punk",
    key: "Bm",
    bpm: 116,
    instrument: "guitar",
    harmony: "rhodes",
    drums: "disco",
    swing: 0.035,
    drumsDb: -1,
    hook: "Off-beat guitar chops over Bm7–D–F#m7–E",
    sections: [
      part("Guitar", "Bm7 D F#m7 E", nile, lucky),
      part(
        "Verse",
        "Bm7 D F#m7 E",
        "B4:2 . A4 . F#4 . D4 | F#4 A4 . D5 . C#5 . A4 | C#5 A4 . F#4 . A4 . E4 | B4:2 . G#4 . E4 . B4",
        lucky,
      ),
      part(
        "Break",
        "Bm7 D F#m7 E",
        ". | . | . A4+C#5 . F#4+A4 . A4+C#5 A4+C#5 . | . G#4+B4 . E4+G#4 . G#4+B4 G#4+B4 .",
        "B1:4 .:4 | D2:4 .:4 | F#1 . F#2 E2 F#2 . C#2 E2 | E2 . E3 D3 E3 . F#2 A2",
      ),
      part("Return", "Bm7 D F#m7 E", nile, lucky),
    ],
  },
];
