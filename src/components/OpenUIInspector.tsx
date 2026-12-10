import type { OpenUIError, ParseResult } from "@openuidev/react-lang";
import { CheckCircle2, Code2, Sparkles, X } from "lucide-react";
import React, { useEffect, useRef } from "react";

interface OpenUIInspectorProps {
  program: string;
  isStreaming: boolean;
  streamPhase: "idle" | "thinking" | "streaming";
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

/**
 * Splits a comma-separated OpenUI argument string cleanly on comma boundaries
 * (respecting quoted strings & bracket depth) so wrapped lines break ONLY on commas,
 * never mid-word and never clipping trailing $variable bindings off the right edge!
 */
function splitOpenUIArgTokens(inner: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let inQuotes = false;
  let escaped = false;
  let bracketDepth = 0;

  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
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
    if (!inQuotes) {
      if (ch === "[" || ch === "(") bracketDepth += 1;
      else if (ch === "]" || ch === ")") bracketDepth = Math.max(0, bracketDepth - 1);

      if (ch === ",") {
        current += ",";
        // Consume optional space after comma
        if (inner[i + 1] === " ") {
          i += 1;
        }
        tokens.push(current.trim());
        current = "";
        continue;
      }
    }
    current += ch;
  }

  if (current.trim().length > 0) {
    tokens.push(current.trim());
  }
  return tokens;
}

function renderArgToken(token: string, key: number) {
  const hasComma = token.endsWith(",");
  const core = hasComma ? token.slice(0, -1) : token;
  const trimmed = core.trim();

  let styled: React.ReactNode;
  if (/^\$[A-Za-z_][\w]*$/.test(trimmed)) {
    styled = <span className="font-semibold text-cyan-300">{core}</span>;
  } else if (/^".*"$/.test(trimmed)) {
    styled = <span className="text-[#d9d0be]">{core}</span>;
  } else if (/^-?\d+(?:\.\d+)?$/.test(trimmed) || trimmed === "true" || trimmed === "false") {
    styled = <span className="text-emerald-300">{core}</span>;
  } else {
    styled = <span className="text-[#aeb6c5]">{core}</span>;
  }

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
  const assignMatch = line.match(/^(\$?[A-Za-z_][\w]*)(\s*=\s*)(.*)$/);
  if (!assignMatch) {
    return <span className="text-[#8e95a3]">{line}</span>;
  }

  const [, lhs, eq, rhs] = assignMatch;
  const isVar = lhs.startsWith("$");

  const compMatch = rhs.match(/^([A-Z][A-Za-z0-9_]*)\((.*)\)$/);
  if (compMatch) {
    const [, compName, innerArgs] = compMatch;
    const tokens = splitOpenUIArgTokens(innerArgs);
    return (
      <>
        <span className={isVar ? "text-cyan-300" : "text-[#e5e1d8]"}>{lhs}</span>
        <span className="text-[#6c727f]">{eq}</span>
        <span className="font-semibold text-amber-300">{compName}</span>
        <span className="text-[#788090]">(</span>
        {tokens.map((tok, i) => renderArgToken(tok, i))}
        <span className="text-[#788090]">)</span>
      </>
    );
  }

  // Partial streaming line (component call still opening)
  const partialComp = rhs.match(/^([A-Z][A-Za-z0-9_]*)(\(.*)$/);
  if (partialComp) {
    const [, compName, rest] = partialComp;
    return (
      <>
        <span className={isVar ? "text-cyan-300" : "text-[#e5e1d8]"}>{lhs}</span>
        <span className="text-[#6c727f]">{eq}</span>
        <span className="font-semibold text-amber-300">{compName}</span>
        <span className="text-[#a8b0bf]">{rest}</span>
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
    if (isStreaming && liveFeedEndRef.current) {
      liveFeedEndRef.current.scrollIntoView({ behavior: "auto", block: "end" });
    }
  }, [isStreaming, liveStreamSnippet]);

  const lines = program ? program.split("\n") : [];
  const statementCount = parseResult?.meta.statementCount ?? lines.filter((l) => l.trim()).length;
  const unresolvedCount = parseResult?.meta.unresolved.length ?? 0;
  const orphanCount = parseResult?.meta.orphaned.length ?? 0;
  const errorCount = errors.length;

  // Sort newly patched $variables FIRST so they are ALWAYS immediately visible!
  const stateEntries = Object.entries(liveState)
    .filter(([k]) => k.startsWith("$"))
    .sort(([a], [b]) => {
      const aPatched = patchedIds.has(a) ? 0 : 1;
      const bPatched = patchedIds.has(b) ? 0 : 1;
      if (aPatched !== bPatched) return aPatched - bPatched;
      return a.localeCompare(b);
    });

  // Auto-scroll smoothly straight to newly merged statements on every live patch!
  useEffect(() => {
    if (patchGeneration === 0) return;
    if (firstPatchedRowRef.current) {
      firstPatchedRowRef.current.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }
  }, [patchGeneration, program]);

  let assignedFirstRef = false;

  return (
    <aside className="rack-faceplate flex h-full w-[364px] shrink-0 flex-col overflow-hidden border-l border-[#282d37]">
      {/* Inspector Header */}
      <div className="flex h-[38px] shrink-0 items-center justify-between gap-2 border-b border-[#252932] bg-[#161920] px-3">
        <div className="flex min-w-0 items-center gap-2">
          <Code2 className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span className="font-display whitespace-nowrap text-[11.5px] font-bold tracking-[0.08em] text-[#f4f1ea] uppercase">
            OpenUI Compiler
          </span>
          <span
            className={`font-mono-tech shrink-0 rounded border px-1.5 py-[1px] text-[8.5px] font-semibold tracking-wider uppercase ${
              streamMode === "gateway"
                ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-300"
                : "border-amber-500/30 bg-amber-500/10 text-amber-300/90"
            }`}
            title={`Active OpenUI Gateway model: ${activeModel}`}
          >
            {streamMode === "gateway" ? shortModel : "LIVE AST"}
          </span>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="cursor-pointer rounded p-1 text-[#8f8c85] transition-colors hover:bg-white/5 hover:text-[#f4f1ea]"
          aria-label="Close OpenUI Compiler Inspector"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Separate AST Statements vs Live WebAudio DSP Nodes Telemetry Strip */}
      <div className="font-mono-tech flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[#232730] bg-[#111318] px-3 py-1.5 text-[8.5px]">
        <span
          className={`flex items-center gap-1 rounded border px-1.5 py-0.5 font-semibold ${
            errorCount === 0
              ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-300"
              : "border-red-500/40 bg-red-500/15 text-red-300"
          }`}
        >
          <CheckCircle2 className="h-2.5 w-2.5" />
          {errorCount} ERR
        </span>
        <span className="rounded border border-[#2c303a] bg-[#171a20] px-1.5 py-0.5 text-[#c9c5bc]">
          AST: {statementCount} STMTS
        </span>
        <span className="rounded border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 text-cyan-200">
          DSP: {liveNodeCount} LIVE NODES
        </span>
        <span className="rounded border border-[#2c303a] bg-[#171a20] px-1.5 py-0.5 text-[#8c909c]">
          {unresolvedCount} UNRES · {orphanCount} ORPH
        </span>
        {isStreaming && (
          <span className="flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 font-semibold text-amber-300">
            <Sparkles className="h-2.5 w-2.5 animate-pulse" />
            STREAM
          </span>
        )}
      </div>

      {/* Live Incoming Token Stream Feed — visibly shows tokens & lines mutating in real time! */}
      {isStreaming && (
        <div className="relative shrink-0 overflow-hidden border-b border-amber-500/40 bg-[#0d1218] px-3 py-2">
          <div
            aria-hidden="true"
            className="prompt-scan-bar pointer-events-none absolute top-0 left-0 h-[2px] w-2/5 bg-gradient-to-r from-transparent via-amber-400 to-emerald-400"
          />
          <div className="font-mono-tech mb-1 flex items-center justify-between gap-2 text-[8.5px]">
            <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap font-semibold tracking-wider text-amber-300 uppercase">
              <span className="h-1.5 w-1.5 shrink-0 animate-ping rounded-full bg-emerald-400" />
              {streamPhase === "thinking"
                ? `GATEWAY THINKING · ${(streamElapsedMs / 1000).toFixed(1)}s`
                : `STREAMING LIVE · ${streamLines.length} LINES · ${(streamElapsedMs / 1000).toFixed(1)}s`}
            </span>
            <span className="min-w-0 truncate text-[#8d96a6]">
              {activePromptLabel ? `“${activePromptLabel}”` : shortModel}
            </span>
          </div>
          <div className="font-mono-tech max-h-[84px] overflow-y-auto rounded border border-[#232a36] bg-[#080b0f] px-2 py-1.5 text-[9.5px] leading-[1.45] text-emerald-200">
            {streamLines.length === 0 ? (
              <span className="text-amber-300/85">
                Waiting for first OpenUI Lang statement from {shortModel}
                <span className="stream-cursor ml-0.5 inline-block text-emerald-300">▌</span>
              </span>
            ) : (
              <>
                {streamLines.slice(-6).map((l, i) => (
                  <div key={i} className="truncate text-emerald-200/95">
                    <span className="mr-1.5 text-emerald-400">+</span>
                    {l}
                  </div>
                ))}
                <span className="stream-cursor inline-block text-emerald-300">▌</span>
                <div ref={liveFeedEndRef} />
              </>
            )}
          </div>
        </div>
      )}

      {/* Last Patch Green Diff Strip */}
      {!isStreaming && lastPatchLineCount > 0 && (
        <div className="font-mono-tech flex shrink-0 items-center justify-between border-b border-emerald-500/25 bg-emerald-950/35 px-3 py-1 text-[9px] text-emerald-300">
          <span className="font-semibold tracking-wider uppercase">
            LAST PATCH DIFF · +{lastPatchLineCount} LINES MERGED
          </span>
          <span className="text-emerald-400/80">
            {streamElapsedMs > 0 ? `${(streamElapsedMs / 1000).toFixed(1)}s` : "mergeStatements()"}
          </span>
        </div>
      )}

      {/* Live Reactive $state Bindings: pinned header + cleanly scrollable 78px tray, newly patched FIRST */}
      <div className="shrink-0 border-b border-[#232730] bg-[#14171c] px-3 py-2">
        <div className="mb-1.5 flex items-center justify-between gap-2 whitespace-nowrap">
          <span className="font-mono-tech text-[9px] font-semibold tracking-[0.12em] text-[#9b9890] uppercase">
            REACTIVE $STATE · 2-WAY ({stateEntries.length})
          </span>
          <span className="font-mono-tech text-[8.5px] text-cyan-300/80">useDataSources()</span>
        </div>
        <div className="max-h-[78px] overflow-y-auto pr-1 pb-0.5">
          <div className="flex flex-wrap gap-1">
            {stateEntries.length === 0 ? (
              <span className="font-mono-tech text-[10px] text-[#6d6a64]">Awaiting rack AST…</span>
            ) : (
              stateEntries.map(([key, val]) => {
                const isPatched = patchedIds.has(key);
                return (
                  <span
                    key={key}
                    className={`font-mono-tech rounded border px-1.5 py-[2px] text-[9px] whitespace-nowrap transition-colors ${
                      isPatched
                        ? "border-emerald-400/85 bg-emerald-500/22 text-emerald-100 shadow-[0_0_8px_rgba(16,185,129,0.28)]"
                        : "border-[#2a2f3a] bg-[#101216] text-[#d9d5cc]"
                    }`}
                  >
                    <span className={isPatched ? "font-semibold text-emerald-200" : "text-cyan-300"}>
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

      {/* OpenUI Lang Source — Smart comma-boundary wrapped indentation (ZERO right-edge clipping!) */}
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-[#0d0f13] p-2.5">
        <div className="font-mono-tech flex flex-col gap-[2px] text-[10px] leading-[1.55]">
          {lines.map((line, idx) => {
            const stmtMatch = line.trim().match(/^(\$?[A-Za-z_][\w]*)\s*=/);
            const stmtId = stmtMatch?.[1];
            const isPatched = Boolean(stmtId && patchedIds.has(stmtId));

            let attachRef = false;
            if (isPatched && !assignedFirstRef) {
              assignedFirstRef = true;
              attachRef = true;
            }

            return (
              <div
                key={idx}
                ref={attachRef ? firstPatchedRowRef : undefined}
                className={`flex items-start gap-1.5 rounded px-1 py-[1.5px] ${
                  isPatched
                    ? "border-l-2 border-emerald-400 bg-emerald-500/12"
                    : "border-l-2 border-transparent"
                }`}
              >
                <span className="w-4 shrink-0 pt-[0.5px] text-right text-[8.5px] text-[#4c525f] select-none">
                  {idx + 1}
                </span>
                <span
                  className={`w-2 shrink-0 text-center text-[10px] font-bold select-none ${
                    isPatched ? "text-emerald-400" : "text-transparent"
                  }`}
                >
                  +
                </span>
                <code className="min-w-0 flex-1 whitespace-pre-wrap break-words">
                  {renderHighlightedLine(line)}
                </code>
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
