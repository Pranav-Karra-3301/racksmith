import { createLibrary, defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { z } from "zod/v4";
import { dspEngine } from "../audio/dspEngine";
import {
  type CompiledGraphSpec,
  type DspStageType,
  evaluateCompiledTransferCurveDb,
} from "../audio/graphCompiler";
import { ModuleScope } from "../components/ModuleScope";
import {
  ACCENT_TOKENS,
  type ModuleAccent,
  ModuleVisualContext,
  useModuleVisual,
  useRackRuntime,
} from "./rack-context";
import {
  COMPONENT_DESCRIPTIONS,
  groovePropsSchema,
  MODULE_ACCENTS,
  makeKnobProps,
  makeToggleProps,
  meterPropsSchema,
  notePropsSchema,
  RACK_COMPONENT_GROUPS,
  VALID_DSP_STAGE_SET,
} from "./rack-schema";
import { SKIN_BY_ID } from "./skins";

type MeterSource = "input" | "output" | "gr" | "hum";

const STAGE_LABEL: Record<DspStageType, string> = {
  highpass: "BIQUAD HPF",
  lowpass: "BIQUAD LPF",
  notch: "NOTCH",
  peaking: "BELL EQ",
  lowshelf: "LOW SHELF",
  highshelf: "HIGH SHELF",
  bandpass: "BANDPASS",
  eq3: "3-BAND EQ",
  saturator: "TAPE SAT",
  compressor: "DYNAMICS",
  delay: "FEEDBACK DELAY",
  reverb: "HALL REVERB",
  chorus: "BBD CHORUS",
  lofi: "LO-FI DECK",
  gain: "GAIN BUS",
};

function clampVal(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function quantize(v: number, min: number, max: number, step: number): number {
  const s = step > 0 ? step : 1;
  const clamped = clampVal(v, min, max);
  return Number((Math.round(clamped / s) * s).toFixed(4));
}

function formatKnobReadout(value: number, unit: string, step: number): string {
  if (!Number.isFinite(value)) return `-- ${unit}`.trim();
  if (unit === "Hz" && Math.abs(value) >= 1000) return `${(value / 1000).toFixed(2)}k`;
  const decimals = step < 1 ? 1 : 0;
  const sign = unit === "dB" && value > 0 ? "+" : "";
  const suffix = unit === ":1" ? ":1" : unit ? ` ${unit}` : "";
  return `${sign}${value.toFixed(decimals)}${suffix}`;
}

function polarToCartesian(cx: number, cy: number, r: number, deg: number) {
  const rad = ((deg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeArc(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const start = polarToCartesian(cx, cy, r, endDeg);
  const end = polarToCartesian(cx, cy, r, startDeg);
  const large = endDeg - startDeg <= 180 ? "0" : "1";
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${large} 0 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

function extractBindingVarName(rawValue: unknown): string | null {
  if (!rawValue || typeof rawValue !== "object") return null;
  const r = rawValue as { name?: unknown; n?: unknown; bindingName?: unknown };
  for (const cand of [r.name, r.n, r.bindingName]) {
    if (typeof cand === "string" && cand.startsWith("$")) return cand;
  }
  return null;
}

const KNOB_TICKS = Array.from({ length: 13 }, (_, idx) => {
  const deg = -135 + (idx / 12) * 270;
  const p1 = polarToCartesian(44, 44, 38.5, deg);
  const p2 = polarToCartesian(44, 44, idx % 3 === 0 ? 42.5 : 41, deg);
  return { id: `tick-${idx}`, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, major: idx % 3 === 0 };
});

/* -------------------------------------------------------------------------- */
/*  Auto-Scaled Machined Rotary Hardware Encoder (Knob)                       */
/* -------------------------------------------------------------------------- */

function RotaryKnobView({
  param,
  label,
  unit,
  min,
  max,
  step,
  rawValue,
}: {
  param: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  rawValue: unknown;
}) {
  const uid = useId();
  const field = useStateField(param, rawValue);
  const { accent, bypassed, controlCount } = useModuleVisual();
  const { patchedIds, declaredDefaults, rawBypass, registerVarSetter, skin } = useRackRuntime();

  const varName = useMemo(() => extractBindingVarName(rawValue), [rawValue]);
  const isPatched = Boolean(varName && patchedIds.has(varName));
  const [dragging, setDragging] = useState(false);

  const safeMin = Number.isFinite(min) ? min : 0;
  const safeMax = Number.isFinite(max) && max > safeMin ? max : safeMin + 100;
  const safeStep = Number.isFinite(step) && step > 0 ? step : 1;

  const currentVal =
    typeof field.value === "number" && Number.isFinite(field.value)
      ? clampVal(field.value, safeMin, safeMax)
      : safeMin;

  const setValueRef = useRef(field.setValue);
  setValueRef.current = field.setValue;

  useEffect(() => {
    if (!varName) return;
    return registerVarSetter(varName, (nextVal) => {
      setValueRef.current(quantize(nextVal, safeMin, safeMax, safeStep));
    });
  }, [varName, safeMin, safeMax, safeStep, registerVarSetter]);

  const defaultResetVal = useMemo(() => {
    if (varName && typeof declaredDefaults[varName] === "number") {
      return clampVal(declaredDefaults[varName] as number, safeMin, safeMax);
    }
    return currentVal;
  }, [varName, declaredDefaults, safeMin, safeMax, currentVal]);

  const dragRef = useRef<{ startY: number; startVal: number } | null>(null);
  const norm = (currentVal - safeMin) / (safeMax - safeMin);
  const startAngle = -135;
  const endAngle = 135;
  const valueAngle = startAngle + norm * 270;
  const zeroNorm = safeMin < 0 && safeMax > 0 ? -safeMin / (safeMax - safeMin) : 0;
  const zeroAngle = startAngle + zeroNorm * 270;

  const pal = SKIN_BY_ID[skin].canvas;
  const tokens = ACCENT_TOKENS[accent] ?? ACCENT_TOKENS.amber;
  const dimmed = bypassed || rawBypass;
  const arcColor = dimmed
    ? "#5b606e"
    : pal.winampBars
      ? pal.scopeWave
      : skin === "te-silver" && accent === "amber"
        ? "#ff5500"
        : tokens.hex;

  const isHero = controlCount <= 2;
  const sizeCls = isHero ? "hw-knob-hero" : "hw-knob-grid";

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    dragRef.current = { startY: e.clientY, startVal: currentVal };
  };

  const moveDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dy = dragRef.current.startY - e.clientY;
    const sensitivity = e.shiftKey ? 520 : 155;
    const next = quantize(
      dragRef.current.startVal + (dy / sensitivity) * (safeMax - safeMin),
      safeMin,
      safeMax,
      safeStep,
    );
    if (next !== currentVal) field.setValue(next);
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const mult = e.shiftKey ? 5 : 1;
    if (e.key === "ArrowUp" || e.key === "ArrowRight") {
      e.preventDefault();
      field.setValue(quantize(currentVal + safeStep * mult, safeMin, safeMax, safeStep));
    } else if (e.key === "ArrowDown" || e.key === "ArrowLeft") {
      e.preventDefault();
      field.setValue(quantize(currentVal - safeStep * mult, safeMin, safeMax, safeStep));
    } else if (e.key === "Home") {
      e.preventDefault();
      field.setValue(safeMin);
    } else if (e.key === "End") {
      e.preventDefault();
      field.setValue(safeMax);
    }
  };

  const pointerTip = polarToCartesian(44, 44, 21, valueAngle);
  const pointerBase = polarToCartesian(44, 44, 9, valueAngle);

  return (
    <div className="group flex flex-col items-center justify-center select-none">
      <div
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={safeMin}
        aria-valuemax={safeMax}
        aria-valuenow={currentVal}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={() => field.setValue(defaultResetVal)}
        onKeyDown={handleKeyDown}
        title={`${label} — drag vertically (Shift = fine, double-click = reset)`}
        className={`relative flex ${sizeCls} touch-none cursor-ns-resize items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70`}
      >
        <svg aria-hidden="true" viewBox="0 0 88 88" className="h-full w-full overflow-visible">
          <defs>
            <radialGradient id={`cap-${uid}`} cx="36%" cy="30%" r="72%">
              <stop offset="0%" stopColor={pal.knobCapHi} />
              <stop offset="100%" stopColor={pal.knobCapLo} />
            </radialGradient>
          </defs>

          {/* Outer calibration tick marks */}
          {KNOB_TICKS.map((t) => (
            <line
              key={t.id}
              x1={t.x1}
              y1={t.y1}
              x2={t.x2}
              y2={t.y2}
              stroke={pal.knobTick}
              strokeWidth={t.major ? 1.5 : 1}
              strokeLinecap="round"
            />
          ))}

          <path
            d={describeArc(44, 44, 33, startAngle, endAngle)}
            fill="none"
            stroke={pal.knobTrack}
            strokeWidth="4.5"
            strokeLinecap="round"
          />

          {Math.abs(valueAngle - zeroAngle) > 1.5 && (
            <path
              d={describeArc(
                44,
                44,
                33,
                Math.min(zeroAngle, valueAngle),
                Math.max(zeroAngle, valueAngle),
              )}
              fill="none"
              stroke={arcColor}
              strokeWidth="4.5"
              strokeLinecap="round"
            />
          )}

          {/* Machined knob skirt & cap */}
          <circle
            cx="44"
            cy="44"
            r="26"
            fill={`url(#cap-${uid})`}
            stroke={dragging ? arcColor : isPatched ? "#34d399" : pal.knobRim}
            strokeWidth={dragging || isPatched ? "2" : "1.25"}
          />
          <circle
            cx="44"
            cy="44"
            r="21.5"
            fill="none"
            stroke={pal.isLight ? "rgba(255,255,255,0.65)" : "rgba(255,255,255,0.08)"}
            strokeWidth="1"
          />
          <line
            x1={pointerBase.x}
            y1={pointerBase.y}
            x2={pointerTip.x}
            y2={pointerTip.y}
            stroke={dimmed ? "#848996" : pal.knobPointer}
            strokeWidth="2.8"
            strokeLinecap="round"
          />
        </svg>
      </div>

      <span className="hw-text-secondary mt-0.5 max-w-[92px] truncate text-center text-[8.5px] font-semibold tracking-[0.09em] uppercase">
        {label}
      </span>
      <span
        className={`font-mono-tech mt-0.5 rounded border px-1.5 py-[1px] text-[9.5px] font-medium leading-tight ${
          dragging
            ? "border-amber-400/70 bg-amber-500/18 text-amber-400"
            : isPatched
              ? "border-emerald-400/70 bg-emerald-500/18 text-emerald-400"
              : "rack-well hw-text-primary"
        }`}
      >
        {formatKnobReadout(currentVal, unit, safeStep)}
      </span>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Machined Vertical Studio Channel Fader (First-Class OpenUI Fader)         */
/* -------------------------------------------------------------------------- */

const FADER_TICKS = [0, 20, 40, 50, 60, 80, 100] as const;

function VerticalFaderView({
  param,
  label,
  unit,
  min,
  max,
  step,
  rawValue,
}: {
  param: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  rawValue: unknown;
}) {
  const field = useStateField(param, rawValue);
  const { accent, bypassed, controlCount } = useModuleVisual();
  const { patchedIds, declaredDefaults, rawBypass, registerVarSetter, skin } = useRackRuntime();

  const varName = useMemo(() => extractBindingVarName(rawValue), [rawValue]);
  const isPatched = Boolean(varName && patchedIds.has(varName));
  const [dragging, setDragging] = useState(false);
  const trackRef = useRef<HTMLDivElement | null>(null);

  const safeMin = Number.isFinite(min) ? min : 0;
  const safeMax = Number.isFinite(max) && max > safeMin ? max : safeMin + 100;
  const safeStep = Number.isFinite(step) && step > 0 ? step : 1;

  const currentVal =
    typeof field.value === "number" && Number.isFinite(field.value)
      ? clampVal(field.value, safeMin, safeMax)
      : safeMin;

  const setValueRef = useRef(field.setValue);
  setValueRef.current = field.setValue;

  useEffect(() => {
    if (!varName) return;
    return registerVarSetter(varName, (nextVal) => {
      setValueRef.current(quantize(nextVal, safeMin, safeMax, safeStep));
    });
  }, [varName, safeMin, safeMax, safeStep, registerVarSetter]);

  const defaultResetVal = useMemo(() => {
    if (varName && typeof declaredDefaults[varName] === "number") {
      return clampVal(declaredDefaults[varName] as number, safeMin, safeMax);
    }
    return currentVal;
  }, [varName, declaredDefaults, safeMin, safeMax, currentVal]);

  const norm = (currentVal - safeMin) / (safeMax - safeMin);
  const pal = SKIN_BY_ID[skin].canvas;
  const tokens = ACCENT_TOKENS[accent] ?? ACCENT_TOKENS.amber;
  const dimmed = bypassed || rawBypass;
  const fillColor = dimmed
    ? "#5b606e"
    : pal.winampBars
      ? pal.scopeWave
      : skin === "te-silver" && accent === "amber"
        ? "#ff5500"
        : tokens.hex;

  const isHero = controlCount <= 2;
  const trackHeightCls = isHero ? "hw-fader-hero" : "hw-fader-grid";

  const updateFromClientY = (clientY: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 12;
    const usable = Math.max(12, rect.height - pad * 2);
    const yNorm = 1 - clampVal((clientY - (rect.top + pad)) / usable, 0, 1);
    const next = quantize(safeMin + yNorm * (safeMax - safeMin), safeMin, safeMax, safeStep);
    if (next !== currentVal) field.setValue(next);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    updateFromClientY(e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    updateFromClientY(e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const mult = e.shiftKey ? 5 : 1;
    if (e.key === "ArrowUp" || e.key === "ArrowRight") {
      e.preventDefault();
      field.setValue(quantize(currentVal + safeStep * mult, safeMin, safeMax, safeStep));
    } else if (e.key === "ArrowDown" || e.key === "ArrowLeft") {
      e.preventDefault();
      field.setValue(quantize(currentVal - safeStep * mult, safeMin, safeMax, safeStep));
    } else if (e.key === "Home") {
      e.preventDefault();
      field.setValue(safeMin);
    } else if (e.key === "End") {
      e.preventDefault();
      field.setValue(safeMax);
    }
  };

  return (
    <div className="flex flex-col items-center justify-center select-none">
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-orientation="vertical"
        aria-valuemin={safeMin}
        aria-valuemax={safeMax}
        aria-valuenow={currentVal}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={() => field.setValue(defaultResetVal)}
        onKeyDown={handleKeyDown}
        title={`${label} fader — drag vertically (double-click to reset)`}
        className={`relative flex ${trackHeightCls} w-[48px] touch-none cursor-ns-resize items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70`}
      >
        {/* Calibration ticks flanking the rail */}
        <div className="pointer-events-none absolute inset-y-[12px] inset-x-0 flex flex-col justify-between">
          {FADER_TICKS.map((t) => (
            <div key={`ft-${t}`} className="flex items-center justify-between px-1">
              <span
                className={`block h-px ${t === 50 ? "w-2.5 opacity-70" : "w-1.5 opacity-35"}`}
                style={{ backgroundColor: pal.knobTick }}
              />
              <span
                className={`block h-px ${t === 50 ? "w-2.5 opacity-70" : "w-1.5 opacity-35"}`}
                style={{ backgroundColor: pal.knobTick }}
              />
            </div>
          ))}
        </div>

        {/* Recessed fader slot */}
        <div
          className="relative h-[calc(100%-16px)] w-[8px] overflow-hidden rounded-full border"
          style={{
            backgroundColor: "var(--fader-slot)",
            borderColor: "var(--well-border)",
          }}
        >
          <div
            className="absolute right-0 bottom-0 left-0 rounded-full transition-[background-color]"
            style={{
              height: `${Math.round(norm * 100)}%`,
              backgroundColor: fillColor,
              opacity: dimmed ? 0.35 : 0.78,
            }}
          />
        </div>

        {/* Machined concave fader cap */}
        <div
          className={`fader-cap pointer-events-none absolute left-1/2 flex h-[22px] w-[30px] -translate-x-1/2 translate-y-1/2 items-center justify-center rounded-[3px] border ${
            dragging ? "border-amber-400" : isPatched ? "border-emerald-400" : "hw-border"
          }`}
          style={{ bottom: `calc(12px + (100% - 24px) * ${norm.toFixed(4)})` }}
        >
          <span
            className="h-[2px] w-[20px] rounded-full"
            style={{ backgroundColor: dimmed ? "#6c7280" : "var(--fader-line)" }}
          />
        </div>
      </div>

      <span className="hw-text-secondary mt-1 max-w-[84px] truncate text-center text-[8.5px] font-semibold tracking-[0.09em] uppercase">
        {label}
      </span>
      <span
        className={`font-mono-tech mt-0.5 rounded border px-1.5 py-[1px] text-[9.5px] font-medium leading-tight ${
          dragging
            ? "border-amber-400/70 bg-amber-500/18 text-amber-400"
            : isPatched
              ? "border-emerald-400/70 bg-emerald-500/18 text-emerald-400"
              : "rack-well hw-text-primary"
        }`}
      >
        {formatKnobReadout(currentVal, unit, safeStep)}
      </span>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Hardware Toggle Switch                                                    */
/* -------------------------------------------------------------------------- */

function ToggleSwitchView({
  param,
  label,
  onLabel,
  offLabel,
  rawValue,
}: {
  param: string;
  label: string;
  onLabel: string;
  offLabel: string;
  rawValue: unknown;
}) {
  const field = useStateField(param, rawValue);
  const { bypassed } = useModuleVisual();
  const { patchedIds, rawBypass } = useRackRuntime();
  const varName = useMemo(() => extractBindingVarName(rawValue), [rawValue]);
  const isPatched = Boolean(varName && patchedIds.has(varName));
  const isOn = Boolean(field.value);
  const dimmed = bypassed || rawBypass;

  return (
    <div className="flex flex-col items-center justify-center gap-1 select-none">
      <button
        type="button"
        role="switch"
        aria-checked={isOn}
        onClick={() => field.setValue(!isOn)}
        className={`hw-button flex h-[34px] min-w-[76px] cursor-pointer items-center justify-center gap-1.5 border px-2.5 transition-all ${
          isPatched
            ? "border-emerald-400/80"
            : isOn && !dimmed
              ? "border-amber-400/65"
              : "hw-border"
        }`}
      >
        <span
          className={`h-2 w-2 rounded-full ${
            isOn && !dimmed ? "bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.9)]" : "bg-[#565c6a]"
          }`}
        />
        <span className="font-mono-tech hw-text-primary text-[9.5px] font-semibold tracking-wider uppercase">
          {isOn ? onLabel : offLabel}
        </span>
      </button>
      <span className="hw-text-secondary max-w-[84px] truncate text-center text-[8.5px] font-semibold tracking-[0.09em] uppercase">
        {label}
      </span>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Backlit Curved Analog VU Needle Meter (for Compressor Gain Reduction)     */
/* -------------------------------------------------------------------------- */

const VU_MARKS = [
  { label: "-20", deg: -42, danger: true },
  { label: "-10", deg: -24, danger: true },
  { label: "-6", deg: -7, danger: false },
  { label: "-3", deg: 14, danger: false },
  { label: "0", deg: 40, danger: false },
] as const;

function AnalogVuMeter({ label }: { label: string }) {
  const { bypassed, stageId } = useModuleVisual();
  const { rawBypass, skin } = useRackRuntime();
  const needleRef = useRef<SVGGElement | null>(null);
  const readoutRef = useRef<HTMLSpanElement | null>(null);
  const smoothGrRef = useRef(0);

  const ctxRef = useRef({ bypassed, stageId, rawBypass });
  ctxRef.current = { bypassed, stageId, rawBypass };

  useEffect(() => {
    let rafId = 0;
    const tick = () => {
      const { bypassed: byp, stageId: sid, rawBypass: raw } = ctxRef.current;
      const tel = dspEngine.getTelemetry();
      const dimmed = byp || raw;
      const rawGr = tel.isPlaying && !dimmed ? (tel.stageGrDb[sid] ?? tel.gainReductionDb) : 0;

      // Physically damped analog needle ballistics (fast attack, smooth VU release)
      const prev = smoothGrRef.current;
      const next = rawGr > prev ? prev + (rawGr - prev) * 0.42 : prev + (rawGr - prev) * 0.14;
      smoothGrRef.current = next;

      // 0 dB rests at +40° (right); -18 dB deflects left to -42°
      const norm = clampVal(next / 18, 0, 1);
      const deg = 40 - norm * 82;
      if (needleRef.current) {
        needleRef.current.style.transform = `rotate(${deg.toFixed(2)}deg)`;
      }
      if (readoutRef.current) {
        readoutRef.current.textContent = next > 0.15 ? `-${next.toFixed(1)} dB` : "0.0 dB";
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const pal = SKIN_BY_ID[skin].canvas;
  const dimmed = bypassed || rawBypass;

  return (
    <div
      className={`flex flex-col items-center justify-center select-none ${dimmed ? "opacity-50" : ""}`}
    >
      <div
        className="hw-vu-dial relative overflow-hidden rounded-[6px] border shadow-inner"
        style={{
          borderColor: "var(--well-border)",
          background: `linear-gradient(180deg, ${pal.vuFaceHi} 0%, ${pal.vuFaceLo} 100%)`,
          boxShadow: `inset 0 2px 10px ${pal.vuGlow}, inset 0 0 0 1px rgba(0,0,0,0.35)`,
        }}
      >
        <svg aria-hidden="true" viewBox="0 0 184 78" className="h-full w-full">
          {/* Danger arc (-20 to -6) */}
          <path
            d={describeArc(92, 102, 78, -42, -7)}
            fill="none"
            stroke={pal.vuDanger}
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          {/* Safe arc (-6 to 0) */}
          <path
            d={describeArc(92, 102, 78, -7, 40)}
            fill="none"
            stroke={pal.vuScale}
            strokeWidth="1.7"
            strokeLinecap="round"
            opacity="0.78"
          />

          {/* Wide, airy calibrated ticks & numbers */}
          {VU_MARKS.map((m) => {
            const inner = polarToCartesian(92, 102, 70, m.deg);
            const outer = polarToCartesian(92, 102, 80, m.deg);
            const txt = polarToCartesian(92, 102, 58, m.deg);
            return (
              <g key={m.label}>
                <line
                  x1={inner.x}
                  y1={inner.y}
                  x2={outer.x}
                  y2={outer.y}
                  stroke={m.danger ? pal.vuDanger : pal.vuScale}
                  strokeWidth="1.4"
                />
                <text
                  x={txt.x}
                  y={txt.y + 3}
                  textAnchor="middle"
                  fontSize="8.5"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="700"
                  fill={m.danger ? pal.vuDanger : pal.vuScale}
                >
                  {m.label}
                </text>
              </g>
            );
          })}

          <text
            x="92"
            y="67"
            textAnchor="middle"
            fontSize="7.5"
            fontFamily="Space Grotesk, sans-serif"
            fontWeight="700"
            letterSpacing="1.8"
            fill={pal.vuScale}
            opacity="0.65"
          >
            GR · VU
          </text>

          {/* Physically pivoted needle */}
          <g
            ref={needleRef}
            style={{
              transformOrigin: "92px 102px",
              transform: "rotate(40deg)",
            }}
          >
            <line
              x1="92"
              y1="102"
              x2="92"
              y2="16"
              stroke={pal.vuNeedle}
              strokeWidth="2.1"
              strokeLinecap="round"
            />
          </g>
          <circle cx="92" cy="102" r="7" fill={pal.vuScale} opacity="0.85" />
        </svg>
      </div>

      <div className="mt-1 flex items-center gap-1.5">
        <span className="hw-text-secondary text-[8px] font-semibold tracking-[0.1em] uppercase">
          {label}
        </span>
        <span ref={readoutRef} className="font-mono-tech hw-text-primary text-[9px] font-semibold">
          0.0 dB
        </span>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Unified High-Res LED Meter (Single or Auto-Paired Dual Bridge)            */
/* -------------------------------------------------------------------------- */

const HERO_SEGMENTS = 16;
const COMPACT_SEGMENTS = 12;

interface MeterChannel {
  label: string;
  source: MeterSource;
}

function readMeterSample(
  source: MeterSource,
  tel: ReturnType<typeof dspEngine.getTelemetry>,
  graph: CompiledGraphSpec,
  dimmed: boolean,
): { level01: number; displayText: string } {
  if (source === "hum") {
    const db = dimmed
      ? 0
      : tel.isPlaying
        ? Math.max(0, tel.preHumDb - tel.postHumDb)
        : Math.max(0, -evaluateCompiledTransferCurveDb(60, graph));
    return {
      level01: clampVal(db / 26, 0, 1),
      displayText: db > 0.5 ? `-${Math.round(db)} dB` : "0 dB",
    };
  }
  if (source === "gr") {
    const gr = tel.isPlaying && !dimmed ? tel.gainReductionDb : 0;
    return {
      level01: clampVal(gr / 18, 0, 1),
      displayText: gr > 0.2 ? `-${gr.toFixed(1)}` : "0.0",
    };
  }
  if (!tel.isPlaying) return { level01: 0, displayText: "-∞" };
  const db = source === "input" ? tel.inputDb : tel.outputDb;
  return {
    level01: clampVal((db + 54) / 54, 0, 1),
    displayText: db <= -55 ? "-∞" : `${db.toFixed(1)}`,
  };
}

function paintColumn(
  segs: Array<HTMLDivElement | null>,
  source: MeterSource,
  litCount: number,
  peakIdx: number,
  isPlaying: boolean,
  dimmed: boolean,
  winampMode: boolean,
) {
  const total = segs.length;
  for (let i = 0; i < total; i++) {
    const el = segs[i];
    if (!el) continue;
    const fromBottom = total - 1 - i;
    const isLit = fromBottom < litCount;
    const isPeak = isPlaying && peakIdx > 0 && fromBottom === peakIdx;
    if (!isLit && !isPeak) {
      el.style.backgroundColor = winampMode ? "#0d1610" : "#1c2029";
      el.style.boxShadow = "none";
      continue;
    }
    if (winampMode && isPeak && !isLit) {
      el.style.backgroundColor = "#f8fafc";
      el.style.boxShadow = "0 0 4px rgba(255,255,255,0.8)";
      continue;
    }
    const frac = fromBottom / Math.max(1, total - 1);
    let color = winampMode ? "#00ff41" : "#10b981";
    if (source === "gr") color = frac > 0.65 ? "#f59e0b" : "#22d3ee";
    else if (source === "hum") color = dimmed ? "#4a505d" : winampMode ? "#00ff41" : "#2dd4bf";
    else if (frac >= 0.84) color = winampMode ? "#ff3b30" : "#ef4444";
    else if (frac >= 0.58) color = winampMode ? "#ffde00" : "#f59e0b";
    el.style.backgroundColor = color;
    el.style.boxShadow = isPeak ? `0 0 5px ${color}` : "none";
  }
}

function StudioMeter({ channels }: { channels: MeterChannel[] }) {
  const { bypassed, controlCount } = useModuleVisual();
  const { rawBypass, compiledGraph, skin } = useRackRuntime();
  const dimmed = bypassed || rawBypass;

  const isHero = controlCount <= 2;
  const segCount = isHero ? HERO_SEGMENTS : COMPACT_SEGMENTS;

  const dimmedRef = useRef(dimmed);
  dimmedRef.current = dimmed;
  const graphRef = useRef(compiledGraph);
  graphRef.current = compiledGraph;
  const skinRef = useRef(skin);
  skinRef.current = skin;
  const channelsRef = useRef(channels);
  channelsRef.current = channels;
  const segCountRef = useRef(segCount);
  segCountRef.current = segCount;

  const segCols = useRef<Array<Array<HTMLDivElement | null>>>(channels.map(() => []));
  const readouts = useRef<Array<HTMLSpanElement | null>>([]);
  const smooth = useRef<number[]>(channels.map(() => 0));
  const peaks = useRef<number[]>(channels.map(() => 0));

  useEffect(() => {
    let rafId = 0;
    const tick = () => {
      const tel = dspEngine.getTelemetry();
      const isDim = dimmedRef.current;
      const list = channelsRef.current;
      const total = segCountRef.current;
      const winampMode = SKIN_BY_ID[skinRef.current].canvas.winampBars;

      for (let ci = 0; ci < list.length; ci++) {
        const ch = list[ci];
        if (!ch) continue;
        const sample = readMeterSample(ch.source, tel, graphRef.current, isDim);
        const prev = smooth.current[ci] ?? 0;
        const next =
          sample.level01 > prev
            ? prev + (sample.level01 - prev) * 0.55
            : prev + (sample.level01 - prev) * 0.14;
        smooth.current[ci] = next;
        peaks.current[ci] = tel.isPlaying
          ? Math.max(next, Math.max(0, (peaks.current[ci] ?? 0) - 0.008))
          : 0;

        const suppressed = isDim && ch.source !== "input";
        const lit = suppressed ? 0 : Math.round((tel.isPlaying ? next : sample.level01) * total);
        const pk =
          tel.isPlaying && !suppressed
            ? Math.min(total - 1, Math.round((peaks.current[ci] ?? 0) * total))
            : 0;
        paintColumn(
          (segCols.current[ci] ?? []).slice(0, total),
          ch.source,
          lit,
          pk,
          tel.isPlaying,
          isDim,
          winampMode,
        );
        const ro = readouts.current[ci];
        if (ro) ro.textContent = sample.displayText;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const isDual = channels.length > 1;
  const meterSlots = Array.from({ length: segCount }, (_, n) => ({
    slotId: `seg-${n}`,
    slotIdx: n,
  }));

  return (
    <div
      className={`flex flex-col items-center justify-center select-none ${dimmed && channels[0]?.source !== "input" ? "opacity-45" : ""}`}
    >
      <div className="rack-screen flex items-center gap-2 border px-2 py-1.5">
        {channels.map((ch, ci) => (
          <React.Fragment key={`${ch.source}-${ch.label}`}>
            {ci > 0 && <div className="hw-meter-divider w-px bg-white/[0.08]" />}
            <div className="flex flex-col gap-[2px] 2xl:gap-[3px]">
              {meterSlots.map(({ slotId, slotIdx }) => (
                <div
                  key={slotId}
                  ref={(el) => {
                    const col = segCols.current[ci] ?? [];
                    col[slotIdx] = el;
                    segCols.current[ci] = col;
                  }}
                  className={`rounded-[1px] bg-[#1a1e26] ${
                    isHero
                      ? isDual
                        ? "hw-meter-seg-hero w-4"
                        : "hw-meter-seg-hero w-6"
                      : isDual
                        ? "h-[3px] w-3.5"
                        : "h-[3px] w-5"
                  }`}
                />
              ))}
            </div>
          </React.Fragment>
        ))}
      </div>
      <span className="hw-text-secondary mt-1 max-w-[84px] truncate text-[8.5px] font-semibold tracking-[0.1em] uppercase">
        {isDual
          ? channels
              .map((c) =>
                c.source === "input" ? "IN" : c.source === "output" ? "OUT" : c.label.slice(0, 4),
              )
              .join(" / ")
          : channels[0]?.label}
      </span>
      <div className="font-mono-tech hw-text-primary flex items-center gap-1 text-[9.5px] font-medium leading-tight">
        {channels.map((ch, ci) => (
          <React.Fragment key={`${ch.source}-${ch.label}-val`}>
            {ci > 0 && <span className="hw-text-muted">·</span>}
            <span
              ref={(el) => {
                readouts.current[ci] = el;
              }}
            >
              {ch.source === "hum" ? "-14 dB" : ch.source === "gr" ? "0.0" : "-∞"}
            </span>
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  OpenUI Components (single schema source from rack-schema.ts)              */
/* -------------------------------------------------------------------------- */

export const Knob = defineComponent({
  name: "Knob",
  description: COMPONENT_DESCRIPTIONS.Knob,
  props: makeKnobProps(reactive(z.number())),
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

export const Fader = defineComponent({
  name: "Fader",
  description: COMPONENT_DESCRIPTIONS.Fader,
  props: makeKnobProps(reactive(z.number())),
  component: ({ props }) => (
    <VerticalFaderView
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
  description: COMPONENT_DESCRIPTIONS.Toggle,
  props: makeToggleProps(reactive(z.boolean())),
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
  description: COMPONENT_DESCRIPTIONS.Meter,
  props: meterPropsSchema,
  component: ({ props }) =>
    props.source === "gr" ? (
      <AnalogVuMeter label={props.label} />
    ) : (
      <StudioMeter channels={[{ label: props.label, source: props.source }]} />
    ),
});

function isMeterElement(item: unknown): item is { props: { label: string; source: MeterSource } } {
  if (!item || typeof item !== "object") return false;
  const el = item as { type?: string; typeName?: string; props?: { source?: unknown } };
  const s = el.props?.source;
  return (
    el.type === "element" &&
    el.typeName === "Meter" &&
    (s === "input" || s === "output" || s === "gr" || s === "hum")
  );
}

function renderPairedControls(
  raw: unknown[],
  renderNode: (v: unknown) => React.ReactNode,
): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  for (let i = 0; i < raw.length; i++) {
    const curr = raw[i];
    const next = raw[i + 1];
    if (
      isMeterElement(curr) &&
      isMeterElement(next) &&
      curr.props.source !== "gr" &&
      next.props.source !== "gr"
    ) {
      out.push(
        <StudioMeter
          key={`dual-${curr.props.source}-${next.props.source}`}
          channels={[
            { label: String(curr.props.label ?? curr.props.source), source: curr.props.source },
            { label: String(next.props.label ?? next.props.source), source: next.props.source },
          ]}
        />,
      );
      i += 1;
    } else {
      out.push(<React.Fragment key={`ctrl-${i}`}>{renderNode(curr)}</React.Fragment>);
    }
  }
  return out;
}

function ModuleFaceplate({
  id,
  name,
  accent,
  stageType,
  rawBypassed,
  controls,
  statementId,
}: {
  id: string;
  name: string;
  accent: ModuleAccent;
  stageType: string;
  rawBypassed: unknown;
  controls: React.ReactNode[];
  statementId?: string;
}) {
  const bypassField = useStateField(`bypass_${id}`, rawBypassed);
  const { patchedIds, patchGeneration, rawBypass, activeStageId, compiledGraph, skin } =
    useRackRuntime();
  const isBypassed = Boolean(bypassField.value);
  const tokens = ACCENT_TOKENS[accent] ?? ACCENT_TOKENS.amber;
  const isJustPatched = (statementId != null && patchedIds.has(statementId)) || patchedIds.has(id);
  const isFocused = activeStageId === id;
  const dimmed = isBypassed || rawBypass;

  const compiledStage = compiledGraph.stages.find((s) => s.id === id);
  const isUnsupported = Boolean(compiledStage?.unsupported) || !VALID_DSP_STAGE_SET.has(stageType);
  const safeType = VALID_DSP_STAGE_SET.has(stageType) ? (stageType as DspStageType) : null;
  const isWinamp = skin === "winamp";

  return (
    <ModuleVisualContext.Provider
      value={{ accent, bypassed: isBypassed, stageId: id, controlCount: controls.length }}
    >
      <section
        key={isJustPatched ? `${id}-patch-${patchGeneration}` : id}
        data-rack-module={id}
        data-stage-type={stageType}
        data-unsupported={isUnsupported ? "true" : "false"}
        data-patched={isJustPatched ? "true" : "false"}
        className={`rack-faceplate relative flex min-h-[224px] min-w-[186px] flex-1 basis-0 flex-col overflow-hidden border transition-all duration-200 ${
          isUnsupported
            ? "border-amber-400/65"
            : isJustPatched
              ? "rack-module-patched border-emerald-400/75"
              : isFocused
                ? "border-amber-400/75 shadow-[0_0_20px_rgba(245,158,11,0.22)]"
                : "hw-border"
        } ${dimmed ? "opacity-60" : "opacity-100"}`}
      >
        <div
          className={`h-[3px] w-full shrink-0 ${
            dimmed
              ? "bg-[#565c6a]"
              : isUnsupported
                ? "bg-amber-400"
                : isWinamp
                  ? "bg-[#00ff41]"
                  : tokens.stripClass
          }`}
        />

        <div className="hw-border flex h-[36px] shrink-0 items-center justify-between gap-1.5 border-b px-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h3 className="font-display hw-text-primary truncate text-[11px] font-bold tracking-[0.06em] uppercase">
                {name}
              </h3>
              {isUnsupported ? (
                <span className="font-mono-tech shrink-0 rounded border border-amber-400/70 bg-amber-500/20 px-1 text-[7.5px] font-bold text-amber-400 uppercase">
                  PASS
                </span>
              ) : isJustPatched ? (
                <span className="font-mono-tech shrink-0 rounded border border-emerald-400/50 bg-emerald-500/20 px-1 text-[7.5px] font-semibold text-emerald-400 uppercase">
                  NEW
                </span>
              ) : null}
            </div>
            <span className="font-mono-tech hw-text-muted block truncate text-[8px] tracking-[0.1em] uppercase">
              {isUnsupported
                ? `PASSTHROUGH · ${stageType}`
                : safeType
                  ? STAGE_LABEL[safeType]
                  : stageType}
            </span>
          </div>

          <button
            type="button"
            onClick={() => bypassField.setValue(!isBypassed)}
            title={isBypassed ? "Engage DSP stage" : "Bypass DSP stage"}
            className={`font-mono-tech flex shrink-0 cursor-pointer items-center gap-1 rounded border px-1.5 py-0.5 text-[8.5px] font-semibold tracking-wider uppercase ${
              dimmed
                ? "hw-chip hw-text-muted"
                : isUnsupported
                  ? "border-amber-400/50 bg-amber-500/15 text-amber-400"
                  : isWinamp
                    ? "border-[#00ff41]/55 bg-[#00ff41]/12 text-[#00ff41]"
                    : "border-emerald-500/45 bg-emerald-500/14 text-emerald-500"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                dimmed
                  ? "bg-[#5e6472]"
                  : isUnsupported
                    ? "bg-amber-400"
                    : isWinamp
                      ? "bg-[#00ff41] shadow-[0_0_6px_rgba(0,255,65,0.9)]"
                      : "bg-emerald-400 shadow-[0_0_6px_rgba(16,185,129,0.9)]"
              }`}
            />
            {isBypassed ? "BYP" : rawBypass ? "RAW" : isUnsupported ? "PASS" : "ON"}
          </button>
        </div>

        {/* Live Per-Module Visualizer Screen */}
        <ModuleScope
          stage={compiledStage}
          accent={accent}
          bypassed={isBypassed}
          unsupported={isUnsupported}
        />

        <div
          className={`hw-controls-grid grid flex-1 content-center place-items-center gap-x-2 ${
            controls.length === 1 ? "grid-cols-1" : "grid-cols-2"
          }`}
        >
          {controls.length % 2 === 1 && controls.length > 1
            ? controls.map((ctrl, idx) =>
                idx === controls.length - 1 ? (
                  <div key="odd-tail" className="col-span-2 flex justify-center">
                    {ctrl}
                  </div>
                ) : (
                  ctrl
                ),
              )
            : controls}
        </div>
      </section>
    </ModuleVisualContext.Provider>
  );
}

export const Module = defineComponent({
  name: "Module",
  description: COMPONENT_DESCRIPTIONS.Module,
  props: z.object({
    id: z.string(),
    name: z.string(),
    accent: z.enum(MODULE_ACCENTS),
    stageType: z.string(),
    bypassed: reactive(z.boolean()),
    controls: z.array(z.union([Knob.ref, Fader.ref, Toggle.ref, Meter.ref])),
  }),
  component: ({ props, renderNode, statementId }) => (
    <ModuleFaceplate
      id={props.id}
      name={props.name}
      accent={props.accent}
      stageType={props.stageType}
      rawBypassed={props.bypassed}
      controls={renderPairedControls(props.controls ?? [], renderNode)}
      statementId={statementId}
    />
  ),
});

export const Note = defineComponent({
  name: "Note",
  description: COMPONENT_DESCRIPTIONS.Note,
  props: notePropsSchema,
  component: ({ props, statementId }) => {
    const { patchedIds } = useRackRuntime();
    const isPatched = Boolean(statementId && patchedIds.has(statementId));
    return (
      <div
        className={`flex shrink-0 items-center gap-1.5 rounded border px-2 py-[3px] text-[10px] ${
          isPatched ? "border-emerald-400/65 bg-emerald-500/15" : "hw-chip"
        }`}
      >
        <span
          className={`font-mono-tech shrink-0 text-[8.5px] font-bold tracking-wider uppercase ${
            isPatched ? "text-emerald-400" : "text-amber-500"
          }`}
        >
          {props.tag}
        </span>
        <span className="hw-text-secondary whitespace-nowrap">{props.detail}</span>
      </div>
    );
  },
});

export const Groove = defineComponent({
  name: "Groove",
  description: COMPONENT_DESCRIPTIONS.Groove,
  props: groovePropsSchema,
  component: ({ props }) => (
    <div className="font-mono-tech flex shrink-0 items-center gap-1.5 rounded border border-cyan-500/45 bg-cyan-500/12 px-2 py-0.5 text-[9px] font-semibold tracking-wider text-cyan-400 uppercase">
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-cyan-400" />
      <span>GROOVE · {Math.round(props.bpm)} BPM</span>
      <span className="hidden opacity-85 sm:inline">
        · {props.instrument} / {props.drumStyle}
      </span>
    </div>
  ),
});

export const Rack = defineComponent({
  name: "Rack",
  description: COMPONENT_DESCRIPTIONS.Rack,
  props: z.object({
    title: z.string(),
    subtitle: z.string(),
    signalTag: z.string(),
    modules: z.array(Module.ref),
    notes: z.array(Note.ref).optional(),
    source: z.optional(Groove.ref),
  }),
  component: ({ props, renderNode }) => {
    const { rawBypass, isStreaming } = useRackRuntime();
    const hasNotes = Array.isArray(props.notes) && props.notes.length > 0;

    return (
      <div className="rack-faceplate flex h-full min-h-0 flex-col overflow-hidden border">
        <div className="hw-border flex shrink-0 items-center justify-between gap-2 border-b px-3 py-1.5">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                rawBypass
                  ? "bg-red-500"
                  : isStreaming
                    ? "animate-led-pulse bg-emerald-400"
                    : "bg-amber-400"
              }`}
            />
            <h2 className="font-display hw-text-primary shrink-0 text-[12.5px] font-bold tracking-tight">
              {props.title}
            </h2>
            {props.subtitle && (
              <span className="hw-text-muted hidden truncate text-[11px] md:inline">
                — {props.subtitle}
              </span>
            )}
          </div>
          {props.source && renderNode(props.source)}
        </div>

        <div className="flex min-h-0 flex-1 items-stretch gap-2 overflow-x-auto overflow-y-hidden p-2">
          {renderNode(props.modules)}
        </div>

        {hasNotes && (
          <div className="notes-scroll hw-border flex shrink-0 items-center gap-1.5 overflow-x-auto border-t px-2.5 py-1.5">
            {renderNode(props.notes)}
          </div>
        )}
      </div>
    );
  },
});

export const rackLibrary = createLibrary({
  root: "Rack",
  components: [Rack, Module, Knob, Fader, Toggle, Meter, Note, Groove],
  componentGroups: RACK_COMPONENT_GROUPS,
});
