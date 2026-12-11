import type { IncomingMessage, ServerResponse } from "node:http";
import { generateSystemPrompt } from "@openuidev/lang-core";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import OpenAI from "openai";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { promptOptions } from "./src/lib/prompt-options";
import {
  resolveDemoOpenUIResponse,
  type EditPatchId,
  type PresetRackId,
} from "./src/lib/rack-presets";
import { getRackLibrarySpec } from "./src/lib/rack-spec";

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

function readJsonBody(req: IncomingMessage): Promise<RackApiRequest> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > 256 * 1024) {
        reject(new Error("Request body too large"));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve(text ? (JSON.parse(text) as RackApiRequest) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function racksmithApiPlugin(): Plugin {
  const systemPrompt = generateSystemPrompt({
    library: getRackLibrarySpec(),
    promptOptions,
  });

  const attach = (middlewares: { use: Function }) => {
    middlewares.use(
      "/api/rack/status",
      (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (req.method !== "GET") return next();
        const hasKey = Boolean(process.env.THESYS_API_KEY);
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end(
          JSON.stringify({
            mode: hasKey ? "gateway" : "demo",
            model: process.env.OPENUI_MODEL || BUILD_MODEL,
            editModel: EDIT_MODEL,
          }),
        );
      },
    );

    middlewares.use(
      "/api/rack",
      async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
          if (req.url && req.url !== "/" && !req.url.startsWith("?")) {
            return next();
          }
          if (req.method !== "POST") return next();

          try {
            const body = await readJsonBody(req);
            const prompt = (body.prompt ?? "").trim();
            if (!prompt) {
              res.statusCode = 400;
              res.setHeader("Content-Type", "application/json");
              res.end(JSON.stringify({ error: "Missing prompt" }));
              return;
            }

            const hasExisting = Boolean(
              body.currentProgram && body.currentProgram.trim().length > 0,
            );
            const isEditRequested =
              hasExisting &&
              (body.mode === "edit" || Boolean(body.editId) || prompt.startsWith("+"));

            const apiKey = process.env.THESYS_API_KEY;

            if (apiKey) {
              const gateway = new OpenAI({
                apiKey,
                baseURL: "https://api.thesys.dev/v1",
              });

              const candidates = getModelCandidates(process.env.OPENUI_MODEL, isEditRequested);

              const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
                { role: "system", content: systemPrompt },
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

              for (const model of candidates) {
                try {
                  const stream = await gateway.chat.completions.create({
                    model,
                    ...(model.includes("gemini-4-neon") ? { reasoning_effort: "low" as const } : {}),
                    messages,
                    stream: true,
                  });

                  res.statusCode = 200;
                  res.setHeader("Content-Type", "text/plain; charset=utf-8");
                  res.setHeader("Cache-Control", "no-cache");
                  res.setHeader("X-Racksmith-Mode", "gateway");
                  res.setHeader("X-Racksmith-Model", model);
                  res.setHeader(
                    "X-Racksmith-Edit",
                    isEditRequested ? "true" : "false",
                  );

                  for await (const chunk of stream) {
                    if (res.writableEnded) break;
                    const delta = chunk.choices[0]?.delta?.content;
                    if (delta) res.write(delta);
                  }
                  res.end();
                  return;
                } catch {
                  if (res.headersSent) {
                    res.end();
                    return;
                  }
                  // Try next failover model in the chain
                }
              }
            }

            // Demo Mode: stream real OpenUI Lang token-by-token so <Renderer isStreaming /> animates live
            const resolved = resolveDemoOpenUIResponse({
              prompt,
              currentProgram: body.currentProgram,
              mode: body.mode,
              presetId: body.presetId,
              editId: body.editId,
            });

            res.statusCode = 200;
            res.setHeader("Content-Type", "text/plain; charset=utf-8");
            res.setHeader("Cache-Control", "no-cache");
            res.setHeader("X-Racksmith-Mode", "demo");
            res.setHeader(
              "X-Racksmith-Edit",
              resolved.isEdit ? "true" : "false",
            );

            const lines = resolved.code.split("\n");
            for (let i = 0; i < lines.length; i++) {
              const line = i === lines.length - 1 ? lines[i] : `${lines[i]}\n`;
              // Stream in crisp 20–32 char token bursts for authentic LLM feel
              for (let pos = 0; pos < line.length; pos += 28) {
                if (res.writableEnded) return;
                res.write(line.slice(pos, pos + 28));
                await new Promise((r) => setTimeout(r, 14));
              }
            }
            res.end();
          } catch (err) {
            if (!res.headersSent) {
              res.statusCode = 500;
              res.setHeader("Content-Type", "application/json");
              res.end(
                JSON.stringify({
                  error:
                    err instanceof Error
                      ? err.message
                      : "Rack generation failed",
                }),
              );
            } else {
              res.end();
            }
          }
      },
    );
  };

  return {
    name: "racksmith-openui-api",
    configureServer(server) {
      attach(server.middlewares);
    },
    configurePreviewServer(server) {
      attach(server.middlewares);
    },
  };
}

export default defineConfig(({ mode }) => {
  // Load server-only env vars (.env, .env.local) into process.env without exposing them to browser bundles
  const env = loadEnv(mode, process.cwd(), "");
  if (env.THESYS_API_KEY && !process.env.THESYS_API_KEY) {
    process.env.THESYS_API_KEY = env.THESYS_API_KEY;
  }
  if (env.OPENUI_MODEL && !process.env.OPENUI_MODEL) {
    process.env.OPENUI_MODEL = env.OPENUI_MODEL;
  }

  return {
    plugins: [react(), tailwindcss(), racksmithApiPlugin()],
    server: {
      port: 5173,
    },
  };
});
