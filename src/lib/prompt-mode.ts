import { faultForPrompt } from "../audio/faultCatalog";
import { passageTarget, requestedLoop, wantsPassage } from "../audio/passage";
import { findSong, voiceCommand } from "../audio/songCatalog";
import { EFFECTS, isMusicPrompt, referencesCurrentAudio, SOUND_WORLD } from "./music-intent";
import { CLEAN_SCRATCH_PROGRAM } from "./rack-presets";

export { isMusicPrompt, shouldSearch } from "./music-intent";

export type PromptMode = "build" | "edit" | "arrange";

const EDIT_LEAD =
  /^(\+|add\b|fix\b|remove\b|cut\b|boost\b|more\b|less\b|tame\b(?!\s+impala)|make it\b|make the\b|patch\b|splice\b|strip\b|de-ess\b|de-mud\b|demud\b|dial\b|turn (up|down)\b|crank\b|bypass\b|mute\b|disable\b|enable\b)/i;
const SCORE_CHANGE =
  /\b(less repetitive|more variation|less repetition|fewer repeats?|switch to|change to|play (?:it|this) (?:on|as)|transpose|standard tuning|concert pitch|a\s*=?\s*440|cents?|semitones?|key of|tempo|bpm|speed (?:this |it )?up|slow (?:this |it )?down|faster|slower|after the verse|bridge|outro|verse|riff|melody|drums?|kick|snare|hats?|percussion|bass(?: ?line)?|lead|harmony|hook|chords?|arrangement|loop|extend|bars?|keep the bass|bass only|instrument|same notes|solo (?:piano|guitar)|(?:piano|guitar) only)\b/i;

export function classifyPromptMode(prompt: string, currentProgram?: string | null): PromptMode {
  const text = prompt.trim();
  const base = currentProgram?.trim();
  if (!base) return "build";
  if (faultForPrompt(text)) return "edit";
  const target = passageTarget(text);
  if (target === "current" && /\bGroove\s*\(/.test(base)) return "arrange";
  if (referencesCurrentAudio(text)) return "edit";
  if (target === "named") return "build";
  if (base === CLEAN_SCRATCH_PROGRAM) return "build";
  if (findSong(text)) return "build";
  if (
    /\bGroove\s*\(/.test(base) &&
    (wantsPassage(text) ||
      voiceCommand(text) ||
      (requestedLoop(text) !== undefined &&
        !/\b(?:new|original|create|write|generate|build|compose|beat)\b/i.test(text)))
  )
    return "arrange";
  if (
    /\b(?:new|another|recreate|compose|write|generate|build|create|original)\b/i.test(text) &&
    isMusicPrompt(text) &&
    !/\b(keep|same|current|existing)\b/i.test(text)
  )
    return "build";
  if (
    /\bGroove\s*\(/.test(base) &&
    /\b(?:[346]\s*\/\s*[48]|(?:put (?:it |this )?)?in [A-G][b#]?(?: major| minor|m)?$|play (?:it |this )?on|only the (?:verse|chorus|hook|intro)|repeat the|change key)\b/i.test(
      text,
    )
  )
    return "arrange";
  if (
    /\bGroove\s*\(/.test(base) &&
    SCORE_CHANGE.test(text) &&
    (!EFFECTS.test(text) ||
      /\b(verse|melody|hook|drums|riff|tempo|chords|transpose|harmony|lead|bass.{0,12}db)\b/i.test(
        text,
      ))
  )
    return "arrange";
  if (EDIT_LEAD.test(text)) return "edit";
  if (SOUND_WORLD.test(text) || isMusicPrompt(text)) return "build";
  return EFFECTS.test(text) ? "edit" : "build";
}
