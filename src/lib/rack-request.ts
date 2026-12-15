import { mergeStatements } from "@openuidev/lang-core";
import type { GroovePerformance } from "../audio/grooveConstants";
import { wantsPassage } from "../audio/passage";
import { findSong } from "../audio/songCatalog";
import { isMusicPrompt, type PromptMode, shouldSearch } from "./prompt-mode";
import {
  type EditPatchId,
  extractPatchedStateLiterals,
  resolveDemoOpenUIResponse,
} from "./rack-presets";
import { MAX_PROGRAM_CHARS, validateProgram, validateProgramPatch } from "./validateProgram";

export type RackRequest = {
  prompt: string;
  mode: PromptMode;
  currentProgram: string;
  performance?: GroovePerformance;
  liveState: Record<string, unknown>;
  signal: AbortSignal;
  editId?: EditPatchId;
  patch?: string;
  clipContext?: string;
  onProgress?: (phase: "searching" | "streaming", snippet: string) => void;
};
function applyLiveState(program: string, liveState: RackRequest["liveState"]) {
  const defaults = extractPatchedStateLiterals(program);
  const assignments = Object.entries(liveState)
    .filter(
      ([k, v]) =>
        Object.hasOwn(defaults, k) &&
        (typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v))) &&
        v !== defaults[k],
    )
    .map(([k, v]) => `${k} = ${String(v)}`);
  return assignments.length ? mergeStatements(program, assignments.join("\n")) : program;
}

async function receive(res: Response, { signal, onProgress }: RackRequest) {
  if (!res.ok) {
    const body = await res.text();
    let message =
      res.status === 429
        ? "Too many requests. Please wait a moment."
        : "The request failed. Your take is unchanged.";
    try {
      const parsed = JSON.parse(body);
      if (typeof parsed.error === "string") message = parsed.error;
    } catch {
      if (res.status === 422 && body.length < 300) message = body;
    }
    throw new Error(message);
  }
  if (!res.body) throw new Error("Empty response. Your take is unchanged.");
  const reader = res.body.getReader(),
    decoder = new TextDecoder();
  let text = "";
  const clean = () => text.replace(/^\/\/ @racksmith:[^\n]*\n?/gm, "").trim();
  try {
    while (true) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      text += decoder.decode(value, { stream: true });
      if (text.length > MAX_PROGRAM_CHARS + 1024)
        throw Error("Rack response too long. Kept the previous take.");
      const snippet = clean();
      onProgress?.(snippet ? "streaming" : "searching", snippet);
    }
    text += decoder.decode();
    return clean();
  } finally {
    await reader.cancel().catch(() => {});
  }
}

/** Keep in-progress text in the inspector. No node, control, history or source changes until validation. */
export async function requestRack(opts: RackRequest) {
  const { prompt, mode, liveState, signal, editId, performance } = opts;
  signal.throwIfAborted();
  const isEdit = mode !== "build";
  const currentProgram = isEdit ? applyLiveState(opts.currentProgram, liveState) : "";
  const request = {
    prompt,
    mode,
    performance,
    currentProgram: currentProgram || null,
    editId,
    clipContext: isEdit ? opts.clipContext : undefined,
  };
  let code = opts.patch ?? "";
  let kind = "patch",
    model: string | null = null,
    fallback: string | null = null;
  let gateway = false;
  if (!code) {
    const local = resolveDemoOpenUIResponse(request);
    const fast =
      !!editId ||
      (mode === "build" && !!findSong(prompt)) ||
      (mode === "arrange" && (!!local.code || wantsPassage(prompt))) ||
      (mode === "edit" && local.kind === "patch") ||
      (mode === "edit" &&
        /\b(bypass|unbypass|remove|disable|enable|turn off|take out|without)\b/i.test(prompt));
    let res: Response | undefined;
    if (!fast) {
      try {
        res = await fetch("/api/rack", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal,
          body: JSON.stringify(request),
        });
      } catch {
        signal.throwIfAborted();
      }
    }
    if (res && res.status < 500) {
      code = await receive(res, opts);
      model = res.headers.get("X-Racksmith-Model");
      gateway = res.headers.get("X-Racksmith-Mode") === "gateway";
      kind = res.headers.get("X-Racksmith-Kind") ?? (gateway ? "generated" : "rack");
      fallback = res.headers.get("X-Racksmith-Fallback");
    } else {
      if (local.unavailable) throw Error(local.unavailable);
      code = local.code;
      kind = local.kind ?? (isEdit ? "patch" : "rack");
      if (!fast) fallback = "offline";
    }
  }
  signal.throwIfAborted();
  if (!code.trim()) throw new Error("No playable result. Kept the current take.");
  const result = isEdit
    ? validateProgramPatch(currentProgram, code, mode, prompt)
    : validateProgram(code, { requireMusic: isMusicPrompt(prompt) || shouldSearch(prompt) });
  if (!result.ok) throw new Error(result.error ?? "Invalid rack. Kept the current take.");
  const program = isEdit ? mergeStatements(currentProgram, code) : code;
  const changes = isEdit ? extractPatchedStateLiterals(code) : {};
  const state = isEdit ? { ...liveState, ...changes } : undefined;
  return { program, code, isEdit, kind, model, gateway, fallback, state, changes };
}
