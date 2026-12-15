import React, { useEffect, useMemo, useRef, useState } from "react";
import { dspEngine } from "../audio/dspEngine";
import { type AudioFaultPin, evaluateFaultPinStatus } from "../audio/faultAnalyzer";
import {
  type CompiledGraphSpec,
  evaluateCompiledTransferCurveDb,
  type SpectrumEqHandle,
} from "../audio/graphCompiler";
import { ACCENT_TOKENS } from "../lib/rack-context";
import { type RackSkinId, SKIN_BY_ID } from "../lib/skins";
import type { CompiledWszSkin } from "../lib/wsz/types";
import { WszBitmapText, WszTimecode } from "./WszBitmapText";

interface SpectrumDeckProps {
  clipLabel: string;
  waveformPeaks: number[];
  durationSec: number;
  isPlaying: boolean;
  rawBypass: boolean;
  compiledGraph: CompiledGraphSpec;
  faultPins: AudioFaultPin[];
  patchMarkers: Array<{ pct: number; index: number }>;
  skin: RackSkinId;
  wszSkin?: CompiledWszSkin | null;
  onSeek: (timeSec: number) => void;
  onUpdateOpenUIVar: (varName: string, value: number) => void;
  onFixFault: (pin: AudioFaultPin) => void;
  onActiveStageChange: (stageId: string | null) => void;
}

const MIN_FREQ = 35;
const MAX_FREQ = 16000;
const LOG_MIN = Math.log10(MIN_FREQ);
const LOG_MAX = Math.log10(MAX_FREQ);
const GRID_FREQS = [60, 180, 500, 1400, 3500, 6500, 12000];
const DB_LINES = [-12, -24, -36, -48, -60];
const SPECTRUM_SAMPLES = 140;
const WINAMP_BANDS = 36;
// Bucket by peak so very short transients remain visible. Allow a full pixel
// for each bar and another for its gap, including on narrow touch screens.
export function groupWaveformPeaks(samples: readonly number[], width: number) {
  const count = Math.min(samples.length, Math.max(1, Math.floor(width / 2)));
  if (count === samples.length) return samples;
  return Array.from({ length: count }, (_, i) => {
    const start = Math.floor((i * samples.length) / count);
    const end = Math.floor(((i + 1) * samples.length) / count);
    let peak = 0;
    for (let j = start; j < end; j++) peak = Math.max(peak, samples[j] ?? 0);
    return peak;
  });
}

const DEFAULT_WAVEFORM_PEAKS = Array.from({ length: 96 }, () => 0.25);
const WAVEFORM_BAR_IDS = Array.from({ length: 256 }, (_, idx) => `wf-${idx}`);

function freqToX(freq: number, width: number): number {
  const t =
    (Math.log10(Math.max(MIN_FREQ, Math.min(MAX_FREQ, freq))) - LOG_MIN) / (LOG_MAX - LOG_MIN);
  return t * width;
}

function xToFreq(x: number, width: number): number {
  const t = Math.max(0, Math.min(1, x / Math.max(1, width)));
  return 10 ** (LOG_MIN + t * (LOG_MAX - LOG_MIN));
}

function dbToY(db: number, height: number): number {
  const norm = (Math.max(-74, Math.min(-4, db)) + 74) / 70;
  return height - norm * (height - 22) - 10;
}

function yToTransferDb(y: number, height: number): number {
  const norm = (height - 10 - y) / Math.max(1, height - 22);
  return (-74 + norm * 70 + 34) / 1.15;
}

function formatFreqLabel(hz: number): string {
  return hz >= 1000 ? `${(hz / 1000).toFixed(hz % 1000 === 0 ? 0 : 1)}k` : `${hz}`;
}

function formatTimecode(sec: number): string {
  const c = Math.max(0, sec);
  const m = Math.floor(c / 60);
  const s = Math.floor(c % 60);
  const h = Math.floor((c % 1) * 100);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(h).padStart(2, "0")}`;
}

function formatWszTimecode(sec: number): string {
  const c = Math.max(0, sec);
  const m = Math.floor(c / 60);
  const s = Math.floor(c % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function sampleFftAtFreq(fft: Float32Array, freq: number, sampleRate: number): number {
  const binHz = sampleRate / (fft.length * 2);
  const exact = freq / binHz;
  const i0 = Math.max(1, Math.min(fft.length - 2, Math.floor(exact)));
  if (freq > 1500) {
    const span = Math.min(8, Math.max(1, Math.floor(exact * 0.045)));
    let maxVal = -88;
    for (let k = Math.max(1, i0 - span); k <= Math.min(fft.length - 1, i0 + span); k++) {
      const v = fft[k] ?? -88;
      if (v > maxVal) maxVal = v;
    }
    return maxVal;
  }
  const frac = exact - i0;
  return (fft[i0] ?? -88) * (1 - frac) + (fft[i0 + 1] ?? -88) * frac;
}

function sampleStandbySpectrum(bands: Float32Array, freq: number): number {
  const t = Math.max(
    0,
    Math.min(
      1,
      (Math.log10(Math.max(MIN_FREQ, Math.min(MAX_FREQ, freq))) - LOG_MIN) / (LOG_MAX - LOG_MIN),
    ),
  );
  const pos = t * (bands.length - 1);
  const i0 = Math.floor(pos);
  const i1 = Math.min(bands.length - 1, i0 + 1);
  const frac = pos - i0;
  return (bands[i0] ?? -68) * (1 - frac) + (bands[i1] ?? -68) * frac;
}

/** Ensures fault pins never overlap horizontally even on narrow tablets or phones. */
function layoutNonOverlappingPins(
  pins: AudioFaultPin[],
  width: number,
): Array<{ pin: AudioFaultPin; leftPx: number }> {
  const minGap = width < 480 ? 86 : 98;
  const pad = 48;
  const sorted = [...pins]
    .map((pin) => ({ pin, leftPx: Math.max(pad, Math.min(width - pad, freqToX(pin.hz, width))) }))
    .sort((a, b) => a.leftPx - b.leftPx);

  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    if (prev && curr && curr.leftPx - prev.leftPx < minGap) {
      curr.leftPx = Math.min(width - pad, prev.leftPx + minGap);
    }
  }
  return sorted;
}

export const SpectrumDeck = React.memo(function SpectrumDeck({
  clipLabel,
  waveformPeaks,
  durationSec,
  isPlaying,
  rawBypass,
  compiledGraph,
  faultPins,
  patchMarkers,
  skin,
  wszSkin,
  onSeek,
  onUpdateOpenUIVar,
  onFixFault,
  onActiveStageChange,
}: SpectrumDeckProps) {
  const pal = wszSkin?.canvas ?? SKIN_BY_ID[skin].canvas;
  const hasWszDigits = Boolean(wszSkin && Object.keys(wszSkin.sprites.digits).length > 0);
  const posbarThumbUrl = wszSkin?.sprites.posbarThumbUrl;
  const waveformBarColor = wszSkin
    ? pal.scopeWave
    : pal.winampBars
      ? (pal.visBars?.[Math.min(8, (pal.visBars.length || 1) - 1)] ?? pal.postStroke)
      : !wszSkin && skin === "burn-the-chat"
        ? "#ffc531"
        : "#646d80";

  const waveformRef = useRef<HTMLDivElement>(null);
  const seekRef = useRef<HTMLDivElement>(null);
  const [waveformWidth, setWaveformWidth] = useState(128);
  useEffect(() => {
    const wave = waveformRef.current;
    if (!wave) return;
    const measure = () => setWaveformWidth(wave.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(wave);
    return () => observer.disconnect();
  }, []);
  const waveform = useMemo(
    () =>
      groupWaveformPeaks(
        waveformPeaks.length ? waveformPeaks : DEFAULT_WAVEFORM_PEAKS,
        waveformWidth,
      ),
    [waveformPeaks, waveformWidth],
  );
  const sampleRate = dspEngine.getSampleRate();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const playheadBarRef = useRef<HTMLDivElement | null>(null);
  const progressFillRef = useRef<HTMLDivElement | null>(null);
  const timecodeRef = useRef<HTMLSpanElement | null>(null);
  const winampPeaksRef = useRef<Float32Array>(new Float32Array(WINAMP_BANDS));
  const dotPatternRef = useRef<{
    ctx: CanvasRenderingContext2D | null;
    color: string;
    pattern: CanvasPattern | null;
  }>({ ctx: null, color: "", pattern: null });

  const [canvasDims, setCanvasDims] = useState({ w: 760, h: 160 });
  const [draggingHandleId, setDraggingHandleId] = useState<string | null>(null);
  const [hoveredHandleId, setHoveredHandleId] = useState<string | null>(null);
  const [timecodeText, setTimecodeText] = useState(
    () => `00:00 / ${formatWszTimecode(durationSec)}`,
  );
  const lastTimecodeTextRef = useRef(timecodeText);
  const lastMonoTimecodeRef = useRef("");

  // Precompute static log-frequency transfer curve only when graph / bypass / width changes (not 60×/sec!).
  const cachedCurves = useMemo(() => {
    const w = Math.max(180, canvasDims.w);
    const sampleFreqs = new Float32Array(SPECTRUM_SAMPLES + 1);
    const sampleTransferDb = new Float32Array(SPECTRUM_SAMPLES + 1);
    for (let i = 0; i <= SPECTRUM_SAMPLES; i++) {
      const freq = xToFreq((i / SPECTRUM_SAMPLES) * w, w);
      sampleFreqs[i] = freq;
      sampleTransferDb[i] = rawBypass
        ? 0
        : evaluateCompiledTransferCurveDb(freq, compiledGraph, sampleRate);
    }

    const gap = 2;
    const bw = Math.max(3, (w - 8 - (WINAMP_BANDS - 1) * gap) / WINAMP_BANDS);
    const bandFreqs = new Float32Array(WINAMP_BANDS);
    const bandTransferDb = new Float32Array(WINAMP_BANDS);
    for (let b = 0; b < WINAMP_BANDS; b++) {
      const bx = 4 + b * (bw + gap);
      const freq = xToFreq(bx + bw / 2, w);
      bandFreqs[b] = freq;
      bandTransferDb[b] = rawBypass
        ? 0
        : evaluateCompiledTransferCurveDb(freq, compiledGraph, sampleRate);
    }
    return { sampleFreqs, sampleTransferDb, bandFreqs, bandTransferDb };
  }, [compiledGraph, rawBypass, canvasDims.w, sampleRate]);

  useEffect(() => {
    const el = overlayRef.current;
    if (!el) return;
    const initialW = Math.round(el.clientWidth);
    const initialH = Math.round(el.clientHeight);
    if (initialW > 80 && initialH > 60) {
      setCanvasDims((prev) =>
        prev.w === initialW && prev.h === initialH ? prev : { w: initialW, h: initialH },
      );
    }
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r && r.width > 80 && r.height > 60) {
        const nextW = Math.round(r.width);
        const nextH = Math.round(r.height);
        setCanvasDims((prev) =>
          prev.w === nextW && prev.h === nextH ? prev : { w: nextW, h: nextH },
        );
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let rafId = 0;
    let cancelled = false;
    const activeWsz = wszSkin ?? null;
    const useBitmapDigits = Boolean(activeWsz && Object.keys(activeWsz.sprites.digits).length > 0);

    const drawFrame = (): boolean => {
      const tel = dspEngine.getTelemetry();
      const activePlay = isPlaying || tel.isPlaying;
      const pct = Math.max(0, Math.min(100, tel.progress * 100));
      const currentTime = Math.min(durationSec, Math.max(0, tel.currentTime)).toFixed(2);
      if (seekRef.current && seekRef.current.getAttribute("aria-valuenow") !== currentTime) {
        seekRef.current.setAttribute("aria-valuenow", currentTime);
        seekRef.current.setAttribute("aria-valuetext", formatTimecode(tel.currentTime));
      }
      if (playheadBarRef.current) playheadBarRef.current.style.left = `${pct}%`;
      if (progressFillRef.current) progressFillRef.current.style.width = `${pct}%`;
      if (useBitmapDigits) {
        const totalDur = tel.duration > 0 ? tel.duration : durationSec;
        const nextText = `${formatWszTimecode(tel.currentTime)} / ${formatWszTimecode(totalDur)}`;
        if (nextText !== lastTimecodeTextRef.current) {
          lastTimecodeTextRef.current = nextText;
          setTimecodeText(nextText);
        }
      } else if (timecodeRef.current) {
        const totalDur = tel.duration > 0 ? tel.duration : durationSec;
        const nextText = `${formatTimecode(tel.currentTime)} / ${formatTimecode(totalDur)}`;
        if (nextText !== lastMonoTimecodeRef.current) {
          lastMonoTimecodeRef.current = nextText;
          timecodeRef.current.textContent = nextText;
        }
      }

      let peaksStillSettling = false;
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const w = Math.max(180, canvasDims.w);
        const h = Math.max(100, canvasDims.h);
        const bwPx = Math.floor(w * dpr);
        const bhPx = Math.floor(h * dpr);

        if (canvas.width !== bwPx || canvas.height !== bhPx) {
          canvas.width = bwPx;
          canvas.height = bhPx;
        }

        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);

          const bg = ctx.createLinearGradient(0, 0, 0, h);
          bg.addColorStop(0, pal.bg);
          bg.addColorStop(1, pal.bgGradientBottom);
          ctx.fillStyle = bg;
          ctx.fillRect(0, 0, w, h);

          // Graticule lines
          ctx.lineWidth = 1;
          ctx.strokeStyle = pal.grid;
          for (const db of DB_LINES) {
            const y = Math.round(dbToY(db, h)) + 0.5;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
          }
          for (const hz of GRID_FREQS) {
            const x = Math.round(freqToX(hz, w)) + 0.5;
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, h);
            ctx.stroke();
          }

          // Vertical dashed lines at detected fault frequencies
          for (const pin of faultPins) {
            const mx = freqToX(pin.hz, w);
            ctx.strokeStyle =
              pin.severity === "warn" ? "rgba(239,68,68,0.28)" : "rgba(34,211,238,0.24)";
            ctx.setLineDash([2, 3]);
            ctx.beginPath();
            ctx.moveTo(mx, 24);
            ctx.lineTo(mx, h - 16);
            ctx.stroke();
            ctx.setLineDash([]);
          }

          const standby = dspEngine.getStandbySpectrumDb();
          const { sampleFreqs, sampleTransferDb, bandFreqs, bandTransferDb } = cachedCurves;

          const prePts: Array<[number, number]> = [];
          const postPts: Array<[number, number]> = [];
          const curvePts: Array<[number, number]> = [];

          for (let i = 0; i <= SPECTRUM_SAMPLES; i++) {
            const x = (i / SPECTRUM_SAMPLES) * w;
            const freq = sampleFreqs[i] ?? MIN_FREQ;
            const transferDb = sampleTransferDb[i] ?? 0;
            const preDb = tel.isPlaying
              ? sampleFftAtFreq(tel.preFft, freq, tel.sampleRate)
              : sampleStandbySpectrum(standby, freq);
            const postDb = tel.isPlaying
              ? sampleFftAtFreq(tel.postFft, freq, tel.sampleRate)
              : Math.max(-72, Math.min(-6, preDb + transferDb));

            prePts.push([x, dbToY(preDb, h)]);
            postPts.push([x, dbToY(postDb, h)]);
            curvePts.push([x, dbToY(-34 + transferDb * 1.15, h)]);
          }

          // Winamp iconic 36-band blocky analyzer bars (exact 16-stop viscolor.txt or classic fallback)
          if (pal.winampBars) {
            if (pal.visDots && pal.visDots.toLowerCase() !== pal.bg.toLowerCase()) {
              if (
                dotPatternRef.current.color !== pal.visDots ||
                dotPatternRef.current.ctx !== ctx
              ) {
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
              ctx.globalAlpha = 0.28;
              if (dotPatternRef.current.pattern) {
                ctx.fillStyle = dotPatternRef.current.pattern;
                ctx.fillRect(0, 0, w, h);
              } else {
                ctx.fillStyle = pal.visDots;
                for (let dy = 0; dy < h; dy += 4) {
                  for (let dx = 0; dx < w; dx += 6) {
                    ctx.fillRect(dx, dy, 2, 2);
                  }
                }
              }
              ctx.restore();
            }

            const gap = 2;
            const bw = Math.max(3, (w - 8 - (WINAMP_BANDS - 1) * gap) / WINAMP_BANDS);
            const peaks = winampPeaksRef.current;
            const usableH = h - 22;
            const visBars = pal.visBars;
            const hasVisBars = Boolean(visBars && visBars.length > 0);
            for (let b = 0; b < WINAMP_BANDS; b++) {
              const bx = 4 + b * (bw + gap);
              const freq = bandFreqs[b] ?? MIN_FREQ;
              const transferDb = bandTransferDb[b] ?? 0;
              const preDb = tel.isPlaying
                ? sampleFftAtFreq(tel.preFft, freq, tel.sampleRate)
                : sampleStandbySpectrum(standby, freq);
              const postDb = tel.isPlaying
                ? sampleFftAtFreq(tel.postFft, freq, tel.sampleRate)
                : Math.max(-72, Math.min(-6, preDb + transferDb));
              const norm = Math.max(0, Math.min(1, (postDb + 74) / 70));
              const prevPk = peaks[b] ?? 0;
              const nextPk = norm >= prevPk ? norm : Math.max(norm, prevPk - 0.012);
              if (!activePlay && nextPk > norm + 0.005) {
                peaksStillSettling = true;
              }
              peaks[b] = nextPk;

              const segStep = 4;
              const maxSegs = Math.max(4, Math.floor(usableH / segStep));
              const lit = Math.round(norm * maxSegs);
              for (let s = 0; s < lit; s++) {
                const frac = s / Math.max(1, maxSegs - 1);
                if (hasVisBars && visBars && !rawBypass) {
                  const barIdx = Math.min(visBars.length - 1, Math.floor(frac * visBars.length));
                  ctx.fillStyle = visBars[barIdx] ?? "#00ff41";
                } else {
                  ctx.fillStyle = rawBypass
                    ? pal.isWsz
                      ? pal.bypassCurveStroke
                      : "#ff3b30"
                    : frac > 0.78
                      ? "#ff3b30"
                      : frac > 0.52
                        ? "#ffde00"
                        : "#00ff41";
                }
                ctx.globalAlpha = pal.isWsz ? 1 : 0.72;
                ctx.fillRect(bx, h - 16 - (s + 1) * segStep, bw, segStep - 1.5);
              }
              ctx.globalAlpha = 1;
              const pkSeg = Math.min(maxSegs - 1, Math.round(nextPk * maxSegs));
              if (pkSeg > 0) {
                ctx.fillStyle = pal.visPeak ?? "#f8fafc";
                ctx.fillRect(bx, h - 16 - (pkSeg + 1) * segStep, bw, 2);
              }
            }
          } else {
            const firstPost = postPts[0];
            const lastPost = postPts[postPts.length - 1];
            if (firstPost && lastPost) {
              ctx.beginPath();
              ctx.moveTo(firstPost[0], h);
              for (const [x, y] of postPts) ctx.lineTo(x, y);
              ctx.lineTo(lastPost[0], h);
              ctx.closePath();
              const fill = ctx.createLinearGradient(0, 10, 0, h);
              if (!rawBypass && skin === "burn-the-chat" && !activeWsz) {
                fill.addColorStop(0, "rgba(255, 240, 106, 0.88)");
                fill.addColorStop(0.28, "rgba(255, 197, 49, 0.68)");
                fill.addColorStop(0.62, "rgba(255, 77, 28, 0.48)");
                fill.addColorStop(1, "rgba(226, 36, 27, 0.08)");
              } else {
                fill.addColorStop(0, rawBypass ? "rgba(239,68,68,0.22)" : pal.postFillTop);
                fill.addColorStop(1, pal.postFillBottom);
              }
              ctx.fillStyle = fill;
              ctx.fill();
            }
          }

          const strokePts = (pts: Array<[number, number]>) => {
            ctx.beginPath();
            for (let i = 0; i < pts.length; i++) {
              const pt = pts[i];
              if (!pt) continue;
              if (i === 0) ctx.moveTo(pt[0], pt[1]);
              else ctx.lineTo(pt[0], pt[1]);
            }
            ctx.stroke();
          };

          // Raw pre-FX dashed trace
          ctx.save();
          ctx.strokeStyle = pal.rawStroke;
          ctx.lineWidth = 1.25;
          ctx.setLineDash([2, 3]);
          strokePts(prePts);
          ctx.restore();

          // Filter transfer curve
          if (!rawBypass) {
            ctx.save();
            ctx.strokeStyle = pal.curveStroke;
            ctx.setLineDash([8, 3]);
            ctx.lineWidth = 1.7;
            ctx.shadowColor = pal.curveGlow;
            ctx.shadowBlur = 5;
            strokePts(curvePts);
            ctx.restore();
          }

          // Post-FX glow trace (subtle outline over bars on Winamp)
          ctx.save();
          ctx.strokeStyle = rawBypass ? pal.bypassCurveStroke : pal.postStroke;
          ctx.lineWidth = pal.winampBars ? 1.35 : 1.9;
          ctx.shadowColor = rawBypass ? pal.bypassCurveStroke : pal.postStroke;
          ctx.shadowBlur = 6;
          strokePts(postPts);
          ctx.restore();

          // Crisp readable axis labels with screen backdrop
          ctx.font = '600 9px "JetBrains Mono", monospace';
          ctx.textBaseline = "middle";
          for (const db of DB_LINES) {
            const y = Math.round(dbToY(db, h));
            if (y < 28 || y > h - 22) continue;
            const text = `${db}`;
            const pw = Math.ceil(ctx.measureText(text).width + 6);
            ctx.fillStyle = pal.bg;
            ctx.globalAlpha = 0.86;
            ctx.fillRect(4, y - 6, pw, 12);
            ctx.globalAlpha = 1;
            ctx.fillStyle = pal.gridText;
            ctx.fillText(text, 7, y + 0.5);
          }

          const visibleFreqs = w < 380 ? [60, 180, 1400, 6500] : GRID_FREQS;
          for (const hz of visibleFreqs) {
            const x = Math.round(freqToX(hz, w));
            const text = formatFreqLabel(hz);
            const pw = Math.ceil(ctx.measureText(text).width + 6);
            const px = Math.max(28, Math.min(w - pw - 4, Math.round(x - pw / 2)));
            ctx.fillStyle = pal.bg;
            ctx.globalAlpha = 0.86;
            ctx.fillRect(px, h - 15, pw, 12);
            ctx.globalAlpha = 1;
            ctx.fillStyle = pal.gridText;
            ctx.fillText(text, px + 3, h - 8.5);
          }

          ctx.restore();
        }
      }
      return activePlay || peaksStillSettling;
    };

    const loop = () => {
      if (cancelled) return;
      if (typeof document !== "undefined" && document.hidden) {
        if (isPlaying) rafId = requestAnimationFrame(loop);
        return;
      }
      if (drawFrame()) {
        rafId = requestAnimationFrame(loop);
      }
    };

    const unsubVisual = dspEngine.subscribeVisualUpdate(() => {
      if (!cancelled && !isPlaying) {
        drawFrame();
      }
    });

    const onVisChange = () => {
      if (!document.hidden && !cancelled) {
        if (isPlaying) {
          cancelAnimationFrame(rafId);
          rafId = requestAnimationFrame(loop);
        } else {
          drawFrame();
        }
      }
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisChange);
    }

    if (isPlaying) {
      rafId = requestAnimationFrame(loop);
    } else if (drawFrame()) {
      rafId = requestAnimationFrame(loop);
    }

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      unsubVisual();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisChange);
      }
    };
  }, [isPlaying, rawBypass, faultPins, skin, wszSkin, pal, canvasDims, durationSec, cachedCurves]);

  const placedPins = useMemo(
    () => layoutNonOverlappingPins(faultPins, canvasDims.w),
    [faultPins, canvasDims.w],
  );

  const placedHandles = useMemo(() => {
    if (rawBypass) return [];
    const placed: Array<{ handle: SpectrumEqHandle; x: number; y: number }> = [];
    for (const handle of compiledGraph.eqHandles) {
      const x = Math.max(26, Math.min(canvasDims.w - 26, freqToX(handle.freqHz, canvasDims.w)));
      const curveDb = handle.hasVerticalGain
        ? handle.gainDb
        : evaluateCompiledTransferCurveDb(handle.freqHz, compiledGraph, sampleRate);
      let y = Math.max(30, Math.min(canvasDims.h - 24, dbToY(-34 + curveDb * 1.15, canvasDims.h)));
      for (const prev of placed) {
        if (Math.abs(x - prev.x) < 46 && Math.abs(y - prev.y) < 20) {
          const up = prev.y - 22;
          const down = prev.y + 22;
          y = down <= canvasDims.h - 22 ? down : Math.max(30, up);
        }
      }
      placed.push({ handle, x, y });
    }
    return placed;
  }, [rawBypass, compiledGraph, canvasDims.w, canvasDims.h, sampleRate]);

  const startHandleDrag = (e: React.PointerEvent<HTMLButtonElement>, handle: SpectrumEqHandle) => {
    e.preventDefault();
    e.stopPropagation();
    const el = overlayRef.current;
    if (!el) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraggingHandleId(handle.id);
    onActiveStageChange(handle.stageId);

    const update = (clientX: number, clientY: number) => {
      const rect = el.getBoundingClientRect();
      const relX = Math.max(0, Math.min(rect.width, clientX - rect.left));
      const relY = Math.max(14, Math.min(rect.height - 18, clientY - rect.top));
      if (handle.freqVar) {
        const f = Math.min(handle.freqMax, Math.max(handle.freqMin, xToFreq(relX, rect.width)));
        onUpdateOpenUIVar(handle.freqVar, f);
      }
      if (handle.hasVerticalGain && handle.gainVar) {
        const g = Math.min(
          handle.gainMax,
          Math.max(handle.gainMin, yToTransferDb(relY, rect.height)),
        );
        onUpdateOpenUIVar(handle.gainVar, g);
      }
    };

    update(e.clientX, e.clientY);
    const onMove = (ev: PointerEvent) => update(ev.clientX, ev.clientY);
    const onUp = () => {
      setDraggingHandleId(null);
      onActiveStageChange(null);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  return (
    <div data-tour="spectrum" className="flex h-full min-h-0 flex-col gap-1.5 overflow-hidden">
      <div className="rack-screen relative flex min-h-[164px] flex-1 flex-col overflow-hidden border lg:min-h-0">
        <div
          className="flex h-[24px] shrink-0 items-center justify-between gap-2 border-b px-2.5"
          style={{
            backgroundColor: pal.bg,
            color: pal.gridText,
            borderColor: pal.grid,
          }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <WszBitmapText
              text="SPECTRUM"
              textSheetUrl={wszSkin?.sprites.textSheetUrl}
              textSheetWidth={wszSkin?.sprites.textSheetWidth}
              textSheetHeight={wszSkin?.sprites.textSheetHeight}
              scale={2}
              fallbackClassName="font-mono-tech whitespace-nowrap text-[9px] font-semibold tracking-[0.12em] uppercase"
            />
            <span
              className="font-mono-tech hidden truncate text-[10px] sm:inline"
              style={{ color: pal.gridText }}
            >
              {clipLabel}
            </span>
          </div>
          <div className="font-mono-tech flex shrink-0 items-center gap-2 whitespace-nowrap text-[10px]">
            <span className="flex items-center gap-1" style={{ color: pal.gridText }}>
              <span
                className="inline-block w-2 border-t border-dashed"
                style={{ borderColor: pal.rawStroke }}
              />
              RAW
            </span>
            <span
              className="flex items-center gap-1 font-semibold"
              style={{
                color: rawBypass ? (pal.isWsz ? pal.bypassCurveStroke : "#f87171") : pal.postStroke,
              }}
            >
              <span
                className="inline-block h-1.5 w-2 rounded-full"
                style={{
                  backgroundColor: rawBypass
                    ? pal.isWsz
                      ? pal.bypassCurveStroke
                      : "#ef4444"
                    : pal.postStroke,
                }}
              />
              {rawBypass ? "BYPASS" : "POST"}
            </span>
            {!rawBypass && (
              <span className="flex items-center gap-1" style={{ color: pal.curveStroke }}>
                <span
                  className="inline-block w-3 border-t border-dashed"
                  style={{ borderColor: pal.curveStroke }}
                />
                CURVE
              </span>
            )}
            {!isPlaying && (
              <span
                className="rounded border px-1 text-[9px] uppercase"
                style={{
                  borderColor: pal.grid,
                  backgroundColor: pal.bgGradientBottom,
                  color: pal.gridText,
                }}
              >
                READY
              </span>
            )}
          </div>
        </div>

        <div ref={overlayRef} className="relative min-h-0 w-full flex-1 overflow-hidden">
          <canvas
            ref={canvasRef}
            className="absolute inset-0 block h-full w-full"
            aria-label="Real-time dual-trace FFT spectrum analyzer"
          />

          {/* Non-overlapping clickable fault pins */}
          {placedPins.map(({ pin, leftPx }) => {
            const transfer = rawBypass
              ? 0
              : evaluateCompiledTransferCurveDb(pin.hz, compiledGraph, sampleRate);
            const ev = evaluateFaultPinStatus(pin, transfer, rawBypass);
            const pillCls =
              ev.status === "resolved"
                ? "border-emerald-500/45 bg-emerald-950/85 text-emerald-300"
                : ev.status === "worsened"
                  ? "border-amber-500/75 bg-amber-950/90 text-amber-200"
                  : "border-red-500/70 bg-red-950/90 text-red-200 shadow-[0_0_10px_rgba(239,68,68,0.35)] hover:scale-105";
            return (
              <button
                key={pin.id}
                type="button"
                onClick={() => onFixFault(pin)}
                title={`Click to splice surgical OpenUI fix for ${pin.label}`}
                style={{ left: `${leftPx}px` }}
                className={`font-mono-tech absolute top-1.5 z-20 flex -translate-x-1/2 cursor-pointer items-center gap-1 rounded-full border px-2 py-[1.5px] text-[8px] font-semibold tracking-wider whitespace-nowrap uppercase transition-all ${pillCls}`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    ev.status === "resolved"
                      ? "bg-emerald-400"
                      : ev.status === "worsened"
                        ? "bg-amber-400"
                        : "animate-led-pulse bg-red-400"
                  }`}
                />
                {ev.status === "resolved"
                  ? `✓ ${pin.shortLabel}`
                  : ev.status === "worsened"
                    ? `⚠ ${pin.shortLabel}`
                    : `⚡ ${pin.shortLabel}`}
              </button>
            );
          })}

          {/* Touch-safe draggable EQ handles with anti-overlap stagger on narrow viewports */}
          {placedHandles.map(({ handle, x, y }) => {
            const tokens = ACCENT_TOKENS[handle.accent] ?? ACCENT_TOKENS.emerald;
            const active = draggingHandleId === handle.id || hoveredHandleId === handle.id;

            return (
              <button
                key={handle.id}
                type="button"
                onPointerDown={(e) => startHandleDrag(e, handle)}
                onPointerEnter={() => {
                  setHoveredHandleId(handle.id);
                  onActiveStageChange(handle.stageId);
                }}
                onPointerLeave={() => {
                  setHoveredHandleId((prev) => (prev === handle.id ? null : prev));
                  if (!draggingHandleId) onActiveStageChange(null);
                }}
                style={{
                  left: `${x}px`,
                  top: `${y}px`,
                  borderColor: handle.bypassed ? "#5e636e" : tokens.hex,
                  boxShadow: handle.bypassed
                    ? "none"
                    : active
                      ? `0 0 12px ${tokens.hex}`
                      : `0 0 6px ${tokens.glow}`,
                }}
                aria-label={`Drag ${handle.stageName} ${handle.label}`}
                className={`font-mono-tech absolute z-30 flex h-[18px] -translate-x-1/2 -translate-y-1/2 touch-none items-center gap-1 rounded-full border-[1.5px] bg-[#111214]/92 px-1.5 text-[8px] font-bold tracking-wider text-[#f4f1ea] uppercase ${
                  handle.freqVar && handle.hasVerticalGain
                    ? "cursor-move"
                    : handle.freqVar
                      ? "cursor-ew-resize"
                      : "cursor-ns-resize"
                } ${handle.bypassed ? "opacity-45" : ""}`}
              >
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: handle.bypassed ? "#686e7b" : tokens.hex }}
                />
                <span>{handle.label}</span>
                {active && (
                  <span className="font-mono-tech pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 rounded border border-white/15 bg-[#111318]/95 px-1.5 py-[1px] text-[8px] whitespace-nowrap text-[#f4f1ea]">
                    {handle.freqHz >= 1000
                      ? `${(handle.freqHz / 1000).toFixed(2)}kHz`
                      : `${Math.round(handle.freqHz)}Hz`}
                    {handle.hasVerticalGain
                      ? ` ${handle.gainDb >= 0 ? "+" : ""}${handle.gainDb.toFixed(1)}dB`
                      : ""}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Seekable Waveform Bar (34px) */}
      <div className="rack-well flex h-[34px] shrink-0 items-center gap-2 border px-2">
        <div
          ref={seekRef}
          role="slider"
          aria-label="Audio playhead scrubber"
          aria-valuemin={0}
          aria-valuemax={Math.round(durationSec * 100) / 100}
          aria-valuenow={0}
          tabIndex={0}
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const norm = Math.max(
              0,
              Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)),
            );
            onSeek(norm * durationSec);
          }}
          onKeyDown={(e) => {
            const now = dspEngine.getCurrentTime();
            if (e.key === "Home" || e.key === "End") {
              e.preventDefault();
              onSeek(e.key === "Home" ? 0 : durationSec);
            } else if (e.key === "ArrowRight") {
              e.preventDefault();
              onSeek(Math.min(durationSec, now + 0.5));
            } else if (e.key === "ArrowLeft") {
              e.preventDefault();
              onSeek(Math.max(0, now - 0.5));
            }
          }}
          className="rack-screen relative flex h-[22px] flex-1 cursor-pointer items-center overflow-hidden px-1"
          title="Click anywhere to seek"
        >
          <div
            ref={progressFillRef}
            className="pointer-events-none absolute inset-y-0 left-0"
            style={{
              width: "0%",
              backgroundColor: pal.postFillTop,
              opacity: 0.45,
            }}
          />
          <div ref={waveformRef} className="relative z-10 flex h-full w-full items-center gap-px">
            {waveform.map((peak, idx) => (
              <div
                key={WAVEFORM_BAR_IDS[idx]}
                className="flex-1 rounded-full"
                style={{
                  height: `${Math.max(12, Math.round(peak * 90))}%`,
                  opacity: wszSkin ? 1 : 0.5 + peak * 0.45,
                  backgroundColor: waveformBarColor,
                }}
              />
            ))}
          </div>
          {patchMarkers.map((m) => (
            <div
              key={`${m.index}-${m.pct}`}
              className="pointer-events-none absolute inset-y-0 z-20 -translate-x-1/2"
              style={{ left: `${m.pct}%` }}
            >
              <div className="h-full w-[1.5px] bg-emerald-400/80" />
              <span className="font-mono-tech absolute top-0 left-1/2 -translate-x-1/2 rounded bg-emerald-500 px-1 text-[7px] font-bold text-[#0c0e11]">
                P{m.index}
              </span>
            </div>
          ))}
          <div
            ref={playheadBarRef}
            className="pointer-events-none absolute inset-y-0 z-30 w-[2px] -translate-x-1/2"
            style={{ left: "0%", backgroundColor: pal.postStroke }}
          >
            {posbarThumbUrl && (
              <img
                src={posbarThumbUrl}
                alt=""
                aria-hidden="true"
                draggable={false}
                className="wsz-pixel pointer-events-none absolute top-1/2 left-1/2 h-[14px] w-auto max-w-none -translate-x-1/2 -translate-y-1/2 drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)]"
              />
            )}
          </div>
        </div>
        {hasWszDigits && wszSkin ? (
          <div
            className="rack-screen flex h-[22px] shrink-0 items-center border px-1.5"
            style={{
              backgroundColor: pal.bg,
              color: pal.postStroke,
              borderColor: pal.grid,
            }}
          >
            <WszTimecode
              text={timecodeText}
              digits={wszSkin.sprites.digits}
              scale={1}
              fallbackClassName="font-mono-tech hw-text-primary shrink-0 text-[10px] font-semibold"
            />
          </div>
        ) : (
          <span
            ref={timecodeRef}
            className="font-mono-tech hw-text-primary shrink-0 text-[10px] font-semibold"
          >
            00:00.00 / {formatTimecode(durationSec)}
          </span>
        )}
      </div>
    </div>
  );
});
