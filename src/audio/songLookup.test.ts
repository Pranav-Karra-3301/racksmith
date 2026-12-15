import { describe, expect, it } from "vitest";
import { SONGS } from "./songCatalog";
import { createSongLookup } from "./songLookup";

const lookup = createSongLookup(SONGS);

describe("local recording selection", () => {
  it.each(SONGS)("recognizes $title by title, artist, shorthand and musical request", (song) => {
    const { title, artist } = song;
    for (const text of [
      title,
      ...(song.aliases ?? []),
      `${title} by ${artist}`,
      `${artist} — ${title}`,
      `${artist}'s ${title}`,
      `recreate “${title.toUpperCase()}” on piano`,
      `play ${title} please`,
      `please play ${title} for me`,
      `transpose ${title} to E minor`,
      `play the first 8 bars of ${title}`,
      `play the most recognizable part of ${title}`,
      `Can you recreate the most recognizable parts of ${title}?`,
      `the catchiest bits from ${title}`,
      `play ${title}’s most iconic riff`,
      `play the part everyone knows from ${title}`,
      `I want only the hook please for ${title}`,
      `play ${title} for 30 seconds`,
      `${title} most recognisable bit`,
      `the iconic section from ${title}`,
      `give me the opening of ${title}`,
      `make ${title} less repetitive`,
      `a piano recreation of ${title}`,
      `play the original ${title}`,
      `${title} no drums`,
      `${title} but no drums`,
      `${title} acoustic version`,
      `${title} instrumental`,
      `${title} bassline`,
      `give me the beat from ${title}`,
      `${title} drums`,
      `${title} played on piano at 87 BPM`,
      `${title} with reverb`,
      `play the chorus of ${title}`,
    ])
      expect(lookup(text)?.id, text).toBe(song.id);
  });

  it("keeps unrelated recordings and new compositions out of the local songbook", () => {
    for (const { title, artist } of SONGS) {
      for (const text of [
        `add reverb to my ${title} cover`,
        `master this ${title} recording`,
        `make a new beat like ${title}`,
        `a new song inspired by ${title} by ${artist}`,
        `Other Band - ${title}`,
        `${title} by Other Band`,
        `Other Band’s ${title}`,
      ])
        expect(lookup(text)?.id, text).toBeUndefined();
    }
  });

  it.each([
    ["Take-on-Me by aha", "take-on-me"],
    ["Billie Jean by MJ", "billie-jean"],
    ["MJ's Beat It", "beat"],
    ["Starboy by the Weekend", "star"],
    ["Seven Nation Army by White Stripes", "seven"],
    ["Hotel California by The Eagles", "hotel-california"],
    ["Superhero (Heroes & Villains) by Metro Boomin", "superhero"],
    ["Superhero (Heroes & Villains)", "superhero"],
    ["Superhero (Heroes & Villains) feat. Future & Chris Brown", "superhero"],
    ["super hero by Future", "superhero"],
    ["Die With a Smile by Bruno Mars", "die-with-a-smile"],
    ["Play HUMBLE by Kendrick", "humble"],
    ["Play HUMBLE by Kendrick please", "humble"],
    ["Toxic by Britney on piano", "toxic"],
    ["Mesmerized on guitar", "mesmerised"],
    ["Mesmerised by Scenic dreamy Balearic nu-disco synth arp", "mesmerised"],
    ["make Beat It not Billie Jean", "beat"],
    ["Don't play Billie Jean; play Flowers by Miley Cyrus", "flowers"],
    ["instead of Billie Jean play Toxic", "toxic"],
    ["Instead of ABBA’s Dancing Queen, play Take On Me", "take-on-me"],
    ["play MJ’s Billie Jean instead of a-ha’s Take On Me", "billie-jean"],
    ["Not Like Us", "not-like-us"],
    ["Play One More Time with reverb", "one-more-time"],
    ["Smells Like Teen Spirit in the original key", "teen-spirit"],
    ["Recreate Clocks in the style of Debussy", "clocks"],
    ["play the bass riff for Bad Guy", "bad"],
    ["Levitating Pre-Chorus section", "levitating"],
    ["Levitating prechorus", "levitating"],
    ["Espresso bridge", "espresso"],
    ["Flowers verse", "flowers"],
    ["Cruel Summer Post-chorus", "cruel-summer"],
    ["take on me chorus", "take-on-me"],
  ])("resolves %s", (prompt, id) => expect(lookup(prompt)?.id).toBe(id));

  it.each([
    "please just jump ahead",
    "a cup of espresso",
    "keep it as it was",
    "write a song about flowers",
    "one more time, turn the volume down",
    "one more time but slower",
    "one more time with more reverb",
    "play it one more time",
    "make my guitar sound like Enter Sandman",
    "EQ my Take On Me vocal",
    "Add reverb to my recorded version of Billie Jean by Michael Jackson",
    "An original song based on Humble",
    "A Billie Jean inspired beat",
    "a song called Waking Up to Flowers",
    "Day One by Hans Zimmer",
    "master this Billie Jean recording",
    "compress my Hotel California recording",
    "remove hum from my cover of Take On Me",
    "play Sweet Dreams by Beyoncé",
    "Beyoncé's Sweet Dreams",
    "Sweet Dreams (Beyoncé)",
    "Sweet Dreams (Are Made of This) by Marilyn Manson",
    "Marilyn Manson - Sweet Dreams",
    "recreate Sweet Dreams by Beyoncé, not Eurythmics",
    "One More Time by Britney Spears",
    "play the song Jump by Kris Kross",
    "play Billie Jean by Michael Bublé",
    "not Billie Jean",
    "don't play Flowers",
    "Don't play Drake’s Hotline Bling",
    "not The Weeknd's Starboy",
    "make a Billie Jean style beat",
    "a mashup of Billie Jean and Clocks",
    "Take On Me x Blinding Lights",
  ])("leaves %s to another route", (prompt) => expect(lookup(prompt)?.id).toBeUndefined());
});
