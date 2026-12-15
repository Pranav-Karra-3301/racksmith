import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveDemoOpenUIResponse, STARTER_PODCAST_PROGRAM } from "./rack-presets";
import { requestRack } from "./rack-request";
import { readProgramScore } from "./score-edit";

const call = (
  prompt: string,
  mode: "build" | "edit" | "arrange" = "build",
  currentProgram = STARTER_PODCAST_PROGRAM,
) =>
  requestRack({
    prompt,
    mode,
    currentProgram,
    signal: new AbortController().signal,
    liveState: { $lowGain: -5, $bypassEq: true },
  });
afterEach(() => vi.unstubAllGlobals());
describe("commit only playable final output", () => {
  it("serves anchored scores locally and preserves the source through score edits", async () => {
    const mock = vi.fn();
    vi.stubGlobal("fetch", mock);
    const a = await call("Billie Jean");
    expect(a.kind).toBe("catalog");
    const b = await call("speed it up", "arrange", a.program);
    expect(readProgramScore(b.program)?.score.bpm).toBeGreaterThan(117);
    expect(mock).not.toHaveBeenCalled();
  });
  it.each([
    "// @racksmith:searching\n",
    'root = Rack("broken","c","d",[missing],[])',
    'root = Rack("incomplete"',
  ])("rejects bad streams without a partial program", async (code) => {
    vi.stubGlobal("fetch", async () => new Response(code));
    await expect(call("Ocean of Rain by Joan Day")).rejects.toThrow();
  });
  it("sends live knob and switch values in edit mode and commits both kinds of patches", async () => {
    const mock = vi.fn(
      async (_endpoint: string, _init: RequestInit) =>
        new Response("$lowGain = -2\n$bypassEq = false"),
    );
    vi.stubGlobal("fetch", mock);
    const r = await call("bring the bottom end up", "edit");
    expect(r.program).toContain("$bypassEq = false");
    expect(r.state).toMatchObject({ $lowGain: -2, $bypassEq: false });
    expect(JSON.parse(String(mock.mock.calls[0]?.[1]?.body ?? "{}")).currentProgram).toContain(
      "$lowGain = -5",
    );
  });
  it("keeps prior song data out of new build requests", async () => {
    const mock = vi.fn(
      async () => new Response(resolveDemoOpenUIResponse({ prompt: "a jazz song" }).code),
    );
    vi.stubGlobal("fetch", mock);
    await call("a jazz song", "build", resolveDemoOpenUIResponse({ prompt: "Billie Jean" }).code);
    expect(JSON.stringify(mock.mock.calls)).not.toContain("Billie Jean");
  });
  it("does not fall back to music or explanation on a rate limit", async () => {
    vi.stubGlobal(
      "fetch",
      async () => new Response(JSON.stringify({ error: "Slow down" }), { status: 429 }),
    );
    await expect(call("a jazz song")).rejects.toThrow("Slow down");
  });
  it("reports unavailable references and leaves a take unchanged when offline", async () => {
    vi.stubGlobal("fetch", async () => {
      throw Error("offline");
    });
    await expect(call("recreate Ocean of Rain by Joan Day")).rejects.toThrow(/local score/i);
  });
});

it("keeps section requests local even when the passage is missing", async () => {
  const mock = vi.fn();
  vi.stubGlobal("fetch", mock);
  const a = await call("Billie Jean");
  await expect(call("play the post-chorus", "arrange", a.program)).rejects.toThrow(
    /section|passage/,
  );
  expect(mock).not.toHaveBeenCalled();
});
