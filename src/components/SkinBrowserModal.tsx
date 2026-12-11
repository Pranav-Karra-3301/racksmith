import {
  AlertCircle,
  Check,
  Compass,
  Dices,
  ExternalLink,
  FileArchive,
  FileText,
  Link2,
  Loader2,
  Palette,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  WifiOff,
  X,
} from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RACK_SKINS, type RackSkinId, SKIN_BY_ID } from "../lib/skins";
import type {
  CompiledWszSkin,
  CuratedWszPreset,
  MuseumSkinItem,
  SavedUploadMeta,
} from "../lib/wsz/types";

export interface SkinBrowserModalProps {
  open: boolean;
  onClose: () => void;
  activeBuiltinSkin: RackSkinId;
  activeWszSkin: CompiledWszSkin | null;
  curatedPresets: readonly CuratedWszPreset[];
  savedUploads: readonly SavedUploadMeta[];
  isLoadingSkin: boolean;
  loadingLabel: string | null;
  errorMessage: string | null;
  onClearError: () => void;
  onSelectBuiltin: (id: RackSkinId) => void;
  onSelectCurated: (preset: CuratedWszPreset) => void;
  onSelectMuseumItem: (item: MuseumSkinItem) => void;
  onLoadFromUrl: (input: string) => void;
  onUploadFile: (file: File) => void;
  onSelectUpload: (upload: SavedUploadMeta) => void;
  onDeleteUpload: (id: string) => void;
  onBrowseMuseum: (offset: number) => Promise<MuseumSkinItem[]>;
  onSearchMuseum: (query: string, offset: number) => Promise<MuseumSkinItem[]>;
  onSurpriseMuseum: () => Promise<MuseumSkinItem | null>;
}

type BrowserTab = "featured" | "museum" | "custom";

const MUSEUM_PAGE_SIZE = 24;
const SEARCH_DEBOUNCE_MS = 380;
const SKELETON_KEYS = [
  "sk-0",
  "sk-1",
  "sk-2",
  "sk-3",
  "sk-4",
  "sk-5",
  "sk-6",
  "sk-7",
  "sk-8",
] as const;

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.max(1, Math.round(kb))} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

function isCuratedActive(preset: CuratedWszPreset, activeWsz: CompiledWszSkin | null): boolean {
  if (!activeWsz) return false;
  if (activeWsz.source.kind === "curated") {
    return activeWsz.source.id === preset.id || activeWsz.source.md5 === preset.md5;
  }
  if (activeWsz.source.kind === "museum") {
    return activeWsz.source.md5 === preset.md5;
  }
  return activeWsz.id === `wsz:${preset.md5}`;
}

function isMuseumItemActive(item: MuseumSkinItem, activeWsz: CompiledWszSkin | null): boolean {
  if (!activeWsz) return false;
  if (activeWsz.source.kind === "museum" || activeWsz.source.kind === "curated") {
    return activeWsz.source.md5 === item.md5;
  }
  return activeWsz.id === `wsz:${item.md5}`;
}

function buildWszSpriteStats(skin: CompiledWszSkin): string[] {
  const stats: string[] = [];
  const { sprites } = skin;
  if (sprites.eqSliderFrames.length > 0) {
    stats.push(`${sprites.eqSliderFrames.length} EQ faders`);
  }
  const cursorCount = Object.values(sprites.cursors).filter(Boolean).length;
  if (cursorCount > 0) {
    stats.push(`${cursorCount} ${cursorCount === 1 ? "cursor" : "cursors"}`);
  }
  if (sprites.textSheetUrl) {
    stats.push("bitmap font");
  }
  const digitCount = Object.values(sprites.digits).filter(Boolean).length;
  if (digitCount > 0) {
    stats.push("LCD digits");
  }
  const transportCount = Object.values(sprites.transport).filter(Boolean).length;
  if (transportCount > 0) {
    stats.push("transport chrome");
  }
  if (sprites.frameBorderImageUrl) {
    stats.push("9-slice frame");
  }
  return stats;
}

function getReadmeSnippet(readme: string | undefined): string | null {
  if (!readme) return null;
  const lines = readme
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !/^[-=_*~#+/\\|]{4,}$/.test(line));
  return lines[0] ?? null;
}

interface PreviewFallbackProps {
  swatch: string;
  accentSwatch: string;
  label: string;
}

function SkinPreviewFallback({ swatch, accentSwatch, label }: PreviewFallbackProps) {
  return (
    <div
      className="flex h-full w-full flex-col items-center justify-center gap-2 px-3 text-center"
      style={{ backgroundColor: swatch }}
    >
      <div className="flex w-28 flex-col gap-1 rounded border border-white/15 bg-black/55 p-2">
        <div
          className="h-1.5 w-full rounded-xs opacity-80"
          style={{ backgroundColor: accentSwatch }}
        />
        <div className="flex items-end gap-1 pt-1">
          <div className="h-5 w-1.5 rounded-xs" style={{ backgroundColor: accentSwatch }} />
          <div
            className="h-3 w-1.5 rounded-xs opacity-75"
            style={{ backgroundColor: accentSwatch }}
          />
          <div className="h-6 w-1.5 rounded-xs" style={{ backgroundColor: accentSwatch }} />
          <div
            className="h-4 w-1.5 rounded-xs opacity-85"
            style={{ backgroundColor: accentSwatch }}
          />
          <div
            className="h-2 w-1.5 rounded-xs opacity-60"
            style={{ backgroundColor: accentSwatch }}
          />
          <div className="ml-auto h-3 w-8 rounded-xs bg-white/15" />
        </div>
      </div>
      <span className="font-mono-tech max-w-full truncate text-[10px] text-white/75">{label}</span>
    </div>
  );
}

export function SkinBrowserModal({
  open,
  onClose,
  activeBuiltinSkin,
  activeWszSkin,
  curatedPresets,
  savedUploads,
  isLoadingSkin,
  loadingLabel,
  errorMessage,
  onClearError,
  onSelectBuiltin,
  onSelectCurated,
  onSelectMuseumItem,
  onLoadFromUrl,
  onUploadFile,
  onSelectUpload,
  onDeleteUpload,
  onBrowseMuseum,
  onSearchMuseum,
  onSurpriseMuseum,
}: SkinBrowserModalProps) {
  const [activeTab, setActiveTab] = useState<BrowserTab>("featured");
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<ReadonlySet<string>>(() => new Set());
  const [showFullReadme, setShowFullReadme] = useState(false);

  // Museum state (lazy-loaded only when the Winamp Museum tab is opened)
  const [museumItems, setMuseumItems] = useState<MuseumSkinItem[]>([]);
  const [museumInitialized, setMuseumInitialized] = useState(false);
  const [museumOffset, setMuseumOffset] = useState(0);
  const [museumHasMore, setMuseumHasMore] = useState(true);
  const [museumLoading, setMuseumLoading] = useState(false);
  const [museumLoadingMore, setMuseumLoadingMore] = useState(false);
  const [museumError, setMuseumError] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [isSurprising, setIsSurprising] = useState(false);

  // URL & Upload tab state
  const [urlInput, setUrlInput] = useState("");
  const [isDragOver, setIsDragOver] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);
  const requestSeqRef = useRef(0);
  const lastDispatchedQueryRef = useRef<string | null>(null);
  const debounceTimerRef = useRef<number | null>(null);

  // Keep async callback refs stable so parent re-renders never trigger spurious network fetches
  const browseRef = useRef(onBrowseMuseum);
  browseRef.current = onBrowseMuseum;
  const searchRef = useRef(onSearchMuseum);
  searchRef.current = onSearchMuseum;
  const surpriseRef = useRef(onSurpriseMuseum);
  surpriseRef.current = onSurpriseMuseum;

  const activeBuiltinMeta = SKIN_BY_ID[activeBuiltinSkin];
  const accentColor = activeWszSkin?.accentSwatch ?? activeBuiltinMeta.accentSwatch;

  // Escape key dismissal
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  // Clear local pending key when loading completes
  useEffect(() => {
    if (!isLoadingSkin) {
      setPendingKey(null);
    }
  }, [isLoadingSkin]);

  // Collapse readme drawer when switching skins
  const activeWszId = activeWszSkin?.id ?? null;
  useEffect(() => {
    if (activeWszId === null || activeWszId.length > 0) {
      setShowFullReadme(false);
    }
  }, [activeWszId]);

  const markImageFailed = useCallback((url: string) => {
    setFailedImages((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  }, []);

  const fetchMuseumPage = useCallback(async (query: string, offset: number, append: boolean) => {
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    setMuseumError(null);
    if (append) {
      setMuseumLoadingMore(true);
    } else {
      setMuseumLoading(true);
    }

    try {
      const trimmed = query.trim();
      const batch =
        trimmed.length > 0
          ? await searchRef.current(trimmed, offset)
          : await browseRef.current(offset);

      if (requestSeqRef.current !== seq) return;

      setMuseumInitialized(true);
      setActiveQuery(trimmed);
      setMuseumOffset(offset);
      setMuseumHasMore(batch.length >= MUSEUM_PAGE_SIZE);
      setMuseumItems((prev) => {
        if (!append) return batch;
        const seen = new Set(prev.map((item) => item.md5));
        const merged = [...prev];
        for (const item of batch) {
          if (!seen.has(item.md5)) {
            seen.add(item.md5);
            merged.push(item);
          }
        }
        return merged;
      });
    } catch (err) {
      if (requestSeqRef.current !== seq) return;
      const msg =
        err instanceof Error && err.message.trim().length > 0
          ? err.message
          : "Could not reach the Winamp Skin Museum. Check your connection and try again.";
      setMuseumError(msg);
    } finally {
      if (requestSeqRef.current === seq) {
        setMuseumLoading(false);
        setMuseumLoadingMore(false);
      }
    }
  }, []);

  // Lazy-load initial Museum skins the first time the user visits the Winamp Museum tab
  useEffect(() => {
    if (!open || activeTab !== "museum") return;
    if (museumInitialized || museumLoading || museumError !== null) return;
    lastDispatchedQueryRef.current = "";
    void fetchMuseumPage("", 0, false);
  }, [open, activeTab, museumInitialized, museumLoading, museumError, fetchMuseumPage]);

  // Debounced search while typing in the Winamp Museum tab
  useEffect(() => {
    if (!open || activeTab !== "museum" || !museumInitialized) return;
    const trimmed = searchInput.trim();
    if (lastDispatchedQueryRef.current === trimmed) return;

    const timer = window.setTimeout(() => {
      lastDispatchedQueryRef.current = trimmed;
      void fetchMuseumPage(trimmed, 0, false);
    }, SEARCH_DEBOUNCE_MS);
    debounceTimerRef.current = timer;

    return () => {
      window.clearTimeout(timer);
      if (debounceTimerRef.current === timer) {
        debounceTimerRef.current = null;
      }
    };
  }, [open, activeTab, museumInitialized, searchInput, fetchMuseumPage]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const trimmed = searchInput.trim();
    lastDispatchedQueryRef.current = trimmed;
    void fetchMuseumPage(trimmed, 0, false);
  };

  const handleClearSearch = () => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    setSearchInput("");
    lastDispatchedQueryRef.current = "";
    void fetchMuseumPage("", 0, false);
  };

  const handleLoadMore = () => {
    if (museumLoading || museumLoadingMore || !museumHasMore) return;
    void fetchMuseumPage(activeQuery, museumOffset + MUSEUM_PAGE_SIZE, true);
  };

  const handleRetryMuseum = () => {
    const trimmed = searchInput.trim();
    lastDispatchedQueryRef.current = trimmed;
    void fetchMuseumPage(trimmed, 0, false);
  };

  const handleSurpriseMe = async () => {
    if (isSurprising || isLoadingSkin) return;
    setIsSurprising(true);
    setMuseumError(null);
    try {
      const picked = await surpriseRef.current();
      if (!picked) {
        setMuseumError("Could not pick a random Winamp skin right now. Please try again.");
        return;
      }
      setPendingKey(picked.md5);
      onSelectMuseumItem(picked);
    } catch (err) {
      const msg =
        err instanceof Error && err.message.trim().length > 0
          ? err.message
          : "Surprise Me request failed. Please try again.";
      setMuseumError(msg);
    } finally {
      setIsSurprising(false);
    }
  };

  const handleUrlSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed || isLoadingSkin) return;
    setPendingKey("url");
    onLoadFromUrl(trimmed);
  };

  const dispatchFileUpload = (file: File | undefined | null) => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".wsz") && !lower.endsWith(".zip")) {
      setUploadNotice(`"${file.name}" doesn't look like a .wsz or .zip skin archive.`);
      return;
    }
    setUploadNotice(null);
    setPendingKey(`upload:${file.name}`);
    onUploadFile(file);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    dispatchFileUpload(file);
  };

  const handleDragEnter = (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setIsDragOver(true);
  };

  const handleDragOver = (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "copy";
  };

  const handleDragLeave = (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragOver(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    dispatchFileUpload(file);
  };

  const wszSpriteStats = useMemo(
    () => (activeWszSkin ? buildWszSpriteStats(activeWszSkin) : []),
    [activeWszSkin],
  );
  const readmeSnippet = useMemo(
    () => getReadmeSnippet(activeWszSkin?.readme),
    [activeWszSkin?.readme],
  );
  const hasFullReadme = Boolean(activeWszSkin?.readme && activeWszSkin.readme.trim().length > 0);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="skin-browser-modal-title"
      className="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-5"
    >
      {/* Backdrop scrim — click outside to dismiss */}
      <button
        type="button"
        aria-label="Close skin browser"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-black/70 backdrop-blur-[5px]"
      />

      {/* Dedicated .skin-browser-modal surface insulated from wild .wsz .rack-faceplate chrome */}
      <div
        className="skin-browser-modal relative z-10 flex max-h-[min(88vh,780px)] w-full max-w-[900px] flex-col overflow-hidden rounded-xl border shadow-[0_28px_80px_rgba(0,0,0,0.75)]"
        style={{
          backgroundColor: "var(--chassis-bg)",
          borderColor: "var(--panel-border)",
          color: "var(--ink-primary)",
          backgroundImage: "none",
          borderImage: "none",
        }}
      >
        {/* Modal Header */}
        <header
          className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:px-5"
          style={{
            backgroundColor: "var(--panel-mid)",
            borderColor: "var(--panel-border)",
          }}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="hw-chip flex h-8 w-8 shrink-0 items-center justify-center rounded-md border"
              style={{ borderColor: "var(--panel-border)" }}
            >
              <Palette className="h-4 w-4" style={{ color: accentColor }} />
            </span>
            <div className="min-w-0">
              <h2
                id="skin-browser-modal-title"
                className="font-display hw-text-primary truncate text-[13px] font-bold tracking-[0.1em] uppercase sm:text-[14px]"
              >
                Hardware &amp; Winamp Skins
              </h2>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="hw-chip inline-flex max-w-[260px] items-center gap-1.5 rounded-full border px-2 py-0.5">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full ring-1 ring-white/25"
                    style={{
                      backgroundColor: activeWszSkin
                        ? activeWszSkin.accentSwatch
                        : activeBuiltinMeta.accentSwatch,
                    }}
                  />
                  <span className="font-mono-tech hw-text-primary truncate text-[10.5px] font-medium">
                    {activeWszSkin ? activeWszSkin.name : activeBuiltinMeta.label}
                  </span>
                  {activeWszSkin && (
                    <span
                      className="font-mono-tech shrink-0 rounded px-1 py-px text-[9px] font-bold uppercase"
                      style={{
                        backgroundColor: "var(--well-bg)",
                        color: accentColor,
                      }}
                    >
                      .WSZ
                    </span>
                  )}
                </span>

                {activeWszSkin && (
                  <button
                    type="button"
                    disabled={isLoadingSkin}
                    onClick={() => onSelectBuiltin("studio")}
                    className="hw-button inline-flex cursor-pointer items-center gap-1 border px-2 py-0.5 text-[10.5px] font-medium transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                    style={{ borderImage: "none" }}
                    title="Reset back to built-in Studio Dark skin"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset to Studio
                  </button>
                )}

                {isLoadingSkin && (
                  <span
                    className="font-mono-tech inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px]"
                    style={{
                      backgroundColor: "var(--well-bg)",
                      borderColor: accentColor,
                      color: "var(--ink-primary)",
                    }}
                  >
                    <Loader2 className="h-3 w-3 animate-spin" style={{ color: accentColor }} />
                    <span className="max-w-[180px] truncate">
                      {loadingLabel ?? "Compiling skin..."}
                    </span>
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close skin browser"
            className="hw-button flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center border transition-opacity hover:opacity-85"
            style={{ borderImage: "none" }}
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Tab Bar */}
        <div
          role="tablist"
          aria-label="Skin browser sections"
          className="flex shrink-0 items-center gap-1 border-b px-4 pt-2 sm:px-5"
          style={{
            backgroundColor: "var(--panel-mid)",
            borderColor: "var(--panel-border)",
          }}
        >
          {(
            [
              {
                id: "featured",
                label: "Featured",
                icon: Sparkles,
                badge: String(RACK_SKINS.length + curatedPresets.length),
              },
              {
                id: "museum",
                label: "Winamp Museum",
                icon: Compass,
                badge: "80k+",
              },
              {
                id: "custom",
                label: "URL & Upload",
                icon: Upload,
                badge: savedUploads.length > 0 ? String(savedUploads.length) : undefined,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`skin-tab-${tab.id}`}
                aria-selected={isSelected}
                aria-controls={`skin-panel-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className="relative flex cursor-pointer items-center gap-1.5 rounded-t-md px-3 py-2 text-[12px] font-semibold transition-colors"
                style={{
                  backgroundColor: isSelected ? "var(--chassis-bg)" : "transparent",
                  color: isSelected ? "var(--ink-primary)" : "var(--ink-muted)",
                  borderTop: isSelected ? `2px solid ${accentColor}` : "2px solid transparent",
                  borderLeft: isSelected
                    ? "1px solid var(--panel-border)"
                    : "1px solid transparent",
                  borderRight: isSelected
                    ? "1px solid var(--panel-border)"
                    : "1px solid transparent",
                  marginBottom: isSelected ? "-1px" : "0px",
                }}
              >
                <Icon
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: isSelected ? accentColor : "var(--ink-muted)" }}
                />
                <span>{tab.label}</span>
                {tab.badge && (
                  <span
                    className="font-mono-tech rounded-full px-1.5 py-px text-[9.5px] font-medium"
                    style={{
                      backgroundColor: "var(--well-bg)",
                      color: isSelected ? "var(--ink-primary)" : "var(--ink-muted)",
                    }}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Scrollable Tab Body */}
        <div
          className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5"
          style={{ backgroundColor: "var(--chassis-bg)" }}
        >
          {/* TAB 1: FEATURED */}
          {activeTab === "featured" && (
            <div
              role="tabpanel"
              id="skin-panel-featured"
              aria-labelledby="skin-tab-featured"
              className="flex flex-col gap-5"
            >
              {/* Built-in Studio Skins row */}
              <section>
                <div className="mb-2.5 flex items-baseline justify-between gap-2">
                  <h3 className="font-display hw-text-muted text-[10.5px] font-bold tracking-[0.12em] uppercase">
                    Built-In Studio Skins
                  </h3>
                  <span className="font-mono-tech hw-text-muted text-[10px]">
                    Instant zero-latency hardware themes
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {RACK_SKINS.map((skin) => {
                    const isActive = !activeWszSkin && activeBuiltinSkin === skin.id;
                    return (
                      <button
                        key={skin.id}
                        type="button"
                        disabled={isLoadingSkin}
                        onClick={() => onSelectBuiltin(skin.id)}
                        className="group relative flex cursor-pointer flex-col gap-1.5 rounded-lg border p-2.5 text-left transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
                        style={{
                          backgroundColor: "var(--panel-mid)",
                          borderColor: isActive ? skin.accentSwatch : "var(--panel-border)",
                          boxShadow: isActive ? `0 0 0 1px ${skin.accentSwatch}` : "none",
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="flex h-5 w-8 items-center justify-end rounded border border-white/15 px-1"
                              style={{ backgroundColor: skin.swatch }}
                            >
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{ backgroundColor: skin.accentSwatch }}
                              />
                            </span>
                            <span className="hw-text-primary text-[12px] font-semibold">
                              {skin.label}
                            </span>
                          </div>
                          {isActive && (
                            <span
                              className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-black"
                              style={{ backgroundColor: skin.accentSwatch }}
                            >
                              <Check className="h-2.5 w-2.5 stroke-[3]" />
                            </span>
                          )}
                        </div>
                        <p className="hw-text-muted line-clamp-2 text-[10.5px] leading-snug">
                          {skin.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Curated Winamp .wsz Skins grid */}
              <section>
                <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="font-display hw-text-muted text-[10.5px] font-bold tracking-[0.12em] uppercase">
                    Curated Winamp .WSZ Skins
                  </h3>
                  <span className="font-mono-tech hw-text-muted text-[10px]">
                    Real sprite chrome · EQ faders · bitmap fonts · cursors
                  </span>
                </div>

                {curatedPresets.length === 0 ? (
                  <div
                    className="hw-text-muted rounded-lg border p-6 text-center text-[12px]"
                    style={{
                      backgroundColor: "var(--well-bg)",
                      borderColor: "var(--panel-border)",
                    }}
                  >
                    No curated presets available. Explore 80,000+ classics in the Winamp Museum tab!
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {curatedPresets.map((preset) => {
                      const isActive = isCuratedActive(preset, activeWszSkin);
                      const isPending = isLoadingSkin && pendingKey === preset.id;
                      const imgFailed = failedImages.has(preset.screenshotUrl);

                      return (
                        <button
                          key={preset.id}
                          type="button"
                          disabled={isLoadingSkin}
                          onClick={() => {
                            setPendingKey(preset.id);
                            onSelectCurated(preset);
                          }}
                          className="group flex cursor-pointer flex-col overflow-hidden rounded-lg border text-left transition-all hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-70"
                          style={{
                            backgroundColor: "var(--panel-mid)",
                            borderColor: isActive ? preset.accentSwatch : "var(--panel-border)",
                            boxShadow: isActive ? `0 0 0 1px ${preset.accentSwatch}` : "none",
                          }}
                        >
                          {/* Framed pixelated Winamp screenshot */}
                          <div
                            className="relative flex h-[126px] w-full items-center justify-center overflow-hidden border-b bg-black/85 p-1.5"
                            style={{ borderColor: "var(--panel-border)" }}
                          >
                            {imgFailed ? (
                              <SkinPreviewFallback
                                swatch={preset.swatch}
                                accentSwatch={preset.accentSwatch}
                                label={preset.shortLabel}
                              />
                            ) : (
                              <img
                                src={preset.screenshotUrl}
                                alt={`${preset.label} Winamp skin preview`}
                                loading="lazy"
                                onError={() => markImageFailed(preset.screenshotUrl)}
                                className="h-full w-full object-contain transition-transform duration-200 group-hover:scale-[1.03]"
                                style={{ imageRendering: "pixelated" }}
                              />
                            )}

                            {preset.tag && (
                              <span className="font-mono-tech absolute top-1.5 left-1.5 rounded bg-black/80 px-1.5 py-0.5 text-[9px] font-bold tracking-[0.08em] text-white/90 uppercase ring-1 ring-white/15">
                                {preset.tag}
                              </span>
                            )}

                            {isPending ? (
                              <span className="absolute inset-0 flex items-center justify-center bg-black/55 backdrop-blur-[1px]">
                                <span className="font-mono-tech inline-flex items-center gap-1.5 rounded-full bg-black/85 px-2.5 py-1 text-[10.5px] font-semibold text-white ring-1 ring-white/20">
                                  <Loader2
                                    className="h-3.5 w-3.5 animate-spin"
                                    style={{ color: preset.accentSwatch }}
                                  />
                                  Loading...
                                </span>
                              </span>
                            ) : (
                              isActive && (
                                <span
                                  className="absolute top-1.5 right-1.5 flex h-5 w-5 items-center justify-center rounded-full text-black shadow-md"
                                  style={{ backgroundColor: preset.accentSwatch }}
                                  title="Active skin"
                                >
                                  <Check className="h-3 w-3 stroke-[3]" />
                                </span>
                              )
                            )}
                          </div>

                          {/* Card metadata */}
                          <div className="flex flex-1 flex-col gap-1 p-2.5">
                            <div className="flex items-center gap-1.5">
                              <span
                                className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border border-white/20"
                                style={{ backgroundColor: preset.swatch }}
                              >
                                <span
                                  className="h-1.5 w-1.5 rounded-full"
                                  style={{ backgroundColor: preset.accentSwatch }}
                                />
                              </span>
                              <span className="hw-text-primary truncate text-[12.5px] font-semibold">
                                {preset.label}
                              </span>
                            </div>
                            <p className="hw-text-muted line-clamp-2 text-[11px] leading-snug">
                              {preset.description}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* TAB 2: WINAMP MUSEUM */}
          {activeTab === "museum" && (
            <div
              role="tabpanel"
              id="skin-panel-museum"
              aria-labelledby="skin-tab-museum"
              className="flex flex-col gap-3.5"
            >
              {/* Search + Surprise Me + External Museum link bar */}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <form onSubmit={handleSearchSubmit} className="relative flex flex-1 items-center">
                  <Search className="hw-text-muted pointer-events-none absolute left-3 h-3.5 w-3.5" />
                  <input
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Search 80,000+ classic Winamp skins... e.g. gameboy, synth, mac, cyber, mario"
                    aria-label="Search Winamp Skin Museum"
                    className="hw-text-primary w-full rounded-md border py-2 pr-16 pl-9 text-[12px] outline-none placeholder:opacity-55 focus:ring-1"
                    style={{
                      backgroundColor: "var(--well-bg)",
                      borderColor: "var(--panel-border)",
                    }}
                  />
                  {searchInput.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearSearch}
                      aria-label="Clear search"
                      className="hw-text-muted absolute right-14 flex h-5 w-5 cursor-pointer items-center justify-center rounded hover:opacity-100"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={museumLoading}
                    className="hw-button font-mono-tech absolute right-1.5 cursor-pointer border px-2 py-1 text-[10.5px] font-semibold disabled:opacity-50"
                    style={{ borderImage: "none" }}
                  >
                    Go
                  </button>
                </form>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    disabled={isSurprising || isLoadingSkin}
                    onClick={() => void handleSurpriseMe()}
                    className="hw-button inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 border px-3 py-2 text-[12px] font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55 sm:flex-none"
                    style={{ borderImage: "none" }}
                  >
                    {isSurprising ? (
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin"
                        style={{ color: accentColor }}
                      />
                    ) : (
                      <Dices className="h-3.5 w-3.5" style={{ color: accentColor }} />
                    )}
                    Surprise Me
                  </button>

                  <a
                    href="https://skins.webamp.org/"
                    target="_blank"
                    rel="noreferrer"
                    title="Open Winamp Skin Museum in new tab"
                    className="hw-button inline-flex cursor-pointer items-center gap-1.5 border px-2.5 py-2 text-[11.5px] font-medium transition-opacity hover:opacity-90"
                    style={{ borderImage: "none" }}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Museum</span>
                  </a>
                </div>
              </div>

              {/* Context status strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="font-mono-tech hw-text-muted">
                  {museumLoading && museumItems.length === 0
                    ? "Connecting to Winamp Skin Museum..."
                    : activeQuery.length > 0
                      ? `Showing ${museumItems.length} result${museumItems.length === 1 ? "" : "s"} for "${activeQuery}"`
                      : `Popular classics from Winamp Skin Museum (${museumItems.length} loaded)`}
                </span>
                {activeQuery.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    className="font-mono-tech cursor-pointer text-[10.5px] underline-offset-2 hover:underline"
                    style={{ color: accentColor }}
                  >
                    Back to popular skins
                  </button>
                )}
              </div>

              {/* Museum error / offline retry state */}
              {museumError !== null && (
                <div
                  className="flex flex-col items-center justify-center gap-2.5 rounded-lg border px-5 py-7 text-center"
                  style={{
                    backgroundColor: "var(--well-bg)",
                    borderColor: "var(--panel-border)",
                  }}
                >
                  <WifiOff className="h-6 w-6 text-amber-400" />
                  <p className="hw-text-primary max-w-md text-[12.5px] font-medium">
                    {museumError}
                  </p>
                  <button
                    type="button"
                    onClick={handleRetryMuseum}
                    className="hw-button inline-flex cursor-pointer items-center gap-1.5 border px-3 py-1.5 text-[11.5px] font-semibold"
                    style={{ borderImage: "none" }}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Retry
                  </button>
                </div>
              )}

              {/* Initial skeleton grid */}
              {museumLoading && museumItems.length === 0 && museumError === null && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {SKELETON_KEYS.map((key) => (
                    <div
                      key={key}
                      className="flex animate-pulse flex-col overflow-hidden rounded-lg border"
                      style={{
                        backgroundColor: "var(--panel-mid)",
                        borderColor: "var(--panel-border)",
                      }}
                    >
                      <div className="h-[118px] w-full bg-black/55" />
                      <div className="flex items-center justify-between gap-2 p-2.5">
                        <div className="h-3 w-2/3 rounded bg-white/10" />
                        <div className="h-3 w-8 rounded bg-white/10" />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Empty search results */}
              {!museumLoading &&
                museumError === null &&
                museumInitialized &&
                museumItems.length === 0 && (
                  <div
                    className="flex flex-col items-center justify-center gap-2.5 rounded-lg border px-5 py-9 text-center"
                    style={{
                      backgroundColor: "var(--well-bg)",
                      borderColor: "var(--panel-border)",
                    }}
                  >
                    <Search className="hw-text-muted h-6 w-6 opacity-60" />
                    <p className="hw-text-primary text-[12.5px] font-medium">
                      No Winamp skins matched &ldquo;{activeQuery}&rdquo;
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={handleClearSearch}
                        className="hw-button cursor-pointer border px-3 py-1.5 text-[11.5px] font-semibold"
                        style={{ borderImage: "none" }}
                      >
                        Browse Popular
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSurpriseMe()}
                        className="hw-button inline-flex cursor-pointer items-center gap-1.5 border px-3 py-1.5 text-[11.5px] font-semibold"
                        style={{ borderImage: "none" }}
                      >
                        <Dices className="h-3.5 w-3.5" style={{ color: accentColor }} />
                        Try Surprise Me
                      </button>
                    </div>
                  </div>
                )}

              {/* 3-Column Museum Skin Grid */}
              {museumItems.length > 0 && (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {museumItems.map((item) => {
                      const isActive = isMuseumItemActive(item, activeWszSkin);
                      const isPending = isLoadingSkin && pendingKey === item.md5;
                      const imgFailed = failedImages.has(item.screenshotUrl);

                      return (
                        <button
                          key={item.md5}
                          type="button"
                          disabled={isLoadingSkin}
                          onClick={() => {
                            setPendingKey(item.md5);
                            onSelectMuseumItem(item);
                          }}
                          title={`Apply ${item.displayName}`}
                          className="group flex cursor-pointer flex-col overflow-hidden rounded-lg border text-left transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-70"
                          style={{
                            backgroundColor: "var(--panel-mid)",
                            borderColor: isActive ? accentColor : "var(--panel-border)",
                            boxShadow: isActive ? `0 0 0 1px ${accentColor}` : "none",
                          }}
                        >
                          <div
                            className="relative flex h-[118px] w-full items-center justify-center overflow-hidden border-b bg-black/85 p-1"
                            style={{ borderColor: "var(--panel-border)" }}
                          >
                            {imgFailed ? (
                              <SkinPreviewFallback
                                swatch="#1b1e28"
                                accentSwatch={accentColor}
                                label={item.displayName}
                              />
                            ) : (
                              <img
                                src={item.screenshotUrl}
                                alt={`${item.displayName} Winamp skin`}
                                loading="lazy"
                                onError={() => markImageFailed(item.screenshotUrl)}
                                className="h-full w-full object-contain transition-transform duration-200 group-hover:scale-[1.04]"
                                style={{ imageRendering: "pixelated" }}
                              />
                            )}

                            {isPending ? (
                              <span className="absolute inset-0 flex items-center justify-center bg-black/55 backdrop-blur-[1px]">
                                <Loader2
                                  className="h-5 w-5 animate-spin"
                                  style={{ color: accentColor }}
                                />
                              </span>
                            ) : (
                              isActive && (
                                <span
                                  className="absolute top-1.5 right-1.5 flex h-5 w-5 items-center justify-center rounded-full text-black shadow-md"
                                  style={{ backgroundColor: accentColor }}
                                >
                                  <Check className="h-3 w-3 stroke-[3]" />
                                </span>
                              )
                            )}
                          </div>

                          <div className="flex items-center justify-between gap-2 px-2.5 py-2">
                            <span className="hw-text-primary truncate text-[11.5px] font-semibold">
                              {item.displayName}
                            </span>
                            <span
                              className="font-mono-tech shrink-0 text-[9.5px] font-semibold uppercase opacity-60 transition-opacity group-hover:opacity-100"
                              style={{ color: isActive ? accentColor : "var(--ink-muted)" }}
                            >
                              {isActive ? "Active" : "Apply"}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Pagination Load More */}
                  {museumHasMore && (
                    <div className="flex justify-center pt-1 pb-2">
                      <button
                        type="button"
                        disabled={museumLoadingMore || museumLoading}
                        onClick={handleLoadMore}
                        className="hw-button inline-flex cursor-pointer items-center gap-2 border px-5 py-2 text-[12px] font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55"
                        style={{ borderImage: "none" }}
                      >
                        {museumLoadingMore ? (
                          <>
                            <Loader2
                              className="h-3.5 w-3.5 animate-spin"
                              style={{ color: accentColor }}
                            />
                            Loading more skins...
                          </>
                        ) : (
                          <>Load More Skins (+{MUSEUM_PAGE_SIZE})</>
                        )}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* TAB 3: URL & UPLOAD */}
          {activeTab === "custom" && (
            <div
              role="tabpanel"
              id="skin-panel-custom"
              aria-labelledby="skin-tab-custom"
              className="flex flex-col gap-5"
            >
              {/* Paste URL Form */}
              <section
                className="rounded-lg border p-3.5 sm:p-4"
                style={{
                  backgroundColor: "var(--panel-mid)",
                  borderColor: "var(--panel-border)",
                }}
              >
                <div className="mb-2 flex items-center gap-1.5">
                  <Link2 className="h-3.5 w-3.5" style={{ color: accentColor }} />
                  <h3 className="font-display hw-text-primary text-[11.5px] font-bold tracking-[0.08em] uppercase">
                    Load From URL, Museum Link, or MD5
                  </h3>
                </div>

                <form onSubmit={handleUrlSubmit} className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="https://skins.webamp.org/skin/5e4f1027.../ or direct .wsz URL or MD5"
                    aria-label="Winamp skin URL or MD5"
                    className="font-mono-tech hw-text-primary flex-1 rounded-md border px-3 py-2 text-[11.5px] outline-none placeholder:opacity-55 focus:ring-1"
                    style={{
                      backgroundColor: "var(--well-bg)",
                      borderColor: "var(--panel-border)",
                    }}
                  />
                  <button
                    type="submit"
                    disabled={urlInput.trim().length === 0 || isLoadingSkin}
                    className="hw-button inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 border px-4 py-2 text-[12px] font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                    style={{ borderImage: "none" }}
                  >
                    {isLoadingSkin && pendingKey === "url" ? (
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin"
                        style={{ color: accentColor }}
                      />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" style={{ color: accentColor }} />
                    )}
                    Load Skin
                  </button>
                </form>

                <p className="hw-text-muted mt-2 text-[11px]">
                  Paste any{" "}
                  <span className="font-mono-tech">skins.webamp.org/skin/&lt;md5&gt;/</span> page
                  URL, a bare 32-char MD5 hash, or a CORS-enabled direct{" "}
                  <span className="font-mono-tech">.wsz</span> download URL.
                </p>
              </section>

              {/* Local File Drag & Drop / File Picker */}
              <section>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".wsz,.zip"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={isLoadingSkin}
                  onClick={() => fileInputRef.current?.click()}
                  onDragEnter={handleDragEnter}
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  className="flex w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-7 text-center transition-all disabled:cursor-not-allowed disabled:opacity-60"
                  style={{
                    backgroundColor: isDragOver ? "var(--panel-mid)" : "var(--well-bg)",
                    borderColor: isDragOver ? accentColor : "var(--panel-border)",
                    boxShadow: isDragOver ? `0 0 0 1px ${accentColor}` : "none",
                  }}
                >
                  <span
                    className="hw-chip flex h-10 w-10 items-center justify-center rounded-full border"
                    style={{
                      borderColor: isDragOver ? accentColor : "var(--panel-border)",
                    }}
                  >
                    <Upload className="h-4.5 w-4.5" style={{ color: accentColor }} />
                  </span>
                  <div>
                    <p className="hw-text-primary text-[12.5px] font-semibold">
                      {isDragOver
                        ? "Release to load & save .wsz skin"
                        : "Drop a local .wsz or .zip skin here, or click to browse"}
                    </p>
                    <p className="hw-text-muted mt-0.5 text-[11px]">
                      Parsed locally in your browser &amp; saved to your personal library
                    </p>
                  </div>
                </button>

                {uploadNotice && (
                  <p className="mt-2 flex items-center gap-1.5 text-[11.5px] text-amber-400">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>{uploadNotice}</span>
                  </p>
                )}
              </section>

              {/* Saved Uploads List */}
              <section>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h3 className="font-display hw-text-muted text-[10.5px] font-bold tracking-[0.12em] uppercase">
                    Your Saved Uploads
                  </h3>
                  <span className="font-mono-tech hw-text-muted text-[10.5px]">
                    {savedUploads.length} {savedUploads.length === 1 ? "skin" : "skins"} stored
                  </span>
                </div>

                {savedUploads.length === 0 ? (
                  <div
                    className="hw-text-muted rounded-lg border px-4 py-6 text-center text-[11.5px]"
                    style={{
                      backgroundColor: "var(--well-bg)",
                      borderColor: "var(--panel-border)",
                    }}
                  >
                    No custom skins uploaded yet. Drop a{" "}
                    <span className="font-mono-tech">.wsz</span> archive above to keep it ready for
                    1-click switching.
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    {savedUploads.map((upload) => {
                      const isActive =
                        activeWszSkin?.source.kind === "upload" &&
                        activeWszSkin.source.id === upload.id;
                      const isPending = isLoadingSkin && pendingKey === `saved:${upload.id}`;

                      return (
                        <div
                          key={upload.id}
                          className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 transition-colors"
                          style={{
                            backgroundColor: "var(--panel-mid)",
                            borderColor: isActive ? accentColor : "var(--panel-border)",
                            boxShadow: isActive ? `0 0 0 1px ${accentColor}` : "none",
                          }}
                        >
                          <button
                            type="button"
                            disabled={isLoadingSkin}
                            onClick={() => {
                              setPendingKey(`saved:${upload.id}`);
                              onSelectUpload(upload);
                            }}
                            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left disabled:cursor-not-allowed disabled:opacity-65"
                          >
                            <span
                              className="hw-chip flex h-8 w-8 shrink-0 items-center justify-center rounded border"
                              style={{ borderColor: "var(--panel-border)" }}
                            >
                              {isPending ? (
                                <Loader2
                                  className="h-4 w-4 animate-spin"
                                  style={{ color: accentColor }}
                                />
                              ) : (
                                <FileArchive
                                  className="h-4 w-4"
                                  style={{ color: isActive ? accentColor : "var(--ink-muted)" }}
                                />
                              )}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span
                                  className="hw-text-primary truncate text-[12.5px] font-semibold"
                                  title={upload.name}
                                >
                                  {upload.name}
                                </span>
                                {isActive && (
                                  <span
                                    className="font-mono-tech shrink-0 rounded-full px-1.5 py-px text-[9px] font-bold text-black uppercase"
                                    style={{ backgroundColor: accentColor }}
                                  >
                                    Active
                                  </span>
                                )}
                              </div>
                              <div className="font-mono-tech hw-text-muted text-[10.5px]">
                                {formatFileSize(upload.sizeBytes)}
                              </div>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => onDeleteUpload(upload.id)}
                            aria-label={`Delete ${upload.name}`}
                            title={`Delete ${upload.name}`}
                            className="hw-text-muted flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md border border-transparent transition-colors hover:border-red-500/40 hover:bg-red-500/15 hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>

        {/* Footer Status / Error Bar */}
        <footer
          className="shrink-0 border-t px-4 py-2.5 sm:px-5"
          style={{
            backgroundColor: "var(--panel-mid)",
            borderColor: "var(--panel-border)",
          }}
        >
          {errorMessage ? (
            <div className="flex items-center justify-between gap-3 rounded-md border border-red-500/45 bg-red-500/12 px-3 py-2 text-[11.5px] text-red-300">
              <div className="flex min-w-0 items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
                <span className="min-w-0 break-words">{errorMessage}</span>
              </div>
              <button
                type="button"
                onClick={onClearError}
                aria-label="Dismiss error"
                className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded text-red-200 hover:bg-red-500/20"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : activeWszSkin ? (
            <div className="flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-mono-tech font-semibold" style={{ color: accentColor }}>
                    {activeWszSkin.name}
                  </span>
                  {wszSpriteStats.length > 0 && (
                    <span className="font-mono-tech hw-text-muted text-[10.5px]">
                      {wszSpriteStats.join(" · ")}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {hasFullReadme && (
                    <button
                      type="button"
                      onClick={() => setShowFullReadme((prev) => !prev)}
                      className="hw-chip font-mono-tech inline-flex cursor-pointer items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium transition-opacity hover:opacity-90"
                    >
                      <FileText className="h-3 w-3" />
                      {showFullReadme ? "Hide README" : "README"}
                    </button>
                  )}
                  <span className="font-mono-tech hw-text-muted hidden text-[10px] sm:inline">
                    ESC to close
                  </span>
                </div>
              </div>

              {readmeSnippet && !showFullReadme && (
                <p
                  className="font-mono-tech hw-text-muted truncate text-[10.5px]"
                  title={readmeSnippet}
                >
                  &ldquo;{readmeSnippet}&rdquo;
                </p>
              )}

              {showFullReadme && activeWszSkin.readme && (
                <pre
                  className="font-mono-tech hw-text-secondary max-h-[112px] overflow-auto rounded border p-2 text-[10.5px] leading-relaxed whitespace-pre-wrap"
                  style={{
                    backgroundColor: "var(--well-bg)",
                    borderColor: "var(--panel-border)",
                  }}
                >
                  {activeWszSkin.readme.trim()}
                </pre>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3 text-[11px]">
              <span className="hw-text-muted truncate">
                <strong className="hw-text-primary font-semibold">{activeBuiltinMeta.label}</strong>{" "}
                — {activeBuiltinMeta.description}
              </span>
              <span className="font-mono-tech hw-text-muted shrink-0 text-[10px]">
                ESC to close
              </span>
            </div>
          )}
        </footer>
      </div>
    </div>
  );
}
