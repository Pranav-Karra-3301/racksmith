import {
  mergeStatements,
  type OpenUIError,
  type ParseResult,
  Renderer,
} from "@openuidev/react-lang";
import {
  AudioWaveform,
  Code2,
  Download,
  Headphones,
  HelpCircle,
  Loader2,
  Mic,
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
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEMO_CLIPS, type DemoClipId } from "./audio/demoClips";
import { dspEngine } from "./audio/dspEngine";
import {
  type AudioFaultPin,
  analyzeAudioBufferFaults,
  evaluateFaultPinStatus,
  type FaultEvaluationStatus,
} from "./audio/faultAnalyzer";
import {
  type CompiledGraphSpec,
  evaluateCompiledTransferCurveDb,
  isCreativeFxGraph,
  summarizeCreativeTopology,
} from "./audio/graphCompiler";
import type { CompiledGrooveSpec } from "./audio/grooveSynth";
import { DspStateBridge } from "./components/DspStateBridge";
import { EARBUDS_SEEN_KEY, EarbudsModal } from "./components/EarbudsModal";
import { OpenUIInspector } from "./components/OpenUIInspector";
import { SkinBrowserModal } from "./components/SkinBrowserModal";
import { SpectrumDeck } from "./components/SpectrumDeck";
import { WszBitmapText } from "./components/WszBitmapText";
import { rackLibrary } from "./lib/openui";
import { EMPTY_COMPILED_GRAPH, RackRuntimeContext } from "./lib/rack-context";
import {
  CLEAN_SCRATCH_PROGRAM,
  type EditPatchId,
  extractPatchedStateLiterals,
  extractStatementIds,
  PROMPT_SUGGESTION_CHIPS,
  resolveDemoOpenUIResponse,
  STARTER_PODCAST_PROGRAM,
} from "./lib/rack-presets";
import { decodeRackFromHash, encodeRackToHash } from "./lib/share-hash";
import { type RackSkinId, SKIN_BY_ID } from "./lib/skins";
import {
  buildMuseumDownloadUrl,
  buildMuseumScreenshotUrl,
  type CompiledWszSkin,
  CURATED_WSZ_SKINS,
  type CuratedWszPreset,
  compileWszBytes,
  deleteUploadedWsz,
  fetchMuseumSkinMeta,
  fetchPopularMuseumSkins,
  fetchRandomMuseumSkin,
  fetchWszBytes,
  findCuratedWszById,
  findCuratedWszByMd5,
  formatSkinDisplayName,
  listUploadedWsz,
  loadUploadedWszBytes,
  type MuseumSkinItem,
  type PersistedSkinSelection,
  parseSkinInput,
  readPersistedSkinSelection,
  type SavedUploadMeta,
  savePersistedSkinSelection,
  saveUploadedWsz,
  searchMuseumSkins,
  type WszSkinSource,
} from "./lib/wsz";
import { classifyPromptMode } from "./server/rackApi";

type ActiveClipId = DemoClipId | "custom" | "generated";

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
  clipId: ActiveClipId;
  customName: string | null;
  customBuffer: AudioBuffer | null;
  grooveMeta: CompiledGrooveSpec | null;
  faultPins: AudioFaultPin[];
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

const MAX_MIC_SEC = 180; // 3 minutes max live mic take

function formatMinSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, "0")}`;
}

export function App() {
  // Check for shared `#rack=...` link on initial load
  const initialShared = useMemo(
    () => (typeof window !== "undefined" ? decodeRackFromHash(window.location.hash) : null),
    [],
  );

  // Audio transport & clip state
  const [activeClipId, setActiveClipId] = useState<ActiveClipId>("podcast-mic");
  const [customClipName, setCustomClipName] = useState<string | null>(null);
  const [generatedGrooveMeta, setGeneratedGrooveMeta] = useState<CompiledGrooveSpec | null>(null);
  const lastAppliedGrooveSigRef = useRef<string | null>(null);
  const [waveformPeaks, setWaveformPeaks] = useState<number[]>([]);
  const [durationSec, setDurationSec] = useState<number>(11.15);
  const [faultPins, setFaultPins] = useState<AudioFaultPin[]>([]);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [hasPlayedDemo, setHasPlayedDemo] = useState<boolean>(Boolean(initialShared));
  const [rawBypass, setRawBypass] = useState<boolean>(false);
  const [demoRevealSecLeft, setDemoRevealSecLeft] = useState<number | null>(null);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);
  const [statusToast, setStatusToast] = useState<string | null>(null);

  // 1-click Mic Recording state
  const [isRecordingMic, setIsRecordingMic] = useState<boolean>(false);
  const [micElapsedSec, setMicElapsedSec] = useState<number>(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const micTimerRef = useRef<number | null>(null);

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

  // Honest Proof Readout (restoration racks)
  const [proof, setProof] = useState<ProofMetrics>({
    primaryLabel: "60Hz HUM",
    beforeDb: -17,
    afterDb: -31,
    primaryStatus: "resolved",
    clarityDeltaDb: 6.4,
  });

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
  const [skin, setSkin] = useState<RackSkinId>(() => {
    const sharedSkin = initialShared?.skin;
    if (
      sharedSkin === "studio" ||
      sharedSkin === "winamp" ||
      sharedSkin === "te-silver" ||
      sharedSkin === "vintage"
    ) {
      return sharedSkin;
    }
    const persisted = readPersistedSkinSelection();
    return persisted.kind === "builtin" ? persisted.id : "studio";
  });
  const [wszSkin, setWszSkin] = useState<CompiledWszSkin | null>(null);
  const [savedUploads, setSavedUploads] = useState<SavedUploadMeta[]>([]);
  const [isLoadingSkin, setIsLoadingSkin] = useState<boolean>(false);
  const [loadingSkinLabel, setLoadingSkinLabel] = useState<string | null>(null);
  const [skinError, setSkinError] = useState<string | null>(null);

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
  const appliedWszCssKeysRef = useRef<string[]>([]);
  const skinLoadSeqRef = useRef<number>(0);
  const hasHydratedSkinRef = useRef<boolean>(false);
  const abortRef = useRef<AbortController | null>(null);
  const programRef = useRef<string>(program);
  programRef.current = program;
  const liveStateRef = useRef<Record<string, unknown>>(liveState);
  liveStateRef.current = liveState;
  const faultPinsRef = useRef<AudioFaultPin[]>(faultPins);
  faultPinsRef.current = faultPins;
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

  const showToast = useCallback((msg: string) => setStatusToast(msg), []);

  useEffect(() => {
    if (!statusToast) return;
    const t = window.setTimeout(() => setStatusToast(null), 3000);
    return () => window.clearTimeout(t);
  }, [statusToast]);

  // Sync built-in or compiled Winamp .wsz skin CSS custom properties onto documentElement
  useEffect(() => {
    const root = document.documentElement;
    for (const key of appliedWszCssKeysRef.current) {
      root.style.removeProperty(key);
    }
    appliedWszCssKeysRef.current = [];

    if (wszSkin) {
      root.dataset.skin = "wsz";
      const keys = Object.keys(wszSkin.cssVars);
      for (const key of keys) {
        const val = wszSkin.cssVars[key];
        if (val !== undefined) root.style.setProperty(key, val);
      }
      appliedWszCssKeysRef.current = keys;
    } else {
      root.dataset.skin = skin;
    }
  }, [skin, wszSkin]);

  const applyCompiledWsz = useCallback(
    async (
      bytes: Uint8Array,
      source: WszSkinSource,
      persistSelection: PersistedSkinSelection | null,
      toastText?: string,
    ): Promise<CompiledWszSkin | null> => {
      const seq = ++skinLoadSeqRef.current;
      setIsLoadingSkin(true);
      setLoadingSkinLabel(source.name);
      setSkinError(null);
      try {
        const compiled = await compileWszBytes(bytes, source);
        if (seq !== skinLoadSeqRef.current) return null;
        setWszSkin(compiled);
        if (persistSelection) {
          savePersistedSkinSelection(persistSelection);
        }
        if (toastText) showToast(toastText);
        return compiled;
      } catch (err) {
        if (seq !== skinLoadSeqRef.current) return null;
        const msg = err instanceof Error ? err.message : "Failed to load Winamp (.wsz) skin";
        setSkinError(msg);
        showToast(msg);
        return null;
      } finally {
        if (seq === skinLoadSeqRef.current) {
          setIsLoadingSkin(false);
          setLoadingSkinLabel(null);
        }
      }
    },
    [showToast],
  );

  const handleSelectBuiltinSkin = useCallback(
    (id: RackSkinId) => {
      skinLoadSeqRef.current += 1;
      setIsLoadingSkin(false);
      setLoadingSkinLabel(null);
      setSkinError(null);
      setWszSkin(null);
      setSkin(id);
      savePersistedSkinSelection({ kind: "builtin", id });
      showToast(`Skin switched to ${SKIN_BY_ID[id].label}`);
    },
    [showToast],
  );

  const handleSelectCuratedSkin = useCallback(
    async (preset: CuratedWszPreset, silent = false) => {
      const seq = ++skinLoadSeqRef.current;
      setIsLoadingSkin(true);
      setLoadingSkinLabel(preset.label);
      setSkinError(null);
      try {
        const bytes = await fetchWszBytes(preset.url);
        if (seq !== skinLoadSeqRef.current) return;
        const compiled = await compileWszBytes(bytes, {
          kind: "curated",
          id: preset.id,
          md5: preset.md5,
          url: preset.url,
          name: preset.label,
          screenshotUrl: preset.screenshotUrl,
        });
        if (seq !== skinLoadSeqRef.current) return;
        setWszSkin(compiled);
        savePersistedSkinSelection({ kind: "curated", id: preset.id, md5: preset.md5 });
        if (!silent) showToast(`Winamp skin loaded: ${preset.label}`);
      } catch (err) {
        if (seq !== skinLoadSeqRef.current) return;
        const msg = err instanceof Error ? err.message : `Failed to load ${preset.label}`;
        setSkinError(msg);
        if (!silent) showToast(msg);
      } finally {
        if (seq === skinLoadSeqRef.current) {
          setIsLoadingSkin(false);
          setLoadingSkinLabel(null);
        }
      }
    },
    [showToast],
  );

  const handleSelectMuseumSkin = useCallback(
    async (item: MuseumSkinItem, silent = false) => {
      const curated = findCuratedWszByMd5(item.md5);
      if (curated) {
        await handleSelectCuratedSkin(curated, silent);
        return;
      }
      const seq = ++skinLoadSeqRef.current;
      setIsLoadingSkin(true);
      setLoadingSkinLabel(item.displayName);
      setSkinError(null);
      try {
        const bytes = await fetchWszBytes(item.downloadUrl);
        if (seq !== skinLoadSeqRef.current) return;
        const compiled = await compileWszBytes(bytes, {
          kind: "museum",
          md5: item.md5,
          url: item.downloadUrl,
          name: item.displayName,
          screenshotUrl: item.screenshotUrl,
        });
        if (seq !== skinLoadSeqRef.current) return;
        setWszSkin(compiled);
        savePersistedSkinSelection({
          kind: "museum",
          md5: item.md5,
          name: item.displayName,
          screenshotUrl: item.screenshotUrl,
        });
        if (!silent) showToast(`Winamp skin loaded: ${compiled.name}`);
      } catch (err) {
        if (seq !== skinLoadSeqRef.current) return;
        const msg = err instanceof Error ? err.message : "Failed to load skin from Winamp Museum";
        setSkinError(msg);
        if (!silent) showToast(msg);
      } finally {
        if (seq === skinLoadSeqRef.current) {
          setIsLoadingSkin(false);
          setLoadingSkinLabel(null);
        }
      }
    },
    [handleSelectCuratedSkin, showToast],
  );

  const handleLoadSkinFromUrl = useCallback(
    async (rawInput: string) => {
      const parsed = parseSkinInput(rawInput);
      if (!parsed) {
        setSkinError(
          "Paste a skins.webamp.org URL, 32-character MD5 hash, or direct .wsz / .zip URL.",
        );
        return;
      }

      if (parsed.kind === "md5") {
        const curated = findCuratedWszByMd5(parsed.md5);
        if (curated) {
          await handleSelectCuratedSkin(curated);
          return;
        }
        const seq = ++skinLoadSeqRef.current;
        setIsLoadingSkin(true);
        setLoadingSkinLabel(`Museum ${parsed.md5.slice(0, 8)}…`);
        setSkinError(null);
        try {
          const [meta, bytes] = await Promise.all([
            fetchMuseumSkinMeta(parsed.md5).catch(() => null),
            fetchWszBytes(buildMuseumDownloadUrl(parsed.md5)),
          ]);
          if (seq !== skinLoadSeqRef.current) return;
          const displayName = meta?.displayName ?? `Winamp ${parsed.md5.slice(0, 8)}`;
          const screenshotUrl = meta?.screenshotUrl ?? buildMuseumScreenshotUrl(parsed.md5);
          const compiled = await compileWszBytes(bytes, {
            kind: "museum",
            md5: parsed.md5,
            url: buildMuseumDownloadUrl(parsed.md5),
            name: displayName,
            screenshotUrl,
          });
          if (seq !== skinLoadSeqRef.current) return;
          setWszSkin(compiled);
          savePersistedSkinSelection({
            kind: "museum",
            md5: parsed.md5,
            name: compiled.name,
            screenshotUrl,
          });
          showToast(`Winamp skin loaded: ${compiled.name}`);
        } catch (err) {
          if (seq !== skinLoadSeqRef.current) return;
          const msg = err instanceof Error ? err.message : "Could not load skin from URL";
          setSkinError(msg);
          showToast(msg);
        } finally {
          if (seq === skinLoadSeqRef.current) {
            setIsLoadingSkin(false);
            setLoadingSkinLabel(null);
          }
        }
        return;
      }

      const seq = ++skinLoadSeqRef.current;
      setIsLoadingSkin(true);
      setLoadingSkinLabel(parsed.name);
      setSkinError(null);
      try {
        const bytes = await fetchWszBytes(parsed.url);
        if (seq !== skinLoadSeqRef.current) return;
        await applyCompiledWsz(
          bytes,
          { kind: "url", url: parsed.url, name: parsed.name },
          { kind: "url", url: parsed.url, name: parsed.name },
          `Winamp skin loaded: ${parsed.name}`,
        );
      } catch (err) {
        if (seq !== skinLoadSeqRef.current) return;
        const msg = err instanceof Error ? err.message : "Could not fetch .wsz file from URL";
        setSkinError(msg);
        showToast(msg);
        setIsLoadingSkin(false);
        setLoadingSkinLabel(null);
      }
    },
    [applyCompiledWsz, handleSelectCuratedSkin, showToast],
  );

  const handleUploadWszFile = useCallback(
    async (file: File) => {
      const seq = ++skinLoadSeqRef.current;
      const cleanName = formatSkinDisplayName(file.name);
      setIsLoadingSkin(true);
      setLoadingSkinLabel(cleanName);
      setSkinError(null);
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        // Validate & compile first so corrupt uploads never get persisted
        const previewCompiled = await compileWszBytes(bytes, {
          kind: "upload",
          id: "pending",
          name: cleanName,
        });
        if (seq !== skinLoadSeqRef.current) return;
        const saved = await saveUploadedWsz(cleanName, bytes);
        if (seq !== skinLoadSeqRef.current) return;
        const nextList = await listUploadedWsz();
        setSavedUploads(nextList);
        setWszSkin({
          ...previewCompiled,
          id: `wsz:upload:${saved.id}`,
          source: { kind: "upload", id: saved.id, name: saved.name },
        });
        savePersistedSkinSelection({ kind: "upload", id: saved.id, name: saved.name });
        showToast(`Uploaded Winamp skin: ${saved.name}`);
      } catch (err) {
        if (seq !== skinLoadSeqRef.current) return;
        const msg = err instanceof Error ? err.message : "Invalid .wsz skin archive";
        setSkinError(msg);
        showToast(msg);
      } finally {
        if (seq === skinLoadSeqRef.current) {
          setIsLoadingSkin(false);
          setLoadingSkinLabel(null);
        }
      }
    },
    [showToast],
  );

  const handleSelectUpload = useCallback(
    async (upload: SavedUploadMeta, silent = false) => {
      const bytes = await loadUploadedWszBytes(upload.id);
      if (!bytes) {
        setSkinError(`Saved upload "${upload.name}" is no longer available in browser storage.`);
        return;
      }
      await applyCompiledWsz(
        bytes,
        { kind: "upload", id: upload.id, name: upload.name },
        { kind: "upload", id: upload.id, name: upload.name },
        silent ? undefined : `Winamp skin loaded: ${upload.name}`,
      );
    },
    [applyCompiledWsz],
  );

  const handleDeleteUpload = useCallback(
    async (id: string) => {
      await deleteUploadedWsz(id);
      const nextList = await listUploadedWsz();
      setSavedUploads(nextList);
      if (wszSkin?.source.kind === "upload" && wszSkin.source.id === id) {
        setWszSkin(null);
        savePersistedSkinSelection({ kind: "builtin", id: skin });
      }
      showToast("Removed uploaded skin");
    },
    [showToast, skin, wszSkin],
  );

  const handleBrowseMuseum = useCallback(
    (offset: number) => fetchPopularMuseumSkins(24, offset),
    [],
  );

  const handleSearchMuseum = useCallback(
    (query: string, offset: number) => searchMuseumSkins(query, 24, offset),
    [],
  );

  const handleSurpriseMuseum = useCallback(() => fetchRandomMuseumSkin(), []);

  // Hydrate saved uploads list + active Winamp skin (from #rack= share hash or localStorage) on boot
  useEffect(() => {
    if (hasHydratedSkinRef.current) return;
    hasHydratedSkinRef.current = true;

    void listUploadedWsz().then((items) => {
      setSavedUploads(items);
    });

    const sharedSkin = initialShared?.skin;
    if (sharedSkin?.startsWith("wsz:")) {
      const md5 = sharedSkin.slice(4).toLowerCase();
      const curated = findCuratedWszByMd5(md5);
      if (curated) {
        void handleSelectCuratedSkin(curated, true);
      } else {
        void handleSelectMuseumSkin(
          {
            md5,
            filename: `${md5}.wsz`,
            displayName: `Winamp ${md5.slice(0, 8)}`,
            downloadUrl: buildMuseumDownloadUrl(md5),
            screenshotUrl: buildMuseumScreenshotUrl(md5),
          },
          true,
        );
      }
      return;
    }

    if (
      sharedSkin === "studio" ||
      sharedSkin === "winamp" ||
      sharedSkin === "te-silver" ||
      sharedSkin === "vintage"
    ) {
      return;
    }

    const persisted = readPersistedSkinSelection();
    if (persisted.kind === "curated") {
      const preset = findCuratedWszById(persisted.id) ?? findCuratedWszByMd5(persisted.md5);
      if (preset) void handleSelectCuratedSkin(preset, true);
    } else if (persisted.kind === "museum") {
      void handleSelectMuseumSkin(
        {
          md5: persisted.md5,
          filename: `${persisted.name}.wsz`,
          displayName: persisted.name,
          downloadUrl: buildMuseumDownloadUrl(persisted.md5),
          screenshotUrl: persisted.screenshotUrl,
        },
        true,
      );
    } else if (persisted.kind === "url") {
      void fetchWszBytes(persisted.url)
        .then((bytes) =>
          applyCompiledWsz(bytes, { kind: "url", url: persisted.url, name: persisted.name }, null),
        )
        .catch(() => {
          // Silently stay on built-in skin if remote URL is unreachable on boot
        });
    } else if (persisted.kind === "upload") {
      void handleSelectUpload(
        { id: persisted.id, name: persisted.name, sizeBytes: 0, addedAt: 0 },
        true,
      );
    }
  }, [
    applyCompiledWsz,
    handleSelectCuratedSkin,
    handleSelectMuseumSkin,
    handleSelectUpload,
    initialShared?.skin,
  ]);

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

  // Load initial podcast audio + check Gateway status
  useEffect(() => {
    let cancelled = false;
    const meta = DEMO_CLIPS.find((c) => c.id === "podcast-mic") ?? null;
    const loaded = dspEngine.loadDemoClip("podcast-mic");
    setWaveformPeaks(loaded.peaks);
    setDurationSec(loaded.duration);
    setFaultPins(analyzeAudioBufferFaults(loaded.buffer, meta));
    setLiveNodeCount(dspEngine.getInstantiatedNodeCount());

    if (meta?.audioUrl) {
      void dspEngine.loadDemoClipFromUrl("podcast-mic", meta.audioUrl).then((real) => {
        if (cancelled || !real) return;
        setWaveformPeaks(real.peaks);
        setDurationSec(real.duration);
        setFaultPins(analyzeAudioBufferFaults(real.buffer, meta));
        setLiveNodeCount(dspEngine.getInstantiatedNodeCount());
      });
    }

    if (initialShared) {
      showToast("Loaded shared Racksmith link — hit Play to audition");
    }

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
  }, [initialShared, showToast]);

  // Refresh live direction-aware proof readout (restoration racks)
  useEffect(() => {
    if (isCreativeRack) return;
    const computeProof = () => {
      const tel = dspEngine.getTelemetry();
      const pin = faultPins[0];
      const label = pin?.shortLabel ?? "60Hz HUM";
      const hz = pin?.hz ?? 60;
      const transfer = rawBypass ? 0 : evaluateCompiledTransferCurveDb(hz, compiledGraph);
      const ev = pin
        ? evaluateFaultPinStatus(pin, transfer, rawBypass)
        : { status: "unresolved" as FaultEvaluationStatus };

      if (tel.isPlaying) {
        if (rawBypass) {
          const base = Math.round(hz <= 90 ? tel.preHumDb : tel.preMudDb);
          setProof({
            primaryLabel: label,
            beforeDb: base,
            afterDb: base,
            primaryStatus: "unresolved",
            clarityDeltaDb: 0,
          });
          return;
        }
        const preBase = Math.round(hz <= 90 ? tel.preHumDb : tel.preMudDb);
        const afterDb =
          hz <= 90
            ? Math.round(tel.postHumDb)
            : Math.round(Math.max(-68, Math.min(-4, preBase + transfer)));
        const status =
          hz <= 90 && pin
            ? evaluateFaultPinStatus(pin, tel.postHumDb - tel.preHumDb, false).status
            : ev.status;
        setProof({
          primaryLabel: label,
          beforeDb: preBase,
          afterDb,
          primaryStatus: status,
          clarityDeltaDb: Number((tel.postClarityDb - tel.preClarityDb).toFixed(1)),
        });
      } else {
        const baseline = hz <= 90 ? -17 : hz <= 250 ? -18 : -16;
        const clarity = rawBypass
          ? 0
          : evaluateCompiledTransferCurveDb(2600, compiledGraph) -
            evaluateCompiledTransferCurveDb(180, compiledGraph);
        setProof({
          primaryLabel: label,
          beforeDb: baseline,
          afterDb: Math.round(Math.max(-66, Math.min(-4, baseline + transfer))),
          primaryStatus: ev.status,
          clarityDeltaDb: Number(clarity.toFixed(1)),
        });
      }
    };
    computeProof();
    const id = window.setInterval(computeProof, 180);
    return () => window.clearInterval(id);
  }, [compiledGraph, faultPins, rawBypass, isCreativeRack]);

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
        showToast("Rack engaged — press [B] anytime to compare Raw vs Processed");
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

  const handleTogglePlay = useCallback(async () => {
    if (!isPlaying && !hasPlayedDemo && activeClipId === "podcast-mic" && !isCreativeRack) {
      setHasPlayedDemo(true);
      setRawBypass(true);
      dspEngine.setBypass(true);
      dspEngine.seek(0);
      autoEngageAtSecRef.current = 6.35;
      setDemoRevealSecLeft(6.35);
      showToast("Playing raw mic — studio rack engages at 6.4s (press [B] anytime)");
    } else {
      setHasPlayedDemo(true);
    }
    const playing = await dspEngine.togglePlay();
    setIsPlaying(playing);
    setLiveNodeCount(dspEngine.getInstantiatedNodeCount());
  }, [activeClipId, hasPlayedDemo, isCreativeRack, isPlaying, showToast]);

  const handleToggleBypass = useCallback(() => {
    autoEngageAtSecRef.current = null;
    setDemoRevealSecLeft(null);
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
      void dspEngine.loadDemoClipFromUrl(clipId, meta.audioUrl).then((real) => {
        if (!real) return;
        setWaveformPeaks(real.peaks);
        setDurationSec(real.duration);
        setFaultPins(analyzeAudioBufferFaults(real.buffer, meta));
      });
    }
  }, []);

  const handleLoadAudioBlob = useCallback(
    async (blob: Blob, name: string, autoPlay = false) => {
      try {
        const loaded = await dspEngine.loadAudioBlob(blob, name);
        const detected = analyzeAudioBufferFaults(loaded.buffer, null);
        autoEngageAtSecRef.current = null;
        setHasPlayedDemo(true);
        setActiveClipId("custom");
        setCustomClipName(loaded.name);
        setWaveformPeaks(loaded.peaks);
        setDurationSec(loaded.duration);
        setFaultPins(detected);
        setPatchMarkers([]);
        setRawBypass(false);
        dspEngine.setBypass(false);
        if (autoPlay) {
          await dspEngine.play();
          setIsPlaying(dspEngine.getIsPlaying());
        }
        setLiveNodeCount(dspEngine.getInstantiatedNodeCount());
        showToast(
          loaded.trimmed
            ? `Loaded first 5:00 of "${loaded.name}" (5 min max) · Scanned ${detected.map((p) => p.shortLabel).join(", ")}`
            : `Loaded "${loaded.name}" · Scanned ${detected.map((p) => p.shortLabel).join(", ")}`,
        );
      } catch (err) {
        showToast(
          err instanceof Error ? `Audio decode failed: ${err.message}` : "Unsupported audio format",
        );
      }
    },
    [showToast],
  );

  // 1-Click Mic Record (up to 3 min, auto-pauses playback for zero feedback!)
  const stopMicRecording = useCallback(() => {
    if (micTimerRef.current !== null) {
      window.clearInterval(micTimerRef.current);
      micTimerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
  }, []);

  const handleToggleMicRecord = useCallback(async () => {
    if (isRecordingMic) {
      stopMicRecording();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      showToast("Mic recording unavailable in this browser — use Load Audio instead");
      return;
    }

    try {
      // Pause playback before opening mic so speaker output never feeds back
      if (dspEngine.getIsPlaying()) {
        dspEngine.pause();
        setIsPlaying(false);
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = () => {
        for (const t of stream.getTracks()) t.stop();
        setIsRecordingMic(false);
        setMicElapsedSec(0);
        if (chunks.length > 0) {
          const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
          void handleLoadAudioBlob(blob, "My Mic Take", true);
        }
      };

      const started = performance.now();
      setIsRecordingMic(true);
      setMicElapsedSec(0);
      recorder.start();
      showToast("Recording mic (3:00 max) — click Stop anytime");

      micTimerRef.current = window.setInterval(() => {
        const sec = (performance.now() - started) / 1000;
        setMicElapsedSec(sec);
        if (sec >= MAX_MIC_SEC) stopMicRecording();
      }, 100);
    } catch {
      setIsRecordingMic(false);
      showToast("Mic access denied — allow microphone permission or drop an audio file");
    }
  }, [handleLoadAudioBlob, isRecordingMic, showToast, stopMicRecording]);

  useEffect(() => () => stopMicRecording(), [stopMicRecording]);

  // Swap generated OpenUI Groove(...) into WebAudio once streaming finishes
  useEffect(() => {
    if (isStreaming) return;
    const src = compiledGraph.source;
    if (!src || lastAppliedGrooveSigRef.current === src.signature) return;

    lastAppliedGrooveSigRef.current = src.signature;
    autoEngageAtSecRef.current = null;
    setHasPlayedDemo(true);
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
    showToast(`New beat live: “${src.title}” (${src.bpm} BPM ${src.instrument})`);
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
      showToast("Exported 16-bit processed WAV");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "WAV export failed");
    } finally {
      setIsExporting(false);
    }
  }, [activeClipId, customClipName, generatedGrooveMeta, isExporting, rawBypass, showToast]);

  const handleShareRack = useCallback(async () => {
    const shareSkin =
      wszSkin?.source.kind === "curated" || wszSkin?.source.kind === "museum"
        ? `wsz:${wszSkin.source.md5}`
        : !wszSkin
          ? skin
          : undefined;
    const hash = encodeRackToHash(programRef.current, liveStateRef.current, shareSkin);
    const shareUrl = `${window.location.origin}${window.location.pathname}${hash}`;
    window.history.replaceState(null, "", hash);
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast("Shareable live rack link copied to clipboard");
    } catch {
      showToast("URL updated — copy from your address bar to share this rack");
    }
  }, [showToast, skin, wszSkin]);

  const pushRackHistory = useCallback(() => {
    const currentProg = programRef.current;
    if (!currentProg.trim()) return;
    const snap: RackSnapshot = {
      program: currentProg,
      state: { ...liveStateRef.current },
      clipId: activeClipId,
      customName: customClipName,
      customBuffer: activeClipId === "custom" ? dspEngine.getCurrentBuffer() : null,
      grooveMeta: generatedGrooveMeta,
      faultPins: [...faultPinsRef.current],
    };
    setRackHistory((prev) => {
      const top = prev[prev.length - 1];
      if (top && top.program === snap.program && top.clipId === snap.clipId) return prev;
      return [...prev.slice(-9), snap];
    });
  }, [activeClipId, customClipName, generatedGrooveMeta]);

  /** Atomic Undo: restores OpenUI program, $state, AND exact audio source + fault pins! */
  const handleUndoRack = useCallback(() => {
    const list = rackHistoryRef.current;
    const last = list[list.length - 1];
    if (!last) return;

    setRackHistory((prev) => prev.slice(0, -1));
    abortRef.current?.abort();
    autoEngageAtSecRef.current = null;
    setIsStreaming(false);
    setStreamPhase("idle");
    setParseResult(null);
    setCompiledGraph(EMPTY_COMPILED_GRAPH);
    lastAppliedGrooveSigRef.current = last.grooveMeta?.signature ?? null;
    setGeneratedGrooveMeta(last.grooveMeta);

    // Restore audio source cleanly to match snapshot
    if (last.clipId === "generated" && last.grooveMeta) {
      const loaded = dspEngine.loadGeneratedGroove(last.grooveMeta, false);
      setActiveClipId("generated");
      setCustomClipName(null);
      setWaveformPeaks(loaded.peaks);
      setDurationSec(loaded.duration);
      setFaultPins([]);
    } else if (last.clipId === "custom" && last.customBuffer) {
      const loaded = dspEngine.restoreAudioBuffer(last.customBuffer);
      setActiveClipId("custom");
      setCustomClipName(last.customName);
      setWaveformPeaks(loaded.peaks);
      setDurationSec(loaded.duration);
      setFaultPins(last.faultPins);
    } else {
      const demoId: DemoClipId = DEMO_CLIPS.some((c) => c.id === last.clipId)
        ? (last.clipId as DemoClipId)
        : "podcast-mic";
      const meta = DEMO_CLIPS.find((c) => c.id === demoId) ?? null;
      const loaded = dspEngine.loadDemoClip(demoId);
      setActiveClipId(demoId);
      setCustomClipName(null);
      setWaveformPeaks(loaded.peaks);
      setDurationSec(loaded.duration);
      setFaultPins(
        last.faultPins.length > 0 ? last.faultPins : analyzeAudioBufferFaults(loaded.buffer, meta),
      );
    }

    setRackSessionKey((k) => k + 1);
    setPatchedIds(new Set());
    setLastPatchLineCount(0);
    setProgram(last.program);
    setStateOverrides(Object.keys(last.state).length > 0 ? { ...last.state } : undefined);
    showToast(
      list.length > 1 ? `Undid change (${list.length - 1} left)` : "Restored previous rack",
    );
  }, [showToast]);

  const handleResetBlank = useCallback(() => {
    abortRef.current?.abort();
    autoEngageAtSecRef.current = null;
    setDemoRevealSecLeft(null);
    dspEngine.pause();
    setIsPlaying(false);
    pushRackHistory();
    setIsStreaming(false);
    setStreamPhase("idle");
    setParseResult(null);
    setCompiledGraph(EMPTY_COMPILED_GRAPH);
    setRackSessionKey((k) => k + 1);
    setStateOverrides(undefined);
    setPatchedIds(new Set());
    setLastPatchLineCount(0);
    setPatchMarkers([]);
    setProgram(CLEAN_SCRATCH_PROGRAM);
    setRawBypass(false);
    dspEngine.setBypass(false);
    showToast("Clean rack ready — type any sound or beat below");
    window.setTimeout(() => promptInputRef.current?.focus(), 40);
  }, [pushRackHistory, showToast]);

  // Keyboard shortcuts: Space = Play, B = Bypass, I = Inspector, Cmd/Ctrl+Z = Undo
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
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
  }, [handleToggleBypass, handleTogglePlay, handleUndoRack, rackHistory.length]);

  const runRackRequest = useCallback(
    async (opts: { prompt: string; mode?: "build" | "edit" | "auto"; editId?: EditPatchId }) => {
      const trimmed = opts.prompt.trim();
      if (!trimmed) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const baseProgram = programRef.current;
      const effectiveMode =
        opts.mode === "build" || opts.mode === "edit"
          ? opts.mode
          : classifyPromptMode(trimmed, baseProgram);
      pushRackHistory();

      const clipContext = activeClipMeta
        ? `${activeClipMeta.name} (${activeClipMeta.issueTag})`
        : activeClipId === "generated" && generatedGrooveMeta
          ? `AI Groove: ${generatedGrooveMeta.title} (${generatedGrooveMeta.bpm} BPM)`
          : `Custom audio: ${customClipName ?? "Uploaded track"}`;

      setIsStreaming(true);
      setStreamPhase("thinking");
      setStreamElapsedMs(0);
      setLiveStreamSnippet("");
      setActivePromptLabel(trimmed);
      const startedAt = performance.now();
      const timer = window.setInterval(
        () => setStreamElapsedMs(Math.round(performance.now() - startedAt)),
        100,
      );

      let isEdit = effectiveMode === "edit" && baseProgram.trim().length > 0;
      let streamedText = "";

      const applyChunk = (acc: string, editFlag: boolean) => {
        setStreamPhase("streaming");
        setLiveStreamSnippet(acc);
        if (editFlag) {
          const nl = acc.lastIndexOf("\n");
          const complete = nl >= 0 ? acc.slice(0, nl) : "";
          if (complete.trim()) {
            setProgram(mergeStatements(baseProgram, complete));
            const ids = [
              ...extractStatementIds(complete).filter((id) => id !== "root"),
              ...extractModuleIdsFromSnippet(complete),
            ];
            if (ids.length > 0) {
              setPatchedIds(new Set(ids));
              setLastPatchLineCount(complete.split("\n").filter((l) => l.trim()).length);
            }
          }
        } else if (acc.includes("Rack(")) {
          setProgram(acc);
        }
      };

      try {
        let res: Response | null = null;
        try {
          res = await fetch("/api/rack", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({
              prompt: trimmed,
              currentProgram: effectiveMode === "build" ? null : baseProgram,
              clipContext,
              mode: effectiveMode,
              editId: opts.editId,
            }),
          });
        } catch {
          res = null;
        }

        if (res?.ok && res.body) {
          const m = res.headers.get("X-Racksmith-Mode");
          const model = res.headers.get("X-Racksmith-Model");
          const editHdr = res.headers.get("X-Racksmith-Edit");
          const fallbackHdr = res.headers.get("X-Racksmith-Fallback");
          if (m === "gateway" || m === "demo") setStreamMode(m);
          if (model) setActiveModel(model);
          if (editHdr === "true" || editHdr === "false") isEdit = editHdr === "true";
          if (fallbackHdr === "quota") {
            showToast(
              "Free AI daily limit hit — playing local studio arrangement (resets 00:00 UTC)",
            );
          } else if (fallbackHdr === "gateway-error") {
            showToast("AI gateway busy — loaded local studio rack");
          }

          if (!isEdit) {
            setStateOverrides(undefined);
            setPatchedIds(new Set());
            setLastPatchLineCount(0);
          }

          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let rawStreamed = "";
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            rawStreamed += decoder.decode(value, { stream: true });
            const hasSearchSignal = rawStreamed.includes("// @racksmith:searching");
            const cleanText = rawStreamed.replace(/^\/\/ @racksmith:[^\n]*\n?/gm, "");
            streamedText = cleanText;
            if (cleanText.trim().length > 0) {
              applyChunk(cleanText, isEdit);
            } else if (hasSearchSignal) {
              setStreamPhase("searching");
            }
          }
          rawStreamed += decoder.decode();
          streamedText = rawStreamed.replace(/^\/\/ @racksmith:[^\n]*\n?/gm, "");
        } else {
          const fallback = resolveDemoOpenUIResponse({
            prompt: trimmed,
            currentProgram: baseProgram,
            mode: effectiveMode,
            editId: opts.editId,
          });
          isEdit = fallback.isEdit;
          setStreamMode("demo");
          if (!isEdit) {
            setStateOverrides(undefined);
            setPatchedIds(new Set());
            setLastPatchLineCount(0);
          }
          for (const line of fallback.code.split("\n")) {
            if (controller.signal.aborted) return;
            streamedText += streamedText ? `\n${line}` : line;
            applyChunk(streamedText, isEdit);
            await new Promise((r) => setTimeout(r, 12));
          }
        }

        if (controller.signal.aborted) return;

        // Guard: never wipe the active rack if upstream returned an empty or invalid stream!
        if (!streamedText.trim()) {
          setProgram(baseProgram);
          showToast("Model returned an empty response — kept your current rack intact");
          return;
        }

        if (isEdit) {
          const merged = mergeStatements(baseProgram, streamedText);
          setProgram(merged);
          const touched = [
            ...extractStatementIds(streamedText).filter((id) => id !== "root"),
            ...extractModuleIdsFromSnippet(streamedText),
          ];
          setPatchedIds(new Set(touched));
          setLastPatchLineCount(streamedText.split("\n").filter((l) => l.trim()).length);
          setPatchGeneration((g) => g + 1);
          patchCounterRef.current += 1;

          // Apply literal numeric/boolean $var updates directly via registered live setters (no __patchRev pollution)
          for (const [k, v] of Object.entries(extractPatchedStateLiterals(streamedText))) {
            if (typeof v === "number") varSettersRef.current.get(k)?.(v);
          }
          if (dspEngine.getIsPlaying()) {
            setPatchMarkers((prev) => [
              ...prev.slice(-6),
              { pct: dspEngine.getTelemetry().progress * 100, index: patchCounterRef.current },
            ]);
          }
        } else {
          setRackSessionKey((k) => k + 1);
          setProgram(streamedText);
          setPatchedIds(new Set());
          setLastPatchLineCount(0);
        }

        if (rawBypass) {
          setRawBypass(false);
          dspEngine.setBypass(false);
        }
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setProgram(baseProgram);
          showToast(
            err instanceof Error ? err.message : "Failed to stream rack — kept current setup",
          );
        }
      } finally {
        window.clearInterval(timer);
        if (!controller.signal.aborted) {
          setStreamElapsedMs(Math.round(performance.now() - startedAt));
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
    void runRackRequest({ prompt: text, mode: "auto" });
  };

  const handleFixFault = useCallback(
    (pin: AudioFaultPin) => {
      if (!isStreaming) void runRackRequest({ prompt: pin.patchPrompt, mode: "edit" });
    },
    [isStreaming, runRackRequest],
  );

  const handleLiveGraphChange = useCallback(
    (nextState: Record<string, unknown>, nextGraph: CompiledGraphSpec, nextNodes: number) => {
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
      activeStageId,
      compiledGraph,
      declaredDefaults,
      demoRevealSecLeft,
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
        void handleLoadAudioBlob(f, f.name);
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
  }, [handleLoadAudioBlob, handleUploadWszFile]);

  const activeClipLabel = activeClipMeta
    ? `${activeClipMeta.shortName} · ${activeClipMeta.issueTag}`
    : activeClipId === "generated" && generatedGrooveMeta
      ? `${generatedGrooveMeta.title} · ${generatedGrooveMeta.bpm} BPM`
      : (customClipName ?? "Custom Audio");

  const isLightSkin = activeCanvasPalette.isLight;
  const activeSkinMeta = SKIN_BY_ID[skin];
  const activeSkinButtonLabel = wszSkin ? wszSkin.shortLabel : activeSkinMeta.shortLabel;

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
              Drop Audio (WAV / MP3 / M4A) or Winamp Skin (.wsz) onto Racksmith
            </p>
          </div>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleLoadAudioBlob(f, f.name);
          e.target.value = "";
        }}
      />

      {/* Clean 44px Studio Header — ONE telemetry badge, Skin switcher, zero duplication */}
      <header className="studio-header relative z-50 flex h-[44px] shrink-0 items-center justify-between gap-2 border-b px-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-amber-500/45 bg-amber-500/14">
            <AudioWaveform className="h-4 w-4 text-amber-500" />
          </div>
          <h1 className="flex items-center">
            <WszBitmapText
              text="RACKSMITH"
              textSheetUrl={wszSkin?.sprites.textSheetUrl}
              textSheetWidth={wszSkin?.sprites.textSheetWidth}
              textSheetHeight={wszSkin?.sprites.textSheetHeight}
              scale={2}
              fallbackClassName="font-display hw-text-primary text-[14px] font-bold tracking-[0.12em] uppercase"
            />
          </h1>
          <span
            className={`font-mono-tech hidden items-center gap-1.5 rounded border px-2 py-0.5 text-[9px] font-semibold tracking-wider uppercase sm:flex ${
              openuiErrors.length === 0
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

        {/* Right Actions: Earbuds 3D + Skin Switcher + Share + Shortcuts (?) + Inspector [I] */}
        <div className="relative flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setEarbudsOpen(true);
              setSkinOpen(false);
              setHelpOpen(false);
            }}
            aria-label="Best experienced with earbuds"
            title="Best with earbuds & headphones"
            className="hw-button font-mono-tech flex cursor-pointer items-center gap-1.5 border px-2 py-1 text-[9.5px] font-semibold tracking-wider uppercase"
          >
            <Headphones className="h-3 w-3 text-emerald-500" />
            <span className="hidden md:inline">EARBUDS</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSkinOpen(true);
              setHelpOpen(false);
            }}
            aria-label="Browse hardware and Winamp skins"
            title="Switch hardware skin or browse 80,000+ Winamp (.wsz) skins"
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
            <span className="hidden max-w-[116px] truncate sm:inline">{activeSkinButtonLabel}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleShareRack()}
            className="hw-button font-mono-tech flex cursor-pointer items-center gap-1 border px-2 py-1 text-[9.5px] font-semibold tracking-wider uppercase hover:border-amber-400/60"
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
                    <span className="font-semibold text-amber-500">Space</span> — Play / Pause loop
                  </li>
                  <li>
                    <span className="font-semibold text-emerald-500">B</span> — Compare Raw vs.
                    Processed
                  </li>
                  <li>
                    <span className="font-semibold text-cyan-500">I</span> — Toggle OpenUI Compiler
                    code
                  </li>
                  <li>
                    <span className="font-semibold text-amber-500">⌘Z</span> — Undo rack &amp; audio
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
                    onClick={() => void handleTogglePlay()}
                    className={`flex h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-lg border transition-all ${
                      wszSkin
                        ? "hw-button"
                        : isPlaying
                          ? isLightSkin
                            ? "border-emerald-600/60 bg-emerald-600/16 text-emerald-900"
                            : "border-emerald-400/60 bg-emerald-500/18 text-emerald-200"
                          : !hasPlayedDemo
                            ? isLightSkin
                              ? "border-[#ff5500] bg-[#ff5500] text-white shadow-[0_2px_12px_rgba(255,85,0,0.28)] hover:brightness-105"
                              : "border-amber-400/75 bg-gradient-to-b from-amber-500/28 to-amber-600/12 text-amber-100 shadow-[0_0_16px_rgba(245,158,11,0.25)] hover:brightness-110"
                            : "hw-button hover:border-amber-400/60"
                    }`}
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
                      <Play
                        className={`h-3.5 w-3.5 fill-current ${!hasPlayedDemo && isLightSkin ? "text-white" : "text-amber-500"}`}
                      />
                    )}
                    <span className="font-display text-[11px] font-bold tracking-[0.06em] uppercase">
                      {isPlaying ? "Pause" : !hasPlayedDemo ? "Play Demo" : "Play"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleBypass}
                    className={`flex h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-lg border transition-all ${
                      rawBypass
                        ? isLightSkin
                          ? "border-red-600/65 bg-red-600/15 text-red-800"
                          : "border-red-500/75 bg-red-500/20 text-red-200"
                        : isLightSkin
                          ? "border-emerald-600/50 bg-emerald-600/14 text-emerald-900"
                          : "border-emerald-500/45 bg-emerald-500/12 text-emerald-200"
                    }`}
                    title="Instant A/B compare: Raw vs Processed (B)"
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${rawBypass ? "bg-red-500" : "bg-emerald-500"}`}
                    />
                    <span className="font-display text-[11px] font-bold tracking-[0.06em] uppercase">
                      {rawBypass ? "Raw Input" : "Processed"}
                    </span>
                  </button>
                </div>

                {/* Source Audio Bus (scrollable cleanly for all 5 clips + generated beats) */}
                <div className="rack-well notes-scroll flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto border p-1.5">
                  {generatedGrooveMeta && (
                    <button
                      type="button"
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
                    const selected = activeClipId === clip.id;
                    return (
                      <button
                        key={clip.id}
                        type="button"
                        onClick={() => handleSelectDemoClip(clip.id)}
                        className={`flex h-[26px] cursor-pointer items-center justify-between gap-2 rounded border px-2 text-left transition-colors ${
                          selected
                            ? "border-amber-500/65 bg-amber-500/15 hw-text-primary"
                            : "hw-chip border-transparent hover:border-amber-500/30"
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${selected ? "bg-amber-500" : "bg-[#606775]/50"}`}
                          />
                          <span className="truncate text-[10.5px] font-semibold">
                            {clip.shortName}
                          </span>
                        </div>
                        <span className="font-mono-tech hw-text-muted shrink-0 text-[8px] uppercase">
                          {clip.highlightFreqs[0]?.label}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Record Mic (3 min max) + Load (5 min max) + Export WAV */}
                <div className="grid shrink-0 grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleToggleMicRecord()}
                    className={`font-mono-tech flex h-[28px] cursor-pointer items-center justify-center gap-1 border px-1.5 text-[9px] font-semibold uppercase transition-colors ${
                      isRecordingMic
                        ? "rounded-md border-red-500 bg-red-500/22 text-red-400"
                        : "hw-button hover:border-red-400/60"
                    }`}
                    title="Record up to 6 seconds of your own voice to test Racksmith live"
                  >
                    {isRecordingMic ? (
                      <>
                        <Square className="h-2.5 w-2.5 fill-current text-red-500" />
                        <span>{formatMinSec(micElapsedSec)}</span>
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
                    disabled={isExporting}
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
                onSeek={(sec) => dspEngine.seek(sec)}
                onUpdateOpenUIVar={handleUpdateOpenUIVar}
                onFixFault={handleFixFault}
                onActiveStageChange={setActiveStageId}
              />
            </div>
          </section>

          {/* One Smart Prompt Bar (full-width & usable on 390px iPhone!) */}
          <section
            data-tour="prompt-console"
            className={`rack-faceplate wsz-tiled-panel relative flex shrink-0 flex-col gap-1.5 overflow-hidden border px-2.5 py-2 transition-all ${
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
                  value={promptInput}
                  onChange={(e) => setPromptInput(e.target.value)}
                  placeholder={
                    isStreaming
                      ? `Compiling “${activePromptLabel ?? "rack"}”...`
                      : 'Describe a fix, vibe, or beat — "add hall reverb", "overcooked music"...'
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
                  onClick={handleResetBlank}
                  disabled={isStreaming}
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
                  disabled={rackHistory.length === 0}
                  title={rackHistory.length > 0 ? `Undo (⌘Z · ${rackHistory.length})` : "Undo (⌘Z)"}
                  aria-label="Undo last rack change"
                  className="hw-button flex h-[34px] w-[34px] shrink-0 cursor-pointer items-center justify-center border hover:border-amber-500/60 disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                </button>

                <button
                  type="submit"
                  disabled={isStreaming || !promptInput.trim()}
                  className={`font-display flex h-[34px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3.5 text-[11px] font-bold tracking-[0.07em] uppercase hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45 sm:flex-none ${
                    wszSkin
                      ? "hw-button"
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
                  {isStreaming ? "Compiling…" : "Compile"}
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
                  disabled={isStreaming}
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
                isStreaming={isStreaming}
                initialState={stateOverrides}
                onParseResult={setParseResult}
                onError={setOpenuiErrors}
              >
                <DspStateBridge
                  parseResult={parseResult}
                  declaredDefaults={declaredDefaults}
                  isStreaming={isStreaming}
                  onLiveGraphChange={handleLiveGraphChange}
                />
                <Renderer.Content className="h-full" />
              </Renderer.Root>
            </RackRuntimeContext.Provider>
          </section>
        </main>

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

      {statusToast && (
        <div className="font-mono-tech fixed bottom-4 left-1/2 z-50 max-w-[92vw] -translate-x-1/2 rounded-md border border-amber-500/45 bg-[#161920]/95 px-3.5 py-1.5 text-center text-[10.5px] text-amber-200 shadow-2xl backdrop-blur">
          {statusToast}
        </div>
      )}

      <EarbudsModal open={earbudsOpen} onClose={handleCloseEarbuds} skin={skin} />

      <SkinBrowserModal
        open={skinOpen}
        onClose={() => setSkinOpen(false)}
        activeBuiltinSkin={skin}
        activeWszSkin={wszSkin}
        curatedPresets={CURATED_WSZ_SKINS}
        savedUploads={savedUploads}
        isLoadingSkin={isLoadingSkin}
        loadingLabel={loadingSkinLabel}
        errorMessage={skinError}
        onClearError={() => setSkinError(null)}
        onSelectBuiltin={handleSelectBuiltinSkin}
        onSelectCurated={(preset) => void handleSelectCuratedSkin(preset)}
        onSelectMuseumItem={(item) => void handleSelectMuseumSkin(item)}
        onLoadFromUrl={(input) => void handleLoadSkinFromUrl(input)}
        onUploadFile={(file) => void handleUploadWszFile(file)}
        onSelectUpload={(upload) => void handleSelectUpload(upload)}
        onDeleteUpload={(id) => void handleDeleteUpload(id)}
        onBrowseMuseum={handleBrowseMuseum}
        onSearchMuseum={handleSearchMuseum}
        onSurpriseMuseum={handleSurpriseMuseum}
      />
    </div>
  );
}

export default App;
