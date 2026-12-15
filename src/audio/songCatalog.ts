import {
  changeMeter,
  fitLength,
  requestedBars,
  requestedMeter,
  requestedTranspose,
  requestedTuning,
  transposeScore,
  varyBass,
  varyDrums,
  wantsVariety,
} from "./arrangement";
import type { CompiledGrooveSpec, GrooveInstrument, GroovePerformance } from "./grooveConstants";
import { MAX_GROOVE_BPM, MIN_GROOVE_BPM } from "./grooveConstants";
import { grooveTiming } from "./grooveGrid";
import { scoreExcerpt, signScore } from "./grooveScore";
import { passageRange, requestedLoop, requestedPassage, withoutPassageLabels } from "./passage";
import { createSongLookup } from "./songLookup";
import { featured } from "./songs/featured";
import { keys } from "./songs/keys";
import { modernPop } from "./songs/modernPop";
import { pop } from "./songs/pop";
import { rap } from "./songs/rap";
import { riffs } from "./songs/riffs";
import { fullScore, type Song } from "./songs/score";

export const SONGS: readonly Song[] = [
  ...featured,
  ...riffs,
  ...keys,
  ...pop,
  ...modernPop,
  ...rap,
];

export function songDemoSpec(id: string) {
  const song = featured.find((s) => s.id === id);
  return song ? fullScore(song) : undefined;
}

export const findSong = createSongLookup(SONGS);

const pairedGuitar = "(?:12|twelve)[ -]?string(?: (?:acoustic )?guitar)?";
const twelveString = new RegExp(`\\b${pairedGuitar}\\b`, "i");

export function requestedInstrument(text: string): GrooveInstrument | undefined {
  if (/\b(chiptune|8[ -]?bit|chip tune)\b/i.test(text)) return "chiptune";
  if (/\b(electric piano|rhodes)\b/i.test(text)) return "rhodes";
  if (/\b(piano|grand piano)\b/i.test(text)) return "piano";
  if (twelveString.test(text)) return "twelve";
  if (/\b(?:acoustic|steel[ -]string)(?: guitar)?\b/i.test(text)) return "pluck";
  if (/\bclean (?:electric )?guitar\b/i.test(text)) return "guitar";
  if (/\b(wurlitzer|organ|flute|brass|bell|marimba|arp|choir|pad|strings|pluck)\b/i.test(text))
    return text
      .toLowerCase()
      .match(
        /\b(wurlitzer|organ|flute|brass|bell|marimba|arp|choir|pad|strings|pluck)\b/i,
      )?.[1] as GrooveInstrument;
  if (/\b(distorted guitar|electric guitar|metal|grunge|power chords?)\b/i.test(text))
    return "distguitar";
  if (/\bguitar\b/i.test(text)) return "guitar";
  if (/\b(?:sawtooth|saw (?:synth|lead)|(?:on|to|only|solo) (?:a )?saw|analog lead)\b/i.test(text))
    return "saw";
  if (/\b(synth|synthpop|synthwave|synthesizer)\b/i.test(text)) return "synth";
  return;
}
const soloVoice = `(?:electric piano|piano|${pairedGuitar}|(?:(?:acoustic|steel[ -]string|clean(?: electric)?|electric|distorted) )?guitar|rhodes|organ|flute|marimba|synth|saw|chiptune|strings|brass|arp|choir|pad|pluck|bell|wurlitzer)`;
const voiceAlone = new RegExp(
  `\\b(?:(?:solo|only|just) (?:an? |the )?${soloVoice}|${soloVoice} (?:only|solo))\\b`,
  "i",
);
const singleInstrument = new RegExp(
  `^(?:please )?(?:(?:play (?:it )?on|on|use|try|solo|just|only) (?:an? |the )?${soloVoice}|${soloVoice} (?:only|solo))(?: please)?[.!?]*$`,
  "i",
);

export function voiceCommand(text: string) {
  return singleInstrument.test(text.trim());
}

export function requestsSolo(text: string) {
  return voiceAlone.test(text);
}
export function requestedTempo(prompt: string, base?: number) {
  const relative =
    prompt.match(
      /\b(?:speed (?:it |this )?up|slow (?:it |this )?down|(?:raise|lower|increase|decrease) (?:the )?tempo|tempo (?:up|down)) (?:by )?(\d{1,3})\s*bpm\b/i,
    )?.[1] ?? prompt.match(/\b(\d{1,3})\s*bpm\s+(?:faster|slower|quicker)\b/i)?.[1];
  if (relative && base)
    return Math.max(
      MIN_GROOVE_BPM,
      Math.min(
        MAX_GROOVE_BPM,
        base + Number(relative) * (/\b(?:slower|lower|down|decrease)\b/i.test(prompt) ? -1 : 1),
      ),
    );
  const value =
    prompt.match(/\b(\d{2,3})\s*bpm\b/i)?.[1] ??
    prompt.match(/\b(?:tempo|bpm)\s*(?:of|to|=|:)?\s*(\d{2,3})\b/i)?.[1];
  return value ? Math.max(MIN_GROOVE_BPM, Math.min(MAX_GROOVE_BPM, Number(value))) : undefined;
}

export function requestedPerformance(text: string): GroovePerformance | undefined {
  const loop = requestedLoop(text);
  if (loop !== undefined) return loop ? "loop" : "faithful";
  if (/\b(faithful|original)\b/i.test(text)) return "faithful";
  if (wantsVariety(text)) return "faithful";
  if (/\b(remix|reimagine|reinterpret|variation|flip)\b/i.test(text)) return "variation";
  return undefined;
}

export function arrangeSong(song: Song, prompt = "", mode?: GroovePerformance): CompiledGrooveSpec {
  const original = fullScore(song);
  // Exclude the title itself ("Sweet Child O' Mine", "Beat It", etc.) from style parsing.
  const directions = prompt
    .toLowerCase()
    .replace(song.title.toLowerCase(), "")
    .replace(song.artist.toLowerCase(), "")
    .replace(/\s+/g, " ")
    .trim();
  // “Guitar section” and “Repeat section” are names of passages.
  const text = withoutPassageLabels(directions);
  const performance = requestedPerformance(text) ?? mode ?? "faithful";
  const synthpop = /synth[- ]?pop/.test(text);
  const lead =
    requestedInstrument(text) ??
    (performance === "variation"
      ? song.instrument === "piano"
        ? "synth"
        : "piano"
      : song.instrument);
  const alone = requestsSolo(text);
  const mute =
    alone ||
    /\b((?:no|without|remove|mute) (?:the )?(?:drums?|percussion|beat)|a cappella)\b/.test(text);
  const drums = mute
    ? "none"
    : /\btrap\b/.test(text)
      ? "trap"
      : lead === "chiptune"
        ? "chiptune"
        : synthpop || /\bdisco\b/.test(text)
          ? "disco"
          : /\b(?:rock|grunge|metal)\b/.test(text)
            ? "rock"
            : /lo[- ]?fi/.test(text)
              ? "boom-bap"
              : /\b(?:house|edm)\b/.test(text)
                ? "four-on-floor"
                : song.drums;
  const instrument = song.id === "mesmerised" && /dreamy synth/.test(text) ? "arp" : lead;
  const cover = alone || new RegExp(`\\bon (?:an? |the )?${soloVoice}\\b`, "i").test(text);
  const source = signScore({
    ...original,
    tuningCents: requestedTuning(text, original.tuningCents) ?? original.tuningCents,
    performance,
    instrument,
    bassInstrument:
      cover || (instrument === "piano" && instrument !== song.instrument)
        ? instrument
        : original.bassInstrument,
    harmonyInstrument: cover
      ? instrument
      : instrument === song.instrument
        ? song.harmony
        : instrument === "synth"
          ? "pad"
          : instrument,
    drumStyle: drums,
    bassStyle: drums !== song.drums && drums !== "none" ? drums : original.bassStyle,
    drumPattern: drums === song.drums ? original.drumPattern : undefined,
  });
  const passage = requestedPassage(song, directions);
  const segmentRange =
    passage && passage !== "missing"
      ? passage
      : performance === "loop" && !/\b(?:whole|entire|full)\b/.test(text)
        ? passageRange(song, 0)
        : undefined;
  const bpm = requestedTempo(text, song.bpm) ?? song.bpm;
  const meter = requestedMeter(text) ?? source.meter ?? "4/4";
  const requested = requestedBars(text, grooveTiming(bpm, meter).barSec);
  const segment = scoreExcerpt(source, segmentRange?.start, segmentRange?.bars, bpm);
  let placed = changeMeter(segment, meter);
  if (wantsVariety(text)) {
    if (placed.drumStyle !== "none" && !/\b(?:keep|same) (?:the )?(?:drums|beat)\b/i.test(text))
      placed = varyDrums(placed);
    if (song.hookPart !== "bass" && !/\b(?:keep|same) (?:the )?bass(?:line)?\b/i.test(text))
      placed = varyBass(placed, true);
  }
  return transposeScore(
    requested ? fitLength(placed, requested) : placed,
    requestedTranspose(text, song.key),
  );
}
