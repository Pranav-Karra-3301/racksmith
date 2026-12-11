import {
  createLibrary,
  defineComponent,
  isReactiveAssign,
  reactive,
  useStateField,
} from "@openuidev/react-lang";
import React, { useCallback, useEffect, useId, useRef } from "react";
import { z } from "zod/v4";
import { dspEngine } from "../audio/dspEngine";
import {
  evaluateCompiledTransferCurveDb,
  VALID_DSP_STAGE_SET,
  type CompiledGraphSpec,
  type DspStageType,
} from "../audio/graphCompiler";
import { GROOVE_DRUM_STYLES, GROOVE_INSTRUMENTS } from "../audio/grooveSynth";
import {
  ACCENT_TOKENS,
  ModuleVisualContext,
  useModuleVisual,
  useRackRuntime,
  type ModuleAccent,
} from "./rack-context";

/* -------------------------------------------------------------------------- */
/*  Helpers for machined rotary encoder geometry & formatting                 */
/* -------------------------------------------------------------------------- */

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number,
): string {
  if (Math.abs(endAngle - startAngle) < 0.25) return "";
  const sweep = endAngle > startAngle ? 1 : 0;
  const largeArc = Math.abs(endAngle - startAngle) > 180 ? 1 : 0;
  const start = polarToCartesian(cx, cy, r, startAngle);
  const end = polarToCartesian(cx, cy, r, endAngle);
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} ${sweep} ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

function formatKnobValue(val: number, unit: string, step: number): string {
  const decimals = step < 1 ? 1 : 0;
  const rounded = Number(val.toFixed(decimals));
  const fixed = decimals > 0 ? rounded.toFixed(decimals) : String(Math.round(rounded));

  if (unit === "dB") {
    const sign = rounded > 0 ? "+" : "";
    return `${sign}${fixed} dB`;
  }
  if (unit === "Hz") {
    if (rounded >= 1000) {
      return `${(rounded / 1000).toFixed(rounded >= 10000 ? 1 : 2)}k`;
    }
    return `${Math.round(rounded)} Hz`;
  }
  if (unit === ":1") {
    return `${fixed}:1`;
  }
  if (unit === "%") {
    return `${Math.round(rounded)}%`;
  }
  if (unit === "ms") {
    return `${Math.round(rounded)} ms`;
  }
  if (unit === "Q") {
    return rounded.toFixed(1);
  }
  return unit ? `${fixed} ${unit}` : fixed;
}

function snapToStep(val: number, min: number, max: number, step: number): number {
  const safeStep = step > 0 ? step : 1;
  const clamped = Math.min(max, Math.max(min, val));
  const steps = Math.round((clamped - min) / safeStep);
  const snapped = min + steps * safeStep;
  const decimals = safeStep < 1 ? 2 : 0;
  return Number(Math.min(max, Math.max(min, snapped)).toFixed(decimals));
}

const STAGE_TYPE_LABEL: Record<DspStageType, string> = {
  highpass: "BIQUAD HPF",
  lowpass: "BIQUAD LPF",
  notch: "NOTCH",
  peaking: "PEAK EQ",
  lowshelf: "LOW SHELF",
  highshelf: "HIGH SHELF",
  bandpass: "BANDPASS",
  eq3: "3-BAND EQ",
  saturator: "SHAPER",
  compressor: "DYNAMICS",
  delay: "DELAY LINE",
  reverb: "HALL REVERB",
  chorus: "BBD CHORUS",
  lofi: "LO-FI TAPE",
  gain: "GAIN BUS",
};

const STAGE_FOOTER_CODE: Record<DspStageType, string> = {
  highpass: "HPF",
  lowpass: "LPF",
  notch: "NOTCH",
  peaking: "EQ",
  lowshelf: "EQ",
  highshelf: "EQ",
  bandpass: "BP",
  eq3: "EQ",
  saturator: "SAT",
  compressor: "COMP",
  delay: "DELAY",
  reverb: "VERB",
  chorus: "CHOR",
  lofi: "LO-FI",
  gain: "OUT",
};

const STAGE_CIRCUIT_SPEC: Record<DspStageType, string> = {
  highpass: "24dB/OCT · BIQUAD",
  lowpass: "12dB/OCT · BIQUAD",
  notch: "HIGH-Q · BIQUAD",
  peaking: "PARAMETRIC · BIQUAD",
  lowshelf: "LOW SHELF · BIQUAD",
  highshelf: "HIGH SHELF · BIQUAD",
  bandpass: "BANDPASS · SHAPER",
  eq3: "3-BAND · CONSOLE",
  saturator: "2× OS · WAVESHAPER",
  compressor: "SOFT-KNEE · OPTO",
  delay: "FEEDBACK · DELAY",
  reverb: "STEREO IR · CONVOLVER",
  chorus: "QUAD LFO · BBD STEREO",
  lofi: "TAPE LP · CRACKLE",
  gain: "SOFT-CLIP · BUS OUT",
};

/* -------------------------------------------------------------------------- */
/*  Hardware Visual Subcomponents                                             */
/* -------------------------------------------------------------------------- */

function HexScrew({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 12 12"
      className={`h-2.5 w-2.5 shrink-0 text-[#3b404b] opacity-80 ${className ?? ""}`}
      aria-hidden="true"
    >
      <circle cx="6" cy="6" r="5" fill="#15171c" stroke="currentColor" strokeWidth="1" />
      <polygon points="6,3.1 8.4,4.5 8.4,7.5 6,8.9 3.6,7.5 3.6,4.5" fill="#232730" />
    </svg>
  );
}

interface RotaryKnobViewProps {
  param: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  rawValue: unknown;
}

function RotaryKnobView({
  param,
  label,
  unit,
  min,
  max,
  step,
  rawValue,
}: RotaryKnobViewProps) {
  const uid = useId().replace(/:/g, "");
  const field = useStateField(param, rawValue);
  const { accent, bypassed } = useModuleVisual();
  const { declaredDefaults, rawBypass, registerVarSetter } = useRackRuntime();
  const tokens = ACCENT_TOKENS[accent];

  const safeMin = Number.isFinite(min) ? min : 0;
  const safeMax = Number.isFinite(max) && max > safeMin ? max : safeMin + 100;
  const safeStep = Number.isFinite(step) && step > 0 ? step : 1;

  const targetVarName = isReactiveAssign(rawValue) ? rawValue.target : null;

  const currentVal =
    typeof field.value === "number" && Number.isFinite(field.value)
      ? Math.min(safeMax, Math.max(safeMin, field.value))
      : safeMin;

  const dragRef = useRef<{
    startY: number;
    startVal: number;
    active: boolean;
  } | null>(null);

  const commitValue = useCallback(
    (next: number) => {
      const snapped = snapToStep(next, safeMin, safeMax, safeStep);
      field.setValue(snapped);
    },
    [field, safeMin, safeMax, safeStep],
  );

  // Register two-way binding so dragging an EQ node on the Spectrum turns this exact OpenUI Knob!
  useEffect(() => {
    if (!targetVarName) return;
    return registerVarSetter(targetVarName, commitValue);
  }, [targetVarName, registerVarSetter, commitValue]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startY: e.clientY,
      startVal: currentVal,
      active: true,
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current?.active) return;
    const dy = dragRef.current.startY - e.clientY;
    const travelPx = e.shiftKey ? 520 : 145;
    const delta = (dy / travelPx) * (safeMax - safeMin);
    commitValue(dragRef.current.startVal + delta);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.active) {
      dragRef.current.active = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore if already released
      }
    }
  };

  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const dir = e.deltaY < 0 ? 1 : -1;
    const multiplier = e.shiftKey ? 1 : Math.max(1, Math.round((safeMax - safeMin) / (safeStep * 45)));
    commitValue(currentVal + dir * safeStep * multiplier);
  };

  const onDoubleClick = () => {
    const varKey = targetVarName ?? `$${param}`;
    const declared = declaredDefaults[varKey];
    if (typeof declared === "number" && Number.isFinite(declared)) {
      commitValue(declared);
      return;
    }
    const neutral = safeMin < 0 && safeMax > 0 ? 0 : safeMin;
    commitValue(neutral);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const bigStep = safeStep * 5;
    if (e.key === "ArrowUp" || e.key === "ArrowRight") {
      e.preventDefault();
      commitValue(currentVal + (e.shiftKey ? bigStep : safeStep));
    } else if (e.key === "ArrowDown" || e.key === "ArrowLeft") {
      e.preventDefault();
      commitValue(currentVal - (e.shiftKey ? bigStep : safeStep));
    } else if (e.key === "Home") {
      e.preventDefault();
      commitValue(safeMin);
    } else if (e.key === "End") {
      e.preventDefault();
      commitValue(safeMax);
    }
  };

  const norm = (currentVal - safeMin) / (safeMax - safeMin);
  const startDeg = -135;
  const endDeg = 135;
  const angleDeg = startDeg + norm * 270;
  const isBipolar = safeMin < 0 && safeMax > 0;
  const zeroNorm = isBipolar ? (0 - safeMin) / (safeMax - safeMin) : 0;
  const zeroDeg = startDeg + zeroNorm * 270;

  const arcStart = isBipolar ? Math.min(zeroDeg, angleDeg) : startDeg;
  const arcEnd = isBipolar ? Math.max(zeroDeg, angleDeg) : angleDeg;
  const dimmed = bypassed || rawBypass;
  const activeColor = dimmed ? "#555b66" : tokens.hex;

  const ticks = [];
  for (let i = 0; i <= 12; i++) {
    const tDeg = startDeg + (i / 12) * 270;
    const outer = polarToCartesian(40, 40, 34.5, tDeg);
    const inner = polarToCartesian(40, 40, i % 6 === 0 ? 30.0 : 31.8, tDeg);
    ticks.push(
      <line
        key={i}
        x1={inner.x}
        y1={inner.y}
        x2={outer.x}
        y2={outer.y}
        stroke={i % 6 === 0 ? "#686e7b" : "#3a3f4a"}
        strokeWidth={i % 6 === 0 ? "1.4" : "0.95"}
        strokeLinecap="round"
      />,
    );
  }

  const pointerTip = polarToCartesian(40, 40, 20.5, angleDeg);
  const pointerBase = polarToCartesian(40, 40, 9.5, angleDeg);

  return (
    <div className="group flex h-[106px] flex-col items-center justify-center select-none">
      <div
        role="slider"
        tabIndex={0}
        aria-label={`${label} (${targetVarName ?? param})`}
        aria-valuemin={safeMin}
        aria-valuemax={safeMax}
        aria-valuenow={currentVal}
        aria-valuetext={formatKnobValue(currentVal, unit, safeStep)}
        title={`Drag vertically or scroll to adjust ${label} · Double-click to reset · Shift for fine`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
        onDoubleClick={onDoubleClick}
        onKeyDown={onKeyDown}
        className="relative flex h-[64px] w-[64px] cursor-ns-resize items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70"
      >
        <svg viewBox="0 0 80 80" className="h-full w-full overflow-visible">
          <defs>
            <radialGradient id={`cap-${uid}`} cx="38%" cy="32%" r="68%">
              <stop offset="0%" stopColor="#3e4553" />
              <stop offset="55%" stopColor="#22262f" />
              <stop offset="100%" stopColor="#13151b" />
            </radialGradient>
            <linearGradient id={`bevel-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="rgba(255,255,255,0.18)" />
              <stop offset="100%" stopColor="rgba(0,0,0,0.68)" />
            </linearGradient>
          </defs>

          {ticks}

          {/* Track arc */}
          <path
            d={describeArc(40, 40, 27.5, startDeg, endDeg)}
            fill="none"
            stroke="#111317"
            strokeWidth="3.8"
            strokeLinecap="round"
          />

          {/* Active luminous arc */}
          {Math.abs(arcEnd - arcStart) > 0.5 && (
            <path
              d={describeArc(40, 40, 27.5, arcStart, arcEnd)}
              fill="none"
              stroke={activeColor}
              strokeWidth="3.6"
              strokeLinecap="round"
              style={{
                filter: dimmed ? "none" : `drop-shadow(0 0 4px ${tokens.glow})`,
              }}
            />
          )}

          {/* Machined rotary cap */}
          <circle cx="40" cy="41.5" r="22.5" fill="rgba(0,0,0,0.65)" />
          <circle
            cx="40"
            cy="40"
            r="22"
            fill={`url(#cap-${uid})`}
            stroke={`url(#bevel-${uid})`}
            strokeWidth="1.2"
          />
          <circle
            cx="40"
            cy="40"
            r="17.2"
            fill="none"
            stroke="rgba(255,255,255,0.06)"
            strokeWidth="0.9"
            strokeDasharray="2 2.2"
          />

          {/* Indicator notch */}
          <line
            x1={pointerBase.x}
            y1={pointerBase.y}
            x2={pointerTip.x}
            y2={pointerTip.y}
            stroke={dimmed ? "#848995" : "#f4f1ea"}
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <circle cx={pointerTip.x} cy={pointerTip.y} r="1.8" fill={activeColor} />
        </svg>
      </div>

      <span className="mt-0.5 max-w-[84px] truncate text-[9px] font-semibold tracking-[0.11em] text-[#b4b0a8] uppercase">
        {label}
      </span>
      <span
        className={`font-mono-tech mt-0.5 rounded border px-1.5 py-[2px] text-[10px] font-medium leading-none transition-colors ${
          dimmed
            ? "border-[#2a2e37] bg-[#13151a] text-[#6d727d]"
            : "border-[#2f343f] bg-[#101216] text-[#f4f1ea] group-hover:border-amber-500/45"
        }`}
      >
        {formatKnobValue(currentVal, unit, safeStep)}
      </span>
    </div>
  );
}

interface ToggleSwitchViewProps {
  param: string;
  label: string;
  onLabel: string;
  offLabel: string;
  rawValue: unknown;
}

function ToggleSwitchView({
  param,
  label,
  onLabel,
  offLabel,
  rawValue,
}: ToggleSwitchViewProps) {
  const field = useStateField(param, rawValue);
  const { bypassed } = useModuleVisual();
  const { rawBypass } = useRackRuntime();
  const checked = Boolean(field.value);
  const dimmed = bypassed || rawBypass;

  return (
    <div className="flex h-[106px] flex-col items-center justify-center select-none">
      <span className="mb-1.5 max-w-[88px] truncate text-[9.5px] font-semibold tracking-[0.11em] text-[#b4b0a8] uppercase">
        {label}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => field.setValue(!checked)}
        className={`group relative flex h-[46px] w-[82px] cursor-pointer flex-col items-center justify-between rounded-md border p-1.5 transition-all ${
          checked && !dimmed
            ? "border-emerald-500/45 bg-[#15171c] shadow-[inset_0_2px_6px_rgba(0,0,0,0.7),0_0_14px_rgba(16,185,129,0.16)]"
            : "border-[#2c303a] bg-[#121418] shadow-[inset_0_2px_6px_rgba(0,0,0,0.75)]"
        }`}
      >
        <span
          className={`h-1.5 w-7 rounded-full transition-all ${
            checked && !dimmed
              ? "bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.9)]"
              : "bg-[#262a33]"
          }`}
        />

        <span
          className={`font-mono-tech flex w-full items-center justify-center rounded-[3px] border py-0.5 text-[9px] font-semibold tracking-wider uppercase transition-all ${
            checked
              ? "translate-y-[1px] border-white/15 bg-gradient-to-b from-[#2f343f] to-[#21252d] text-[#f4f1ea]"
              : "border-white/8 bg-gradient-to-b from-[#242831] to-[#1a1d24] text-[#8d8a82]"
          }`}
        >
          {checked ? onLabel : offLabel}
        </span>
      </button>
    </div>
  );
}

const METER_SEGMENTS = 10;

type MeterSource = "input" | "output" | "gr" | "hum";

function paintMeterColumn(
  segs: Array<HTMLDivElement | null>,
  source: MeterSource,
  litCount: number,
  peakIdx: number,
  isPlaying: boolean,
  isDim: boolean,
) {
  for (let i = 0; i < METER_SEGMENTS; i++) {
    const el = segs[i];
    if (!el) continue;

    if (source === "gr") {
      if (!isPlaying) {
        // Subtle dim standby peak-hold tick at top segment
        el.style.backgroundColor = !isDim && i === 0 ? "rgba(34, 211, 238, 0.28)" : "#1a1e26";
        el.style.boxShadow = "none";
        continue;
      }
      const isLit = i < litCount;
      const isPeak = peakIdx > 0 && i === peakIdx;
      el.style.backgroundColor = isLit
        ? i >= 7
          ? "#f59e0b"
          : "#22d3ee"
        : isPeak
          ? "rgba(34, 211, 238, 0.72)"
          : "#1a1e26";
      el.style.boxShadow = isLit
        ? i >= 7
          ? "0 0 6px rgba(245,158,11,0.65)"
          : "0 0 6px rgba(34,211,238,0.65)"
        : "none";
    } else if (source === "hum") {
      // 60Hz ATTEN meter: fills downward/upward showing active 60Hz attenuation depth
      const idxFromBottom = METER_SEGMENTS - 1 - i;
      if (!isPlaying) {
        // Subtle dim calibrated standby ticks showing compiled 60Hz attenuation depth
        const isStandbyLit = !isDim && idxFromBottom < litCount;
        const isStandbyCap = !isDim && litCount > 0 && idxFromBottom === litCount - 1;
        el.style.backgroundColor = isStandbyCap
          ? "rgba(16, 185, 129, 0.55)"
          : isStandbyLit
            ? "rgba(16, 185, 129, 0.22)"
            : "#1a1e26";
        el.style.boxShadow = isStandbyCap ? "0 0 4px rgba(16,185,129,0.3)" : "none";
        continue;
      }
      const isLit = idxFromBottom < litCount;
      const isPeak = peakIdx > 0 && idxFromBottom === peakIdx;
      el.style.backgroundColor = isLit
        ? idxFromBottom >= 6
          ? "#10b981"
          : idxFromBottom >= 3
            ? "#22d3ee"
            : "#f59e0b"
        : isPeak
          ? "rgba(16, 185, 129, 0.75)"
          : "#1a1e26";
      el.style.boxShadow = isLit
        ? idxFromBottom >= 6
          ? "0 0 6px rgba(16,185,129,0.7)"
          : "0 0 5px rgba(34,211,238,0.55)"
        : "none";
    } else {
      const idxFromBottom = METER_SEGMENTS - 1 - i;
      if (!isPlaying) {
        // Subtle dim standby calibration tick at bottom & -18dB reference tick
        const isStandbyBase = !isDim && idxFromBottom === 0;
        const isStandbyRef = !isDim && idxFromBottom === 4;
        el.style.backgroundColor = isStandbyBase
          ? "rgba(16, 185, 129, 0.34)"
          : isStandbyRef
            ? "rgba(245, 158, 11, 0.2)"
            : "#1a1e26";
        el.style.boxShadow = "none";
        continue;
      }
      const isLit = idxFromBottom < litCount;
      const isPeak = peakIdx > 0 && idxFromBottom === peakIdx;
      let color = "#1a1e26";
      let shadow = "none";
      if (isLit) {
        if (idxFromBottom >= 8) {
          color = "#ef4444";
          shadow = "0 0 6px rgba(239,68,68,0.8)";
        } else if (idxFromBottom >= 6) {
          color = "#f59e0b";
          shadow = "0 0 5px rgba(245,158,11,0.65)";
        } else {
          color = "#10b981";
          shadow = "0 0 5px rgba(16,185,129,0.55)";
        }
      } else if (isPeak) {
        color = idxFromBottom >= 8 ? "rgba(239,68,68,0.85)" : "rgba(245,158,11,0.8)";
      }
      el.style.backgroundColor = color;
      el.style.boxShadow = shadow;
    }
  }
}

function readMeterSample(
  source: MeterSource,
  tel: ReturnType<typeof dspEngine.getTelemetry>,
  compiledGraph: CompiledGraphSpec,
  isDim: boolean,
): { level01: number; displayText: string } {
  if (source === "gr") {
    const gr = isDim ? 0 : tel.gainReductionDb;
    return {
      level01: tel.isPlaying ? Math.min(1, gr / 16) : 0,
      displayText: isDim ? "BYP" : gr > 0.15 ? `-${gr.toFixed(1)}` : "0.0",
    };
  }

  if (source === "hum") {
    if (tel.rawBypass) {
      return { level01: 0, displayText: "0 dB" };
    }
    if (isDim) {
      return { level01: 0, displayText: "BYP" };
    }
    const attenDb = tel.isPlaying
      ? Math.min(0, tel.postHumDb - tel.preHumDb)
      : Math.min(0, evaluateCompiledTransferCurveDb(60, compiledGraph));
    const mag = Math.abs(attenDb);
    return {
      level01: Math.max(0, Math.min(1, mag / 24)),
      displayText: `${Math.round(attenDb)} dB`,
    };
  }

  const db = source === "input" ? tel.inputDb : tel.outputDb;
  return {
    level01: tel.isPlaying ? Math.max(0, Math.min(1, (db + 54) / 48)) : 0,
    displayText:
      isDim && source !== "input"
        ? "BYP"
        : tel.isPlaying && db > -58
          ? `${db.toFixed(1)}`
          : "-∞",
  };
}

function LedMeterView({
  label,
  source,
}: {
  label: string;
  source: MeterSource;
}) {
  const { bypassed } = useModuleVisual();
  const { rawBypass, compiledGraph } = useRackRuntime();
  const dimmed = bypassed || rawBypass;
  const dimmedRef = useRef(dimmed);
  dimmedRef.current = dimmed;
  const graphRef = useRef(compiledGraph);
  graphRef.current = compiledGraph;

  const segRefs = useRef<Array<HTMLDivElement | null>>([]);
  const readoutRef = useRef<HTMLSpanElement | null>(null);
  const smoothedRef = useRef(0);
  const peakHoldRef = useRef(0);

  useEffect(() => {
    let rafId = 0;

    const tick = () => {
      const tel = dspEngine.getTelemetry();
      const isDim = dimmedRef.current;
      const sample = readMeterSample(source, tel, graphRef.current, isDim);

      const prev = smoothedRef.current;
      smoothedRef.current =
        sample.level01 > prev
          ? prev + (sample.level01 - prev) * 0.55
          : prev + (sample.level01 - prev) * 0.14;

      if (tel.isPlaying) {
        peakHoldRef.current = Math.max(
          smoothedRef.current,
          Math.max(0, peakHoldRef.current - 0.008),
        );
      } else {
        peakHoldRef.current = 0;
      }

      const effLevel = tel.isPlaying ? smoothedRef.current : sample.level01;
      const litCount =
        isDim && source !== "input" ? 0 : Math.round(effLevel * METER_SEGMENTS);
      const peakIdx =
        tel.isPlaying && !(isDim && source !== "input")
          ? Math.min(METER_SEGMENTS - 1, Math.round(peakHoldRef.current * METER_SEGMENTS))
          : 0;

      paintMeterColumn(segRefs.current, source, litCount, peakIdx, tel.isPlaying, isDim);

      if (readoutRef.current) {
        readoutRef.current.textContent = sample.displayText;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [source]);

  return (
    <div
      className={`flex h-[106px] flex-col items-center justify-center transition-opacity select-none ${
        dimmed && source !== "input" ? "opacity-45" : "opacity-100"
      }`}
    >
      <div className="rack-well flex flex-col gap-[2.5px] rounded border border-[#2a2e38] px-2.5 py-1.5">
        {Array.from({ length: METER_SEGMENTS }).map((_, idx) => (
          <div
            key={idx}
            ref={(el) => {
              segRefs.current[idx] = el;
            }}
            className="h-[3.5px] w-4.5 rounded-[1px] bg-[#1a1e26]"
          />
        ))}
      </div>
      <span className="mt-1 max-w-[74px] truncate text-[8.5px] font-semibold tracking-[0.11em] text-[#b4b0a8] uppercase">
        {label}
      </span>
      <span
        ref={readoutRef}
        className="font-mono-tech text-[9.5px] font-medium leading-tight text-[#d8d4cb]"
      >
        {source === "hum" ? "-14 dB" : source === "gr" ? "0.0" : "-∞"}
      </span>
    </div>
  );
}

/** Paired Dual-Bar Stereo LED Ladder (e.g. INPUT + OUTPUT side-by-side beside MAKEUP knob) */
function DualLedMeterView({
  left,
  right,
}: {
  left: { label: string; source: MeterSource };
  right: { label: string; source: MeterSource };
}) {
  const { bypassed } = useModuleVisual();
  const { rawBypass, compiledGraph } = useRackRuntime();
  const dimmed = bypassed || rawBypass;
  const dimmedRef = useRef(dimmed);
  dimmedRef.current = dimmed;
  const graphRef = useRef(compiledGraph);
  graphRef.current = compiledGraph;

  const leftSegs = useRef<Array<HTMLDivElement | null>>([]);
  const rightSegs = useRef<Array<HTMLDivElement | null>>([]);
  const leftReadout = useRef<HTMLSpanElement | null>(null);
  const rightReadout = useRef<HTMLSpanElement | null>(null);
  const smoothL = useRef(0);
  const smoothR = useRef(0);
  const peakL = useRef(0);
  const peakR = useRef(0);

  useEffect(() => {
    let rafId = 0;

    const tick = () => {
      const tel = dspEngine.getTelemetry();
      const isDim = dimmedRef.current;

      const sL = readMeterSample(left.source, tel, graphRef.current, isDim);
      const sR = readMeterSample(right.source, tel, graphRef.current, isDim);

      smoothL.current =
        sL.level01 > smoothL.current
          ? smoothL.current + (sL.level01 - smoothL.current) * 0.55
          : smoothL.current + (sL.level01 - smoothL.current) * 0.14;
      smoothR.current =
        sR.level01 > smoothR.current
          ? smoothR.current + (sR.level01 - smoothR.current) * 0.55
          : smoothR.current + (sR.level01 - smoothR.current) * 0.14;

      if (tel.isPlaying) {
        peakL.current = Math.max(smoothL.current, Math.max(0, peakL.current - 0.008));
        peakR.current = Math.max(smoothR.current, Math.max(0, peakR.current - 0.008));
      } else {
        peakL.current = 0;
        peakR.current = 0;
      }

      const litL =
        isDim && left.source !== "input"
          ? 0
          : Math.round((tel.isPlaying ? smoothL.current : sL.level01) * METER_SEGMENTS);
      const litR =
        isDim && right.source !== "input"
          ? 0
          : Math.round((tel.isPlaying ? smoothR.current : sR.level01) * METER_SEGMENTS);

      const pkL =
        tel.isPlaying && !(isDim && left.source !== "input")
          ? Math.min(METER_SEGMENTS - 1, Math.round(peakL.current * METER_SEGMENTS))
          : 0;
      const pkR =
        tel.isPlaying && !(isDim && right.source !== "input")
          ? Math.min(METER_SEGMENTS - 1, Math.round(peakR.current * METER_SEGMENTS))
          : 0;

      paintMeterColumn(leftSegs.current, left.source, litL, pkL, tel.isPlaying, isDim);
      paintMeterColumn(rightSegs.current, right.source, litR, pkR, tel.isPlaying, isDim);

      if (leftReadout.current) leftReadout.current.textContent = sL.displayText;
      if (rightReadout.current) rightReadout.current.textContent = sR.displayText;

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [left.source, right.source]);

  const shortLeft = left.source === "input" ? "IN" : left.label.slice(0, 4);
  const shortRight = right.source === "output" ? "OUT" : right.label.slice(0, 4);

  return (
    <div className="flex h-[106px] flex-col items-center justify-center select-none">
      <div className="rack-well flex items-center gap-1.5 rounded border border-[#2a2e38] px-2 py-1.5">
        <div className="flex flex-col gap-[2.5px]">
          {Array.from({ length: METER_SEGMENTS }).map((_, idx) => (
            <div
              key={idx}
              ref={(el) => {
                leftSegs.current[idx] = el;
              }}
              className="h-[3.5px] w-3.5 rounded-[1px] bg-[#1a1e26]"
            />
          ))}
        </div>
        <div className="h-[52px] w-px bg-white/[0.06]" />
        <div className="flex flex-col gap-[2.5px]">
          {Array.from({ length: METER_SEGMENTS }).map((_, idx) => (
            <div
              key={idx}
              ref={(el) => {
                rightSegs.current[idx] = el;
              }}
              className="h-[3.5px] w-3.5 rounded-[1px] bg-[#1a1e26]"
            />
          ))}
        </div>
      </div>

      <div className="mt-1 flex items-center gap-2 text-[8.5px] font-semibold tracking-[0.1em] text-[#b4b0a8] uppercase">
        <span>{shortLeft}</span>
        <span className="text-[#4a505d]">/</span>
        <span>{shortRight}</span>
      </div>
      <div className="font-mono-tech flex items-center gap-1.5 text-[9px] font-medium leading-tight text-[#d8d4cb]">
        <span ref={leftReadout} className="min-w-[26px] text-right">
          -∞
        </span>
        <span className="text-[#4a505d]">·</span>
        <span ref={rightReadout} className="min-w-[26px] text-left">
          -∞
        </span>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Animated SVG Patch Cable & Live Signal-Flow Rail                          */
/* -------------------------------------------------------------------------- */

function SignalFlowPatchRail() {
  const { compiledGraph, patchedIds, rawBypass, isPlaying, isStreaming, activeStageId } = useRackRuntime();
  const stages = compiledGraph.stages;

  return (
    <div className="flex h-[34px] shrink-0 items-center gap-1.5 overflow-x-auto border-b border-[#232730] bg-[#101216] px-3">
      {/* Input Jack */}
      <div className="font-mono-tech flex shrink-0 items-center gap-1.5 rounded border border-[#2b303c] bg-[#161920] px-2 py-0.5 text-[9.5px] font-semibold tracking-wider text-[#cfc9be]">
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            isPlaying
              ? "bg-emerald-400 shadow-[0_0_6px_rgba(16,185,129,0.9)]"
              : "bg-[#555b66]"
          }`}
        />
        IN
      </div>

      {rawBypass ? (
        <div className="flex flex-1 items-center gap-2">
          <svg className="h-4 flex-1" preserveAspectRatio="none" viewBox="0 0 400 16">
            <path
              d="M 0 8 L 400 8"
              fill="none"
              stroke="#ef4444"
              strokeWidth="1.6"
              strokeDasharray="6 4"
              className={isPlaying ? "patch-cable-flow" : ""}
            />
          </svg>
          <span className="font-mono-tech shrink-0 rounded border border-red-500/40 bg-red-500/12 px-2 py-0.5 text-[9px] font-semibold tracking-wider text-red-300 uppercase">
            HARDWIRE RAW BYPASS JUMPER ACTIVE
          </span>
          <svg className="h-4 flex-1" preserveAspectRatio="none" viewBox="0 0 400 16">
            <path
              d="M 0 8 L 400 8"
              fill="none"
              stroke="#ef4444"
              strokeWidth="1.6"
              strokeDasharray="6 4"
              className={isPlaying ? "patch-cable-flow" : ""}
            />
          </svg>
        </div>
      ) : (
        <div className="flex flex-1 items-center">
          {stages.map((stage) => {
            const isPatched = patchedIds.has(stage.id) || patchedIds.has(stage.statementId);
            const isFocused = activeStageId === stage.id;
            const tokens = ACCENT_TOKENS[stage.accent] ?? ACCENT_TOKENS.amber;
            const cableColor = stage.bypassed
              ? "#3b414f"
              : stage.unsupported
                ? "#f59e0b"
                : isStreaming
                  ? "#22d3ee"
                  : isPatched
                    ? "#10b981"
                    : isFocused
                      ? tokens.hex
                      : "#f59e0b";

            return (
              <React.Fragment key={stage.id}>
                <div className="flex min-w-[18px] flex-1 items-center">
                  <svg className="h-5 w-full overflow-visible" viewBox="0 0 60 20" preserveAspectRatio="none">
                    <path
                      d={
                        stage.bypassed
                          ? "M 0 10 Q 30 10 60 10"
                          : isPatched
                            ? "M 0 10 C 16 18, 44 18, 60 10"
                            : "M 0 10 C 18 14, 42 14, 60 10"
                      }
                      fill="none"
                      stroke={stage.bypassed ? "#262a34" : "rgba(245,158,11,0.22)"}
                      strokeWidth="2.4"
                    />
                    <path
                      d={
                        stage.bypassed
                          ? "M 0 10 Q 30 10 60 10"
                          : isPatched
                            ? "M 0 10 C 16 18, 44 18, 60 10"
                            : "M 0 10 C 18 14, 42 14, 60 10"
                      }
                      fill="none"
                      stroke={cableColor}
                      strokeWidth={isPatched ? "2.1" : "1.5"}
                      strokeDasharray={stage.bypassed || stage.unsupported ? "3 4" : "5 5"}
                      className={isPlaying && !stage.bypassed ? "patch-cable-flow" : ""}
                      style={{
                        filter:
                          !stage.bypassed && (isPatched || isPlaying)
                            ? `drop-shadow(0 0 4px ${cableColor})`
                            : "none",
                      }}
                    />
                  </svg>
                </div>

                {/* Stage Node Pill in the Signal Chain */}
                <div
                  className={`font-mono-tech flex shrink-0 items-center gap-1.5 rounded border px-2 py-0.5 text-[9px] font-semibold tracking-wider uppercase transition-all ${
                    stage.bypassed
                      ? "border-[#2a2f39] bg-[#14171d] text-[#666b75] line-through"
                      : stage.unsupported
                        ? "border-amber-400/60 bg-amber-500/15 text-amber-200"
                        : isPatched
                          ? "border-emerald-400/70 bg-emerald-500/18 text-emerald-200 shadow-[0_0_12px_rgba(16,185,129,0.35)]"
                          : isFocused
                            ? "border-amber-400/70 bg-amber-500/16 text-amber-200"
                            : "border-[#2f3542] bg-[#171a21] text-[#e5e1d8]"
                  }`}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{
                      backgroundColor: stage.bypassed
                        ? "#474d59"
                        : stage.unsupported
                          ? "#f59e0b"
                          : tokens.hex,
                      boxShadow: stage.bypassed ? "none" : `0 0 6px ${tokens.glow}`,
                    }}
                  />
                  <span>{stage.name}</span>
                  <span className="text-[8px] font-normal text-[#8e94a2]">
                    {stage.unsupported ? "PASS" : stage.stageType}
                  </span>
                </div>
              </React.Fragment>
            );
          })}

          {/* Final patch cable to OUT */}
          <div className="flex min-w-[18px] flex-1 items-center">
            <svg className="h-5 w-full overflow-visible" viewBox="0 0 60 20" preserveAspectRatio="none">
              <path
                d="M 0 10 C 18 14, 42 14, 60 10"
                fill="none"
                stroke="rgba(16,185,129,0.22)"
                strokeWidth="2.4"
              />
              <path
                d="M 0 10 C 18 14, 42 14, 60 10"
                fill="none"
                stroke="#10b981"
                strokeWidth="1.6"
                strokeDasharray="5 5"
                className={isPlaying ? "patch-cable-flow" : ""}
              />
            </svg>
          </div>
        </div>
      )}

      {/* Output Jack */}
      <div className="font-mono-tech flex shrink-0 items-center gap-1.5 rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[9.5px] font-semibold tracking-wider text-emerald-300">
        OUT
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            isPlaying && !rawBypass
              ? "bg-emerald-400 shadow-[0_0_6px_rgba(16,185,129,0.9)]"
              : "bg-[#4f5563]"
          }`}
        />
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  OpenUI Component Definitions (@openuidev/react-lang@1.3.0)                */
/* -------------------------------------------------------------------------- */

export const Knob = defineComponent({
  name: "Knob",
  description:
    "Rotary studio hardware encoder bound two-way to any reactive numeric $variable. param identifies the local DSP stage parameter (freq, gain, q, mix, drive, tone, time, feedback, damp, decay, predelay, rate, depth, threshold, ratio, lowGain, midFreq, midGain, highGain) compiled directly into WebAudio AudioParams.",
  props: z.object({
    param: z.string(),
    label: z.string(),
    unit: z.string(),
    min: z.number(),
    max: z.number(),
    step: z.number(),
    value: reactive(z.number()),
  }),
  component: ({ props }) => (
    <RotaryKnobView
      param={props.param}
      label={props.label}
      unit={props.unit}
      min={props.min}
      max={props.max}
      step={props.step}
      rawValue={props.value}
    />
  ),
});

export const Toggle = defineComponent({
  name: "Toggle",
  description:
    "Illuminated hardware toggle switch bound two-way to a reactive boolean $variable (e.g. param \"crackle\" for vinyl crackle layer).",
  props: z.object({
    param: z.string(),
    label: z.string(),
    onLabel: z.string(),
    offLabel: z.string(),
    value: reactive(z.boolean()),
  }),
  component: ({ props }) => (
    <ToggleSwitchView
      param={props.param}
      label={props.label}
      onLabel={props.onLabel}
      offLabel={props.offLabel}
      rawValue={props.value}
    />
  ),
});

export const Meter = defineComponent({
  name: "Meter",
  description:
    "Live 60fps calibrated LED studio meter reading WebAudio DSP telemetry. source must be \"input\", \"output\", \"gr\" (compressor gain reduction), or \"hum\" (60Hz attenuation telemetry).",
  props: z.object({
    label: z.string(),
    source: z.enum(["input", "output", "gr", "hum"]),
  }),
  component: ({ props }) => <LedMeterView label={props.label} source={props.source} />,
});

interface MeterElementShape {
  type?: string;
  typeName?: string;
  props?: {
    label?: unknown;
    source?: unknown;
  };
}

function isMeterElement(item: unknown): item is { props: { label: string; source: MeterSource } } {
  if (!item || typeof item !== "object") return false;
  const el = item as MeterElementShape;
  if (el.type !== "element" || el.typeName !== "Meter") return false;
  const src = el.props?.source;
  return src === "input" || src === "output" || src === "gr" || src === "hum";
}

/**
 * Pairs consecutive Meter nodes (e.g. INPUT + OUTPUT on MASTER OUT) into one balanced
 * dual-bar stereo LED ladder cell beside the MAKEUP knob instead of an awkward 3-item L-shape!
 */
function renderPairedModuleControls(
  rawControls: unknown[],
  renderNode: (value: unknown) => React.ReactNode,
): { rendered: React.ReactNode; cellCount: number } {
  const nodes: React.ReactNode[] = [];
  let i = 0;

  while (i < rawControls.length) {
    const curr = rawControls[i];
    const next = rawControls[i + 1];

    if (isMeterElement(curr) && isMeterElement(next)) {
      nodes.push(
        <DualLedMeterView
          key={`dual-meter-${i}`}
          left={{
            label: String(curr.props.label ?? curr.props.source),
            source: curr.props.source,
          }}
          right={{
            label: String(next.props.label ?? next.props.source),
            source: next.props.source,
          }}
        />,
      );
      i += 2;
      continue;
    }

    nodes.push(<React.Fragment key={`ctrl-${i}`}>{renderNode(curr)}</React.Fragment>);
    i += 1;
  }

  return { rendered: nodes, cellCount: nodes.length };
}

interface ModuleFaceplateProps {
  id: string;
  name: string;
  accent: ModuleAccent;
  stageType: string;
  rawBypassed: unknown;
  controls: React.ReactNode;
  cellCount: number;
  statementId?: string;
}

function ModuleFaceplate({
  id,
  name,
  accent,
  stageType,
  rawBypassed,
  controls,
  cellCount,
  statementId,
}: ModuleFaceplateProps) {
  const bypassField = useStateField(`bypass_${id}`, rawBypassed);
  const { patchedIds, patchGeneration, rawBypass, activeStageId, compiledGraph } = useRackRuntime();
  const isBypassed = Boolean(bypassField.value);
  const tokens = ACCENT_TOKENS[accent] ?? ACCENT_TOKENS.amber;
  const isJustPatched =
    (statementId != null && patchedIds.has(statementId)) || patchedIds.has(id);
  const isFocused = activeStageId === id;
  const dimmed = isBypassed || rawBypass;

  const compiledStage = compiledGraph.stages.find((s) => s.id === id);
  const isUnsupported =
    Boolean(compiledStage?.unsupported) || !VALID_DSP_STAGE_SET.has(stageType);
  const safeStageType: DspStageType | null = VALID_DSP_STAGE_SET.has(stageType)
    ? (stageType as DspStageType)
    : null;

  const footerCode = isUnsupported
    ? "PASS"
    : safeStageType
      ? STAGE_FOOTER_CODE[safeStageType]
      : "DSP";

  const circuitSpec = isUnsupported
    ? "UNITY PASSTHROUGH · NO DSP"
    : safeStageType
      ? STAGE_CIRCUIT_SPEC[safeStageType]
      : "500-SERIES DSP";

  return (
    <ModuleVisualContext.Provider value={{ accent, bypassed: isBypassed, stageId: id }}>
      <section
        key={isJustPatched ? `${id}-patch-${patchGeneration}` : id}
        data-rack-module={id}
        data-stage-type={stageType}
        data-unsupported={isUnsupported ? "true" : "false"}
        data-patched={isJustPatched ? "true" : "false"}
        className={`rack-faceplate relative flex h-full min-w-[184px] flex-1 basis-0 flex-col overflow-hidden rounded-lg border transition-all duration-200 ${
          isUnsupported
            ? "border-amber-400/65"
            : isJustPatched
              ? "rack-module-patched border-emerald-400/70"
              : isFocused
                ? "border-amber-400/70 shadow-[0_0_20px_rgba(245,158,11,0.22)]"
                : "border-[#2c303b]"
        } ${dimmed ? "opacity-60" : "opacity-100"}`}
      >
        {/* Top anodized accent strip */}
        <div
          className={`h-[3px] w-full shrink-0 transition-colors ${
            dimmed ? "bg-[#383d48]" : isUnsupported ? "bg-amber-400" : tokens.stripClass
          }`}
        />

        {/* Module 500-series faceplate header */}
        <div className="flex h-[44px] shrink-0 items-center justify-between gap-1.5 border-b border-black/45 px-2.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <HexScrew />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="font-display truncate text-[11.5px] font-bold tracking-[0.07em] text-[#f4f1ea] uppercase">
                  {name}
                </h3>
                {isUnsupported ? (
                  <span
                    title={`Unsupported stageType "${stageType}" — running as transparent unity passthrough`}
                    className="font-mono-tech shrink-0 rounded border border-amber-400/70 bg-amber-500/20 px-1 py-[1px] text-[7.5px] font-bold tracking-wider text-amber-200 uppercase"
                  >
                    PASSTHROUGH
                  </span>
                ) : isJustPatched ? (
                  <span className="font-mono-tech shrink-0 rounded border border-emerald-400/50 bg-emerald-500/20 px-1 py-[1px] text-[8px] font-semibold tracking-wider text-emerald-200 uppercase">
                    NEW
                  </span>
                ) : null}
              </div>
              <span className="font-mono-tech block truncate text-[8.5px] tracking-[0.11em] text-[#838894] uppercase">
                {isUnsupported
                  ? `UNSUPPORTED · ${stageType.toUpperCase()}`
                  : safeStageType
                    ? STAGE_TYPE_LABEL[safeStageType]
                    : stageType}
              </span>
            </div>
          </div>

          {/* Active / Bypass Hardware LED Button: ALWAYS Emerald for ACTIVE, Slate for BYP! */}
          <button
            type="button"
            onClick={() => bypassField.setValue(!isBypassed)}
            title={isBypassed ? "Engage this DSP stage" : "Bypass this DSP stage"}
            className={`font-mono-tech flex shrink-0 cursor-pointer items-center gap-1 rounded border px-1.5 py-0.5 text-[8.5px] font-semibold tracking-wider uppercase transition-all ${
              dimmed
                ? "border-[#343944] bg-[#13151a] text-[#7a7f8a] hover:border-[#4b5160] hover:text-[#d0ccc3]"
                : isUnsupported
                  ? "border-amber-400/50 bg-amber-500/15 text-amber-200"
                  : "border-emerald-500/40 bg-emerald-500/12 text-emerald-300 hover:brightness-110"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full transition-all ${
                dimmed
                  ? "bg-[#464b57]"
                  : isUnsupported
                    ? "bg-amber-400 shadow-[0_0_6px_rgba(245,158,11,0.85)]"
                    : "bg-emerald-400 shadow-[0_0_7px_rgba(16,185,129,0.9)]"
              }`}
            />
            {isBypassed ? "BYP" : rawBypass ? "RAW" : isUnsupported ? "PASS" : "ON"}
          </button>
        </div>

        {/* Dense, Balanced 2-Column 500-Series Control Well */}
        <div
          className={`grid flex-1 grid-cols-2 place-items-center px-2 py-2 ${
            cellCount <= 2 ? "content-center gap-x-2 gap-y-2" : "content-center gap-x-1 gap-y-2.5"
          }`}
        >
          {controls}
        </div>

        {/* Crisp hardware circuit silkscreen badge for compact 1-row modules (eliminates hollow void!) */}
        {cellCount <= 2 && (
          <div className="mx-2.5 mb-2 flex items-center justify-center rounded border border-white/[0.04] bg-[#121419]/80 py-1">
            <span className="font-mono-tech text-[8px] font-medium tracking-[0.14em] text-[#6a6f7c] uppercase">
              {circuitSpec}
            </span>
          </div>
        )}

        {/* Bottom corner screws + clean hardware slot stamp (NEVER raw AST IDs!) */}
        <div className="flex h-[22px] shrink-0 items-center justify-between border-t border-white/[0.03] bg-black/25 px-2.5">
          <HexScrew />
          <span className="font-mono-tech text-[8.5px] font-medium tracking-[0.16em] text-[#6d727e] uppercase">
            500 · {footerCode}
          </span>
          <HexScrew />
        </div>
      </section>
    </ModuleVisualContext.Provider>
  );
}

export const Module = defineComponent({
  name: "Module",
  description:
    "Anodized 500-series studio rack module that compiles directly into a live WebAudio DSP processing stage in series order. stageType selects the WebAudio node topology: highpass, lowpass, notch, peaking, lowshelf, highshelf, bandpass, eq3, saturator, compressor, delay, reverb, chorus, lofi, or gain.",
  props: z.object({
    id: z.string(),
    name: z.string(),
    accent: z.enum(["amber", "vermilion", "emerald", "cyan", "violet"]),
    stageType: z.string(),
    bypassed: reactive(z.boolean()),
    controls: z.array(z.union([Knob.ref, Toggle.ref, Meter.ref])),
  }),
  component: ({ props, renderNode, statementId }) => {
    const rawControls = Array.isArray(props.controls) ? props.controls : [];
    const { rendered, cellCount } = renderPairedModuleControls(rawControls, renderNode);
    return (
      <ModuleFaceplate
        id={props.id}
        name={props.name}
        accent={props.accent}
        stageType={props.stageType}
        rawBypassed={props.bypassed}
        controls={rendered}
        cellCount={cellCount}
        statementId={statementId}
      />
    );
  },
});

export const Note = defineComponent({
  name: "Note",
  description:
    "Concise one-line audio engineering rationale chip explaining why a DSP stage or live edit patch was wired.",
  props: z.object({
    tag: z.string(),
    detail: z.string(),
  }),
  component: ({ props }) => (
    <div className="flex shrink-0 items-center gap-1.5 rounded border border-[#2a2e38] bg-[#14161b] px-2 py-0.5">
      <span className="font-mono-tech shrink-0 text-[9px] font-semibold tracking-wider text-amber-300 uppercase">
        {props.tag}
      </span>
      <span className="whitespace-nowrap text-[10.5px] text-[#bbb6ac]">
        {props.detail}
      </span>
    </div>
  ),
});

export const Groove = defineComponent({
  name: "Groove",
  description:
    "Procedural 4-bar stereo musical beat & synth loop compiled directly into a fresh WebAudio AudioBuffer! Emit this as the 6th argument of Rack(..., source) whenever the user asks to create original music, a beat, a game soundtrack, or a musical vibe (e.g. 'overcooked music', 'lo-fi hip hop', '8-bit boss battle', 'cafe bossa nova'). Omit Groove when only processing or fixing the currently loaded audio clip.",
  props: z.object({
    title: z.string(),
    bpm: z.number(),
    instrument: z.enum(GROOVE_INSTRUMENTS),
    drumStyle: z.enum(GROOVE_DRUM_STYLES),
    melody: z.string(),
    bass: z.string(),
    chords: z.string(),
    swing: z.number(),
  }),
  component: ({ props }) => (
    <span className="font-mono-tech inline-flex shrink-0 items-center gap-1.5 rounded border border-cyan-400/45 bg-cyan-500/14 px-2 py-0.5 text-[9px] font-semibold tracking-wider text-cyan-200 uppercase">
      <span className="h-1.5 w-1.5 rounded-full bg-cyan-300 shadow-[0_0_6px_rgba(34,211,238,0.9)]" />
      <span>
        GROOVE · {Math.round(props.bpm)} BPM · {props.instrument} / {props.drumStyle}
      </span>
    </span>
  ),
});

export const Rack = defineComponent({
  name: "Rack",
  description:
    "Root 500-series outboard studio rack chassis holding ordered signal-chain Modules compiled directly into WebAudio nodes, optional engineering Notes, and an optional procedural Groove music generator source.",
  props: z.object({
    title: z.string(),
    subtitle: z.string(),
    signalTag: z.string(),
    modules: z.array(Module.ref),
    notes: z.array(Note.ref).optional(),
    source: z.optional(Groove.ref),
  }),
  component: ({ props, renderNode }) => {
    const { compiledGraph, liveNodeCount, isStreaming } = useRackRuntime();

    return (
      <div className="relative flex h-full flex-col overflow-hidden rounded-xl border border-[#2c303a] bg-[#14161b] shadow-[0_20px_46px_-20px_rgba(0,0,0,0.85)]">
        <div className="flex min-h-0 flex-1">
          {/* Left 500-series lunchbox rail */}
          <div
            aria-hidden="true"
            className="rack-rail hidden w-3.5 shrink-0 flex-col items-center justify-around py-4 sm:flex"
          >
            {Array.from({ length: 7 }).map((_, i) => (
              <span
                key={i}
                className="h-2.5 w-1.5 rounded-full border border-white/5 bg-[#0b0c0f]"
              />
            ))}
          </div>

          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {/* Compact Rack Bay Header (34px) */}
            <div className="relative flex h-[34px] shrink-0 items-center justify-between gap-3 overflow-hidden border-b border-[#252932] bg-gradient-to-b from-[#1d2027] to-[#17191f] px-3">
              {isStreaming && (
                <div
                  aria-hidden="true"
                  className="prompt-scan-bar pointer-events-none absolute top-0 left-0 h-[2px] w-2/5 bg-gradient-to-r from-transparent via-amber-400 to-emerald-400"
                />
              )}
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    isStreaming
                      ? "animate-led-pulse bg-emerald-400 shadow-[0_0_10px_rgba(16,185,129,0.95)]"
                      : "bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.9)]"
                  }`}
                />
                <h2 className="font-display shrink-0 text-[13px] font-bold tracking-tight text-[#f4f1ea]">
                  {props.title}
                </h2>
                <span className="hidden truncate text-[11px] text-[#9b978f] lg:inline">
                  — {props.subtitle}
                </span>
              </div>

              <div className="font-mono-tech flex shrink-0 items-center gap-2 text-[9.5px]">
                {props.source && renderNode(props.source)}
                {isStreaming && (
                  <span className="flex items-center gap-1 rounded border border-amber-400/55 bg-amber-500/18 px-2 py-0.5 font-semibold tracking-wider text-amber-200 uppercase">
                    <span className="h-1.5 w-1.5 animate-ping rounded-full bg-amber-300" />
                    REWIRING LIVE...
                  </span>
                )}
                <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-semibold tracking-wider text-emerald-300 uppercase">
                  {compiledGraph.stages.length} STAGES · {liveNodeCount} LIVE NODES
                </span>
                <span className="hidden rounded border border-[#303540] bg-[#111317] px-2 py-0.5 tracking-[0.1em] text-amber-300/90 uppercase xl:inline">
                  {props.signalTag}
                </span>
              </div>
            </div>

            {/* Animated SVG Patch Cable Signal-Flow Rail (34px) */}
            <SignalFlowPatchRail />

            {/* Single-Row Horizontal 500-Series Module Bay (Crisp ~320px modules, 100% above the fold!) */}
            <div className="flex min-h-0 flex-1 flex-nowrap gap-2 overflow-x-auto px-3 py-2">
              {renderNode(props.modules)}
            </div>

            {/* Compact Engineering Notes Strip (30px) with smooth right-edge fade (NEVER mid-letter slice!) */}
            {props.notes && props.notes.length > 0 && (
              <div className="flex h-[30px] shrink-0 items-center gap-2 border-t border-[#232730] bg-[#101216] px-3">
                <span className="font-mono-tech shrink-0 text-[8.5px] font-semibold tracking-[0.14em] text-[#787c87] uppercase">
                  NOTES
                </span>
                <div className="relative min-w-0 flex-1 overflow-hidden">
                  <div className="notes-scroll flex items-center gap-1.5 overflow-x-auto pr-8">
                    {renderNode(props.notes)}
                  </div>
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-[#101216] via-[#101216]/85 to-transparent"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Right 500-series lunchbox rail */}
          <div
            aria-hidden="true"
            className="rack-rail hidden w-3.5 shrink-0 flex-col items-center justify-around py-4 sm:flex"
          >
            {Array.from({ length: 7 }).map((_, i) => (
              <span
                key={i}
                className="h-2.5 w-1.5 rounded-full border border-white/5 bg-[#0b0c0f]"
              />
            ))}
          </div>
        </div>
      </div>
    );
  },
});

export const rackLibrary = createLibrary({
  id: "racksmith-dsp-rack",
  root: "Rack",
  components: [Rack, Module, Knob, Toggle, Meter, Note, Groove],
  componentGroups: [
    {
      name: "Dynamic WebAudio Chassis",
      components: ["Rack", "Module", "Note", "Groove"],
      notes: [
        "Always start with root = Rack(title, subtitle, signalTag, [modules...], [notes...]) — or pass a 6th argument `groove` when composing brand-new original music/beats!",
        "Every Module compiles directly into real WebAudio nodes in exact series order.",
      ],
    },
    {
      name: "Controls & Telemetry",
      components: ["Knob", "Toggle", "Meter"],
      notes: [
        "Bind every Knob value and Toggle value to a unique reactive $variable.",
        "Bind every Module bypassed prop to a unique reactive boolean like $bypassHpf = false.",
      ],
    },
  ],
});

export const library = rackLibrary;
export default rackLibrary;
