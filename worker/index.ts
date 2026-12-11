import { handleRackRequest, handleStatusRequest, type RackApiEnv } from "../src/server/rackApi";

interface WorkerEnv extends RackApiEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const { pathname } = new URL(request.url);

    if (pathname === "/api/rack/status" && request.method === "GET") {
      return handleStatusRequest(env);
    }
    if ((pathname === "/api/rack" || pathname === "/api/rack/") && request.method === "POST") {
      return handleRackRequest(request, env);
    }
    return env.ASSETS.fetch(request);
  },
};
