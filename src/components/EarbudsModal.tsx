import { Headphones, X } from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import type { RackSkinId } from "../lib/skins";

export const EARBUDS_SEEN_KEY = "racksmith-earbuds-prompt-v1";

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

// Real-time 60fps raymarched SDF AirPods Pro + hinged MagSafe Charging Case
const FRAG_SRC = `
precision highp float;
varying vec2 v_uv;
uniform vec2 u_res;
uniform float u_yaw;
uniform float u_pitch;
uniform float u_open;
uniform float u_time;
uniform float u_lightTheme;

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

float sdRoundBox(vec3 p, vec3 b, float r) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}

float sdCapsule(vec3 p, vec3 a, vec3 b, float r) {
  vec3 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - r;
}

float sdEllipsoid(vec3 p, vec3 r) {
  float k0 = length(p / r);
  float k1 = length(p / (r * r));
  return k0 * (k0 - 1.0) / max(k1, 1e-4);
}

vec2 minMat(vec2 a, vec2 b) {
  return (a.x < b.x) ? a : b;
}

// Single AirPod Pro (side = -1.0 left, +1.0 right)
vec2 mapAirPod(vec3 p, float side) {
  vec3 q = p;
  q.x *= side; // Mirror symmetrically so +X is outward toward ear tip

  // Glossy acoustic bulb
  float head = sdEllipsoid(q - vec3(0.015, 0.225, 0.015), vec3(0.118, 0.132, 0.112));
  // Short angled Pro stem smoothly fused into bulb
  float stem = sdCapsule(q, vec3(-0.015, 0.155, -0.01), vec3(-0.045, -0.175, -0.025), 0.036);
  float body = smin(head, stem, 0.048);

  // Soft tapered silicone ear tip protruding outward + slightly forward
  vec3 tp = q - vec3(0.125, 0.215, 0.042);
  tp.xz = rot2(-0.34) * tp.xz;
  tp.xy = rot2(-0.18) * tp.xy;
  float tipOuter = sdEllipsoid(tp, vec3(0.088, 0.098, 0.082));
  float tipNozzle = sdCapsule(tp, vec3(-0.06, 0.0, 0.0), vec3(0.055, 0.0, 0.0), 0.044);
  float tip = smin(tipOuter, tipNozzle, 0.025);
  // Subtle ear-tip inner opening
  float tipHole = length(tp - vec3(0.082, 0.0, 0.0)) - 0.038;
  tip = smax(tip, -tipHole, 0.012);

  // Chrome charging tip cap at bottom of stem
  float cap = sdCapsule(q, vec3(-0.042, -0.155, -0.023), vec3(-0.046, -0.184, -0.026), 0.0375);

  // Dark acoustic vent strip on top-front + inner optical sensor
  float ventTop = sdCapsule(q, vec3(-0.015, 0.305, 0.082), vec3(0.035, 0.285, 0.092), 0.019);
  float sensor = length(q - vec3(-0.052, 0.205, 0.092)) - 0.022;
  float darkAccent = min(ventTop, sensor);

  vec2 res = vec2(body, 1.0); // 1 = glossy ceramic white
  res = minMat(res, vec2(tip, 5.0)); // 5 = matte soft silicone
  res = minMat(res, vec2(cap, 3.0)); // 3 = polished aluminum chrome
  if (darkAccent < body + 0.008) {
    res = minMat(res, vec2(max(body - 0.002, darkAccent), 2.0)); // 2 = obsidian mesh
  }
  return res;
}

// Complete scene: Open MagSafe Charging Case + 2 hovering/seated AirPods Pro
vec2 mapScene(vec3 p) {
  // Subtle gentle float breathing when open
  p.y -= sin(u_time * 1.9) * 0.022 * u_open;

  // Apply user + turntable 3D rotation
  p.yz = rot2(u_pitch) * p.yz;
  p.xz = rot2(u_yaw) * p.xz;

  // MagSafe Case outer pill-box (AirPods Pro ratio)
  float ySeam = 0.13;
  vec3 casePos = p - vec3(0.0, -0.06, 0.0);
  float outerBox = sdRoundBox(casePos, vec3(0.47, 0.31, 0.075), 0.175);

  // Lower Case Body (below seam, with subtle lip + inner well cutouts)
  float lowerBody = smax(outerBox, p.y - ySeam, 0.012);
  float innerTray = sdRoundBox(p - vec3(0.0, 0.145, 0.0), vec3(0.41, 0.08, 0.04), 0.11);
  float wellL = sdCapsule(p, vec3(-0.22, 0.14, -0.01), vec3(-0.22, -0.22, -0.02), 0.065);
  float wellR = sdCapsule(p, vec3(0.22, 0.14, -0.01), vec3(0.22, -0.22, -0.02), 0.065);
  lowerBody = smax(lowerBody, -min(innerTray, min(wellL, wellR)), 0.014);

  // Front Emerald Status LED
  float led = length(p - vec3(0.0, -0.03, 0.246)) - 0.022;

  // Back Metallic Brushed Aluminum Hinge + subtle circular back pairing button
  float hinge = sdRoundBox(p - vec3(0.0, ySeam - 0.012, -0.248), vec3(0.23, 0.032, 0.016), 0.013);
  float pairBtnRing = abs(length(p.xy - vec2(0.0, -0.12)) - 0.062) - 0.0045;
  float pairBtn = max(pairBtnRing, abs(p.z + 0.246) - 0.012);
  lowerBody = smax(lowerBody, -pairBtn, 0.005);

  // Animated Hinged Lid rotating backward around rear hinge axis
  vec3 pivot = vec3(0.0, ySeam, -0.235);
  vec3 lp = p - pivot;
  lp.yz = rot2(-u_open * 1.54) * lp.yz;
  lp += pivot;
  float lidOuter = sdRoundBox(lp - vec3(0.0, -0.06, 0.0), vec3(0.47, 0.31, 0.075), 0.175);
  float lid = smax(lidOuter, ySeam - lp.y, 0.012);
  float lidHollow = sdRoundBox(lp - vec3(0.0, 0.09, 0.01), vec3(0.38, 0.12, 0.045), 0.11);
  lid = smax(lid, -lidHollow, 0.014);

  // Two AirPods Pro rising cleanly out of the open case
  float lift = -0.06 + u_open * 0.29;
  vec3 pLeft = p - vec3(-0.22, lift, 0.01);
  pLeft.xy = rot2(0.11 * u_open) * pLeft.xy;
  vec3 pRight = p - vec3(0.22, lift, 0.01);
  pRight.xy = rot2(-0.11 * u_open) * pRight.xy;

  vec2 res = vec2(lowerBody, 1.0);
  res = minMat(res, vec2(lid, 1.0));
  res = minMat(res, vec2(hinge, 3.0));
  res = minMat(res, vec2(led, 4.0));
  res = minMat(res, mapAirPod(pLeft, -1.0));
  res = minMat(res, mapAirPod(pRight, 1.0));
  return res;
}

vec3 calcNormal(vec3 p) {
  vec2 e = vec2(0.0018, -0.0018);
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
    float h = 0.025 + 0.055 * float(i);
    float d = mapScene(pos + h * nor).x;
    occ += (h - d) * sca;
    sca *= 0.72;
  }
  return clamp(1.0 - 2.6 * occ, 0.25, 1.0);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * u_res) / min(u_res.x, u_res.y);

  // Crisp studio product-shot camera with generous floating margin so bottom shadow never clips
  vec3 ro = vec3(0.0, 0.08, 2.95);
  vec3 rd = normalize(vec3(uv, -1.82));

  float t = 0.0;
  float mat = -1.0;
  for (int i = 0; i < 68; i++) {
    vec3 p = ro + rd * t;
    vec2 h = mapScene(p);
    if (h.x < 0.0012) {
      mat = h.y;
      break;
    }
    t += h.x * 0.92;
    if (t > 5.5) break;
  }

  // Soft studio contact shadow below the floating case
  float shadowDist = length(vec2(uv.x * 1.15, (uv.y + 0.36) * 4.2));
  float floorShadow = exp(-shadowDist * shadowDist * 4.2) * (u_lightTheme > 0.5 ? 0.22 : 0.44);
  vec4 outCol = vec4(0.0, 0.0, 0.0, floorShadow);

  if (mat > 0.0) {
    vec3 pos = ro + rd * t;
    vec3 nor = calcNormal(pos);
    vec3 viewDir = -rd;
    float ao = calcAO(pos, nor);
    float fres = pow(1.0 - max(dot(nor, viewDir), 0.0), 4.0);

    // 3-point Apple studio softbox lighting
    vec3 keyDir = normalize(vec3(-0.62, 0.85, 0.72));
    vec3 fillDir = normalize(vec3(0.78, 0.25, 0.52));
    vec3 rimDir = normalize(vec3(0.15, 0.65, -0.85));

    float diffKey = max(dot(nor, keyDir), 0.0);
    float diffFill = max(dot(nor, fillDir), 0.0);
    float diffRim = max(dot(nor, rimDir), 0.0);

    vec3 hKey = normalize(keyDir + viewDir);
    vec3 hFill = normalize(fillDir + viewDir);

    vec3 baseCol = vec3(0.955, 0.96, 0.975);
    float shininess = 86.0;
    float specAmt = 0.58;

    if (mat > 1.5 && mat < 2.5) {
      // Obsidian acoustic mesh & optical sensor
      baseCol = vec3(0.06, 0.065, 0.08);
      shininess = 28.0;
      specAmt = 0.22;
    } else if (mat > 2.5 && mat < 3.5) {
      // Polished silver aluminum hinge / stem ring
      baseCol = vec3(0.76, 0.79, 0.84);
      shininess = 140.0;
      specAmt = 0.95;
    } else if (mat > 3.5 && mat < 4.5) {
      // Glowing Apple MagSafe pairing emerald LED
      float pulse = 0.78 + 0.22 * sin(u_time * 3.4);
      baseCol = vec3(0.12, 0.95, 0.46) * (1.25 + 0.45 * pulse);
      shininess = 40.0;
      specAmt = 0.2;
    } else if (mat > 4.5) {
      // Matte frosted silicone ear tip
      baseCol = vec3(0.89, 0.905, 0.93);
      shininess = 20.0;
      specAmt = 0.16;
    }

    float spec = pow(max(dot(nor, hKey), 0.0), shininess) * specAmt
               + pow(max(dot(nor, hFill), 0.0), shininess * 0.6) * (specAmt * 0.35);

    vec3 envTop = vec3(0.96, 0.98, 1.0);
    vec3 envBot = u_lightTheme > 0.5 ? vec3(0.42, 0.46, 0.54) : vec3(0.5, 0.54, 0.62);
    vec3 hemi = mix(envBot, envTop, nor.y * 0.5 + 0.5);

    vec3 col = baseCol * (hemi * 0.44 + vec3(0.98, 0.985, 1.0) * diffKey * 0.56 + vec3(0.78, 0.85, 0.96) * diffFill * 0.24) * ao;
    col += vec3(1.0) * spec;
    col += vec3(0.84, 0.91, 1.0) * fres * (mat > 2.5 && mat < 3.5 ? 0.55 : 0.24);
    col += vec3(0.82, 0.89, 1.0) * diffRim * 0.14;

    if (mat > 3.5 && mat < 4.5) {
      col = mix(col, baseCol, 0.65);
    }

    // Subtle filmic tone curve + gamma
    col = col / (col + vec3(0.32)) * 1.24;
    col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));
    outCol = vec4(col, 1.0);
  }

  gl_FragColor = outCol;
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

function AirPodsFallbackArt() {
  return (
    <svg
      viewBox="0 0 260 190"
      className="h-full w-full drop-shadow-[0_18px_28px_rgba(0,0,0,0.45)]"
      role="img"
      aria-label="3D AirPods Pro in charging case"
    >
      <defs>
        <linearGradient id="ap-case" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="55%" stopColor="#e7eaf0" />
          <stop offset="100%" stopColor="#c5cbd6" />
        </linearGradient>
      </defs>
      <ellipse cx="130" cy="172" rx="56" ry="8" fill="rgba(0,0,0,0.34)" />
      <rect x="66" y="72" width="128" height="86" rx="28" fill="url(#ap-case)" />
      <rect x="74" y="24" width="112" height="52" rx="24" fill="#eef1f6" opacity="0.92" />
      <circle cx="130" cy="112" r="4" fill="#22c55e" />
      <ellipse cx="102" cy="64" rx="17" ry="19" fill="#ffffff" />
      <rect x="96" y="74" width="11" height="30" rx="5" fill="#e5e9f0" />
      <ellipse cx="158" cy="64" rx="17" ry="19" fill="#ffffff" />
      <rect x="153" y="74" width="11" height="30" rx="5" fill="#e5e9f0" />
    </svg>
  );
}

export function EarbudsModal({ open, onClose, skin }: EarbudsModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  // Interactive 1:1 pointer spin with Apple-style velocity handoff
  const spinRef = useRef({
    yaw: -0.35,
    pitch: 0.18,
    velYaw: 0,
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
    const uOpen = gl.getUniformLocation(prog, "u_open");
    const uTime = gl.getUniformLocation(prog, "u_time");
    const uLightTheme = gl.getUniformLocation(prog, "u_lightTheme");

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const startMs = performance.now();
    let prevMs = startMs;
    let rafId = 0;
    spinRef.current.yaw = -0.45;
    spinRef.current.pitch = 0.18;
    spinRef.current.velYaw = 0;

    const draw = (nowMs: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - prevMs) / 1000));
      prevMs = nowMs;
      const elapsed = (nowMs - startMs) / 1000;

      // Smooth iOS spring lid open (starts opening at 0.14s, settles smoothly by ~1.1s)
      const openProgress = prefersReduced
        ? 1.0
        : (() => {
            const x = Math.max(0, (elapsed - 0.12) / 0.88);
            if (x >= 1) return 1;
            // Critically damped spring ease-out with gentle Apple settle
            return 1 - Math.exp(-5.4 * x) * (1 + 5.4 * x);
          })();

      const sp = spinRef.current;
      if (!sp.dragging) {
        if (!prefersReduced) {
          // Smoothly decay flick inertia back toward calm 0.78 rad/s iOS turntable cadence
          const baseSpeed = 0.78;
          sp.velYaw += (baseSpeed - sp.velYaw) * Math.min(1, dt * 3.4);
          sp.yaw += sp.velYaw * dt;
        }
        // Gently spring vertical tilt back toward ideal 3/4 iOS viewing angle
        sp.pitch += (0.18 - sp.pitch) * Math.min(1, dt * 4.5);
      }

      const dpr = Math.min(2, window.devicePixelRatio || 1);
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
        gl.uniform1f(uOpen, openProgress);
        gl.uniform1f(uTime, prefersReduced ? 0 : elapsed);
        gl.uniform1f(uLightTheme, skin === "te-silver" ? 1 : 0);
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
    const dYaw = dx * 0.011;
    sp.yaw += dYaw;
    sp.pitch = Math.max(-0.45, Math.min(0.65, sp.pitch + dy * 0.008));
    sp.velYaw = Math.max(-8, Math.min(8, dYaw / dt));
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
      {/* Translucent dimming scrim — click anywhere outside to dismiss */}
      <button
        type="button"
        aria-label="Close earbuds suggestion"
        onClick={onClose}
        className="ios-sheet-scrim absolute inset-0 cursor-default bg-black/45 backdrop-blur-[4px]"
      />

      {/* iOS AirPods Proximity Card */}
      <div
        className={`ios-airpods-sheet relative z-10 w-full max-w-[356px] overflow-hidden rounded-[34px] border px-6 pt-5 pb-6 text-center shadow-[0_30px_80px_rgba(0,0,0,0.62)] ${
          isLight
            ? "border-black/10 bg-white/88 text-[#14161a]"
            : "border-white/15 bg-[#1c1e24]/88 text-[#f5f5f7]"
        }`}
      >
        {/* Top bar: Apple circular close button */}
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

        {/* Crisp Apple Optical Display Header */}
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

        {/* 60fps Interactive 3D AirPods Pro + Opening MagSafe Case */}
        <div className="relative mx-auto my-1 h-[220px] w-full select-none">
          {webglFailed ? (
            <AirPodsFallbackArt />
          ) : (
            <canvas
              ref={canvasRef}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              aria-label="Interactive 3D AirPods Pro animation — drag to rotate"
              className="h-full w-full cursor-grab touch-none active:cursor-grabbing"
            />
          )}
        </div>

        {/* Subtle iOS-style Spatial Ready Row */}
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

        {/* Tactile Apple Pill CTA */}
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
          Drag AirPods to spin · Press Space to play
        </p>
      </div>
    </div>
  );
}
