import wasm from "@resvg/resvg-wasm/index_bg.wasm";
import { createWorkerFetchHandler } from "../src/server/workerRouter";

export default {
  fetch: createWorkerFetchHandler(wasm),
};
