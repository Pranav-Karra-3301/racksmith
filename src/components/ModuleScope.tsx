import React, { useEffect, useRef } from "react";
import { dspEngine, readBool, readDelay, readPredelay } from "../audio/dspEngine";
import {
  type CompiledStageSpec,
  evaluateStageTransferCurveDb,
  readEq3Settings,
  readFilterSettings,
  readNumParam,
  readReverbDecaySec,
} from "../audio/graphCompiler";
import { ACCENT_TOKENS, type ModuleAccent, useRackRuntime } from "../lib/rack-context";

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

function sampleFft(fft: Float32Array, freqHz: number, sr: number): number {
  const bin = Math.round((freqHz / (sr / 2)) * (fft.length - 1));
  const c = Math.max(0, Math.min(fft.length - 1, bin));
  return fft[c] ?? -88;
}

function sampleStandby(bands: Float32Array, freqHz: number): number {
  if (bands.length === 0) return -68;
  const norm =
    (Math.log10(Math.max(MIN_HZ, Math.min(MAX_HZ, freqHz))) - LOG_MIN) / (LOG_MAX - LOG_MIN);
  const idx = norm * (bands.length - 1);
  const i0 = Math.floor(idx);
  const i1 = Math.min(bands.length - 1, i0 + 1);
  const f = idx - i0;
  return (bands[i0] ?? -68) * (1 - f) + (bands[i1] ?? -68) * f;
}

export function scopeMarkerHz(
  type: CompiledStageSpec["stageType"],
  params: CompiledStageSpec["params"],
  sampleRate: number,
) {
  switch (type) {
    case "eq3":
      return readEq3Settings(params).midFreq;
    case "bandpass":
      return readNumParam(params, ["freq"], 1350, 220, 6000);
    case "highpass":
    case "lowpass":
    case "notch":
    case "peaking":
    case "lowshelf":
    case "highshelf":
      return readFilterSettings(type, params, sampleRate).freq;
    default:
      return 0;
  }
}

function drawFilterCurve(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  stage: CompiledStageSpec,
  tel: ReturnType<typeof dspEngine.getTelemetry>,
  strokeColor: string,
  stageBypassed: boolean,
  rawPreview: boolean,
  rmsBoost: number,
  winampBars: boolean,
  visBars?: readonly string[],
) {
  const midY = h * 0.5;
  const bottomPad = h >= 88 ? 14 : 3;
  const usableH = h - bottomPad - 4;

  // Live audio spectrum silhouette right inside the module screen!
  const standby = dspEngine.getStandbySpectrumDb();
  const fftSteps = winampBars ? 24 : 56;
  if (winampBars) {
    const gap = 1.5;
    const bw = Math.max(2, (w - 8 - (fftSteps - 1) * gap) / fftSteps);
    const hasVisBars = Boolean(visBars && visBars.length > 0);
    for (let i = 0; i < fftSteps; i++) {
      const t = (i + 0.5) / fftSteps;
      const hz = 10 ** (LOG_MIN + t * (LOG_MAX - LOG_MIN));
      const baseDb = tel.isPlaying
        ? sampleFft(tel.postFft, hz, tel.sampleRate)
        : sampleStandby(standby, hz);
      const norm = Math.max(0, Math.min(1, (baseDb + 74) / 66));
      const bh = norm * usableH * (tel.isPlaying ? 0.82 : 0.34);
      const bx = 4 + i * (bw + gap);
      const segs = Math.max(1, Math.floor(bh / 3.5));
      for (let s = 0; s < segs; s++) {
        const frac = s / Math.max(1, Math.floor(usableH / 3.5));
        if (hasVisBars && visBars) {
          const barIdx = Math.min(visBars.length - 1, Math.floor(frac * visBars.length));
          ctx.fillStyle = visBars[barIdx] ?? "#00ff41";
        } else {
          ctx.fillStyle = frac > 0.78 ? "#ff3b30" : frac > 0.52 ? "#ffde00" : "#00ff41";
        }
        ctx.globalAlpha = tel.isPlaying ? 0.34 : 0.16;
        ctx.fillRect(bx, h - bottomPad - (s + 1) * 3.5, bw, 2.2);
      }
    }
    ctx.globalAlpha = 1;
  } else {
    ctx.beginPath();
    ctx.moveTo(0, h - bottomPad);
    for (let i = 0; i <= fftSteps; i++) {
      const t = i / fftSteps;
      const hz = 10 ** (LOG_MIN + t * (LOG_MAX - LOG_MIN));
      const baseDb = tel.isPlaying
        ? sampleFft(tel.postFft, hz, tel.sampleRate)
        : sampleStandby(standby, hz);
      const norm = Math.max(0, Math.min(1, (baseDb + 76) / 68));
      const y = h - bottomPad - norm * usableH * (tel.isPlaying ? 0.82 : 0.35);
      ctx.lineTo(t * w, y);
    }
    ctx.lineTo(w, h - bottomPad);
    ctx.closePath();
    ctx.fillStyle = strokeColor;
    ctx.globalAlpha = tel.isPlaying ? 0.16 : 0.07;
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // 0 dB center axis line
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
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
    const db = stageBypassed ? 0 : evaluateStageTransferCurveDb(hz, stage, tel.sampleRate);
    const y = Math.max(4, Math.min(h - bottomPad - 2, midY - (db / 18) * (usableH * 0.46)));
    pts.push([t * w, y]);
  }

  // Transfer curve fill between curve & 0 dB axis
  ctx.beginPath();
  ctx.moveTo(0, midY);
  for (const [x, y] of pts) ctx.lineTo(x, y);
  ctx.lineTo(w, midY);
  ctx.closePath();
  ctx.fillStyle = strokeColor;
  ctx.globalAlpha = stageBypassed ? 0.05 : rawPreview ? 0.12 : 0.19 + rmsBoost * 0.16;
  ctx.fill();
  ctx.globalAlpha = 1;

  // Transfer curve stroke with subtle phosphor glow
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (!p) continue;
    if (i === 0) ctx.moveTo(p[0], p[1]);
    else ctx.lineTo(p[0], p[1]);
  }
  ctx.strokeStyle = stageBypassed ? "rgba(160,165,175,0.45)" : strokeColor;
  ctx.lineWidth = rawPreview ? 1.5 : 2;
  ctx.setLineDash(rawPreview ? [4, 3] : []);
  ctx.shadowColor = strokeColor;
  ctx.shadowBlur = stageBypassed ? 0 : 7 + rmsBoost * 8;
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.setLineDash([]);

  // Active cutoff / center node dot
  if (!stageBypassed) {
    const markerHz = scopeMarkerHz(stage.stageType, stage.params, tel.sampleRate);
    if (markerHz >= MIN_HZ) {
      const mx = hzToX(markerHz, w);
      const db = evaluateStageTransferCurveDb(markerHz, stage, tel.sampleRate);
      const my = Math.max(5, Math.min(h - bottomPad - 3, midY - (db / 18) * (usableH * 0.46)));
      ctx.fillStyle = strokeColor;
      ctx.shadowColor = strokeColor;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(mx, my, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }
  }

  // Crisp bottom frequency ticks when scope is tall (>= 88px on desktop / big monitor)
  if (h >= 88) {
    ctx.font = '600 9px "JetBrains Mono", monospace';
    ctx.fillStyle = "rgba(200,205,215,0.42)";
    ctx.textAlign = "center";
    for (const [hz, lbl] of [
      [60, "60"],
      [250, "250"],
      [1000, "1k"],
      [4000, "4k"],
      [12000, "12k"],
    ] as const) {
      ctx.fillText(lbl, hzToX(hz, w), h - 3.5);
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
  stageBypassed: boolean,
  rawPreview: boolean,
) {
  const thresh = readNumParam(stage.params, ["threshold", "compThreshold"], -20, -48, 0);
  const ratio = readNumParam(stage.params, ["ratio", "compRatio"], 3.8, 1, 16);

  if (!isPlaying) {
    // Standby: crisp transfer knee + threshold line + shaded compression zone
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(8, h - 8);
    ctx.lineTo(w - 8, 8);
    ctx.stroke();
    ctx.setLineDash([]);

    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= 48; i++) {
      const inDb = -48 + (i / 48) * 48;
      const outDb = stageBypassed || inDb <= thresh ? inDb : thresh + (inDb - thresh) / ratio;
      const x = 8 + (i / 48) * (w - 16);
      const y = h - 8 - ((outDb + 48) / 48) * (h - 16);
      pts.push([x, y]);
    }

    ctx.beginPath();
    ctx.moveTo(8, h - 8);
    for (const [x, y] of pts) ctx.lineTo(x, y);
    ctx.lineTo(w - 8, h - 8);
    ctx.closePath();
    ctx.fillStyle = strokeColor;
    ctx.globalAlpha = stageBypassed ? 0.04 : 0.14;
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (!p) continue;
      if (i === 0) ctx.moveTo(p[0], p[1]);
      else ctx.lineTo(p[0], p[1]);
    }
    ctx.strokeStyle = stageBypassed ? "rgba(160,165,175,0.45)" : strokeColor;
    ctx.lineWidth = 2;
    ctx.shadowColor = strokeColor;
    ctx.shadowBlur = 6;
    ctx.stroke();
    ctx.shadowBlur = 0;

    if (!stageBypassed) {
      const tx = 8 + ((thresh + 48) / 48) * (w - 16);
      const ty = h - 8 - ((thresh + 48) / 48) * (h - 16);
      ctx.fillStyle = strokeColor;
      ctx.beginPath();
      ctx.arc(tx, ty, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }

  // Playing: FabFilter Pro-C rolling input silhouette + threshold line + bright downward GR trace
  const n = grHistory.length;
  const threshY = h - Math.max(0.15, Math.min(0.85, (thresh + 48) / 48)) * (h - 10);

  ctx.strokeStyle = "rgba(255,255,255,0.14)";
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(0, threshY);
  ctx.lineTo(w, threshY);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * w;
    const amp = ampHistory[i] ?? 0;
    ctx.lineTo(x, h - amp * (h * 0.78));
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fillStyle = strokeColor;
  ctx.globalAlpha = 0.14;
  ctx.fill();
  ctx.globalAlpha = 1;

  // Downward Gain Reduction ribbon from top
  ctx.beginPath();
  ctx.moveTo(0, 2);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * w;
    const gr = stageBypassed ? 0 : (grHistory[i] ?? 0);
    const y = 2 + Math.min(1, gr / 16) * (h - 8);
    ctx.lineTo(x, y);
  }
  ctx.lineTo(w, 2);
  ctx.closePath();
  ctx.fillStyle = strokeColor;
  ctx.globalAlpha = rawPreview ? 0.14 : 0.28;
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * w;
    const gr = stageBypassed ? 0 : (grHistory[i] ?? 0);
    const y = 2 + Math.min(1, gr / 16) * (h - 8);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = stageBypassed ? "rgba(160,165,175,0.45)" : strokeColor;
  ctx.lineWidth = 2;
  ctx.shadowColor = strokeColor;
  ctx.shadowBlur = 7;
  ctx.stroke();
  ctx.shadowBlur = 0;
}

export function scopeDriveSettings(
  type: CompiledStageSpec["stageType"],
  params: CompiledStageSpec["params"],
) {
  const lofi = type === "lofi";
  const drive = readNumParam(params, ["drive", "tapeDrive"], lofi ? 58 : 50, 0, 100) / 100;
  const mix = lofi
    ? readNumParam(params, ["mix", "radioMix"], 78, 0, 100) / 100
    : readNumParam(params, ["mix"], Math.min(100, drive * 105), 0, 100) / 100;
  const crackle = lofi && mix > 0 && readBool(params, ["crackle", "lofiCrackle"], true);
  return { drive, mix, crackle };
}

function drawSaturatorScope(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  stage: CompiledStageSpec,
  postTime: Float32Array,
  isPlaying: boolean,
  strokeColor: string,
  stageBypassed: boolean,
  timeSec: number,
) {
  const { drive, mix, crackle } = scopeDriveSettings(stage.stageType, stage.params);
  const k = stageBypassed ? 0.5 : 1 + drive * mix * 4.4;
  const normDen = Math.tanh(k);

  ctx.beginPath();
  for (let i = 0; i <= 40; i++) {
    const xNorm = (i / 40) * 2 - 1;
    const yNorm = Math.tanh(xNorm * k) / Math.max(0.01, normDen);
    const x = (i / 40) * w;
    const y = h * 0.5 - yNorm * (h * 0.38);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  ctx.lineWidth = 1.1;
  ctx.stroke();

  ctx.beginPath();
  const samples = 84;
  for (let i = 0; i < samples; i++) {
    const t = i / (samples - 1);
    const raw = isPlaying
      ? (postTime[Math.floor(t * Math.min(340, postTime.length - 1))] ?? 0) * 2.2
      : Math.sin(t * Math.PI * 4) * 0.85;
    const shaped = stageBypassed ? raw * 0.5 : Math.tanh(raw * k) / Math.max(0.01, normDen);
    const x = t * w;
    const y = h * 0.5 - Math.max(-0.95, Math.min(0.95, shaped)) * (h * 0.4);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = stageBypassed ? "rgba(160,165,175,0.45)" : strokeColor;
  ctx.lineWidth = 2;
  ctx.shadowColor = strokeColor;
  ctx.shadowBlur = 7;
  ctx.stroke();
  ctx.shadowBlur = 0;

  if (crackle && !stageBypassed && isPlaying) {
    ctx.fillStyle = strokeColor;
    const seed = Math.floor(timeSec * 12);
    for (let p = 0; p < 6; p++) {
      const px = (((seed * 73 + p * 197) % 100) / 100) * w;
      const py = 6 + (((seed * 31 + p * 89) % 100) / 100) * (h - 12);
      ctx.fillRect(px, py, 2, 2);
    }
  }
}

function drawReverbScope(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  stage: CompiledStageSpec,
  strokeColor: string,
  stageBypassed: boolean,
  rmsBoost: number,
  winampBars: boolean,
  visBars?: readonly string[],
) {
  const decay = readReverbDecaySec(stage.params);
  const predelay = readPredelay(stage.params) * 1000;
  const mix = readNumParam(stage.params, ["mix"], 36, 0, 100) / 100;
  const damp = readNumParam(stage.params, ["damp", "tone"], 4600, 1000, 12500);

  const preNorm = (predelay / 180) * 0.2;
  const decayNorm = 0.24 + (decay / 6.0) * 0.72;
  const dampFactor = 0.45 + ((damp - 1000) / 11500) * 0.55;
  const bars = 32;
  const gap = 2;
  const barW = Math.max(2, (w - 12 - (bars - 1) * gap) / bars);
  const hasVisBars = Boolean(visBars && visBars.length > 0);

  for (let i = 0; i < bars; i++) {
    const norm = i / (bars - 1);
    const x = 6 + i * (barW + gap);
    let amp = 0;
    if (i === 0) {
      amp = 0.88;
    } else if (norm >= preNorm) {
      const rel = (norm - preNorm) / Math.max(0.1, decayNorm);
      if (rel <= 1.25) {
        const ripple = 0.76 + 0.24 * Math.sin(i * 2.1);
        amp = Math.exp(-1.95 * rel) * ripple * (0.42 + mix * 0.58) * (0.72 + dampFactor * 0.28);
      }
    }
    const bh = Math.max(3, amp * (h - 12) * (stageBypassed ? 0.3 : 0.84 + rmsBoost * 0.32));
    const y = h - 4 - bh;

    if (winampBars && !stageBypassed) {
      const segs = Math.max(1, Math.round(bh / 4));
      for (let s = 0; s < segs; s++) {
        const sy = h - 4 - (s + 1) * 4;
        const frac = s / Math.max(1, Math.floor((h - 12) / 4));
        if (hasVisBars && visBars) {
          const barIdx = Math.min(visBars.length - 1, Math.floor(frac * visBars.length));
          ctx.fillStyle = visBars[barIdx] ?? "#00ff41";
        } else {
          ctx.fillStyle = frac > 0.75 ? "#ff3b30" : frac > 0.48 ? "#ffde00" : "#00ff41";
        }
        ctx.fillRect(x, sy, barW, 2.5);
      }
    } else {
      ctx.fillStyle = stageBypassed ? "rgba(160,165,175,0.35)" : strokeColor;
      ctx.globalAlpha = i === 0 ? 0.95 : 0.34 + amp * 0.62;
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
  stageBypassed: boolean,
  rmsBoost: number,
) {
  const { seconds, feedback: fb, mix } = readDelay(stage.params);
  const timeMs = seconds * 1000;

  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(6, h - 6);
  ctx.lineTo(w - 6, h - 6);
  ctx.stroke();

  const spanMs = Math.max(520, timeMs * 4.5);
  for (let t = 0; t < 8; t++) {
    const posMs = t * timeMs;
    if (posMs > spanMs) break;
    const x = 10 + (posMs / spanMs) * (w - 20);
    const amp = t === 0 ? 0.9 : fb ** t * (0.38 + mix * 0.62);
    const th = Math.max(4, amp * (h - 16) * (stageBypassed ? 0.3 : 0.84 + rmsBoost * 0.3));
    ctx.strokeStyle = stageBypassed ? "rgba(160,165,175,0.4)" : strokeColor;
    ctx.lineWidth = t === 0 ? 2.6 : 2.1;
    ctx.globalAlpha = t === 0 ? 0.95 : Math.max(0.22, amp);
    ctx.beginPath();
    ctx.moveTo(x, h - 6);
    ctx.lineTo(x, h - 6 - th);
    ctx.stroke();

    ctx.fillStyle = stageBypassed ? "rgba(160,165,175,0.4)" : strokeColor;
    ctx.beginPath();
    ctx.arc(x, h - 6 - th, t === 0 ? 3 : 2.4, 0, Math.PI * 2);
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
  secondaryColor: string,
  stageBypassed: boolean,
  timeSec: number,
) {
  const rate = readNumParam(stage.params, ["rate", "freq", "speed"], 1.2, 0.1, 6.0);
  const depth = readNumParam(stage.params, ["depth", "width"], 55, 0, 100) / 100;
  const amp = (0.16 + depth * 0.31) * h * (stageBypassed ? 0.3 : 1);
  const phase = stageBypassed ? 0 : timeSec * rate * Math.PI * 1.4;

  const waves: Array<{ shift: number; alpha: number; color: string }> = [
    { shift: 0, alpha: 0.96, color: stageBypassed ? "rgba(160,165,175,0.45)" : strokeColor },
    {
      shift: Math.PI / 2,
      alpha: 1,
      color: stageBypassed ? "rgba(160,165,175,0.28)" : secondaryColor,
    },
  ];

  for (const [index, wave] of waves.entries()) {
    ctx.beginPath();
    for (let i = 0; i <= 64; i++) {
      const t = i / 64;
      const x = t * w;
      const y = h * 0.5 - Math.sin(t * Math.PI * 3.5 + phase + wave.shift) * amp;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.setLineDash(index === 1 ? [5, 3] : []);
    ctx.strokeStyle = wave.color;
    ctx.globalAlpha = wave.alpha;
    ctx.lineWidth = 2;
    ctx.shadowColor = wave.color;
    ctx.shadowBlur = stageBypassed ? 0 : 6;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
  }
}

function drawPhaserScope(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  stage: CompiledStageSpec,
  strokeColor: string,
  stageBypassed: boolean,
  timeSec: number,
) {
  const rate = readNumParam(stage.params, ["rate", "freq", "speed"], 0.45, 0.06, 6.0);
  const depth = readNumParam(stage.params, ["depth", "width"], 72, 0, 100) / 100;
  const fb = readNumParam(stage.params, ["feedback", "resonance"], 58, 0, 82) / 100;
  const mix = readNumParam(stage.params, ["mix"], 62, 0, 100) / 100;
  const midY = h * 0.34;
  const sweep = stageBypassed ? 0 : Math.sin(timeSec * rate * Math.PI * 2) * 0.24 * depth;
  const notchPositions = [0.22 + sweep, 0.46 + sweep * 0.92, 0.7 + sweep * 0.85];

  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, midY);
  ctx.lineTo(w, midY);
  ctx.stroke();

  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= 72; i++) {
    const t = i / 72;
    let dip = 0;
    let peak = 0;
    for (const pos of notchPositions) {
      const dist = t - pos;
      dip += Math.exp(-(dist * dist) / (0.0022 - fb * 0.001));
      peak += Math.exp(-((dist - 0.06) * (dist - 0.06)) / 0.003) * fb * 0.38;
    }
    const val = stageBypassed ? 0 : peak - dip * (0.35 + mix * 0.65);
    const y = Math.max(6, Math.min(h - 6, midY - val * (h * 0.46)));
    pts.push([t * w, y]);
  }

  ctx.beginPath();
  ctx.moveTo(0, midY);
  for (const [x, y] of pts) ctx.lineTo(x, y);
  ctx.lineTo(w, midY);
  ctx.closePath();
  ctx.fillStyle = strokeColor;
  ctx.globalAlpha = stageBypassed ? 0.05 : 0.2;
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (!p) continue;
    if (i === 0) ctx.moveTo(p[0], p[1]);
    else ctx.lineTo(p[0], p[1]);
  }
  ctx.strokeStyle = stageBypassed ? "rgba(160,165,175,0.45)" : strokeColor;
  ctx.lineWidth = 2;
  ctx.shadowColor = strokeColor;
  ctx.shadowBlur = stageBypassed ? 0 : 8;
  ctx.stroke();
  ctx.shadowBlur = 0;
}

function drawTremoloScope(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  stage: CompiledStageSpec,
  strokeColor: string,
  secondaryColor: string,
  stageBypassed: boolean,
  timeSec: number,
) {
  const rate = readNumParam(stage.params, ["rate", "freq", "speed"], 2.0, 0.25, 12.0);
  const depth = readNumParam(stage.params, ["depth"], 58, 0, 100) / 100;
  const stereo = readNumParam(stage.params, ["stereo", "width"], 50, 0, 100) / 100;
  const phase = stageBypassed ? 0 : timeSec * rate * Math.PI * 2;
  const amp = (0.14 + depth * 0.34) * h * (stageBypassed ? 0.25 : 1);

  const channels: Array<{ sign: number; alpha: number; color: string }> = [
    { sign: 1, alpha: 0.96, color: stageBypassed ? "rgba(160,165,175,0.45)" : strokeColor },
    {
      sign: 1 - 2 * stereo,
      alpha: stereo > 0.08 ? 1 : 0.28,
      color: stageBypassed ? "rgba(160,165,175,0.28)" : secondaryColor,
    },
  ];

  for (const [index, ch] of channels.entries()) {
    ctx.beginPath();
    for (let i = 0; i <= 72; i++) {
      const t = i / 72;
      const lfo = Math.sin(t * Math.PI * 4 + phase) * ch.sign;
      const y = h * 0.52 - lfo * amp;
      if (i === 0) ctx.moveTo(t * w, y);
      else ctx.lineTo(t * w, y);
    }
    ctx.setLineDash(index === 1 ? [5, 3] : []);
    ctx.strokeStyle = ch.color;
    ctx.globalAlpha = ch.alpha;
    ctx.lineWidth = 2;
    ctx.shadowColor = ch.color;
    ctx.shadowBlur = stageBypassed ? 0 : 7;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.shadowBlur = 0;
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
  stageBypassed: boolean,
  gainDb: number,
) {
  const midY = h * 0.5;
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, midY);
  ctx.lineTo(w, midY);
  ctx.stroke();

  if (!isPlaying) {
    const lift = Math.max(-1, Math.min(1, gainDb / 12)) * (h * 0.22);
    ctx.beginPath();
    for (let i = 0; i <= 56; i++) {
      const t = i / 56;
      const env = Math.sin(t * Math.PI);
      const y = midY - Math.sin(t * Math.PI * 6) * env * (h * 0.18 + Math.abs(lift) * 0.38);
      if (i === 0) ctx.moveTo(t * w, y);
      else ctx.lineTo(t * w, y);
    }
    ctx.strokeStyle = stageBypassed ? "rgba(160,165,175,0.4)" : strokeColor;
    ctx.lineWidth = 1.8;
    ctx.shadowColor = strokeColor;
    ctx.shadowBlur = 6;
    ctx.stroke();
    ctx.shadowBlur = 0;
    return;
  }

  let startIdx = 0;
  const searchLimit = Math.min(256, postTime.length - 128);
  for (let i = 1; i < searchLimit; i++) {
    if ((postTime[i - 1] ?? 0) <= 0 && (postTime[i] ?? 0) > 0) {
      startIdx = i;
      break;
    }
  }

  const count = Math.min(240, postTime.length - startIdx);
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < count; i++) {
    const x = (i / Math.max(1, count - 1)) * w;
    const v = Math.max(-0.98, Math.min(0.98, (postTime[startIdx + i] ?? 0) * 2.1));
    pts.push([x, midY - v * (h * 0.43)]);
  }

  // Shaded glow fill back to 0-axis
  ctx.beginPath();
  ctx.moveTo(0, midY);
  for (const [x, y] of pts) ctx.lineTo(x, y);
  ctx.lineTo(w, midY);
  ctx.closePath();
  ctx.fillStyle = strokeColor;
  ctx.globalAlpha = 0.14;
  ctx.fill();
  ctx.globalAlpha = 1;

  // Bright phosphor oscilloscope core
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (!p) continue;
    if (i === 0) ctx.moveTo(p[0], p[1]);
    else ctx.lineTo(p[0], p[1]);
  }
  ctx.strokeStyle = stageBypassed ? "rgba(160,165,175,0.45)" : strokeColor;
  ctx.lineWidth = 2;
  ctx.shadowColor = strokeColor;
  ctx.shadowBlur = stageBypassed ? 0 : 8;
  ctx.stroke();
  ctx.shadowBlur = 0;
}

export const ModuleScope = React.memo(function ModuleScope({
  stage,
  accent,
  bypassed,
  unsupported,
}: ModuleScopeProps) {
  const { isPlaying, rawBypass, skin, canvasPalette } = useRackRuntime();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const grHistoryRef = useRef<Float32Array>(new Float32Array(84));
  const ampHistoryRef = useRef<Float32Array>(new Float32Array(84));
  const dimsRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const dotPatternRef = useRef<{
    ctx: CanvasRenderingContext2D | null;
    color: string;
    pattern: CanvasPattern | null;
  }>({ ctx: null, color: "", pattern: null });

  const isLfoActive =
    !bypassed &&
    !unsupported &&
    (stage?.stageType === "chorus" ||
      stage?.stageType === "phaser" ||
      stage?.stageType === "tremolo");

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    dimsRef.current = { w: canvas.clientWidth, h: canvas.clientHeight };

    let rafId = 0;
    let cancelled = false;
    let lastLfoDrawMs = 0;

    const paint = (nowMs: number) => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const cw = dimsRef.current.w || canvas.clientWidth;
      const ch = dimsRef.current.h || canvas.clientHeight;
      if (cw <= 10 || ch <= 10) return;

      const bw = Math.round(cw * dpr);
      const bh = Math.round(ch * dpr);
      if (canvas.width !== bw || canvas.height !== bh) {
        canvas.width = bw;
        canvas.height = bh;
      }

      const pal = canvasPalette;
      ctx.save();
      ctx.scale(dpr, dpr);
      const grad = ctx.createLinearGradient(0, 0, 0, ch);
      grad.addColorStop(0, pal.bg);
      grad.addColorStop(1, pal.bgGradientBottom);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, cw, ch);

      // Authentic Winamp CRT dot-matrix graticule dots when a .wsz skin provides visDots
      if (pal.isWsz && pal.visDots && pal.visDots.toLowerCase() !== pal.bg.toLowerCase()) {
        if (dotPatternRef.current.color !== pal.visDots || dotPatternRef.current.ctx !== ctx) {
          let pattern: CanvasPattern | null = null;
          if (typeof document !== "undefined") {
            const tile = document.createElement("canvas");
            tile.width = 6;
            tile.height = 4;
            const tctx = tile.getContext("2d");
            if (tctx) {
              tctx.fillStyle = pal.visDots;
              tctx.fillRect(0, 0, 2, 2);
              pattern = ctx.createPattern(tile, "repeat");
            }
          }
          dotPatternRef.current = { ctx, color: pal.visDots, pattern };
        }
        ctx.save();
        ctx.globalAlpha = 0.24;
        if (dotPatternRef.current.pattern) {
          ctx.fillStyle = dotPatternRef.current.pattern;
          ctx.fillRect(0, 0, cw, ch);
        } else {
          ctx.fillStyle = pal.visDots;
          for (let dy = 0; dy < ch; dy += 4) {
            for (let dx = 0; dx < cw; dx += 6) {
              ctx.fillRect(dx, dy, 2, 2);
            }
          }
        }
        ctx.restore();
      }

      // Subtle OLED graticule grid
      ctx.strokeStyle = pal.scopeGrid;
      ctx.lineWidth = 1;
      for (let g = 1; g < 4; g++) {
        const gx = (cw * g) / 4;
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, ch);
        ctx.stroke();
      }
      if (ch >= 70) {
        for (const gy of [ch * 0.25, ch * 0.75]) {
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.lineTo(cw, gy);
          ctx.stroke();
        }
      }

      const tel = dspEngine.getTelemetry();
      // Keep colors vivid during global RAW preview — only desaturate if THIS module is bypassed/unsupported!
      const stageBypassed = bypassed || unsupported;
      const accentHex = pal.winampBars
        ? pal.scopeWave
        : skin === "burn-the-chat"
          ? accent === "cyan"
            ? "#4d8bff"
            : accent === "emerald"
              ? "#b9f27c"
              : accent === "vermilion"
                ? "#ff4d1c"
                : "#ffc531"
          : skin === "te-silver" && accent === "amber"
            ? "#ff5500"
            : (ACCENT_TOKENS[accent]?.hex ?? pal.scopeWave);
      const rmsBoost = tel.isPlaying ? Math.max(0, Math.min(1, (tel.outputDb + 42) / 36)) : 0;

      if (stage?.stageType === "compressor" && tel.isPlaying) {
        const grBuf = grHistoryRef.current;
        const ampBuf = ampHistoryRef.current;
        grBuf.copyWithin(0, 1);
        ampBuf.copyWithin(0, 1);
        grBuf[grBuf.length - 1] = rawBypass ? 0 : (tel.stageGrDb[stage.id] ?? tel.gainReductionDb);
        ampBuf[ampBuf.length - 1] = rmsBoost;
      }

      if (stage) {
        switch (stage.stageType) {
          case "highpass":
          case "lowpass":
          case "notch":
          case "peaking":
          case "lowshelf":
          case "highshelf":
          case "bandpass":
          case "eq3":
            drawFilterCurve(
              ctx,
              cw,
              ch,
              stage,
              tel,
              accentHex,
              stageBypassed,
              rawBypass,
              rmsBoost,
              pal.winampBars,
              pal.visBars,
            );
            break;
          case "compressor":
            drawCompressorScope(
              ctx,
              cw,
              ch,
              stage,
              grHistoryRef.current,
              ampHistoryRef.current,
              tel.isPlaying,
              accentHex,
              stageBypassed,
              rawBypass,
            );
            break;
          case "saturator":
          case "lofi":
            drawSaturatorScope(
              ctx,
              cw,
              ch,
              stage,
              tel.postTime,
              tel.isPlaying,
              accentHex,
              stageBypassed,
              nowMs / 1000,
            );
            break;
          case "reverb":
            drawReverbScope(
              ctx,
              cw,
              ch,
              stage,
              accentHex,
              stageBypassed,
              rmsBoost,
              pal.winampBars,
              pal.visBars,
            );
            break;
          case "delay":
            drawDelayScope(ctx, cw, ch, stage, accentHex, stageBypassed, rmsBoost);
            break;
          case "chorus":
            drawChorusScope(
              ctx,
              cw,
              ch,
              stage,
              accentHex,
              pal.curveStroke,
              stageBypassed,
              nowMs / 1000,
            );
            break;
          case "phaser":
            drawPhaserScope(ctx, cw, ch, stage, accentHex, stageBypassed, nowMs / 1000);
            break;
          case "tremolo":
            drawTremoloScope(
              ctx,
              cw,
              ch,
              stage,
              accentHex,
              pal.curveStroke,
              stageBypassed,
              nowMs / 1000,
            );
            break;
          case "gain":
            drawMasterOscilloscope(
              ctx,
              cw,
              ch,
              tel.postTime,
              tel.isPlaying,
              pal.isWsz ? (pal.visOsc ?? accentHex) : accentHex,
              stageBypassed,
              readNumParam(stage.params, ["gain", "outputGain", "makeup"], 0, -18, 15),
            );
            break;
        }
      }

      // Crisp corner status readout
      ctx.font = '600 9px "JetBrains Mono", monospace';
      ctx.fillStyle = pal.gridText;
      ctx.textAlign = "right";
      const tag = unsupported
        ? "PASS"
        : bypassed
          ? "BYP"
          : rawBypass
            ? "RAW PREVIEW"
            : stage?.stageType === "compressor" && tel.isPlaying
              ? `-${(tel.stageGrDb[stage.id] ?? tel.gainReductionDb).toFixed(1)}dB`
              : stage?.stageType === "gain"
                ? tel.isPlaying
                  ? "LIVE SCOPE"
                  : "OUT SCOPE"
                : stage?.stageType === "reverb"
                  ? "HALL TAIL"
                  : stage?.stageType === "delay"
                    ? "ECHO TAPS"
                    : stage?.stageType === "chorus"
                      ? "L/R 90°"
                      : stage?.stageType === "phaser"
                        ? "4-STG SWIRL"
                        : stage?.stageType === "tremolo"
                          ? readNumParam(stage.params, ["stereo", "width"], 50, 0, 100) <= 20
                            ? "SIDECHAIN"
                            : "AUTO-PAN"
                          : stage?.stageType === "saturator" || stage?.stageType === "lofi"
                            ? "SAT WAVE"
                            : tel.isPlaying
                              ? "LIVE FFT + EQ"
                              : "EQ CURVE";
      ctx.fillText(tag, cw - 6, 11);

      ctx.restore();
    };

    const shouldAnimate = isPlaying || isLfoActive;
    const loop = (nowMs: number) => {
      if (cancelled) return;
      if (typeof document === "undefined" || !document.hidden) {
        if (isPlaying || nowMs - lastLfoDrawMs >= 32) {
          lastLfoDrawMs = nowMs;
          paint(nowMs);
        }
      }
      if (shouldAnimate) {
        rafId = requestAnimationFrame(loop);
      }
    };

    const paintOnce = () => {
      if (cancelled) return;
      paint(performance.now());
    };

    const unsubVisual = dspEngine.subscribeVisualUpdate(paintOnce);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver((entries) => {
        const r = entries[0]?.contentRect;
        if (r && r.width > 10 && r.height > 10) {
          dimsRef.current = { w: Math.round(r.width), h: Math.round(r.height) };
          if (!shouldAnimate) paintOnce();
        }
      });
      ro.observe(canvas);
    }

    const onVisChange = () => {
      if (!document.hidden && !shouldAnimate) paintOnce();
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisChange);
    }

    if (shouldAnimate) {
      rafId = requestAnimationFrame(loop);
    } else {
      paintOnce();
    }

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      unsubVisual();
      ro?.disconnect();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisChange);
      }
    };
  }, [
    stage,
    accent,
    bypassed,
    unsupported,
    isPlaying,
    isLfoActive,
    rawBypass,
    skin,
    canvasPalette,
  ]);

  return (
    <div className="rack-screen hw-scope-box relative mx-2 mt-1.5 shrink-0 overflow-hidden border">
      <canvas
        ref={canvasRef}
        className="block h-full w-full"
        aria-label={`Live ${stage?.name ?? "DSP"} visualizer`}
      />
      <div className="rack-screen-glass pointer-events-none absolute inset-0" />
    </div>
  );
});
