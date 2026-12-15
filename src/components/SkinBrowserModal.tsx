import "./SkinBrowserModal.css";
import {
  AlertCircle,
  AudioLines,
  Check,
  Compass,
  Dices,
  ExternalLink,
  FileArchive,
  FileText,
  Grid2X2,
  Link2,
  Loader2,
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
import { CURATED_WSZ_SKINS } from "../lib/wsz/curated";
import { fetchMuseumPage as loadMuseumPage } from "../lib/wsz/museumClient";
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
  curatedPresets?: readonly CuratedWszPreset[];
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
  onSurpriseMuseum: () => void;
  temporary: boolean;
  sessionOnly: boolean;
  onSave: () => void;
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
  if (sprites.titlebarFullUrl) stats.push("title artwork");
  return stats;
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
  curatedPresets = CURATED_WSZ_SKINS,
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
  temporary,
  sessionOnly,
  onSave,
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
  const isSurprising = isLoadingSkin && pendingKey === "surprise";

  // URL & Upload tab state
  const [urlInput, setUrlInput] = useState("");
  const [isDragOver, setIsDragOver] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);
  const museumRequest = useRef<AbortController | null>(null);
  const lastDispatchedQueryRef = useRef<string | null>(null);
  const debounceTimerRef = useRef<number | null>(null);

  const accentColor = "var(--selection)";
  const currentName = activeWszSkin?.name ?? SKIN_BY_ID[activeBuiltinSkin].label;

  useEffect(() => () => museumRequest.current?.abort(), []);

  const windowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const modal = windowRef.current;
    if (!open || !modal) return;
    const trigger = document.activeElement;
    modal
      .querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')
      ?.focus({ preventScroll: true });
    return () => {
      if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true });
    };
  }, [open]);

  // Escape key dismissal
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Tab" && windowRef.current) {
        const controls = windowRef.current.querySelectorAll<HTMLElement>(
          'button:enabled:not([tabindex="-1"]), a[href], input:not([type="file"]):enabled',
        );
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (
          first &&
          last &&
          (document.activeElement === (e.shiftKey ? first : last) ||
            !windowRef.current.contains(document.activeElement))
        ) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }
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
    museumRequest.current?.abort();
    const request = new AbortController();
    museumRequest.current = request;
    setMuseumError(null);
    if (append) {
      setMuseumLoadingMore(true);
    } else {
      setMuseumLoading(true);
    }

    try {
      const trimmed = query.trim();
      const { items: batch, rawCount } = await loadMuseumPage(
        trimmed,
        MUSEUM_PAGE_SIZE,
        offset,
        request.signal,
      );
      if (request.signal.aborted) return;

      setMuseumInitialized(true);
      setActiveQuery(trimmed);
      setMuseumOffset(offset);
      setMuseumHasMore(rawCount >= MUSEUM_PAGE_SIZE);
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
      if (request.signal.aborted) return;
      const msg =
        err instanceof Error && err.message.trim().length > 0
          ? err.message
          : "Could not reach the Winamp Skin Museum. Check your connection and try again.";
      setMuseumError(msg);
    } finally {
      if (!request.signal.aborted) {
        setMuseumLoading(false);
        setMuseumLoadingMore(false);
      }
    }
  }, []);

  // Lazy-load initial Museum skins the first time the user visits the Winamp Museum tab
  useEffect(() => {
    if (!open || activeTab !== "museum") return;
    if (
      museumInitialized ||
      (museumLoading && !museumRequest.current?.signal.aborted) ||
      museumError !== null
    )
      return;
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

  const handleSurpriseMe = () => {
    setPendingKey("surprise");
    setMuseumError(null);
    onSurpriseMuseum();
  };

  const handleUrlSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) return;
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
  const hasFullReadme = Boolean(activeWszSkin?.readme && activeWszSkin.readme.trim().length > 0);

  if (!open) return null;

  const library = [
    ...RACK_SKINS.map((skin) => ({
      ...skin,
      selected: !activeWszSkin && activeBuiltinSkin === skin.id,
      apply: () => onSelectBuiltin(skin.id),
    })),
    ...curatedPresets.map((preset) => ({
      ...preset,
      selected: isCuratedActive(preset, activeWszSkin),
      apply: () => {
        setPendingKey(preset.id);
        onSelectCurated(preset);
      },
    })),
  ];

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
        aria-label="Close themes"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-black/65 backdrop-blur-[4px]"
        tabIndex={-1}
      />

      <div className="skin-browser-modal skin-window" ref={windowRef}>
        <header className="skin-toolbar">
          <h2 id="skin-browser-modal-title">
            <AudioLines size={21} strokeWidth={2.5} aria-hidden="true" /> Themes
          </h2>
          <div className="skin-tabs" role="tablist" aria-label="Theme browser sections">
            {(
              [
                { id: "featured", label: "Library", icon: Grid2X2 },
                { id: "museum", label: "Winamp Museum", icon: Compass },
                { id: "custom", label: "Import", icon: Upload },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                type="button"
                key={id}
                role="tab"
                id={`skin-tab-${id}`}
                aria-selected={activeTab === id}
                aria-controls={`skin-panel-${id}`}
                tabIndex={activeTab === id ? 0 : -1}
                onClick={() => setActiveTab(id)}
                onKeyDown={(event) => {
                  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                  event.preventDefault();
                  const tabs = Array.from(
                    event.currentTarget.parentElement?.querySelectorAll("button") ?? [],
                  );
                  const next =
                    event.key === "Home"
                      ? 0
                      : event.key === "End"
                        ? tabs.length - 1
                        : (tabs.indexOf(event.currentTarget) +
                            (event.key === "ArrowRight" ? 1 : -1) +
                            tabs.length) %
                          tabs.length;
                  tabs[next]?.click();
                  tabs[next]?.focus();
                }}
              >
                <Icon size={15} aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
          <div className="skin-tools">
            {activeWszSkin && (
              <>
                {(hasFullReadme ||
                  wszSpriteStats.length > 0 ||
                  activeWszSkin.sprites.mainBgUrl) && (
                  <button
                    type="button"
                    aria-label="Skin details"
                    title="Skin details"
                    aria-expanded={showFullReadme}
                    onClick={() => setShowFullReadme((open) => !open)}
                  >
                    <FileText size={16} />
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Reset to Studio"
                  title="Reset to Studio"
                  onClick={() => onSelectBuiltin("studio")}
                >
                  <RotateCcw size={16} />
                </button>
              </>
            )}
            <button type="button" onClick={onClose} aria-label="Close themes">
              <X size={19} />
            </button>
          </div>
        </header>
        {(temporary || sessionOnly) && (
          <aside className="skin-save">
            <span role="status">
              <strong>{currentName}</strong>
              {sessionOnly
                ? " is available for this session only. Browser storage is unavailable."
                : " is a temporary shared theme."}
            </span>
            {temporary && (
              <button
                type="button"
                className="skin-action"
                disabled={isLoadingSkin}
                onClick={onSave}
              >
                Save theme
              </button>
            )}
          </aside>
        )}
        {showFullReadme && activeWszSkin && (
          <aside className="skin-details">
            <strong>{activeWszSkin.name}</strong>
            {activeWszSkin.sprites.mainBgUrl && (
              <img
                src={activeWszSkin.sprites.mainBgUrl}
                className="wsz-pixel"
                width={275}
                height={116}
                alt="Original Winamp player artwork"
              />
            )}
            {"screenshotUrl" in activeWszSkin.source && (
              <a
                href={activeWszSkin.source.screenshotUrl}
                target="_blank"
                rel="noreferrer"
                className="w-fit underline"
              >
                Original Museum screenshot
              </a>
            )}
            {wszSpriteStats.length > 0 && <span>{wszSpriteStats.join(" · ")}</span>}
            {hasFullReadme && <pre>{activeWszSkin.readme?.trim()}</pre>}
          </aside>
        )}
        {isLoadingSkin && (
          <span role="status" className="sr-only">
            Loading {loadingLabel ?? "skin"}
          </span>
        )}
        <div className="skin-content" key={activeTab}>
          {activeTab === "featured" && (
            <div
              className="skin-library"
              role="tabpanel"
              id="skin-panel-featured"
              aria-labelledby="skin-tab-featured"
            >
              {library.map(({ id, label, swatch, accentSwatch, selected, apply }) => {
                const preview = `/skins/previews/${id}.jpg`;
                return (
                  <button
                    type="button"
                    key={id}
                    aria-pressed={selected}
                    aria-label={label}
                    disabled={isLoadingSkin && pendingKey === id}
                    className="skin-choice"
                    onClick={apply}
                  >
                    <span className="skin-sample">
                      {failedImages.has(preview) ? (
                        <SkinPreviewFallback
                          label={label}
                          swatch={swatch}
                          accentSwatch={accentSwatch}
                        />
                      ) : (
                        <img
                          src={preview}
                          alt=""
                          width="480"
                          height="270"
                          draggable={false}
                          onError={() => markImageFailed(preview)}
                        />
                      )}
                    </span>
                    <span className="skin-caption">
                      <span>{label}</span>
                      {isLoadingSkin && pendingKey === id ? (
                        <Loader2 size={16} className="animate-spin" />
                      ) : selected ? (
                        <Check size={15} strokeWidth={3} aria-hidden="true" />
                      ) : null}
                    </span>
                  </button>
                );
              })}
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
                    placeholder="Search Winamp skins"
                    aria-label="Search Winamp Skin Museum"
                    className="hw-text-primary w-full rounded-md border py-2 pr-16 pl-9 text-[12px] outline-none"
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
                    className="skin-action font-mono-tech absolute right-1.5 cursor-pointer border px-2 py-1 text-[10.5px] font-semibold disabled:opacity-50"
                    style={{ borderImage: "none" }}
                  >
                    Go
                  </button>
                </form>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    disabled={isSurprising}
                    onClick={() => void handleSurpriseMe()}
                    className="skin-action inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 border px-3 py-2 text-[12px] font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55 sm:flex-none"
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
                    className="skin-action inline-flex cursor-pointer items-center gap-1.5 border px-2.5 py-2 text-[11.5px] font-medium transition-opacity hover:opacity-90"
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
                    ? "Loading skins…"
                    : activeQuery.length > 0
                      ? `Showing ${museumItems.length} result${museumItems.length === 1 ? "" : "s"} for "${activeQuery}"`
                      : `Popular · ${museumItems.length} skins`}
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
                    className="skin-action inline-flex cursor-pointer items-center gap-1.5 border px-3 py-1.5 text-[11.5px] font-semibold"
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
                !museumHasMore &&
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
                        className="skin-action cursor-pointer border px-3 py-1.5 text-[11.5px] font-semibold"
                        style={{ borderImage: "none" }}
                      >
                        Browse Popular
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSurpriseMe()}
                        className="skin-action inline-flex cursor-pointer items-center gap-1.5 border px-3 py-1.5 text-[11.5px] font-semibold"
                        style={{ borderImage: "none" }}
                      >
                        <Dices className="h-3.5 w-3.5" style={{ color: accentColor }} />
                        Try Surprise Me
                      </button>
                    </div>
                  </div>
                )}

              {/* 3-Column Museum Skin Grid */}
              {(museumItems.length > 0 || (museumInitialized && museumHasMore)) && (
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
                          aria-pressed={isActive}
                          disabled={isPending}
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
                        className="skin-action inline-flex cursor-pointer items-center gap-2 border px-5 py-2 text-[12px] font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55"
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
                          <>Load More Skins</>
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
                    Skin link
                  </h3>
                </div>

                <form onSubmit={handleUrlSubmit} className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="Museum link, .wsz URL or MD5"
                    aria-label="Winamp skin URL or MD5"
                    className="font-mono-tech hw-text-primary min-w-0 flex-1 rounded-md border px-3 py-2 text-[12px] outline-none"
                    style={{
                      backgroundColor: "var(--well-bg)",
                      borderColor: "var(--panel-border)",
                    }}
                  />
                  <button
                    type="submit"
                    disabled={urlInput.trim().length === 0}
                    className="skin-action inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 border px-4 py-2 text-[12px] font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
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
                    className="skin-file-icon flex h-10 w-10 items-center justify-center rounded-full border"
                    style={{
                      borderColor: isDragOver ? accentColor : "var(--panel-border)",
                    }}
                  >
                    <Upload className="h-4.5 w-4.5" style={{ color: accentColor }} />
                  </span>
                  <div>
                    <p className="hw-text-primary text-[12.5px] font-semibold">
                      {isDragOver
                        ? "Release to import"
                        : "Drop a .wsz or .zip file, or click to browse"}
                    </p>
                    <p className="hw-text-muted mt-0.5 text-[11px]">Saved in this browser</p>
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
                    Saved skins
                  </h3>
                  <span className="font-mono-tech hw-text-muted text-[10.5px]">
                    {savedUploads.length} {savedUploads.length === 1 ? "skin" : "skins"}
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
                    No saved skins yet.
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
                            aria-pressed={isActive}
                            disabled={isPending}
                            onClick={() => {
                              setPendingKey(`saved:${upload.id}`);
                              onSelectUpload(upload);
                            }}
                            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left disabled:cursor-not-allowed disabled:opacity-65"
                          >
                            <span
                              className="skin-file-icon flex h-8 w-8 shrink-0 items-center justify-center rounded border"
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
                                {upload.sessionOnly ? " · Session only" : ""}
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

        {errorMessage && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 border-t border-red-400/40 px-4 py-3 text-sm text-red-300"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="min-w-0 flex-1 break-words">{errorMessage}</span>
            <button
              type="button"
              aria-label="Dismiss error"
              className="cursor-pointer p-1"
              onClick={onClearError}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
