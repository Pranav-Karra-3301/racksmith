import { generateSystemPrompt } from "@openuidev/lang-core";
import { promptOptions } from "../src/lib/prompt-options";
import {
  resolveDemoOpenUIResponse,
  type EditPatchId,
  type PresetRackId,
} from "../src/lib/rack-presets";
import { getRackLibrarySpec } from "../src/lib/rack-spec";

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  THESYS_API_KEY?: string;
  OPENUI_MODEL?: string;
}

interface RackApiRequest {
  prompt?: string;
  currentProgram?: string | null;
  clipContext?: string;
  mode?: "build" | "edit";
  presetId?: PresetRackId;
  editId?: EditPatchId;
}

const BUILD_MODEL = "google/gemini-4-neon-free";
const EDIT_MODEL = "google/gemini-4-hydrogen-free";
const FALLBACK_MODEL = "google/gemini-3.6-flash-free";

function getModelCandidates(envModel: string | undefined, isEditRequested: boolean): string[] {
  const ordered = isEditRequested
    ? [EDIT_MODEL, FALLBACK_MODEL, BUILD_MODEL]
    : [BUILD_MODEL, EDIT_MODEL, FALLBACK_MODEL];
  if (envModel && envModel.trim()) {
    const custom = envModel.trim();
    return [custom, ...ordered.filter((m) => m !== custom)];
  }
  return ordered;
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

function buildMessages(body: RackApiRequest, prompt: string, isEditRequested: boolean) {
  const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    { role: "system", content: getSystemPrompt() },
  ];

  if (isEditRequested && body.currentProgram) {
    messages.push({
      role: "user",
      content: `Current audio clip context: ${body.clipContext || "User audio"}. Here is the active rack:`,
    });
    messages.push({
      role: "assistant",
      content: body.currentProgram,
    });
    messages.push({
      role: "user",
      content: `EDIT MODE PATCH ONLY: Modify the live rack for this request without removing untouched modules (and preserve any existing Groove 6th argument on root if present): ${prompt}`,
    });
  } else {
    messages.push({
      role: "user",
      content: `NEW RACK FROM SCRATCH (ignore any previous rack or clip!).
User request: "${prompt}"
- If the user is asking for music, a beat, a soundtrack, a song, a genre, or a game vibe (e.g. "overcooked music", "lo-fi beat", "jazz cafe", "8-bit boss", "funk groove", "synthwave"), YOU MUST compose a brand-new original Groove(...) passed as the 6th argument of Rack(...) with a catchy original melody, bassline, chords, BPM, instrument, and drumStyle, PLUS matching 500-series DSP modules!
- Only omit Groove if the user wants an audio effect, restoration, or voice/mic filter applied to the currently loaded audio clip (${body.clipContext || "active studio audio"}).`,
    });
  }

  return messages;
}

/** Transforms an OpenAI-compatible SSE stream into raw streamed OpenUI Lang text tokens. */
function createSseToTextStream(upstreamBody: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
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
                choices?: Array<{ delta?: { content?: string } }>;
              };
              const delta = parsed.choices?.[0]?.delta?.content;
              if (delta) {
                controller.enqueue(encoder.encode(delta));
              }
            } catch {
              // Skip non-JSON SSE heartbeat frames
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
        const line = i === lines.length - 1 ? lines[i] : `${lines[i]}\n`;
        for (let pos = 0; pos < line.length; pos += 32) {
          controller.enqueue(encoder.encode(line.slice(pos, pos + 32)));
          await new Promise((r) => setTimeout(r, 12));
        }
      }
      controller.close();
    },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/rack/status" && request.method === "GET") {
      const hasKey = Boolean(env.THESYS_API_KEY);
      return Response.json({
        mode: hasKey ? "gateway" : "demo",
        model: env.OPENUI_MODEL || BUILD_MODEL,
        editModel: EDIT_MODEL,
      });
    }

    if ((url.pathname === "/api/rack" || url.pathname === "/api/rack/") && request.method === "POST") {
      try {
        const body = (await request.json().catch(() => ({}))) as RackApiRequest;
        const prompt = (body.prompt ?? "").trim();
        if (!prompt) {
          return Response.json({ error: "Missing prompt" }, { status: 400 });
        }

        const hasExisting = Boolean(body.currentProgram && body.currentProgram.trim().length > 0);
        const isEditRequested =
          hasExisting &&
          (body.mode === "edit" || Boolean(body.editId) || prompt.startsWith("+"));

        const apiKey = env.THESYS_API_KEY;
        const candidates = getModelCandidates(env.OPENUI_MODEL, isEditRequested);
        const messages = buildMessages(body, prompt, isEditRequested);

        if (apiKey) {
          for (const model of candidates) {
            try {
              const upstream = await fetch("https://api.thesys.dev/v1/chat/completions", {
                method: "POST",
                headers: {
                  Authorization: `Bearer ${apiKey}`,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({
                  model,
                  ...(model.includes("gemini-4-neon") ? { reasoning_effort: "low" } : {}),
                  messages,
                  stream: true,
                }),
              });

              if (upstream.ok && upstream.body) {
                return new Response(createSseToTextStream(upstream.body), {
                  status: 200,
                  headers: {
                    "Content-Type": "text/plain; charset=utf-8",
                    "Cache-Control": "no-cache",
                    "X-Racksmith-Mode": "gateway",
                    "X-Racksmith-Model": model,
                    "X-Racksmith-Edit": isEditRequested ? "true" : "false",
                  },
                });
              }
            } catch {
              // Try next failover model in the chain
            }
          }
        }

        // Graceful local fallback if no API key configured or upstream error
        const resolved = resolveDemoOpenUIResponse({
          prompt,
          currentProgram: body.currentProgram,
          mode: body.mode,
          presetId: body.presetId,
          editId: body.editId,
        });

        return new Response(createDemoTextStream(resolved.code), {
          status: 200,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "no-cache",
            "X-Racksmith-Mode": "demo",
            "X-Racksmith-Edit": resolved.isEdit ? "true" : "false",
          },
        });
      } catch (err) {
        return Response.json(
          { error: err instanceof Error ? err.message : "Rack generation failed" },
          { status: 500 },
        );
      }
    }

    return env.ASSETS.fetch(request);
  },
};
