import { Headphones, X } from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import type { RackSkinId } from "../lib/skins";

export const EARBUDS_SEEN_KEY = "racksmith-earbuds-island-v4";
const AIRPODS_MODEL_URL = "/models/airpods-pro-3.glb";

interface EarbudsModalProps {
  open: boolean;
  onClose: () => void;
  skin: RackSkinId;
}

function AirPodsLoadingFallback() {
  return (
    <svg
      viewBox="0 0 120 84"
      className="h-full w-full opacity-80"
      role="img"
      aria-label="AirPods Pro 3 earbuds"
    >
      <g fill="#f5f5f7">
        <ellipse cx="42" cy="30" rx="12" ry="12" />
        <ellipse cx="28" cy="30" rx="9" ry="11" fill="#c7cdd8" />
        <circle cx="43" cy="28" r="2.6" fill="#111318" />
        <rect x="39" y="38" width="6.5" height="28" rx="3.2" />

        <ellipse cx="78" cy="30" rx="12" ry="12" />
        <ellipse cx="92" cy="30" rx="9" ry="11" fill="#c7cdd8" />
        <circle cx="77" cy="28" r="2.6" fill="#111318" />
        <rect x="74.5" y="38" width="6.5" height="28" rx="3.2" />
      </g>
    </svg>
  );
}

export function EarbudsModal({ open, onClose }: EarbudsModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [modelReady, setModelReady] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);

  // Interactive 1:1 pointer spin with Apple velocity handoff
  const spinRef = useRef({
    yaw: -0.35,
    pitch: 0.12,
    velYaw: 1.35,
    dragging: false,
    lastX: 0,
    lastY: 0,
    lastTs: 0,
  });

  // Authentic iPhone Dynamic Island 2-stage morph: compact pill -> expanded AirPods banner
  useEffect(() => {
    if (!open) {
      setExpanded(false);
      return;
    }
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) {
      setExpanded(true);
      return;
    }
    setExpanded(false);
    const t = window.setTimeout(() => setExpanded(true), 320);
    return () => window.clearTimeout(t);
  }, [open]);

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
        renderer.toneMappingExposure = 0.94;
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.setClearColor(0x000000, 0);

        const scene = new THREE.Scene();

        // Apple softbox studio IBL environment so clearcoat ceramic & chrome gleam authentically
        const pmrem = new THREE.PMREMGenerator(renderer);
        const roomEnv = new RoomEnvironment();
        const envRT = pmrem.fromScene(roomEnv, 0.04);
        scene.environment = envRT.texture;
        roomEnv.dispose();

        // 3-point keynote studio lighting rig (balanced so white ceramic gradients never clip)
        const keyLight = new THREE.DirectionalLight(0xffffff, 1.05);
        keyLight.position.set(-2.8, 3.8, 3.8);
        scene.add(keyLight);

        const fillLight = new THREE.DirectionalLight(0xdcebff, 0.52);
        fillLight.position.set(3.5, 1.0, 2.6);
        scene.add(fillLight);

        const rimLight = new THREE.DirectionalLight(0xeef6ff, 1.15);
        rimLight.position.set(0.0, 2.4, -4.2);
        scene.add(rimLight);

        const camera = new THREE.PerspectiveCamera(28, 116 / 82, 0.1, 100);
        camera.position.set(0, 0.08, 4.35);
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
        // Center & normalize exact AirPods Pro 3 CAD geometry cleanly around origin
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

        // Reset clean starting spin pose
        spinRef.current.yaw = -0.32;
        spinRef.current.pitch = 0.12;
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
              const baseSpeed = 0.78;
              sp.velYaw += (baseSpeed - sp.velYaw) * Math.min(1, dt * 2.6);
              sp.yaw += sp.velYaw * dt;
            }
            sp.pitch += (0.12 - sp.pitch) * Math.min(1, dt * 4.0);
          }

          pivot.rotation.y = sp.yaw;
          pivot.rotation.x = sp.pitch;
          pivot.position.y = prefersReduced ? 0 : Math.sin(elapsed * 1.9) * 0.035;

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
  }, [open]);

  if (!open) return null;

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
    const dYaw = dx * 0.013;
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
      aria-label="Best experienced with earbuds"
      className="pointer-events-none fixed inset-x-0 top-3 z-[70] flex justify-center px-3"
    >
      {/* Authentic iPhone Dynamic Island Pure-Black OLED Pill (non-blocking — studio stays interactive!) */}
      <div
        className={`ios-dynamic-island pointer-events-auto relative flex items-center overflow-hidden border border-white/14 bg-black text-white shadow-[0_22px_60px_rgba(0,0,0,0.82),inset_0_1px_0_rgba(255,255,255,0.16)] ${
          expanded
            ? "h-[96px] w-full max-w-[444px] rounded-[48px] px-4"
            : "h-[44px] w-[148px] justify-center rounded-[24px] px-3"
        }`}
      >
        {/* Real 3D Apple AirPods Pro 3 GLB rendered with Three.js PBR + Clearcoat + MSAA */}
        <div
          className={`relative shrink-0 select-none transition-all duration-500 ${
            expanded ? "h-[84px] w-[120px]" : "h-[36px] w-[62px]"
          }`}
        >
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
                aria-label="Interactive 3D spinning AirPods Pro 3 earbuds"
                className={`h-full w-full cursor-grab touch-none transition-opacity duration-300 active:cursor-grabbing ${
                  modelReady ? "opacity-100" : "opacity-0"
                }`}
              />
            </>
          )}
        </div>

        {/* Connected Copy + Iconic Emerald Ring (morphs smoothly in when island expands) */}
        <div
          className={`flex min-w-0 flex-1 items-center justify-between gap-2.5 overflow-hidden transition-all duration-300 ${
            expanded
              ? "ml-1.5 max-w-[314px] translate-x-0 opacity-100 delay-100"
              : "ml-0 max-w-0 -translate-x-2 opacity-0"
          }`}
        >
          <div className="min-w-0 text-left">
            <p className="text-[10.5px] leading-tight font-medium tracking-[0.01em] text-[#34d399]">
              Spatial Stereo DSP
            </p>
            <p className="truncate text-[15px] leading-[1.2] font-semibold tracking-[-0.02em] text-[#f5f5f7]">
              Best with Earbuds
            </p>
            <p className="mt-0.5 truncate text-[11px] leading-tight text-white/55">
              Wide chorus, phaser &amp; hall reverb
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {/* Iconic iOS Dynamic Island Emerald Ring Indicator */}
            <div className="relative flex h-10 w-10 items-center justify-center" aria-hidden="true">
              <svg viewBox="0 0 40 40" className="h-10 w-10 -rotate-90" aria-hidden="true">
                <circle
                  cx="20"
                  cy="20"
                  r="16.5"
                  fill="none"
                  stroke="rgba(52, 211, 153, 0.22)"
                  strokeWidth="3.2"
                />
                <circle
                  cx="20"
                  cy="20"
                  r="16.5"
                  fill="none"
                  stroke="#34d399"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  strokeDasharray="103.67"
                  strokeDashoffset={expanded ? "8" : "103.67"}
                  className="transition-[stroke-dashoffset] duration-700 ease-out"
                />
              </svg>
              <Headphones className="absolute h-4 w-4 text-[#34d399]" />
            </div>

            {/* Crisp Apple Circular Dismiss Button */}
            <button
              type="button"
              onClick={onClose}
              aria-label="Dismiss earbuds tip"
              title="Dismiss"
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-white/12 text-white/70 transition-transform duration-100 hover:bg-white/22 hover:text-white active:scale-90"
            >
              <X className="h-3.5 w-3.5 stroke-[2.5]" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
