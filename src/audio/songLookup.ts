import { signaturePart } from "./passage";
import type { Song } from "./songs/score";

function words(text: string) {
  return text
    .replace(/['’]s\b/gi, "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\u0300-\u036f’'.]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// Keep these exact. Fuzzy spelling of a short title can select another recording.
const spellings: Record<string, string[]> = {
  "michael jackson": ["mj"],
  "a ha": ["aha"],
  "the weeknd": ["the weekend"],
  "guns n roses": ["guns and roses", "gnr"],
  superhero: ["super hero", "superhero heroes and villains", "super hero heroes and villains"],
  mesmerised: ["mesmerized"],
};

function variants(label: string) {
  const key = words(label);
  return [key, ...(spellings[key] ?? [])];
}

export const ownedAudio =
  /\b(?:my|this|our|current|existing|uploaded)(?: \S+){0,6} (?:recording|recorded|version|cover|arrangement|vocals?|guitar|audio|clip|voice|mic|podcast|mix|track|upload|take)\b/;
const styleRequest =
  /\b(?:inspired by|based on|in the style of|similar to|sounds? like|(?:song|music|beat|groove|track|something|instrumental) like|vibe of)\b/;
const negated =
  /\b(?:not|instead of|rather than|no more|anything but|except|(?:dont|do not|never) (?:play|use|make|recreate))(?: the)?$/;

// Check the words directly next to the title. This keeps ordinary uses of
// "jump" or "as it was" out of the catalog without a per-title word list.
const part =
  signaturePart +
  "|song|track|music|cover|recreation|opening|remix|verse|(?:(?:pre|post) ?)?chorus|bridge|riff|intro|outro|hook|beat|bars?|theme|loop|version|instrumental|bass(?: ?line)?|drums?|melody|arrangement|rendition|piano|guitar|synth";
const beforeTitle = new RegExp(
  `\\b(?:(?:${part})(?: please)?(?: (?:of|from|for))?|(?:re)?play|recreate|reproduce|remake|(?:reverb|delay|echo|voice|tape|effects?) from|generate|make|render|do|want|need|me|try|hear|give|get|the|please|original|called|(?:re)?build|transpose|to|on)$`,
);
const afterTitle = new RegExp(
  `^(?:${part}|less repetiti(?:ve|on)|fewer repeats?|please|for me|for \\d+ (?:bars?|s|secs?|seconds?|minutes?)|on|to|played|as|in|with|without|no|but|at|from|solo|up|down|transposed|acoustic|lo fi|sped up|slowed|faster|slower|again|only|exactly|not|instead of|and (?:add|make|play)|\\d+ bpm)\\b`,
);

export function createSongLookup(songs: readonly Song[]) {
  const entries = songs.map((song) => ({
    song,
    titles: [song.title, ...(song.aliases ?? [])]
      .flatMap(variants)
      .sort((a, b) => b.length - a.length),
    sections: song.sections.map((s) => words(s.name)),
    artists: [song.artist, ...song.artist.split(/ & | and |, | feat\. /i)]
      .flatMap(variants)
      .map((name) => name.replace(/^the /, "")),
  }));

  return (prompt: string): Song | undefined => {
    const query = ` ${words(prompt)} `;
    let chosen: Song | undefined;
    for (const { song, titles, artists, sections } of entries) {
      // Evaluate each song once, so a rejected full title cannot re-match a shorter alias.
      const title = titles.find((t) => query.includes(` ${t} `));
      if (!title) continue;
      const start = query.indexOf(` ${title} `) + 1;
      const before = query.slice(0, start).trim(),
        after = query.slice(start + title.length).trim();
      const precedingArtist = artists.find(
        (a) => ` ${before}`.endsWith(` ${a}`) || ` ${before}`.endsWith(` ${a}s`),
      );
      const prefix = precedingArtist
        ? before.slice(0, before.lastIndexOf(precedingArtist)).trim()
        : before;
      if (negated.test(prefix)) continue;
      const context = `${before} _ ${after}`;
      if (
        ownedAudio.test(context) ||
        styleRequest.test(before) ||
        /\b(?:style|type|inspired) (?:beat|song|track)\b/.test(after) ||
        /\b(?:compress|clean up|de ess|remove (?:the )?(?:noise|hum)|mashup)\b/.test(context)
      )
        continue;

      const credit = after.replace(/^(?:by|feat|ft|featuring) /, "").replace(/^the /, "");
      // "by Kendrick please" is a partial credit. "by Michael Bublé" is a different artist.
      const first = credit.split(" ")[0] ?? "";
      const rest = credit.slice(first.length).trim();
      const followingArtist = artists.some(
        (a) =>
          credit === a ||
          credit.startsWith(`${a} `) ||
          (first.length >= 3 && a.startsWith(`${first} `) && (!rest || afterTitle.test(rest))),
      );
      if (after.startsWith("by ") && !followingArtist) continue;
      if (!precedingArtist && !followingArtist) {
        if (/\b(?:song|track) (?:called|named) .+/.test(before)) continue;
        if (before && !beforeTitle.test(before)) continue;
        if (
          after &&
          !afterTitle.test(after) &&
          !sections.some((name) => ` ${after} `.startsWith(` ${name} `))
        )
          continue;
        if (
          !before &&
          title === "one more time" &&
          /^(?:but (?!no )|with (?:more|less))\b/.test(after)
        )
          continue;
      }
      if (chosen && chosen !== song) return;
      chosen = song;
    }
    return chosen;
  };
}
