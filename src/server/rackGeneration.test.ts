import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLEAN_SCRATCH_PROGRAM, resolveDemoOpenUIResponse } from "../lib/rack-presets";
import { validateProgram } from "../lib/validateProgram";
import {
  handleRackRequest,
  RACK_API_LIMITS,
  resetRackRateLimitState,
  SEARCHING_SENTINEL,
} from "./rackApi";

const song = resolveDemoOpenUIResponse({ prompt: "Billie Jean", mode: "build" }).code;
const groove = song.split("\n").find((s) => s.startsWith("groove =")) ?? "";
const changed = groove.replace(", 117,", ", 106,");
const fx = { prompt: "Add reverb", mode: "build" };
const music = { prompt: "Create a new original synth pop song", mode: "build" };
const keys = { THESYS_API_KEY: "mocked" };
function request(body: object, signal?: AbortSignal) {
  return new Request("https://racksmith.pranavkarra.me/api/rack", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}
function event(data: unknown) {
  return `data: ${JSON.stringify(data)}\n\n`;
}
const delta = (content: string) => event({ choices: [{ delta: { content } }] });
const search = event({ type: "response.web_search_call.searching" });
const finish = "data: [DONE]\n\n";
function sse(text: string) {
  return new Response(text, { headers: { "Content-Type": "text/event-stream" } });
}
function good(text: string) {
  return sse(delta(text) + finish);
}

describe("validated rack generation", () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    resetRackRateLimitState();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    resetRackRateLimitState();
  });

  it("bypasses live providers for a recognized catalog score and honors performance", async () => {
    const response = await handleRackRequest(
      request({ prompt: "Bohemian Rhapsody in synth pop", mode: "build", performance: "loop" }),
      keys,
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Racksmith-Mode")).toBe("demo");
    const program = await response.text();
    expect(program).toContain("Rhapsody");
    expect(program).toContain('"loop"');
    expect(validateProgram(program, { requireMusic: true })).toEqual({ ok: true });
  });

  it.each([
    ["empty", ""],
    ["search alone", search + finish],
    [
      "oversized SSE line",
      `:${"x".repeat(RACK_API_LIMITS.maxSseLineChars)}\n${delta(CLEAN_SCRATCH_PROGRAM)}${finish}`,
    ],
    [
      "partial provider error",
      delta(CLEAN_SCRATCH_PROGRAM) +
        event({ type: "response.completed", response: { status: "failed" } }),
    ],
    ["malformed JSON", `${delta(CLEAN_SCRATCH_PROGRAM)}data: {bad}\n\n${finish}`],
    ["lost transport", delta(CLEAN_SCRATCH_PROGRAM)],
    ["orphan", delta(`${CLEAN_SCRATCH_PROGRAM}\npartial =`) + finish],
    [
      "late quota",
      delta(CLEAN_SCRATCH_PROGRAM) + event({ error: { message: "free-model quota", code: 429 } }),
    ],
    ["incomplete", delta(CLEAN_SCRATCH_PROGRAM) + event({ type: "response.incomplete" })],
    [
      "token cutoff",
      delta(CLEAN_SCRATCH_PROGRAM) + event({ choices: [{ finish_reason: "length" }] }) + finish,
    ],
    [
      "oversized program",
      delta(CLEAN_SCRATCH_PROGRAM + " ".repeat(RACK_API_LIMITS.maxStreamOutputBytes)) + finish,
    ],
  ])("retries %s before committing any provider output", async (_, bad) => {
    fetchMock.mockResolvedValueOnce(sse(bad)).mockResolvedValueOnce(good(CLEAN_SCRATCH_PROGRAM));
    const response = await handleRackRequest(request(fx), keys);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(response.headers.get("X-Racksmith-Mode")).toBe("gateway");
    expect(response.headers.get("X-Racksmith-Provider")).toBe("thesys");
    expect(response.headers.get("X-Racksmith-Model")).toBe("google/gemini-4-hydrogen-free");
    expect(await response.text()).toBe(CLEAN_SCRATCH_PROGRAM);
  });

  it("keeps search metadata only on a complete winning stream, even without a final newline", async () => {
    const text =
      search +
      event({ type: "response.output_text.delta", delta: song }) +
      event({ type: "response.completed" }).trimEnd();
    fetchMock.mockResolvedValueOnce(sse(text));
    const response = await handleRackRequest(
      request({ prompt: "Recreate an unknown song by an artist", mode: "build" }),
      { OPENAI_API_KEY: "mocked" },
    );
    expect(await response.text()).toBe(SEARCHING_SENTINEL + song);
    expect(response.headers.get("X-Racksmith-Provider")).toBe("openai");
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)).tools).toBeDefined();
  });

  it("requires music for a music request and skips web search for a new composition", async () => {
    fetchMock.mockResolvedValueOnce(good(CLEAN_SCRATCH_PROGRAM)).mockResolvedValueOnce(good(song));
    const response = await handleRackRequest(request(music), { OPENAI_API_KEY: "mocked" });
    expect(await response.text()).toBe(song);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)).tools).toBeUndefined();
  });

  it("does not accept a source rewrite as an effects patch", async () => {
    fetchMock.mockResolvedValueOnce(good(changed)).mockResolvedValueOnce(good("$outputGain = 1"));
    const response = await handleRackRequest(
      request({ ...fx, mode: "edit", currentProgram: song }),
      keys,
    );
    expect(await response.text()).toBe("$outputGain = 1");
    expect(response.headers.get("X-Racksmith-Edit")).toBe("true");
  });

  it("does not let a provider invent a requested missing passage", async () => {
    const response = await handleRackRequest(
      request({ prompt: "play the post-chorus", mode: "arrange", currentProgram: song }),
      keys,
    );
    expect(response.status).toBe(422);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("allows a score replacement alone when arranging", async () => {
    fetchMock
      .mockResolvedValueOnce(good(`${changed}\n$outputGain = 3`))
      .mockResolvedValueOnce(good(changed));
    const response = await handleRackRequest(
      request({ prompt: "vary the bass", mode: "arrange", currentProgram: song }),
      keys,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Racksmith-Edit")).toBe("true");
    expect(response.headers.get("X-Racksmith-Action")).toBe("arrange");
    expect(await response.text()).toBe(changed);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("rejects unsupported modes or performance and arrangement without a valid score", async () => {
    for (const body of [
      { ...fx, performance: "nonsense" },
      { ...fx, mode: "arrange" },
      { ...fx, mode: "arrange", currentProgram: CLEAN_SCRATCH_PROGRAM },
    ]) {
      const response = await handleRackRequest(request(body), keys);
      expect(response.status).toBe(400);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("falls back to a real validated score after empty 200 responses", async () => {
    fetchMock.mockImplementation(async () => sse(search + finish));
    const response = await handleRackRequest(request(music), keys);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(response.headers.get("X-Racksmith-Mode")).toBe("demo");
    expect(response.headers.get("X-Racksmith-Fallback")).toBe("gateway-error");
    expect(validateProgram(await response.text(), { requireMusic: true })).toEqual({ ok: true });
  });

  it("marks a quota fallback by code without showing the provider response", async () => {
    fetchMock.mockImplementation(async () =>
      sse(event({ error: { code: 429, message: "private provider detail" } })),
    );
    const response = await handleRackRequest(request(music), keys);
    expect(response.headers.get("X-Racksmith-Fallback")).toBe("quota");
    expect(await response.text()).not.toContain("private provider detail");
  });

  it("returns an honest offline error for a missing named reference", async () => {
    const response = await handleRackRequest(
      request({ prompt: "Recreate Glacier Lights by The Lost Harbors", mode: "build" }),
      {},
    );
    expect(response.status).toBe(422);
    expect(response.headers.get("X-Racksmith-Mode")).toBe("demo");
    expect(response.headers.get("Content-Type")).toContain("text/plain");
    expect(await response.text()).not.toContain("root =");
  });

  it("limits stalled streams to one budget across providers", async () => {
    vi.useFakeTimers();
    const cancel = vi.fn();
    fetchMock.mockImplementation(async () => new Response(new ReadableStream({ cancel })));
    const pending = handleRackRequest(request(fx), { ...keys, OPENAI_API_KEY: "mocked" });
    await vi.advanceTimersByTimeAsync(RACK_API_LIMITS.providerBudgetMs + 100);
    const response = await pending;
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(response.headers.get("X-Racksmith-Fallback")).toBe("gateway-error");
    await response.body?.cancel();
  }, 2000);

  it("releases slots when a request is aborted after headers and before reading the body", async () => {
    for (let i = 0; i < 3; i++) {
      const controller = new AbortController();
      const response = await handleRackRequest(request(fx, controller.signal), {});
      controller.abort();
      expect(response.status).toBe(200);
    }
  });

  it("aborts a stalled body promptly and never starts another attempt", async () => {
    const controller = new AbortController();
    let opened!: () => void;
    const started = new Promise<void>((resolve) => {
      opened = resolve;
    });
    const cancel = vi.fn();
    fetchMock.mockImplementation(
      async () =>
        new Response(
          new ReadableStream({
            pull() {
              opened();
            },
            cancel,
          }),
        ),
    );
    const pending = handleRackRequest(request(fx, controller.signal), keys);
    await started;
    controller.abort();
    const response = await pending;
    expect(response.status).toBe(499);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalled();
  }, 1500);
});
