import { generateSystemPrompt } from "@openuidev/lang-core";
import { GROOVE_PERFORMANCES, type GroovePerformance } from "../audio/grooveConstants";
import { wantsPassage } from "../audio/passage";
import { findSong } from "../audio/songCatalog";
import {
  classifyPromptMode,
  isMusicPrompt,
  type PromptMode,
  shouldSearch,
} from "../lib/prompt-mode";
import { promptOptions } from "../lib/prompt-options";
import { type EditPatchId, resolveDemoOpenUIResponse } from "../lib/rack-presets";
import { getRackLibrarySpec } from "../lib/rack-schema";
import { MAX_PROGRAM_CHARS, validateProgram, validateProgramPatch } from "../lib/validateProgram";

export { classifyPromptMode };

/** Cloudflare Workers native Rate Limiting API binding (`wrangler.jsonc` `ratelimits`). */
export interface RateLimiterBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface RackApiEnv {
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  OPENAI_REASONING_EFFORT?: string;
  OPENAI_SERVICE_TIER?: string;
  THESYS_API_KEY?: string;
  OPENUI_MODEL?: string;
  /** Optional comma-separated list of extra allowed browser Origin values. */
  ALLOWED_ORIGINS?: string;
  /** Cloudflare Workers distributed edge rate limiters (bound in wrangler.jsonc). */
  RACK_IP_BURST_LIMITER?: RateLimiterBinding;
  RACK_IP_MINUTE_LIMITER?: RateLimiterBinding;
  RACK_GLOBAL_MINUTE_LIMITER?: RateLimiterBinding;
}

export interface RackApiRequest {
  prompt?: string;
  currentProgram?: string | null;
  clipContext?: string;
  mode?: PromptMode | "auto";
  performance?: GroovePerformance;
  editId?: EditPatchId;
}

export const RACK_API_LIMITS = {
  maxBodyBytes: 64 * 1024,
  maxPromptChars: 500,
  maxProgramChars: MAX_PROGRAM_CHARS,
  maxClipContextChars: 240,
  maxStreamOutputBytes: MAX_PROGRAM_CHARS,
  maxSseBytes: 2 * 1024 * 1024,
  maxSseLineChars: 128 * 1024,
  maxOpenAIBuildTokens: 4096,
  maxOpenAIEditTokens: 2048,
  maxGatewayBuildTokens: 3072,
  maxGatewayEditTokens: 1536,
  ipBurstLimit: 3,
  ipBurstWindowMs: 10_000,
  ipMinuteLimit: 10,
  ipMinuteWindowMs: 60_000,
  ipHourLimit: 50,
  ipHourWindowMs: 3_600_000,
  globalMinuteLimit: 120,
  globalMinuteWindowMs: 60_000,
  maxConcurrentPerIp: 2,
  maxConcurrentGlobal: 25,
  requestBodyTimeoutMs: 10_000,
  providerBudgetMs: 35_000,
  openaiBuildTimeoutMs: 22_000,
  openaiEditTimeoutMs: 15_000,
  gatewayTimeoutMs: 12_000,
} as const;

const VALID_MODES = new Set(["build", "edit", "arrange", "auto"]);
const VALID_EDIT_IDS = new Set<EditPatchId>([
  "am-radio",
  "canyon-echo",
  "hall-reverb",
  "stereo-chorus",
  "analog-phaser",
  "sidechain-pump",
  "tape-crush",
  "lofi-vinyl",
  "surgical-dehum",
  "demud-highs",
]);

const DEFAULT_ALLOWED_ORIGINS = new Set(["https://racksmith.pranavkarra.me"]);

export const OPENAI_BUILD_MODEL = "gpt-6.2-sol";
export const OPENAI_FALLBACK_MODEL = "gpt-6.1-sol";
export const OPENAI_REASONING_EFFORT = "medium";
export const OPENAI_SERVICE_TIER = "fast";

export const BUILD_MODEL = "google/gemini-4-neon-free";
export const EDIT_MODEL = "google/gemini-4-hydrogen-free";
export const FALLBACK_MODEL = "google/gemini-3.6-flash-free";

const OPENAI_URL = "https://api.openai.com/v1/responses";
const GATEWAY_URL = "https://api.thesys.dev/v1/chat/completions";

export const SEARCHING_SENTINEL = "// @racksmith:searching\n";

/* -------------------------------------------------------------------------- */
/*  In-isolate Rate Limiter + Concurrency Guard (defense-in-depth + dev/test) */
/* -------------------------------------------------------------------------- */

interface IpWindowBucket {
  timestamps: number[];
  lastSeen: number;
}

const ipBuckets = new Map<string, IpWindowBucket>();
let globalMinuteTimestamps: number[] = [];
const activeIpStreams = new Map<string, number>();
let activeGlobalStreams = 0;

/** Clears in-isolate rate-limit and concurrency counters (intended for tests). */
export function resetRackRateLimitState(): void {
  ipBuckets.clear();
  globalMinuteTimestamps = [];
  activeIpStreams.clear();
  activeGlobalStreams = 0;
}

function pruneTimestamps(list: number[], cutoff: number): number[] {
  if (list.length === 0) return list;
  let firstValid = 0;
  while (firstValid < list.length && (list[firstValid] ?? 0) <= cutoff) {
    firstValid += 1;
  }
  return firstValid === 0 ? list : list.slice(firstValid);
}

function pruneStaleIpBuckets(now: number): void {
  if (ipBuckets.size <= 2000) return;
  const cutoff = now - RACK_API_LIMITS.ipHourWindowMs;
  for (const [key, bucket] of ipBuckets) {
    if (bucket.lastSeen <= cutoff) ipBuckets.delete(key);
  }
}

export function extractClientIp(request: Request): string {
  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp.slice(0, 96);
  const xff = request.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first.slice(0, 96);
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 96);
  return "local";
}

function isLocalhostOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    return (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" ||
        parsed.hostname === "127.0.0.1" ||
        parsed.hostname === "[::1]")
    );
  } catch {
    return false;
  }
}

function isOriginAllowed(request: Request, env: RackApiEnv): boolean {
  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  const origin = request.headers.get("origin")?.trim();

  if (secFetchSite === "cross-site") return false;
  if (!origin) return true;

  try {
    const reqOrigin = new URL(request.url).origin;
    if (origin === reqOrigin) return true;
  } catch {
    // ignore invalid request.url
  }
  if (DEFAULT_ALLOWED_ORIGINS.has(origin)) return true;
  if (isLocalhostOrigin(origin)) return true;

  if (env.ALLOWED_ORIGINS) {
    for (const raw of env.ALLOWED_ORIGINS.split(",")) {
      if (raw.trim() === origin) return true;
    }
  }
  return false;
}

interface RateLimitCheckResult {
  allowed: boolean;
  retryAfterSec: number;
  limit: number;
  remaining: number;
  reason?: string;
}

async function checkRateLimits(
  clientIp: string,
  env: RackApiEnv,
  now: number,
): Promise<RateLimitCheckResult> {
  // 1. Cloudflare Workers edge distributed rate limiters (when bound in wrangler.jsonc)
  if (env.RACK_IP_BURST_LIMITER) {
    const res = await env.RACK_IP_BURST_LIMITER.limit({ key: `rack:burst:${clientIp}` });
    if (!res.success) {
      return {
        allowed: false,
        retryAfterSec: Math.ceil(RACK_API_LIMITS.ipBurstWindowMs / 1000),
        limit: RACK_API_LIMITS.ipBurstLimit,
        remaining: 0,
        reason: "Too many rack requests in a few seconds — please slow down.",
      };
    }
  }
  if (env.RACK_IP_MINUTE_LIMITER) {
    const res = await env.RACK_IP_MINUTE_LIMITER.limit({ key: `rack:min:${clientIp}` });
    if (!res.success) {
      return {
        allowed: false,
        retryAfterSec: Math.ceil(RACK_API_LIMITS.ipMinuteWindowMs / 1000),
        limit: RACK_API_LIMITS.ipMinuteLimit,
        remaining: 0,
        reason: "Per-minute rack limit reached — please wait a moment and try again.",
      };
    }
  }
  if (env.RACK_GLOBAL_MINUTE_LIMITER) {
    const res = await env.RACK_GLOBAL_MINUTE_LIMITER.limit({ key: "rack:global" });
    if (!res.success) {
      return {
        allowed: false,
        retryAfterSec: 30,
        limit: RACK_API_LIMITS.globalMinuteLimit,
        remaining: 0,
        reason: "RackSmith AI is at capacity right now — please try again shortly.",
      };
    }
  }

  // 2. In-isolate sliding windows (always active: enforces hourly cap + dev/test/single-isolate protection)
  pruneStaleIpBuckets(now);

  globalMinuteTimestamps = pruneTimestamps(
    globalMinuteTimestamps,
    now - RACK_API_LIMITS.globalMinuteWindowMs,
  );
  if (globalMinuteTimestamps.length >= RACK_API_LIMITS.globalMinuteLimit) {
    const oldest = globalMinuteTimestamps[0] ?? now;
    const retryAfterSec = Math.max(
      1,
      Math.ceil((oldest + RACK_API_LIMITS.globalMinuteWindowMs - now) / 1000),
    );
    return {
      allowed: false,
      retryAfterSec,
      limit: RACK_API_LIMITS.globalMinuteLimit,
      remaining: 0,
      reason: "RackSmith AI is at capacity right now — please try again shortly.",
    };
  }

  let bucket = ipBuckets.get(clientIp);
  if (!bucket) {
    bucket = { timestamps: [], lastSeen: now };
    ipBuckets.set(clientIp, bucket);
  }
  bucket.timestamps = pruneTimestamps(bucket.timestamps, now - RACK_API_LIMITS.ipHourWindowMs);
  bucket.lastSeen = now;

  const burstCutoff = now - RACK_API_LIMITS.ipBurstWindowMs;
  const minuteCutoff = now - RACK_API_LIMITS.ipMinuteWindowMs;
  let burstCount = 0;
  let minuteCount = 0;
  let oldestBurst = now;
  let oldestMinute = now;

  for (const ts of bucket.timestamps) {
    if (ts > minuteCutoff) {
      if (minuteCount === 0) oldestMinute = ts;
      minuteCount += 1;
    }
    if (ts > burstCutoff) {
      if (burstCount === 0) oldestBurst = ts;
      burstCount += 1;
    }
  }

  if (burstCount >= RACK_API_LIMITS.ipBurstLimit) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((oldestBurst + RACK_API_LIMITS.ipBurstWindowMs - now) / 1000),
    );
    return {
      allowed: false,
      retryAfterSec,
      limit: RACK_API_LIMITS.ipBurstLimit,
      remaining: 0,
      reason: "Too many rack requests in a few seconds — please slow down.",
    };
  }

  if (minuteCount >= RACK_API_LIMITS.ipMinuteLimit) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((oldestMinute + RACK_API_LIMITS.ipMinuteWindowMs - now) / 1000),
    );
    return {
      allowed: false,
      retryAfterSec,
      limit: RACK_API_LIMITS.ipMinuteLimit,
      remaining: 0,
      reason: "Per-minute rack limit reached — please wait a moment and try again.",
    };
  }

  if (bucket.timestamps.length >= RACK_API_LIMITS.ipHourLimit) {
    const oldestHour = bucket.timestamps[0] ?? now;
    const retryAfterSec = Math.max(
      1,
      Math.ceil((oldestHour + RACK_API_LIMITS.ipHourWindowMs - now) / 1000),
    );
    return {
      allowed: false,
      retryAfterSec,
      limit: RACK_API_LIMITS.ipHourLimit,
      remaining: 0,
      reason: "Hourly rack generation limit reached — please try again later.",
    };
  }

  bucket.timestamps.push(now);
  globalMinuteTimestamps.push(now);

  return {
    allowed: true,
    retryAfterSec: 0,
    limit: RACK_API_LIMITS.ipMinuteLimit,
    remaining: Math.max(0, RACK_API_LIMITS.ipMinuteLimit - (minuteCount + 1)),
  };
}

function acquireConcurrencySlot(clientIp: string): (() => void) | null {
  const ipActive = activeIpStreams.get(clientIp) ?? 0;
  if (
    ipActive >= RACK_API_LIMITS.maxConcurrentPerIp ||
    activeGlobalStreams >= RACK_API_LIMITS.maxConcurrentGlobal
  ) {
    return null;
  }
  activeIpStreams.set(clientIp, ipActive + 1);
  activeGlobalStreams += 1;

  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeGlobalStreams = Math.max(0, activeGlobalStreams - 1);
    const curr = (activeIpStreams.get(clientIp) ?? 1) - 1;
    if (curr <= 0) activeIpStreams.delete(clientIp);
    else activeIpStreams.set(clientIp, curr);
  };
}

function sanitizeControlChars(input: string, allowNewlines: boolean): string {
  let out = "";
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code === 0) continue;
    if (code < 32 || code === 127) {
      if (allowNewlines && (code === 10 || code === 13 || code === 9)) {
        out += input[i];
      }
      continue;
    }
    out += input[i];
  }
  return out;
}

async function readBoundedTextBody(
  request: Request,
  maxBytes: number,
): Promise<{ ok: true; text: string } | { ok: false }> {
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    const parsedLen = Number(contentLength);
    if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
      return { ok: false };
    }
  }

  if (!request.body) {
    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) return { ok: false };
    return { ok: true, text };
  }

  const reader = request.body.getReader();
  const { signal, cleanup } = combineAbortSignals(
    request.signal,
    RACK_API_LIMITS.requestBodyTimeoutMs,
  );
  const cancel = () => {
    void reader.cancel().catch(() => {});
  };
  signal.addEventListener("abort", cancel, { once: true });
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "";
  let total = 0;
  try {
    while (!signal.aborted) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        cancel();
        return { ok: false };
      }
      text += decoder.decode(value, { stream: true });
    }
    if (signal.aborted) throw new Error("Request body timed out");
    return { ok: true, text: text + decoder.decode() };
  } finally {
    signal.removeEventListener("abort", cancel);
    cleanup();
    reader.releaseLock();
  }
}

function combineAbortSignals(
  parentSignal: AbortSignal | undefined,
  timeoutMs: number,
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error("Upstream request timed out"));
  }, timeoutMs);

  const onParentAbort = () => {
    controller.abort(parentSignal?.reason);
  };
  if (parentSignal) {
    if (parentSignal.aborted) {
      clearTimeout(timer);
      controller.abort(parentSignal.reason);
    } else {
      parentSignal.addEventListener("abort", onParentAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (parentSignal) parentSignal.removeEventListener("abort", onParentAbort);
    },
  };
}

function jsonError(
  status: number,
  error: string,
  code: string,
  extra?: Record<string, unknown>,
  extraHeaders?: Record<string, string>,
): Response {
  return Response.json(
    { error, code, ...extra },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        ...extraHeaders,
      },
    },
  );
}

/* -------------------------------------------------------------------------- */
/*  Model Selection & Request Builders                                        */
/* -------------------------------------------------------------------------- */

export function getOpenAIModelCandidates(envModel: string | undefined): string[] {
  const ordered = [OPENAI_BUILD_MODEL, OPENAI_FALLBACK_MODEL, "gpt-6-sol"];
  const custom = envModel?.trim();
  return custom ? [custom, ...ordered.filter((m) => m !== custom)] : ordered;
}

export function getModelCandidates(envModel: string | undefined, isEdit: boolean): string[] {
  const ordered = isEdit
    ? [EDIT_MODEL, FALLBACK_MODEL, BUILD_MODEL]
    : [BUILD_MODEL, EDIT_MODEL, FALLBACK_MODEL];
  const custom = envModel?.trim();
  return custom ? [custom, ...ordered.filter((m) => m !== custom)] : ordered;
}

/** Builds an OpenAI Responses API request body using gpt-6.2-sol + medium reasoning + fast tier + selective web_search. */
export function buildOpenAIRequestBody(
  model: string,
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
  reasoningEffort: string = OPENAI_REASONING_EFFORT,
  serviceTier: string = OPENAI_SERVICE_TIER,
  enableWebSearch = false,
  maxOutputTokens?: number,
): Record<string, unknown> {
  const instructions = messages.find((m) => m.role === "system")?.content ?? "";
  const input = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({ role: m.role, content: m.content }));
  const body: Record<string, unknown> = {
    model,
    instructions,
    input,
    stream: true,
    max_output_tokens:
      maxOutputTokens ??
      (enableWebSearch
        ? RACK_API_LIMITS.maxOpenAIBuildTokens
        : RACK_API_LIMITS.maxOpenAIEditTokens),
    reasoning: { effort: reasoningEffort },
    service_tier: serviceTier,
  };
  if (enableWebSearch) {
    body.tools = [{ type: "web_search", search_context_size: "low" }];
  }
  return body;
}

/** Builds the OpenUI Gateway request body with fast reasoning_effort on ALL Gemini 4 models. */
export function buildGatewayRequestBody(
  model: string,
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
  maxTokens: number = RACK_API_LIMITS.maxGatewayBuildTokens,
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model,
    messages,
    stream: true,
    max_tokens: maxTokens,
  };
  if (model.includes("gemini-4-neon")) {
    body.reasoning_effort = "minimal";
  } else if (model.includes("gemini-4")) {
    body.reasoning_effort = "low";
  }
  return body;
}

let cachedSystemPrompt: string | null = null;
function getSystemPrompt(): string {
  if (!cachedSystemPrompt) {
    cachedSystemPrompt = generateSystemPrompt({
      library: getRackLibrarySpec(),
      promptOptions,
    });
  }
  return cachedSystemPrompt;
}

function buildMessages(
  body: RackApiRequest,
  prompt: string,
  mode: PromptMode,
  search: boolean,
  music: boolean,
): Array<{ role: "system" | "user" | "assistant"; content: string }> {
  const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    { role: "system", content: getSystemPrompt() },
  ];
  const performance = body.performance
    ? `Use performance "${body.performance}" for the Groove.`
    : "";
  if (mode !== "build" && body.currentProgram) {
    messages.push(
      { role: "user", content: `Active rack for ${body.clipContext || "the current clip"}` },
      { role: "assistant", content: body.currentProgram },
      {
        role: "user",
        content:
          mode === "arrange"
            ? `ARRANGE. Return just the existing Groove assignment with a complete revised score. Keep its identifier, all unaffected notes and timing. Omit root, modules and controls. ${performance}
${prompt}`
            : `EDIT. Return only the requested effects patch. Preserve the current Groove statement and the sixth argument on root, if present. Preserve untouched modules.
${prompt}`,
      },
    );
  } else {
    const instructions = music
      ? `Include a playable Groove as the sixth argument of Rack. Use complete grouped bars that fit within 60 seconds. ${performance}`
      : "Use the current audio clip for effects requests.";
    const research = search
      ? "Use web_search only to check relevant reference facts for this request, such as tempo, key and meter. Never claim a verified transcription."
      : "";
    messages.push({
      role: "user",
      content: `Build a fresh rack. ${instructions} ${research} Return only complete OpenUI statements without markdown or prose.
${prompt}`,
    });
  }
  return messages;
}

interface ProviderEvent {
  type?: string;
  delta?: unknown;
  error?: { message?: string; type?: string; code?: number | string };
  response?: { status?: string; error?: { message?: string } };
  choices?: Array<{ delta?: { content?: unknown }; finish_reason?: string | null }>;
}

/** Decode Responses and Chat Completions. Strict mode also requires a terminal provider
 * event and rejects partial output instead of returning a clipped preview. */
export function createSseToTextStream(
  upstreamBody: ReadableStream<Uint8Array>,
  maxOutputBytes: number = RACK_API_LIMITS.maxStreamOutputBytes,
  options: { strict?: boolean; signal?: AbortSignal } = {},
): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const encoder = new TextEncoder();
  const reader = upstreamBody.getReader();
  let stopped = false;
  let buffer = "";
  let emittedSearchSignal = false;
  let emittedBytes = 0;
  let receivedBytes = 0;
  let completed = false;
  const cancel = () => {
    void reader.cancel().catch(() => {});
  };
  const { signal, strict } = options;

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      function emit(text: string) {
        const bytes = encoder.encode(text);
        const remaining = maxOutputBytes - emittedBytes;
        if (bytes.byteLength > remaining) {
          if (strict) throw new Error("Provider output too large");
          if (remaining > 0) controller.enqueue(bytes.subarray(0, remaining));
          stopped = true;
          cancel();
          controller.close();
          return;
        }
        emittedBytes += bytes.byteLength;
        controller.enqueue(bytes);
      }
      function line(raw: string) {
        if (raw.length > RACK_API_LIMITS.maxSseLineChars)
          throw new Error("Provider event too large");
        const text = raw.trim();
        if (!text.startsWith("data:")) return;
        const payload = text.slice(5).trim();
        if (!payload) return;
        if (payload === "[DONE]") {
          completed = true;
          return;
        }
        let parsed: ProviderEvent;
        try {
          parsed = JSON.parse(payload);
        } catch {
          if (strict) throw new Error("Malformed provider event");
          return;
        }
        if (parsed.error || parsed.type === "error" || parsed.type === "response.failed") {
          if (String(parsed.error?.code) === "429" && strict) throw new Error("Provider quota");
          throw new Error(
            parsed.error?.message ||
              parsed.error?.type ||
              parsed.response?.error?.message ||
              "Provider error",
          );
        }
        const choice = parsed.choices?.[0];
        if (
          parsed.type === "response.incomplete" ||
          parsed.type === "response.cancelled" ||
          (parsed.type === "response.completed" &&
            parsed.response?.status &&
            parsed.response.status !== "completed") ||
          (choice?.finish_reason && choice.finish_reason !== "stop")
        )
          throw new Error("Provider response incomplete");
        if (
          parsed.type === "response.web_search_call.in_progress" ||
          parsed.type === "response.web_search_call.searching"
        ) {
          if (!emittedSearchSignal) emit(SEARCHING_SENTINEL);
          emittedSearchSignal = true;
          return;
        }
        const delta =
          parsed.type === "response.output_text.delta" ? parsed.delta : choice?.delta?.content;
        if (typeof delta === "string" && delta) emit(delta);
        if (parsed.type === "response.completed" || choice?.finish_reason === "stop")
          completed = true;
      }
      signal?.addEventListener("abort", cancel, { once: true });
      try {
        while (!stopped && !completed && !signal?.aborted) {
          const { done, value } = await reader.read();
          if (stopped || signal?.aborted) break;
          if (done) {
            buffer += decoder.decode();
            if (buffer) line(buffer);
            break;
          }
          receivedBytes += value.byteLength;
          if (receivedBytes > RACK_API_LIMITS.maxSseBytes)
            throw new Error("Provider stream too large");
          const lines = (buffer + decoder.decode(value, { stream: true })).split("\n");
          buffer = lines.pop() ?? "";
          if (buffer.length > RACK_API_LIMITS.maxSseLineChars)
            throw new Error("Provider event too large");
          for (const current of lines) {
            line(current);
            if (stopped || completed) break;
          }
        }
        if (stopped) return;
        if (signal?.aborted) throw new Error("Provider request aborted");
        if (strict && !completed) throw new Error("Missing provider completion");
        if (completed) cancel();
        controller.close();
      } catch (err) {
        cancel();
        if (!stopped) controller.error(err);
      } finally {
        signal?.removeEventListener("abort", cancel);
        reader.releaseLock();
      }
    },
    cancel() {
      stopped = true;
      cancel();
    },
  });
}

/** Release only verified programs. Stream complete pairs of statements to the existing client. */
function createProgramStream(
  code: string,
  signal: AbortSignal,
  release: () => void,
  demo = false,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const lines = code.split("\n");
  let pos = 0;
  let abort: () => void;
  function finish() {
    signal.removeEventListener("abort", abort);
    release();
  }
  return new ReadableStream<Uint8Array>({
    start(controller) {
      abort = () => {
        controller.close();
        finish();
      };
      if (signal.aborted) abort();
      else signal.addEventListener("abort", abort, { once: true });
    },
    cancel: finish,
    async pull(controller) {
      if (pos >= lines.length) {
        controller.close();
        finish();
        return;
      }
      const count = lines[pos] === SEARCHING_SENTINEL.trimEnd() ? 1 : 2;
      const batch = lines.slice(pos, pos + count).join("\n");
      pos += count;
      controller.enqueue(encoder.encode(batch + (pos < lines.length ? "\n" : "")));
      if (demo && pos < lines.length) await new Promise((r) => setTimeout(r, 6));
    },
  });
}

export function handleStatusRequest(env: RackApiEnv): Response {
  const hasOpenAI = Boolean(env.OPENAI_API_KEY?.trim());
  const hasThesys = Boolean(env.THESYS_API_KEY?.trim());
  const headers = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
  if (hasOpenAI) {
    const model = env.OPENAI_MODEL?.trim() || OPENAI_BUILD_MODEL;
    return Response.json(
      {
        mode: "gateway",
        provider: "openai",
        model,
        editModel: model,
        reasoningEffort: env.OPENAI_REASONING_EFFORT?.trim() || OPENAI_REASONING_EFFORT,
        serviceTier: env.OPENAI_SERVICE_TIER?.trim() || OPENAI_SERVICE_TIER,
        limits: {
          maxPromptChars: RACK_API_LIMITS.maxPromptChars,
          requestsPerMinute: RACK_API_LIMITS.ipMinuteLimit,
        },
      },
      { headers },
    );
  }
  return Response.json(
    {
      mode: hasThesys ? "gateway" : "demo",
      provider: hasThesys ? "thesys" : "demo",
      model: env.OPENUI_MODEL?.trim() || BUILD_MODEL,
      editModel: EDIT_MODEL,
      limits: {
        maxPromptChars: RACK_API_LIMITS.maxPromptChars,
        requestsPerMinute: RACK_API_LIMITS.ipMinuteLimit,
      },
    },
    { headers },
  );
}

function cancelledRequest() {
  return jsonError(499, "The request was cancelled.", "request_cancelled");
}

export async function handleRackRequest(request: Request, env: RackApiEnv): Promise<Response> {
  if (request.signal.aborted) return cancelledRequest();
  // 1. Cross-site browser abuse guard
  if (!isOriginAllowed(request, env)) {
    return jsonError(403, "Cross-origin requests are not allowed.", "forbidden_origin");
  }

  // 2. Content-Type guard
  const contentType = request.headers.get("content-type");
  if (contentType && !contentType.toLowerCase().includes("application/json")) {
    return jsonError(415, "Content-Type must be application/json.", "unsupported_media_type");
  }

  // 3. Hard body-size guard (blocks oversized payload DoS before JSON.parse)
  const rawBody = await readBoundedTextBody(request, RACK_API_LIMITS.maxBodyBytes).catch(
    () => null,
  );
  if (request.signal.aborted) return cancelledRequest();
  if (!rawBody) return jsonError(400, "Could not read the request body.", "invalid_body");
  if (!rawBody.ok) {
    return jsonError(
      413,
      `Request payload exceeds ${Math.round(RACK_API_LIMITS.maxBodyBytes / 1024)} KB limit.`,
      "payload_too_large",
    );
  }

  // 4. Multi-layer rate limiting (Cloudflare edge bindings + in-isolate burst/minute/hour/global)
  const clientIp = extractClientIp(request);
  const rateCheck = await checkRateLimits(clientIp, env, Date.now());
  if (!rateCheck.allowed) {
    return jsonError(
      429,
      rateCheck.reason ?? "Too many requests — please wait and try again.",
      "rate_limited",
      { retryAfterSec: rateCheck.retryAfterSec },
      {
        "Retry-After": String(rateCheck.retryAfterSec),
        "X-RateLimit-Limit": String(rateCheck.limit),
        "X-RateLimit-Remaining": "0",
      },
    );
  }

  // 5. Parse and strictly validate fields
  let parsedJson: unknown;
  try {
    parsedJson = rawBody.text.trim() ? JSON.parse(rawBody.text) : {};
  } catch {
    return jsonError(400, "Invalid JSON payload.", "invalid_json");
  }
  if (!parsedJson || typeof parsedJson !== "object" || Array.isArray(parsedJson)) {
    return jsonError(400, "Request body must be a JSON object.", "invalid_body");
  }
  const rawReq = parsedJson as Record<string, unknown>;

  if (typeof rawReq.prompt !== "string") {
    return jsonError(400, "Missing prompt", "invalid_prompt");
  }
  const prompt = sanitizeControlChars(rawReq.prompt, false).trim();
  if (!prompt) {
    return jsonError(400, "Missing prompt", "invalid_prompt");
  }
  if (prompt.length > RACK_API_LIMITS.maxPromptChars) {
    return jsonError(
      400,
      `Prompt must be ${RACK_API_LIMITS.maxPromptChars} characters or fewer.`,
      "prompt_too_long",
    );
  }

  let currentProgram: string | null = null;
  if (rawReq.currentProgram !== undefined && rawReq.currentProgram !== null) {
    if (typeof rawReq.currentProgram !== "string") {
      return jsonError(400, "currentProgram must be a string.", "invalid_program");
    }
    const cleanProgram = sanitizeControlChars(rawReq.currentProgram, true);
    if (cleanProgram.length > RACK_API_LIMITS.maxProgramChars) {
      return jsonError(
        400,
        `Active rack program exceeds ${RACK_API_LIMITS.maxProgramChars} character limit.`,
        "program_too_large",
      );
    }
    currentProgram = cleanProgram;
  }

  let clipContext: string | undefined;
  if (typeof rawReq.clipContext === "string") {
    clipContext = sanitizeControlChars(rawReq.clipContext, false)
      .trim()
      .slice(0, RACK_API_LIMITS.maxClipContextChars);
  }

  let mode: RackApiRequest["mode"];
  if (rawReq.mode !== undefined) {
    if (typeof rawReq.mode !== "string" || !VALID_MODES.has(rawReq.mode)) {
      return jsonError(400, "Invalid mode.", "invalid_mode");
    }
    mode = rawReq.mode as RackApiRequest["mode"];
  }

  const performance = GROOVE_PERFORMANCES.find((value) => value === rawReq.performance);
  if (rawReq.performance !== undefined && !performance) {
    return jsonError(400, "Invalid performance.", "invalid_performance");
  }
  let editId: EditPatchId | undefined;
  if (rawReq.editId !== undefined) {
    if (typeof rawReq.editId !== "string" || !VALID_EDIT_IDS.has(rawReq.editId as EditPatchId)) {
      return jsonError(400, "Invalid editId.", "invalid_edit_id");
    }
    editId = rawReq.editId as EditPatchId;
  }

  const requested = editId
    ? "edit"
    : !mode || mode === "auto"
      ? classifyPromptMode(prompt, currentProgram)
      : mode;
  const resolvedMode = requested === "edit" && !currentProgram?.trim() ? "build" : requested;
  const isEdit = resolvedMode !== "build";
  if (
    isEdit &&
    (!currentProgram ||
      !validateProgram(currentProgram, { requireMusic: resolvedMode === "arrange" }).ok)
  ) {
    return jsonError(
      400,
      resolvedMode === "arrange"
        ? "Choose a playable score before arranging."
        : "Open a complete rack before editing.",
      "invalid_program",
    );
  }

  // 6. Concurrency limit (max 2 active streams/IP, max 25 global)
  const releaseSlot = acquireConcurrencySlot(clientIp);
  if (!releaseSlot) {
    return jsonError(
      429,
      "Another rack is already compiling — wait for it to finish before starting another.",
      "concurrency_limited",
      { retryAfterSec: 5 },
      { "Retry-After": "5" },
    );
  }

  const body: RackApiRequest = {
    prompt,
    currentProgram,
    clipContext,
    mode: resolvedMode,
    editId,
    performance,
  };
  let streamHandedOff = false;

  try {
    const catalog = !isEdit && !!findSong(prompt);
    const search = !isEdit && !catalog && shouldSearch(prompt);
    const requireMusic = !isEdit && (catalog || search || isMusicPrompt(prompt));
    // A request for an existing section must resolve against the active score.
    const localOnly = catalog || (resolvedMode === "arrange" && wantsPassage(prompt));
    const openaiKey = !localOnly && env.OPENAI_API_KEY?.trim();
    const thesysKey = !localOnly && env.THESYS_API_KEY?.trim();
    const messages =
      openaiKey || thesysKey ? buildMessages(body, prompt, resolvedMode, search, requireMusic) : [];
    let gatewayFailureReason: "quota" | "gateway-error" | undefined;
    const validate = (program: string) =>
      resolvedMode === "build"
        ? validateProgram(program, { requireMusic })
        : validateProgramPatch(currentProgram ?? "", program, resolvedMode, prompt);

    const attempts: Array<{
      provider: "openai" | "thesys";
      url: string;
      apiKey: string;
      model: string;
      body: Record<string, unknown>;
      timeoutMs: number;
    }> = [];

    if (openaiKey) {
      const effort = env.OPENAI_REASONING_EFFORT?.trim() || OPENAI_REASONING_EFFORT;
      const tier = env.OPENAI_SERVICE_TIER?.trim() || OPENAI_SERVICE_TIER;
      const enableWebSearch = search;
      for (const model of getOpenAIModelCandidates(env.OPENAI_MODEL)) {
        attempts.push({
          provider: "openai",
          url: OPENAI_URL,
          apiKey: openaiKey,
          model,
          body: buildOpenAIRequestBody(
            model,
            messages,
            effort,
            tier,
            enableWebSearch,
            resolvedMode === "edit"
              ? RACK_API_LIMITS.maxOpenAIEditTokens
              : RACK_API_LIMITS.maxOpenAIBuildTokens,
          ),
          timeoutMs:
            resolvedMode === "edit"
              ? RACK_API_LIMITS.openaiEditTimeoutMs
              : RACK_API_LIMITS.openaiBuildTimeoutMs,
        });
      }
    }

    if (thesysKey) {
      for (const model of getModelCandidates(env.OPENUI_MODEL, isEdit)) {
        attempts.push({
          provider: "thesys",
          url: GATEWAY_URL,
          apiKey: thesysKey,
          model,
          body: buildGatewayRequestBody(
            model,
            messages,
            resolvedMode === "edit"
              ? RACK_API_LIMITS.maxGatewayEditTokens
              : RACK_API_LIMITS.maxGatewayBuildTokens,
          ),
          timeoutMs: RACK_API_LIMITS.gatewayTimeoutMs,
        });
      }
    }

    const headers = {
      "X-RateLimit-Limit": String(rateCheck.limit),
      "X-RateLimit-Remaining": String(rateCheck.remaining),
      "X-Content-Type-Options": "nosniff",
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Racksmith-Edit": String(isEdit),
      "X-Racksmith-Action": resolvedMode,
    };
    const failedAuthProviders = new Set<string>();
    const deadline = Date.now() + RACK_API_LIMITS.providerBudgetMs;
    for (const attempt of attempts) {
      if (request.signal.aborted) return cancelledRequest();
      if (failedAuthProviders.has(attempt.provider)) continue;
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;

      const { signal, cleanup } = combineAbortSignals(
        request.signal,
        Math.min(remaining, attempt.timeoutMs),
      );
      try {
        const upstream = await fetch(attempt.url, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${attempt.apiKey}`,
            "Content-Type": "application/json",
          },
          signal,
          body: JSON.stringify(attempt.body),
        });
        if (!upstream.ok || !upstream.body) {
          void upstream.body?.cancel().catch(() => {});
          if (upstream.status === 401 || upstream.status === 403)
            failedAuthProviders.add(attempt.provider);
          if (upstream.status === 429) gatewayFailureReason = "quota";
          gatewayFailureReason ??= "gateway-error";
          continue;
        }

        // Sending the first token would lock in the status and provider headers. Buffer
        // only the bounded text so a later failure can still switch to a clean attempt.
        const output = createSseToTextStream(upstream.body, RACK_API_LIMITS.maxStreamOutputBytes, {
          strict: true,
          signal,
        });
        const raw = await new Response(output).text();
        if (request.signal.aborted) return cancelledRequest();
        const program = raw.startsWith(SEARCHING_SENTINEL)
          ? raw.slice(SEARCHING_SENTINEL.length)
          : raw;
        if (!program.trim() || !validate(program).ok) {
          gatewayFailureReason ??= "gateway-error";
          continue;
        }
        const response = new Response(createProgramStream(raw, request.signal, releaseSlot), {
          headers: {
            ...headers,
            "X-Racksmith-Mode": "gateway",
            "X-Racksmith-Provider": attempt.provider,
            "X-Racksmith-Model": attempt.model,
          },
        });
        streamHandedOff = true;
        return response;
      } catch (err) {
        if (request.signal.aborted) return cancelledRequest();
        if (err instanceof Error && /free-model|429|rate.?limit|quota|credit/i.test(err.message))
          gatewayFailureReason = "quota";
        gatewayFailureReason ??= "gateway-error";
      } finally {
        cleanup();
      }
    }

    if (request.signal.aborted) return cancelledRequest();
    const resolved = resolveDemoOpenUIResponse({
      prompt,
      currentProgram,
      mode: resolvedMode,
      editId,
      performance,
    });
    const fallbackHeaders: Record<string, string> = { ...headers, "X-Racksmith-Mode": "demo" };
    if (gatewayFailureReason) fallbackHeaders["X-Racksmith-Fallback"] = gatewayFailureReason;
    if (resolved.kind) fallbackHeaders["X-Racksmith-Kind"] = resolved.kind;
    else if (catalog) fallbackHeaders["X-Racksmith-Kind"] = "catalog";
    if (resolved.unavailable || resolved.isEdit !== isEdit || !validate(resolved.code).ok) {
      const reason =
        resolved.unavailable ||
        (resolvedMode === "arrange"
          ? "Could not apply that change without changing the rack. Try a specific tempo, instrument or section."
          : "No complete matching arrangement is available. Try another request or import a MIDI reference.");
      return new Response(reason, { status: 422, headers: fallbackHeaders });
    }
    const response = new Response(
      createProgramStream(resolved.code, request.signal, releaseSlot, true),
      {
        headers: fallbackHeaders,
      },
    );
    streamHandedOff = true;
    return response;
  } catch {
    return jsonError(500, "Rack generation failed.", "internal_error");
  } finally {
    if (!streamHandedOff) releaseSlot();
  }
}
