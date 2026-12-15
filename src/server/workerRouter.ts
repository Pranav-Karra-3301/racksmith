import { coverQuery, parseCover } from "../lib/share-preview";
import {
  extractClientIp,
  handleRackRequest,
  handleStatusRequest,
  type RackApiEnv,
  type RateLimiterBinding,
} from "./rackApi";
import { renderCover, sharePage } from "./sharePreview";

export interface WorkerEnv extends RackApiEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
  COVER_IP_LIMITER?: RateLimiterBinding;
}

export interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

interface EdgeCache {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}

function getEdgeCache(): EdgeCache | null {
  try {
    const cacheStorage = (globalThis as unknown as { caches?: { default?: EdgeCache } }).caches;
    return cacheStorage?.default ?? null;
  } catch {
    return null;
  }
}

export function createWorkerFetchHandler(wasm: Parameters<typeof renderCover>[1]) {
  return async function fetch(
    request: Request,
    env: WorkerEnv,
    ctx?: WorkerExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (request.method === "GET" || request.method === "HEAD") {
      const getAsset = (path: string) => env.ASSETS.fetch(new Request(new URL(path, url.origin)));
      if (pathname === "/share" || pathname === "/share/") {
        const page = await getAsset("/");
        if (!page.ok) return page;
        return new Response(request.method === "HEAD" ? null : sharePage(await page.text(), url), {
          headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" },
        });
      }
      if (pathname === "/api/cover.png") {
        // Canonicalize cache key to only (mix, bpm) so random query params cannot bust cache & DoS Resvg WASM.
        const canonicalKey = new Request(
          `${url.origin}/api/cover.png?${coverQuery(parseCover(url))}`,
          { method: "GET" },
        );
        const edgeCache = getEdgeCache();
        if (edgeCache) {
          const cached = await edgeCache.match(canonicalKey);
          if (cached) {
            return request.method === "HEAD"
              ? new Response(null, { status: cached.status, headers: cached.headers })
              : cached;
          }
        }

        if (env.COVER_IP_LIMITER) {
          const clientIp = extractClientIp(request);
          const outcome = await env.COVER_IP_LIMITER.limit({ key: `cover:${clientIp}` });
          if (!outcome.success) {
            return new Response("Rate limit exceeded", {
              status: 429,
              headers: {
                "Content-Type": "text/plain; charset=utf-8",
                "Retry-After": "60",
                "Cache-Control": "no-store",
              },
            });
          }
        }

        try {
          const response = await renderCover(url, wasm, async (name) => {
            const asset = await getAsset(`/art/${name}`);
            if (!asset.ok) throw new Error(`Missing artwork: ${name}`);
            return new Uint8Array(await asset.arrayBuffer());
          });
          if (edgeCache && response.ok) {
            const cachePut = edgeCache.put(canonicalKey, response.clone()).catch(() => {});
            if (ctx) ctx.waitUntil(cachePut);
          }
          return request.method === "HEAD"
            ? new Response(null, { headers: response.headers })
            : response;
        } catch (error) {
          console.error("Cover rendering failed", error);
          return getAsset("/art/channel-128.jpg");
        }
      }
    }

    if (pathname === "/api/rack/status") {
      if (request.method !== "GET") {
        return new Response("Method Not Allowed", {
          status: 405,
          headers: { Allow: "GET", "Cache-Control": "no-store" },
        });
      }
      return handleStatusRequest(env);
    }
    if (pathname === "/api/rack" || pathname === "/api/rack/") {
      if (request.method !== "POST") {
        return new Response("Method Not Allowed", {
          status: 405,
          headers: { Allow: "POST", "Cache-Control": "no-store" },
        });
      }
      return handleRackRequest(request, env);
    }
    return env.ASSETS.fetch(request);
  };
}
