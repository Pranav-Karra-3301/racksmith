import type { RackSkinId } from "../skins";
import type { ArchiveRequest, LoadedSkin } from "./loader";
import {
  isBuiltinSkinId,
  readPersistedSkinSelection,
  savePersistedSkinSelection,
} from "./selection";
import type { CompiledWszSkin, SavedUploadMeta } from "./types";

type Request = ArchiveRequest | { kind: "builtin"; id: RackSkinId };
interface SkinState {
  skin: RackSkinId;
  wszSkin: CompiledWszSkin | null;
  savedUploads: SavedUploadMeta[];
  loadingLabel: string | null;
  errorMessage: string | null;
  temporary: boolean;
  sessionOnly: boolean;
}

function loadLabel(request: ArchiveRequest) {
  switch (request.kind) {
    case "file":
      return request.file.name;
    case "input":
      return "Winamp skin";
    case "item":
      return request.item.displayName;
    case "curated":
      return request.id;
    case "surprise":
      return "Surprise Me";
    default:
      return request.name;
  }
}

/** One selection per intent, allocated before the first async step. Abort can
 * stop network work, and the final check covers uninterruptible bitmap reads. */
export class SkinController {
  private state: SkinState;
  private listeners = new Set<() => void>();
  private pending?: AbortController;
  private listVersion = 0;
  private recent: string[] = [];
  private active?: LoadedSkin;
  private readonly shared?: Request;

  constructor(shared?: string) {
    const saved = readPersistedSkinSelection();
    if (isBuiltinSkinId(shared)) this.shared = { kind: "builtin", id: shared };
    else if (shared?.startsWith("wsz:")) this.shared = { kind: "input", input: shared.slice(4) };
    this.state = {
      skin:
        this.shared?.kind === "builtin"
          ? this.shared.id
          : saved.kind === "builtin"
            ? saved.id
            : "studio",
      wszSkin: null,
      savedUploads: [],
      loadingLabel: null,
      errorMessage: null,
      temporary: false,
      sessionOnly: false,
    };
  }

  snapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private update(change: Partial<SkinState>) {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }

  clearError = () => this.update({ errorMessage: null });

  cancel = () => {
    this.pending?.abort();
    this.pending = undefined;
    this.listVersion++;
    if (this.state.loadingLabel) this.update({ loadingLabel: null });
  };

  async restore(notify?: (message: string) => void) {
    return this.select(
      this.shared ?? readPersistedSkinSelection(),
      this.shared ? "shared" : "restore",
      notify,
    );
  }

  async select(
    request: Request,
    mode: "shared" | "restore" | "user" = "user",
    notify?: (message: string) => void,
  ): Promise<boolean> {
    this.pending?.abort();
    const controller = new AbortController();
    this.pending = controller;
    const { signal } = controller;
    this.update({
      loadingLabel: request.kind === "builtin" ? null : loadLabel(request),
      errorMessage: null,
    });
    try {
      let result: LoadedSkin;
      if (request.kind === "builtin") {
        result = { compiled: null, selection: request };
      } else {
        const { loadSkin } = await import("./loader");
        const ephemeral =
          request.kind === "upload" &&
          this.state.savedUploads.some((item) => item.id === request.id && item.sessionOnly);
        result = await loadSkin(request, signal, new Set(this.recent), ephemeral);
        if (signal.aborted) return false;
      }
      this.active = result;
      const { compiled, selection } = result;
      if ("md5" in selection) {
        const id = selection.md5;
        this.recent = [id, ...this.recent.filter((hash) => hash !== id)].slice(0, 8);
      }
      const remembered = mode !== "user" || this.persist(result);
      if (mode === "restore") void result.cache?.();
      this.update({
        skin: selection.kind === "builtin" ? selection.id : this.state.skin,
        wszSkin: compiled,
        temporary: mode === "shared",
        sessionOnly: !remembered,
        loadingLabel: null,
      });
      if (request.kind === "file") await this.refreshUploads();
      return !signal.aborted;
    } catch (error) {
      if (signal.aborted) return false;
      const message = error instanceof Error ? error.message : "Could not load this Winamp skin.";
      if (mode === "shared") {
        const notice = "Couldn’t load the shared theme. Your saved theme is unchanged.";
        notify?.(notice);
        // Keep a dismissible explanation in Themes after the toast expires.
        // A newer selection or a failed fallback owns its own status.
        if (await this.select(readPersistedSkinSelection(), "restore"))
          this.update({ errorMessage: notice });
        return false;
      }
      this.update({ errorMessage: message, loadingLabel: null });
      return false;
    } finally {
      if (this.pending === controller) this.pending = undefined;
    }
  }

  private persist(result: LoadedSkin) {
    if (result.sessionOnly || !savePersistedSkinSelection(result.selection)) return false;
    void result.cache?.();
    return true;
  }

  save = () => {
    if (!this.active || this.pending) return false;
    const saved = this.persist(this.active);
    this.update({ temporary: !saved, sessionOnly: !saved });
    return saved;
  };

  async refreshUploads() {
    const version = ++this.listVersion;
    const { listUploadedWsz } = await import("./storage");
    const savedUploads = await listUploadedWsz();
    if (version === this.listVersion) this.update({ savedUploads });
  }

  async deleteUpload(id: string) {
    this.cancel();
    try {
      const { deleteUploadedWsz } = await import("./storage");
      await deleteUploadedWsz(id);
      const saved = readPersistedSkinSelection();
      if (saved.kind === "upload" && saved.id === id)
        savePersistedSkinSelection({ kind: "builtin", id: this.state.skin });
      const source = this.state.wszSkin?.source;
      if (source?.kind === "upload" && source.id === id && !this.pending)
        await this.select({ kind: "builtin", id: this.state.skin });
      await this.refreshUploads();
    } catch (error) {
      this.update({
        errorMessage: error instanceof Error ? error.message : "Could not delete this skin.",
      });
    }
  }
}
