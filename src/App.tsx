import { type OpenUIError, type ParseResult, Renderer } from "@openuidev/react-lang";
import {
  Code2,
  Download,
  HelpCircle,
  Loader2,
  Mic,
  Music2,
  Palette,
  Pause,
  Play,
  RotateCcw,
  Share2,
  Square,
  Undo2,
  Upload,
  Wand2,
  Zap,
} from "lucide-react";
import type React from "react";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { DEMO_CLIPS, type DemoClipId } from "./audio/demoClips";
import { dspEngine } from "./audio/dspEngine";
import {
  type AudioFaultPin,
  evaluateFaultPinStatus,
  type FaultEvaluationStatus,
} from "./audio/faultAnalyzer";
import {
  type CompiledGraphSpec,
  isCreativeFxGraph,
  summarizeCreativeTopology,
} from "./audio/graphCompiler";
import type { CompiledGrooveSpec } from "./audio/grooveConstants";
import { loopCommand, requestedLoop, wantsPassage } from "./audio/passage";
import { songDemoSpec } from "./audio/songCatalog";
import { useRecorder } from "./audio/useRecorder";
import { type TakeSource, useTake } from "./audio/useTake";
import { DspStateBridge } from "./components/DspStateBridge";
import { SpectrumDeck } from "./components/SpectrumDeck";
import { rackLibrary } from "./lib/openui";
import { classifyPromptMode } from "./lib/prompt-mode";
import { EMPTY_COMPILED_GRAPH, RackRuntimeContext } from "./lib/rack-context";
import {
  buildFaultPinPatch,
  CLEAN_SCRATCH_PROGRAM,
  type EditPatchId,
  extractStatementIds,
  PROMPT_SUGGESTION_CHIPS,
  STARTER_PODCAST_PROGRAM,
} from "./lib/rack-presets";
import { requestRack } from "./lib/rack-request";
import { readProgramScore, withProgramScore } from "./lib/score-edit";
import { programForTake } from "./lib/selection";
import { decodeRackFromHash, encodeRackToHash } from "./lib/share-hash";
import { shareLink, shareMetadata } from "./lib/share-preview";
import { SKIN_BY_ID } from "./lib/skins";
import { validateProgram } from "./lib/validateProgram";
import { useSkin } from "./lib/wsz/useSkin";

const Songbook = lazy(() => import("./components/Songbook").then((m) => ({ default: m.Songbook })));
const EarbudsModal = lazy(() =>
  import("./components/EarbudsModal").then((m) => ({ default: m.EarbudsModal })),
);
const OpenUIInspector = lazy(() =>
  import("./components/OpenUIInspector").then((m) => ({ default: m.OpenUIInspector })),
);
const SkinBrowserModal = lazy(() =>
  import("./components/SkinBrowserModal").then((m) => ({ default: m.SkinBrowserModal })),
);

const EARBUDS_SEEN_KEY = "racksmith-earbuds-sheet-v5";
const MAX_PROMPT_LENGTH = 500;

interface ProofMetrics {
  primaryLabel: string;
  beforeDb: number;
  afterDb: number;
  primaryStatus: FaultEvaluationStatus;
  clarityDeltaDb: number;
}

/** Single atomic undo snapshot keeping OpenUI program, $state, and audio source 100% synchronized. */
interface RackSnapshot {
  program: string;
  state: Record<string, unknown>;
  source: TakeSource;
  loop: boolean;
  raw: boolean;
  generated: CompiledGrooveSpec | null;
}

function extractModuleIdsFromSnippet(snippet: string): string[] {
  const ids: string[] = [];
  const re = /Module\(\s*"([^"]+)"/g;
  let match: RegExpExecArray | null = re.exec(snippet);
  while (match) {
    if (match[1]) ids.push(match[1]);
    match = re.exec(snippet);
  }
  return ids;
}

function formatMinSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, "0")}`;
}

function updateShareMetadata(url: URL) {
  const { title, canonical, tags } = shareMetadata(url);
  document.title = title;
  document.head.querySelector('link[rel="canonical"]')?.setAttribute("href", canonical);
  for (const [key, value] of Object.entries(tags)) {
    document.head
      .querySelector(`meta[property="${key}"],meta[name="${key}"]`)
      ?.setAttribute("content", value);
  }
}

export function App() {
  // Check for shared `#rack=...` link on initial load
  const initialShared = useMemo(() => {
    if (typeof window === "undefined") return null;
    const shared = decodeRackFromHash(window.location.hash);
    if (!shared) return null;
    if (
      window.location.hash.startsWith("#rack=v2.") &&
      !validateProgram(shared.program, { requireMusic: shared.clip === "generated" }).ok
    )
      return null;
    return shared;
  }, []);
  const [statusToast, setStatusToast] = useState<string | null>(null);
  const showToast = useCallback((msg: string) => setStatusToast(msg), []);
  const {
    take,
    loading: loadingClipId,
    looping,
    setLooping,
    includeTail,
    setIncludeTail,
    select,
    cancel,
    reattach,
    isPlaying,
  } = useTake(initialShared, showToast);
  const {
    clipId: activeClipId,
    name: customClipName,
    peaks: waveformPeaks,
    duration: durationSec,
    pins: faultPins,
  } = take;
  const [generatedGrooveMeta, setGeneratedGrooveMeta] = useState<CompiledGrooveSpec | null>(() =>
    initialShared?.program && (!initialShared.clip || initialShared.clip === "generated")
      ? (readProgramScore(initialShared.program)?.score ?? null)
      : null,
  );
  const matchingDemo = useMemo(
    () =>
      generatedGrooveMeta &&
      DEMO_CLIPS.find((clip) => songDemoSpec(clip.id)?.signature === generatedGrooveMeta.signature),
    [generatedGrooveMeta],
  );
  // On selection, reveal the row inside its own scroller without moving the page.
  const revealSource = useCallback((active: HTMLElement | null) => {
    const list = active?.parentElement;
    if (!list || !active) return;
    const box = list.getBoundingClientRect(),
      row = active.getBoundingClientRect();
    if (row.top < box.top + 4) list.scrollTop += row.top - box.top - 5;
    else if (row.bottom > box.bottom - 4) list.scrollTop += row.bottom - box.bottom + 5;
  }, []);
  const [songbookOpen, setSongbookOpen] = useState(false);
  const [referenceFile, setReferenceFile] = useState<File | null>(null);
  const [hasPlayedDemo, setHasPlayedDemo] = useState<boolean>(Boolean(initialShared));
  const [rawBypass, setRawBypass] = useState<boolean>(!!initialShared?.raw);
  const comparison = useSyncExternalStore(dspEngine.subscribeComparison, dspEngine.getComparison);
  const [demoRevealSecLeft, setDemoRevealSecLeft] = useState<number | null>(null);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);
  // OpenUI program & compiled WebAudio graph
  const [program, setProgram] = useState<string>(initialShared?.program ?? STARTER_PODCAST_PROGRAM);
  const [rackSessionKey, setRackSessionKey] = useState<number>(1);
  const [stateOverrides, setStateOverrides] = useState<Record<string, unknown> | undefined>(
    initialShared && Object.keys(initialShared.state).length > 0 ? initialShared.state : undefined,
  );
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [streamPhase, setStreamPhase] = useState<"idle" | "thinking" | "searching" | "streaming">(
    "idle",
  );
  const [streamElapsedMs, setStreamElapsedMs] = useState<number>(0);
  const [liveStreamSnippet, setLiveStreamSnippet] = useState<string>("");
  const [activePromptLabel, setActivePromptLabel] = useState<string | null>(null);
  const [activeModel, setActiveModel] = useState<string>("gpt-6.2-sol");
  const [streamMode, setStreamMode] = useState<"gateway" | "demo">("demo");
  const [parseResult, setParseResult] = useState<ParseResult | null>(null);
  const [openuiErrors, setOpenuiErrors] = useState<OpenUIError[]>([]);
  const [liveState, setLiveState] = useState<Record<string, unknown>>({});
  const [rackHistory, setRackHistory] = useState<RackSnapshot[]>([]);
  const [compiledGraph, setCompiledGraph] = useState<CompiledGraphSpec>(EMPTY_COMPILED_GRAPH);
  const [liveNodeCount, setLiveNodeCount] = useState<number>(0);

  // Live edit diff telemetry
  const [patchedIds, setPatchedIds] = useState<Set<string>>(new Set());
  const [patchGeneration, setPatchGeneration] = useState<number>(0);
  const [lastPatchLineCount, setLastPatchLineCount] = useState<number>(0);
  const [patchMarkers, setPatchMarkers] = useState<Array<{ pct: number; index: number }>>([]);
  const [activeStageId, setActiveStageId] = useState<string | null>(null);

  const [proof, setProof] = useState<ProofMetrics | null>(null);

  // Prompt bar, Inspector drawer, Skin selector & Help popover
  const [promptInput, setPromptInput] = useState<string>("");
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(false);
  const [helpOpen, setHelpOpen] = useState<boolean>(false);
  const [skinOpen, setSkinOpen] = useState<boolean>(false);
  const [earbudsOpen, setEarbudsOpen] = useState<boolean>(() => {
    if (typeof window === "undefined" || initialShared) return false;
    try {
      return !window.localStorage.getItem(EARBUDS_SEEN_KEY);
    } catch {
      return false;
    }
  });
  const handleCloseEarbuds = useCallback(() => {
    setEarbudsOpen(false);
    try {
      window.localStorage.setItem(EARBUDS_SEEN_KEY, "1");
    } catch {
      // ignore storage errors
    }
  }, []);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const promptInputRef = useRef<HTMLInputElement | null>(null);
  const helpPopoverRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const programRef = useRef<string>(program);
  programRef.current = program;
  const liveStateRef = useRef<Record<string, unknown>>(liveState);
  liveStateRef.current = liveState;
  const rackHistoryRef = useRef<RackSnapshot[]>(rackHistory);
  rackHistoryRef.current = rackHistory;
  const patchCounterRef = useRef<number>(0);
  const autoEngageAtSecRef = useRef<number | null>(null);

  const varSettersRef = useRef<Map<string, (val: number) => void>>(new Map());
  const registerVarSetter = useCallback((varName: string, setter: (value: number) => void) => {
    varSettersRef.current.set(varName, setter);
    return () => {
      if (varSettersRef.current.get(varName) === setter) varSettersRef.current.delete(varName);
    };
  }, []);

  const handleUpdateOpenUIVar = useCallback((varName: string, value: number) => {
    varSettersRef.current.get(varName)?.(value);
  }, []);

  const activeClipMeta = useMemo(
    () =>
      activeClipId === "custom" || activeClipId === "generated"
        ? null
        : (DEMO_CLIPS.find((c) => c.id === activeClipId) ?? null),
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

  useEffect(() => {
    if (!statusToast) return;
    const t = window.setTimeout(() => setStatusToast(null), 3000);
    return () => window.clearTimeout(t);
  }, [statusToast]);

  const { skin, wszSkin, isLoadingSkin, browserProps, handleUploadWszFile } = useSkin(
    initialShared?.skin,
    skinOpen,
    setSkinOpen,
    showToast,
  );

  // Close help popover on click outside or Escape
  useEffect(() => {
    if (!helpOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (helpPopoverRef.current && !helpPopoverRef.current.contains(target)) {
        setHelpOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setHelpOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [helpOpen]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/rack/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { mode?: "gateway" | "demo"; model?: string } | null) => {
        if (cancelled || !data) return;
        if (data.mode === "gateway" || data.mode === "demo") setStreamMode(data.mode);
        if (data.model) setActiveModel(data.model);
      })
      .catch(() => {
        if (!cancelled) setStreamMode("demo");
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // The proof readout is a measurement, not the predicted transfer curve in the plot.
  useEffect(() => {
    const pin = faultPins[0];
    if (!pin || isCreativeRack || rawBypass || !isPlaying) {
      setProof(null);
      return;
    }
    const refresh = () => {
      const levels = dspEngine.getPinLevels(pin.hz);
      if (!levels) {
        setProof(null);
        return;
      }
      const metrics = dspEngine.getTelemetry();
      setProof({
        primaryLabel: pin.shortLabel,
        beforeDb: Math.round(levels.beforeDb),
        afterDb: Math.round(levels.afterDb),
        primaryStatus: evaluateFaultPinStatus(pin, levels.afterDb - levels.beforeDb, false).status,
        clarityDeltaDb: Number((metrics.postClarityDb - metrics.preClarityDb).toFixed(1)),
      });
    };
    refresh();
    const timer = window.setInterval(refresh, 180);
    return () => window.clearInterval(timer);
  }, [isCreativeRack, isPlaying, rawBypass, faultPins]);

  // Synchronized Podcast Mic demo reveal: starts RAW -> engages PROCESSED right at 6.35s
  useEffect(() => {
    if (!isPlaying) return;
    const id = window.setInterval(() => {
      const cue = autoEngageAtSecRef.current;
      if (cue === null) {
        setDemoRevealSecLeft((prev) => (prev === null ? prev : null));
        return;
      }
      const remaining = cue - dspEngine.getTelemetry().currentTime;
      if (remaining <= 0) {
        autoEngageAtSecRef.current = null;
        setDemoRevealSecLeft(null);
        setRawBypass(false);
        dspEngine.setBypass(false);
        showToast("Rack engaged. Press [B] anytime to compare Raw vs Processed");
      } else {
        setDemoRevealSecLeft(remaining);
      }
    }, 80);
    return () => window.clearInterval(id);
  }, [isPlaying, showToast]);

  const handleEngageNow = useCallback(() => {
    autoEngageAtSecRef.current = null;
    setDemoRevealSecLeft(null);
    setRawBypass(false);
    dspEngine.setBypass(false);
  }, []);

  const handleCompare = useCallback(
    async (id: string) => {
      if (dspEngine.getComparison()?.stageId === id) {
        dspEngine.endComparison();
        return;
      }
      handleEngageNow();
      setHasPlayedDemo(true);
      if (!dspEngine.getIsPlaying()) {
        await dspEngine.play();
      }
      await dspEngine.compareWithout(id);
    },
    [handleEngageNow],
  );

  const handleStageToggle = useCallback(
    (id: string, binding: string | null, bypassed: boolean) => {
      dspEngine.endComparison();
      setHasPlayedDemo(true);
      if (rawBypass) handleEngageNow();
      const key = binding ?? `$bypass_${id}`;
      if (!binding) setStateOverrides((prev) => ({ ...prev, [key]: bypassed }));
    },
    [handleEngageNow, rawBypass],
  );

  const handleTogglePlay = useCallback(async () => {
    if (!durationSec || reattach || loadingClipId) return;
    if (!isPlaying && !hasPlayedDemo && activeClipId === "podcast-mic" && !isCreativeRack) {
      setHasPlayedDemo(true);
      setRawBypass(true);
      dspEngine.setBypass(true);
      dspEngine.seek(0);
      autoEngageAtSecRef.current = 6.35;
      setDemoRevealSecLeft(6.35);
      showToast("Playing raw mic. Studio rack engages at 6.4s (press [B] anytime)");
    } else {
      setHasPlayedDemo(true);
    }
    await dspEngine.togglePlay();
    setLiveNodeCount(dspEngine.getInstantiatedNodeCount());
  }, [
    activeClipId,
    durationSec,
    reattach,
    loadingClipId,
    hasPlayedDemo,
    isCreativeRack,
    isPlaying,
    showToast,
  ]);

  const handleToggleBypass = useCallback(() => {
    autoEngageAtSecRef.current = null;
    setDemoRevealSecLeft(null);
    setRawBypass((prev) => {
      const next = !prev;
      dspEngine.setBypass(next);
      return next;
    });
  }, []);

  const stopRequest = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
    setStreamPhase("idle");
  }, []);
  useEffect(() => () => abortRef.current?.abort(), []);

  const snapshot = useCallback(
    (): RackSnapshot => ({
      program: programRef.current,
      state: { ...liveStateRef.current },
      raw: rawBypass && autoEngageAtSecRef.current === null,
      loop: looping,
      generated: generatedGrooveMeta,
      source: {
        clipId: take.clipId,
        name: take.name,
        score: take.score,
        buffer: take.clipId === "custom" && !reattach ? dspEngine.getCurrentBuffer() : null,
      },
    }),
    [take, looping, rawBypass, generatedGrooveMeta, reattach],
  );
  const remember = useCallback((snap: RackSnapshot) => {
    setRackHistory((list) => [...list.slice(-9), snap]);
  }, []);

  const install = useCallback(
    (next: string, state?: Record<string, unknown>) => {
      setRackSessionKey((k) => k + 1);
      setStateOverrides(state);
      setProgram(next);
      setLiveStreamSnippet("");
      setPatchedIds(new Set());
      setLastPatchLineCount(0);
      setPatchMarkers([]);
      setHasPlayedDemo(true);
      if (autoEngageAtSecRef.current !== null) {
        handleEngageNow();
        setStatusToast(null);
      }
    },
    [handleEngageNow],
  );

  const changeTake = useCallback(
    async (next: TakeSource, play = false, keepPosition = false) => {
      stopRequest();
      const prior = snapshot();
      const score = next.score ?? songDemoSpec(next.clipId) ?? null;
      const target = programForTake(prior.program, prior.state, score, next.clipId);
      const checked = validateProgram(target.program);
      if (!checked.ok) {
        showToast(checked.error ?? "Unable to select that source.");
        return;
      }
      if (next.clipId === "generated" && !score) {
        showToast("Choose a song or reference first.");
        return;
      }
      await select(
        { ...next, score },
        {
          play,
          keepPositionFrom: keepPosition ? prior.source.score : undefined,
          loop: keepPosition || (reattach && next.clipId === "custom") ? prior.loop : undefined,
          onCommit: () => {
            remember(prior);
            if (next.clipId === "generated") setGeneratedGrooveMeta(score);
            install(target.program, target.state ? liveStateRef.current : undefined);
            if (play) handleEngageNow();
          },
        },
      );
    },
    [snapshot, remember, select, install, stopRequest, showToast, handleEngageNow, reattach],
  );

  const handleLoadAudioBlob = useCallback(
    (file: Blob, name: string, play = false) => changeTake({ clipId: "custom", name, file }, play),
    [changeTake],
  );
  const {
    toggle: handleToggleMicRecord,
    status: micStatus,
    elapsed: micElapsedSec,
  } = useRecorder((blob) => void handleLoadAudioBlob(blob, "My Mic Take", true), showToast);
  const isRecordingMic = micStatus !== "idle";
  const pending = !!loadingClipId || isStreaming || isRecordingMic;
  const handleSelectDemoClip = (clipId: DemoClipId) => {
    if (isRecordingMic) return;
    void changeTake({ clipId });
  };
  const handleSelectGeneratedGroove = () => {
    if (!generatedGrooveMeta || isRecordingMic) return;
    void changeTake({ clipId: "generated", score: generatedGrooveMeta });
  };
  const loadFile = useCallback(
    (file: File) => {
      if (isRecordingMic || songbookOpen) return;
      if (/\.(mid|midi)$/i.test(file.name)) {
        setReferenceFile(file);
        setSongbookOpen(true);
      } else void handleLoadAudioBlob(file, file.name);
    },
    [handleLoadAudioBlob, isRecordingMic, songbookOpen],
  );

  const handleExportWav = useCallback(async () => {
    if (isExporting || pending || reattach || !durationSec) return;
    setIsExporting(true);
    try {
      const blob = await dspEngine.exportProcessedWav({ includeTail });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const slug =
        activeClipId === "custom"
          ? (customClipName ?? "clip")
              .replace(/\.[^.]+$/, "")
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-")
          : activeClipId === "generated"
            ? (generatedGrooveMeta?.title ?? "ai-groove").toLowerCase().replace(/[^a-z0-9]+/g, "-")
            : activeClipId;
      a.href = url;
      a.download = `racksmith-${slug}-${rawBypass ? "raw" : "processed"}.wav`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(`Exported 16-bit ${rawBypass ? "raw" : "processed"} WAV`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "WAV export failed");
    } finally {
      setIsExporting(false);
    }
  }, [
    activeClipId,
    customClipName,
    generatedGrooveMeta,
    isExporting,
    rawBypass,
    showToast,
    includeTail,
    pending,
    reattach,
    durationSec,
  ]);

  const handleShareRack = useCallback(async () => {
    const shareSkin =
      wszSkin?.source.kind === "curated" || wszSkin?.source.kind === "museum"
        ? `wsz:${wszSkin.source.md5}`
        : !wszSkin
          ? skin
          : undefined;
    if (pending) return;
    const omittedSkin = !!wszSkin && !shareSkin;
    const privateAudio = activeClipId === "custom";
    try {
      const hash = encodeRackToHash(programRef.current, liveStateRef.current, shareSkin, {
        clip: activeClipId,
        loop: looping,
        raw: rawBypass && autoEngageAtSecRef.current === null,
        tail: includeTail,
        omittedSkin,
      });
      const shareUrl = shareLink(
        window.location.origin,
        hash,
        privateAudio
          ? "Rack only"
          : (take.score?.title ?? activeClipMeta?.shortName ?? parseResult?.root?.props.title),
        take.score?.bpm,
      );
      window.history.replaceState(null, "", shareUrl);
      updateShareMetadata(new URL(shareUrl));
      const note =
        (privateAudio ? " Rack only. Reattach local audio." : "") +
        (omittedSkin ? " Private skin omitted." : "");
      try {
        await navigator.clipboard.writeText(shareUrl);
        showToast(`Link copied.${note}`);
      } catch {
        showToast(`Copy the link from the address bar.${note}`);
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not create the share link.");
    }
  }, [
    pending,
    take,
    rawBypass,
    looping,
    activeClipId,
    activeClipMeta,
    parseResult,
    showToast,
    skin,
    wszSkin,
    includeTail,
  ]);

  const handleUndoRack = useCallback(() => {
    const list = rackHistoryRef.current;
    const last = list.at(-1);
    if (!last || isRecordingMic) return;
    stopRequest();
    const restore = () => {
      setRackHistory((list) => list.slice(0, -1));
      install(last.program, last.state);
      setGeneratedGrooveMeta(last.generated);
      setRawBypass(last.raw);
      dspEngine.setBypass(last.raw);
      setLooping(last.loop);
      showToast("Restored previous rack and audio.");
    };
    if (
      last.source.clipId === take.clipId &&
      last.source.score?.signature === take.score?.signature &&
      (take.clipId !== "custom" || last.source.buffer === dspEngine.getCurrentBuffer())
    ) {
      cancel();
      restore();
    } else void select(last.source, { loop: last.loop, onCommit: restore });
  }, [install, select, cancel, setLooping, stopRequest, take, showToast, isRecordingMic]);

  const handleResetBlank = useCallback(() => {
    if (isRecordingMic || (!take.duration && !reattach)) return;
    stopRequest();
    cancel();
    dspEngine.pause();
    remember(snapshot());
    install(
      take.score ? withProgramScore(CLEAN_SCRATCH_PROGRAM, take.score) : CLEAN_SCRATCH_PROGRAM,
    );
    handleEngageNow();
    showToast("Cleared the effects. Your audio is still loaded.");
    window.setTimeout(() => promptInputRef.current?.focus(), 40);
  }, [
    snapshot,
    remember,
    take,
    cancel,
    install,
    handleEngageNow,
    showToast,
    stopRequest,
    isRecordingMic,
    reattach,
  ]);

  // Keyboard shortcuts: Space = Play, B = Bypass, I = Inspector, Cmd/Ctrl+Z = Undo
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.repeat ||
        e.altKey ||
        skinOpen ||
        earbudsOpen ||
        helpOpen ||
        songbookOpen ||
        isRecordingMic ||
        document.querySelector('[aria-modal="true"], dialog[open]')
      )
        return;
      if (e.key === "Escape") {
        dspEngine.endComparison();
        return;
      }
      const target = e.target instanceof Element ? e.target : null;
      if (
        target?.closest(
          'input:not([type="checkbox"]):not([type="button"]), textarea, select, [contenteditable="true"], [role="textbox"], [role="dialog"]',
        )
      )
        return;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
        if (rackHistory.length > 0) {
          e.preventDefault();
          handleUndoRack();
        }
        return;
      }
      if (e.metaKey || e.ctrlKey) return;
      const control = target?.closest(
        'button, a, input, summary, [data-effect-controls], [role="button"], [role="switch"], [role="slider"], [role="listbox"]',
      );
      // Keep B available after clicking Play or Processed. Space still activates the focused button.
      if (e.key === "b" || e.key === "B") {
        if (control && !control.matches(".transport-play, .transport-monitor")) return;
        e.preventDefault();
        handleToggleBypass();
        return;
      }
      if (control) return;
      if (e.code === "Space") {
        e.preventDefault();
        if (reattach || loadingClipId) return;
        void handleTogglePlay();
      } else if (e.key === "i" || e.key === "I") {
        e.preventDefault();
        setInspectorOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    handleToggleBypass,
    handleTogglePlay,
    handleUndoRack,
    rackHistory.length,
    skinOpen,
    earbudsOpen,
    helpOpen,
    songbookOpen,
    isRecordingMic,
    reattach,
    loadingClipId,
  ]);

  const runRackRequest = useCallback(
    async (opts: {
      prompt: string;
      mode?: "build" | "edit" | "auto";
      editId?: EditPatchId;
      patch?: string;
    }) => {
      const text = opts.prompt.trim();
      if (!text || isRecordingMic) return;
      if (text.length > MAX_PROMPT_LENGTH) {
        showToast(`Keep prompts under ${MAX_PROMPT_LENGTH} characters.`);
        return;
      }
      dspEngine.endComparison();
      stopRequest();
      if (loadingClipId) cancel();
      const loop = loopCommand(text);
      if (loop !== undefined && !opts.editId && !opts.patch) {
        const current = snapshot();
        if (current.loop !== loop) {
          remember(current);
          setLooping(loop);
        }
        showToast(loop ? "Loop on." : "Loop off. Plays through once.");
        return;
      }
      const controller = new AbortController();
      abortRef.current = controller;
      const base = programRef.current;
      const mode = opts.mode && opts.mode !== "auto" ? opts.mode : classifyPromptMode(text, base);
      const previous = snapshot();
      setIsStreaming(true);
      setStreamPhase("thinking");
      setStreamElapsedMs(0);
      setLiveStreamSnippet("");
      setActivePromptLabel(text);
      const started = performance.now();
      const timer = window.setInterval(
        () => setStreamElapsedMs(Math.round(performance.now() - started)),
        120,
      );
      try {
        const result = await requestRack({
          prompt: text,
          mode,
          currentProgram: base,
          editId: opts.editId,
          patch: opts.patch,
          signal: controller.signal,
          liveState: liveStateRef.current,
          clipContext: take.score
            ? `${take.score.title} (${take.score.bpm} BPM)`
            : (activeClipMeta?.name ?? "Local audio"),
          onProgress: (phase, partial) => {
            if (controller.signal.aborted) return;
            setStreamPhase(phase);
            setLiveStreamSnippet(partial);
          },
        });
        if (controller.signal.aborted) return;
        let next = result.program;
        const score = readProgramScore(next)?.score;
        if (!score && take.score) next = withProgramScore(next, take.score);
        if (score && mode === "arrange") next = withProgramScore(next, score);
        const passage = mode === "arrange" && wantsPassage(text);
        const audition = passage && /\b(?:play|hear|listen|loop|repeat|start)\b/i.test(text);
        if (passage && score && score.signature === previous.source.score?.signature) {
          const repeat = requestedLoop(text);
          if (repeat !== undefined && previous.loop !== repeat) {
            remember(previous);
            setLooping(repeat);
          }
          if (audition) {
            dspEngine.seek(0);
            if (!dspEngine.getIsPlaying()) await dspEngine.play();
          }
          showToast(`${score.title} · ${score.bpm} BPM`);
          return;
        }
        const commit = () => {
          if (controller.signal.aborted) return;
          remember({ ...previous, state: { ...liveStateRef.current } });
          const values = result.isEdit ? { ...liveStateRef.current, ...result.changes } : undefined;
          install(next, values);
          if (result.isEdit) {
            const touched = [
              ...extractStatementIds(result.code).filter((id) => id !== "root"),
              ...extractModuleIdsFromSnippet(result.code),
            ];
            setPatchedIds(new Set(touched));
            setLastPatchLineCount(result.code.split("\n").filter((l) => l.trim()).length);
            setPatchGeneration((g) => g + 1);
            const index = ++patchCounterRef.current;
            if (dspEngine.getIsPlaying())
              setPatchMarkers([{ pct: dspEngine.getTelemetry().progress * 100, index }]);
          }
          if (score && mode !== "edit") setGeneratedGrooveMeta(score);
          setStreamMode(result.gateway ? "gateway" : "demo");
          if (result.model) setActiveModel(result.model);
          handleEngageNow();
          if (result.kind === "sketch")
            showToast(
              "Original local sketch · " +
                score?.title +
                (result.fallback ? " · model unavailable" : ""),
            );
          else if (score && mode !== "edit")
            showToast(
              (result.kind === "catalog" ? "Songbook · " : "") +
                score.title +
                " · " +
                score.bpm +
                " BPM · " +
                score.instrument,
            );
          else if (result.fallback)
            showToast("Applied a local rack while the model was unavailable.");
        };
        if (score && mode !== "edit") {
          const edit = mode === "arrange";
          await select(
            { clipId: "generated", score },
            {
              play: !edit || audition,
              keepPositionFrom: edit && !passage ? previous.source.score : undefined,
              loop: edit ? (requestedLoop(text) ?? previous.loop) : undefined,
              onCommit: commit,
            },
          );
        } else commit();
      } catch (error) {
        if (!controller.signal.aborted) {
          showToast(error instanceof Error ? error.message : "Kept your current rack.");
          if (!opts.editId && !opts.patch) setPromptInput((current) => current || text);
        }
      } finally {
        window.clearInterval(timer);
        if (abortRef.current === controller) {
          abortRef.current = null;
          setStreamElapsedMs(Math.round(performance.now() - started));
          setIsStreaming(false);
          setStreamPhase("idle");
        }
      }
    },
    [
      activeClipMeta,
      take,
      snapshot,
      remember,
      install,
      select,
      handleEngageNow,
      showToast,
      stopRequest,
      cancel,
      loadingClipId,
      isRecordingMic,
      setLooping,
    ],
  );

  const handlePromptSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!promptInput.trim() || pending) return;
    const text = promptInput.trim();
    setPromptInput("");
    void runRackRequest({ prompt: text, mode: "auto" });
  };

  const handleFixFault = useCallback(
    (pin: AudioFaultPin) => {
      if (!pending)
        void runRackRequest({
          prompt: pin.patchPrompt,
          mode: "edit",
          patch: buildFaultPinPatch(programRef.current, pin),
        });
    },
    [pending, runRackRequest],
  );

  const handleSeek = useCallback((sec: number) => {
    dspEngine.seek(sec);
  }, []);

  const handleLiveGraphChange = useCallback(
    (nextState: Record<string, unknown>, nextGraph: CompiledGraphSpec, nextNodes: number) => {
      liveStateRef.current = nextState;
      setLiveState(nextState);
      setCompiledGraph(nextGraph);
      setLiveNodeCount(nextNodes);
    },
    [],
  );

  const activeCanvasPalette = useMemo(
    () => wszSkin?.canvas ?? SKIN_BY_ID[skin].canvas,
    [skin, wszSkin],
  );

  const rackRuntimeValue = useMemo(
    () => ({
      patchedIds,
      patchGeneration,
      declaredDefaults,
      rawBypass,
      comparison,
      canCompare: !pending && !reattach && durationSec > 0,
      onCompare: handleCompare,
      onStageToggle: handleStageToggle,
      isPlaying,
      isStreaming,
      compiledGraph,
      liveNodeCount,
      registerVarSetter,
      activeStageId,
      skin,
      wszSkin,
      canvasPalette: activeCanvasPalette,
      demoRevealSecLeft,
      onEngageNow: handleEngageNow,
    }),
    [
      activeCanvasPalette,
      pending,
      reattach,
      durationSec,
      activeStageId,
      compiledGraph,
      comparison,
      declaredDefaults,
      demoRevealSecLeft,
      handleCompare,
      handleStageToggle,
      handleEngageNow,
      isPlaying,
      isStreaming,
      liveNodeCount,
      patchGeneration,
      patchedIds,
      rawBypass,
      registerVarSetter,
      skin,
      wszSkin,
    ],
  );

  // Global file drag-and-drop onto studio workspace (accepts audio files OR .wsz Winamp skins!)
  useEffect(() => {
    const onDragOver = (e: DragEvent) => {
      e.preventDefault();
      setIsDraggingFile(true);
    };
    const onDragLeave = (e: DragEvent) => {
      if (e.relatedTarget === null) setIsDraggingFile(false);
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      setIsDraggingFile(false);
      const f = e.dataTransfer?.files?.[0];
      if (!f) return;
      const lower = f.name.toLowerCase();
      if (lower.endsWith(".wsz") || lower.endsWith(".zip")) {
        void handleUploadWszFile(f);
      } else {
        loadFile(f);
      }
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [loadFile, handleUploadWszFile]);

  const activeClipLabel = reattach
    ? "Rack only · Attach your own audio"
    : activeClipMeta
      ? `${activeClipMeta.shortName} · ${activeClipMeta.issueTag}`
      : activeClipId === "generated" && generatedGrooveMeta
        ? `${generatedGrooveMeta.title} · ${generatedGrooveMeta.bpm} BPM`
        : (customClipName ?? "Custom Audio");

  const isLightSkin = activeCanvasPalette.isLight;
  const isBurnChatSkin = !wszSkin && skin === "burn-the-chat";

  return (
    <div
      data-skin={wszSkin ? "wsz" : skin}
      className="studio-chassis relative flex min-h-screen w-full flex-col lg:h-screen lg:overflow-hidden"
    >
      {isDraggingFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm">
          <div className="rack-faceplate flex flex-col items-center gap-2 border-2 border-dashed border-amber-400/80 px-10 py-8 shadow-2xl">
            <Upload className="h-9 w-9 text-amber-400" />
            <p className="font-display hw-text-primary text-base font-bold">
              Drop audio, MIDI or a Winamp skin onto RackSmith
            </p>
          </div>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac,.mid,.midi"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) loadFile(f);
          e.target.value = "";
        }}
      />

      <header className="studio-header relative z-50 flex h-[44px] shrink-0 items-center justify-between gap-2 border-b px-2 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <h1 className="w-[158px] min-w-0">
            <img
              src="/art/racksmith.svg"
              alt="RackSmith"
              width="900"
              height="196"
              fetchPriority="high"
              className="block h-auto w-full"
            />
          </h1>
          <span
            className={`font-mono-tech hidden shrink-0 items-center gap-1.5 rounded border px-2 py-0.5 text-[9px] font-semibold tracking-wider uppercase md:flex ${
              isBurnChatSkin
                ? "border-[1.5px] border-[#140d0a] bg-[#fff3e1] text-[#140d0a] shadow-[2px_2px_0_#140d0a]"
                : openuiErrors.length === 0
                  ? isLightSkin
                    ? "border-emerald-600/35 bg-emerald-600/10 text-emerald-800"
                    : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                  : "border-red-500/40 bg-red-500/15 text-red-400"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${openuiErrors.length === 0 ? "bg-emerald-500" : "bg-red-500"}`}
            />
            {stmtCount} AST · {liveNodeCount} DSP NODES
          </span>
        </div>

        {/* Center Honest Proof / Creative Topology Summary (large screens) */}
        <div className="font-mono-tech hw-chip hidden items-center gap-2.5 rounded-md border px-2.5 py-1 text-[9.5px] xl:flex">
          {rawBypass ? (
            <span className="font-semibold text-red-500 uppercase">BYPASSED · RAW INPUT</span>
          ) : isCreativeRack && creativeSummary ? (
            <>
              <span className="font-semibold text-amber-500">
                {creativeSummary.stageCount} STAGES
              </span>
              <span className="hw-border h-3 w-px border-l" />
              <span className={isLightSkin ? "text-sky-700" : "text-cyan-200"}>
                {creativeSummary.bandwidthLabel}
              </span>
              <span className="hw-border h-3 w-px border-l" />
              <span
                className={
                  isLightSkin ? "font-semibold text-emerald-700" : "font-semibold text-emerald-300"
                }
              >
                {creativeSummary.fxTag}
              </span>
            </>
          ) : !proof ? (
            <span className="hw-text-muted uppercase">
              {faultPins.length
                ? isPlaying
                  ? "Measuring input…"
                  : `Play to measure ${faultPins[0]?.shortLabel}`
                : take.score
                  ? `${take.score.bpm} BPM · ${take.score.meter} · ${take.score.instrument}`
                  : "No repair suggested"}
            </span>
          ) : (
            <>
              <span className="hw-text-muted uppercase">{proof.primaryLabel}</span>
              <span className="hw-text-secondary">
                {proof.beforeDb} →{" "}
                <strong
                  className={
                    proof.primaryStatus === "resolved"
                      ? isLightSkin
                        ? "text-emerald-700"
                        : "text-emerald-300"
                      : proof.primaryStatus === "worsened"
                        ? "text-red-500"
                        : "text-amber-500"
                  }
                >
                  {proof.afterDb} dB
                </strong>
              </span>
              <span className="hw-border h-3 w-px border-l" />
              <span className="hw-text-muted">
                CLARITY{" "}
                <strong
                  className={
                    proof.clarityDeltaDb >= 0
                      ? isLightSkin
                        ? "text-emerald-700"
                        : "text-emerald-300"
                      : "text-amber-500"
                  }
                >
                  {proof.clarityDeltaDb >= 0 ? "+" : ""}
                  {proof.clarityDeltaDb.toFixed(1)} dB
                </strong>
              </span>
            </>
          )}
        </div>

        <div className="relative flex shrink-0 items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            onClick={(event) => {
              event.currentTarget.focus({ preventScroll: true });
              setSkinOpen(true);
              setHelpOpen(false);
            }}
            aria-label="Themes"
            aria-haspopup="dialog"
            aria-expanded={skinOpen}
            title="Switch hardware themes or browse Winamp skins"
            className={`hw-button font-mono-tech flex cursor-pointer items-center gap-1.5 border px-2 py-1 text-[9.5px] font-semibold tracking-wider uppercase ${
              skinOpen || wszSkin ? "border-amber-400" : ""
            }`}
          >
            {isLoadingSkin ? (
              <Loader2 className="h-3 w-3 animate-spin text-amber-500" />
            ) : wszSkin ? (
              <span
                className="flex h-3 w-3 shrink-0 items-center justify-center rounded-sm border border-black/40"
                style={{ backgroundColor: wszSkin.swatch }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: wszSkin.accentSwatch }}
                />
              </span>
            ) : (
              <Palette className="h-3 w-3 text-amber-500" />
            )}
            <span>Themes</span>
          </button>

          <button
            type="button"
            disabled={pending || isLoadingSkin}
            onClick={() => void handleShareRack()}
            className="hw-button font-mono-tech flex cursor-pointer items-center gap-1 border px-2 py-1 text-[9.5px] font-semibold tracking-wider uppercase hover:border-amber-400/60"
            aria-label="Share"
            title="Copy shareable link with this exact live rack & knob settings"
          >
            <Share2 className="h-3 w-3 text-amber-500" />
            <span className="hidden sm:inline">Share</span>
          </button>

          <div ref={helpPopoverRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setHelpOpen((v) => !v);
                setSkinOpen(false);
              }}
              aria-label="Keyboard shortcuts and tips"
              className={`hw-button font-mono-tech flex cursor-pointer items-center justify-center border px-2 py-1 text-[9.5px] font-semibold uppercase ${
                helpOpen ? "border-amber-400" : ""
              }`}
            >
              <HelpCircle className="h-3.5 w-3.5 text-amber-500" />
            </button>

            {helpOpen && (
              <div className="rack-faceplate font-mono-tech absolute top-9 right-0 z-50 w-[264px] border p-3 text-[10.5px] shadow-2xl">
                <p className="font-display hw-text-primary mb-2 text-[12px] font-bold">
                  Quick Controls
                </p>
                <ul className="hw-text-secondary space-y-1.5 text-[10px]">
                  <li>
                    <span className="font-semibold text-amber-500">Space</span> · Play / Pause loop
                  </li>
                  <li>
                    <span className="font-semibold text-emerald-500">B</span> · Compare Raw vs.
                    Processed
                  </li>
                  <li>
                    <span className="font-semibold text-amber-500">A/B</span> · Hear the mix without
                    one effect at matched loudness. Press again or Esc to return. Use On/Off to keep
                    a change.
                  </li>
                  <li>
                    <span className="font-semibold text-cyan-500">I</span> · Toggle OpenUI Compiler
                    code
                  </li>
                  <li>
                    <span className="font-semibold text-amber-500">⌘Z</span> · Undo rack &amp; audio
                    change
                  </li>
                  <li className="hw-text-muted pt-1">
                    Drag knobs &amp; vertical faders (Shift for fine, double-click to reset). Drag
                    EQ dots on the spectrum or click red ⚡ fault pins.
                  </li>
                </ul>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setInspectorOpen((v) => !v)}
            className={`hw-button font-mono-tech flex cursor-pointer items-center gap-1.5 border px-2 py-1 text-[9.5px] font-semibold tracking-wider uppercase ${
              inspectorOpen ? "border-amber-400" : ""
            }`}
            aria-label="Inspector"
            title="Toggle OpenUI Compiler & live AST diff (I)"
          >
            <Code2 className="h-3.5 w-3.5 text-amber-500" />
            <span className="hidden sm:inline">Inspector</span>
          </button>
        </div>
      </header>

      {/* Main Studio Body + Optional Inspector Drawer */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row lg:overflow-hidden">
        <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 p-2.5 lg:overflow-hidden">
          {/* Top Deck: Responsive Stack on Mobile/Tablet, Dynamic 31vh Side-by-Side on Laptop/Desktop */}
          <section className="rack-faceplate studio-top-deck shrink-0 border p-2.5">
            <div className="flex h-full min-h-0 flex-col gap-2.5 lg:grid lg:grid-cols-[260px_minmax(0,1fr)]">
              {/* Transport, A/B Bypass, Audio Source Bus, Mic Record / Load / Export */}
              <div data-tour="transport" className="flex min-h-0 flex-col justify-between gap-1.5">
                <div className="grid shrink-0 grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={isRecordingMic || !!loadingClipId || reattach || !durationSec}
                    onClick={() => void handleTogglePlay()}
                    data-highlight={!wszSkin && (isPlaying || !hasPlayedDemo || isBurnChatSkin)}
                    className="hw-button transport-play flex h-[40px] cursor-pointer items-center justify-center gap-1.5 border"
                  >
                    {wszSkin &&
                    (isPlaying
                      ? wszSkin.sprites.transport.pause
                      : wszSkin.sprites.transport.play) ? (
                      <img
                        src={
                          isPlaying
                            ? wszSkin.sprites.transport.pause
                            : wszSkin.sprites.transport.play
                        }
                        alt=""
                        aria-hidden="true"
                        className="wsz-pixel h-[22px] w-auto shrink-0"
                      />
                    ) : isPlaying ? (
                      <Pause className="h-3.5 w-3.5 fill-current" />
                    ) : (
                      <Play className="h-3.5 w-3.5 fill-current" />
                    )}
                    <span className="font-display text-[11px] font-bold tracking-[0.06em] uppercase">
                      {loadingClipId
                        ? "Loading…"
                        : reattach
                          ? "Load audio"
                          : isPlaying
                            ? "Pause"
                            : !hasPlayedDemo
                              ? "Play Demo"
                              : "Play"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleBypass}
                    className="hw-button transport-monitor flex h-[40px] cursor-pointer items-center justify-center gap-2 border"
                    aria-pressed={!rawBypass}
                    aria-keyshortcuts="B"
                    title="Instant A/B compare: Raw vs Processed (B)"
                  >
                    <span className="font-display text-[11px] font-bold tracking-[0.06em] uppercase">
                      {rawBypass ? "Raw Input" : "Processed"}
                    </span>
                  </button>
                </div>

                {/* Current selection and demo clips */}
                <section
                  aria-label="Audio sources"
                  className="rack-well notes-scroll flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto border p-1.5"
                >
                  {generatedGrooveMeta && (!matchingDemo || activeClipId === "generated") && (
                    <button
                      type="button"
                      key={generatedGrooveMeta.title}
                      ref={activeClipId === "generated" ? revealSource : undefined}
                      aria-current={activeClipId === "generated"}
                      disabled={isRecordingMic}
                      onClick={handleSelectGeneratedGroove}
                      className={`flex h-[25px] cursor-pointer items-center justify-between gap-2 rounded border px-2 text-left ${
                        activeClipId === "generated"
                          ? isLightSkin
                            ? "border-sky-600/70 bg-sky-500/15 text-sky-950"
                            : "border-cyan-400/65 bg-cyan-500/14 text-cyan-100"
                          : "hw-chip border-transparent hover:border-cyan-400/40"
                      }`}
                    >
                      <span className="truncate text-[10.5px] font-semibold">
                        {generatedGrooveMeta.title}
                      </span>
                      <span
                        className={`font-mono-tech shrink-0 text-[8px] ${isLightSkin ? "text-sky-700" : "text-cyan-300"}`}
                      >
                        {generatedGrooveMeta.bpm} BPM
                      </span>
                    </button>
                  )}
                  {activeClipId === "custom" && customClipName && (
                    <div
                      key={customClipName}
                      ref={revealSource}
                      aria-current="true"
                      className={`flex h-[25px] items-center justify-between gap-2 rounded border px-2 ${
                        isLightSkin
                          ? "border-emerald-600/60 bg-emerald-500/14 text-emerald-950"
                          : "border-emerald-400/55 bg-emerald-500/14 text-emerald-100"
                      }`}
                    >
                      <span className="truncate text-[10.5px] font-semibold">{customClipName}</span>
                      <span className="font-mono-tech shrink-0 text-[8px] text-emerald-500 uppercase">
                        YOUR AUDIO
                      </span>
                    </div>
                  )}
                  {DEMO_CLIPS.map((clip) => {
                    if (activeClipId === "generated" && matchingDemo?.id === clip.id) return null;
                    const selected = activeClipId === clip.id;
                    const loading = loadingClipId === clip.id;
                    return (
                      <button
                        key={clip.id}
                        type="button"
                        ref={selected ? revealSource : undefined}
                        aria-current={selected}
                        disabled={isRecordingMic}
                        onClick={() => handleSelectDemoClip(clip.id)}
                        className={`flex h-[26px] cursor-pointer items-center justify-between gap-2 rounded border px-2 text-left transition-colors ${
                          selected
                            ? "border-amber-500/65 bg-amber-500/15 hw-text-primary"
                            : "hw-chip border-transparent hover:border-amber-500/30"
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          {loading ? (
                            <Loader2 className="h-2.5 w-2.5 shrink-0 animate-spin text-amber-500" />
                          ) : (
                            <span
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${selected ? "bg-amber-500" : "bg-[#606775]/50"}`}
                            />
                          )}
                          <span className="truncate text-[10.5px] font-semibold">
                            {clip.shortName}
                          </span>
                        </div>
                        <span className="font-mono-tech hw-text-muted shrink-0 text-[8px] uppercase">
                          {loading ? "SYNTH…" : clip.highlightFreqs[0]?.label}
                        </span>
                      </button>
                    );
                  })}
                </section>

                {/* Record Mic (5 min max) + Load (5 min max) + Export WAV */}
                <div className="grid shrink-0 grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    disabled={
                      micStatus === "stopping" ||
                      (!isRecordingMic && (!!loadingClipId || isStreaming))
                    }
                    aria-label={
                      micStatus === "starting"
                        ? "Cancel microphone request"
                        : isRecordingMic
                          ? "Stop recording"
                          : "Record microphone"
                    }
                    onClick={() => void handleToggleMicRecord()}
                    className={`font-mono-tech flex h-[28px] cursor-pointer items-center justify-center gap-1 border px-1.5 text-[9px] font-semibold uppercase transition-colors ${
                      isRecordingMic
                        ? "rounded-md border-red-500 bg-red-500/22 text-red-400"
                        : "hw-button hover:border-red-400/60"
                    }`}
                    title="Record up to 5 minutes of your own voice to test RackSmith live"
                  >
                    {isRecordingMic ? (
                      <>
                        <Square className="h-2.5 w-2.5 fill-current text-red-500" />
                        <span>
                          {micStatus === "starting" ? "Cancel" : formatMinSec(micElapsedSec)}
                        </span>
                      </>
                    ) : (
                      <>
                        <Mic className="h-3 w-3 text-red-500" />
                        <span>Mic</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={isRecordingMic}
                    onClick={() => fileInputRef.current?.click()}
                    className="hw-button font-mono-tech flex h-[28px] cursor-pointer items-center justify-center gap-1 border px-1.5 text-[9px] font-semibold uppercase hover:border-amber-500/55"
                  >
                    {wszSkin?.sprites.transport.eject ? (
                      <img
                        src={wszSkin.sprites.transport.eject}
                        alt=""
                        aria-hidden="true"
                        className="wsz-pixel h-[16px] w-auto shrink-0"
                      />
                    ) : (
                      <Upload className="h-3 w-3 text-amber-500" />
                    )}
                    <span>Load</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleExportWav()}
                    disabled={isExporting || pending || reattach || !durationSec}
                    className="hw-button font-mono-tech flex h-[28px] cursor-pointer items-center justify-center gap-1 border px-1.5 text-[9px] font-semibold uppercase hover:border-emerald-500/55 disabled:opacity-50"
                  >
                    {isExporting ? (
                      <Loader2 className="h-3 w-3 animate-spin text-emerald-500" />
                    ) : (
                      <Download className="h-3 w-3 text-emerald-500" />
                    )}
                    <span>WAV</span>
                  </button>
                </div>
                <div className="take-options font-mono-tech hw-text-secondary flex h-6 shrink-0 items-center justify-between gap-2 text-[10px] font-semibold">
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={looping}
                      onChange={(e) => setLooping(e.target.checked)}
                    />
                    Loop
                  </label>
                  {take.score && (
                    <span className="hw-text-muted truncate text-[9px]" title={take.score.title}>
                      {take.score.meter ?? "4/4"} · {take.score.bpm} BPM
                    </span>
                  )}
                  <label
                    className="inline-flex cursor-pointer items-center gap-1.5"
                    title="Keep the delay and reverb after the last note in processed WAV exports"
                  >
                    <input
                      type="checkbox"
                      checked={includeTail}
                      onChange={(e) => setIncludeTail(e.target.checked)}
                    />
                    WAV tails
                  </label>
                </div>
              </div>

              <SpectrumDeck
                clipLabel={activeClipLabel}
                waveformPeaks={waveformPeaks}
                durationSec={durationSec}
                isPlaying={isPlaying}
                rawBypass={rawBypass}
                compiledGraph={compiledGraph}
                faultPins={faultPins}
                patchMarkers={patchMarkers}
                skin={skin}
                wszSkin={wszSkin}
                onSeek={handleSeek}
                onUpdateOpenUIVar={handleUpdateOpenUIVar}
                onFixFault={handleFixFault}
                onActiveStageChange={setActiveStageId}
              />
            </div>
          </section>

          {/* One Smart Prompt Bar (full-width & usable on 390px iPhone!) */}
          <section
            data-tour="prompt-console"
            className={`rack-faceplate relative flex shrink-0 flex-col gap-1.5 overflow-hidden border px-2.5 py-2 transition-all ${
              isStreaming ? "prompt-console-working border-amber-400/80" : ""
            }`}
          >
            {isStreaming && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-0 right-0 left-0 h-[2.5px] overflow-hidden bg-amber-500/15"
              >
                <div className="prompt-scan-bar h-full w-2/5 bg-gradient-to-r from-transparent via-amber-400 to-emerald-400" />
              </div>
            )}

            <form
              onSubmit={handlePromptSubmit}
              className="flex flex-wrap items-center gap-1.5 sm:flex-nowrap"
            >
              <div
                className={`rack-well flex h-[34px] min-w-[200px] flex-1 items-center gap-2 border px-2.5 ${
                  isStreaming ? "border-amber-400/75" : "focus-within:border-amber-500/65"
                }`}
              >
                {isStreaming ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-emerald-500" />
                ) : (
                  <Wand2 className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                )}
                <input
                  ref={promptInputRef}
                  type="text"
                  maxLength={MAX_PROMPT_LENGTH}
                  value={promptInput}
                  onChange={(e) => setPromptInput(e.target.value)}
                  aria-label="Describe a song, sound or edit"
                  placeholder={
                    isStreaming
                      ? `Compiling “${activePromptLabel ?? "rack"}”...`
                      : 'Try "Take On Me on piano at 87 BPM" or describe an effect'
                  }
                  className="hw-text-primary min-w-0 flex-1 bg-transparent text-[12.5px] placeholder:opacity-55 focus:outline-none"
                />
                {isStreaming && (
                  <span className="font-mono-tech hidden shrink-0 items-center gap-1 rounded border border-emerald-500/50 bg-emerald-500/15 px-1.5 py-0.5 text-[8.5px] font-semibold text-emerald-400 uppercase sm:flex">
                    {streamPhase === "searching"
                      ? `SEARCHING WEB ${(streamElapsedMs / 1000).toFixed(1)}s`
                      : streamPhase === "thinking"
                        ? `THINKING ${(streamElapsedMs / 1000).toFixed(1)}s`
                        : `${liveStreamSnippet.split("\n").filter((l) => l.trim()).length}L · ${(streamElapsedMs / 1000).toFixed(1)}s`}
                  </span>
                )}
              </div>

              <div className="flex w-full shrink-0 items-center justify-end gap-1.5 sm:w-auto">
                <button
                  type="button"
                  aria-label="Songbook and reference importer"
                  aria-haspopup="dialog"
                  aria-expanded={songbookOpen}
                  disabled={pending}
                  onClick={(e) => {
                    e.currentTarget.focus();
                    setReferenceFile(null);
                    setSongbookOpen(true);
                  }}
                  title="Browse songs, import MIDI or audio, or mix the current score"
                  className="hw-button font-mono-tech flex h-[34px] cursor-pointer items-center gap-1 border px-2 text-[9.5px] font-semibold uppercase disabled:opacity-50"
                >
                  <Music2 className="h-3.5 w-3.5" />
                  Songs
                </button>
                <button
                  type="button"
                  onClick={handleResetBlank}
                  disabled={isRecordingMic || (!durationSec && !reattach)}
                  title="Start from a blank clean bus"
                  aria-label="Start blank rack"
                  className="hw-button font-mono-tech flex h-[34px] cursor-pointer items-center gap-1 border px-2.5 text-[9.5px] font-semibold uppercase hover:border-cyan-400/60 disabled:opacity-40"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Blank</span>
                </button>

                <button
                  type="button"
                  onClick={handleUndoRack}
                  disabled={rackHistory.length === 0 || isRecordingMic}
                  title={rackHistory.length > 0 ? `Undo (⌘Z · ${rackHistory.length})` : "Undo (⌘Z)"}
                  aria-label="Undo last rack change"
                  className="hw-button flex h-[34px] w-[34px] shrink-0 cursor-pointer items-center justify-center border hover:border-amber-500/60 disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                </button>

                <button
                  type={isStreaming ? "button" : "submit"}
                  onClick={
                    isStreaming
                      ? () => {
                          stopRequest();
                          cancel();
                          showToast("Canceled. Kept the previous take.");
                        }
                      : undefined
                  }
                  disabled={!isStreaming && (!promptInput.trim() || pending)}
                  className={`font-display flex h-[34px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3.5 text-[11px] font-bold tracking-[0.07em] uppercase hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45 sm:flex-none ${
                    wszSkin
                      ? "hw-button"
                      : isBurnChatSkin
                        ? "btc-cta-gold"
                        : skin === "winamp"
                          ? "border-[#00ff41]/80 bg-[#00d838] text-[#051208]"
                          : skin === "te-silver"
                            ? "border-[#ff5500] bg-[#ff5500] text-white"
                            : "border-amber-400/60 bg-gradient-to-b from-amber-500 to-amber-600 text-[#111214]"
                  }`}
                >
                  {isStreaming ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Zap className="h-3.5 w-3.5 fill-current" />
                  )}
                  {isStreaming ? "Cancel" : "Compile"}
                </button>
              </div>
            </form>

            {/* Clean horizontal suggestion row */}
            <div className="notes-scroll flex items-center gap-1.5 overflow-x-auto whitespace-nowrap">
              <span className="font-mono-tech hw-text-muted shrink-0 text-[8.5px] font-semibold tracking-[0.12em] uppercase">
                TRY:
              </span>
              {PROMPT_SUGGESTION_CHIPS.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  disabled={pending}
                  onClick={() =>
                    void runRackRequest({
                      prompt: chip.prompt,
                      mode: chip.mode,
                      editId: chip.editId,
                    })
                  }
                  className="hw-chip flex shrink-0 cursor-pointer items-center gap-1 rounded border px-2 py-[2px] text-[10.5px] hover:border-amber-500/55 disabled:opacity-45"
                >
                  <span
                    className={`font-mono-tech text-[8px] font-semibold ${chip.mode === "edit" ? "text-amber-500" : "text-emerald-500"}`}
                  >
                    {chip.tag}
                  </span>
                  <span>{chip.label}</span>
                </button>
              ))}
            </div>
          </section>

          {/* Hero 500-Series Studio Rack Bay */}
          <section
            data-tour="rack-bay"
            aria-label="OpenUI Dynamic 500-Series Studio Rack"
            className="min-h-[304px] flex-1 lg:min-h-0 lg:overflow-hidden"
          >
            <RackRuntimeContext.Provider value={rackRuntimeValue}>
              <Renderer.Root
                key={rackSessionKey}
                response={program}
                library={rackLibrary}
                isStreaming={false}
                initialState={stateOverrides}
                onParseResult={setParseResult}
                onError={setOpenuiErrors}
              >
                <DspStateBridge
                  parseResult={parseResult}
                  declaredDefaults={declaredDefaults}
                  stateOverrides={stateOverrides}
                  isStreaming={false}
                  onLiveGraphChange={handleLiveGraphChange}
                />
                <Renderer.Content className="h-full" />
              </Renderer.Root>
            </RackRuntimeContext.Provider>
          </section>
        </main>

        {inspectorOpen && (
          <Suspense fallback={null}>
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
          </Suspense>
        )}
      </div>

      {statusToast && (
        <div
          role="status"
          className="font-mono-tech pointer-events-none fixed bottom-1 sm:bottom-4 left-1/2 z-50 w-max max-w-[92vw] -translate-x-1/2 rounded-md border border-amber-500/45 bg-[#161920]/95 px-3.5 py-1.5 text-center text-[10.5px] text-amber-200 shadow-2xl backdrop-blur"
        >
          {statusToast}
        </div>
      )}

      {earbudsOpen && (
        <Suspense fallback={null}>
          <EarbudsModal open={earbudsOpen} onClose={handleCloseEarbuds} skin={skin} />
        </Suspense>
      )}

      {songbookOpen && (
        <Suspense fallback={null}>
          <Songbook
            current={take.score}
            initialFile={referenceFile}
            onClose={() => {
              setSongbookOpen(false);
              setReferenceFile(null);
            }}
            onApply={(score, origin) => {
              setSongbookOpen(false);
              setReferenceFile(null);
              void changeTake({ clipId: "generated", score }, origin !== "mix", origin === "mix");
            }}
          />
        </Suspense>
      )}

      {skinOpen && (
        <Suspense fallback={null}>
          <SkinBrowserModal {...browserProps} />
        </Suspense>
      )}
    </div>
  );
}

export default App;
