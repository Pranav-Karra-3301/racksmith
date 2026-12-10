import React, { useEffect, useRef, useState } from "react";
import type { DemoClipMeta } from "../audio/demoClips";
import { dspEngine } from "../audio/dspEngine";
import { evaluateFaultPinStatus, type AudioFaultPin } from "../audio/faultAnalyzer";
import {
  evaluateCompiledTransferCurveDb,
  type CompiledGraphSpec,
  type SpectrumEqHandle,
} from "../audio/graphCompiler";
import { ACCENT_TOKENS } from "../lib/rack-context";

interface SpectrumDeckProps {
  clipMeta: DemoClipMeta | null;
  clipLabel: string;
  waveformPeaks: number[];
  durationSec: number;
  isPlaying: boolean;
  rawBypass: boolean;
  inspectorOpen: boolean;
  compiledGraph: CompiledGraphSpec;
  faultPins: AudioFaultPin[];
  patchMarkers: Array<{ pct: number; index: number }>;
  onSeek: (timeSec: number) => void;
  onUpdateOpenUIVar: (varName: string, value: number) => void;
  onFixFault: (pin: AudioFaultPin) => void;
  onActiveStageChange: (stageId: string | null) => void;
}

const MIN_FREQ = 35;
const MAX_FREQ = 16000;
const GRID_FREQS = [60, 180, 500, 1400, 3500, 6500, 12000];
const DB_LINES = [-12, -24, -36, -48, -60];

function freqToX(freq: number, width: number): number {
  const logMin = Math.log10(MIN_FREQ);
  const logMax = Math.log10(MAX_FREQ);
  const t =
    (Math.log10(Math.max(MIN_FREQ, Math.min(MAX_FREQ, freq))) - logMin) / (logMax - logMin);
  return t * width;
}

function xToFreq(x: number, width: number): number {
  const logMin = Math.log10(MIN_FREQ);
  const logMax = Math.log10(MAX_FREQ);
  const t = Math.max(0, Math.min(1, x / Math.max(1, width)));
  return Math.pow(10, logMin + t * (logMax - logMin));
}

function dbToY(db: number, height: number): number {
  const minDb = -74;
  const maxDb = -4;
  const norm = (Math.max(minDb, Math.min(maxDb, db)) - minDb) / (maxDb - minDb);
  return height - norm * (height - 24) - 10;
}

function yToTransferDb(y: number, height: number): number {
  const minDb = -74;
  const maxDb = -4;
  const norm = (height - 10 - y) / Math.max(1, height - 24);
  const canvasDb = minDb + norm * (maxDb - minDb);
  return (canvasDb + 34) / 1.15;
}

function formatFreqLabel(hz: number): string {
  return hz >= 1000 ? `${(hz / 1000).toFixed(hz % 1000 === 0 ? 0 : 1)}k` : `${hz}`;
}

function formatReadoutHz(hz: number): string {
  return hz >= 1000 ? `${(hz / 1000).toFixed(2)}kHz` : `${Math.round(hz)}Hz`;
}

function formatTimecode(sec: number): string {
  const clamped = Math.max(0, sec);
  const mins = Math.floor(clamped / 60);
  const secs = Math.floor(clamped % 60);
  const hundredths = Math.floor((clamped % 1) * 100);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(hundredths).padStart(2, "0")}`;
}

function drawRoundedPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r = 3,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Full-spectrum resting contour (35Hz..16kHz) shown before pressing Play so the
 * entire analyzer — including upper harmonic air up to 14kHz — reads vibrantly.
 */
function restingRawSpectrumDb(freq: number, clipId: string | undefined): number {
  const baseTilt = -27 - 3.6 * Math.log2(Math.max(40, freq) / 260);
  let db = baseTilt;

  if (clipId === "podcast-mic" || !clipId) {
    const hum60 = 25 * Math.exp(-Math.pow(Math.log2(freq / 60) / 0.14, 2));
    const hum120 = 11 * Math.exp(-Math.pow(Math.log2(freq / 120) / 0.16, 2));
    const mud180 = 14 * Math.exp(-Math.pow(Math.log2(freq / 180) / 0.4, 2));
    const formants = 10 * Math.exp(-Math.pow(Math.log2(freq / 1250) / 0.9, 2));
    const sib = 15 * Math.exp(-Math.pow(Math.log2(freq / 6500) / 0.34, 2));
    const vocalAir = 11 * Math.exp(-Math.pow(Math.log2(freq / 10500) / 0.6, 2));
    db += hum60 + hum120 + mud180 + formants + sib + vocalAir;
  } else if (clipId === "bedroom-acoustic") {
    if (freq < 240) db -= 13 * Math.min(1, Math.log2(240 / Math.max(35, freq)));
    const chords = 11 * Math.exp(-Math.pow(Math.log2(freq / 540) / 0.9, 2));
    const brittle = 16 * Math.exp(-Math.pow(Math.log2(freq / 3400) / 0.36, 2));
    const pickAir = 12 * Math.exp(-Math.pow(Math.log2(freq / 9200) / 0.65, 2));
    db += chords + brittle + pickAir;
  } else {
    const sub = 12 * Math.exp(-Math.pow(Math.log2(freq / 85) / 0.35, 2));
    const saw = 11 * Math.exp(-Math.pow(Math.log2(freq / 950) / 1.1, 2));
    const bite = 15 * Math.exp(-Math.pow(Math.log2(freq / 4800) / 0.4, 2));
    const hatShimmer = 13 * Math.exp(-Math.pow(Math.log2(freq / 10800) / 0.55, 2));
    db += sub + saw + bite + hatShimmer;
  }

  return Math.max(-70, Math.min(-8, db));
}

function sampleFftAtFreq(fft: Float32Array, freq: number, sampleRate: number): number {
  const binHz = sampleRate / (fft.length * 2);
  const exactBin = freq / binHz;
  const i0 = Math.max(1, Math.min(fft.length - 2, Math.floor(exactBin)));
  const frac = exactBin - i0;
  if (freq > 1500) {
    const span = Math.min(8, Math.max(1, Math.floor(exactBin * 0.045)));
    let maxVal = -88;
    for (let k = Math.max(1, i0 - span); k <= Math.min(fft.length - 1, i0 + span); k++) {
      if (fft[k] > maxVal) maxVal = fft[k];
    }
    return maxVal;
  }
  return fft[i0] * (1 - frac) + fft[i0 + 1] * frac;
}

export function SpectrumDeck({
  clipMeta,
  clipLabel,
  waveformPeaks,
  durationSec,
  isPlaying,
  rawBypass,
  inspectorOpen,
  compiledGraph,
  faultPins,
  patchMarkers,
  onSeek,
  onUpdateOpenUIVar,
  onFixFault,
  onActiveStageChange,
}: SpectrumDeckProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const playheadBarRef = useRef<HTMLDivElement | null>(null);
  const progressFillRef = useRef<HTMLDivElement | null>(null);
  const timecodeRef = useRef<HTMLSpanElement | null>(null);

  const [canvasDims, setCanvasDims] = useState<{ w: number; h: number }>({ w: 860, h: 198 });
  const [draggingHandleId, setDraggingHandleId] = useState<string | null>(null);
  const [hoveredHandleId, setHoveredHandleId] = useState<string | null>(null);

  const graphRef = useRef(compiledGraph);
  graphRef.current = compiledGraph;
  const clipMetaRef = useRef(clipMeta);
  clipMetaRef.current = clipMeta;
  const rawBypassRef = useRef(rawBypass);
  rawBypassRef.current = rawBypass;
  const faultPinsRef = useRef(faultPins);
  faultPinsRef.current = faultPins;

  // Keep SVG overlay coordinates synchronized with canvas width/height
  useEffect(() => {
    const el = overlayRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 100 && rect.height > 60) {
        setCanvasDims({ w: Math.round(rect.width), h: Math.round(rect.height) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let rafId = 0;

    const draw = () => {
      const tel = dspEngine.getTelemetry();

      // Update lightweight DOM playhead scrubber without React re-renders
      const pct = Math.max(0, Math.min(100, tel.progress * 100));
      if (playheadBarRef.current) {
        playheadBarRef.current.style.left = `${pct}%`;
      }
      if (progressFillRef.current) {
        progressFillRef.current.style.width = `${pct}%`;
      }
      if (timecodeRef.current) {
        timecodeRef.current.textContent = `${formatTimecode(tel.currentTime)} / ${formatTimecode(tel.duration)}`;
      }

      const canvas = canvasRef.current;
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const w = Math.max(240, Math.floor(rect.width));
        const h = Math.max(120, Math.floor(rect.height));

        if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
          canvas.width = Math.floor(w * dpr);
          canvas.height = Math.floor(h * dpr);
        }

        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);

          // Matte recessed oscilloscope background
          const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
          bgGrad.addColorStop(0, "#0f1115");
          bgGrad.addColorStop(1, "#14171d");
          ctx.fillStyle = bgGrad;
          ctx.fillRect(0, 0, w, h);

          // 0a. Horizontal dB graticule LINES (labels drawn AFTER curves with dark backdrop pills!)
          ctx.lineWidth = 1;
          for (const db of DB_LINES) {
            const y = Math.round(dbToY(db, h)) + 0.5;
            ctx.strokeStyle = "rgba(255, 255, 255, 0.048)";
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
          }

          // 0b. Vertical log-frequency grid LINES
          for (const hz of GRID_FREQS) {
            const x = Math.round(freqToX(hz, w)) + 0.5;
            ctx.strokeStyle = "rgba(255, 255, 255, 0.052)";
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, h);
            ctx.stroke();
          }

          // 0c. Subtle vertical dashed guidelines for detected fault frequencies
          const pins = faultPinsRef.current;
          for (const pin of pins) {
            const mx = freqToX(pin.hz, w);
            ctx.strokeStyle =
              pin.severity === "warn"
                ? "rgba(239, 68, 68, 0.24)"
                : "rgba(34, 211, 238, 0.2)";
            ctx.setLineDash([2, 3]);
            ctx.beginPath();
            ctx.moveTo(mx, 26);
            ctx.lineTo(mx, h - 18);
            ctx.stroke();
            ctx.setLineDash([]);
          }

          const samples = 152;
          const activeGraph = graphRef.current;
          const bypassed = rawBypassRef.current;
          const clipId = clipMetaRef.current?.id;

          const prePts: Array<[number, number]> = [];
          const postPts: Array<[number, number]> = [];
          const curvePts: Array<[number, number]> = [];

          for (let i = 0; i <= samples; i++) {
            const x = (i / samples) * w;
            const freq = xToFreq(x, w);
            const transferDb = bypassed ? 0 : evaluateCompiledTransferCurveDb(freq, activeGraph);

            let preDb: number;
            let postDb: number;
            if (tel.isPlaying) {
              preDb = sampleFftAtFreq(tel.preFft, freq, tel.sampleRate);
              postDb = sampleFftAtFreq(tel.postFft, freq, tel.sampleRate);
            } else {
              preDb = restingRawSpectrumDb(freq, clipId);
              postDb = Math.max(-72, Math.min(-6, preDb + transferDb));
            }

            prePts.push([x, dbToY(preDb, h)]);
            postPts.push([x, dbToY(postDb, h)]);
            curvePts.push([x, dbToY(-34 + transferDb * 1.15, h)]);
          }

          // 1. Processed Post-FX Filled Glow Trace
          ctx.beginPath();
          ctx.moveTo(postPts[0][0], h);
          for (const [x, y] of postPts) {
            ctx.lineTo(x, y);
          }
          ctx.lineTo(postPts[postPts.length - 1][0], h);
          ctx.closePath();

          const fillGrad = ctx.createLinearGradient(0, 10, 0, h);
          if (bypassed) {
            fillGrad.addColorStop(0, "rgba(239, 68, 68, 0.24)");
            fillGrad.addColorStop(1, "rgba(239, 68, 68, 0.01)");
          } else {
            fillGrad.addColorStop(0, "rgba(245, 158, 11, 0.34)");
            fillGrad.addColorStop(0.7, "rgba(245, 158, 11, 0.08)");
            fillGrad.addColorStop(1, "rgba(245, 158, 11, 0.0)");
          }
          ctx.fillStyle = fillGrad;
          ctx.fill();

          // 2. Raw Pre-FX Dashed Gray Trace
          ctx.save();
          ctx.strokeStyle = "rgba(182, 188, 200, 0.52)";
          ctx.lineWidth = 1.3;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          prePts.forEach(([x, y], idx) => {
            if (idx === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          });
          ctx.stroke();
          ctx.restore();

          // 3. Compiled Dynamic DSP Transfer Contour (precision emerald wire)
          if (!bypassed) {
            ctx.save();
            ctx.strokeStyle = "rgba(16, 185, 129, 0.78)";
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            curvePts.forEach(([x, y], idx) => {
              if (idx === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            });
            ctx.stroke();
            ctx.restore();
          }

          // 4. Processed Post-FX Glowing Signal Trace
          ctx.save();
          ctx.strokeStyle = bypassed ? "#ef4444" : "#f59e0b";
          ctx.lineWidth = 2.0;
          ctx.shadowColor = bypassed
            ? "rgba(239, 68, 68, 0.6)"
            : "rgba(245, 158, 11, 0.75)";
          ctx.shadowBlur = 7;
          ctx.beginPath();
          postPts.forEach(([x, y], idx) => {
            if (idx === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          });
          ctx.stroke();
          ctx.restore();

          // 5. Axis Labels rendered ON TOP with dark backdrop pills (rgba(17,18,20,0.85))
          //    so FFT curves NEVER overprint or obscure -12, -24, 60, 180, or 12k!
          ctx.font = '600 9px "JetBrains Mono", monospace';
          ctx.textBaseline = "middle";

          for (const db of DB_LINES) {
            const y = Math.round(dbToY(db, h));
            const text = `${db}`;
            const tw = ctx.measureText(text).width;
            const pillW = Math.ceil(tw + 7);
            const pillH = 13;
            const px = 4;
            const py = Math.max(24, Math.min(h - pillH - 18, y - pillH / 2));

            ctx.fillStyle = "rgba(17, 18, 20, 0.85)";
            drawRoundedPill(ctx, px, py, pillW, pillH, 3);
            ctx.fill();

            ctx.fillStyle = "rgba(202, 198, 190, 0.86)";
            ctx.fillText(text, px + 3.5, py + pillH / 2 + 0.5);
          }

          for (const hz of GRID_FREQS) {
            const x = Math.round(freqToX(hz, w));
            const text = formatFreqLabel(hz);
            const tw = ctx.measureText(text).width;
            const pillW = Math.ceil(tw + 8);
            const pillH = 13;
            const px = Math.max(30, Math.min(w - pillW - 4, Math.round(x - pillW / 2)));
            const py = h - pillH - 3;

            ctx.fillStyle = "rgba(17, 18, 20, 0.85)";
            drawRoundedPill(ctx, px, py, pillW, pillH, 3);
            ctx.fill();

            ctx.fillStyle = "rgba(210, 206, 198, 0.92)";
            ctx.fillText(text, px + 4, py + pillH / 2 + 0.5);
          }

          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const handleWaveformClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const norm = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    onSeek(norm * durationSec);
  };

  // Dragging an interactive EQ handle on the spectrum updates OpenUI $variables two-way!
  const startHandleDrag = (e: React.PointerEvent<HTMLButtonElement>, handle: SpectrumEqHandle) => {
    e.preventDefault();
    e.stopPropagation();
    const el = overlayRef.current;
    if (!el) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    setDraggingHandleId(handle.id);
    onActiveStageChange(handle.stageId);

    const updateFromClient = (clientX: number, clientY: number) => {
      const rect = el.getBoundingClientRect();
      const relX = Math.max(0, Math.min(rect.width, clientX - rect.left));
      const relY = Math.max(14, Math.min(rect.height - 20, clientY - rect.top));

      if (handle.freqVar) {
        const rawFreq = xToFreq(relX, rect.width);
        const clampedFreq = Math.min(handle.freqMax, Math.max(handle.freqMin, rawFreq));
        onUpdateOpenUIVar(handle.freqVar, clampedFreq);
      }

      if (handle.hasVerticalGain && handle.gainVar) {
        const rawGain = yToTransferDb(relY, rect.height);
        const clampedGain = Math.min(handle.gainMax, Math.max(handle.gainMin, rawGain));
        onUpdateOpenUIVar(handle.gainVar, clampedGain);
      }
    };

    updateFromClient(e.clientX, e.clientY);

    const onMove = (ev: PointerEvent) => {
      updateFromClient(ev.clientX, ev.clientY);
    };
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
      {/* Spectrum Analyzer Bezel (~228px total -> ~202px FFT canvas!) */}
      <div className="rack-well relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-[#2b303a]">
        {/* Crisp single-line header bar (never wraps even when Inspector is open!) */}
        <div className="flex h-[24px] shrink-0 items-center justify-between gap-2 border-b border-white/[0.05] bg-[#13151a] px-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="font-mono-tech whitespace-nowrap text-[9.5px] font-semibold tracking-[0.12em] text-[#b4b0a8] uppercase">
              DUAL-TRACE FFT
            </span>
            {!inspectorOpen && (
              <span className="font-mono-tech hidden truncate text-[9px] text-[#7c808b] xl:inline">
                {clipLabel}
              </span>
            )}
          </div>

          <div className="font-mono-tech flex shrink-0 items-center gap-2.5 whitespace-nowrap text-[9px]">
            <span className="flex items-center gap-1 text-[#9ca2ae]">
              <span className="inline-block w-2.5 border-t border-dashed border-[#9ca2ae]" />
              RAW
            </span>
            <span
              className={`flex items-center gap-1 font-semibold ${
                rawBypass ? "text-red-400" : "text-amber-400"
              }`}
            >
              <span
                className={`inline-block h-1.5 w-2.5 rounded-full ${
                  rawBypass ? "bg-red-500" : "bg-amber-400"
                }`}
              />
              {rawBypass ? "BYPASS" : "POST"}
            </span>
            {!rawBypass && (
              <span className="hidden items-center gap-1 text-emerald-400/90 sm:flex">
                <span className="inline-block w-2.5 border-t border-emerald-400" />
                CURVE
              </span>
            )}
            {!isPlaying && (
              <span className="rounded border border-white/10 bg-[#1b1e26] px-1.5 py-[1px] text-[8px] font-semibold tracking-wider text-[#9d9a92] uppercase">
                STANDBY
              </span>
            )}
          </div>
        </div>

        {/* Canvas + Labeled Interactive EQ Handles + Direction-Aware Clickable Fault Pins */}
        <div ref={overlayRef} className="relative min-h-0 flex-1 w-full overflow-hidden">
          <canvas
            ref={canvasRef}
            className="absolute inset-0 block h-full w-full"
            aria-label="Real-time dual-trace FFT spectrum analyzer with draggable EQ handles"
          />

          {/* Clickable Direction-Aware Auto-Detected Fault Pins */}
          {faultPins.map((pin) => {
            const x = freqToX(pin.hz, canvasDims.w);
            const clampedLeft = Math.max(54, Math.min(canvasDims.w - 58, x));
            const transferAtPin = rawBypass
              ? 0
              : evaluateCompiledTransferCurveDb(pin.hz, compiledGraph);
            const evalResult = evaluateFaultPinStatus(pin, transferAtPin, rawBypass);

            const pillClasses =
              evalResult.status === "resolved"
                ? "border-emerald-500/45 bg-emerald-950/85 text-emerald-300 hover:border-emerald-400"
                : evalResult.status === "worsened"
                  ? "border-amber-500/75 bg-amber-950/90 text-amber-200 shadow-[0_0_12px_rgba(245,158,11,0.35)] hover:scale-105 hover:border-amber-400"
                  : "border-red-500/70 bg-red-950/90 text-red-200 shadow-[0_0_12px_rgba(239,68,68,0.4)] hover:scale-105 hover:border-red-400 hover:bg-red-900/95";

            const dotClasses =
              evalResult.status === "resolved"
                ? "bg-emerald-400"
                : evalResult.status === "worsened"
                  ? "animate-led-pulse bg-amber-400"
                  : "animate-led-pulse bg-red-400";

            const titleText =
              evalResult.status === "resolved"
                ? `${pin.label} resolved (${transferAtPin >= 0 ? "+" : ""}${transferAtPin.toFixed(1)} dB) · Click to splice extra surgical stage`
                : evalResult.status === "worsened"
                  ? `${pin.label} is moving the wrong way (${transferAtPin >= 0 ? "+" : ""}${transferAtPin.toFixed(1)} dB) · Click to splice corrective OpenUI fix`
                  : `Click to splice surgical OpenUI fix for ${pin.label} mid-playback`;

            return (
              <button
                key={pin.id}
                type="button"
                onClick={() => onFixFault(pin)}
                title={titleText}
                style={{ left: `${clampedLeft}px` }}
                className={`font-mono-tech absolute top-1.5 z-20 flex -translate-x-1/2 cursor-pointer items-center gap-1 rounded-full border px-2 py-[2px] text-[8.5px] font-semibold tracking-wider whitespace-nowrap uppercase transition-all ${pillClasses}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${dotClasses}`} />
                {evalResult.status === "resolved"
                  ? `✓ ${pin.shortLabel}`
                  : evalResult.status === "worsened"
                    ? `⚠ ${pin.shortLabel}`
                    : `⚡ ${pin.shortLabel}`}
              </button>
            );
          })}

          {/* Labeled Interactive Draggable EQ Nodes (two-way bound to OpenUI $variables & hardware Knobs!) */}
          {!rawBypass &&
            compiledGraph.eqHandles.map((handle) => {
              const x = Math.max(30, Math.min(canvasDims.w - 30, freqToX(handle.freqHz, canvasDims.w)));
              const curveDb = handle.hasVerticalGain
                ? handle.gainDb
                : evaluateCompiledTransferCurveDb(handle.freqHz, compiledGraph);
              const y = Math.max(
                34,
                Math.min(canvasDims.h - 28, dbToY(-34 + curveDb * 1.15, canvasDims.h)),
              );
              const tokens = ACCENT_TOKENS[handle.accent] ?? ACCENT_TOKENS.emerald;
              const isActive = draggingHandleId === handle.id || hoveredHandleId === handle.id;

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
                      : isActive
                        ? `0 0 14px ${tokens.hex}, 0 0 0 2px rgba(255,255,255,0.18)`
                        : `0 0 8px ${tokens.glow}`,
                  }}
                  aria-label={`Drag ${handle.stageName} ${handle.label} node (${formatReadoutHz(handle.freqHz)})`}
                  title={`Drag directly on spectrum to adjust ${handle.stageName} (${handle.freqVar ?? handle.gainVar ?? ""}) — turns hardware Knob live!`}
                  className={`font-mono-tech absolute z-30 flex h-[19px] -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded-full border-[1.5px] bg-[#111214]/92 px-1.5 text-[8.5px] font-bold tracking-wider text-[#f4f1ea] uppercase transition-transform ${
                    handle.freqVar && handle.hasVerticalGain
                      ? "cursor-move"
                      : handle.freqVar
                        ? "cursor-ew-resize"
                        : "cursor-ns-resize"
                  } ${isActive ? "scale-110" : "hover:scale-105"} ${
                    handle.bypassed ? "opacity-45" : "opacity-100"
                  }`}
                >
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: handle.bypassed ? "#686e7b" : tokens.hex }}
                  />
                  <span className="leading-none">{handle.label}</span>

                  {/* Crisp floating precision readout badge on hover or active drag */}
                  {isActive && (
                    <span className="font-mono-tech pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 rounded border border-white/15 bg-[#111318]/95 px-1.5 py-[1px] text-[8.5px] font-semibold whitespace-nowrap text-[#f4f1ea] shadow-lg">
                      {handle.label} · {formatReadoutHz(handle.freqHz)}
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

      {/* Continuous Loop Waveform Scrubber with Organic Per-Window RMS Bars & Live Patch Markers (42px) */}
      <div className="rack-well flex h-[42px] shrink-0 items-center gap-2.5 rounded-lg border border-[#2a2e38] px-2.5">
        <div
          role="slider"
          aria-label="Audio loop playhead scrubber"
          aria-valuemin={0}
          aria-valuemax={Math.round(durationSec * 100) / 100}
          aria-valuenow={0}
          tabIndex={0}
          onClick={handleWaveformClick}
          className="relative flex h-[28px] flex-1 cursor-pointer items-center overflow-hidden rounded bg-[#0d0f13] px-1"
          title="Click anywhere on waveform to seek without stopping playback"
        >
          {/* Elapsed amber tint */}
          <div
            ref={progressFillRef}
            className="pointer-events-none absolute inset-y-0 left-0 bg-amber-500/[0.11]"
            style={{ width: "0%" }}
          />

          {/* Organic RMS Waveform bars */}
          <div className="relative z-10 flex h-full w-full items-center gap-[1.5px]">
            {(waveformPeaks.length > 0 ? waveformPeaks : Array.from({ length: 120 }, () => 0.28)).map(
              (peak, idx) => (
                <div
                  key={idx}
                  className="flex-1 rounded-full bg-[#525968]"
                  style={{
                    height: `${Math.max(10, Math.round(peak * 90))}%`,
                    opacity: 0.48 + peak * 0.45,
                  }}
                />
              ),
            )}
          </div>

          {/* Mid-loop Edit Mode Patch Markers proving seamless continuous playhead */}
          {patchMarkers.map((m) => (
            <div
              key={`${m.index}-${m.pct}`}
              title={`Live Edit Patch #${m.index} crossfaded here seamlessly`}
              className="pointer-events-none absolute inset-y-0 z-20 -translate-x-1/2"
              style={{ left: `${m.pct}%` }}
            >
              <div className="h-full w-[1.5px] bg-emerald-400/80 shadow-[0_0_8px_rgba(16,185,129,0.9)]" />
              <span className="font-mono-tech absolute top-0 left-1/2 -translate-x-1/2 rounded bg-emerald-500 px-1 text-[7px] font-bold leading-tight text-[#0c0e11]">
                P{m.index}
              </span>
            </div>
          ))}

          {/* Moving playhead needle */}
          <div
            ref={playheadBarRef}
            className="pointer-events-none absolute inset-y-0 z-30 w-[2px] -translate-x-1/2 bg-amber-400 shadow-[0_0_10px_rgba(245,158,11,0.95)]"
            style={{ left: "0%" }}
          />
        </div>

        <div className="flex shrink-0 flex-col items-end">
          <span
            ref={timecodeRef}
            className="font-mono-tech text-[11px] font-semibold leading-none tracking-tight text-[#f4f1ea]"
          >
            00:00.00 / {formatTimecode(durationSec)}
          </span>
          <span className="font-mono-tech mt-0.5 text-[8px] tracking-[0.13em] text-[#838792] uppercase">
            {patchMarkers.length > 0
              ? `${patchMarkers.length} LIVE PATCH${patchMarkers.length > 1 ? "ES" : ""}`
              : "SEAMLESS LOOP"}
          </span>
        </div>
      </div>
    </div>
  );
}
