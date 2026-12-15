import {
  type CompiledGrooveSpec,
  type GrooveMeter,
  MAX_GROOVE_BPM,
  MAX_GROOVE_SEC,
  MIN_GROOVE_BPM,
} from "./grooveConstants";

/** K and S include a closed hat. o open hat, c clap, r ride, x crash, g ghost snare, b rim, t shaker. */
export const DRUM_PATTERN_SYMBOLS = ".kshKSocrxgbt";

export function grooveTiming(tempo: number, meter: GrooveMeter = "4/4") {
  const bpm = Math.max(MIN_GROOVE_BPM, Math.min(MAX_GROOVE_BPM, Math.round(tempo || 120)));
  const beatsPerBar = meter === "6/8" ? 2 : meter === "3/4" ? 3 : 4;
  const eighthsPerBar = meter === "4/4" ? 8 : 6;
  return {
    bpm,
    meter,
    beatsPerBar,
    beatSec: 60 / bpm,
    barSec: (60 * beatsPerBar) / bpm,
    eighthsPerBar,
    sixteenthsPerBar: 2 * eighthsPerBar,
    // Integer arithmetic until the final division. 60 / (4 * (60 / 116)) rounds below 29.
    maxBars: Math.floor((MAX_GROOVE_SEC * bpm) / (60 * beatsPerBar)),
  };
}

type GridSpec = Pick<
  CompiledGrooveSpec,
  | "bpm"
  | "meter"
  | "melody"
  | "bass"
  | "chords"
  | "performance"
  | "leadSteps"
  | "bassSteps"
  | "drumPattern"
>;

function splitGroups(source: string) {
  // A space following a comma can be ordinary list formatting in old links.
  const text = source.trim().replace(/\s+/g, " ").replace(/ ?, ?/g, ",");
  return text ? text.split(/[\s|]+/) : [];
}

function cells(group: string) {
  return group.split(",").map((token) => token || ".");
}

function readPart(
  source: string,
  steps: number | undefined,
  modern: boolean,
  sixteenths: number,
  name: string,
  issues: string[],
) {
  if (steps !== undefined && (!Number.isInteger(steps) || steps < 1 || steps > sixteenths)) {
    issues.push(`${name} needs 1 to ${sixteenths} steps per bar.`);
    steps = undefined;
  }
  const groups = splitGroups(source).map(cells);
  // Some old links separated entire phrases with spaces, others used a flat list of notes.
  const grouped =
    groups.length > 1 &&
    (modern || (groups.some((g) => g.length > 1) && !groups.some((g) => g.length > sixteenths)));
  return { name, steps, groups: grouped ? groups : [], flat: grouped ? [] : groups.flat() };
}

type Part = ReturnType<typeof readPart>;

function inferSteps(part: Part, bars: number, timing: ReturnType<typeof grooveTiming>) {
  if (part.steps) return part.steps;
  const { beatsPerBar, eighthsPerBar, sixteenthsPerBar } = timing;
  // An isolated "." denotes a rest bar, so it should not change the density of the other bars.
  const lengths = part.groups.filter((g) => g.length > 1 || g[0] !== ".").map((g) => g.length);
  lengths.sort((a, b) => a - b);
  const density = lengths[Math.floor(lengths.length / 2)] ?? part.flat.length / bars;
  const choices = [1, 2, beatsPerBar, eighthsPerBar / 2, eighthsPerBar, sixteenthsPerBar];
  // One extra slot must not double a part's speed. A longer incomplete legacy line
  // still needs enough slots to play its final notes.
  const nearest = choices.reduce((best, n) =>
    Math.abs(n - density) < Math.abs(best - density) ? n : best,
  );
  if (part.flat.length <= bars * nearest + 1) return nearest;
  return choices.find((n) => n >= density) ?? sixteenthsPerBar;
}

function barAt<T>(rows: T[], index: number, loop: boolean) {
  return rows[loop && rows.length > 0 ? index % rows.length : index];
}

function fitPart(
  part: Part,
  steps: number,
  bars: number,
  intendedBars: number,
  loop: boolean,
  issues: string[],
) {
  const rows = part.groups;
  if (part.flat.length > 0) {
    if (part.flat.length > intendedBars * steps) {
      issues.push(
        `${part.name} has ${part.flat.length} slots for ${intendedBars * steps} positions.`,
      );
    }
    for (let i = 0; i < Math.min(part.flat.length, bars * steps); i += steps) {
      rows.push(part.flat.slice(i, i + steps));
    }
  }
  const notes: string[] = [];
  for (let b = 0; b < bars; b++) {
    const row = barAt(rows, b, loop);
    if (row && b < rows.length && row.length !== steps && !(row.length === 1 && row[0] === ".")) {
      issues.push(`${part.name} bar ${b + 1} has ${row.length} slots, expected ${steps}.`);
    }
    for (let s = 0; s < steps; s++) notes.push(row?.[s] ?? ".");
  }
  return notes;
}

/** Compile the played bars first. The renderer never has to guess where a missing note belongs. */
export function buildGrooveGrid(spec: GridSpec) {
  const timing = grooveTiming(spec.bpm, spec.meter);
  const { eighthsPerBar, sixteenthsPerBar } = timing;
  const issues: string[] = [];
  const modern = [
    spec.meter,
    spec.performance,
    spec.leadSteps,
    spec.bassSteps,
    spec.drumPattern,
  ].some((v) => v !== undefined);
  const lead = readPart(spec.melody, spec.leadSteps, modern, sixteenthsPerBar, "Melody", issues);
  const bass = readPart(spec.bass, spec.bassSteps, modern, sixteenthsPerBar, "Bass", issues);
  const chords = splitGroups(spec.chords).flatMap(cells);
  const pattern = splitGroups(spec.drumPattern ?? "");
  const writtenBars = Math.max(
    modern ? 1 : 4,
    chords.length,
    pattern.length,
    lead.groups.length,
    bass.groups.length,
  );
  function flatBars(part: Part) {
    const steps = part.steps ?? eighthsPerBar;
    const count = part.flat.length;
    if (modern && !part.steps && count === writtenBars * sixteenthsPerBar) return writtenBars;
    if (count === writtenBars * steps + 1 && writtenBars > 1) return writtenBars;
    return Math.ceil(count / steps);
  }
  const intendedBars = Math.max(writtenBars, flatBars(lead), flatBars(bass));
  const bars = Math.min(timing.maxBars, intendedBars);
  if (bars !== intendedBars)
    issues.push(`Playing ${bars} of ${intendedBars} bars within ${MAX_GROOVE_SEC}s.`);
  const leadSteps = inferSteps(lead, intendedBars, timing);
  const bassSteps = inferSteps(bass, intendedBars, timing);
  const loop = spec.performance === "loop";
  const melodyTokens = fitPart(lead, leadSteps, bars, intendedBars, loop, issues);
  const bassTokens = fitPart(bass, bassSteps, bars, intendedBars, loop, issues);
  const chordSymbols = Array.from({ length: bars }, (_, b) => barAt(chords, b, loop) ?? ".");

  // A bare chord lasts the entire bar. @N:chord switches at sixteenth N
  // within this bar, allowing pickups without adding phantom bars.
  const chordEvents: { bar: number; step: number; steps: number; symbol: string }[] = [];
  for (const [bar, written] of chordSymbols.entries()) {
    const [first, ...changes] = written.split("@");
    let symbol = first || ".",
      step = 0;
    for (const spec of changes) {
      const m = spec.match(/^(\d{1,2}):([^:]+)$/);
      const next = Number(m?.[1]);
      if (!m?.[2] || !(next > step && next < sixteenthsPerBar)) {
        issues.push(`Invalid chord change in bar ${bar + 1}. Times must increase inside a bar.`);
        break;
      }
      chordEvents.push({ bar, step, steps: next - step, symbol });
      step = next;
      symbol = m[2];
    }
    chordEvents.push({ bar, step, steps: sixteenthsPerBar - step, symbol });
  }

  const drumBars: string[] = [];
  if (pattern.length) {
    for (let b = 0; b < bars; b++) {
      const row = barAt(pattern, b, true) ?? ".";
      const valid = [...row].every((symbol) => DRUM_PATTERN_SYMBOLS.includes(symbol));
      if (b < pattern.length && (!valid || (row.length !== sixteenthsPerBar && row !== "."))) {
        issues.push(
          `Drum bar ${b + 1} needs ${sixteenthsPerBar} hits or rests using ${DRUM_PATTERN_SYMBOLS}.`,
        );
      }
      drumBars.push(
        [...row.slice(0, sixteenthsPerBar)]
          .map((c) => (DRUM_PATTERN_SYMBOLS.includes(c) ? c : "."))
          .join("")
          .padEnd(sixteenthsPerBar, "."),
      );
    }
  }
  return {
    ...timing,
    bars,
    intendedBars,
    durationSec: (bars * timing.beatsPerBar * 60) / timing.bpm,
    leadSteps,
    bassSteps,
    melodyTokens,
    bassTokens,
    chordSymbols,
    chordEvents,
    drumBars,
    issues,
  };
}
