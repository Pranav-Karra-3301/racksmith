import { Headphones, X } from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import type { RackSkinId } from "../lib/skins";

export const EARBUDS_SEEN_KEY = "racksmith-earbuds-sheet-v5";
const AIRPODS_MODEL_URL = "/models/airpods-pro-3.glb";

interface EarbudsModalProps {
  open: boolean;
  onClose: () => void;
  skin: RackSkinId;
}

function AirPodsLoadingFallback() {
  return (
    <svg
      viewBox="0 0 260 190"
      className="h-full w-full opacity-75"
      role="img"
      aria-label="AirPods Pro 3 in charging case"
    >
      <ellipse cx="130" cy="168" rx="52" ry="7" fill="rgba(0,0,0,0.28)" />
      <rect x="70" y="76" width="120" height="80" rx="26" fill="#e8ebf1" />
      <rect x="78" y="28" width="104" height="50" rx="22" fill="#f4f6fa" />
      <circle cx="130" cy="112" r="3.5" fill="#22c55e" />
    </svg>
  );
}

export function EarbudsModal({ open, onClose, skin }: EarbudsModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [modelReady, setModelReady] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  // Interactive 1:1 pointer spin with Apple velocity handoff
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
    if (!canvas) return;

    let disposed = false;
    let rafId = 0;
    let cleanupThree: (() => void) | null = null;

    setLoadFailed(false);

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    void (async () => {
      try {
        const [THREE, { GLTFLoader }, { RoomEnvironment }] = await Promise.all([
          import("three"),
          import("three/examples/jsm/loaders/GLTFLoader.js"),
          import("three/examples/jsm/environments/RoomEnvironment.js"),
        ]);
        if (disposed) return;

        const renderer = new THREE.WebGLRenderer({
          canvas,
          alpha: true,
          antialias: true,
          powerPreference: "high-performance",
        });
        renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = skin === "te-silver" ? 0.88 : 0.94;
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.setClearColor(0x000000, 0);

        const scene = new THREE.Scene();

        // Apple softbox studio IBL environment so clearcoat ceramic & chrome gleam authentically
        const pmrem = new THREE.PMREMGenerator(renderer);
        const roomEnv = new RoomEnvironment();
        const envRT = pmrem.fromScene(roomEnv, 0.04);
        scene.environment = envRT.texture;
        roomEnv.dispose();

        // Balanced 3-point studio lighting so white ceramic contours never clip
        const keyLight = new THREE.DirectionalLight(0xffffff, 1.05);
        keyLight.position.set(-2.8, 3.8, 3.8);
        scene.add(keyLight);

        const fillLight = new THREE.DirectionalLight(0xdcebff, 0.52);
        fillLight.position.set(3.5, 1.0, 2.6);
        scene.add(fillLight);

        const rimLight = new THREE.DirectionalLight(0xeef6ff, 1.15);
        rimLight.position.set(0.0, 2.4, -4.2);
        scene.add(rimLight);

        const camera = new THREE.PerspectiveCamera(27, 308 / 224, 0.1, 100);
        camera.position.set(0, 0.08, 4.45);
        camera.lookAt(0, 0, 0);

        const pivot = new THREE.Group();
        scene.add(pivot);

        const loader = new GLTFLoader();
        const gltf = await loader.loadAsync(AIRPODS_MODEL_URL);
        if (disposed) {
          envRT.dispose();
          pmrem.dispose();
          renderer.dispose();
          return;
        }

        const model = gltf.scene;
        const box = new THREE.Box3().setFromObject(model);
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        const maxDim = Math.max(size.x, size.y, size.z, 0.001);
        const normScale = 1.92 / maxDim;

        model.position.sub(center);
        const modelWrap = new THREE.Group();
        modelWrap.scale.setScalar(normScale);
        modelWrap.add(model);
        pivot.add(modelWrap);

        spinRef.current.yaw = -0.32;
        spinRef.current.pitch = 0.14;
        spinRef.current.velYaw = 1.25;
        setModelReady(true);

        const startMs = performance.now();
        let prevMs = startMs;
        let lastW = 0;
        let lastH = 0;

        const renderFrame = (nowMs: number) => {
          if (disposed) return;
          const dt = Math.min(0.05, Math.max(0.001, (nowMs - prevMs) / 1000));
          prevMs = nowMs;
          const elapsed = (nowMs - startMs) / 1000;

          const sp = spinRef.current;
          if (!sp.dragging) {
            if (!prefersReduced) {
              const baseSpeed = 0.72;
              sp.velYaw += (baseSpeed - sp.velYaw) * Math.min(1, dt * 2.6);
              sp.yaw += sp.velYaw * dt;
            }
            sp.pitch += (0.14 - sp.pitch) * Math.min(1, dt * 4.0);
          }

          pivot.rotation.y = sp.yaw;
          pivot.rotation.x = sp.pitch;
          pivot.position.y = prefersReduced ? 0 : Math.sin(elapsed * 1.85) * 0.035;

          const cw = canvas.clientWidth;
          const ch = canvas.clientHeight;
          if (cw > 10 && ch > 10) {
            if (cw !== lastW || ch !== lastH) {
              lastW = cw;
              lastH = ch;
              renderer.setSize(cw, ch, false);
              camera.aspect = cw / ch;
              camera.updateProjectionMatrix();
            }
            renderer.render(scene, camera);
          }

          rafId = requestAnimationFrame(renderFrame);
        };

        rafId = requestAnimationFrame(renderFrame);

        cleanupThree = () => {
          cancelAnimationFrame(rafId);
          model.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              obj.geometry?.dispose();
              const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
              for (const m of mats) m?.dispose();
            }
          });
          envRT.dispose();
          pmrem.dispose();
          renderer.dispose();
        };
      } catch {
        if (!disposed) setLoadFailed(true);
      }
    })();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      cleanupThree?.();
    };
  }, [open, skin]);

  if (!open) return null;

  const isLight = skin === "te-silver";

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
      {/* Translucent scrim — click anywhere outside to dismiss */}
      <button
        type="button"
        aria-label="Close earbuds suggestion"
        onClick={onClose}
        className="ios-sheet-scrim absolute inset-0 cursor-default bg-black/45 backdrop-blur-[4px]"
      />

      {/* Classic iPhone AirPods Pairing Sheet Card */}
      <div
        className={`ios-airpods-sheet relative z-10 w-full max-w-[356px] overflow-hidden rounded-[34px] border px-6 pt-5 pb-6 text-center shadow-[0_30px_80px_rgba(0,0,0,0.62)] ${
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
          <p
            className={`mx-auto mt-1.5 max-w-[260px] text-[13px] leading-[1.38] ${
              isLight ? "text-black/60" : "text-white/65"
            }`}
          >
            Spatial chorus, 4-stage phaser &amp; stereo hall reverb shine on headphones.
          </p>
        </div>

        {/* Full-Size Real 3D AirPods Pro 3 GLB Showcase */}
        <div className="relative mx-auto my-2 h-[224px] w-full select-none">
          {loadFailed ? (
            <AirPodsLoadingFallback />
          ) : (
            <>
              {!modelReady && (
                <div className="pointer-events-none absolute inset-0">
                  <AirPodsLoadingFallback />
                </div>
              )}
              <canvas
                ref={canvasRef}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                title="Drag to spin 3D AirPods Pro 3"
                aria-label="Interactive 3D spinning AirPods Pro 3"
                className={`h-full w-full cursor-grab touch-none transition-opacity duration-300 active:cursor-grabbing ${
                  modelReady ? "opacity-100" : "opacity-0"
                }`}
              />
            </>
          )}
          {/* Subtle grounded soft shadow below floating model */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute bottom-1.5 left-1/2 h-4 w-36 -translate-x-1/2 rounded-full blur-md ${
              isLight ? "bg-black/12" : "bg-black/45"
            }`}
          />
        </div>

        <div
          className={`mx-auto mb-4 flex items-center justify-center gap-4 text-[11px] font-medium ${
            isLight ? "text-black/65" : "text-white/70"
          }`}
        >
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
            48kHz Stereo DSP
          </span>
          <span className="opacity-35">·</span>
          <span className="inline-flex items-center gap-1">
            <Headphones className="h-3 w-3 opacity-80" />L / R Wide Stage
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

        <p className={`mt-2.5 text-[11px] ${isLight ? "text-black/40" : "text-white/40"}`}>
          Drag to spin · Press Space to play
        </p>
      </div>
    </div>
  );
}
