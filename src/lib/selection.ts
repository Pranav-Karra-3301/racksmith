import type { CompiledGrooveSpec } from "../audio/grooveConstants";
import { SONGS } from "../audio/songCatalog";
import type { ActiveClipId } from "../audio/useTake";
import {
  AUTO_INPUT_PROGRAM,
  extractPatchedStateLiterals,
  rackForScore,
  rackForSong,
  STARTER_PODCAST_PROGRAM,
} from "./rack-presets";
import { readProgramScore, withProgramScore } from "./score-edit";

function preset(score: CompiledGrooveSpec) {
  const song = SONGS.find((song) => song.title === score.title);
  return song ? rackForSong(score, song) : rackForScore(score);
}

/** Only replace automatic presets. Leave a touched effect, custom rack or blank bus in place. */
export function programForTake(
  current: string,
  live: Record<string, unknown>,
  score: CompiledGrooveSpec | null,
  clipId?: ActiveClipId,
): { program: string; state?: Record<string, unknown> } {
  const defaults = extractPatchedStateLiterals(current);
  const untouched = Object.entries(live).every(
    ([name, value]) => !name.startsWith("$") || value === defaults[name],
  );
  if (untouched) {
    const previous = readProgramScore(current)?.score;
    const automatic =
      current === STARTER_PODCAST_PROGRAM ||
      current === AUTO_INPUT_PROGRAM ||
      (previous && current === preset(previous));
    if (automatic) {
      if (score) return { program: preset(score) };
      if (clipId)
        return { program: clipId === "podcast-mic" ? STARTER_PODCAST_PROGRAM : AUTO_INPUT_PROGRAM };
    }
  }
  return { program: withProgramScore(current, score), state: live };
}
