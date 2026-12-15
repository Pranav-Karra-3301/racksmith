import { inspectClipReference } from "../audio/clipReference";
import type { GrooveInstrument, GroovePerformance } from "../audio/grooveConstants";
import { type buildGrooveGrid, grooveTiming } from "../audio/grooveGrid";
import { parseStepEvents } from "../audio/grooveNotation";
import { scoreExcerpt, signScore } from "../audio/grooveScore";
import { inspectMidiReference } from "../audio/midiReference";
import { arrangeSong, SONGS } from "../audio/songCatalog";
import type { Song } from "../audio/songs/score";

function normalize(text: string) {
  return text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\p{M}.’'-]/gu, "");
}

export function matchingSongs(query: string) {
  const words = normalize(query).trim().split(/\s+/);
  return SONGS.filter((song) => {
    const text = normalize([song.title, song.artist, ...(song.aliases ?? [])].join(" "));
    return words.every((word) => text.includes(word));
  });
}

interface CatalogOptions {
  section?: number;
  bpm?: number;
  performance?: GroovePerformance;
  instrument?: GrooveInstrument;
  muteDrums?: boolean;
}

export function catalogTake(
  song: Song,
  {
    section = -1,
    bpm = song.bpm,
    performance = "faithful",
    instrument,
    muteDrums = false,
  }: CatalogOptions = {},
) {
  // The prompt parser's loop defaults to the opening hook. Here the passage
  // control owns the bar range, including when repeating a later section.
  const whole = arrangeSong(song, "", performance === "loop" ? "faithful" : performance);
  const start = song.sections
    .slice(0, Math.max(section, 0))
    .reduce((n, s) => n + s.chords.length, 0);
  const bars =
    song.sections[section]?.chords.length ?? song.sections.reduce((n, s) => n + s.chords.length, 0);
  const { maxBars } = grooveTiming(bpm, whole.meter);
  const excerpt = scoreExcerpt(whole, start, bars, bpm);
  return {
    score: signScore({
      ...excerpt,
      performance,
      ...(instrument
        ? { instrument, harmonyInstrument: instrument, bassInstrument: instrument }
        : {}),
      ...(muteDrums ? { drumStyle: "none", drumPattern: undefined } : {}),
    }),
    warnings:
      bars > maxBars ? [`Only ${maxBars} of ${bars} bars fit in 60 seconds at this tempo.`] : [],
  };
}

export async function readReference(file: File) {
  if (/\.(mid|midi)$/i.test(file.name) || /^(audio|application)\/(x-)?midi$/i.test(file.type)) {
    if (file.size > 4 * 1024 * 1024) throw Error("Choose a MIDI file no larger than 4 MiB.");
    const bytes = await file.arrayBuffer();
    return { kind: "midi" as const, bytes, info: inspectMidiReference(bytes) };
  }
  // Offline decoding keeps the rack's live audio context and transport untouched.
  const decoder = new OfflineAudioContext(1, 1, 16000);
  const decoded = await decoder.decodeAudioData(await file.arrayBuffer()).catch(() => {
    throw Error("Couldn’t decode this recording. Try a short WAV or MP3 file.");
  });
  return { kind: "reference" as const, decoded, info: inspectClipReference(decoded) };
}

// Normalized positions in the written score, before swing or performance jitter.
export function scoreLines(grid: ReturnType<typeof buildGrooveGrid>) {
  function lane(tokens: string[], monophonic: boolean) {
    const notes: { start: number; end: number; pitch: number; target: number }[] = [];
    for (const [step, token] of tokens.entries()) {
      for (const event of parseStepEvents(token)) {
        const from = step + event.subOffsetFrac;
        let to = from + event.subDurFrac;
        if (to >= step + 1 - 1e-8) {
          to = step + 1;
          while (tokens[to] === "~") to++;
        }
        for (const hz of event.freqs) {
          notes.push({
            start: from / tokens.length,
            end: to / tokens.length,
            pitch: Math.log2(hz),
            target: Math.log2(event.glideToFreq ?? hz),
          });
          if (monophonic) break;
        }
      }
    }
    return notes;
  }
  return { melody: lane(grid.melodyTokens, false), bass: lane(grid.bassTokens, true) };
}
