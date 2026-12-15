import type { CompiledGrooveSpec, GrooveInstrument, GrooveMeter } from "./grooveConstants";
import { MAX_GROOVE_BPM, MIN_GROOVE_BPM } from "./grooveConstants";
import { grooveTiming } from "./grooveGrid";
import { identifyMidiChord, MAX_NOTE_MIDI, MIN_NOTE_MIDI, NOTE_NAMES } from "./grooveNotation";
import { groupBars, signScore } from "./grooveScore";

interface Note {
  start: number;
  end: number;
  pitch: number;
  velocity: number;
}

interface Lane {
  id: number;
  name: string;
  drums: boolean;
  program: number;
  notes: Note[];
}

export interface MidiReferenceOptions {
  /** Zero-based, measured in whole source bars. */
  startBar?: number;
  bars?: number;
  /** Use an ID returned by inspectMidiReference, omit for auto, or use -1 to mute. */
  leadTrack?: number;
  bassTrack?: number;
  title?: string;
}

/** One reader per chunk so a bad event length cannot consume the next track. */
class Reader {
  private offset = 0;
  private readonly bytes: Uint8Array;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }

  get done() {
    return this.offset === this.bytes.length;
  }

  take(n: number) {
    const start = this.offset;
    this.offset += n;
    if (this.offset > this.bytes.length) throw new Error("Truncated MIDI chunk or event.");
    return this.bytes.subarray(start, this.offset);
  }

  byte() {
    const value = this.bytes[this.offset++];
    if (value === undefined) throw new Error("Truncated MIDI event.");
    return value;
  }

  word() {
    return this.byte() * 256 + this.byte();
  }

  variable() {
    let value = 0;
    for (let i = 0; i < 4; i++) {
      const byte = this.byte();
      value = value * 128 + (byte & 127);
      if (byte < 128) return value;
    }
    throw new Error("Invalid MIDI delta or event length.");
  }

  chunk(name: string) {
    if (String.fromCharCode(...this.take(4)) !== name)
      throw new Error(`Invalid MIDI file. Expected ${name}.`);
    return new Reader(this.take(this.word() * 65536 + this.word()));
  }
}

function readMeter(bytes: Uint8Array): GrooveMeter {
  if (bytes.length !== 4) throw new Error("Invalid MIDI time signature.");
  const value = `${bytes[0]}/${2 ** (bytes[1] ?? 0)}`;
  if (value === "4/4" || value === "3/4" || value === "6/8") return value;
  throw new Error("Unsupported MIDI meter. Choose 4/4, 3/4 or 6/8.");
}

function readMidi(buffer: ArrayBuffer) {
  if (buffer.byteLength > 4 * 1024 * 1024)
    throw new Error("Choose a MIDI file no larger than 4 MB.");
  const file = new Reader(new Uint8Array(buffer));
  const header = file.chunk("MThd");
  const format = header.word();
  const count = header.word();
  const ppqn = header.word();
  if (format > 1) throw new Error("Choose a MIDI format 0 or 1 file.");
  if (!count || count > 256 || (format === 0 && count !== 1))
    throw new Error("Invalid MIDI track count. Use up to 256 tracks.");
  if (!ppqn || ppqn >= 32768)
    throw new Error("Choose beat-based MIDI timing (PPQN). SMPTE timing is unsupported.");

  const lanes: Lane[] = [];
  const warnings = new Set<string>();
  const tempos = new Map<number, number>([[0, 500000]]);
  let meter: GrooveMeter | undefined;
  let name = "";
  let endTick = 0;
  let events = 0;
  for (let track = 0; track < count; track++) {
    const reader = file.chunk("MTrk");
    let tick = 0;
    let running = 0;
    let trackName = "";
    let ended = false;
    const channels = new Map<number, Lane>();
    const programs = new Uint8Array(16);
    const held = new Map<number, Note>();
    const pedals = new Set<number>();
    const released = new Set<number>();
    function finishNote(key: number) {
      const prev = held.get(key);
      if (prev) prev.end = Math.max(prev.start + 1, tick);
      held.delete(key);
      released.delete(key);
    }
    while (!reader.done) {
      if (++events > 100000)
        throw new Error("Choose a smaller MIDI file with at most 100,000 events.");
      tick += reader.variable();
      const first = reader.byte();
      const status = first < 128 ? running : first;
      running = status < 240 ? status : 0;
      if (status === 255) {
        const kind = reader.byte();
        const data = reader.take(reader.variable());
        if (kind === 47) {
          if (data.length) throw new Error("Invalid MIDI end-of-track event.");
          ended = true;
          break;
        }
        if (kind === 3) {
          trackName = new TextDecoder()
            .decode(data.subarray(0, 128))
            .replace(/\p{Cc}/gu, " ")
            .trim();
          name ||= trackName;
        }
        if (kind === 81) {
          const value = data.reduce((n, b) => n * 256 + b, 0);
          if (data.length !== 3 || value === 0) throw new Error("Invalid MIDI tempo.");
          tempos.set(tick, value);
        }
        if (kind === 88) {
          const next = readMeter(data);
          if ((meter || tick > 0) && next !== (meter ?? "4/4"))
            throw new Error("Changing MIDI meter is unsupported. Choose a single time signature.");
          meter = next;
        }
        continue;
      }
      if (status === 240 || status === 247) {
        reader.take(reader.variable());
        continue;
      }
      if (!running) throw new Error("Invalid MIDI status byte.");
      const channel = status & 15;
      const kind = status >> 4;
      const pitch = first < 128 ? first : reader.byte();
      const velocity = kind === 12 || kind === 13 ? 0 : reader.byte();
      if (pitch >= 128 || velocity >= 128) throw new Error("Invalid MIDI data byte.");
      if (kind === 12) programs[channel] = pitch;
      if (kind === 11 && pitch === 64 && channel !== 9) {
        if (velocity >= 64) pedals.add(channel);
        else {
          pedals.delete(channel);
          for (const key of released) if (Math.floor(key / 128) === channel) finishNote(key);
        }
      }
      if (kind !== 8 && kind !== 9) continue;

      const key = channel * 128 + pitch;
      if (kind === 8 || !velocity) {
        if (pedals.has(channel) && held.has(key)) released.add(key);
        else finishNote(key);
        continue;
      }
      finishNote(key);
      let lane = channels.get(channel);
      if (!lane) {
        lane = {
          id: track * 16 + channel,
          name: "",
          drums: channel === 9,
          program: programs[channel] ?? 0,
          notes: [],
        };
        channels.set(channel, lane);
      }
      const note = { start: tick, end: tick + 1, pitch, velocity };
      lane.notes.push(note);
      held.set(key, note);
      endTick = Math.max(endTick, tick + 1);
    }
    if (!ended) throw new Error("Truncated MIDI track. Missing end marker.");
    for (const [key, note] of held) {
      if (Math.floor(key / 128) === 9) continue;
      note.end = Math.max(note.end, tick);
      if (!released.has(key)) warnings.add("Unreleased notes end at the track boundary.");
    }
    endTick = Math.max(endTick, tick);
    for (const [channel, lane] of channels) {
      lane.name = trackName || `Track ${track + 1}`;
      if (channels.size > 1) lane.name += ` · Ch ${channel + 1}`;
      lanes.push(lane);
    }
  }
  if (!lanes.length) throw new Error("This MIDI file has no notes.");
  const time = meter ?? "4/4";
  const ticksPerBar = ppqn * (time === "4/4" ? 4 : 3);
  const bars = Math.ceil(endTick / ticksPerBar);
  if (bars > 100000) throw new Error("Choose a MIDI timeline with at most 100,000 bars.");
  if (new Set(tempos.values()).size > 1)
    warnings.add("Tempo changes use the tempo at the start of the selected bars.");
  function tempoAt(tick: number) {
    let current = 0;
    let duration = 500000;
    for (const [at, value] of tempos) {
      if (at <= tick && at >= current) {
        current = at;
        duration = value;
      }
    }
    const bpm = Math.round((time === "6/8" ? 40000000 : 60000000) / duration);
    if (bpm < MIN_GROOVE_BPM || bpm > MAX_GROOVE_BPM)
      warnings.add(`Playback tempo is limited to ${MIN_GROOVE_BPM}–${MAX_GROOVE_BPM} BPM.`);
    return bpm;
  }
  return {
    name: name || "MIDI reference",
    meter: time,
    bars,
    ticksPerBar,
    tempoAt,
    lanes,
    warnings,
  };
}

/** Decode in memory only. A format-0 file can still have separate voice and percussion channels. */
export function inspectMidiReference(buffer: ArrayBuffer) {
  const file = readMidi(buffer);
  return {
    name: file.name,
    bpm: file.tempoAt(0),
    meter: file.meter,
    bars: file.bars,
    tracks: file.lanes.map(({ id, name, notes, drums }) => ({
      id,
      name,
      noteCount: notes.length,
      drums,
    })),
    warnings: [...file.warnings],
  };
}

const FAMILIES: GrooveInstrument[] = [
  "piano",
  "bell",
  "organ",
  "guitar",
  "pluck",
  "strings",
  "strings",
  "brass",
  "brass",
  "pad",
  "synth",
  "pad",
  "synth",
  "pluck",
  "marimba",
  "synth",
];
function instrument(program: number): GrooveInstrument {
  if (program === 4 || program === 5) return "rhodes";
  if (program === 12 || program === 13) return "marimba";
  if (program === 24 || program === 25) return "pluck";
  if (program === 29 || program === 30) return "distguitar";
  if (program >= 52 && program <= 54) return "choir";
  if (program === 72 || program === 73) return "flute";
  return FAMILIES[Math.floor(program / 8)] ?? "piano";
}

/** The score has one chord per bar. Keep shorter attacks in the note lane so they
 * never become a full bar of accompaniment or obscure a deliberate rest. */
function harmonyFor(lane: Lane & { average: number }, bars: number, perBar: number) {
  const groups = new Map<number, Note[]>();
  for (const note of lane.notes) {
    if (note.start % perBar || note.end % perBar) continue;
    const stack = groups.get(note.start) ?? [];
    stack.push(note);
    groups.set(note.start, stack);
  }
  const symbols = Array<string>(bars).fill(".");
  const voiced = new Set<Note>();
  for (const [start, stack] of groups) {
    const end = stack[0]?.end;
    if (
      !end ||
      stack.length < 3 ||
      stack.some((n) => n.end !== end) ||
      symbols[start / perBar] !== "."
    )
      continue;
    const chord = identifyMidiChord(stack.map((n) => n.pitch));
    if (!chord) continue;
    symbols.fill(chord, start / perBar, end / perBar);
    for (const note of stack) voiced.add(note);
  }
  return { lane, symbols, voiced };
}

/** Sweep note boundaries, keeping work bounded even for heavily overlapping sustained notes. */
function voice(notes: Note[], steps: number, perBar: number, bass: boolean, warnings: Set<string>) {
  if (!notes.length) return "";
  const active = new Map<number, Note>();
  const tokens: string[] = [];
  let previous = "";
  let cursor = 0;
  for (let s = 0; s < steps; s++) {
    for (const [pitch, note] of active) if (note.end <= s) active.delete(pitch);
    while (notes[cursor]?.start === s) {
      const note = notes[cursor++];
      if (note) active.set(note.pitch, note);
    }
    const pitches = [...active.keys()].sort((a, b) => a - b);
    if (pitches.length > (bass ? 1 : 4)) {
      warnings.add(
        bass
          ? "Overlapping bass notes use the lowest pitch."
          : "Lead chords use the highest four notes.",
      );
    }
    const selected = bass ? pitches.slice(0, 1) : pitches.slice(-4);
    const symbol = selected
      .map((p) => NOTE_NAMES[p % 12] + String(Math.floor(p / 12) - 1))
      .join("+");
    const attacks = selected.map((p) => active.get(p)).filter((n) => n?.start === s);
    const velocity = Math.max(0, ...attacks.map((n) => n?.velocity ?? 0));
    const accent = velocity >= 105 ? "!" : velocity > 0 && velocity < 50 ? "?" : "";
    tokens.push(!symbol ? "." : symbol === previous && !attacks.length ? "~" : symbol + accent);
    previous = symbol;
  }
  return groupBars(tokens, perBar);
}

const KIT: Record<number, string> = {
  35: "k",
  36: "k",
  37: "b",
  38: "s",
  39: "c",
  40: "s",
  42: "h",
  44: "h",
  46: "o",
  49: "x",
  51: "r",
  52: "x",
  53: "r",
  54: "t",
  55: "x",
  57: "x",
  59: "r",
  69: "t",
  70: "t",
};
function drums(notes: Note[], steps: number, perBar: number, warnings: Set<string>) {
  const hits = Array.from({ length: steps }, () => new Set<string>());
  for (const note of notes) {
    const kind = KIT[note.pitch];
    if (!kind) {
      warnings.add("Some percussion sounds are outside the available kit and were omitted.");
      continue;
    }
    hits[note.start]?.add(kind === "s" && note.velocity < 45 ? "g" : kind);
  }
  const pattern = hits.map((hit) => {
    const primary = [..."ksgcboxrth"].find((c) => hit.has(c));
    if (!primary) return ".";
    const withHat = (primary === "k" || primary === "s") && hit.has("h");
    if (hit.size > (withHat ? 2 : 1))
      warnings.add("Overlapping drum hits were reduced to one sound or a kick/snare with hi-hat.");
    return withHat ? primary.toUpperCase() : primary;
  });
  if (pattern.every((c) => c === ".")) return;
  const bars: string[] = [];
  for (let i = 0; i < steps; i += perBar) bars.push(pattern.slice(i, i + perBar).join(""));
  return bars.join(" ");
}

export function importMidiReference(
  buffer: ArrayBuffer,
  options: MidiReferenceOptions = {},
): {
  score: CompiledGrooveSpec;
  warnings: string[];
} {
  const file = readMidi(buffer);
  const { warnings, ticksPerBar, meter } = file;
  const startBar = options.startBar ?? 0;
  const count = options.bars ?? file.bars - startBar;
  if (
    !Number.isInteger(startBar) ||
    startBar < 0 ||
    startBar >= file.bars ||
    !Number.isInteger(count) ||
    count < 1
  ) {
    throw new Error("Select whole bars within the MIDI file.");
  }
  const start = startBar * ticksPerBar;
  const timing = grooveTiming(file.tempoAt(start), meter);
  const bars = Math.min(count, file.bars - startBar, timing.maxBars);
  if (bars < Math.min(count, file.bars - startBar))
    warnings.add(`The 60 second limit fits ${bars} whole bars at this tempo.`);
  const end = start + bars * ticksPerBar;
  const perBar = timing.sixteenthsPerBar;
  const steps = bars * perBar;
  function slot(tick: number) {
    const pos = ((tick - start) * perBar) / ticksPerBar;
    if (tick > start && tick < end && !Number.isInteger(pos))
      warnings.add("Timing was rounded to the nearest sixteenth note.");
    return Math.round(pos);
  }
  const lanes = file.lanes.map((lane) => {
    const notes: Note[] = [];
    let pitchSum = 0;
    for (const note of lane.notes) {
      if (note.start >= end || (lane.drums ? note.start < start : note.end <= start)) continue;
      if (!lane.drums && (note.pitch < MIN_NOTE_MIDI || note.pitch > MAX_NOTE_MIDI)) {
        warnings.add("Pitches outside A0–C8 were omitted.");
        continue;
      }
      const first = Math.max(0, Math.min(steps - 1, slot(note.start)));
      const last = lane.drums ? first + 1 : Math.max(first + 1, Math.min(steps, slot(note.end)));
      notes.push({ ...note, start: first, end: last });
      pitchSum += note.pitch;
    }
    return { ...lane, notes, average: pitchSum / Math.max(1, notes.length) };
  });
  const pitched = lanes.filter((l) => !l.drums);
  const harmony = pitched
    .filter((l) => l.id !== options.bassTrack && options.leadTrack !== -1)
    .map((l) => harmonyFor(l, bars, perBar))
    .filter((h) => h.voiced.size)
    .sort((a, b) => b.voiced.size - a.voiced.size)[0];
  if (harmony) {
    const lane = harmony.lane;
    lane.notes = lane.notes.filter((n) => !harmony.voiced.has(n));
    lane.average = lane.notes.reduce((sum, n) => sum + n.pitch, 0) / Math.max(1, lane.notes.length);
  }
  const available = pitched.filter((l) => l.notes.length).sort((a, b) => a.average - b.average);
  function choose(id: number | undefined, other: number | undefined, bass: boolean) {
    if (id === -1) return;
    if (id === undefined) {
      const candidate = available.filter((l) => l.id !== other).at(bass ? 0 : -1);
      if (candidate && available.length === 1) {
        const bassPart =
          (candidate.program >= 32 && candidate.program <= 39) ||
          /\bbass\b/i.test(candidate.name) ||
          (!!harmony && candidate.average < 48);
        if (bassPart !== bass) return;
      }
      return candidate;
    }
    const track = pitched.find((l) => l.id === id);
    if (!track || id === other)
      throw new Error("Choose different pitched tracks for lead and bass.");
    if (!track.notes.length && track !== harmony?.lane)
      warnings.add("A selected track has no notes in this excerpt.");
    return track;
  }
  const lead = choose(options.leadTrack, options.bassTrack, false);
  const low = choose(options.bassTrack, lead?.id, true);
  if (
    options.leadTrack !== -1 &&
    options.bassTrack !== -1 &&
    available.some((l) => l !== lead && l !== low)
  )
    warnings.add(
      "Additional voices were omitted. Choose different lead or bass tracks to include them.",
    );
  const melody = voice(lead?.notes ?? [], steps, perBar, false, warnings);
  const bass = voice(low?.notes ?? [], steps, perBar, true, warnings);
  const drumPattern = drums(
    lanes.filter((l) => l.drums).flatMap((l) => l.notes),
    steps,
    perBar,
    warnings,
  );
  if (!melody && !bass && !drumPattern && !harmony)
    throw new Error("No notes can be played from these tracks and bars.");
  const score = signScore({
    title: options.title?.trim() || file.name,
    bpm: timing.bpm,
    meter,
    instrument: instrument(lead?.program ?? harmony?.lane.program ?? 0),
    harmonyInstrument: harmony ? instrument(harmony.lane.program) : undefined,
    drumStyle: drumPattern ? "rock" : "none",
    bassStyle: low?.program === 32 ? "swing" : "none",
    melody,
    bass,
    chords: (harmony?.symbols ?? Array(bars).fill(".")).join(","),
    drumPattern,
    swing: 0,
    performance: "faithful",
    leadSteps: perBar,
    bassSteps: perBar,
  });
  return { score, warnings: [...warnings] };
}
