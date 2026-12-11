import {
  Renderer,
  mergeStatements,
  type OpenUIError,
  type ParseResult,
} from "@openuidev/react-lang";
import {
  AudioWaveform,
  Code2,
  Download,
  HelpCircle,
  Loader2,
  Pause,
  Play,
  Sparkles,
  Undo2,
  Upload,
  Wand2,
  Zap,
} from "lucide-react";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEMO_CLIPS, type DemoClipId } from "./audio/demoClips";
import { dspEngine } from "./audio/dspEngine";
import {
  analyzeAudioBufferFaults,
  evaluateFaultPinStatus,
  type AudioFaultPin,
  type FaultEvaluationStatus,
} from "./audio/faultAnalyzer";
import {
  evaluateCompiledTransferCurveDb,
  isCreativeFxGraph,
  summarizeCreativeTopology,
  type CompiledGraphSpec,
} from "./audio/graphCompiler";
import type { CompiledGrooveSpec } from "./audio/grooveSynth";
import { DspStateBridge } from "./components/DspStateBridge";
import { OpenUIInspector } from "./components/OpenUIInspector";
import { SpectrumDeck } from "./components/SpectrumDeck";
import { SpotlightTour } from "./components/SpotlightTour";
import { rackLibrary } from "./lib/openui";
import { EMPTY_COMPILED_GRAPH, RackRuntimeContext } from "./lib/rack-context";
import {
  CLEAN_SCRATCH_PROGRAM,
  PRESET_PROGRAMS,
  PROMPT_SUGGESTION_CHIPS,
  extractPatchedStateLiterals,
  extractStatementIds,
  resolveDemoOpenUIResponse,
  type EditPatchId,
  type PresetRackId,
} from "./lib/rack-presets";

function extractModuleIdsFromSnippet(snippet: string): string[] {
  const ids: string[] = [];
  const regex = /Module\(\s*"([^"]+)"/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(snippet)) !== null) {
    ids.push(match[1]);
  }
  return ids;
}

interface ProofMetrics {
  primaryLabel: string;
  beforeDb: number;
  afterDb: number;
  primaryStatus: FaultEvaluationStatus;
  clarityDeltaDb: number;
}

interface RackSnapshot {
  program: string;
  state: Record<string, unknown>;
}

export function App() {
  // Audio transport & clip state
  const [activeClipId, setActiveClipId] = useState<DemoClipId | "custom" | "generated">("podcast-mic");
  const [customClipName, setCustomClipName] = useState<string | null>(null);
  const [generatedGrooveMeta, setGeneratedGrooveMeta] = useState<CompiledGrooveSpec | null>(null);
  const lastAppliedGrooveSigRef = useRef<string | null>(null);
  const [waveformPeaks, setWaveformPeaks] = useState<number[]>([]);
  const [durationSec, setDurationSec] = useState<number>(8.0);
  const [faultPins, setFaultPins] = useState<AudioFaultPin[]>([]);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [rawBypass, setRawBypass] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);
  const [statusToast, setStatusToast] = useState<string | null>(null);

  // OpenUI Lang program & dynamically compiled WebAudio DSP graph
  const [program, setProgram] = useState<string>(PRESET_PROGRAMS["clean-podcast"]);
  const [rackSessionKey, setRackSessionKey] = useState<number>(1);
  const [stateOverrides, setStateOverrides] = useState<Record<string, unknown> | undefined>(
    undefined,
  );
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [streamPhase, setStreamPhase] = useState<"idle" | "thinking" | "streaming">("idle");
  const [streamElapsedMs, setStreamElapsedMs] = useState<number>(0);
  const [liveStreamSnippet, setLiveStreamSnippet] = useState<string>("");
  const [activePromptLabel, setActivePromptLabel] = useState<string | null>(null);
  const [activeModel, setActiveModel] = useState<string>("google/gemini-4-neon-free");
  const [streamMode, setStreamMode] = useState<"gateway" | "demo">("demo");
  const [parseResult, setParseResult] = useState<ParseResult | null>(null);
  const [openuiErrors, setOpenuiErrors] = useState<OpenUIError[]>([]);
  const [liveState, setLiveState] = useState<Record<string, unknown>>({});
  const [rackHistory, setRackHistory] = useState<RackSnapshot[]>([]);
  const [compiledGraph, setCompiledGraph] = useState<CompiledGraphSpec>(EMPTY_COMPILED_GRAPH);
  const [liveNodeCount, setLiveNodeCount] = useState<number>(0);

  // Edit-mode patch telemetry, green diff stats & interactive highlight state
  const [patchedIds, setPatchedIds] = useState<Set<string>>(new Set());
  const [patchGeneration, setPatchGeneration] = useState<number>(0);
  const [lastPatchLineCount, setLastPatchLineCount] = useState<number>(0);
  const [patchMarkers, setPatchMarkers] = useState<Array<{ pct: number; index: number }>>([]);
  const [activeStageId, setActiveStageId] = useState<string | null>(null);

  // Live Before → After proof readout in header (for restoration racks)
  const [proof, setProof] = useState<ProofMetrics>({
    primaryLabel: "60Hz HUM",
    beforeDb: -17,
    afterDb: -31,
    primaryStatus: "resolved",
    clarityDeltaDb: 6.4,
  });

  // Prompt bar, Welcome guide & Inspector drawer
  const [promptInput, setPromptInput] = useState<string>("");
  const [promptMode, setPromptMode] = useState<"edit" | "build">("edit");
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(false);
  const [introOpen, setIntroOpen] = useState<boolean>(true);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const promptInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const programRef = useRef<string>(program);
  programRef.current = program;
  const liveStateRef = useRef<Record<string, unknown>>(liveState);
  liveStateRef.current = liveState;
  const patchCounterRef = useRef<number>(0);
  const autoEngageAtSecRef = useRef<number | null>(null);

  // Two-way registry mapping OpenUI reactive `$varName` -> Knob StateField setter
  const varSettersRef = useRef<Map<string, (val: number) => void>>(new Map());

  const registerVarSetter = useCallback((varName: string, setter: (value: number) => void) => {
    varSettersRef.current.set(varName, setter);
    return () => {
      if (varSettersRef.current.get(varName) === setter) {
        varSettersRef.current.delete(varName);
      }
    };
  }, []);

  const handleUpdateOpenUIVar = useCallback((varName: string, value: number) => {
    const setter = varSettersRef.current.get(varName);
    if (setter) {
      setter(value);
    }
  }, []);

  const activeClipMeta = useMemo(
    () =>
      activeClipId === "custom" || activeClipId === "generated"
        ? null
        : DEMO_CLIPS.find((c) => c.id === activeClipId) ?? null,
    [activeClipId],
  );

  const declaredDefaults = useMemo<Record<string, unknown>>(
    () => (parseResult?.stateDeclarations as Record<string, unknown> | undefined) ?? {},
    [parseResult],
  );

  const stmtCount = useMemo(
    () =>
      parseResult?.meta.statementCount ??
      (program ? program.split("\n").filter((l) => l.trim().length > 0).length : 0),
    [parseResult, program],
  );

  const isCreativeRack = useMemo(() => isCreativeFxGraph(compiledGraph), [compiledGraph]);
  const creativeSummary = useMemo(
    () => (isCreativeRack ? summarizeCreativeTopology(compiledGraph) : null),
    [isCreativeRack, compiledGraph],
  );

  const showToast = useCallback((msg: string) => {
    setStatusToast(msg);
  }, []);

  useEffect(() => {
    if (!statusToast) return;
    const t = window.setTimeout(() => setStatusToast(null), 3000);
    return () => window.clearTimeout(t);
  }, [statusToast]);

  // Initial demo clip loading (real spoken podcast WAV + fallback synth), fault scan + gateway status check
  useEffect(() => {
    let cancelled = false;
    const meta = DEMO_CLIPS.find((c) => c.id === "podcast-mic") ?? null;
    const loaded = dspEngine.loadDemoClip("podcast-mic");
    setWaveformPeaks(loaded.peaks);
    setDurationSec(loaded.duration);
    setFaultPins(analyzeAudioBufferFaults(loaded.buffer, meta));
    setLiveNodeCount(dspEngine.getInstantiatedNodeCount());

    if (meta?.audioUrl) {
      void dspEngine.loadDemoClipFromUrl("podcast-mic", meta.audioUrl).then((realLoaded) => {
        if (cancelled || !realLoaded) return;
        setWaveformPeaks(realLoaded.peaks);
        setDurationSec(realLoaded.duration);
        setFaultPins(analyzeAudioBufferFaults(realLoaded.buffer, meta));
        setLiveNodeCount(dspEngine.getInstantiatedNodeCount());
      });
    }

    fetch("/api/rack/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { mode?: "gateway" | "demo"; model?: string } | null) => {
        if (!cancelled && (data?.mode === "gateway" || data?.mode === "demo")) {
          setStreamMode(data.mode);
        }
        if (!cancelled && data?.model) {
          setActiveModel(data.model);
        }
      })
      .catch(() => {
        if (!cancelled) setStreamMode("demo");
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Refresh live direction-aware Before → After Proof Readout (restoration racks)
  useEffect(() => {
    if (isCreativeRack) return;

    const computeProof = () => {
      const tel = dspEngine.getTelemetry();
      const primaryPin = faultPins[0];
      const label = primaryPin ? primaryPin.shortLabel : "60Hz HUM";
      const targetHz = primaryPin ? primaryPin.hz : 60;
      const transferAtPrimary = rawBypass
        ? 0
        : evaluateCompiledTransferCurveDb(targetHz, compiledGraph);
      const evalPrimary = primaryPin
        ? evaluateFaultPinStatus(primaryPin, transferAtPrimary, rawBypass)
        : { status: "unresolved" as FaultEvaluationStatus, transferDb: transferAtPrimary };

      if (tel.isPlaying) {
        if (rawBypass) {
          const base = Math.round(targetHz <= 90 ? tel.preHumDb : tel.preMudDb);
          setProof({
            primaryLabel: label,
            beforeDb: base,
            afterDb: base,
            primaryStatus: "unresolved",
            clarityDeltaDb: 0,
          });
          return;
        }
        if (targetHz <= 90) {
          const liveDelta = tel.postHumDb - tel.preHumDb;
          const liveEval = primaryPin
            ? evaluateFaultPinStatus(primaryPin, liveDelta, false)
            : evalPrimary;
          setProof({
            primaryLabel: label,
            beforeDb: Math.round(tel.preHumDb),
            afterDb: Math.round(tel.postHumDb),
            primaryStatus: liveEval.status,
            clarityDeltaDb: Number((tel.postClarityDb - tel.preClarityDb).toFixed(1)),
          });
        } else {
          const preBase = Math.round(tel.preMudDb);
          setProof({
            primaryLabel: label,
            beforeDb: preBase,
            afterDb: Math.round(Math.max(-68, Math.min(-4, preBase + transferAtPrimary))),
            primaryStatus: evalPrimary.status,
            clarityDeltaDb: Number((tel.postClarityDb - tel.preClarityDb).toFixed(1)),
          });
        }
      } else {
        const baseline = targetHz <= 90 ? -17 : targetHz <= 250 ? -18 : -16;
        const clarityDelta = rawBypass
          ? 0
          : evaluateCompiledTransferCurveDb(2600, compiledGraph) -
            evaluateCompiledTransferCurveDb(180, compiledGraph);
        setProof({
          primaryLabel: label,
          beforeDb: baseline,
          afterDb: Math.round(Math.max(-66, Math.min(-4, baseline + transferAtPrimary))),
          primaryStatus: evalPrimary.status,
          clarityDeltaDb: Number(clarityDelta.toFixed(1)),
        });
      }
    };

    computeProof();
    const id = window.setInterval(computeProof, 180);
    return () => window.clearInterval(id);
  }, [compiledGraph, faultPins, rawBypass, isPlaying, isCreativeRack]);

  const handleTogglePlay = useCallback(async () => {
    const playing = await dspEngine.togglePlay();
    setIsPlaying(playing);
    setLiveNodeCount(dspEngine.getInstantiatedNodeCount());
  }, []);

  // 1-shot synchronized demo reveal: starts RAW INPUT on Podcast Mic and engages PROCESSED right at 6.35s ("the second the rack kicks in")!
  useEffect(() => {
    if (!isPlaying) return;
    const id = window.setInterval(() => {
      const cueSec = autoEngageAtSecRef.current;
      if (cueSec === null) return;
      const tel = dspEngine.getTelemetry();
      if (tel.currentTime >= cueSec) {
        autoEngageAtSecRef.current = null;
        setRawBypass(false);
        dspEngine.setBypass(false);
        showToast("RACK ENGAGED · Press [B] anytime to compare Raw vs Processed");
      }
    }, 60);
    return () => window.clearInterval(id);
  }, [isPlaying, showToast]);

  const handleToggleBypass = useCallback(() => {
    autoEngageAtSecRef.current = null;
    setRawBypass((prev) => {
      const next = !prev;
      dspEngine.setBypass(next);
      return next;
    });
  }, []);

  const handleSelectDemoClip = useCallback((clipId: DemoClipId) => {
    autoEngageAtSecRef.current = null;
    const meta = DEMO_CLIPS.find((c) => c.id === clipId) ?? null;
    const loaded = dspEngine.loadDemoClip(clipId);
    setActiveClipId(clipId);
    setCustomClipName(null);
    setWaveformPeaks(loaded.peaks);
    setDurationSec(loaded.duration);
    setFaultPins(analyzeAudioBufferFaults(loaded.buffer, meta));
    setPatchMarkers([]);
    setLiveNodeCount(dspEngine.getInstantiatedNodeCount());

    if (meta?.audioUrl) {
      void dspEngine.loadDemoClipFromUrl(clipId, meta.audioUrl).then((realLoaded) => {
        if (!realLoaded) return;
        setWaveformPeaks(realLoaded.peaks);
        setDurationSec(realLoaded.duration);
        setFaultPins(analyzeAudioBufferFaults(realLoaded.buffer, meta));
        setLiveNodeCount(dspEngine.getInstantiatedNodeCount());
      });
    }
  }, []);

  const handleLoadAudioFile = useCallback(
    async (file: File) => {
      try {
        const loaded = await dspEngine.loadAudioFile(file);
        const detected = analyzeAudioBufferFaults(loaded.buffer, null);
        setActiveClipId("custom");
        setCustomClipName(loaded.name);
        setWaveformPeaks(loaded.peaks);
        setDurationSec(loaded.duration);
        setFaultPins(detected);
        setPatchMarkers([]);
        setLiveNodeCount(dspEngine.getInstantiatedNodeCount());
        const faultSummary = detected.map((p) => p.shortLabel).join(" · ");
        showToast(`Loaded "${loaded.name}" · Scanned faults: ${faultSummary}`);
      } catch (err) {
        showToast(
          err instanceof Error ? `Audio decode failed: ${err.message}` : "Unsupported audio format",
        );
      }
    },
    [showToast],
  );

  // Whenever a newly generated OpenUI Groove(...) finishes streaming, synthesize its brand-new stereo beat & swap it live!
  useEffect(() => {
    if (isStreaming) return;
    const src = compiledGraph.source;
    if (!src) return;
    if (lastAppliedGrooveSigRef.current === src.signature) return;

    lastAppliedGrooveSigRef.current = src.signature;
    autoEngageAtSecRef.current = null;
    const loaded = dspEngine.loadGeneratedGroove(src, false);
    setActiveClipId("generated");
    setGeneratedGrooveMeta(src);
    setCustomClipName(null);
    setWaveformPeaks(loaded.peaks);
    setDurationSec(loaded.duration);
    setFaultPins([]);
    setPatchMarkers([]);
    setRawBypass(false);
    dspEngine.setBypass(false);
    void dspEngine.play().then(() => {
      setIsPlaying(dspEngine.getIsPlaying());
      setLiveNodeCount(dspEngine.getInstantiatedNodeCount());
    });
    setLiveNodeCount(dspEngine.getInstantiatedNodeCount());
    showToast(`NEW GROOVE LIVE · “${src.title}” (${src.bpm} BPM ${src.instrument} / ${src.drumStyle})`);
  }, [compiledGraph.source, isStreaming, showToast]);

  const handleSelectGeneratedGroove = useCallback(() => {
    if (!generatedGrooveMeta) return;
    autoEngageAtSecRef.current = null;
    const loaded = dspEngine.loadGeneratedGroove(generatedGrooveMeta, false);
    setActiveClipId("generated");
    setCustomClipName(null);
    setWaveformPeaks(loaded.peaks);
    setDurationSec(loaded.duration);
    setFaultPins([]);
    setPatchMarkers([]);
    setLiveNodeCount(dspEngine.getInstantiatedNodeCount());
  }, [generatedGrooveMeta]);

  const handleExportWav = useCallback(async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const blob = await dspEngine.exportProcessedWav();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const slug =
        activeClipId === "custom"
          ? (customClipName ?? "clip").replace(/\.[^.]+$/, "")
          : activeClipId === "generated"
            ? (generatedGrooveMeta?.title ?? "ai-groove").toLowerCase().replace(/[^a-z0-9]+/g, "-")
            : activeClipId;
      a.href = url;
      a.download = `racksmith-${slug}-${rawBypass ? "raw" : "processed"}.wav`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast("Exported 16-bit WAV through dynamic OpenUI DSP graph");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "WAV export failed");
    } finally {
      setIsExporting(false);
    }
  }, [activeClipId, customClipName, generatedGrooveMeta, isExporting, rawBypass, showToast]);

  const handleSeek = useCallback((timeSec: number) => {
    dspEngine.seek(timeSec);
  }, []);

  const pushRackHistory = useCallback((prevProgram: string, prevState: Record<string, unknown>) => {
    if (!prevProgram.trim()) return;
    setRackHistory((prev) => {
      const top = prev[prev.length - 1];
      if (top && top.program === prevProgram) return prev;
      return [...prev.slice(-9), { program: prevProgram, state: { ...prevState } }];
    });
  }, []);

  const handleUndoRack = useCallback(() => {
    setRackHistory((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      abortRef.current?.abort();
      setIsStreaming(false);
      setStreamPhase("idle");
      lastAppliedGrooveSigRef.current = null;
      setRackSessionKey((k) => k + 1);
      setPatchedIds(new Set());
      setLastPatchLineCount(0);
      setProgram(last.program);
      setStateOverrides(
        Object.keys(last.state).length > 0 ? { ...last.state, __patchRev: Date.now() } : undefined,
      );
      showToast(
        prev.length > 1
          ? `Restored previous rack · ${prev.length - 1} more in Undo history`
          : "Restored previous rack",
      );
      return prev.slice(0, -1);
    });
  }, [showToast]);

  // Keyboard shortcuts: Space = Play/Pause, B = A/B Raw Bypass, I = Inspector, ⌘Z/Ctrl+Z = Undo
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
        if (rackHistory.length > 0) {
          e.preventDefault();
          handleUndoRack();
        }
        return;
      }
      if (e.code === "Space") {
        e.preventDefault();
        void handleTogglePlay();
      } else if (e.key === "b" || e.key === "B") {
        e.preventDefault();
        handleToggleBypass();
      } else if (e.key === "i" || e.key === "I") {
        e.preventDefault();
        setInspectorOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleTogglePlay, handleToggleBypass, handleUndoRack, rackHistory.length]);

  /**
   * Streams OpenUI Lang (full bespoke DSP graph OR live Edit-Mode splice via mergeStatements)
   * while WebAudio crossfades dynamically with 0ms playhead drop!
   */
  const runRackRequest = useCallback(
    async (opts: {
      prompt: string;
      mode: "build" | "edit";
      presetId?: PresetRackId;
      editId?: EditPatchId;
    }) => {
      const trimmed = opts.prompt.trim();
      if (!trimmed) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const baseProgram = programRef.current;
      pushRackHistory(baseProgram, liveStateRef.current);
      const clipContext = activeClipMeta
        ? `${activeClipMeta.name} (${activeClipMeta.issueTag}): ${activeClipMeta.description}`
        : activeClipId === "generated" && generatedGrooveMeta
          ? `AI Groove: ${generatedGrooveMeta.title} (${generatedGrooveMeta.bpm} BPM ${generatedGrooveMeta.instrument} / ${generatedGrooveMeta.drumStyle})`
          : `Custom user audio file: ${customClipName ?? "Uploaded track"}`;

      setIsStreaming(true);
      setStreamPhase("thinking");
      setStreamElapsedMs(0);
      setLiveStreamSnippet("");
      setActivePromptLabel(trimmed);
      const streamStartedAt = performance.now();
      const elapsedTimer = window.setInterval(() => {
        setStreamElapsedMs(Math.round(performance.now() - streamStartedAt));
      }, 100);

      let isEdit = opts.mode === "edit" && baseProgram.trim().length > 0;
      let streamedText = "";

      const applyStreamChunk = (accumulated: string, editFlag: boolean) => {
        setStreamPhase("streaming");
        setLiveStreamSnippet(accumulated);
        if (editFlag) {
          const lastNewline = accumulated.lastIndexOf("\n");
          const completePortion = lastNewline >= 0 ? accumulated.slice(0, lastNewline) : "";
          if (completePortion.trim().length > 0) {
            setProgram(mergeStatements(baseProgram, completePortion));
            const liveStmts = extractStatementIds(completePortion).filter((id) => id !== "root");
            const liveMods = extractModuleIdsFromSnippet(completePortion);
            if (liveStmts.length > 0 || liveMods.length > 0) {
              setPatchedIds(new Set([...liveStmts, ...liveMods]));
              setLastPatchLineCount(
                completePortion
                  .split("\n")
                  .map((l) => l.trim())
                  .filter(Boolean).length,
              );
            }
          }
        } else {
          setProgram(accumulated);
        }
      };

      try {
        let usedFallback = false;
        let res: Response | null = null;
        try {
          res = await fetch("/api/rack", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({
              prompt: trimmed,
              currentProgram: opts.mode === "build" ? null : baseProgram,
              clipContext,
              mode: opts.mode,
              presetId: opts.presetId,
              editId: opts.editId,
            }),
          });
        } catch {
          usedFallback = true;
        }

        if (!res || !res.ok || !res.body) {
          usedFallback = true;
        }

        if (!usedFallback && res && res.body) {
          const modeHeader = res.headers.get("X-Racksmith-Mode");
          const modelHeader = res.headers.get("X-Racksmith-Model");
          const editHeader = res.headers.get("X-Racksmith-Edit");
          if (modeHeader === "gateway" || modeHeader === "demo") {
            setStreamMode(modeHeader);
          }
          if (modelHeader) {
            setActiveModel(modelHeader);
          }
          if (editHeader === "true" || editHeader === "false") {
            isEdit = editHeader === "true";
          }

          if (!isEdit) {
            setRackSessionKey((k) => k + 1);
            setStateOverrides(undefined);
            setPatchedIds(new Set());
            setLastPatchLineCount(0);
          }

          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            streamedText += decoder.decode(value, { stream: true });
            applyStreamChunk(streamedText, isEdit);
          }
          streamedText += decoder.decode();
        } else {
          const resolved = resolveDemoOpenUIResponse({
            prompt: trimmed,
            currentProgram: baseProgram,
            mode: opts.mode,
            presetId: opts.presetId,
            editId: opts.editId,
          });
          isEdit = resolved.isEdit;
          setStreamMode("demo");

          if (!isEdit) {
            setRackSessionKey((k) => k + 1);
            setStateOverrides(undefined);
            setPatchedIds(new Set());
            setLastPatchLineCount(0);
          }

          const lines = resolved.code.split("\n");
          for (let i = 0; i < lines.length; i++) {
            if (controller.signal.aborted) return;
            const line = i === lines.length - 1 ? lines[i] : `${lines[i]}\n`;
            for (let pos = 0; pos < line.length; pos += 34) {
              if (controller.signal.aborted) return;
              streamedText += line.slice(pos, pos + 34);
              applyStreamChunk(streamedText, isEdit);
              await new Promise((r) => setTimeout(r, 10));
            }
          }
        }

        if (controller.signal.aborted) return;

        if (isEdit) {
          const merged = mergeStatements(baseProgram, streamedText);
          setProgram(merged);

          const touchedStmts = extractStatementIds(streamedText).filter((id) => id !== "root");
          const touchedModIds = extractModuleIdsFromSnippet(streamedText);
          const mergedLines = streamedText
            .split("\n")
            .map((l) => l.trim())
            .filter(Boolean).length;

          setPatchedIds(new Set([...touchedStmts, ...touchedModIds]));
          setLastPatchLineCount(mergedLines);
          setPatchGeneration((g) => g + 1);
          patchCounterRef.current += 1;

          const patchedVars = extractPatchedStateLiterals(streamedText);
          if (Object.keys(patchedVars).length > 0) {
            setStateOverrides({ ...patchedVars, __patchRev: Date.now() });
          }

          // Mark exact timeline location of live mid-loop patch directly on waveform strip
          if (dspEngine.getIsPlaying()) {
            const tel = dspEngine.getTelemetry();
            const idx = patchCounterRef.current;
            setPatchMarkers((prev) => [...prev.slice(-6), { pct: tel.progress * 100, index: idx }]);
          }

          if (rawBypass) {
            setRawBypass(false);
            dspEngine.setBypass(false);
          }
        } else {
          setProgram(streamedText);
          setPatchedIds(new Set());
          setLastPatchLineCount(0);
          if (rawBypass) {
            setRawBypass(false);
            dspEngine.setBypass(false);
          }
        }
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          showToast(err instanceof Error ? err.message : "Failed to stream OpenUI rack");
        }
      } finally {
        window.clearInterval(elapsedTimer);
        if (!controller.signal.aborted) {
          setStreamElapsedMs(Math.round(performance.now() - streamStartedAt));
          setStreamPhase("idle");
          setIsStreaming(false);
        }
      }
    },
    [
      activeClipId,
      activeClipMeta,
      customClipName,
      generatedGrooveMeta,
      pushRackHistory,
      rawBypass,
      showToast,
    ],
  );

  const handlePromptSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!promptInput.trim() || isStreaming) return;
    const text = promptInput.trim();
    setPromptInput("");

    // If user asks for brand-new music/beats (e.g. "overcooked music", "lo-fi beat"), start fresh in NEW RACK mode automatically!
    const looksLikeNewMusic =
      !/^(\+|add\b|fix\b|remove\b|cut\b|boost\b|more\b|less\b|tame\b|make it\b)/i.test(text) &&
      /\b(music|beat|song|track|soundtrack|theme|groove|overcooked|chiptune|8-bit|8bit|bossa|synthwave|lo-fi|lofi|jazz|funk|disco)\b/i.test(
        text,
      );
    const effectiveMode: "build" | "edit" =
      looksLikeNewMusic || programRef.current === CLEAN_SCRATCH_PROGRAM ? "build" : promptMode;
    if (effectiveMode !== promptMode) {
      setPromptMode(effectiveMode);
    }
    void runRackRequest({ prompt: text, mode: effectiveMode });
  };

  const handleFixFault = useCallback(
    (pin: AudioFaultPin) => {
      if (isStreaming) return;
      void runRackRequest({
        prompt: pin.patchPrompt,
        mode: "edit",
      });
    },
    [isStreaming, runRackRequest],
  );

  const handleLiveGraphChange = useCallback(
    (nextState: Record<string, unknown>, nextGraph: CompiledGraphSpec, nextLiveNodes: number) => {
      setLiveState(nextState);
      setCompiledGraph(nextGraph);
      setLiveNodeCount(nextLiveNodes);
    },
    [],
  );

  // Full-window drag-and-drop audio upload
  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!isDraggingFile) setIsDraggingFile(true);
  };
  const onDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget === e.target) setIsDraggingFile(false);
  };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleLoadAudioFile(file);
  };

  const rackRuntimeValue = useMemo(
    () => ({
      patchedIds,
      patchGeneration,
      declaredDefaults,
      rawBypass,
      isPlaying,
      isStreaming,
      compiledGraph,
      liveNodeCount,
      registerVarSetter,
      activeStageId,
    }),
    [
      patchedIds,
      patchGeneration,
      declaredDefaults,
      rawBypass,
      isPlaying,
      isStreaming,
      compiledGraph,
      liveNodeCount,
      registerVarSetter,
      activeStageId,
    ],
  );

  const activeClipLabel = activeClipMeta
    ? `${activeClipMeta.shortName} · ${activeClipMeta.issueTag}`
    : activeClipId === "generated" && generatedGrooveMeta
      ? `AI GROOVE · ${generatedGrooveMeta.title} · ${generatedGrooveMeta.bpm} BPM`
      : `${customClipName ?? "Custom Audio"} · UPLOADED`;

  const primaryAfterColor = rawBypass
    ? "text-red-400"
    : proof.primaryStatus === "resolved"
      ? "text-emerald-300"
      : proof.primaryStatus === "worsened"
        ? "text-red-400"
        : "text-amber-300";

  return (
    <div
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className="studio-chassis relative flex h-screen w-screen flex-col overflow-hidden text-[#f4f1ea]"
    >
      {/* Drag-and-drop full-window overlay */}
      {isDraggingFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-amber-400/80 bg-[#181b21] px-12 py-10 shadow-2xl">
            <Upload className="h-10 w-10 text-amber-400" />
            <p className="font-display text-lg font-bold tracking-tight text-[#f4f1ea]">
              Drop WAV / MP3 / M4A onto Racksmith Input Bus
            </p>
            <p className="font-mono-tech text-xs text-[#9b978f]">
              Local WebAudio decode + automatic spectral fault scanner
            </p>
          </div>
        </div>
      )}

      {/* Hidden file picker */}
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleLoadAudioFile(file);
          e.target.value = "";
        }}
      />

      {/* Compact 46px Studio Console Header Bar */}
      <header className="z-30 flex h-[46px] shrink-0 items-center justify-between gap-3 border-b border-[#242832] bg-[#111214]/95 px-4">
        {/* Left: Brand + Separate Honest AST Statements vs Live WebAudio DSP Node Pills */}
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-amber-500/40 bg-gradient-to-b from-amber-500/20 to-amber-600/5 shadow-[0_0_14px_rgba(245,158,11,0.18)]">
            <AudioWaveform className="h-4 w-4 text-amber-400" />
          </div>
          <h1 className="font-display text-[14px] font-bold tracking-[0.12em] text-[#f4f1ea] uppercase">
            Racksmith
          </h1>
          <span
            className={`font-mono-tech hidden items-center gap-1.5 rounded border px-2 py-0.5 text-[9.5px] font-semibold tracking-wider uppercase sm:flex ${
              openuiErrors.length === 0
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "border-red-500/40 bg-red-500/15 text-red-300"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                openuiErrors.length === 0 ? "bg-emerald-400" : "bg-red-400"
              }`}
            />
            AST: {stmtCount} STMTS
          </span>
          <span className="font-mono-tech hidden items-center gap-1.5 rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[9.5px] font-semibold tracking-wider text-cyan-200 uppercase md:flex">
            DSP: {liveNodeCount} LIVE NODES
          </span>
        </div>

        {/* Center: Context-Aware Honest Proof Readout (Restoration vs Creative FX Topology!) */}
        {isCreativeRack && creativeSummary ? (
          <div
            className={`font-mono-tech hidden items-center gap-2.5 rounded-md border px-3 py-1 text-[10px] lg:flex ${
              rawBypass
                ? "border-red-500/40 bg-red-950/30 text-red-300"
                : "border-[#282d37] bg-[#161920]"
            }`}
          >
            {rawBypass ? (
              <span className="font-semibold tracking-wider uppercase">
                BYPASSED · {creativeSummary.stageCount} STAGES OFFLINE
              </span>
            ) : (
              <>
                <span className="font-semibold text-amber-300 uppercase">
                  CHAIN: {creativeSummary.stageCount} STAGES
                </span>
                <span className="h-3 w-px bg-[#2b303c]" />
                <span className="text-[#c9c5bc]">
                  <span className="text-[#8a8e98]">BW </span>
                  <span className="font-semibold text-cyan-200">
                    {creativeSummary.bandwidthLabel}
                  </span>
                </span>
                <span className="h-3 w-px bg-[#2b303c]" />
                <span className="font-semibold text-emerald-300 uppercase">
                  {creativeSummary.fxTag}
                </span>
              </>
            )}
          </div>
        ) : (
          <div
            className={`font-mono-tech hidden items-center gap-3 rounded-md border px-3 py-1 text-[10px] lg:flex ${
              proof.primaryStatus === "worsened" && !rawBypass
                ? "border-amber-500/45 bg-amber-950/25"
                : "border-[#282d37] bg-[#161920]"
            }`}
          >
            <div className="flex items-center gap-1.5">
              <span className="text-[#8a8e98] uppercase">{proof.primaryLabel}</span>
              <span className="text-[#b5b1a8]">{proof.beforeDb}</span>
              <span className="text-[#696e7a]">→</span>
              <span className={`font-semibold ${primaryAfterColor}`}>
                {proof.afterDb} dB
              </span>
              {proof.primaryStatus === "worsened" && !rawBypass && (
                <span className="rounded border border-amber-500/50 bg-amber-500/15 px-1 py-[0.5px] text-[8px] font-bold text-amber-300 uppercase">
                  WARN
                </span>
              )}
            </div>
            <span className="h-3 w-px bg-[#2b303c]" />
            <div className="flex items-center gap-1.5">
              <span className="text-[#8a8e98] uppercase">CLARITY</span>
              <span
                className={`font-semibold ${
                  rawBypass
                    ? "text-[#7a7e88]"
                    : proof.clarityDeltaDb >= 0
                      ? "text-emerald-300"
                      : "text-amber-300"
                }`}
              >
                {proof.clarityDeltaDb >= 0 ? "+" : ""}
                {proof.clarityDeltaDb.toFixed(1)} dB
              </span>
            </div>
          </div>
        )}

        {/* Right: Quick Guide + Clean Inspector Drawer Toggle */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setIntroOpen(true)}
            className="font-mono-tech flex cursor-pointer items-center gap-1 rounded-md border border-[#2e333e] bg-[#181b21] px-2 py-1 text-[10px] font-semibold tracking-wider text-[#cfc9be] uppercase transition-all hover:border-amber-400/50 hover:text-amber-200"
            title="How Racksmith Works (Quick Guide)"
          >
            <HelpCircle className="h-3.5 w-3.5 text-amber-400" />
            <span className="hidden sm:inline">Guide</span>
          </button>
          <button
            type="button"
            onClick={() => setInspectorOpen((v) => !v)}
            className={`font-mono-tech flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-[10px] font-semibold tracking-wider uppercase transition-all ${
              inspectorOpen
                ? "border-amber-400/55 bg-amber-500/18 text-amber-200"
                : "border-[#2e333e] bg-[#181b21] text-[#cfc9be] hover:border-[#434a59] hover:text-white"
            }`}
            title="Toggle OpenUI Compiler & Live AST Inspector (Shortcut: I)"
          >
            <Code2 className="h-3.5 w-3.5 text-amber-400" />
            <span>Inspector</span>
            <span className="text-[9px] text-[#7f838f]">[I]</span>
          </button>
        </div>
      </header>

      {/* Main 100vh Studio Body + Optional Sleek Side Inspector Drawer */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-2.5 overflow-hidden px-3 py-2.5">
          {/* Rebalanced Top Deck (296px): ~202px FFT + 42px Waveform on Right, Balanced Transport on Left */}
          <section className="rack-faceplate h-[296px] shrink-0 overflow-hidden rounded-xl border border-[#2c303a] p-2.5">
            <div className="grid h-full min-h-0 grid-cols-[268px_minmax(0,1fr)] gap-3">
              {/* Left: Tactile Transport, A/B Bypass, 3 Source Clips, Load & Export */}
              <div data-tour="transport" className="flex h-full min-h-0 flex-col justify-between gap-2">
                <div className="grid shrink-0 grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void handleTogglePlay()}
                    className={`flex h-[48px] cursor-pointer flex-col items-center justify-center rounded-lg border transition-all ${
                      isPlaying
                        ? "border-emerald-400/60 bg-gradient-to-b from-emerald-500/22 to-emerald-600/8 text-emerald-200 shadow-[0_0_16px_rgba(16,185,129,0.2)]"
                        : "hw-button border-[#363b47] text-[#f4f1ea] hover:border-amber-400/50"
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      {isPlaying ? (
                        <Pause className="h-3.5 w-3.5 fill-current" />
                      ) : (
                        <Play className="h-3.5 w-3.5 fill-current text-amber-400" />
                      )}
                      <span className="font-display text-[11.5px] font-bold tracking-[0.07em] uppercase">
                        {isPlaying ? "Pause" : "Play Loop"}
                      </span>
                    </div>
                    <span className="font-mono-tech text-[8px] tracking-[0.14em] text-[#8d8a82] uppercase">
                      SPACEBAR
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleBypass}
                    className={`flex h-[48px] cursor-pointer flex-col items-center justify-center rounded-lg border transition-all ${
                      rawBypass
                        ? "border-red-500/75 bg-gradient-to-b from-red-500/26 to-red-600/10 text-red-200 shadow-[0_0_18px_rgba(239,68,68,0.24)]"
                        : "border-emerald-500/45 bg-gradient-to-b from-emerald-500/16 to-emerald-600/5 text-emerald-200 shadow-[0_0_14px_rgba(16,185,129,0.14)]"
                    }`}
                    title="Instant 20ms clickless A/B compare: Raw Input vs. Live OpenUI Rack (Shortcut: B)"
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          rawBypass
                            ? "bg-red-400 shadow-[0_0_7px_rgba(239,68,68,0.95)]"
                            : "bg-emerald-400 shadow-[0_0_7px_rgba(16,185,129,0.95)]"
                        }`}
                      />
                      <span className="font-display text-[11px] font-bold tracking-[0.07em] uppercase">
                        {rawBypass ? "Raw Input" : "Processed"}
                      </span>
                    </div>
                    <span className="font-mono-tech text-[8px] tracking-[0.14em] opacity-80 uppercase">
                      A/B BYPASS · [B]
                    </span>
                  </button>
                </div>

                {/* Comfortable 3-Clip Selector */}
                <div className="rack-well flex min-h-0 flex-1 flex-col justify-between gap-1.5 rounded-lg border border-[#282c36] p-2">
                  <div className="font-mono-tech flex items-center justify-between px-0.5 text-[8.5px] font-semibold tracking-[0.14em] text-[#7c808b] uppercase">
                    <span>SOURCE AUDIO BUS</span>
                    <span>{durationSec.toFixed(1)}s LOOP</span>
                  </div>
                  <div className="flex flex-1 flex-col justify-center gap-1">
                    {generatedGrooveMeta && (
                      <button
                        type="button"
                        onClick={handleSelectGeneratedGroove}
                        className={`flex h-[28px] cursor-pointer items-center justify-between gap-2 rounded border px-2 text-left transition-all ${
                          activeClipId === "generated"
                            ? "border-cyan-400/65 bg-cyan-500/14 text-cyan-100"
                            : "border-cyan-500/20 bg-[#141a22] text-cyan-200/80 hover:border-cyan-400/45 hover:text-white"
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                              activeClipId === "generated"
                                ? "bg-cyan-300 shadow-[0_0_7px_rgba(34,211,238,0.95)]"
                                : "bg-cyan-500/50"
                            }`}
                          />
                          <span className="truncate text-[10.5px] font-semibold">
                            {generatedGrooveMeta.title}
                          </span>
                        </div>
                        <span className="font-mono-tech shrink-0 text-[8px] font-bold tracking-wider text-cyan-300 uppercase">
                          {generatedGrooveMeta.bpm} BPM
                        </span>
                      </button>
                    )}
                    {DEMO_CLIPS.map((clip) => {
                      const selected = activeClipId === clip.id;
                      return (
                        <button
                          key={clip.id}
                          type="button"
                          onClick={() => handleSelectDemoClip(clip.id)}
                          className={`flex ${generatedGrooveMeta ? "h-[28px]" : "h-[34px]"} cursor-pointer items-center justify-between gap-2 rounded border px-2 text-left transition-all ${
                            selected
                              ? "border-amber-500/50 bg-amber-500/12 text-[#f4f1ea]"
                              : "border-transparent bg-[#16191f] text-[#a8a49c] hover:border-[#2f3441] hover:text-[#e6e2d9]"
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                selected
                                  ? "bg-amber-400 shadow-[0_0_6px_rgba(245,158,11,0.9)]"
                                  : "bg-[#313641]"
                              }`}
                            />
                            <span className="truncate text-[11px] font-semibold">
                              {clip.shortName}
                            </span>
                          </div>
                          <span className="font-mono-tech shrink-0 text-[8.5px] tracking-wider text-[#878b96] uppercase">
                            {clip.highlightFreqs[0]?.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Load Audio + Export WAV */}
                <div className="grid shrink-0 grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="hw-button font-mono-tech flex h-[34px] cursor-pointer items-center justify-center gap-1.5 rounded-md border border-[#323743] px-2 text-[9.5px] font-semibold tracking-wider text-[#d8d4cb] uppercase transition-colors hover:border-amber-500/45 hover:text-white"
                  >
                    <Upload className="h-3 w-3 text-amber-400" />
                    Load Audio
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleExportWav()}
                    disabled={isExporting}
                    className="hw-button font-mono-tech flex h-[34px] cursor-pointer items-center justify-center gap-1.5 rounded-md border border-[#323743] px-2 text-[9.5px] font-semibold tracking-wider text-[#d8d4cb] uppercase transition-colors hover:border-emerald-500/45 hover:text-emerald-200 disabled:opacity-50"
                  >
                    {isExporting ? (
                      <Loader2 className="h-3 w-3 animate-spin text-emerald-400" />
                    ) : (
                      <Download className="h-3 w-3 text-emerald-400" />
                    )}
                    Export WAV
                  </button>
                </div>
              </div>

              {/* Right: Dual-Trace FFT + Labeled Draggable EQ Nodes + Click-to-Fix Fault Pins + RMS Waveform */}
              <SpectrumDeck
                clipMeta={activeClipMeta}
                clipLabel={activeClipLabel}
                waveformPeaks={waveformPeaks}
                durationSec={durationSec}
                isPlaying={isPlaying}
                rawBypass={rawBypass}
                inspectorOpen={inspectorOpen}
                compiledGraph={compiledGraph}
                faultPins={faultPins}
                patchMarkers={patchMarkers}
                onSeek={handleSeek}
                onUpdateOpenUIVar={handleUpdateOpenUIVar}
                onFixFault={handleFixFault}
                onActiveStageChange={setActiveStageId}
              />
            </div>
          </section>

          {/* Compact Single-Row Prompt Console + ONE Non-Wrapping Starter Row (76px) */}
          <section
            data-tour="prompt-console"
            className={`rack-faceplate relative flex h-[76px] shrink-0 flex-col justify-between overflow-hidden rounded-xl border px-3 py-2 transition-all duration-200 ${
              isStreaming
                ? "prompt-console-working border-amber-400/80"
                : "border-[#2c303a]"
            }`}
          >
            {/* Animated top scan-sweep bar while OpenUI Gateway is generating */}
            {isStreaming && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-0 right-0 left-0 h-[2.5px] overflow-hidden bg-amber-500/15"
              >
                <div className="prompt-scan-bar h-full w-2/5 bg-gradient-to-r from-transparent via-amber-400 to-emerald-400" />
              </div>
            )}

            <form onSubmit={handlePromptSubmit} className="flex items-center gap-2">
              <div
                className={`rack-well flex h-[36px] min-w-0 flex-1 items-center gap-2 rounded-lg border px-2.5 transition-all ${
                  isStreaming
                    ? "border-amber-400/75 bg-amber-500/[0.06] shadow-[inset_0_0_16px_rgba(245,158,11,0.14)]"
                    : "border-[#2f3440] focus-within:border-amber-500/60"
                }`}
              >
                {isStreaming ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-emerald-400" />
                ) : (
                  <Wand2 className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                )}
                <input
                  ref={promptInputRef}
                  type="text"
                  value={promptInput}
                  onChange={(e) => setPromptInput(e.target.value)}
                  placeholder={
                    isStreaming
                      ? `OpenUI Gateway compiling “${activePromptLabel ?? "live rack"}”...`
                      : 'Describe any music beat or sound — "overcooked music", "lo-fi jazz beat", "1969 Apollo capsule"...'
                  }
                  className="min-w-0 flex-1 bg-transparent text-[12.5px] text-[#f4f1ea] placeholder-[#6c6f78] focus:outline-none"
                />

                {/* Live Gateway Phase & Speed Telemetry Pill inside the prompt box! */}
                {isStreaming && (
                  <span className="font-mono-tech flex shrink-0 items-center gap-1.5 rounded border border-emerald-400/50 bg-emerald-500/15 px-2 py-0.5 text-[9px] font-semibold tracking-wider text-emerald-200 uppercase">
                    <span className="h-1.5 w-1.5 animate-ping rounded-full bg-emerald-400" />
                    {streamPhase === "thinking"
                      ? `THINKING · ${(streamElapsedMs / 1000).toFixed(1)}s`
                      : `STREAMING · ${liveStreamSnippet.split("\n").filter((l) => l.trim()).length} LINES · ${(streamElapsedMs / 1000).toFixed(1)}s`}
                  </span>
                )}

                {/* LIVE EDIT / NEW RACK Mode Switch */}
                <div className="font-mono-tech flex shrink-0 items-center rounded border border-[#2a2f3a] bg-[#161920] p-0.5 text-[9px]">
                  <button
                    type="button"
                    onClick={() => setPromptMode("edit")}
                    title="Patch or add modules onto the current rack mid-loop"
                    className={`cursor-pointer rounded px-2 py-0.5 font-semibold tracking-wider uppercase transition-colors ${
                      promptMode === "edit"
                        ? "bg-amber-500/20 text-amber-300"
                        : "text-[#7c7972] hover:text-[#c7c3ba]"
                    }`}
                  >
                    Live Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setPromptMode("build")}
                    title="Start fresh — replace the rack with a brand-new chain from your prompt"
                    className={`cursor-pointer rounded px-2 py-0.5 font-semibold tracking-wider uppercase transition-colors ${
                      promptMode === "build"
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "text-[#7c7972] hover:text-[#c7c3ba]"
                    }`}
                  >
                    New Rack
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={handleUndoRack}
                disabled={rackHistory.length === 0}
                title={
                  rackHistory.length > 0
                    ? `Undo last rack change (⌘Z · ${rackHistory.length} saved)`
                    : "Undo last rack change (⌘Z)"
                }
                aria-label="Undo last rack change"
                className="hw-button flex h-[36px] w-[36px] shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[#323743] text-[#d8d4cb] transition-all hover:border-amber-500/50 hover:text-amber-200 disabled:cursor-not-allowed disabled:opacity-35"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>

              <button
                type="submit"
                disabled={isStreaming || !promptInput.trim()}
                className="font-display flex h-[36px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-amber-400/60 bg-gradient-to-b from-amber-500 to-amber-600 px-4 text-[11.5px] font-bold tracking-[0.08em] text-[#111214] uppercase shadow-[0_6px_18px_-6px_rgba(245,158,11,0.65)] transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {isStreaming ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Compiling…
                  </>
                ) : promptMode === "edit" ? (
                  <>
                    <Zap className="h-3.5 w-3.5 fill-current" />
                    Patch Live
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" />
                    Build Graph
                  </>
                )}
              </button>
            </form>

            {/* ONE subtle, non-wrapping row of 4 creative starter ideas */}
            <div className="flex items-center gap-1.5 overflow-x-auto whitespace-nowrap">
              <span className="font-mono-tech mr-0.5 shrink-0 text-[8.5px] font-semibold tracking-[0.14em] text-[#6d707a] uppercase">
                TRY:
              </span>
              {PROMPT_SUGGESTION_CHIPS.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  disabled={isStreaming}
                  onClick={() =>
                    void runRackRequest({
                      prompt: chip.prompt,
                      mode: chip.mode,
                      presetId: chip.presetId,
                      editId: chip.editId,
                    })
                  }
                  className="flex shrink-0 cursor-pointer items-center gap-1 rounded border border-[#2c313d] bg-[#15181e] px-2 py-[2px] text-[10.5px] text-[#c8c4bc] transition-all hover:border-amber-500/45 hover:bg-amber-500/10 hover:text-[#f4f1ea] disabled:opacity-45"
                >
                  <span
                    className={`font-mono-tech text-[8px] font-semibold ${
                      chip.mode === "edit" ? "text-amber-400" : "text-emerald-400"
                    }`}
                  >
                    {chip.tag}
                  </span>
                  <span>{chip.label}</span>
                </button>
              ))}
              <span className="font-mono-tech ml-auto hidden shrink-0 text-[8.5px] text-[#747885] xl:inline">
                DRAG SPECTRUM NODES · CLICK RED FAULT PINS TO PATCH LIVE
              </span>
            </div>
          </section>

          {/* Hero Centerpiece — Crisp ~320px 500-Series Studio Lunchbox (100% ABOVE THE FOLD!) */}
          <section
            data-tour="rack-bay"
            aria-label="OpenUI Dynamic 500-Series Studio Rack"
            className="min-h-0 flex-1 overflow-hidden"
          >
            <RackRuntimeContext.Provider value={rackRuntimeValue}>
              <Renderer.Root
                key={rackSessionKey}
                response={program}
                library={rackLibrary}
                isStreaming={isStreaming}
                initialState={stateOverrides}
                onParseResult={setParseResult}
                onError={setOpenuiErrors}
              >
                <DspStateBridge
                  parseResult={parseResult}
                  declaredDefaults={declaredDefaults}
                  onLiveGraphChange={handleLiveGraphChange}
                />
                <Renderer.Content className="h-full" />
              </Renderer.Root>
            </RackRuntimeContext.Provider>
          </section>
        </main>

        {/* Sleek Full-Height Right Inspector Drawer */}
        {inspectorOpen && (
          <OpenUIInspector
            program={program}
            isStreaming={isStreaming}
            streamPhase={streamPhase}
            streamElapsedMs={streamElapsedMs}
            liveStreamSnippet={liveStreamSnippet}
            activePromptLabel={activePromptLabel}
            activeModel={activeModel}
            streamMode={streamMode}
            patchedIds={patchedIds}
            patchGeneration={patchGeneration}
            lastPatchLineCount={lastPatchLineCount}
            liveNodeCount={liveNodeCount}
            liveState={liveState}
            parseResult={parseResult}
            errors={openuiErrors}
            onClose={() => setInspectorOpen(false)}
          />
        )}
      </div>

      {/* Minimal Interactive Step-by-Step Spotlight Guide */}
      {introOpen && (
        <SpotlightTour
          onDismiss={() => setIntroOpen(false)}
          onPlayDemo={() => {
            setIntroOpen(false);
            if (activeClipId !== "podcast-mic") {
              handleSelectDemoClip("podcast-mic");
            }
            if (programRef.current === CLEAN_SCRATCH_PROGRAM) {
              setRackSessionKey((k) => k + 1);
              setStateOverrides(undefined);
              setPatchedIds(new Set());
              setLastPatchLineCount(0);
              setProgram(PRESET_PROGRAMS["clean-podcast"]);
            }
            setRawBypass(true);
            dspEngine.setBypass(true);
            dspEngine.seek(0);
            autoEngageAtSecRef.current = 6.35;
            showToast("RAW MIC PLAYING · Rack kicks in at 6.4s (or press [B])");
            if (!isPlaying) {
              void handleTogglePlay();
            }
          }}
          onStartFromScratch={() => {
            setIntroOpen(false);
            autoEngageAtSecRef.current = null;
            abortRef.current?.abort();
            pushRackHistory(programRef.current, liveStateRef.current);
            setIsStreaming(false);
            setStreamPhase("idle");
            setRackSessionKey((k) => k + 1);
            setStateOverrides(undefined);
            setPatchedIds(new Set());
            setLastPatchLineCount(0);
            setPatchMarkers([]);
            setProgram(CLEAN_SCRATCH_PROGRAM);
            setRawBypass(false);
            dspEngine.setBypass(false);
            setPromptMode("build");
            showToast("Clean rack ready — type any sound below or drop in your own audio");
            window.setTimeout(() => promptInputRef.current?.focus(), 60);
          }}
        />
      )}

      {/* Top-Center Auto-Dismissing Studio Toast */}
      {statusToast && (
        <div className="font-mono-tech fixed top-[54px] left-1/2 z-50 -translate-x-1/2 rounded-md border border-amber-500/45 bg-[#161920]/95 px-3.5 py-1.5 text-[11px] text-amber-200 shadow-2xl backdrop-blur">
          {statusToast}
        </div>
      )}
    </div>
  );
}

export default App;
