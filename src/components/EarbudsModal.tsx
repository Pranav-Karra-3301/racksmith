import { Headphones, X } from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import type { RackSkinId } from "../lib/skins";

export const EARBUDS_SEEN_KEY = "racksmith-earbuds-island-v2";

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

// Real-time 60fps raymarched SDF of the standalone AirPods Pro 2 pair (no case!)
// Each bud spins cleanly in place in mirrored symmetry — crisp Apple Dynamic Island look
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

// Sculpted AirPod Pro 2 bud in local space (+X points outward toward ear tip)
vec2 mapSingleAirPodPro2(vec3 q) {
  // Organic AirPods Pro 2 sculpted acoustic bulb (main dome + lower contoured lobe)
  float mainDome = sdEllipsoid(q - vec3(0.02, 0.24, 0.02), vec3(0.225, 0.255, 0.215));
  float backCheek = sdEllipsoid(q - vec3(-0.08, 0.16, -0.05), vec3(0.165, 0.19, 0.165));
  float head = smin(mainDome, backCheek, 0.08);

  // Short tapered Pro 2 stem sweeping cleanly downward with subtle inward angle
  float stem = sdTaperedCapsule(
    q,
    vec3(-0.055, 0.10, -0.025),
    vec3(-0.105, -0.44, -0.045),
    0.072,
    0.062
  );
  float body = smin(head, stem, 0.085);

  // Crisp subtle recessed groove where silicone ear tip attaches to glossy housing
  vec3 tp = q - vec3(0.215, 0.23, 0.065);
  tp.xz = rot2(-0.36) * tp.xz;
  tp.xy = rot2(-0.14) * tp.xy;
  float neckGroove = sdCapsule(tp, vec3(-0.06, -0.08, 0.0), vec3(-0.06, 0.08, 0.0), 0.016);
  body = smax(body, -neckGroove * 0.4, 0.01);

  // Sculpted matte-translucent AirPods Pro 2 silicone ear tip (ovoid flare + inner nozzle)
  float tipBell = sdEllipsoid(tp - vec3(0.055, 0.0, 0.0), vec3(0.145, 0.182, 0.155));
  float tipStem = sdCapsule(tp, vec3(-0.09, 0.0, 0.0), vec3(0.07, 0.0, 0.0), 0.085);
  float tip = smin(tipBell, tipStem, 0.04);
  // Recessed dark acoustic speaker mesh opening at end of ear tip
  float tipCavity = sdEllipsoid(tp - vec3(0.185, 0.0, 0.0), vec3(0.075, 0.095, 0.075));
  float tipOpening = smax(tip, -tipCavity, 0.015);
  float innerMesh = sdEllipsoid(tp - vec3(0.115, 0.0, 0.0), vec3(0.055, 0.075, 0.058));

  // Polished metallic chrome charging ring + mic cap at bottom of stem
  float chromeCap = sdTaperedCapsule(
    q,
    vec3(-0.098, -0.39, -0.042),
    vec3(-0.108, -0.455, -0.047),
    0.064,
    0.058
  );

  // Iconic AirPods Pro 2 obsidian black acoustic vents:
  // 1) Top crown acoustic mesh pill
  float topVent = sdCapsule(q, vec3(-0.04, 0.465, 0.01), vec3(0.065, 0.445, 0.03), 0.038);
  // 2) Outer front black grille bar
  float outerVent = sdCapsule(q, vec3(-0.08, 0.275, 0.195), vec3(-0.025, 0.165, 0.205), 0.036);
  // 3) Inner optical skin-detect sensor dot
  float innerSensor = length(q - vec3(0.035, 0.145, -0.175)) - 0.046;
  float vents = min(topVent, min(outerVent, innerSensor));

  vec2 res = vec2(body, 1.0); // 1 = Apple glossy ceramic white
  res = minMat(res, vec2(tipOpening, 5.0)); // 5 = matte frosted silicone tip
  res = minMat(res, vec2(innerMesh, 2.0)); // 2 = obsidian black acoustic mesh
  res = minMat(res, vec2(chromeCap, 3.0)); // 3 = polished aluminum chrome tip
  if (vents < body + 0.016) {
    res = minMat(res, vec2(max(body - 0.004, vents), 2.0));
  }
  return res;
}

vec2 mapScene(vec3 p) {
  // Subtle calm stereo hover float
  float hoverL = sin(u_time * 2.1) * 0.024;
  float hoverR = sin(u_time * 2.1 + 0.55) * 0.024;

  // Global slight gentle tilt (pitch) so top vents & silicone tips catch studio softboxes
  p.yz = rot2(u_pitch) * p.yz;

  // Left AirPod Pro 2 (centered at x = -0.48, spins smoothly around its own vertical axis)
  vec3 pL = p - vec3(-0.48, hoverL + 0.03, 0.0);
  pL.xz = rot2(u_yaw) * pL.xz;
  pL.x = -pL.x; // Mirror so ear tip faces outward-left at yaw = 0

  // Right AirPod Pro 2 (centered at x = +0.48, mirrored counter-spin)
  vec3 pR = p - vec3(0.48, hoverR + 0.03, 0.0);
  pR.xz = rot2(-u_yaw) * pR.xz;

  return minMat(mapSingleAirPodPro2(pL), mapSingleAirPodPro2(pR));
}

vec3 calcNormal(vec3 p) {
  vec2 e = vec2(0.0022, -0.0022);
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
    float h = 0.03 + 0.065 * float(i);
    float d = mapScene(pos + h * nor).x;
    occ += (h - d) * sca;
    sca *= 0.72;
  }
  return clamp(1.0 - 2.4 * occ, 0.22, 1.0);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * u_res) / min(u_res.x, u_res.y);

  // Tight crisp Apple product framing around both buds
  vec3 ro = vec3(0.0, 0.02, 2.55);
  vec3 rd = normalize(vec3(uv, -1.78));

  float t = 0.0;
  float mat = -1.0;
  for (int i = 0; i < 64; i++) {
    vec3 p = ro + rd * t;
    vec2 h = mapScene(p);
    if (h.x < 0.0014) {
      mat = h.y;
      break;
    }
    t += h.x * 0.92;
    if (t > 5.0) break;
  }

  vec4 outCol = vec4(0.0);

  if (mat > 0.0) {
    vec3 pos = ro + rd * t;
    vec3 nor = calcNormal(pos);
    vec3 viewDir = -rd;
    float ao = calcAO(pos, nor);
    float fres = pow(1.0 - max(dot(nor, viewDir), 0.0), 3.6);

    // High-contrast Apple OLED 3-point softbox rig (pops vividly off pure #000 black)
    vec3 keyDir = normalize(vec3(-0.55, 0.82, 0.78));
    vec3 fillDir = normalize(vec3(0.76, 0.18, 0.56));
    vec3 rimDir = normalize(vec3(0.0, 0.55, -0.88));

    float diffKey = max(dot(nor, keyDir), 0.0);
    float diffFill = max(dot(nor, fillDir), 0.0);
    float diffRim = max(dot(nor, rimDir), 0.0);

    vec3 hKey = normalize(keyDir + viewDir);
    vec3 hFill = normalize(fillDir + viewDir);

    vec3 baseCol = vec3(0.96, 0.97, 0.985);
    float shininess = 108.0;
    float specAmt = 0.78;

    if (mat > 1.5 && mat < 2.5) {
      // Matte obsidian black acoustic mesh & optical sensor
      baseCol = vec3(0.035, 0.04, 0.05);
      shininess = 24.0;
      specAmt = 0.18;
    } else if (mat > 2.5 && mat < 3.5) {
      // Polished chrome stem tip ring
      baseCol = vec3(0.72, 0.76, 0.82);
      shininess = 160.0;
      specAmt = 1.05;
    } else if (mat > 4.5) {
      // Frosted translucent soft silicone ear tip (cool subtle pearlescent contrast)
      baseCol = vec3(0.84, 0.865, 0.905);
      shininess = 18.0;
      specAmt = 0.16;
    }

    float spec = pow(max(dot(nor, hKey), 0.0), shininess) * specAmt
               + pow(max(dot(nor, hFill), 0.0), shininess * 0.55) * (specAmt * 0.38);

    vec3 envTop = vec3(0.98, 0.99, 1.0);
    vec3 envBot = vec3(0.32, 0.35, 0.42);
    vec3 hemi = mix(envBot, envTop, nor.y * 0.5 + 0.5);

    vec3 col = baseCol * (hemi * 0.42 + vec3(1.0) * diffKey * 0.62 + vec3(0.75, 0.84, 0.98) * diffFill * 0.24) * ao;
    col += vec3(1.0) * spec;
    col += vec3(0.86, 0.93, 1.0) * fres * (mat > 2.5 && mat < 3.5 ? 0.6 : 0.34);
    col += vec3(0.8, 0.88, 1.0) * diffRim * 0.2;

    // Crisp filmic tone curve + gamma
    col = col / (col + vec3(0.3)) * 1.24;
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

function AirPodsBudsFallback() {
  return (
    <svg
      viewBox="0 0 120 84"
      className="h-full w-full"
      role="img"
      aria-label="AirPods Pro 2 earbuds"
    >
      <g fill="#f5f5f7">
        <ellipse cx="40" cy="30" rx="13" ry="15" />
        <ellipse cx="29" cy="30" rx="8" ry="10" fill="#d1d5db" />
        <circle cx="42" cy="27" r="2.8" fill="#111318" />
        <rect x="37" y="39" width="7.5" height="27" rx="3.75" />

        <ellipse cx="80" cy="30" rx="13" ry="15" />
        <ellipse cx="91" cy="30" rx="8" ry="10" fill="#d1d5db" />
        <circle cx="78" cy="27" r="2.8" fill="#111318" />
        <rect x="75.5" y="39" width="7.5" height="27" rx="3.75" />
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
    yaw: 0.25,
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
    spinRef.current.yaw = -0.22;
    spinRef.current.pitch = 0.14;
    spinRef.current.velYaw = 1.6; // Energetic initial connect twirl settling smoothly into calm orbit!

    const draw = (nowMs: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - prevMs) / 1000));
      prevMs = nowMs;
      const elapsed = (nowMs - startMs) / 1000;

      const sp = spinRef.current;
      if (!sp.dragging) {
        if (!prefersReduced) {
          const baseSpeed = 0.92;
          sp.velYaw += (baseSpeed - sp.velYaw) * Math.min(1, dt * 2.8);
          sp.yaw += sp.velYaw * dt;
        }
        sp.pitch += (0.14 - sp.pitch) * Math.min(1, dt * 4.2);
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
            ? "h-[92px] w-full max-w-[424px] rounded-[46px] px-4"
            : "h-[42px] w-[144px] justify-center rounded-[24px] px-3"
        }`}
      >
        {/* 60fps 3D Spinning Standalone AirPods Pro 2 Pair */}
        <div
          className={`relative shrink-0 select-none transition-all duration-500 ${
            expanded ? "h-[76px] w-[104px]" : "h-[34px] w-[58px]"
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
              ? "ml-1.5 max-w-[300px] translate-x-0 opacity-100 delay-100"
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
