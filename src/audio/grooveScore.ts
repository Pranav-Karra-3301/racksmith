import {
  type CompiledGrooveSpec,
  GROOVE_DRUM_STYLES,
  GROOVE_INSTRUMENTS,
  GROOVE_METERS,
  GROOVE_PERFORMANCES,
  MAX_GROOVE_BPM,
  MIN_GROOVE_BPM,
} from "./grooveConstants";
import { buildGrooveGrid, grooveTiming } from "./grooveGrid";

export type Score = Omit<CompiledGrooveSpec, "signature">;
const scoreFields = [
  "title",
  "bpm",
  "instrument",
  "drumStyle",
  "melody",
  "bass",
  "chords",
  "swing",
  "meter",
  "harmonyInstrument",
  "bassStyle",
  "drumPattern",
  "performance",
  "variation",
  "leadSteps",
  "bassSteps",
  "bassInstrument",
  "leadDb",
  "bassDb",
  "harmonyDb",
  "drumsDb",
  "tuningCents",
  "catalogBar",
  "catalogShift",
] as const satisfies readonly (keyof Score)[];

function member<T extends string>(options: readonly T[], value: unknown) {
  return options.find((v) => v === value);
}
function numberIn(value: unknown, min: number, max: number) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(min, Math.min(max, value))
    : undefined;
}
function steps(value: unknown) {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 16
    ? value
    : undefined;
}
export function signScore(score: Score): CompiledGrooveSpec {
  const normalized = {
    bassInstrument: "auto" as const,
    leadDb: 0,
    bassDb: 0,
    harmonyDb: 0,
    drumsDb: 0,
    tuningCents: 0,
    ...score,
  };
  return { ...normalized, signature: JSON.stringify(scoreFields.map((k) => normalized[k])) };
}

export function readScore(get: (field: keyof Score) => unknown): CompiledGrooveSpec | null {
  const text = (key: keyof Score) => String(get(key) ?? "").trim();
  const melody = text("melody"),
    bass = text("bass"),
    chords = text("chords"),
    drumPattern = text("drumPattern");
  if (!melody && !chords && !bass && !drumPattern) return null;
  const variation = numberIn(get("variation"), 0, 65535);
  const catalogBar = numberIn(get("catalogBar"), -1, 255);
  return signScore({
    title: text("title") || "AI Groove",
    bpm: Math.round(numberIn(get("bpm"), MIN_GROOVE_BPM, MAX_GROOVE_BPM) ?? 124),
    instrument: member(GROOVE_INSTRUMENTS, get("instrument")) ?? "synth",
    drumStyle: member(GROOVE_DRUM_STYLES, get("drumStyle")) ?? "swing",
    melody,
    bass,
    chords,
    swing: numberIn(get("swing"), 0, 0.5) ?? 0,
    meter: member(GROOVE_METERS, get("meter")),
    harmonyInstrument: member(GROOVE_INSTRUMENTS, get("harmonyInstrument")),
    bassStyle: member(GROOVE_DRUM_STYLES, get("bassStyle")),
    drumPattern: drumPattern || undefined,
    performance: member(GROOVE_PERFORMANCES, get("performance")),
    variation: variation === undefined ? undefined : Math.round(variation),
    leadSteps: steps(get("leadSteps")),
    bassSteps: steps(get("bassSteps")),
    bassInstrument: member(GROOVE_INSTRUMENTS, get("bassInstrument")) ?? "auto",
    leadDb: numberIn(get("leadDb"), -60, 12) ?? 0,
    bassDb: numberIn(get("bassDb"), -60, 12) ?? 0,
    harmonyDb: numberIn(get("harmonyDb"), -60, 12) ?? 0,
    drumsDb: numberIn(get("drumsDb"), -60, 12) ?? 0,
    tuningCents: numberIn(get("tuningCents"), -100, 100) ?? 0,
    catalogBar,
    catalogShift:
      catalogBar === undefined ? undefined : (numberIn(get("catalogShift"), -96, 96) ?? 0),
  });
}

// Old shared programs stop after swing. Emit fully specified scores for new material.
export function grooveStatement(source: Score, id = "groove") {
  const grid = buildGrooveGrid(source);
  const resolved: Score = {
    ...signScore(source),
    meter: grid.meter,
    harmonyInstrument: source.harmonyInstrument ?? source.instrument,
    bassStyle: source.bassStyle ?? source.drumStyle,
    drumPattern: source.drumPattern ?? "",
    performance: source.performance ?? "faithful",
    variation: source.variation ?? 0,
    leadSteps: grid.leadSteps,
    bassSteps: grid.bassSteps,
  };
  // Only serialize Songbook provenance on arrangements that actually have it.
  const fields = resolved.catalogBar === undefined ? scoreFields.slice(0, -2) : scoreFields;
  return `${id} = Groove(${fields.map((k) => JSON.stringify(resolved[k])).join(", ")})`;
}

export function groupBars(tokens: string[], steps: number) {
  const bars: string[] = [];
  for (let i = 0; i < tokens.length; i += steps) bars.push(tokens.slice(i, i + steps).join(","));
  return bars.join(" ");
}

/** Select whole bars, keeping the same musical time in every part. */
export function scoreExcerpt(
  source: Score,
  start = 0,
  count = Infinity,
  tempo = source.bpm,
): CompiledGrooveSpec {
  const g = buildGrooveGrid(source);
  const { bpm, maxBars } = grooveTiming(tempo, source.meter);
  const first = Math.max(0, Math.min(start, g.bars - 1));
  const end = Math.min(g.bars, first + Math.max(1, Math.min(count, maxBars)));
  const slice = (values: string[], steps: number) => {
    const cut = first * steps;
    const part = values.slice(cut, end * steps);
    // A tie at the cut needs its own attack. Carry the final division or
    // destination of a slide without replaying the preceding ornament.
    if (part[0] === "~") {
      let i = cut - 1;
      while (i >= 0 && values[i] === "~") i--;
      const sustain = values[i]?.split(/[/>]/).at(-1);
      part[0] = sustain || ".";
    }
    return groupBars(part, steps);
  };
  return signScore({
    ...source,
    bpm,
    catalogBar:
      source.catalogBar === undefined || source.catalogBar < 0
        ? source.catalogBar
        : source.catalogBar + first,
    meter: g.meter,
    leadSteps: g.leadSteps,
    bassSteps: g.bassSteps,
    melody: source.melody ? slice(g.melodyTokens, g.leadSteps) : "",
    bass: source.bass ? slice(g.bassTokens, g.bassSteps) : "",
    chords: g.chordSymbols.slice(first, end).join(","),
    drumPattern: g.drumBars.slice(first, end).join(" ") || undefined,
  });
}
