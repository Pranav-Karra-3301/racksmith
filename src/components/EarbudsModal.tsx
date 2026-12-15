import { ArrowUpRight, X } from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import type { RackSkinId } from "../lib/skins";

export const EARBUDS_SEEN_KEY = "racksmith-earbuds-sheet-v5";
const AIRPODS_MODEL_URL = "/models/airpods-compact.glb";
const VOTE_URL = "https://www.burnthechat.com/?project=106d6519-8291-41f1-9cb3-dde65cc5aaa8";

interface EarbudsModalProps {
  open: boolean;
  onClose: () => void;
  skin: RackSkinId;
}

export function EarbudsModal({ open, onClose, skin }: EarbudsModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [modelReady, setModelReady] = useState(false);
  // Carry the release velocity into the automatic spin.
  const spinRef = useRef({
    yaw: -0.32,
    pitch: 0.14,
    velYaw: 1.25,
    dragging: false,
    lastX: 0,
    lastY: 0,
    lastTs: 0,
  });

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    // Load geometry and the renderer together, only when the intro is visible.
    const controller = new AbortController();
    const { signal } = controller;
    setModelReady(false);
    const stop = () => {
      controller.abort();
      setModelReady(false);
    };
    canvas.addEventListener("webglcontextlost", stop, { signal });
    Promise.all([
      import("./earbudsScene"),
      fetch(AIRPODS_MODEL_URL, { signal }).then((response) => {
        if (!response.ok) throw new Error("AirPods model unavailable");
        return response.arrayBuffer();
      }),
    ])
      .then(async ([{ startSpin }, bytes]) => {
        if (signal.aborted) return;
        await startSpin(canvas, bytes, spinRef.current, signal, () => setModelReady(true));
      })
      .catch(() => {
        // The poster stays visible on unsupported devices and slow or failed requests.
        if (!signal.aborted) stop();
      });
    return () => controller.abort();
  }, [open]);

  if (!open) return null;

  const isLight = skin === "te-silver" || skin === "burn-the-chat";

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    spinRef.current.dragging = true;
    spinRef.current.lastX = e.clientX;
    spinRef.current.lastY = e.clientY;
    spinRef.current.lastTs = performance.now();
    spinRef.current.velYaw = 0;
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const sp = spinRef.current;
    if (!sp.dragging) return;
    const now = performance.now();
    const dt = Math.max(0.004, (now - sp.lastTs) / 1000);
    const dx = e.clientX - sp.lastX;
    const dy = e.clientY - sp.lastY;
    const dYaw = dx * 0.012;
    sp.yaw += dYaw;
    sp.pitch = Math.max(-0.55, Math.min(0.65, sp.pitch + dy * 0.009));
    sp.velYaw = Math.max(-9, Math.min(9, dYaw / dt));
    sp.lastX = e.clientX;
    sp.lastY = e.clientY;
    sp.lastTs = now;
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    spinRef.current.dragging = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="earbuds-sheet-title"
      className="fixed inset-0 z-[70] flex items-end justify-center p-4 sm:items-center"
    >
      {/* Translucent scrim, click anywhere outside to dismiss */}
      <button
        type="button"
        aria-label="Close earbuds suggestion"
        onClick={onClose}
        className="ios-sheet-scrim absolute inset-0 cursor-default bg-black/45 backdrop-blur-[4px]"
      />

      {/* Classic iPhone AirPods Pairing Sheet Card */}
      <div
        className={`ios-airpods-sheet relative z-10 max-h-[calc(100dvh-2rem)] w-full max-w-[356px] overflow-y-auto rounded-[34px] border px-6 pt-5 pb-2 text-center shadow-[0_30px_80px_rgba(0,0,0,0.62)] ${
          isLight
            ? "border-black/10 bg-white/90 text-[#14161a]"
            : "border-white/14 bg-[#1c1e24]/90 text-[#f5f5f7]"
        }`}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Dismiss"
          className={`absolute top-4 right-4 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full transition-transform active:scale-90 ${
            isLight
              ? "bg-black/8 text-black/55 hover:bg-black/14 hover:text-black"
              : "bg-white/10 text-white/60 hover:bg-white/18 hover:text-white"
          }`}
        >
          <X className="h-3.5 w-3.5 stroke-[2.5]" />
        </button>

        <div className="mt-1">
          <h2
            id="earbuds-sheet-title"
            className="text-[22px] leading-[1.15] font-semibold tracking-[-0.025em]"
          >
            Best with Earbuds
          </h2>
        </div>

        <div className="relative mx-auto my-3 aspect-[306/232] w-full max-w-[max(6rem,100dvh-14rem)] select-none [@media(max-height:360px)]:my-1">
          <img
            src="/art/airpods.webp"
            alt="AirPods in their charging case"
            width="612"
            height="464"
            fetchPriority="high"
            draggable={false}
            className={`pointer-events-none absolute inset-0 h-full w-full ${modelReady ? "invisible" : ""}`}
          />
          <canvas
            ref={canvasRef}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            title="Drag to spin"
            aria-label="Drag to spin the AirPods"
            aria-hidden={!modelReady}
            className={`absolute inset-0 h-full w-full ${modelReady ? "cursor-grab touch-none active:cursor-grabbing" : "invisible"}`}
          />
          {/* Subtle grounded soft shadow below floating model */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute bottom-1.5 left-1/2 h-4 w-36 -translate-x-1/2 rounded-full blur-md ${
              isLight ? "bg-black/12" : "bg-black/45"
            }`}
          />
        </div>

        <div
          className={`mx-auto mb-4 flex items-center justify-center text-[11.5px] font-medium ${
            isLight ? "text-black/65" : "text-white/70"
          }`}
        >
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
            48kHz Stereo DSP
          </span>
        </div>

        <button
          type="button"
          onClick={onClose}
          className={`w-full cursor-pointer rounded-full py-3 text-[15px] font-semibold tracking-[-0.01em] transition-transform duration-100 active:scale-[0.97] ${
            isLight
              ? "bg-[#14161a] text-white hover:bg-[#23262d]"
              : "bg-white text-[#111318] hover:bg-white/92"
          }`}
        >
          Continue
        </button>

        <a
          href={VOTE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className={`group block rounded-xl py-3 text-[12.5px] leading-5 tracking-[-0.01em] text-balance focus-visible:outline-2 ${
            isLight ? "text-black/70" : "text-white/75"
          }`}
        >
          If you haven’t already, please{" "}
          <span
            className={`font-semibold whitespace-nowrap underline underline-offset-2 group-hover:decoration-2 ${
              isLight ? "text-[#064fae]" : "text-[#85c5ff]"
            }`}
          >
            vote for this project
            <ArrowUpRight aria-hidden="true" className="ml-0.5 inline size-3.5" />
          </span>
          <span className="sr-only"> on Burn the Chat (opens in a new tab)</span>
        </a>
      </div>
    </div>
  );
}
