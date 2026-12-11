import { generateSystemPrompt } from "@openuidev/lang-core";
import { promptOptions } from "../lib/prompt-options";
import {
  CLEAN_SCRATCH_PROGRAM,
  type EditPatchId,
  resolveDemoOpenUIResponse,
} from "../lib/rack-presets";
import { getRackLibrarySpec } from "../lib/rack-schema";

export interface RackApiEnv {
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  OPENAI_REASONING_EFFORT?: string;
  OPENAI_SERVICE_TIER?: string;
  THESYS_API_KEY?: string;
  OPENUI_MODEL?: string;
}

export interface RackApiRequest {
  prompt?: string;
  currentProgram?: string | null;
  clipContext?: string;
  mode?: "build" | "edit" | "auto";
  editId?: EditPatchId;
}

export const OPENAI_BUILD_MODEL = "gpt-6.2-sol";
export const OPENAI_FALLBACK_MODEL = "gpt-6.1-sol";
export const OPENAI_REASONING_EFFORT = "medium";
export const OPENAI_SERVICE_TIER = "fast";

export const BUILD_MODEL = "google/gemini-4-neon-free";
export const EDIT_MODEL = "google/gemini-4-hydrogen-free";
export const FALLBACK_MODEL = "google/gemini-3.6-flash-free";

const OPENAI_URL = "https://api.openai.com/v1/chat/completions";
const GATEWAY_URL = "https://api.thesys.dev/v1/chat/completions";

const EDIT_LEAD_RE =
  /^(\+|add\b|fix\b|remove\b|cut\b|boost\b|more\b|less\b|tame\b(?!\s+impala)|make it\b|patch\b|splice\b|strip\b|de-ess\b|de-mud\b|demud\b)/i;

const NEW_WORLD_OR_MUSIC_RE =
  /\b(music|beat|song|track|soundtrack|theme|groove|jam|loop|cover|remix|version|ballad|rhapsody|california|piano|synth[- ]?pop|rock|pop|classical|minute|extended|full|overcooked|chiptune|8-bit|8bit|bossa|synthwave|lo-fi|lofi|jazz|funk|disco|nu-disco|tame impala|parcels|scenic|mesmerised|mesmerized|daft punk|khruangbin|mac demarco|men i trust|psych|psychedelic|indie|dream[- ]?pop|shoegaze|chillwave|french touch|vibe|sound like|inspired by|apollo|capsule|astronaut|spacesuit|helmet|drive[- ]?thru|intercom|through a wall|next room|underwater|submarine|hydrophone|haunted|cathedral)\b/i;

/** Classifies whether a user prompt should edit the current rack mid-loop or compile a fresh rack. */
export function classifyPromptMode(
  prompt: string,
  currentProgram?: string | null,
): "build" | "edit" {
  const trimmed = prompt.trim();
  const base = (currentProgram ?? "").trim();
  if (!base || base === CLEAN_SCRATCH_PROGRAM) return "build";
  if (EDIT_LEAD_RE.test(trimmed)) return "edit";
  if (NEW_WORLD_OR_MUSIC_RE.test(trimmed)) return "build";
  return "edit";
}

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

/** Builds an OpenAI Chat Completions request body using gpt-6.2-sol + medium reasoning + fast service tier. */
export function buildOpenAIRequestBody(
  model: string,
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
  reasoningEffort: string = OPENAI_REASONING_EFFORT,
  serviceTier: string = OPENAI_SERVICE_TIER,
): Record<string, unknown> {
  return {
    model,
    messages,
    stream: true,
    reasoning_effort: reasoningEffort,
    service_tier: serviceTier,
  };
}

/** Builds the OpenUI Gateway request body with fast reasoning_effort on ALL Gemini 4 models. */
export function buildGatewayRequestBody(
  model: string,
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model,
    messages,
    stream: true,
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
  isEdit: boolean,
): Array<{ role: "system" | "user" | "assistant"; content: string }> {
  const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    { role: "system", content: getSystemPrompt() },
  ];

  if (isEdit && body.currentProgram) {
    messages.push(
      {
        role: "user",
        content: `Current audio clip context: ${body.clipContext || "User audio"}. Active rack:`,
      },
      { role: "assistant", content: body.currentProgram },
      {
        role: "user",
        content: `EDIT MODE PATCH ONLY: Modify the live rack for this request without removing untouched modules (and preserve any existing Groove 6th argument on root if present): ${prompt}`,
      },
    );
  } else {
    messages.push({
      role: "user",
      content: `NEW RACK FROM SCRATCH (ignore any previous rack or clip!).
User request: "${prompt}"
- If the user asks for music, a beat, a soundtrack, a song, a genre, or a game vibe (e.g. "overcooked music", "lo-fi beat", "jazz cafe", "8-bit boss", "funk groove", "synthwave"), compose a brand-new original Groove(...) passed as the 6th argument of Rack(...) with a catchy melody, bassline, chords, BPM, instrument, and drumStyle, PLUS matching 500-series DSP modules.
- Only omit Groove if the user wants an audio effect, restoration, or voice/mic filter applied to the active audio clip (${body.clipContext || "active studio audio"}).`,
    });
  }
  return messages;
}

/** Transforms an OpenAI-compatible SSE stream into raw OpenUI Lang text, surfacing Gateway error chunks. */
export function createSseToTextStream(
  upstreamBody: ReadableStream<Uint8Array>,
): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = "";

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const reader = upstreamBody.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          let newlineIdx = buffer.indexOf("\n");
          while (newlineIdx !== -1) {
            const rawLine = buffer.slice(0, newlineIdx).trim();
            buffer = buffer.slice(newlineIdx + 1);
            newlineIdx = buffer.indexOf("\n");

            if (!rawLine.startsWith("data:")) continue;
            const payload = rawLine.slice(5).trim();
            if (!payload || payload === "[DONE]") continue;
            try {
              const parsed = JSON.parse(payload) as {
                error?: { message?: string; type?: string; code?: number };
                choices?: Array<{ delta?: { content?: string } }>;
              };
              if (parsed.error) {
                throw new Error(
                  parsed.error.message || parsed.error.type || "OpenUI Gateway error",
                );
              }
              const delta = parsed.choices?.[0]?.delta?.content;
              if (delta) controller.enqueue(encoder.encode(delta));
            } catch (err) {
              if (err instanceof SyntaxError) continue;
              throw err;
            }
          }
        }
        controller.close();
      } catch (err) {
        controller.error(err);
      } finally {
        reader.releaseLock();
      }
    },
  });
}

function createDemoTextStream(code: string): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const lines = code.split("\n");
      for (let i = 0; i < lines.length; i++) {
        const line = i === lines.length - 1 ? (lines[i] ?? "") : `${lines[i] ?? ""}\n`;
        for (let pos = 0; pos < line.length; pos += 32) {
          controller.enqueue(encoder.encode(line.slice(pos, pos + 32)));
          await new Promise((r) => setTimeout(r, 12));
        }
      }
      controller.close();
    },
  });
}

export function handleStatusRequest(env: RackApiEnv): Response {
  const hasOpenAI = Boolean(env.OPENAI_API_KEY?.trim());
  const hasThesys = Boolean(env.THESYS_API_KEY?.trim());
  if (hasOpenAI) {
    const model = env.OPENAI_MODEL?.trim() || OPENAI_BUILD_MODEL;
    return Response.json({
      mode: "gateway",
      provider: "openai",
      model,
      editModel: model,
      reasoningEffort: env.OPENAI_REASONING_EFFORT?.trim() || OPENAI_REASONING_EFFORT,
      serviceTier: env.OPENAI_SERVICE_TIER?.trim() || OPENAI_SERVICE_TIER,
    });
  }
  return Response.json({
    mode: hasThesys ? "gateway" : "demo",
    provider: hasThesys ? "thesys" : "demo",
    model: env.OPENUI_MODEL?.trim() || BUILD_MODEL,
    editModel: EDIT_MODEL,
  });
}

/**
 * Verifies the SSE stream emits at least one non-empty text chunk BEFORE committing HTTP 200.
 * OpenUI Gateway sends 429/quota errors as SSE events inside an HTTP 200 response; peeking the
 * first chunk lets handleRackRequest cleanly fail over to backup models or local fallback.
 */
async function openVerifiedTextStream(
  upstreamBody: ReadableStream<Uint8Array>,
): Promise<ReadableStream<Uint8Array>> {
  const textStream = createSseToTextStream(upstreamBody);
  const reader = textStream.getReader();
  try {
    let firstChunk: Uint8Array | null = null;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        firstChunk = value;
        break;
      }
    }
    if (!firstChunk) {
      reader.releaseLock();
      throw new Error("Upstream model returned an empty stream");
    }
    const seed = firstChunk;
    return new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(seed);
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value && value.byteLength > 0) controller.enqueue(value);
          }
          controller.close();
        } catch (err) {
          controller.error(err);
        } finally {
          reader.releaseLock();
        }
      },
      cancel() {
        return reader.cancel();
      },
    });
  } catch (err) {
    await reader.cancel().catch(() => {});
    throw err;
  }
}

export async function handleRackRequest(request: Request, env: RackApiEnv): Promise<Response> {
  try {
    const body = (await request.json().catch(() => ({}))) as RackApiRequest;
    const prompt = (body.prompt ?? "").trim();
    if (!prompt) {
      return Response.json({ error: "Missing prompt" }, { status: 400 });
    }

    const hasExisting = Boolean(body.currentProgram?.trim());
    const resolvedMode =
      body.mode === "build"
        ? "build"
        : body.mode === "edit" || body.editId
          ? hasExisting
            ? "edit"
            : "build"
          : classifyPromptMode(prompt, body.currentProgram);
    const isEdit = resolvedMode === "edit" && hasExisting;

    const openaiKey = env.OPENAI_API_KEY?.trim();
    const thesysKey = env.THESYS_API_KEY?.trim();
    const messages = buildMessages(body, prompt, isEdit);
    let gatewayFailureReason: string | null = null;

    const attempts: Array<{
      provider: "openai" | "thesys";
      url: string;
      apiKey: string;
      model: string;
      body: Record<string, unknown>;
    }> = [];

    if (openaiKey) {
      const effort = env.OPENAI_REASONING_EFFORT?.trim() || OPENAI_REASONING_EFFORT;
      const tier = env.OPENAI_SERVICE_TIER?.trim() || OPENAI_SERVICE_TIER;
      for (const model of getOpenAIModelCandidates(env.OPENAI_MODEL)) {
        attempts.push({
          provider: "openai",
          url: OPENAI_URL,
          apiKey: openaiKey,
          model,
          body: buildOpenAIRequestBody(model, messages, effort, tier),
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
          body: buildGatewayRequestBody(model, messages),
        });
      }
    }

    for (const attempt of attempts) {
      try {
        const upstream = await fetch(attempt.url, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${attempt.apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(attempt.body),
        });

        if (upstream.ok && upstream.body) {
          const verifiedStream = await openVerifiedTextStream(upstream.body);
          return new Response(verifiedStream, {
            status: 200,
            headers: {
              "Content-Type": "text/plain; charset=utf-8",
              "Cache-Control": "no-cache",
              "X-Racksmith-Mode": "gateway",
              "X-Racksmith-Provider": attempt.provider,
              "X-Racksmith-Model": attempt.model,
              "X-Racksmith-Edit": isEdit ? "true" : "false",
            },
          });
        }
        gatewayFailureReason = `${attempt.provider} HTTP ${upstream.status}`;
      } catch (err) {
        gatewayFailureReason = err instanceof Error ? err.message : "Gateway unavailable";
        // Try next model/provider in failover chain
      }
    }

    const resolved = resolveDemoOpenUIResponse({
      prompt,
      currentProgram: body.currentProgram,
      mode: resolvedMode,
      editId: body.editId,
    });

    const fallbackHeaders: Record<string, string> = {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-cache",
      "X-Racksmith-Mode": "demo",
      "X-Racksmith-Edit": resolved.isEdit ? "true" : "false",
    };
    if (gatewayFailureReason) {
      fallbackHeaders["X-Racksmith-Fallback"] = /free-model|429|limit|quota|credit/i.test(
        gatewayFailureReason,
      )
        ? "quota"
        : "gateway-error";
    }

    return new Response(createDemoTextStream(resolved.code), {
      status: 200,
      headers: fallbackHeaders,
    });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Rack generation failed" },
      { status: 500 },
    );
  }
}
