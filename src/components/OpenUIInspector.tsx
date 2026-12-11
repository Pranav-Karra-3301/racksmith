import type { OpenUIError, ParseResult } from "@openuidev/react-lang";
import { CheckCircle2, Code2, Sparkles, X } from "lucide-react";
import type React from "react";
import { useEffect, useRef } from "react";

interface OpenUIInspectorProps {
  program: string;
  isStreaming: boolean;
  streamPhase: "idle" | "thinking" | "searching" | "streaming";
  streamElapsedMs: number;
  liveStreamSnippet: string;
  activePromptLabel: string | null;
  activeModel: string;
  streamMode: "gateway" | "demo";
  patchedIds: ReadonlySet<string>;
  patchGeneration: number;
  lastPatchLineCount: number;
  liveNodeCount: number;
  liveState: Record<string, unknown>;
  parseResult: ParseResult | null;
  errors: OpenUIError[];
  onClose: () => void;
}

function formatStateVal(val: unknown): string {
  if (typeof val === "boolean") return val ? "true" : "false";
  if (typeof val === "number") return Number.isInteger(val) ? String(val) : val.toFixed(1);
  return String(val);
}

function splitOpenUIArgTokens(inner: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let inQuotes = false;
  let escaped = false;

  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i] ?? "";
    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (ch === "\\" && inQuotes) {
      current += ch;
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
      continue;
    }
    if (!inQuotes && ch === ",") {
      current += ",";
      if (inner[i + 1] === " ") i += 1;
      tokens.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  if (current.trim().length > 0) tokens.push(current.trim());
  return tokens;
}

function renderArgToken(token: string, key: number) {
  const hasComma = token.endsWith(",");
  const core = hasComma ? token.slice(0, -1) : token;
  const trimmed = core.trim();

  let styled: React.ReactNode;
  if (/^\$[A-Za-z_][\w]*$/.test(trimmed))
    styled = <span className="font-semibold text-cyan-300">{core}</span>;
  else if (/^".*"$/.test(trimmed)) styled = <span className="text-[#d9d0be]">{core}</span>;
  else if (/^-?\d+(?:\.\d+)?$/.test(trimmed) || trimmed === "true" || trimmed === "false") {
    styled = <span className="text-emerald-300">{core}</span>;
  } else styled = <span className="text-[#aeb6c5]">{core}</span>;

  return (
    <span key={key} className="inline">
      {styled}
      {hasComma && (
        <>
          <span className="text-[#696f7d]">, </span>
          <wbr />
        </>
      )}
    </span>
  );
}

function renderHighlightedLine(line: string) {
  const m = line.match(/^(\$?[A-Za-z_][\w]*)(\s*=\s*)(.*)$/);
  if (!m) return <span className="text-[#8e95a3]">{line}</span>;
  const lhs = m[1] ?? "";
  const eq = m[2] ?? "=";
  const rhs = m[3] ?? "";
  const isVar = lhs.startsWith("$");

  const comp = rhs.match(/^([A-Z][A-Za-z0-9_]*)\((.*)\)$/);
  if (comp) {
    return (
      <>
        <span className={isVar ? "text-cyan-300" : "text-[#e5e1d8]"}>{lhs}</span>
        <span className="text-[#6c727f]">{eq}</span>
        <span className="font-semibold text-amber-300">{comp[1]}</span>
        <span className="text-[#788090]">(</span>
        {splitOpenUIArgTokens(comp[2] ?? "").map((tok, i) => renderArgToken(tok, i))}
        <span className="text-[#788090]">)</span>
      </>
    );
  }
  return (
    <>
      <span className={isVar ? "font-semibold text-cyan-300" : "text-[#e5e1d8]"}>{lhs}</span>
      <span className="text-[#6c727f]">{eq}</span>
      <span className="text-emerald-300">{rhs}</span>
    </>
  );
}

export function OpenUIInspector({
  program,
  isStreaming,
  streamPhase,
  streamElapsedMs,
  liveStreamSnippet,
  activePromptLabel,
  activeModel,
  streamMode,
  patchedIds,
  patchGeneration,
  lastPatchLineCount,
  liveNodeCount,
  liveState,
  parseResult,
  errors,
  onClose,
}: OpenUIInspectorProps) {
  const firstPatchedRowRef = useRef<HTMLDivElement | null>(null);
  const liveFeedEndRef = useRef<HTMLDivElement | null>(null);

  const shortModel = activeModel.replace(/^[^/]+\//, "").replace(/-free$/, "");
  const streamLines = liveStreamSnippet
    ? liveStreamSnippet.split("\n").filter((l) => l.trim().length > 0)
    : [];

  useEffect(() => {
    if (isStreaming && streamLines.length > 0) {
      liveFeedEndRef.current?.scrollIntoView({ behavior: "auto", block: "end" });
    }
  }, [isStreaming, streamLines.length]);

  useEffect(() => {
    if (patchGeneration > 0) {
      firstPatchedRowRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [patchGeneration]);

  const lines = program ? program.split("\n") : [];
  const streamEntries = streamLines.slice(-6).map((text, offset) => ({
    id: `stream-${streamLines.length - 6 + offset}`,
    text,
  }));
  const programLines = lines.map((text, offset) => ({
    id: `line-${offset + 1}`,
    lineNo: offset + 1,
    text,
  }));
  const stmtCount = parseResult?.meta.statementCount ?? lines.filter((l) => l.trim()).length;
  const unresolvedCount = parseResult?.meta.unresolved.length ?? 0;
  const orphanCount = parseResult?.meta.orphaned.length ?? 0;

  const stateEntries = Object.entries(liveState)
    .filter(([k]) => k.startsWith("$"))
    .sort(([a], [b]) => {
      const d = (patchedIds.has(a) ? 0 : 1) - (patchedIds.has(b) ? 0 : 1);
      return d !== 0 ? d : a.localeCompare(b);
    });

  let assignedFirstRef = false;

  return (
    <aside className="rack-faceplate fixed inset-0 z-40 flex h-full w-full flex-col overflow-hidden border-l border-[#282d37] md:static md:w-[356px] md:shrink-0">
      <div className="flex h-[42px] shrink-0 items-center justify-between gap-2 border-b border-[#252932] bg-[#161920] px-3">
        <div className="flex min-w-0 items-center gap-2">
          <Code2 className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span className="font-display whitespace-nowrap text-[11.5px] font-bold tracking-[0.08em] text-[#f4f1ea] uppercase">
            OpenUI Compiler
          </span>
          <span
            className={`font-mono-tech shrink-0 rounded border px-1.5 py-[1px] text-[8.5px] font-semibold uppercase ${
              streamMode === "gateway"
                ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-300"
                : "border-amber-500/30 bg-amber-500/10 text-amber-300/90"
            }`}
          >
            {streamMode === "gateway" ? shortModel : "OFFLINE"}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="cursor-pointer rounded p-1 text-[#8f8c85] hover:bg-white/5 hover:text-[#f4f1ea]"
          aria-label="Close OpenUI Compiler Inspector"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Compact single telemetry row */}
      <div className="font-mono-tech flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[#232730] bg-[#111318] px-3 py-1.5 text-[8.5px]">
        <span
          className={`flex items-center gap-1 rounded border px-1.5 py-0.5 font-semibold ${
            errors.length === 0
              ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-300"
              : "border-red-500/40 bg-red-500/15 text-red-300"
          }`}
        >
          <CheckCircle2 className="h-2.5 w-2.5" />
          {errors.length} ERR
        </span>
        <span className="rounded border border-[#2c303a] bg-[#171a20] px-1.5 py-0.5 text-[#c9c5bc]">
          {stmtCount} STMTS · {liveNodeCount} NODES
        </span>
        <span className="rounded border border-[#2c303a] bg-[#171a20] px-1.5 py-0.5 text-[#8c909c]">
          {unresolvedCount} UNRES · {orphanCount} ORPH
        </span>
        {isStreaming && (
          <span className="flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 font-semibold text-amber-300">
            <Sparkles className="h-2.5 w-2.5 animate-pulse" />
            LIVE
          </span>
        )}
      </div>

      {isStreaming && (
        <div className="relative shrink-0 overflow-hidden border-b border-amber-500/40 bg-[#0d1218] px-3 py-2">
          <div className="font-mono-tech mb-1 flex items-center justify-between gap-2 text-[8.5px]">
            <span className="flex shrink-0 items-center gap-1.5 font-semibold text-amber-300 uppercase">
              <span className="h-1.5 w-1.5 animate-ping rounded-full bg-emerald-400" />
              {streamPhase === "searching"
                ? `SEARCHING WEB · ${(streamElapsedMs / 1000).toFixed(1)}s`
                : streamPhase === "thinking"
                  ? `THINKING · ${(streamElapsedMs / 1000).toFixed(1)}s`
                  : `STREAMING · ${streamLines.length} LINES · ${(streamElapsedMs / 1000).toFixed(1)}s`}
            </span>
            <span className="min-w-0 truncate text-[#8d96a6]">
              {activePromptLabel ?? shortModel}
            </span>
          </div>
          <div className="font-mono-tech max-h-[80px] overflow-y-auto rounded border border-[#232a36] bg-[#080b0f] px-2 py-1.5 text-[9.5px] leading-[1.45] text-emerald-200">
            {streamLines.length === 0 ? (
              <span className="text-amber-300/85">
                {streamPhase === "searching"
                  ? `Looking up real BPM, key & chords via web search (${shortModel})`
                  : `Waiting for first token from ${shortModel}`}
                <span className="stream-cursor ml-0.5 inline-block text-emerald-300">▌</span>
              </span>
            ) : (
              <>
                {streamEntries.map((entry) => (
                  <div key={entry.id} className="truncate">
                    <span className="mr-1.5 text-emerald-400">+</span>
                    {entry.text}
                  </div>
                ))}
                <span className="stream-cursor inline-block text-emerald-300">▌</span>
                <div ref={liveFeedEndRef} />
              </>
            )}
          </div>
        </div>
      )}

      {!isStreaming && lastPatchLineCount > 0 && (
        <div className="font-mono-tech flex shrink-0 items-center justify-between border-b border-emerald-500/25 bg-emerald-950/35 px-3 py-1 text-[9px] text-emerald-300">
          <span className="font-semibold uppercase">PATCH DIFF · +{lastPatchLineCount} LINES</span>
          <span className="text-emerald-400/80">
            {streamElapsedMs > 0 ? `${(streamElapsedMs / 1000).toFixed(1)}s` : "mergeStatements()"}
          </span>
        </div>
      )}

      {/* Cleanly padded scrollable $state chips (never slices a row mid-text!) */}
      <div className="shrink-0 border-b border-[#232730] bg-[#14171c] px-3 py-2">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="font-mono-tech text-[9px] font-semibold tracking-[0.12em] text-[#9b9890] uppercase">
            REACTIVE $STATE ({stateEntries.length})
          </span>
          <span className="font-mono-tech text-[8.5px] text-cyan-300/80">2-way</span>
        </div>
        <div className="max-h-[116px] overflow-y-auto pr-1 pb-1.5">
          <div className="flex flex-wrap gap-1.5">
            {stateEntries.length === 0 ? (
              <span className="font-mono-tech text-[10px] text-[#6d6a64]">Awaiting rack AST…</span>
            ) : (
              stateEntries.map(([key, val]) => {
                const isPatched = patchedIds.has(key);
                return (
                  <span
                    key={key}
                    className={`font-mono-tech rounded border px-1.5 py-[2px] text-[9px] leading-snug whitespace-nowrap ${
                      isPatched
                        ? "border-emerald-400/85 bg-emerald-500/22 text-emerald-100"
                        : "border-[#2a2f3a] bg-[#101216] text-[#d9d5cc]"
                    }`}
                  >
                    <span
                      className={isPatched ? "font-semibold text-emerald-200" : "text-cyan-300"}
                    >
                      {key}
                    </span>
                    <span className="text-[#696f7c]">=</span>
                    <span className="font-semibold text-emerald-300">{formatStateVal(val)}</span>
                  </span>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Syntax-highlighted OpenUI Lang Source */}
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-[#0d0f13] p-2.5">
        <div className="font-mono-tech flex flex-col gap-[2px] text-[10px] leading-[1.55]">
          {programLines.map(({ id, lineNo, text }) => {
            const stmtId = text.trim().match(/^(\$?[A-Za-z_][\w]*)\s*=/)?.[1];
            const isPatched = Boolean(stmtId && patchedIds.has(stmtId));
            let attachRef = false;
            if (isPatched && !assignedFirstRef) {
              assignedFirstRef = true;
              attachRef = true;
            }
            return (
              <div
                key={id}
                ref={attachRef ? firstPatchedRowRef : undefined}
                className={`flex items-start gap-1.5 rounded px-1 py-[1.5px] ${
                  isPatched
                    ? "border-l-2 border-emerald-400 bg-emerald-500/12"
                    : "border-l-2 border-transparent"
                }`}
              >
                <span className="w-4 shrink-0 text-right text-[8.5px] text-[#4c525f] select-none">
                  {lineNo}
                </span>
                <span
                  className={`w-2 shrink-0 text-center font-bold select-none ${isPatched ? "text-emerald-400" : "text-transparent"}`}
                >
                  +
                </span>
                <code className="min-w-0 flex-1 whitespace-pre-wrap break-words">
                  {renderHighlightedLine(text)}
                </code>
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
