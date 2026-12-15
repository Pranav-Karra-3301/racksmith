/** bun scripts/update-readme.ts [--check] */
import { readFileSync, writeFileSync } from "node:fs";
import { DEMO_CLIPS } from "../src/audio/demoCatalog";
import {
  GROOVE_DRUM_STYLES,
  GROOVE_INSTRUMENTS,
  GROOVE_METERS,
  MAX_GROOVE_BPM,
  MAX_GROOVE_SEC,
  MIN_GROOVE_BPM,
} from "../src/audio/grooveConstants";
import { SONGS } from "../src/audio/songCatalog";
import { RACK_SKINS } from "../src/lib/skins";
import { CURATED_WSZ_SKINS } from "../src/lib/wsz/curated";
import { MAX_WSZ_BYTES } from "../src/lib/wsz/museumClient";

const begin = "<!-- inventory -->",
  end = "<!-- /inventory -->";
const sections = SONGS.flatMap((s) => s.sections).length;
const ordering = new Intl.Collator("en", { sensitivity: "base" });
const rows = [
  begin,
  "",
  "| In this build | Coverage |",
  "| --- | --- |",
  "| Songbook | " + SONGS.length + " arrangements and " + sections + " named passages |",
  "| Timing | " +
    GROOVE_METERS.join(", ") +
    " · " +
    MIN_GROOVE_BPM +
    "–" +
    MAX_GROOVE_BPM +
    " BPM · up to " +
    MAX_GROOVE_SEC +
    " seconds of whole bars |",
  "| Sounds | " +
    GROOVE_INSTRUMENTS.length +
    " instruments and " +
    GROOVE_DRUM_STYLES.length +
    " drum options including silence |",
  "| Audio sources | " +
    DEMO_CLIPS.length +
    " demos, including " +
    DEMO_CLIPS.filter((c) => SONGS.some((s) => s.id === c.id)).length +
    " from the Songbook |",
  "| Built-in themes | " +
    RACK_SKINS.length +
    " · " +
    RACK_SKINS.map((s) => s.label).join(", ") +
    " |",
  "| Bundled Winamp skins | " +
    CURATED_WSZ_SKINS.length +
    " · " +
    CURATED_WSZ_SKINS.map((s) => s.label).join(", ") +
    " |",
  "| Winamp imports | Classic .wsz archives up to " + MAX_WSZ_BYTES / (1024 * 1024) + " MiB |",
  "",
  "<details>",
  "<summary>Browse the songs, their opening hooks and available sections</summary>",
  "",
  "| Song | Artist | BPM | Opening | Passages |",
  "| --- | --- | ---: | --- | --- |",
  ...[...SONGS]
    .sort((a, b) => ordering.compare(a.title, b.title))
    .map((s) =>
      ["", s.title, s.artist, s.bpm, s.hook, s.sections.map((p) => p.name).join(", "), ""]
        .join(" | ")
        .trim(),
    ),
  "",
  "</details>",
  "",
  end,
];
const path = new URL("../README.md", import.meta.url);
const input = readFileSync(path, "utf-8");
const start = input.indexOf(begin),
  stop = input.indexOf(end);
if (start === -1 || stop < start) throw Error("Missing inventory markers in README.md");
const output = input.slice(0, start) + rows.join("\n") + input.slice(stop + end.length);
if (process.argv.includes("--check")) {
  if (input !== output) throw Error("Run bun scripts/update-readme.ts to refresh the README.");
} else if (input !== output) writeFileSync(path, output);
