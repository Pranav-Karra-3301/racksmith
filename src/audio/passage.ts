import type { Song } from "./songs/score";

function normalized(text: string) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\d]+/gu, " ")
    .trim()
    .replace(/\b(pre|post) ?chorus\b/g, "$1 chorus");
}

export function requestedLoop(text: string): boolean | undefined {
  text = text.replace(/\brepeat (?:section|passage)\b/gi, "");
  if (
    /\b(?:no|don['’]?t|do not|stop|without|disable|turn off)\s+(?:the )?(?:loop(?:ing)?|repeat(?:ing)?)\b|\b(?:play (?:it )?(?:once|through)|(?:loop|repeat) off|one[- ]shot)\b/i.test(
      text,
    )
  )
    return false;
  if (/\b(loop(?:ing)?|repeat)\b/i.test(text)) return true;
  return;
}

/** Standalone transport commands should behave like the Loop checkbox. */
export function loopCommand(text: string) {
  const command = text
    .toLowerCase()
    .trim()
    .replace(/[.!?]+$/, "")
    .replace(/^please /, "")
    .replace(/ please$/, "");
  if (
    /^(?:(?:no|don['’]?t|do not|stop|without|disable|enable|turn (?:off|on)) (?:the )?)?(?:loop(?:ing)?|repeat(?:ing)?)(?: it| this| on| off| the song)?$|^play (?:it )?(?:once|through)$|^one[- ]shot$/.test(
      command,
    )
  )
    return requestedLoop(command);
  return;
}

/** A title such as “Synth riff” names a passage and should not change a piano take. */
export function withoutPassageLabels(text: string) {
  return text.replace(
    /\b(?:piano|arp|guitar|synth|strings|flute|bass|lead|beat|repeat) (?:section|passage|riff|hook)\b/gi,
    "",
  );
}

export const signaturePart =
  "(?:(?:(?:most )?(?:recogni[sz]able|iconic|famous|memorable|popular)|signature|catchiest|best|main) (?:(?:part|bit|section|passage|motif|hook|riff)s?|melod(?:y|ies))|(?:part|bit|riff|hook) (?:that )?(?:everyone|everybody) knows)";
const requestsSignature = new RegExp(`\\b${signaturePart}\\b`);
const part =
  "(?:verse|(?:pre |post )?chorus|intro|hook|riff|bridge|outro|opening|drop|ending|(?:bass|synth|guitar|flute|piano) (?:riff|hook)|return|break|main theme)";
const whole = /\b(?:the |this )?(?:whole|entire|full) (?:song|arrangement|piece|track|version)\b/;
const targeted = new RegExp(
  `\\b(?:${signaturePart}|${part}|section|passage) (?:please )?(?:of|from|for|by) (.+)$`,
);
const current =
  /^(?:(?:it|this|that|itself)(?=$| (?:song|take|track|score|arrangement|piece|version|one|on|with|at|please)\b)|(?:the )?(?:current|same|selected|existing|previous|active|present|last) (?:song|take|track|score|arrangement|one)|(?:the|our) (?:song|score|track|take|arrangement))\b/;

/** An unknown title must not fall back to the last played song. */
export function passageTarget(text: string) {
  const target = normalized(text).match(targeted)?.[1];
  if (
    !target ||
    /^(?:the )?(?:first |last )?\d+ (?:bars?|seconds?|s|measures?)\b|^(?:me|now|the start|the beginning|bar \d+)\b/.test(
      target,
    )
  )
    return;
  return current.test(target) ? "current" : "named";
}
const partRequest = new RegExp(
  "\\b(?:only|just|play|loop|repeat|hear|isolate|use|extract|give me|skip to|start (?:at|with)) (?:me )?(?:only |just )?(?:the |its |this )?" +
    part +
    "\\b",
);
const partName = new RegExp(`^(?:the )?${part}(?: only| please| section| loop)?$`);

/** Recognize passage requests before treating "chorus" as a modulation effect. */
export function wantsPassage(text: string) {
  const words = normalized(text);
  return (
    requestsSignature.test(words) ||
    whole.test(words) ||
    !!passageTarget(text) ||
    partRequest.test(words) ||
    partName.test(words) ||
    (/\b(?:section|passage)\b/.test(words) &&
      !/\b(?:write|make|add|create|new|insert)\b/.test(words))
  );
}

export function passageRange(song: Song, index: number) {
  return {
    start: song.sections.slice(0, index).reduce((n, s) => n + s.chords.length, 0),
    bars: song.sections[index]?.chords.length ?? 0,
  };
}

/** "missing" is different from an unrestricted request. Never substitute a verse for a chorus. */
export function requestedPassage(song: Song, text: string) {
  const query = normalized(text).replace(
    /\b(?:stereo|add|with|plus|without|no|disable|remove|bypass|turn off|turn on|use a) (?:a |the )?chorus(?: effect)?\b|\bchorus (?:effect|pedal|fx)\b/g,
    "",
  );
  if (whole.test(query))
    return { start: 0, bars: song.sections.reduce((n, s) => n + s.chords.length, 0) };
  if (requestsSignature.test(query)) return passageRange(song, 0);
  const has = (name: string) => ` ${query} `.includes(` ${name} `);
  const sections = song.sections
    .map(({ name }, index) => ({ name: normalized(name), index }))
    .sort((a, b) => b.name.length - a.name.length);
  const section = sections.find(({ name }) => {
    if (!has(name)) return false;
    if (name === "chorus" && (has("pre chorus") || has("post chorus"))) return false;
    if (/^(?:piano|guitar|synth|arp|strings|bass|beat|repeat|lead|build|band|duet)$/.test(name))
      return has(`${name} section`) || has(`${name} passage`);
    return true;
  });
  if (section) return passageRange(song, section.index);
  if (/\b(pre chorus|post chorus|chorus|verse|bridge|outro|drop|break)\b/.test(query))
    return "missing" as const;
  if (/\b(hook|riff|intro|opening|main theme)\b/.test(query)) return passageRange(song, 0);
  if (/\bending\b/.test(query)) return passageRange(song, song.sections.length - 1);
  return;
}
