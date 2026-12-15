import { generateSystemPrompt, mergeStatements } from "@openuidev/lang-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildGrooveGrid, grooveTiming } from "../audio/grooveGrid";
import { grooveStatement } from "../audio/grooveScore";
import { handleRackRequest, resetRackRateLimitState } from "../server/rackApi";
import { promptOptions } from "./prompt-options";
import { getRackLibrarySpec, groovePropsSchema } from "./rack-schema";
import { readProgramScore } from "./score-edit";
import { validateProgram } from "./validateProgram";

const library = getRackLibrarySpec();
const prompt = generateSystemPrompt({ library, promptOptions });
const examples = promptOptions.examples ?? [];
const music = examples.find((ex) => ex.includes(" = Groove(")) ?? "";

describe("provider score instructions", () => {
  it("has a single schema-derived signature and no obsolete grid or generic patch rules", () => {
    const fields = Object.keys(groovePropsSchema.shape);
    const signatures = prompt.split("\n").filter((line) => line.startsWith("Groove("));
    const signature = signatures[0] ?? "";
    expect(signatures).toHaveLength(1);
    expect(fields).toHaveLength(24);
    expect([...signature.matchAll(/(\w+)\??: /g)].map((m) => m[1])).toEqual(fields);
    expect(prompt).not.toMatch(
      /Groove\(title, bpm|4 to 32 bars|EXACTLY 8|1 clean chord per bar|16–24 bars|output only the root statement|@Each\(/i,
    );
    expect(prompt).toContain("Gm9@14:Gbm9");
    expect(prompt).toContain("dotted quarter");
    expect(prompt).toContain("60 seconds");
    expect(prompt).toContain(`${grooveTiming(116).maxBars} bars at 116 BPM`);
  });

  it("shows both a clip rack and a complete modern score that round-trips through the app", () => {
    expect(examples.some((ex) => !ex.includes(" = Groove("))).toBe(true);
    for (const example of examples) {
      const score = readProgramScore(example);
      expect(validateProgram(example, { requireMusic: !!score })).toEqual({ ok: true });
      if (!score) continue;
      expect(example).toContain(grooveStatement(score.score, score.id));
    }
    const example = readProgramScore(music);
    if (!example) throw Error("Missing score in music example.");
    const { score } = example;
    const grid = buildGrooveGrid(score);
    expect(grid.issues).toEqual([]);
    expect(grid.chordEvents).toContainEqual({ bar: 0, step: 14, steps: 2, symbol: "Gbm9" });
    expect(score.drumPattern?.split(" ")).toHaveLength(grid.bars);
    expect(new Set(grid.drumBars).size).toBeGreaterThan(1);
    expect(score.melody.split(" ")).toHaveLength(grid.bars);
    expect(score.bass.split(" ")).toHaveLength(grid.bars);
  });
});

function request(data: object) {
  return new Request("https://racksmith.pranavkarra.me/api/rack", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

function reply(content: string) {
  const delta = JSON.stringify({ choices: [{ delta: { content } }] });
  return new Response(`data: ${delta}\n\ndata: [DONE]\n\n`, {
    headers: { "Content-Type": "text/event-stream" },
  });
}

describe("assembled provider messages", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetRackRateLimitState();
  });

  it("keeps a missing named reference unavailable when the provider has no supported score", async () => {
    const upstream = vi.fn<typeof fetch>().mockImplementation(async () => reply(""));
    vi.stubGlobal("fetch", upstream);
    const response = await handleRackRequest(
      request({
        mode: "build",
        prompt: "Recreate Glacier Lights by The Lost Harbors",
        performance: "faithful",
      }),
      { OPENAI_API_KEY: "mocked" },
    );
    expect(response.status).toBe(422);
    expect(await response.text()).not.toContain("root =");
    const body = JSON.parse(String(upstream.mock.calls[0]?.[1]?.body));
    expect(body.instructions).toBe(prompt);
    expect(body.instructions).toMatch(/no statements/i);
    expect(body.tools[0].type).toBe("web_search");
    expect(body.input.at(-1).content).toContain('performance "faithful"');
  });

  it("sends the existing score to the gateway for a score-only patch without search", async () => {
    const source = readProgramScore(music);
    if (!source) throw Error("The provider needs a playable example.");
    const patch = grooveStatement({ ...source.score, bpm: source.score.bpm + 1 }, source.id);
    const upstream = vi.fn<typeof fetch>().mockImplementation(async () => reply(patch));
    vi.stubGlobal("fetch", upstream);
    const response = await handleRackRequest(
      request({ mode: "arrange", prompt: "Increase the tempo by 1 BPM", currentProgram: music }),
      { THESYS_API_KEY: "mocked" },
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(patch);
    expect(upstream).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(upstream.mock.calls[0]?.[1]?.body));
    expect(body.tools).toBeUndefined();
    expect(body.messages[0].content).toBe(prompt);
    expect(body.messages[0].content).toMatch(/ARRANGE.+Groove/);
    expect(body.messages.at(-2)).toEqual({ role: "assistant", content: music });
    expect(body.messages.at(-1).content).toMatch(/^ARRANGE.+Omit root/);
  });

  it("removes effects in EDIT with their orphaned bindings, preserving the supplied score", async () => {
    const root = music.split("\n")[0]?.replace("[room, master]", "[master]");
    const patch = [root, "$roomOff = null", "$decay = null", "$wet = null"].join("\n");
    const upstream = vi.fn<typeof fetch>().mockImplementation(async () => reply(patch));
    vi.stubGlobal("fetch", upstream);
    const response = await handleRackRequest(
      request({ mode: "edit", prompt: "Remove the room reverb", currentProgram: music }),
      { OPENAI_API_KEY: "mocked" },
    );
    expect(await response.text()).toBe(patch);
    expect(upstream).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(upstream.mock.calls[0]?.[1]?.body));
    expect(body.tools).toBeUndefined();
    expect(body.instructions).toMatch(/EDIT.+null/);
    expect(body.input.at(-1).content).toMatch(/^EDIT.+Preserve/);
    const updated = mergeStatements(music, patch);
    expect(updated).not.toContain("$roomOff");
    expect(readProgramScore(updated)).toEqual(readProgramScore(music));
  });
});
