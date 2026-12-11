import { useEffect, useRef } from "react";
import { dspEngine } from "../audio/dspEngine";
import {
  type CompiledStageSpec,
  evaluateStageTransferCurveDb,
  readNumParam,
} from "../audio/graphCompiler";
import { ACCENT_TOKENS, type ModuleAccent, useRackRuntime } from "../lib/rack-context";
import { SKIN_BY_ID } from "../lib/skins";

interface ModuleScopeProps {
  stage: CompiledStageSpec | undefined;
  accent: ModuleAccent;
  bypassed: boolean;
  unsupported: boolean;
}

const MIN_HZ = 35;
const MAX_HZ = 16000;
const LOG_MIN = Math.log10(MIN_HZ);
const LOG_MAX = Math.log10(MAX_HZ);

function hzToX(hz: number, w: number): number {
  const norm = (Math.log10(Math.max(MIN_HZ, Math.min(MAX_HZ, hz))) - LOG_MIN) / (LOG_MAX - LOG_MIN);
  return norm * w;
}

function drawFilterCurve(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  stage: CompiledStageSpec,
  strokeColor: string,
  dimmed: boolean,
  rmsBoost: number,
) {
  const midY = h * 0.52;
  ctx.strokeStyle = "rgba(255,255,255,0.1)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, midY);
  ctx.lineTo(w, midY);
  ctx.stroke();

  const pts: Array<[number, number]> = [];
  const steps = 64;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const hz = 10 ** (LOG_MIN + t * (LOG_MAX - LOG_MIN));
    const db = dimmed ? 0 : evaluateStageTransferCurveDb(hz, stage);
    const y = Math.max(4, Math.min(h - 4, midY - (db / 18) * (h * 0.44)));
    pts.push([t * w, y]);
  }

  ctx.beginPath();
  ctx.moveTo(0, midY);
  for (const [x, y] of pts) ctx.lineTo(x, y);
  ctx.lineTo(w, midY);
  ctx.closePath();
  ctx.fillStyle = strokeColor;
  ctx.globalAlpha = dimmed ? 0.08 : 0.16 + rmsBoost * 0.14;
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (!p) continue;
    if (i === 0) ctx.moveTo(p[0], p[1]);
    else ctx.lineTo(p[0], p[1]);
  }
  ctx.strokeStyle = dimmed ? "rgba(160,165,175,0.45)" : strokeColor;
  ctx.lineWidth = 1.75;
  ctx.shadowColor = strokeColor;
  ctx.shadowBlur = dimmed ? 0 : 6 + rmsBoost * 8;
  ctx.stroke();
  ctx.shadowBlur = 0;

  if (!dimmed) {
    const p = stage.params;
    const markerHz =
      stage.stageType === "eq3"
        ? readNumParam(p, ["midFreq"], 2000, 200, 7500)
        : readNumParam(p, ["freq", "hpfFreq", "cutoff", "midFreq"], 0, 0, 16000);
    if (markerHz >= MIN_HZ) {
      const mx = hzToX(markerHz, w);
      const db = evaluateStageTransferCurveDb(markerHz, stage);
      const my = Math.max(5, Math.min(h - 5, midY - (db / 18) * (h * 0.44)));
      ctx.fillStyle = strokeColor;
      ctx.beginPath();
      ctx.arc(mx, my, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawCompressorScope(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  stage: CompiledStageSpec,
  grHistory: Float32Array,
  ampHistory: Float32Array,
  isPlaying: boolean,
  strokeColor: string,
  dimmed: boolean,
) {
  const thresh = readNumParam(stage.params, ["threshold", "compThreshold"], -18, -48, 0);
  const ratio = readNumParam(stage.params, ["ratio", "compRatio"], 3.5, 1, 16);

  if (!isPlaying) {
    // Standby: crisp static compression transfer knee curve (Input dB -> Output dB)
    ctx.strokeStyle = "rgba(255,255,255,0.1)";
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(6, h - 6);
    ctx.lineTo(w - 6, 6);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    for (let i = 0; i <= 48; i++) {
      const inDb = -48 + (i / 48) * 48;
      const outDb = dimmed || inDb <= thresh ? inDb : thresh + (inDb - thresh) / ratio;
      const x = 6 + (i / 48) * (w - 12);
      const y = h - 6 - ((outDb + 48) / 48) * (h - 12);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = dimmed ? "rgba(160,165,175,0.45)" : strokeColor;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    if (!dimmed) {
      const tx = 6 + ((thresh + 48) / 48) * (w - 12);
      const ty = h - 6 - ((thresh + 48) / 48) * (h - 12);
      ctx.fillStyle = strokeColor;
      ctx.beginPath();
      ctx.arc(tx, ty, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }

  // Playing: FabFilter Pro-C rolling waveform + downward gain-reduction history trace
  const n = grHistory.length;
  // Subtle scrolling audio level silhouette along bottom
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * w;
    const amp = ampHistory[i] ?? 0;
    ctx.lineTo(x, h - amp * (h * 0.72));
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fillStyle = "rgba(255,255,255,0.08)";
  ctx.fill();

  // Downward Gain Reduction ribbon from top (0dB at top, -18dB at bottom)
  ctx.beginPath();
  ctx.moveTo(0, 2);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * w;
    const gr = dimmed ? 0 : (grHistory[i] ?? 0);
    const y = 2 + Math.min(1, gr / 16) * (h - 6);
    ctx.lineTo(x, y);
  }
  ctx.lineTo(w, 2);
  ctx.closePath();
  ctx.fillStyle = strokeColor;
  ctx.globalAlpha = 0.24;
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * w;
    const gr = dimmed ? 0 : (grHistory[i] ?? 0);
    const y = 2 + Math.min(1, gr / 16) * (h - 6);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = dimmed ? "rgba(160,165,175,0.45)" : strokeColor;
  ctx.lineWidth = 1.7;
  ctx.stroke();
}

function drawSaturatorScope(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  stage: CompiledStageSpec,
  postTime: Float32Array,
  isPlaying: boolean,
  strokeColor: string,
  dimmed: boolean,
  timeSec: number,
) {
  const drive = readNumParam(stage.params, ["drive", "tapeDrive"], 55, 0, 100) / 100;
  const k = dimmed ? 0.5 : 1 + drive * 4.4;
  const normDen = Math.tanh(k);

  // Background transfer S-curve
  ctx.beginPath();
  for (let i = 0; i <= 40; i++) {
    const xNorm = (i / 40) * 2 - 1;
    const yNorm = Math.tanh(xNorm * k) / Math.max(0.01, normDen);
    const x = (i / 40) * w;
    const y = h * 0.5 - yNorm * (h * 0.36);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = "rgba(255,255,255,0.16)";
  ctx.lineWidth = 1.1;
  ctx.stroke();

  // Foreground saturated audio waveform (real postTime when playing, shaped sine preview on standby)
  ctx.beginPath();
  const samples = 72;
  for (let i = 0; i < samples; i++) {
    const t = i / (samples - 1);
    const raw = isPlaying
      ? (postTime[Math.floor(t * Math.min(320, postTime.length - 1))] ?? 0) * 2.1
      : Math.sin(t * Math.PI * 4) * 0.85;
    const shaped = dimmed ? raw * 0.5 : Math.tanh(raw * k) / Math.max(0.01, normDen);
    const x = t * w;
    const y = h * 0.5 - Math.max(-0.95, Math.min(0.95, shaped)) * (h * 0.38);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = dimmed ? "rgba(160,165,175,0.45)" : strokeColor;
  ctx.lineWidth = 1.75;
  ctx.stroke();

  // Subtle vinyl dust pops for lofi stage
  if (stage.stageType === "lofi" && !dimmed && isPlaying) {
    const crackle = stage.params.crackle !== false;
    if (crackle) {
      ctx.fillStyle = "rgba(255,245,220,0.65)";
      const seed = Math.floor(timeSec * 12);
      for (let p = 0; p < 4; p++) {
        const px = (((seed * 73 + p * 197) % 100) / 100) * w;
        const py = 6 + (((seed * 31 + p * 89) % 100) / 100) * (h - 12);
        ctx.fillRect(px, py, 1.5, 1.5);
      }
    }
  }
}

function drawReverbScope(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  stage: CompiledStageSpec,
  strokeColor: string,
  dimmed: boolean,
  rmsBoost: number,
  winampBars: boolean,
) {
  const decay = readNumParam(stage.params, ["decay", "time"], 2.4, 0.3, 6.0);
  const predelay = readNumParam(stage.params, ["predelay", "preDelay"], 20, 0, 160);
  const mix = readNumParam(stage.params, ["mix"], 36, 0, 100) / 100;
  const damp = readNumParam(stage.params, ["damp", "tone"], 6200, 1200, 14500);

  const preNorm = (predelay / 180) * 0.22;
  const decayNorm = 0.22 + (decay / 6.0) * 0.74;
  const dampFactor = 0.45 + ((damp - 1200) / 13300) * 0.55;
  const bars = 28;
  const gap = 2;
  const barW = Math.max(2, (w - 12 - (bars - 1) * gap) / bars);

  for (let i = 0; i < bars; i++) {
    const norm = i / (bars - 1);
    const x = 6 + i * (barW + gap);
    let amp = 0;
    if (i === 0) {
      amp = 0.86; // Dry impulse
    } else if (norm >= preNorm) {
      const rel = (norm - preNorm) / Math.max(0.1, decayNorm);
      if (rel <= 1.2) {
        const ripple = 0.78 + 0.22 * Math.sin(i * 2.1);
        amp = Math.exp(-2.05 * rel) * ripple * (0.4 + mix * 0.6) * (0.72 + dampFactor * 0.28);
      }
    }
    const bh = Math.max(2, amp * (h - 10) * (dimmed ? 0.35 : 0.8 + rmsBoost * 0.35));
    const y = h - 4 - bh;

    if (winampBars && !dimmed) {
      const segs = Math.max(1, Math.round(bh / 4));
      for (let s = 0; s < segs; s++) {
        const sy = h - 4 - (s + 1) * 4;
        const frac = s / Math.max(1, Math.floor((h - 10) / 4));
        ctx.fillStyle = frac > 0.75 ? "#ff3b30" : frac > 0.48 ? "#ffde00" : "#00ff41";
        ctx.fillRect(x, sy, barW, 2.5);
      }
    } else {
      ctx.fillStyle = dimmed ? "rgba(160,165,175,0.35)" : strokeColor;
      ctx.globalAlpha = i === 0 ? 0.92 : 0.3 + amp * 0.65;
      ctx.fillRect(x, y, barW, bh);
      ctx.globalAlpha = 1;
    }
  }
}

function drawDelayScope(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  stage: CompiledStageSpec,
  strokeColor: string,
  dimmed: boolean,
  rmsBoost: number,
) {
  const timeMs = readNumParam(stage.params, ["time", "delayMs"], 140, 10, 1000);
  const fb = readNumParam(stage.params, ["feedback"], 42, 0, 85) / 100;
  const mix = readNumParam(stage.params, ["mix"], 38, 0, 100) / 100;

  ctx.strokeStyle = "rgba(255,255,255,0.1)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(6, h - 6);
  ctx.lineTo(w - 6, h - 6);
  ctx.stroke();

  const spanMs = Math.max(520, timeMs * 4.5);
  const taps = 8;
  for (let t = 0; t < taps; t++) {
    const posMs = t * timeMs;
    if (posMs > spanMs) break;
    const x = 10 + (posMs / spanMs) * (w - 20);
    const amp = t === 0 ? 0.88 : fb ** t * (0.35 + mix * 0.65);
    const th = Math.max(3, amp * (h - 14) * (dimmed ? 0.35 : 0.82 + rmsBoost * 0.3));
    ctx.strokeStyle = dimmed ? "rgba(160,165,175,0.4)" : strokeColor;
    ctx.lineWidth = t === 0 ? 2.4 : 2;
    ctx.globalAlpha = t === 0 ? 0.95 : Math.max(0.18, amp);
    ctx.beginPath();
    ctx.moveTo(x, h - 6);
    ctx.lineTo(x, h - 6 - th);
    ctx.stroke();

    ctx.fillStyle = dimmed ? "rgba(160,165,175,0.4)" : strokeColor;
    ctx.beginPath();
    ctx.arc(x, h - 6 - th, t === 0 ? 2.5 : 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

function drawChorusScope(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  stage: CompiledStageSpec,
  strokeColor: string,
  dimmed: boolean,
  timeSec: number,
) {
  const rate = readNumParam(stage.params, ["rate", "freq", "speed"], 1.2, 0.1, 6.0);
  const depth = readNumParam(stage.params, ["depth", "width"], 55, 0, 100) / 100;
  const amp = (0.14 + depth * 0.3) * h * (dimmed ? 0.35 : 1);
  const phase = dimmed ? 0 : timeSec * rate * Math.PI * 1.4;

  // Channel L (Sine) and Channel R (Cosine — exact 90° quadrature shift)
  const waves: Array<{ shift: number; alpha: number; color: string }> = [
    { shift: 0, alpha: 0.95, color: dimmed ? "rgba(160,165,175,0.45)" : strokeColor },
    { shift: Math.PI / 2, alpha: 0.55, color: dimmed ? "rgba(160,165,175,0.28)" : "#e2e8f0" },
  ];

  for (const wave of waves) {
    ctx.beginPath();
    for (let i = 0; i <= 56; i++) {
      const t = i / 56;
      const x = t * w;
      const y = h * 0.5 - Math.sin(t * Math.PI * 3.5 + phase + wave.shift) * amp;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = wave.color;
    ctx.globalAlpha = wave.alpha;
    ctx.lineWidth = 1.65;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

function drawMasterOscilloscope(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  postTime: Float32Array,
  isPlaying: boolean,
  strokeColor: string,
  dimmed: boolean,
  gainDb: number,
) {
  const midY = h * 0.5;
  ctx.strokeStyle = "rgba(255,255,255,0.1)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, midY);
  ctx.lineTo(w, midY);
  ctx.stroke();

  if (!isPlaying) {
    // Standby: clean stereo level horizon reflecting makeup gain
    const lift = Math.max(-1, Math.min(1, gainDb / 12)) * (h * 0.25);
    ctx.strokeStyle = dimmed ? "rgba(160,165,175,0.4)" : strokeColor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i <= 48; i++) {
      const t = i / 48;
      const env = Math.sin(t * Math.PI);
      const y = midY - Math.sin(t * Math.PI * 6) * env * (h * 0.16 + Math.abs(lift) * 0.35);
      if (i === 0) ctx.moveTo(t * w, y);
      else ctx.lineTo(t * w, y);
    }
    ctx.stroke();
    return;
  }

  // Rising zero-crossing trigger for rock-steady hardware oscilloscope look
  let startIdx = 0;
  const searchLimit = Math.min(256, postTime.length - 128);
  for (let i = 1; i < searchLimit; i++) {
    if ((postTime[i - 1] ?? 0) <= 0 && (postTime[i] ?? 0) > 0) {
      startIdx = i;
      break;
    }
  }

  const count = Math.min(220, postTime.length - startIdx);
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const x = (i / Math.max(1, count - 1)) * w;
    const v = Math.max(-0.98, Math.min(0.98, (postTime[startIdx + i] ?? 0) * 1.9));
    const y = midY - v * (h * 0.42);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = dimmed ? "rgba(160,165,175,0.45)" : strokeColor;
  ctx.lineWidth = 1.7;
  ctx.shadowColor = strokeColor;
  ctx.shadowBlur = dimmed ? 0 : 6;
  ctx.stroke();
  ctx.shadowBlur = 0;
}

export function ModuleScope({ stage, accent, bypassed, unsupported }: ModuleScopeProps) {
  const { rawBypass, skin } = useRackRuntime();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const grHistoryRef = useRef<Float32Array>(new Float32Array(72));
  const ampHistoryRef = useRef<Float32Array>(new Float32Array(72));

  const stateRef = useRef({ stage, accent, bypassed, unsupported, rawBypass, skin });
  stateRef.current = { stage, accent, bypassed, unsupported, rawBypass, skin };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    const draw = (nowMs: number) => {
      const {
        stage: st,
        accent: acc,
        bypassed: byp,
        unsupported: unsup,
        rawBypass: raw,
        skin: sk,
      } = stateRef.current;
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

        ctx.save();
        ctx.scale(dpr, dpr);
        const pal = SKIN_BY_ID[sk].canvas;
        const grad = ctx.createLinearGradient(0, 0, 0, ch);
        grad.addColorStop(0, pal.bg);
        grad.addColorStop(1, pal.bgGradientBottom);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, cw, ch);

        // Crisp subtle vertical gridlines
        ctx.strokeStyle = pal.scopeGrid;
        ctx.lineWidth = 1;
        for (let g = 1; g < 4; g++) {
          const gx = (cw * g) / 4;
          ctx.beginPath();
          ctx.moveTo(gx, 0);
          ctx.lineTo(gx, ch);
          ctx.stroke();
        }

        const tel = dspEngine.getTelemetry();
        const dimmed = byp || raw || unsup;
        const accentHex = pal.winampBars
          ? pal.scopeWave
          : (ACCENT_TOKENS[acc]?.hex ?? pal.scopeWave);
        const rmsBoost = tel.isPlaying ? Math.max(0, Math.min(1, (tel.outputDb + 42) / 36)) : 0;

        // Shift compressor history ring buffers
        if (st?.stageType === "compressor" && tel.isPlaying) {
          const grBuf = grHistoryRef.current;
          const ampBuf = ampHistoryRef.current;
          grBuf.copyWithin(0, 1);
          ampBuf.copyWithin(0, 1);
          grBuf[grBuf.length - 1] = tel.stageGrDb[st.id] ?? tel.gainReductionDb;
          ampBuf[ampBuf.length - 1] = rmsBoost;
        }

        if (st) {
          switch (st.stageType) {
            case "highpass":
            case "lowpass":
            case "notch":
            case "peaking":
            case "lowshelf":
            case "highshelf":
            case "bandpass":
            case "eq3":
              drawFilterCurve(ctx, cw, ch, st, accentHex, dimmed, rmsBoost);
              break;
            case "compressor":
              drawCompressorScope(
                ctx,
                cw,
                ch,
                st,
                grHistoryRef.current,
                ampHistoryRef.current,
                tel.isPlaying,
                accentHex,
                dimmed,
              );
              break;
            case "saturator":
            case "lofi":
              drawSaturatorScope(
                ctx,
                cw,
                ch,
                st,
                tel.postTime,
                tel.isPlaying,
                accentHex,
                dimmed,
                nowMs / 1000,
              );
              break;
            case "reverb":
              drawReverbScope(ctx, cw, ch, st, accentHex, dimmed, rmsBoost, pal.winampBars);
              break;
            case "delay":
              drawDelayScope(ctx, cw, ch, st, accentHex, dimmed, rmsBoost);
              break;
            case "chorus":
              drawChorusScope(ctx, cw, ch, st, accentHex, dimmed, nowMs / 1000);
              break;
            case "gain":
              drawMasterOscilloscope(
                ctx,
                cw,
                ch,
                tel.postTime,
                tel.isPlaying,
                accentHex,
                dimmed,
                readNumParam(st.params, ["gain", "outputGain"], 0, -18, 15),
              );
              break;
          }
        }

        // Tiny crisp corner badge showing honest state
        ctx.font = '600 8px "JetBrains Mono", monospace';
        ctx.fillStyle = pal.gridText;
        ctx.textAlign = "right";
        const tag = unsup
          ? "PASS"
          : dimmed
            ? "BYP"
            : st?.stageType === "compressor" && tel.isPlaying
              ? `-${(tel.stageGrDb[st.id] ?? tel.gainReductionDb).toFixed(1)}dB`
              : st?.stageType === "gain"
                ? tel.isPlaying
                  ? "SCOPE"
                  : "OUT"
                : st?.stageType === "reverb"
                  ? "TAIL"
                  : st?.stageType === "delay"
                    ? "TAPS"
                    : st?.stageType === "chorus"
                      ? "L/R 90°"
                      : st?.stageType === "saturator" || st?.stageType === "lofi"
                        ? "DRIVE"
                        : "CURVE";
        ctx.fillText(tag, cw - 5, 11);

        ctx.restore();
      }
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div className="rack-screen hw-scope-box relative mx-2 mt-1.5 shrink-0 overflow-hidden border">
      <canvas
        ref={canvasRef}
        className="block h-full w-full"
        aria-label={`Live ${stage?.name ?? "DSP"} visualizer`}
      />
    </div>
  );
}
