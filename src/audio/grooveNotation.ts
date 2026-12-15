export const MIN_NOTE_MIDI = 21; // A0
export const MAX_NOTE_MIDI = 108; // C8
const NOTE_SEMITONES: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

export function midiToHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

/** Converts note strings like "C5", "F#4", "Bb3" to Hz; returns null for rests (".", "-", "~", ""). */
export function parseNoteToHz(token: string): number | null {
  const cleaned = token.trim().replace(/[!?]+$/, "");
  if (!cleaned || cleaned === "." || cleaned === "-" || cleaned === "_" || cleaned === "~") {
    return null;
  }
  const match = cleaned.match(/^([A-Ga-g])([#b]?)(-?\d)$/);
  if (!match) return null;
  const letter = (match[1] ?? "C").toUpperCase();
  const accidental = match[2] ?? "";
  const octave = Number(match[3] ?? 4);
  let semi = NOTE_SEMITONES[letter];
  if (semi === undefined) return null;
  if (accidental === "#") semi += 1;
  if (accidental === "b") semi -= 1;
  const midi = (octave + 1) * 12 + semi;
  if (midi < MIN_NOTE_MIDI || midi > MAX_NOTE_MIDI) return null;
  return midiToHz(midi);
}

export interface ParsedChordStructure {
  rootPc: number;
  intervals: number[];
  slashBassMidi: number | null;
}

// Only play recognized qualities. Text like "C->G" must not turn into a new C major bar.
const CHORD_INTERVALS: Readonly<Record<string, number[]>> = {
  "": [0, 4, 7, 12],
  m: [0, 3, 7, 12],
  "5": [0, 7, 12],
  "6": [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  "7": [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  "9": [0, 4, 7, 10, 14],
  maj9: [0, 4, 7, 11, 14],
  m9: [0, 3, 7, 10, 14],
  add9: [0, 4, 7, 14],
  madd9: [0, 3, 7, 14],
  "11": [0, 4, 7, 10, 17],
  maj11: [0, 4, 7, 11, 17],
  m11: [0, 3, 7, 10, 17],
  "13": [0, 4, 7, 10, 21],
  maj13: [0, 4, 7, 11, 21],
  m13: [0, 3, 7, 10, 21],
  sus2: [0, 2, 7, 12],
  sus4: [0, 5, 7, 12],
  "7sus4": [0, 5, 7, 10],
  dim: [0, 3, 6, 12],
  dim7: [0, 3, 6, 9],
  m7b5: [0, 3, 6, 10],
  aug: [0, 4, 8, 12],
  "7b9": [0, 4, 7, 10, 13],
  "7#9": [0, 4, 7, 10, 15],
};

export const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

function pitchClassKey(pitches: number[], root: number) {
  return [...new Set(pitches.map((p) => (p - root + 12) % 12))].sort((a, b) => a - b).join(",");
}

// Sixth chords also spell inverted sevenths. Prefer the seventh spelling for that ambiguity.
const qualities = new Map(
  Object.entries(CHORD_INTERVALS)
    .filter(([quality]) => !["5", "6", "m6"].includes(quality))
    .map(([quality, notes]) => [pitchClassKey(notes, 0), quality]),
);

/** Recognize only pitch sets the rack can voice completely, including a written inversion. */
export function identifyMidiChord(pitches: number[]): string | undefined {
  const bass = pitches.reduce((a, b) => Math.min(a, b), 128) % 12;
  const classes = new Set(pitches.map((p) => p % 12));
  if (classes.size < 3 || classes.size > 4) return;
  for (const root of [bass, ...classes]) {
    const quality = qualities.get(pitchClassKey([...classes], root));
    if (quality !== undefined) {
      const chord = `${NOTE_NAMES[root]}${quality}`;
      return bass === root ? chord : `${chord}/${NOTE_NAMES[bass]}`;
    }
  }
  return undefined;
}

export function parseChordStructure(symbol: string): ParsedChordStructure | null {
  const raw = symbol.trim();
  if (!raw || raw === "." || raw === "-" || /^(n\.?c\.?|none|rest)$/i.test(raw)) {
    return null;
  }
  const slashIdx = raw.indexOf("/");
  const mainPart = (slashIdx > 0 ? raw.slice(0, slashIdx) : raw).trim();
  const slashBassPart = slashIdx > 0 ? raw.slice(slashIdx + 1).trim() : "";

  const match = mainPart.match(/^([A-Ga-g])([#b]?)(.*)$/);
  if (!match) return null;

  const letter = (match[1] ?? "C").toUpperCase();
  const accidental = match[2] ?? "";
  const quality = (match[3] ?? "")
    .replace(/[()\s]/g, "")
    .replace(/^M(?=\d|$)/, "maj")
    .toLowerCase()
    .replace(/^min(?:or)?/, "m")
    .replace(/^maj(?:or)?$/, "")
    .replace(/^(?:ø|halfdim)7?$/, "m7b5")
    .replace(/^\+$/, "aug")
    .replace(/^°/, "dim")
    .replace(/sus$/, "sus4");
  if (!Object.hasOwn(CHORD_INTERVALS, quality)) return null;
  const intervals = CHORD_INTERVALS[quality];
  if (!intervals) return null;
  if (slashIdx > 0 && !/^[A-Ga-g][#b]?$/.test(slashBassPart)) return null;

  let rootSemi = NOTE_SEMITONES[letter] ?? 0;
  if (accidental === "#") rootSemi += 1;
  if (accidental === "b") rootSemi -= 1;
  const rootPc = (rootSemi + 120) % 12;

  let slashBassMidi: number | null = null;
  if (slashBassPart) {
    const bm = slashBassPart.match(/^([A-Ga-g])([#b]?)$/);
    if (bm) {
      let bassSemi = NOTE_SEMITONES[(bm[1] ?? "C").toUpperCase()] ?? 0;
      if (bm[2] === "#") bassSemi += 1;
      if (bm[2] === "b") bassSemi -= 1;
      slashBassMidi = 36 + ((bassSemi + 120) % 12);
    }
  }

  return { rootPc, intervals, slashBassMidi };
}

/**
 * Parses a chord symbol like "Cmaj7", "Am7b5", "D7b9", "Bb/D", "G13", "F#m", "E5"
 * into voiced Hz frequencies (empty array for "N.C." / "." / "-").
 */
export function parseChordToFreqs(symbol: string): number[] {
  const parsed = parseChordStructure(symbol);
  if (!parsed) return [];
  const rootMidi = 48 + parsed.rootPc;
  const freqs = parsed.intervals.map((iv) => midiToHz(rootMidi + iv));
  if (parsed.slashBassMidi !== null) {
    freqs.unshift(midiToHz(parsed.slashBassMidi));
  }
  return freqs;
}

export interface ParsedStepEvent {
  freqs: number[];
  glideFromPrev: boolean;
  glideToFreq: number | null;
  velocity: number; // ~0.34 ghost, 0.78 normal, 1.15 accent
  subOffsetFrac: number;
  subDurFrac: number;
}

/**
 * Backwards-compatible expressive token parser supporting:
 * - Standard notes ("C5", "F#4", "Bb2"), "." rest, "~" sustain
 * - "!" accent (vel 1.15), "?" ghost note (vel 0.34)
 * - "F1>F2" inline glide, ">C2" legato glide from previous note
 * - "C5+E5" polyphonic dyad/triad
 * - "E5/D5" sub-step fast ornaments/triplets
 */
export function parseStepEvents(rawToken: string): ParsedStepEvent[] {
  const trimmed = rawToken.trim();
  if (!trimmed || trimmed === "." || trimmed === "-" || trimmed === "_" || trimmed === "~") {
    return [];
  }
  const subParts = trimmed.split("/").filter(Boolean);
  const count = subParts.length;
  const events: ParsedStepEvent[] = [];

  for (let i = 0; i < count; i++) {
    let tok = subParts[i] ?? "";
    let velocity = 0.78;
    if (tok.endsWith("!")) {
      velocity = 1.15;
      tok = tok.slice(0, -1);
    } else if (tok.endsWith("?")) {
      velocity = 0.34;
      tok = tok.slice(0, -1);
    }
    if (!tok || tok === "." || tok === "~") continue;

    let glideFromPrev = false;
    let glideToFreq: number | null = null;
    if (tok.startsWith(">")) {
      glideFromPrev = true;
      tok = tok.slice(1);
    } else if (tok.includes(">")) {
      const [fromStr, toStr] = tok.split(">");
      tok = fromStr ?? "";
      glideToFreq = toStr ? parseNoteToHz(toStr) : null;
    }

    const freqs = tok
      .split("+")
      .map((p) => parseNoteToHz(p))
      .filter((hz): hz is number => hz !== null);
    if (freqs.length === 0) continue;

    events.push({
      freqs,
      glideFromPrev,
      glideToFreq,
      velocity,
      subOffsetFrac: i / count,
      subDurFrac: 1 / count,
    });
  }

  return events;
}
