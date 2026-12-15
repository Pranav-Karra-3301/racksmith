import { createParser, isElementNode, mergeStatements } from "@openuidev/lang-core";
import {
  addResponse,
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
} from "../audio/arrangement";
import { compileRackGraph } from "../audio/graphCompiler";
import type { CompiledGrooveSpec } from "../audio/grooveConstants";
import { MAX_GROOVE_BPM, MIN_GROOVE_BPM } from "../audio/grooveConstants";
import { buildGrooveGrid } from "../audio/grooveGrid";
import { grooveStatement, scoreExcerpt, signScore } from "../audio/grooveScore";
import {
  requestedLoop,
  requestedPassage,
  wantsPassage,
  withoutPassageLabels,
} from "../audio/passage";
import { findSong, requestedInstrument, requestedTempo, requestsSolo } from "../audio/songCatalog";
import { fullScore, type Song } from "../audio/songs/score";
import { getRackLibrarySpec } from "./rack-schema";

function parse(program: string) {
  const { schema } = getRackLibrarySpec();
  if (!schema) throw Error("Missing rack schema");
  return createParser(schema, "Rack").parse(program);
}

export function readProgramScore(program: string) {
  if (!program.includes("Groove")) return null;
  const parsed = parse(program);
  const source = parsed.root?.props.source;
  if (!isElementNode(source) || !source.statementId) return null;
  const score = compileRackGraph(parsed, parsed.stateDeclarations).source;
  return score ? { id: source.statementId, score } : null;
}

export function toggleEffect(program: string, prompt: string) {
  const effect = prompt
    .match(
      /\b(reverb|hall|echo|delay|chorus|phaser|tremolo|autopan|saturation|drive|tape|compressor|notch|lo-?fi)\b/i,
    )?.[1]
    ?.toLowerCase();
  if (
    !effect ||
    !/\b(bypass|remove|disable|take out|turn off|without|enable|unbypass|turn on|restore|bring back)\b/i.test(
      prompt,
    )
  )
    return null;
  const aliases: Record<string, string> = {
    hall: "reverb",
    echo: "delay",
    autopan: "tremolo",
    tape: "saturator",
    saturation: "saturator",
    drive: "saturator",
    "lo-fi": "lofi",
  };
  const parsed = parse(program);
  const stages = compileRackGraph(parsed, parsed.stateDeclarations).stages;
  const stage = stages.find((s) => s.stageType === (aliases[effect] ?? effect));
  const off = !/\b(enable|unbypass|turn on|restore|bring back)\b/i.test(prompt);
  return stage?.bypassVarName ? `${stage.bypassVarName} = ${off}` : "";
}

/** Slice from the current performance where possible. A cropped take can recover other
 * passages from its written score without losing its key, mixer, instruments or tempo. */
function selectPassage(source: CompiledGrooveSpec, song: Song, start: number, bars: number) {
  const base = source.catalogBar;
  if (base === undefined) return;
  const g = buildGrooveGrid(source);
  if (base >= 0 && start >= base && start + bars <= base + g.bars)
    return scoreExcerpt(source, start - base, bars);
  const original = fullScore(song);
  // Start at the original tempo so a slow, shortened take can still reach its final bars.
  const section = scoreExcerpt(original, start, bars, source.bpm);
  const written = transposeScore(changeMeter(section, g.meter), source.catalogShift ?? 0);
  return signScore({
    ...source,
    catalogBar: start,
    melody: written.melody,
    bass: written.bass,
    chords: written.chords,
    leadSteps: written.leadSteps,
    bassSteps: written.bassSteps,
    drumPattern: source.drumStyle === original.drumStyle ? written.drumPattern : undefined,
  });
}

export function editScore(prompt: string, source: CompiledGrooveSpec) {
  const instruction = prompt.toLowerCase();
  const passage = wantsPassage(instruction);
  const text = passage ? withoutPassageLabels(instruction) : instruction;
  const lock = (part: string) =>
    new RegExp(`\\b(?:lock|preserve|keep|same) (?:the |my |this )?(?:${part})\\b`).test(text);
  const song = source.catalogBar === undefined ? undefined : findSong(source.title);
  const vary = wantsVariety(text);
  const lockBass =
    lock("bass|bassline") || ((lock("hook|riff") || vary) && song?.hookPart === "bass");
  const lockDrums = lock("drums|beat|percussion"),
    lockLead = lock("melody|lead");
  const tuningCents = requestedTuning(text, source.tuningCents);
  let score = tuningCents === undefined ? source : signScore({ ...source, tuningCents });
  if (passage) {
    const range = song && requestedPassage(song, instruction);
    if (!song || !range || range === "missing") return;
    const selected = selectPassage(score, song, range.start, range.bars);
    if (!selected) return;
    score = selected;
  }
  const mix = text.match(
    /\b(lead|melody|bass|harmony|chords|drums)\b.{0,18}?([+-]?\d{1,2}(?:\.\d+)?)\s*db\b/,
  );
  if (mix?.[1] && mix[2]) {
    const field =
      mix[1] === "drums"
        ? "drumsDb"
        : mix[1] === "bass"
          ? "bassDb"
          : ["chords", "harmony"].includes(mix[1])
            ? "harmonyDb"
            : "leadDb";
    const amount =
      Number(mix[2]) *
      (/reduce|cut|down|softer|less|quieter/.test(text) && !mix[2].startsWith("-") ? -1 : 1);
    const db = /\b(to|at)\s*[+-]?\d/.test(text) ? amount : (score[field] ?? 0) + amount;
    return signScore({ ...score, [field]: Math.max(-60, Math.min(12, db)) });
  }
  if (/\b(add|insert|make|create|write)\b.*\b(bridge|verse|chorus|outro|section)\b/.test(text)) {
    const verse =
      song && /after (?:the )?verse/.test(text) ? requestedPassage(song, "verse") : undefined;
    const insert = verse && verse !== "missing" ? verse.start + verse.bars : 4;
    const extended = addResponse(
      score,
      /\b(outro|end)\b/.test(text) ? buildGrooveGrid(score).bars : insert,
    );
    if (!extended) return;
    score = extended;
  }
  const alone = requestsSolo(text);
  const mute = alone || /\b(no|mute|drop|without|remove|disable|strip|take out)\b/.test(text);
  const restore =
    /\b(unmute|restore|enable|bring back|bring (?:the )?(?:drums?|percussion|bass|melody|lead|chords|harmony) back|turn on)\b/.test(
      text,
    );
  const drums = alone || /\b(drums?|percussion|hi hats?|kick|snare)\b/.test(text);
  const bass = /\bbass(?: ?line)?\b/.test(text) && !/\bbass hook\b/.test(text);
  const harmony = /\b(harmony|chords?)\b/.test(text);
  const lead = /\b(melody|lead)\b/.test(text);
  const voice = requestedInstrument(text);
  if (!lockDrums && ((vary && score.drumStyle !== "none") || drums)) {
    if (restore) {
      const start = score.catalogBar;
      const range = buildGrooveGrid(score);
      const written =
        song &&
        song.drums !== "none" &&
        score.drumStyle === "none" &&
        start !== undefined &&
        start >= 0
          ? changeMeter(scoreExcerpt(fullScore(song), start, range.bars, score.bpm), range.meter)
          : undefined;
      score = signScore({
        ...score,
        drumsDb: song?.drumsDb ?? 0,
        ...(written ? { drumStyle: written.drumStyle, drumPattern: written.drumPattern } : {}),
      });
    } else if (mute) {
      // A mute leaves authored fills available when the listener unmutes later.
      score = /\bmute\b/.test(text)
        ? signScore({ ...score, drumsDb: -60 })
        : signScore({ ...score, drumStyle: "none", drumPattern: undefined });
    } else {
      const style = text.match(
        /\b(trap|rock|disco|funk|dnb|swing|afro|bossa|psych|chiptune|boom-bap|four-on-floor)\b/,
      )?.[1];
      if (style)
        score = signScore({
          ...score,
          drumStyle: style as CompiledGrooveSpec["drumStyle"],
          drumPattern: undefined,
          drumsDb: 0,
        });
      else score = varyDrums(score);
    }
  }
  if (!lockBass && (vary || (bass && !voice))) {
    if (mute || restore) score = signScore({ ...score, bassDb: mute ? -60 : (song?.bassDb ?? 0) });
    else score = varyBass(score, vary);
  }
  if (voice && (!drums || mute || restore)) {
    if (harmony) score = signScore({ ...score, harmonyInstrument: voice });
    else if (bass && !lockBass) score = signScore({ ...score, bassInstrument: voice });
    else if (lead && !lockLead) score = signScore({ ...score, instrument: voice });
    else
      score = signScore({
        ...score,
        instrument: lockLead ? score.instrument : voice,
        harmonyInstrument: voice,
        bassInstrument: lockBass ? score.bassInstrument : voice,
      });
  }
  if ((mute || restore) && harmony)
    score = signScore({ ...score, harmonyDb: mute ? -60 : (song?.harmonyDb ?? 0) });
  if ((mute || restore) && lead && !lockLead)
    score = signScore({ ...score, leadDb: mute ? -60 : (song?.leadDb ?? 0) });
  const meter = requestedMeter(text);
  if (meter) score = changeMeter(score, meter);
  const transpose = requestedTranspose(
    text,
    song?.key ?? score.chords.split(",").find((x) => /^[A-G]/.test(x)) ?? "C",
    source.catalogShift,
  );
  if (transpose) score = transposeScore(score, transpose);
  const factor = /faster|speed (it |this )?up/.test(text)
    ? 1.1
    : /slower|slow (it |this )?down/.test(text)
      ? 0.9
      : 1;
  const tempo = requestedTempo(prompt, score.bpm) ?? Math.round(score.bpm * factor);
  if (tempo !== score.bpm) {
    const next = signScore({
      ...score,
      bpm: Math.max(MIN_GROOVE_BPM, Math.min(MAX_GROOVE_BPM, tempo)),
    });
    score = fitLength(next, buildGrooveGrid(next).bars);
  }
  const loop = requestedLoop(text);
  const bars = requestedBars(text, buildGrooveGrid(score).barSec);
  if (loop !== undefined) score = signScore({ ...score, performance: loop ? "loop" : "faithful" });
  if (bars || /\bextend\b/.test(text))
    score = fitLength(score, bars ?? buildGrooveGrid(score).bars + 4);
  return passage || score.signature !== source.signature ? score : undefined;
}

export function arrangementPatch(program: string, prompt: string) {
  const active = readProgramScore(program);
  if (!active) return;
  const updated = editScore(prompt, active.score);
  return updated ? grooveStatement(updated, active.id) : undefined;
}

/** Keep the active source attached to the same Rack as the controls. */
export function withProgramScore(program: string, score: CompiledGrooveSpec | null) {
  const parsed = parse(program);
  const props = parsed.root?.props;
  if (!props) return program;
  const current = isElementNode(props.source) ? props.source.statementId : undefined;
  if (!current && !score) return program;

  const ids = (items: unknown) => {
    if (!Array.isArray(items)) return [];
    return items.map((item) => {
      if (!isElementNode(item) || !item.statementId) throw Error("Expected a named rack control.");
      return item.statementId;
    });
  };
  const modules = ids(props.modules),
    notes = ids(props.notes);
  const sourceId = current ?? "groove";
  const previous = current && isElementNode(props.source) ? props.source.props.title : null;
  const namedForTrack =
    typeof previous === "string" &&
    (props.title === previous || String(props.title).startsWith(`${previous} · `));
  const suffix = namedForTrack ? String(props.title).slice(previous.length) : "";
  const title = namedForTrack ? (score?.title ?? "Studio effects") + suffix : props.title;
  const subtitle = namedForTrack
    ? score
      ? (findSong(score.title)?.hook ?? "Local reference")
      : "Current input"
    : props.subtitle;
  const tag =
    namedForTrack || /\b\d+ BPM · [346]\/[48]\b/.test(String(props.signalTag))
      ? score
        ? `${score.bpm} BPM · ${score.meter ?? "4/4"}`
        : "AUDIO"
      : props.signalTag;
  const fields = [
    JSON.stringify(title),
    JSON.stringify(subtitle),
    JSON.stringify(tag),
    `[${modules.join(", ")}]`,
    `[${notes.join(", ")}]`,
  ];
  if (score) fields.push(sourceId);
  const root = `root = Rack(${fields.join(", ")})`;
  return mergeStatements(
    program,
    `${root}\n${score ? grooveStatement(score, sourceId) : `${sourceId} = null`}`,
  );
}
