import { mergeStatements } from "@openuidev/lang-core";
import { expect, it } from "vitest";
import { DEMO_CLIPS } from "../audio/demoClips";
import { SONGS } from "../audio/songCatalog";
import {
  buildEditModePatch,
  resolveDemoOpenUIResponse,
  STARTER_PODCAST_PROGRAM,
} from "./rack-presets";
import { readProgramScore, withProgramScore } from "./score-edit";
import { decodeRackFromHash, encodeRackToHash } from "./share-hash";
import { validateProgram } from "./validateProgram";

it("restores the actual selection, transport, raw state and omitted private skin", () => {
  for (const clip of [...DEMO_CLIPS.map((c) => c.id), "custom", "generated"] as const) {
    const info = { clip, loop: false, raw: true, tail: true, omittedSkin: true };
    const h = encodeRackToHash(
      STARTER_PODCAST_PROGRAM,
      { $lowGain: -3, $bypassEq: true },
      undefined,
      info,
    );
    expect(decodeRackFromHash(h)).toMatchObject({
      ...info,
      state: { $lowGain: -3, $bypassEq: true },
    });
    expect(decodeRackFromHash(h.slice(0, -8))).toBeNull();
  }
});
it("roundtrips long arrangements and edited settings, works with original links and rejects corruption", () => {
  const starter = STARTER_PODCAST_PROGRAM;
  const old =
    "#rack=" +
    btoa(
      unescape(
        encodeURIComponent(JSON.stringify({ p: starter, s: { $lowGain: -3 }, k: "winamp" })),
      ),
    )
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
  expect(decodeRackFromHash(old)).toEqual({
    program: starter,
    state: { $lowGain: -3 },
    skin: "winamp",
  });
  const p = `${starter}\n//${"extended".repeat(2100)}`;
  const h = encodeRackToHash(p, {});
  expect(h.length).toBeLessThan(12000);
  expect(decodeRackFromHash(h)?.program).toEqual(p);
  expect(decodeRackFromHash(h.slice(0, -12) + "A".repeat(12))).toBeNull();
  expect(() => encodeRackToHash(p.repeat(10), {})).toThrow(/too large/i);
  expect(decodeRackFromHash("#rack=v2.99999999999.AAAA")).toBeNull();
});
it("can attach or remove every title without orphaning modules or losing the score identity in links", () => {
  let program = STARTER_PODCAST_PROGRAM;
  for (const song of SONGS) {
    const source = readProgramScore(resolveDemoOpenUIResponse({ prompt: song.title }).code)?.score;
    if (!source) throw Error(song.title);
    const attached = withProgramScore(program, source);
    expect(validateProgram(attached, { requireMusic: true }).ok).toBe(true);
    expect(readProgramScore(attached)?.score.signature).toBe(source.signature);
    const hash = encodeRackToHash(attached, { $bypassEq: true }, "studio", {
      clip: "generated",
      loop: false,
    });
    expect(decodeRackFromHash(hash)?.program).toBe(attached);
    const plain = withProgramScore(attached, null);
    expect(plain).not.toContain("Groove(");
    expect(validateProgram(plain).ok).toBe(true);
    program = mergeStatements(attached, buildEditModePatch(attached, "hall-reverb"));
  }
});
