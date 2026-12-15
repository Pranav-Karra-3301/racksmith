import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createRequire } from "node:module";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";
import {
  handleRackRequest,
  handleStatusRequest,
  RACK_API_LIMITS,
  type RackApiEnv,
} from "./src/server/rackApi";
import { renderCover, sharePage } from "./src/server/sharePreview";

function readProcessRackEnv(): RackApiEnv {
  return {
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    OPENAI_MODEL: process.env.OPENAI_MODEL,
    OPENAI_REASONING_EFFORT: process.env.OPENAI_REASONING_EFFORT,
    OPENAI_SERVICE_TIER: process.env.OPENAI_SERVICE_TIER,
    THESYS_API_KEY: process.env.THESYS_API_KEY,
    OPENUI_MODEL: process.env.OPENUI_MODEL,
    ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
  };
}

class PayloadTooLargeError extends Error {
  constructor() {
    super(`Request payload exceeds ${Math.round(RACK_API_LIMITS.maxBodyBytes / 1024)} KB limit.`);
  }
}

function readRawBody(
  req: IncomingMessage,
  maxBytes = RACK_API_LIMITS.maxBodyBytes,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;
    req.on("data", (chunk: Buffer) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        settled = true;
        reject(new PayloadTooLargeError());
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!settled) {
        settled = true;
        resolve(Buffer.concat(chunks).toString("utf8"));
      }
    });
    req.on("error", (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

async function writeWebResponse(res: ServerResponse, webRes: Response): Promise<void> {
  res.statusCode = webRes.status;
  webRes.headers.forEach((value, key) => {
    res.setHeader(key, value);
  });
  if (!webRes.body) {
    res.end();
    return;
  }
  const reader = webRes.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done || res.writableEnded) break;
      res.write(value);
    }
  } finally {
    reader.releaseLock();
    if (!res.writableEnded) res.end();
  }
}

function sharePreviewPlugin(): Plugin {
  const wasmPath = createRequire(import.meta.url).resolve("@resvg/resvg-wasm/index_bg.wasm");
  function serve(preview: boolean, transform?: (url: string, html: string) => Promise<string>) {
    return async (req: IncomingMessage, res: ServerResponse, next: (error?: unknown) => void) => {
      try {
        const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
        if (url.pathname === "/share" || url.pathname === "/share/") {
          const source = await readFile(preview ? "dist/index.html" : "index.html", "utf8");
          const html = transform ? await transform("/share", source) : source;
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.end(sharePage(html, url));
        } else if (url.pathname === "/api/cover.png") {
          const artDir = preview ? "dist" : "public";
          await writeWebResponse(
            res,
            await renderCover(url, await readFile(wasmPath), (name) =>
              readFile(`${artDir}/art/${name}`),
            ),
          );
        } else next();
      } catch (err) {
        next(err);
      }
    };
  }
  return {
    name: "racksmith-preview",
    configureServer(server) {
      server.middlewares.use(serve(false, server.transformIndexHtml.bind(server)));
    },
    configurePreviewServer(server) {
      server.middlewares.use(serve(true));
    },
  };
}

function racksmithApiPlugin(): Plugin {
  const attach = (middlewares: {
    use: (
      path: string,
      handler: (req: IncomingMessage, res: ServerResponse, next: () => void) => void,
    ) => void;
  }) => {
    middlewares.use("/api/rack/status", (req, res, next) => {
      if (req.method !== "GET") return next();
      void writeWebResponse(res, handleStatusRequest(readProcessRackEnv()));
    });

    middlewares.use("/api/rack", (req, res, next) => {
      if ((req.url && req.url !== "/" && !req.url.startsWith("?")) || req.method !== "POST") {
        return next();
      }
      void (async () => {
        const abortCtrl = new AbortController();
        res.on("close", () => {
          if (!res.writableEnded) abortCtrl.abort();
        });
        try {
          const rawBody = await readRawBody(req);
          const headers = new Headers();
          headers.set(
            "Content-Type",
            typeof req.headers["content-type"] === "string"
              ? req.headers["content-type"]
              : "application/json",
          );
          for (const key of ["origin", "sec-fetch-site", "x-forwarded-for", "cf-connecting-ip"]) {
            const val = req.headers[key];
            if (typeof val === "string") headers.set(key, val);
          }
          if (!headers.has("x-forwarded-for") && req.socket.remoteAddress) {
            headers.set("x-forwarded-for", req.socket.remoteAddress);
          }
          const host = typeof req.headers.host === "string" ? req.headers.host : "localhost";
          const webReq = new Request(`http://${host}/api/rack`, {
            method: "POST",
            headers,
            signal: abortCtrl.signal,
            body: rawBody,
          });
          await writeWebResponse(res, await handleRackRequest(webReq, readProcessRackEnv()));
        } catch (err) {
          if (!res.headersSent) {
            const isTooLarge = err instanceof PayloadTooLargeError;
            res.statusCode = isTooLarge ? 413 : 500;
            res.setHeader("Content-Type", "application/json");
            res.setHeader("Cache-Control", "no-store");
            res.end(
              JSON.stringify({
                error: err instanceof Error ? err.message : "Failed",
                code: isTooLarge ? "payload_too_large" : "internal_error",
              }),
            );
          } else {
            res.end();
          }
        }
      })();
    });
  };

  return {
    name: "racksmith-openui-api",
    configureServer: (server) => attach(server.middlewares),
    configurePreviewServer: (server) => attach(server.middlewares),
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  for (const key of [
    "OPENAI_API_KEY",
    "OPENAI_MODEL",
    "OPENAI_REASONING_EFFORT",
    "OPENAI_SERVICE_TIER",
    "THESYS_API_KEY",
    "OPENUI_MODEL",
  ] as const) {
    if (env[key] && !process.env[key]) process.env[key] = env[key];
  }

  return {
    plugins: [react(), tailwindcss(), sharePreviewPlugin(), racksmithApiPlugin()],
    server: { port: 5173 },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes("/node_modules/react/") || id.includes("/node_modules/react-dom/")) {
              return "vendor-react";
            }
            if (id.includes("/node_modules/@openuidev/") || id.includes("/node_modules/zod/")) {
              return "vendor-openui";
            }
            return undefined;
          },
        },
      },
    },
  };
});
