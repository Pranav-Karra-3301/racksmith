/**
 * Exercise the actual server handler with and without stub provider keys.
 * No HTTP listener. Any attempt at an outbound request fails the run.
 * Usage: bun scripts/check-routes.ts results.json [output/racksmith-baseline.json]
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { classifyPromptMode } from "../src/lib/prompt-mode";
import { handleRackRequest, resetRackRateLimitState } from "../src/server/rackApi";
import { readProgramScore } from "../src/lib/score-edit";
import { validateProgram } from "../src/lib/validateProgram";
import { resolveDemoOpenUIResponse, STARTER_PODCAST_PROGRAM } from "../src/lib/rack-presets";
import { SONGS, arrangeSong } from "../src/audio/songCatalog";
import { buildGrooveGrid } from "../src/audio/grooveGrid";
import { catalogTake } from "../src/components/SongbookModel";

// Reproduce the original local fallback measurement separately from the server checks.
function replayReview(file: string) {
  const source = readFileSync(file);
  const before: { prompt: string; result: string; bpm: number | null; inst?: string }[] =
    JSON.parse(source.toString()).songs.cases;
  assert.equal(before.length, 36);
  const replay = before.map(({ prompt, result, bpm, inst }) => {
    const expected = prompt
      .replace(/^recreate /, "")
      .replace(/ (cover|played on piano at 87 BPM)$/, "")
      .replace(/ by Metro Boomin$/, "");
    const currentProgram = STARTER_PODCAST_PROGRAM;
    const mode = classifyPromptMode(prompt, currentProgram);
    const { code, kind } = resolveDemoOpenUIResponse({ prompt, currentProgram, mode });
    const score = readProgramScore(code)?.score;
    assert.equal(kind, "catalog", prompt);
    assert.ok(score, prompt);
    assert.equal(score.title, expected, prompt);
    const piano = prompt.endsWith("played on piano at 87 BPM");
    if (piano) {
      assert.equal(score.bpm, 87, prompt);
      assert.equal(score.instrument, "piano", prompt);
    }
    return {
      prompt,
      expected,
      piano,
      mode,
      title: score.title,
      bpm: score.bpm,
      instrument: score.instrument,
      before: { title: result, bpm, instrument: inst ?? null },
    };
  });
  return { sha256: createHash("sha256").update(source).digest("hex"), replay };
}

let outbound = 0;
const originalFetch = globalThis.fetch;
globalThis.fetch = async () => {
  outbound++;
  throw Error("No network during route checks");
};
const report = [];
try {
  for (const song of SONGS) {
    const names = [
      song.title,
      "recreate " + song.title,
      song.title + " cover",
      song.title + " played on piano at 87 BPM",
      "play the most recognizable part of " + song.title,
      "make " + song.title + " less repetitive",
      song.title + " solo piano",
      `Can you recreate the most recognizable parts of ${song.title} by ${song.artist} on piano at 87 BPM with no percussion?`,
    ];
    let requests = 0;
    const responses = [];
    for (const configured of [false, true]) {
      for (const prompt of names) {
        resetRackRateLimitState();
        const request = new Request("https://test.invalid/api/rack", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt, currentProgram: STARTER_PODCAST_PROGRAM, mode: "auto" }),
        });
        const start = performance.now();
        const res = await handleRackRequest(
          request,
          configured ? { OPENAI_API_KEY: "stub", THESYS_API_KEY: "stub" } : {},
        );
        const result = await res.text();
        const elapsedMs = Math.round(performance.now() - start);
        assert.equal(res.status, 200, prompt + " " + result.slice(0, 120));
        assert.equal(res.headers.get("X-Racksmith-Kind"), "catalog", prompt);
        assert.ok(validateProgram(result, { requireMusic: true }).ok, prompt);
        const score = readProgramScore(result)?.score;
        assert.ok(score);
        const override = prompt.includes("87 BPM");
        const recognizable = prompt.includes("most recognizable");
        const varied = prompt.includes("less repetitive");
        const solo = prompt.includes("solo piano") || prompt.includes("no percussion");
        const expected = recognizable
          ? catalogTake(song, { section: 0, bpm: override ? 87 : song.bpm }).score
          : arrangeSong(song, override ? "on piano at 87 BPM" : "");
        assert.equal(score.title, song.title);
        assert.equal(score.bpm, override ? 87 : song.bpm);
        assert.equal(score.instrument, override || solo ? "piano" : song.instrument);
        if (solo) {
          assert.equal(score.drumStyle, "none");
          assert.equal(score.drumPattern, undefined);
          assert.equal(score.harmonyInstrument, "piano");
          assert.equal(score.bassInstrument, "piano");
          assert.equal(score.melody, expected.melody);
          assert.equal(score.bass, expected.bass);
          assert.equal(score.chords, expected.chords);
        } else if (varied) {
          assert.notEqual(score.signature, expected.signature, prompt);
          assert.equal(score.melody, expected.melody, prompt);
          if (song.hookPart === "bass") assert.equal(score.bass, expected.bass, prompt);
        } else assert.ok(score.signature === expected.signature, prompt);
        responses.push({
          prompt: names.indexOf(prompt),
          configured,
          elapsedMs,
          kind: res.headers.get("X-Racksmith-Kind"),
          fallback: res.headers.get("X-Racksmith-Fallback"),
          bpm: score.bpm,
          instrument: score.instrument,
          drums: score.drumStyle,
          bars: buildGrooveGrid(score).bars,
        });
        requests++;
      }
    }
    const score = arrangeSong(song);
    const grid = buildGrooveGrid(score);
    const patterns = Array.from({ length: grid.bars }, (_, i) =>
      [
        grid.melodyTokens.slice(i * grid.leadSteps, (i + 1) * grid.leadSteps).join(","),
        grid.bassTokens.slice(i * grid.bassSteps, (i + 1) * grid.bassSteps).join(","),
        grid.chordSymbols[i],
        grid.drumBars[i] ?? "",
      ].join("|"),
    );
    const unique = new Set(patterns).size;
    // A repeat in any one part can be essential to the hook. Only flag unchanged whole phrases.
    const repeatedPhrases = [];
    for (let i = 4; i + 4 <= patterns.length; i++) {
      if (patterns.slice(i - 4, i).every((bar, j) => bar === patterns[i + j]))
        repeatedPhrases.push(i + 1);
    }
    let passages = 0;
    for (const [section, s] of song.sections.entries()) {
      const selection = catalogTake(song, { section }).score;
      const p = arrangeSong(song, s.name + " section");
      assert.equal(selection.signature, p.signature, song.id + " " + s.name);
      assert.deepEqual(buildGrooveGrid(p).issues, []);
      passages++;
    }
    report.push({
      id: song.id,
      prompts: names,
      requests,
      responses,
      passages,
      bars: grid.bars,
      distinctWrittenBars: unique,
      consecutiveFourBarRepeatsAt: repeatedPhrases,
    });
  }
  const review = process.argv[3] ? replayReview(process.argv[3]) : undefined;
  assert.equal(outbound, 0);
  const summary = {
    titles: report.length,
    requests: report.reduce((n, r) => n + r.requests, 0),
    outbound,
    passages: report.reduce((n, r) => n + r.passages, 0),
    bars: report.reduce((n, r) => n + r.bars, 0),
    method:
      "Eight prompts per title through the local server with keys absent, then with both provider keys stubbed. Passage checks use the picker and score parser. Bar comparisons exclude generated drums and sound effects.",
  };
  console.log(
    summary,
    report.filter((r) => r.consecutiveFourBarRepeatsAt.length).map((r) => r.id),
  );
  if (process.argv[2])
    writeFileSync(process.argv[2], JSON.stringify({ ...summary, report, review }, null, 2) + "\n");
} finally {
  globalThis.fetch = originalFetch;
}
