import { Headphones, X } from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import type { RackSkinId } from "../lib/skins";

export const EARBUDS_SEEN_KEY = "racksmith-earbuds-island-v3";

interface EarbudsModalProps {
  open: boolean;
  onClose: () => void;
  skin: RackSkinId;
}

const VERT_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

// Millimeter-proportioned Apple AirPods Pro 2 pair (30.9mm H x 21.8mm W x 24.0mm D)
// Rendered with 4x rotated-grid supersampling (2x2 SSAA) for razor-sharp, zero-pixelation edges
// Both buds rotate together as ONE cohesive stereo pair around the shared center Y-axis
const FRAG_SRC = `
precision highp float;
varying vec2 v_uv;
uniform vec2 u_res;
uniform float u_yaw;
uniform float u_pitch;
uniform float u_time;

mat2 rot2(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}

float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

float smax(float a, float b, float k) {
  return -smin(-a, -b, k);
}

float sdCapsule(vec3 p, vec3 a, vec3 b, float r) {
  vec3 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - r;
}

float sdTaperedCapsule(vec3 p, vec3 a, vec3 b, float r1, float r2) {
  vec3 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - mix(r1, r2, h);
}

float sdEllipsoid(vec3 p, vec3 r) {
  float k0 = length(p / r);
  float k1 = length(p / (r * r));
  return k0 * (k0 - 1.0) / max(k1, 1e-4);
}

vec2 minMat(vec2 a, vec2 b) {
  return (a.x < b.x) ? a : b;
}

// Single true-to-CAD Right AirPod Pro 2 in local space:
// +Y up, +X outward toward ear tip, +Z forward
vec2 mapAirPodPro2(vec3 q) {
  // 1. Sculpted horizontal acoustic housing (NOT a vertical pear!)
  float outerHead = sdEllipsoid(q - vec3(-0.04, 0.22, -0.02), vec3(0.205, 0.198, 0.188));
  // Tapered horizontal acoustic nozzle sweeping outward & slightly forward toward ear canal
  float nozzle = sdTaperedCapsule(
    q,
    vec3(0.02, 0.21, 0.01),
    vec3(0.22, 0.195, 0.085),
    0.155,
    0.102
  );
  float head = smin(outerHead, nozzle, 0.048);

  // 2. Crisp slender cylindrical Pro 2 stem (tight fillet so it NEVER looks like a bowling pin!)
  vec3 stemTop = vec3(-0.085, 0.10, -0.025);
  vec3 stemBot = vec3(-0.125, -0.47, 0.045);
  float stem = sdTaperedCapsule(q, stemTop, stemBot, 0.068, 0.062);
  // Subtle touch-control flat indent along the front-outer face of stem
  float stemBody = smin(head, stem, 0.028);

  // 3. Flared oval silicone ear tip (cupped umbrella profile with crisp recessed attachment seam)
  vec3 tp = q - vec3(0.245, 0.192, 0.095);
  tp.xz = rot2(-0.38) * tp.xz;
  tp.xy = rot2(-0.08) * tp.xy;

  // Umbrella dome flared cleanly over the nozzle with distinct back rim edge
  float tipOuter = sdEllipsoid(tp - vec3(0.045, 0.0, 0.0), vec3(0.142, 0.198, 0.168));
  // Carve rear skirt slightly so the silicone flange has a crisp thin lip around the white housing
  float tipRearCut = -(tp.x + 0.032);
  float tipFlange = smax(tipOuter, tipRearCut, 0.022);
  // Inner silicone core sleeve joining flush to nozzle
  float tipSleeve = sdCapsule(tp, vec3(-0.06, 0.0, 0.0), vec3(0.08, 0.0, 0.0), 0.086);
  float tipSolid = min(tipFlange, tipSleeve);

  // Recessed oval acoustic opening at front end of tip revealing dark mesh inside
  float earCanalHole = sdEllipsoid(tp - vec3(0.175, 0.0, 0.0), vec3(0.068, 0.092, 0.072));
  float tipFinal = smax(tipSolid, -earCanalHole, 0.014);
  float innerMesh = sdEllipsoid(tp - vec3(0.112, 0.0, 0.0), vec3(0.052, 0.076, 0.058));

  // Crisp subtle seam collar right where silicone snaps onto the glossy shell
  float seamRing = abs(length(tp.yz) - 0.105) - 0.012;
  float seamMask = max(seamRing, abs(tp.x + 0.032) - 0.012);

  // 4. Polished silver-chrome charging ring at very bottom of stem
  float chromeCap = sdTaperedCapsule(
    q,
    vec3(-0.121, -0.425, 0.038),
    vec3(-0.127, -0.478, 0.047),
    0.064,
    0.058
  );

  // 5. Authentic AirPods Pro 2 obsidian black acoustic vents:
  // A) Long sleek outer side vent pill embedded flush in outer curve
  float sideVent = sdCapsule(
    q,
    vec3(-0.192, 0.255, 0.022),
    vec3(-0.176, 0.155, 0.068),
    0.036
  );
  // B) Top crown pressure vent pill (signature AirPods Pro 2!)
  float topVent = sdCapsule(
    q,
    vec3(-0.072, 0.390, -0.006),
    vec3(0.022, 0.382, 0.012),
    0.031
  );
  // C) Inner front optical skin-detect sensor
  float innerSensor = length(q - vec3(0.042, 0.165, 0.142)) - 0.040;
  float vents = min(sideVent, min(topVent, innerSensor));

  vec2 res = vec2(stemBody, 1.0); // 1 = glossy ceramic white housing
  res = minMat(res, vec2(tipFinal, 5.0)); // 5 = frosted translucent silicone tip
  res = minMat(res, vec2(innerMesh, 2.0)); // 2 = dark acoustic mesh
  res = minMat(res, vec2(chromeCap, 3.0)); // 3 = polished aluminum chrome
  if (vents < stemBody + 0.008) {
    res = minMat(res, vec2(max(stemBody - 0.0005, vents), 2.0));
  }
  if (seamMask < stemBody + 0.005) {
    res = minMat(res, vec2(max(stemBody - 0.0005, seamMask), 6.0)); // 6 = subtle seam groove
  }
  return res;
}

// Unified stereo pair rotating cleanly together around their shared vertical Y-axis
vec2 mapScene(vec3 p) {
  // Subtle Apple hover buoyancy
  p.y -= sin(u_time * 1.8) * 0.018;

  // Apply gentle studio perspective tilt + unified turntable Y-axis spin
  p.yz = rot2(u_pitch) * p.yz;
  p.xz = rot2(u_yaw) * p.xz;

  // Left AirPod Pro 2 (sits at -X, angled slightly 16° inward in natural stereo pair stance)
  vec3 pL = p - vec3(-0.37, 0.04, 0.0);
  pL.xz = rot2(-0.28) * pL.xz;
  pL.x = -pL.x; // Mirror cleanly for left ear

  // Right AirPod Pro 2 (sits at +X, symmetric 16° stereo stance)
  vec3 pR = p - vec3(0.37, 0.04, 0.0);
  pR.xz = rot2(0.28) * pR.xz;

  return minMat(mapAirPodPro2(pL), mapAirPodPro2(pR));
}

vec3 calcNormal(vec3 p) {
  vec2 e = vec2(0.0016, -0.0016);
  return normalize(
    e.xyy * mapScene(p + e.xyy).x +
    e.yyx * mapScene(p + e.yyx).x +
    e.yxy * mapScene(p + e.yxy).x +
    e.xxx * mapScene(p + e.xxx).x
  );
}

float calcAO(vec3 pos, vec3 nor) {
  float occ = 0.0;
  float sca = 1.0;
  for (int i = 0; i < 4; i++) {
    float h = 0.024 + 0.055 * float(i);
    float d = mapScene(pos + h * nor).x;
    occ += (h - d) * sca;
    sca *= 0.72;
  }
  return clamp(1.0 - 2.5 * occ, 0.24, 1.0);
}

vec4 shadeSample(vec2 fragCoord) {
  vec2 uv = (fragCoord - 0.5 * u_res) / min(u_res.x, u_res.y);

  // Studio telephoto lens (less distortion = true Apple industrial product proportions!)
  vec3 ro = vec3(0.0, 0.03, 3.35);
  vec3 rd = normalize(vec3(uv, -2.55));

  float t = 0.0;
  float mat = -1.0;
  for (int i = 0; i < 60; i++) {
    vec3 p = ro + rd * t;
    vec2 h = mapScene(p);
    if (h.x < 0.001) {
      mat = h.y;
      break;
    }
    t += h.x * 0.92;
    if (t > 5.8) break;
  }

  if (mat < 0.0) return vec4(0.0);

  vec3 pos = ro + rd * t;
  vec3 nor = calcNormal(pos);
  vec3 viewDir = -rd;
  float ao = calcAO(pos, nor);
  float fres = pow(1.0 - max(dot(nor, viewDir), 0.0), 3.4);

  // 3-point Apple keynote softbox lighting
  vec3 keyDir = normalize(vec3(-0.52, 0.80, 0.76));
  vec3 fillDir = normalize(vec3(0.78, 0.16, 0.54));
  vec3 rimDir = normalize(vec3(0.0, 0.55, -0.88));

  float diffKey = max(dot(nor, keyDir), 0.0);
  float diffFill = max(dot(nor, fillDir), 0.0);
  float diffRim = max(dot(nor, rimDir), 0.0);

  vec3 hKey = normalize(keyDir + viewDir);
  vec3 hFill = normalize(fillDir + viewDir);

  vec3 baseCol = vec3(0.96, 0.968, 0.985);
  float shininess = 118.0;
  float specAmt = 0.82;

  if (mat > 1.5 && mat < 2.5) {
    // Deep matte obsidian black acoustic grille & optical sensor
    baseCol = vec3(0.04, 0.045, 0.055);
    shininess = 26.0;
    specAmt = 0.2;
  } else if (mat > 2.5 && mat < 3.5) {
    // Polished silver aluminum charging ring
    baseCol = vec3(0.72, 0.76, 0.82);
    shininess = 160.0;
    specAmt = 1.05;
  } else if (mat > 4.5 && mat < 5.5) {
    // Frosted matte-translucent silicone ear tip (cool pearlescent contrast vs glossy shell)
    baseCol = vec3(0.84, 0.865, 0.905);
    shininess = 18.0;
    specAmt = 0.16;
  } else if (mat > 5.5) {
    // Subtle dark collar shadow seam between shell and silicone tip
    baseCol = vec3(0.55, 0.58, 0.64);
    shininess = 30.0;
    specAmt = 0.15;
  }

  float spec = pow(max(dot(nor, hKey), 0.0), shininess) * specAmt
             + pow(max(dot(nor, hFill), 0.0), shininess * 0.55) * (specAmt * 0.36);

  vec3 envTop = vec3(0.98, 0.99, 1.0);
  vec3 envBot = vec3(0.30, 0.34, 0.42);
  vec3 hemi = mix(envBot, envTop, nor.y * 0.5 + 0.5);

  vec3 col = baseCol * (hemi * 0.40 + vec3(1.0) * diffKey * 0.62 + vec3(0.76, 0.85, 0.98) * diffFill * 0.25) * ao;
  col += vec3(1.0) * spec;
  col += vec3(0.86, 0.93, 1.0) * fres * (mat > 2.5 && mat < 3.5 ? 0.62 : 0.32);
  col += vec3(0.80, 0.88, 1.0) * diffRim * 0.18;

  col = col / (col + vec3(0.30)) * 1.24;
  col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));
  return vec4(col, 1.0);
}

void main() {
  // 4x Rotated-Grid Supersampling (RGSS) eliminates ALL stair-step pixelation on silhouette edges!
  vec4 acc = vec4(0.0);
  acc += shadeSample(gl_FragCoord.xy + vec2(-0.375, -0.125));
  acc += shadeSample(gl_FragCoord.xy + vec2( 0.125, -0.375));
  acc += shadeSample(gl_FragCoord.xy + vec2( 0.375,  0.125));
  acc += shadeSample(gl_FragCoord.xy + vec2(-0.125,  0.375));
  acc *= 0.25;

  // Un-premultiply RGB cleanly so antialiased edges blend smoothly onto pure black
  vec3 rgb = acc.a > 0.001 ? acc.rgb / acc.a : vec3(0.0);
  gl_FragColor = vec4(rgb, acc.a);
}
`;

function activateGlProgram(gl: WebGLRenderingContext, program: WebGLProgram) {
  // biome-ignore lint/correctness/useHookAtTopLevel: WebGLRenderingContext.useProgram is a WebGL API, not a React hook
  gl.useProgram(program);
}

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    gl.deleteShader(s);
    return null;
  }
  return s;
}

function AirPodsBudsFallback() {
  return (
    <svg
      viewBox="0 0 120 84"
      className="h-full w-full"
      role="img"
      aria-label="AirPods Pro 2 earbuds"
    >
      <g fill="#f5f5f7">
        <ellipse cx="42" cy="30" rx="12" ry="12" />
        <ellipse cx="28" cy="30" rx="9" ry="11" fill="#d1d5db" />
        <circle cx="43" cy="28" r="2.6" fill="#111318" />
        <rect x="39" y="38" width="6.5" height="28" rx="3.2" />

        <ellipse cx="78" cy="30" rx="12" ry="12" />
        <ellipse cx="92" cy="30" rx="9" ry="11" fill="#d1d5db" />
        <circle cx="77" cy="28" r="2.6" fill="#111318" />
        <rect x="74.5" y="38" width="6.5" height="28" rx="3.2" />
      </g>
    </svg>
  );
}

export function EarbudsModal({ open, onClose }: EarbudsModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);

  // Interactive 1:1 pointer spin with Apple velocity handoff
  const spinRef = useRef({
    yaw: 0.32,
    pitch: 0.14,
    velYaw: 0,
    dragging: false,
    lastX: 0,
    lastY: 0,
    lastTs: 0,
  });

  // Authentic iPhone Dynamic Island 2-stage morph: compact pill -> expanded AirPods Pro 2 banner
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
    const gl = canvas.getContext("webgl", {
      alpha: true,
      antialias: true,
      premultipliedAlpha: false,
    });
    if (!gl) {
      setWebglFailed(true);
      return;
    }

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) {
      setWebglFailed(true);
      return;
    }

    const prog = gl.createProgram();
    if (!prog) {
      setWebglFailed(true);
      return;
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      setWebglFailed(true);
      return;
    }

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW,
    );

    const aPos = gl.getAttribLocation(prog, "a_pos");
    const uRes = gl.getUniformLocation(prog, "u_res");
    const uYaw = gl.getUniformLocation(prog, "u_yaw");
    const uPitch = gl.getUniformLocation(prog, "u_pitch");
    const uTime = gl.getUniformLocation(prog, "u_time");

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const startMs = performance.now();
    let prevMs = startMs;
    let rafId = 0;
    // Start in crisp hero front-3/4 pose and glide smoothly in unified Apple turntable orbit
    spinRef.current.yaw = -0.35;
    spinRef.current.pitch = 0.14;
    spinRef.current.velYaw = 1.4;

    const draw = (nowMs: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - prevMs) / 1000));
      prevMs = nowMs;
      const elapsed = (nowMs - startMs) / 1000;

      const sp = spinRef.current;
      if (!sp.dragging) {
        if (!prefersReduced) {
          const baseSpeed = 0.82;
          sp.velYaw += (baseSpeed - sp.velYaw) * Math.min(1, dt * 2.6);
          sp.yaw += sp.velYaw * dt;
        }
        sp.pitch += (0.14 - sp.pitch) * Math.min(1, dt * 4.0);
      }

      const dpr = Math.min(2.5, window.devicePixelRatio || 1);
      const cw = canvas.clientWidth;
      const ch = canvas.clientHeight;
      if (cw > 10 && ch > 10) {
        const bw = Math.round(cw * dpr);
        const bh = Math.round(ch * dpr);
        if (canvas.width !== bw || canvas.height !== bh) {
          canvas.width = bw;
          canvas.height = bh;
        }
        gl.viewport(0, 0, bw, bh);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        activateGlProgram(gl, prog);
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.enableVertexAttribArray(aPos);
        gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
        gl.uniform2f(uRes, bw, bh);
        gl.uniform1f(uYaw, sp.yaw);
        gl.uniform1f(uPitch, sp.pitch);
        gl.uniform1f(uTime, prefersReduced ? 0 : elapsed);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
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
    sp.pitch = Math.max(-0.48, Math.min(0.62, sp.pitch + dy * 0.009));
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
            ? "h-[96px] w-full max-w-[436px] rounded-[48px] px-4"
            : "h-[44px] w-[148px] justify-center rounded-[24px] px-3"
        }`}
      >
        {/* 60fps 4x-SSAA 3D Spinning AirPods Pro 2 Pair */}
        <div
          className={`relative shrink-0 select-none transition-all duration-500 ${
            expanded ? "h-[82px] w-[116px]" : "h-[36px] w-[62px]"
          }`}
        >
          {webglFailed ? (
            <AirPodsBudsFallback />
          ) : (
            <canvas
              ref={canvasRef}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              title="Drag to spin 3D AirPods Pro 2"
              aria-label="Interactive 3D spinning AirPods Pro 2 earbuds"
              className="h-full w-full cursor-grab touch-none active:cursor-grabbing"
            />
          )}
        </div>

        {/* Connected Copy + Iconic Emerald Ring (morphs smoothly in when island expands) */}
        <div
          className={`flex min-w-0 flex-1 items-center justify-between gap-2.5 overflow-hidden transition-all duration-300 ${
            expanded
              ? "ml-1.5 max-w-[310px] translate-x-0 opacity-100 delay-100"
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
