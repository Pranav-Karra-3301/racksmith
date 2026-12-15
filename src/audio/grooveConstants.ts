export const MIN_GROOVE_BPM = 40;
export const MAX_GROOVE_BPM = 190;
export const MAX_GROOVE_SEC = 60;

export const GROOVE_INSTRUMENTS = [
  "marimba",
  "brass",
  "flute",
  "piano",
  "rhodes",
  "wurlitzer",
  "guitar",
  "twelve",
  "distguitar",
  "strings",
  "choir",
  "bell",
  "pad",
  "arp",
  "synth",
  "saw",
  "chiptune",
  "pluck",
  "organ",
] as const;

export type GrooveInstrument = (typeof GROOVE_INSTRUMENTS)[number];

export const GROOVE_DRUM_STYLES = [
  "trap",
  "rock",
  "dnb",
  "afro",
  "swing",
  "four-on-floor",
  "disco",
  "psych",
  "boom-bap",
  "bossa",
  "chiptune",
  "funk",
  "none",
] as const;

export type GrooveDrumStyle = (typeof GROOVE_DRUM_STYLES)[number];

export const GROOVE_METERS = ["4/4", "3/4", "6/8"] as const;
export type GrooveMeter = (typeof GROOVE_METERS)[number];
export const GROOVE_PERFORMANCES = ["faithful", "variation", "loop"] as const;
export type GroovePerformance = (typeof GROOVE_PERFORMANCES)[number];

export const VALID_GROOVE_INSTRUMENT_SET = new Set<string>(GROOVE_INSTRUMENTS);
export const VALID_GROOVE_DRUM_SET = new Set<string>(GROOVE_DRUM_STYLES);

export interface CompiledGrooveSpec {
  signature: string;
  title: string;
  bpm: number;
  instrument: GrooveInstrument;
  drumStyle: GrooveDrumStyle;
  melody: string;
  bass: string;
  chords: string;
  swing: number;
  /** Tempo counts quarters in 4/4 and 3/4, dotted quarters in 6/8. */
  meter?: GrooveMeter;
  harmonyInstrument?: GrooveInstrument;
  bassStyle?: GrooveDrumStyle;
  /** Space-separated bars, one character per sixteenth. */
  drumPattern?: string;
  performance?: GroovePerformance;
  /** A variation of the drum performance only. */
  variation?: number;
  /** Number of note slots per bar, independent for each part. */
  leadSteps?: number;
  bassSteps?: number;
  bassInstrument?: "auto" | GrooveInstrument;
  /** Relative stem gain before the stereo bus. -60 is mute. */
  leadDb?: number;
  bassDb?: number;
  harmonyDb?: number;
  drumsDb?: number;
  /** Pitch offset for the three pitched lanes. Zero corresponds to A4 = 440 Hz. */
  tuningCents?: number;
  /** Original zero-based Songbook bar. -1 when a new section has changed the order. */
  catalogBar?: number;
  /** Semitone offset from that song's written key. Only set on Songbook takes. */
  catalogShift?: number;
}
