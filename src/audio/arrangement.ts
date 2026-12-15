import type { CompiledGrooveSpec, GrooveMeter } from "./grooveConstants";
import { buildGrooveGrid, grooveTiming } from "./grooveGrid";
import { MAX_NOTE_MIDI, MIN_NOTE_MIDI, parseNoteToHz } from "./grooveNotation";
import { groupBars, type Score, scoreExcerpt, signScore } from "./grooveScore";

const PITCHES = "C C# D D# E F F# G G# A A# B".split(" ");
function pitchIndex(note: string) {
  const index = PITCHES.indexOf(note.charAt(0).toUpperCase());
  return (index + (note[1] === "#" ? 1 : note[1] === "b" ? -1 : 0) + 12) % 12;
}

function shift(note: string, delta: number) {
  const freq = parseNoteToHz(note);
  if (!freq) return note;
  const midi = Math.max(
    MIN_NOTE_MIDI,
    Math.min(MAX_NOTE_MIDI, Math.round(69 + 12 * Math.log2(freq / 440)) + delta),
  );
  return PITCHES[midi % 12] + String(Math.floor(midi / 12) - 1);
}

export function transposeScore(score: Score, delta: number) {
  if (!delta) return signScore(score);
  const notes = (part: string) => part.replace(/[A-G][b#]?\d/gi, (n) => shift(n, delta));
  const chords = score.chords.replace(
    /(^|[,\s/|:])([A-G][b#]?)/g,
    (_, prefix, n) => prefix + PITCHES[(((pitchIndex(n) + delta) % 12) + 12) % 12],
  );
  const catalogShift =
    score.catalogBar === undefined
      ? undefined
      : Math.max(-96, Math.min(96, (score.catalogShift ?? 0) + delta));
  return signScore({
    ...score,
    melody: notes(score.melody),
    bass: notes(score.bass),
    chords,
    catalogShift,
  });
}

export function wantsVariety(text: string) {
  return /less repetiti|more vari|vary (?:the )?(?:groove|backing|arrangement)|fewer repeat|change the backing/i.test(
    text,
  );
}

export function requestedTuning(text: string, initial = 0) {
  if (/\b(?:standard tuning|concert pitch|a\s*=?\s*440)\b/i.test(text)) return 0;
  const cents = text.match(/(?:^|\s)(?:(up|down)\s+)?([+-]?\d{1,3})\s+cents?\b/i);
  if (!cents) return;
  const amount = Number(cents[2]);
  const next = cents[1] ? initial + (/down/i.test(cents[1]) ? -1 : 1) * amount : amount;
  return Math.min(100, Math.max(-100, next));
}

export function requestedTranspose(prompt: string, key: string, shift = 0) {
  const by = prompt.match(
    /\b(?:transpose|shift|pitch|up|down)\s*(?:it\s*)?(?:by\s*)?(?:(down|up)\s*)?([+-]?\d{1,2})\s*(?:semitones?|half[- ]?steps?)?\b(?!\s*(?:bpm|db|%|bars?|seconds?|cents?))/i,
  );
  if (by?.[2]) return Math.max(-24, Math.min(24, Number(by[2]) * (/down/i.test(by[0]) ? -1 : 1)));
  if (/\boctave\b/i.test(prompt)) return /\b(down|lower)\b/i.test(prompt) ? -12 : 12;
  const target = prompt.match(
    /\b(?:key of|key|transpose to|in)\s+([A-G](?:#|b)?)(?=\s*(?:maj(?:or)?|min(?:or)?|m)\b|[,.!?]|$)/i,
  )?.[1];
  return target ? ((pitchIndex(target) - pitchIndex(key) - (shift % 12) + 30) % 12) - 6 : 0;
}

export function requestedMeter(text: string): GrooveMeter | undefined {
  if (/\b3\s*\/\s*4\b|waltz/i.test(text)) return "3/4";
  if (/\b6\s*\/\s*8\b/.test(text)) return "6/8";
  if (/\b4\s*\/\s*4\b/.test(text)) return "4/4";
  return undefined;
}

/** Fit a written pattern into a new meter without letting an overfull bar shift the next one. */
export function changeMeter(score: Score, meter: GrooveMeter) {
  const g = buildGrooveGrid(score);
  if (meter === g.meter) return signScore(score);
  const time = grooveTiming(score.bpm, meter);
  const bars = Math.min(time.maxBars, g.bars);
  const adapt = (cells: string[], from: number) => {
    const to = Math.min(
      time.sixteenthsPerBar,
      Math.max(1, Math.round((from * time.eighthsPerBar) / g.eighthsPerBar)),
    );
    const result: string[] = [];
    for (let b = 0; b < bars; b++)
      for (let i = 0; i < to; i++) {
        const token = cells[b * from + Math.floor((i * from) / to)] ?? ".";
        const tied =
          token === "~" ||
          (i > 0 && Math.floor(((i - 1) * from) / to) === Math.floor((i * from) / to));
        result.push(tied ? (result.length && result.at(-1) !== "." ? "~" : ".") : token);
      }
    return { part: groupBars(result, to), steps: to };
  };
  const chords = g.chordSymbols
    .slice(0, bars)
    .map((c) => {
      const [first, ...events] = c.split("@");
      const times = new Map<number, string>();
      for (const event of events) {
        const [step, change] = event.split(":");
        if (change)
          times.set(
            Math.max(
              1,
              Math.min(
                time.sixteenthsPerBar - 1,
                Math.round((Number(step) * time.sixteenthsPerBar) / g.sixteenthsPerBar),
              ),
            ),
            change,
          );
      }
      return first + [...times].map(([at, name]) => `@${at}:${name}`).join("");
    })
    .join(",");
  const lead = adapt(g.melodyTokens, g.leadSteps),
    bass = adapt(g.bassTokens, g.bassSteps);
  return signScore({
    ...score,
    meter,
    melody: lead.part,
    bass: bass.part,
    chords,
    leadSteps: lead.steps,
    bassSteps: bass.steps,
    drumPattern: undefined,
  });
}

/** A counterline in the same key. Leave the first phrase untouched for arrangement-wide variations. */
export function varyBass(score: Score, preserveOpening = false) {
  const g = buildGrooveGrid(score);
  const width = g.bassSteps;
  const notes = g.bassTokens.slice();
  const start = preserveOpening ? Math.min(4, Math.floor(g.bars / 2)) : 0;
  for (let i = start; i < g.bars; i++) {
    const offset = i * width;
    const root =
      notes
        .slice(offset, offset + width)
        .join(" ")
        .match(/[A-G][#b]?\d/i)?.[0] ?? g.chordSymbols[i]?.match(/^[A-G][#b]?/)?.[0]?.concat("2");
    if (!root) continue;
    const octave = shift(root, Number(root.slice(-1)) > 2 ? -12 : 12);
    if (width === 1) {
      notes[offset] = octave;
      continue;
    }
    const pos = offset + Math.floor(width / 2);
    notes[pos] = notes[pos] === octave ? root : octave;
    if (width >= 4) {
      notes[offset + width - 1] = i % 2 === 0 ? root : ".";
      if (i % 4 === 3 && notes[offset + width] === "~") notes[offset + width - 1] = root;
    }
  }
  for (let i = 1; i < notes.length; i++)
    if (notes[i] === "~" && notes[i - 1] === ".") notes[i] = ".";
  return signScore({ ...score, bass: groupBars(notes, width) });
}

export function varyDrums(score: Score) {
  const g = buildGrooveGrid(score);
  const variation = ((score.variation ?? 0) % 65535) + 1;
  const drumPattern =
    g.drumBars
      .map((bar, i) => {
        if (!/[^.]/.test(bar)) return bar;
        const hits = [...bar];
        const pos = i % 4 === 3 ? hits.length - 1 : hits.length - (variation % 2 === 1 ? 3 : 5);
        hits[pos] = hits[pos] === "." ? (i % 4 === 3 ? "g" : "h") : ".";
        return hits.join("");
      })
      .join(" ") || undefined;
  return signScore({
    ...score,
    drumStyle: score.drumStyle === "none" ? "rock" : score.drumStyle,
    drumPattern,
    variation,
  });
}

/** Insert a response after the opening phrase. Copy pitches from the existing score;
 * move the top voice up an octave and make room for the bass in alternating bars. */
export function addResponse(score: Score, at = 4) {
  const g = buildGrooveGrid(score);
  const count = Math.min(4, g.bars, g.maxBars - g.bars);
  if (count <= 0) return;
  const insert = Math.min(at, g.bars);
  const extend = (line: string[], width: number, lead = false) => {
    const start = line.slice(0, count * width);
    const answer = start.map((note, i) => {
      if (!lead) return note;
      if (Math.floor(i / width) % 2 === 1 && i % width >= Math.ceil(width * 0.65)) return ".";
      return note.replace(/[A-G][b#]?\d/g, (n) => shift(n, Number(n.slice(-1)) > 4 ? -12 : 12));
    });
    const result = [...line.slice(0, insert * width), ...answer, ...line.slice(insert * width)];
    for (let i = 0; i < result.length; i++)
      if (result[i] === "~" && (!i || result[i - 1] === ".")) result[i] = ".";
    return result;
  };
  const next = signScore({
    ...score,
    catalogBar: score.catalogBar === undefined ? undefined : -1,
    melody: groupBars(extend(g.melodyTokens, g.leadSteps, true), g.leadSteps),
    bass: groupBars(extend(g.bassTokens, g.bassSteps), g.bassSteps),
    chords: extend(g.chordSymbols, 1).join(","),
    drumPattern: extend(g.drumBars, 1).join(" ") || undefined,
  });
  return next;
}

export function fitLength(source: CompiledGrooveSpec, bars: number) {
  const timing = grooveTiming(source.bpm, source.meter);
  const count = Math.max(1, Math.min(timing.maxBars, Math.round(bars)));
  let score = source;
  while (buildGrooveGrid(score).bars < count) {
    const next = addResponse(score, buildGrooveGrid(score).bars);
    if (!next) break;
    score = varyBass(next, true);
  }
  return scoreExcerpt(score, 0, count);
}

export function requestedBars(text: string, barSec: number) {
  const bars = text.match(/\b(\d{1,3})[ -]?bars?\b/i)?.[1];
  if (bars) return Number(bars);
  const seconds = text.match(/\b(\d{1,3})[ -]?(?:s|sec|secs|second|seconds)\b/i)?.[1];
  if (seconds) return Math.max(1, Math.round(Number(seconds) / barSec));
  if (/\b(?:one|a|1)[ -]?minute\b/i.test(text)) return Math.floor(60 / barSec);
  return undefined;
}
