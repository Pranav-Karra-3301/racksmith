import type { GrooveDrumStyle, GrooveInstrument, GrooveMeter } from "../grooveConstants";
import { grooveTiming } from "../grooveGrid";
import { signScore } from "../grooveScore";

export type Section = ReturnType<typeof section>;
export interface Song {
  id: string;
  title: string;
  artist: string;
  aliases?: string[];
  key: string;
  tuningCents?: number;
  bpm: number;
  meter?: GrooveMeter;
  hook: string;
  /** The melody carries the hook unless the identifying riff is in the bass. */
  hookPart?: "bass" | "melody";
  instrument: GrooveInstrument;
  harmony: GrooveInstrument;
  drums: GrooveDrumStyle;
  bassStyle?: GrooveDrumStyle;
  bassInstrument?: GrooveInstrument;
  drumsDb?: number;
  leadSteps?: number;
  bassSteps?: number;
  swing?: number;
  harmonyDb?: number;
  bassDb?: number;
  leadDb?: number;
  sections: Section[];
}

// A section's chord line is its bar map. Shorter phrases repeat only inside
// that section. "|" marks a bar, ":N" holds N cells and "." alone rests a bar.
export function section(name: string, chords: string, lead: string, bass: string, drums = "") {
  return { name, chords: chords.split(" "), lead, bass, drums };
}
function phrase(part: string, width: number, bars: number) {
  const lines = part.split("|").map((bar) => {
    if (bar.trim() === ".") return Array(width).fill(".").join(",");
    const tokens = bar
      .trim()
      .split(/\s+/)
      .flatMap((t) => {
        const [pitch, duration = "1"] = t.split(":");
        return [pitch, ...Array(Number(duration) - 1).fill(pitch === "." ? "." : "~")];
      });
    if (tokens.length !== width)
      throw new Error(`Bar needs ${width} steps, got ${tokens.length} in ${bar}`);
    return tokens.join(",");
  });
  return Array.from({ length: bars }, (_, i) => lines[i % lines.length]);
}

export function fullScore(song: Song) {
  const meter = song.meter ?? "4/4";
  const grid = grooveTiming(song.bpm, meter);
  const leadSteps = song.leadSteps ?? grid.eighthsPerBar;
  const bassSteps = song.bassSteps ?? grid.eighthsPerBar;
  const collect = (part: "lead" | "bass", steps: number) =>
    song.sections.flatMap((s) => phrase(s[part], steps, s.chords.length)).join(" ");
  const hasPattern = song.sections.some((s) => s.drums);
  const drumPattern = hasPattern
    ? song.sections
        .flatMap((s) => {
          const bars = (s.drums || ".").split(" ");
          return s.chords.map((_, i) => bars[i % bars.length]);
        })
        .join(" ")
    : undefined;
  return signScore({
    title: song.title,
    catalogBar: 0,
    catalogShift: 0,
    tuningCents: song.tuningCents ?? 0,
    bpm: song.bpm,
    melody: collect("lead", leadSteps),
    bass: collect("bass", bassSteps),
    chords: song.sections.flatMap((s) => s.chords).join(","),
    instrument: song.instrument,
    harmonyInstrument: song.harmony,
    bassInstrument: song.bassInstrument ?? "auto",
    drumsDb: song.drumsDb ?? 0,
    drumStyle: song.drums,
    bassStyle: song.bassStyle ?? song.drums,
    drumPattern,
    swing: song.swing ?? 0,
    meter,
    leadSteps,
    bassSteps,
    harmonyDb: song.harmonyDb ?? 0,
    bassDb: song.bassDb ?? 0,
    leadDb: song.leadDb ?? 0,
    performance: "faithful",
    variation: 0,
  });
}
