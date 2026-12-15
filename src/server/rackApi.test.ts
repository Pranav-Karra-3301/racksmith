import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLEAN_SCRATCH_PROGRAM } from "../lib/rack-presets";
import {
  buildGatewayRequestBody,
  buildOpenAIRequestBody,
  createSseToTextStream,
  handleRackRequest,
  handleStatusRequest,
  RACK_API_LIMITS,
  type RackApiEnv,
  resetRackRateLimitState,
} from "./rackApi";
import { createWorkerFetchHandler } from "./workerRouter";

function makeRackReq(
  body: unknown,
  opts?: {
    ip?: string;
    origin?: string;
    secFetchSite?: string;
    contentType?: string;
    rawBody?: string;
    extraHeaders?: Record<string, string>;
  },
): Request {
  const headers = new Headers();
  if (opts?.contentType !== "") {
    headers.set("Content-Type", opts?.contentType ?? "application/json");
  }
  if (opts?.ip) headers.set("cf-connecting-ip", opts.ip);
  if (opts?.origin) headers.set("origin", opts.origin);
  if (opts?.secFetchSite) headers.set("sec-fetch-site", opts.secFetchSite);
  for (const [k, v] of Object.entries(opts?.extraHeaders ?? {})) {
    headers.set(k, v);
  }
  return new Request("https://racksmith.pranavkarra.me/api/rack", {
    method: "POST",
    headers,
    body: opts?.rawBody ?? JSON.stringify(body),
  });
}

describe("rackApi abuse protections & rate limits", () => {
  beforeEach(() => {
    resetRackRateLimitState();
  });

  afterEach(() => {
    resetRackRateLimitState();
  });

  it("blocks cross-site browser origins and allows trusted origins", async () => {
    const blockedOrigin = await handleRackRequest(
      makeRackReq({ prompt: "add reverb" }, { ip: "198.51.100.1", origin: "https://evil.example" }),
      {},
    );
    expect(blockedOrigin.status).toBe(403);
    const blockedJson = (await blockedOrigin.json()) as { code?: string };
    expect(blockedJson.code).toBe("forbidden_origin");

    const blockedFetchSite = await handleRackRequest(
      makeRackReq({ prompt: "add reverb" }, { ip: "198.51.100.2", secFetchSite: "cross-site" }),
      {},
    );
    expect(blockedFetchSite.status).toBe(403);

    const allowedProd = await handleRackRequest(
      makeRackReq(
        { prompt: "add reverb" },
        { ip: "198.51.100.3", origin: "https://racksmith.pranavkarra.me" },
      ),
      {},
    );
    expect(allowedProd.status).toBe(200);
    await allowedProd.text();

    const allowedLocal = await handleRackRequest(
      makeRackReq(
        { prompt: "add reverb" },
        { ip: "198.51.100.4", origin: "http://localhost:5173" },
      ),
      {},
    );
    expect(allowedLocal.status).toBe(200);
    await allowedLocal.text();

    const allowedCustom = await handleRackRequest(
      makeRackReq(
        { prompt: "add reverb" },
        { ip: "198.51.100.5", origin: "https://staging.example.com" },
      ),
      { ALLOWED_ORIGINS: "https://staging.example.com" },
    );
    expect(allowedCustom.status).toBe(200);
    await allowedCustom.text();
  });

  it("rejects non-JSON content types and oversized payloads before parsing", async () => {
    const wrongMedia = await handleRackRequest(
      makeRackReq({ prompt: "add reverb" }, { ip: "198.51.100.10", contentType: "text/plain" }),
      {},
    );
    expect(wrongMedia.status).toBe(415);

    const hugeBody = JSON.stringify({ prompt: "a".repeat(RACK_API_LIMITS.maxBodyBytes + 512) });
    const tooLarge = await handleRackRequest(
      makeRackReq(null, { ip: "198.51.100.11", rawBody: hugeBody }),
      {},
    );
    expect(tooLarge.status).toBe(413);
    const json = (await tooLarge.json()) as { code?: string };
    expect(json.code).toBe("payload_too_large");
  });

  it("validates prompt length, program length, mode, and editId strictly", async () => {
    const emptyPrompt = await handleRackRequest(
      makeRackReq({ prompt: "   \u0000\u0007  " }, { ip: "198.51.100.20" }),
      {},
    );
    expect(emptyPrompt.status).toBe(400);

    const longPrompt = await handleRackRequest(
      makeRackReq(
        { prompt: "x".repeat(RACK_API_LIMITS.maxPromptChars + 1) },
        { ip: "198.51.100.21" },
      ),
      {},
    );
    expect(longPrompt.status).toBe(400);
    expect(((await longPrompt.json()) as { code?: string }).code).toBe("prompt_too_long");

    const longProgram = await handleRackRequest(
      makeRackReq(
        {
          prompt: "add warmth",
          currentProgram: "a".repeat(RACK_API_LIMITS.maxProgramChars + 10),
        },
        { ip: "198.51.100.22" },
      ),
      {},
    );
    expect(longProgram.status).toBe(400);
    expect(((await longProgram.json()) as { code?: string }).code).toBe("program_too_large");

    const badMode = await handleRackRequest(
      makeRackReq({ prompt: "add warmth", mode: "admin" }, { ip: "198.51.100.23" }),
      {},
    );
    expect(badMode.status).toBe(400);

    const badEditId = await handleRackRequest(
      makeRackReq({ prompt: "add warmth", editId: "../../etc/passwd" }, { ip: "198.51.100.24" }),
      {},
    );
    expect(badEditId.status).toBe(400);

    const badJson = await handleRackRequest(
      makeRackReq(null, { ip: "198.51.100.25", rawBody: "{not valid json" }),
      {},
    );
    expect(badJson.status).toBe(400);
  });

  it("enforces per-IP burst rate limit and isolates different client IPs", async () => {
    const ipA = "203.0.113.10";
    for (let i = 0; i < RACK_API_LIMITS.ipBurstLimit; i++) {
      const okRes = await handleRackRequest(makeRackReq({ prompt: "add reverb" }, { ip: ipA }), {});
      expect(okRes.status).toBe(200);
      await okRes.text();
    }

    const blocked = await handleRackRequest(makeRackReq({ prompt: "add reverb" }, { ip: ipA }), {});
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("Retry-After"))).toBeGreaterThanOrEqual(1);
    expect(blocked.headers.get("X-RateLimit-Remaining")).toBe("0");
    const blockedBody = (await blocked.json()) as { code?: string; retryAfterSec?: number };
    expect(blockedBody.code).toBe("rate_limited");
    expect(blockedBody.retryAfterSec).toBeGreaterThanOrEqual(1);

    // Different IP is completely unaffected
    const ipBRes = await handleRackRequest(
      makeRackReq({ prompt: "add reverb" }, { ip: "203.0.113.11" }),
      {},
    );
    expect(ipBRes.status).toBe(200);
    await ipBRes.text();
  });

  it("honors Cloudflare edge ratelimits bindings before calling upstream LLMs", async () => {
    const origFetch = globalThis.fetch;
    let upstreamCalls = 0;
    globalThis.fetch = (async () => {
      upstreamCalls += 1;
      return new Response("", { status: 500 });
    }) as typeof fetch;

    try {
      const env: RackApiEnv = {
        OPENAI_API_KEY: "sk-test-unused",
        RACK_IP_BURST_LIMITER: {
          async limit() {
            return { success: false };
          },
        },
      };
      const res = await handleRackRequest(
        makeRackReq({ prompt: "make a synthwave groove" }, { ip: "203.0.113.50" }),
        env,
      );
      expect(res.status).toBe(429);
      expect(upstreamCalls).toBe(0);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("enforces per-IP concurrent stream limit and releases slots when streams finish/cancel", async () => {
    const ip = "203.0.113.77";
    const edit = (prompt: string) =>
      makeRackReq({ prompt, mode: "edit", currentProgram: CLEAN_SCRATCH_PROGRAM }, { ip });
    const res1 = await handleRackRequest(edit("add reverb"), {});
    const res2 = await handleRackRequest(edit("add delay"), {});
    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);

    // While 2 streams are still open, a 3rd concurrent request from the same IP is rejected
    const res3 = await handleRackRequest(edit("add chorus"), {});
    expect(res3.status).toBe(429);
    expect(((await res3.json()) as { code?: string }).code).toBe("concurrency_limited");

    // Cancel / drain both streams to release concurrency slots cleanly
    await res1.body?.cancel();
    await res2.text();

    // Advance past the burst window without resetting the concurrency counters.
    const clock = vi
      .spyOn(Date, "now")
      .mockReturnValue(Date.now() + RACK_API_LIMITS.ipBurstWindowMs + 1);
    try {
      const res4 = await handleRackRequest(edit("add chorus"), {});
      const res5 = await handleRackRequest(edit("add delay"), {});
      expect(res4.status).toBe(200);
      expect(res5.status).toBe(200);
      await Promise.all([res4.text(), res5.text()]);
    } finally {
      clock.mockRestore();
    }
  });

  it("caps LLM output tokens and truncates runaway SSE streams at maxOutputBytes", async () => {
    const openaiBuild = buildOpenAIRequestBody("gpt-6.2-sol", [], "medium", "fast", true);
    expect(openaiBuild.max_output_tokens).toBe(RACK_API_LIMITS.maxOpenAIBuildTokens);

    const openaiEdit = buildOpenAIRequestBody("gpt-6.2-sol", [], "medium", "fast", false);
    expect(openaiEdit.max_output_tokens).toBe(RACK_API_LIMITS.maxOpenAIEditTokens);

    const gwBuild = buildGatewayRequestBody("google/gemini-4-neon-free", []);
    expect(gwBuild.max_tokens).toBe(RACK_API_LIMITS.maxGatewayBuildTokens);

    const chunkPayload = `data: ${JSON.stringify({ type: "response.output_text.delta", delta: "A".repeat(400) })}\n\n`;
    const runaway = new ReadableStream<Uint8Array>({
      start(c) {
        const enc = new TextEncoder();
        for (let i = 0; i < 20; i++) c.enqueue(enc.encode(chunkPayload));
        c.close();
      },
    });
    const capped = createSseToTextStream(runaway, 512);
    const out = await new Response(capped).text();
    expect(out.length).toBeLessThanOrEqual(512);
    expect(out.length).toBe(512);
  });

  it("returns no-store security headers and limits metadata from /api/rack/status", async () => {
    const res = handleStatusRequest({});
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    const json = (await res.json()) as {
      mode: string;
      limits: { maxPromptChars: number; requestsPerMinute: number };
    };
    expect(json.mode).toBe("demo");
    expect(json.limits.maxPromptChars).toBe(RACK_API_LIMITS.maxPromptChars);
    expect(json.limits.requestsPerMinute).toBe(RACK_API_LIMITS.ipMinuteLimit);
  });

  it("rejects wrong HTTP methods on /api/rack and rate-limits /api/cover.png in the worker", async () => {
    const workerFetch = createWorkerFetchHandler(new Uint8Array(0));
    const dummyEnv = {
      ASSETS: {
        async fetch() {
          return new Response("ok");
        },
      },
      COVER_IP_LIMITER: {
        async limit() {
          return { success: false };
        },
      },
    };

    const getRack = await workerFetch(
      new Request("https://racksmith.pranavkarra.me/api/rack", { method: "GET" }),
      dummyEnv,
    );
    expect(getRack.status).toBe(405);
    expect(getRack.headers.get("Allow")).toBe("POST");

    const postStatus = await workerFetch(
      new Request("https://racksmith.pranavkarra.me/api/rack/status", { method: "POST" }),
      dummyEnv,
    );
    expect(postStatus.status).toBe(405);
    expect(postStatus.headers.get("Allow")).toBe("GET");

    const limitedCover = await workerFetch(
      new Request("https://racksmith.pranavkarra.me/api/cover.png?mix=Spam&rand=1", {
        headers: { "cf-connecting-ip": "203.0.113.99" },
      }),
      dummyEnv,
    );
    expect(limitedCover.status).toBe(429);
    expect(limitedCover.headers.get("Retry-After")).toBe("60");
  });
});
