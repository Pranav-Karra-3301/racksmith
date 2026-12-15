import { passageTarget } from "../audio/passage";
import { findSong } from "../audio/songCatalog";
import { ownedAudio } from "../audio/songLookup";

const MUSIC =
  /\b(music|beat|song|track|soundtrack|theme|groove|jam|loop|cover|remix|ballad|riff|melody|bassline|drums?|bpm|trap|808|phonk|drill|dnb|drum and bass|jungle|afrobeats|reggaeton|amapiano|r&b|rnb|neo[- ]?soul|metal|grunge|punk|orchestral|cinematic|choir|strings|piano|synth[- ]?pop|rock|pop|classical|overcooked|chiptune|8-bit|8bit|bossa|synthwave|lo-fi|lofi|jazz|funk|disco|house|techno|edm|nu-disco|psych|psychedelic|indie|dream[- ]?pop|shoegaze|chillwave|french touch)\b/i;
const ARTIST =
  /\b(tame impala|parcels|scenic|daft punk|khruangbin|mac demarco|men i trust|metro boomin|travis scott|future|drake|kendrick|kanye|carti|weeknd|frank ocean|sza|hans zimmer|bad bunny|nirvana|queen|michael jackson|coldplay|eagles|barry manilow|taylor swift|beyonce|lana del rey)\b/i;
export const SOUND_WORLD =
  /\b(apollo|capsule|astronaut|spacesuit|helmet|drive[- ]?thru|intercom|through a wall|next room|underwater|submarine|hydrophone|haunted|cathedral|nasa)\b/i;
export const EFFECTS =
  /\b(\d+(?:\.\d+)?\s*k?hz|\d+(?:\.\d+)?\s*db|hum|mud\w*|harsh|sibilan\w*|reverb|delay|echo|chorus|phaser|tremolo|autopan|sidechain|compress\w*|eq|highpass|lowpass|notch|bandpass|saturat\w*|tape|vinyl|warmth|warmer|brighter|darker|cleaner|wider|tighter|punchier|louder|quieter|wetter|drier|vocal|mic|voice|radio|podcast|recording|bypass|mastering|noise|de-ess|patch|distortion)\b/i;

export function referencesCurrentAudio(text: string) {
  return ownedAudio.test(text.toLowerCase());
}
export function isMusicPrompt(text: string): boolean {
  if (referencesCurrentAudio(text)) return false;
  if (findSong(text) || passageTarget(text) === "named") return true;
  if (
    /\b(my (?:recording|voice|audio|cover|guitar|podcast)|process (?:my|this)|compress|mix my|remove (noise|hum)|de-ess|master my)\b/i.test(
      text,
    )
  )
    return false;
  return (
    MUSIC.test(text) ||
    ARTIST.test(text) ||
    /\b(recreate|remake|instrumental|inspired by|compos\w+)\b/i.test(text)
  );
}

/** Keep a named reference separate from open-ended requests for an original piece. */
export function namedReference(text: string) {
  if (passageTarget(text) === "named") return true;
  if (/\b(my (?:next )?cover|original|inspired|style|sketch|vibe)\b/i.test(text)) return false;
  if (
    /\S\s+[-—–]\s+\S/.test(text) ||
    /\b(?:recreate|remake|cover of|version of|song called|played on)\b|\bcover$|\S +by +[^\d\s]|["“][^"”]+["”]/i.test(
      text,
    )
  )
    return true;
  const prefix = text.match(
    /^(.+?)\s+on (?:a |the )?(?:piano|guitar|synth|organ|flute|marimba|strings|brass|rhodes|chiptune)\b/i,
  )?.[1];
  const subject = prefix?.replace(/^play\s+/i, "");
  return (
    !!subject &&
    !MUSIC.test(subject) &&
    !/^(play|it|this|a|make|give|write|create|compose|generate|render|try|switch|change|same|put)\b/i.test(
      subject,
    )
  );
}

/** Only ask for reference facts for an unknown title or artist. Never send a live rack to search. */
export function shouldSearch(prompt: string): boolean {
  const text = prompt.trim();
  if (
    !text ||
    referencesCurrentAudio(text) ||
    findSong(text) ||
    SOUND_WORLD.test(text) ||
    /\b(my |this )(recording|clip|mic|audio|song|voice|guitar|mix|podcast|vocal|track)\b/i.test(
      text,
    )
  )
    return false;
  if (namedReference(text)) return true;
  if (EFFECTS.test(text)) return false;
  if (ARTIST.test(text)) return true;
  if (
    MUSIC.test(text) ||
    /^(?:create|make|build|cut|add|turn|remove|keep|vary|change|loop|record|fix|clean|master|apply|amplify|boost|more|less|give|reduce|patch|mix|switch|mute)\b/i.test(
      text,
    )
  )
    return false;
  return text.length <= 100 && /^[\p{L}\p{N}]/u.test(text);
}
