import { useCallback, useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import type { SkinBrowserModalProps } from "../../components/SkinBrowserModal";
import { SkinController } from "./controller";

export function useSkin(
  shared: string | undefined,
  open: boolean,
  setOpen: (open: boolean) => void,
  notify: (message: string) => void,
) {
  const [controller] = useState(() => new SkinController(shared));
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.snapshot,
    controller.snapshot,
  );
  const { skin, wszSkin, loadingLabel } = state;
  const isLoadingSkin = loadingLabel !== null;

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.skin = wszSkin ? "wsz" : skin;
    for (const [key, value] of Object.entries(wszSkin?.cssVars ?? {}))
      root.style.setProperty(key, value);
    return () => {
      for (const key of Object.keys(wszSkin?.cssVars ?? {})) root.style.removeProperty(key);
      delete root.dataset.skin;
    };
  }, [skin, wszSkin]);

  useEffect(() => {
    void controller.restore(notify);
    return controller.cancel;
  }, [controller, notify]);

  useEffect(() => {
    if (open)
      void controller.refreshUploads().catch(() => notify("Saved skins could not be loaded."));
  }, [controller, open, notify]);

  const handleUploadWszFile = useCallback(
    async (file: File) => {
      const loaded = await controller.select({ kind: "file", file });
      const selected = controller.snapshot();
      if (!loaded) {
        if (selected.errorMessage) notify(selected.errorMessage);
        return;
      }
      notify(
        selected.sessionOnly
          ? "Theme applied for this session only. Browser storage is unavailable."
          : `Applied ${selected.wszSkin?.name}`,
      );
    },
    [controller, notify],
  );

  function close() {
    controller.cancel();
    setOpen(false);
  }
  async function choose(request: Parameters<SkinController["select"]>[0], closeAfter = false) {
    if (!(await controller.select(request))) return;
    const selected = controller.snapshot();
    if (selected.sessionOnly)
      notify("Theme applied for this session only. Browser storage is unavailable.");
    else if (!closeAfter && selected.wszSkin) notify(`Applied ${selected.wszSkin.name}`);
    if (closeAfter) close();
  }

  const browserProps: SkinBrowserModalProps = {
    open,
    onClose: close,
    activeBuiltinSkin: skin,
    activeWszSkin: wszSkin,
    savedUploads: state.savedUploads,
    isLoadingSkin,
    loadingLabel,
    temporary: state.temporary,
    sessionOnly: state.sessionOnly,
    errorMessage: state.errorMessage,
    onClearError: controller.clearError,
    onSave: () => {
      if (controller.save()) notify("Theme saved.");
    },
    onSelectBuiltin: (id) => void choose({ kind: "builtin", id }, true),
    onSelectCurated: ({ id, md5 }) => void choose({ kind: "curated", id, md5 }, true),
    onSelectMuseumItem: (item) => void choose({ kind: "item", item }),
    onLoadFromUrl: (input) => void choose({ kind: "input", input }),
    onUploadFile: handleUploadWszFile,
    onSelectUpload: ({ id, name }) => void choose({ kind: "upload", id, name }),
    onDeleteUpload: (id) => void controller.deleteUpload(id),
    onSurpriseMuseum: () => void choose({ kind: "surprise" }),
  };
  return { skin, wszSkin, isLoadingSkin, browserProps, handleUploadWszFile };
}
