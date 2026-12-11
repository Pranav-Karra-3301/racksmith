import type { IncomingMessage, ServerResponse } from "node:http";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { handleRackRequest, handleStatusRequest, type RackApiEnv } from "./src/server/rackApi";

function readProcessRackEnv(): RackApiEnv {
  return {
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    OPENAI_MODEL: process.env.OPENAI_MODEL,
    OPENAI_REASONING_EFFORT: process.env.OPENAI_REASONING_EFFORT,
    OPENAI_SERVICE_TIER: process.env.OPENAI_SERVICE_TIER,
    THESYS_API_KEY: process.env.THESYS_API_KEY,
    OPENUI_MODEL: process.env.OPENUI_MODEL,
  };
}

function readRawBody(req: IncomingMessage): Promise<string> {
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
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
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
        try {
          const rawBody = await readRawBody(req);
          const webReq = new Request("http://localhost/api/rack", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: rawBody,
          });
          await writeWebResponse(res, await handleRackRequest(webReq, readProcessRackEnv()));
        } catch (err) {
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ error: err instanceof Error ? err.message : "Failed" }));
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
    plugins: [react(), tailwindcss(), racksmithApiPlugin()],
    server: { port: 5173 },
  };
});
