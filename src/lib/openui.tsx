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
import { WszBitmapText } from "../components/WszBitmapText";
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
import type { SkinCanvasPalette } from "./skins";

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
  phaser: "4-STG PHASER",
  tremolo: "PUMP / PAN",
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
  const p1 = polarToCartesian(46, 46, 40.5, deg);
  const p2 = polarToCartesian(46, 46, idx % 3 === 0 ? 45 : 43.2, deg);
  return { id: `tick-${idx}`, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, major: idx % 3 === 0 };
});

const KNOB_FLUTES = Array.from({ length: 24 }, (_, idx) => {
  const deg = idx * 15;
  const p1 = polarToCartesian(46, 46, 25.5, deg);
  const p2 = polarToCartesian(46, 46, 28.4, deg);
  return { id: `flute-${idx}`, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y };
});

/* -------------------------------------------------------------------------- */
/*  3D Knurled Machined Rotary Hardware Encoder (Container-Queried Knob)      */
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
  const { accent, bypassed, controlCount, splitFader } = useModuleVisual();
  const {
    patchedIds,
    declaredDefaults,
    registerVarSetter,
    skin,
    canvasPalette: pal,
    wszSkin,
  } = useRackRuntime();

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

  const tokens = ACCENT_TOKENS[accent] ?? ACCENT_TOKENS.amber;
  // IMPORTANT: Only desaturate to gray when THIS module is individually bypassed (never on global rawBypass!)
  const arcColor = bypassed
    ? "#5b606e"
    : pal.isWsz
      ? pal.isLight
        ? pal.knobPointer
        : (wszSkin?.accentSwatch ?? pal.scopeWave)
      : pal.winampBars
        ? pal.scopeWave
        : skin === "te-silver" && accent === "amber"
          ? "#ff5500"
          : tokens.hex;

  const isHero = controlCount <= 2;
  const isThreeStack = splitFader && controlCount >= 4;
  const sizeCls = isHero ? "hw-knob-hero" : isThreeStack ? "hw-knob-stack" : "hw-knob-grid";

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

  const pointerTip = polarToCartesian(46, 46, 22, valueAngle);
  const pointerBase = polarToCartesian(46, 46, 9, valueAngle);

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
        <svg aria-hidden="true" viewBox="0 0 92 92" className="h-full w-full overflow-visible">
          <defs>
            <radialGradient id={`skirt-${uid}`} cx="40%" cy="32%" r="70%">
              <stop offset="0%" stopColor={pal.knobRim} />
              <stop offset="100%" stopColor={pal.knobCapLo} />
            </radialGradient>
            <radialGradient id={`cap-${uid}`} cx="34%" cy="28%" r="72%">
              <stop offset="0%" stopColor={pal.knobCapHi} />
              <stop offset="65%" stopColor={pal.knobCapLo} />
              <stop offset="100%" stopColor={pal.knobCapLo} />
            </radialGradient>
          </defs>

          {/* Outer calibration tick ring */}
          {KNOB_TICKS.map((t) => (
            <line
              key={t.id}
              x1={t.x1}
              y1={t.y1}
              x2={t.x2}
              y2={t.y2}
              stroke={pal.knobTick}
              strokeWidth={t.major ? 1.6 : 1}
              strokeLinecap="round"
            />
          ))}

          {/* Recessed LED collar groove */}
          <path
            d={describeArc(46, 46, 35.5, startAngle, endAngle)}
            fill="none"
            stroke={pal.knobTrack}
            strokeWidth="4.8"
            strokeLinecap="round"
          />

          {/* Glowing active arc */}
          {Math.abs(valueAngle - zeroAngle) > 1.5 && (
            <path
              d={describeArc(
                46,
                46,
                35.5,
                Math.min(zeroAngle, valueAngle),
                Math.max(zeroAngle, valueAngle),
              )}
              fill="none"
              stroke={arcColor}
              strokeWidth="4.8"
              strokeLinecap="round"
              style={{
                filter:
                  bypassed || (pal.isWsz && pal.isLight)
                    ? "none"
                    : `drop-shadow(0 0 4px ${arcColor})`,
              }}
            />
          )}

          {/* 3D cast-shadow machined body + fluted grip skirt */}
          <g className="hw-knob-shadow">
            <circle
              cx="46"
              cy="46"
              r="29"
              fill={`url(#skirt-${uid})`}
              stroke={dragging ? arcColor : isPatched ? "#34d399" : pal.knobRim}
              strokeWidth={dragging || isPatched ? "2" : "1.2"}
            />
            {KNOB_FLUTES.map((f) => (
              <line
                key={f.id}
                x1={f.x1}
                y1={f.y1}
                x2={f.x2}
                y2={f.y2}
                stroke={pal.isLight ? "rgba(0,0,0,0.16)" : "rgba(0,0,0,0.52)"}
                strokeWidth="1.2"
                strokeLinecap="round"
              />
            ))}
            {/* Brushed top aluminum cap */}
            <circle
              cx="46"
              cy="46"
              r="23.5"
              fill={`url(#cap-${uid})`}
              stroke={pal.isLight ? "rgba(255,255,255,0.8)" : "rgba(255,255,255,0.14)"}
              strokeWidth="1.1"
            />
            {/* Engraved pointer indicator */}
            <line
              x1={pointerBase.x}
              y1={pointerBase.y}
              x2={pointerTip.x}
              y2={pointerTip.y}
              stroke={bypassed ? "#848996" : pal.knobPointer}
              strokeWidth="3.2"
              strokeLinecap="round"
            />
          </g>
        </svg>
      </div>

      <span className="hw-text-secondary hw-control-label mt-1 max-w-[106px] truncate text-center font-semibold tracking-[0.09em] uppercase">
        {label}
      </span>
      <span
        className={`font-mono-tech hw-control-readout mt-0.5 rounded border px-1.5 py-[1px] font-medium leading-tight ${
          dragging
            ? wszSkin
              ? "rack-well"
              : "border-amber-400/75 bg-amber-500/18 text-amber-400"
            : isPatched
              ? pal.isLight
                ? "border-emerald-600/70 bg-emerald-500/15 text-emerald-800"
                : "border-emerald-400/75 bg-emerald-500/18 text-emerald-400"
              : "rack-well hw-text-primary"
        }`}
        style={
          dragging && wszSkin
            ? {
                borderColor: arcColor,
                color: pal.isLight ? "var(--ink-primary)" : arcColor,
              }
            : undefined
        }
      >
        {formatKnobReadout(currentVal, unit, safeStep)}
      </span>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Full-Throw Console Studio Fader with Printed dB / % Scale                 */
/* -------------------------------------------------------------------------- */

const FADER_TICKS = [0, 12.5, 25, 37.5, 50, 62.5, 75, 87.5, 100] as const;

function getFaderScaleLabels(min: number, max: number, unit: string): readonly string[] {
  if (unit === "dB" && min < 0 && max > 0) {
    return [`+${Math.round(max)}`, "+6", "0", "-6", `${Math.round(min)}`];
  }
  const mid = Math.round((min + max) / 2);
  const q1 = Math.round(min + (max - min) * 0.75);
  const q3 = Math.round(min + (max - min) * 0.25);
  return [`${Math.round(max)}`, `${q1}`, `${mid}`, `${q3}`, `${Math.round(min)}`];
}

function VerticalFaderView({
  param,
  label,
  unit,
  min,
  max,
  step,
  rawValue,
  fullHeight = false,
}: {
  param: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  rawValue: unknown;
  fullHeight?: boolean;
}) {
  const field = useStateField(param, rawValue);
  const { accent, bypassed, controlCount, splitFader } = useModuleVisual();
  const {
    patchedIds,
    declaredDefaults,
    registerVarSetter,
    skin,
    wszSkin,
    canvasPalette: pal,
  } = useRackRuntime();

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
  const tokens = ACCENT_TOKENS[accent] ?? ACCENT_TOKENS.amber;
  const fillColor = bypassed
    ? "#5b606e"
    : pal.isWsz
      ? pal.isLight
        ? pal.knobPointer
        : (wszSkin?.accentSwatch ?? pal.scopeWave)
      : pal.winampBars
        ? pal.scopeWave
        : skin === "te-silver" && accent === "amber"
          ? "#ff5500"
          : tokens.hex;

  const eqFrames = wszSkin?.sprites.eqSliderFrames ?? [];
  const hasWszFader = Boolean(wszSkin && eqFrames.length > 0);
  const frameIdx = hasWszFader
    ? Math.max(0, Math.min(eqFrames.length - 1, Math.round(norm * (eqFrames.length - 1))))
    : 0;
  const frameSrc = hasWszFader ? eqFrames[frameIdx] : undefined;
  const thumbSrc = hasWszFader
    ? dragging
      ? (wszSkin?.sprites.eqThumbActiveUrl ?? wszSkin?.sprites.eqThumbUrl)
      : wszSkin?.sprites.eqThumbUrl
    : undefined;

  const isTall = fullHeight || splitFader || controlCount <= 2;
  const trackHeightCls = isTall ? "hw-fader-hero" : "hw-fader-grid";
  const scaleLabels = useMemo(
    () => getFaderScaleLabels(safeMin, safeMax, unit),
    [safeMin, safeMax, unit],
  );

  const updateFromClientY = (clientY: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 14;
    const usable = Math.max(14, rect.height - pad * 2);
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
      <div className="flex items-stretch gap-1">
        {/* Printed dB / % console calibration markings beside tall faders */}
        {isTall && (
          <div className="font-mono-tech hw-text-muted pointer-events-none hidden flex-col justify-between py-[10px] text-right text-[7.5px] leading-none opacity-75 sm:flex">
            {scaleLabels.map((lbl, idx) => (
              <span key={`${lbl}-${idx === 2 ? "mid" : idx}`}>{lbl}</span>
            ))}
          </div>
        )}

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
          className={`relative flex ${trackHeightCls} w-[52px] touch-none cursor-ns-resize items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70`}
        >
          {/* Calibration ticks flanking the rail */}
          <div className="pointer-events-none absolute inset-y-[14px] inset-x-0 flex flex-col justify-between">
            {FADER_TICKS.map((t) => (
              <div key={`ft-${t}`} className="flex items-center justify-between px-1">
                <span
                  className={`block h-px ${t === 50 ? "w-3 opacity-85" : t % 25 === 0 ? "w-2 opacity-55" : "w-1.5 opacity-30"}`}
                  style={{ backgroundColor: pal.knobTick }}
                />
                <span
                  className={`block h-px ${t === 50 ? "w-3 opacity-85" : t % 25 === 0 ? "w-2 opacity-55" : "w-1.5 opacity-30"}`}
                  style={{ backgroundColor: pal.knobTick }}
                />
              </div>
            ))}
          </div>

          {hasWszFader && frameSrc ? (
            <>
              {/* Real 28-frame eqmain.bmp vertical EQ slider track (2x native 14px width) */}
              <img
                src={frameSrc}
                alt=""
                aria-hidden="true"
                draggable={false}
                className={`wsz-pixel pointer-events-none relative z-[1] h-[calc(100%-8px)] w-[28px] select-none object-fill ${
                  bypassed ? "opacity-55 grayscale" : ""
                }`}
              />
              {/* Real 11x11 eqmain.bmp thumb sprite (2x native 22x22) or compact fallback cap */}
              {thumbSrc ? (
                <img
                  src={thumbSrc}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  className={`wsz-pixel pointer-events-none absolute left-1/2 z-[2] h-[22px] w-[22px] -translate-x-1/2 translate-y-1/2 select-none ${
                    dragging
                      ? "drop-shadow-[0_0_4px_rgba(255,255,255,0.65)]"
                      : isPatched
                        ? "drop-shadow-[0_0_4px_rgba(52,211,153,0.85)]"
                        : ""
                  }`}
                  style={{ bottom: `calc(14px + (100% - 28px) * ${norm.toFixed(4)})` }}
                />
              ) : (
                <div
                  className={`fader-cap pointer-events-none absolute left-1/2 z-[2] flex h-[18px] w-[26px] -translate-x-1/2 translate-y-1/2 items-center justify-center rounded-[2px] border ${
                    dragging ? "border-amber-400" : isPatched ? "border-emerald-400" : "hw-border"
                  }`}
                  style={{ bottom: `calc(14px + (100% - 28px) * ${norm.toFixed(4)})` }}
                >
                  <span
                    className="h-[2px] w-[16px]"
                    style={{
                      backgroundColor: bypassed ? "#6c7280" : "var(--fader-line)",
                    }}
                  />
                </div>
              )}
            </>
          ) : (
            <>
              {/* Recessed fader slot */}
              <div
                className="relative h-[calc(100%-16px)] w-[9px] overflow-hidden rounded-full border shadow-inner"
                style={{
                  backgroundColor: "var(--fader-slot)",
                  borderColor: "var(--well-border)",
                }}
              >
                <div
                  className="absolute right-0 bottom-0 left-0 rounded-full"
                  style={{
                    height: `${Math.round(norm * 100)}%`,
                    backgroundColor: fillColor,
                    opacity: bypassed ? 0.35 : 0.85,
                    boxShadow: bypassed ? "none" : `0 0 8px ${fillColor}`,
                  }}
                />
              </div>

              {/* Machined concave studio fader cap */}
              <div
                className={`fader-cap pointer-events-none absolute left-1/2 flex h-[24px] w-[34px] -translate-x-1/2 translate-y-1/2 items-center justify-center rounded-[3px] border ${
                  dragging ? "border-amber-400" : isPatched ? "border-emerald-400" : "hw-border"
                }`}
                style={{ bottom: `calc(14px + (100% - 28px) * ${norm.toFixed(4)})` }}
              >
                <span
                  className="h-[2.5px] w-[22px] rounded-full"
                  style={{
                    backgroundColor: bypassed ? "#6c7280" : "var(--fader-line)",
                    boxShadow: bypassed ? "none" : `0 0 6px ${fillColor}`,
                  }}
                />
              </div>
            </>
          )}
        </div>
      </div>

      <span className="hw-text-secondary hw-control-label mt-1 max-w-[92px] truncate text-center font-semibold tracking-[0.09em] uppercase">
        {label}
      </span>
      <span
        className={`font-mono-tech hw-control-readout mt-0.5 rounded border px-1.5 py-[1px] font-medium leading-tight ${
          dragging
            ? wszSkin
              ? "rack-well"
              : "border-amber-400/75 bg-amber-500/18 text-amber-400"
            : isPatched
              ? pal.isLight
                ? "border-emerald-600/70 bg-emerald-500/15 text-emerald-800"
                : "border-emerald-400/75 bg-emerald-500/18 text-emerald-400"
              : "rack-well hw-text-primary"
        }`}
        style={
          dragging && wszSkin
            ? {
                borderColor: fillColor,
                color: pal.isLight ? "var(--ink-primary)" : fillColor,
              }
            : undefined
        }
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
  const { patchedIds, wszSkin, canvasPalette: pal } = useRackRuntime();
  const varName = useMemo(() => extractBindingVarName(rawValue), [rawValue]);
  const isPatched = Boolean(varName && patchedIds.has(varName));
  const isOn = Boolean(field.value);
  const hasWszToggle = Boolean(
    wszSkin && (wszSkin.sprites.toggleOnUrl || wszSkin.sprites.toggleOffUrl),
  );
  const wszToggleSrc = hasWszToggle
    ? isOn && !bypassed
      ? (wszSkin?.sprites.toggleOnUrl ?? wszSkin?.sprites.toggleOffUrl)
      : (wszSkin?.sprites.toggleOffUrl ?? wszSkin?.sprites.toggleOnUrl)
    : undefined;
  const wszActiveBorder =
    wszSkin && isOn && !bypassed && !isPatched
      ? pal.isLight
        ? pal.knobPointer
        : wszSkin.accentSwatch
      : undefined;

  return (
    <div className="flex flex-col items-center justify-center gap-1 select-none">
      <button
        type="button"
        role="switch"
        aria-checked={isOn}
        onClick={() => field.setValue(!isOn)}
        className={`hw-button flex h-[36px] min-w-[82px] cursor-pointer items-center justify-center gap-1.5 border px-2.5 transition-all ${
          isPatched
            ? "border-emerald-400/80"
            : isOn && !bypassed && !wszSkin
              ? "border-amber-400/65"
              : "hw-border"
        }`}
        style={wszActiveBorder ? { borderColor: wszActiveBorder } : undefined}
      >
        {wszToggleSrc ? (
          <img
            src={wszToggleSrc}
            alt=""
            aria-hidden="true"
            draggable={false}
            className={`wsz-pixel h-[20px] w-auto shrink-0 select-none ${
              bypassed ? "opacity-55 grayscale" : ""
            }`}
          />
        ) : (
          <span
            className={`h-2 w-2 rounded-full ${
              isOn && !bypassed
                ? "bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.9)]"
                : "bg-[#565c6a]"
            }`}
          />
        )}
        <span className="font-mono-tech hw-text-primary text-[9.5px] font-semibold tracking-wider uppercase">
          {isOn ? onLabel : offLabel}
        </span>
      </button>
      <span className="hw-text-secondary hw-control-label max-w-[92px] truncate text-center font-semibold tracking-[0.09em] uppercase">
        {label}
      </span>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Backlit Curved Analog VU Needle Meter (LA-2A Style with Glass Sheen)      */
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
  const { rawBypass, canvasPalette: pal } = useRackRuntime();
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
      const rawGr = tel.isPlaying && !byp && !raw ? (tel.stageGrDb[sid] ?? tel.gainReductionDb) : 0;

      const prev = smoothGrRef.current;
      const next = rawGr > prev ? prev + (rawGr - prev) * 0.42 : prev + (rawGr - prev) * 0.14;
      smoothGrRef.current = next;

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

  return (
    <div
      className={`flex flex-col items-center justify-center select-none ${bypassed ? "opacity-50" : ""}`}
    >
      <div
        className="hw-vu-dial relative overflow-hidden rounded-[6px] border shadow-inner"
        style={{
          borderColor: "var(--well-border)",
          background: `radial-gradient(ellipse 85% 90% at 50% 90%, ${pal.vuFaceHi} 0%, ${pal.vuFaceLo} 100%)`,
          boxShadow: `inset 0 2px 14px ${pal.vuGlow}, inset 0 0 0 1px rgba(0,0,0,0.42), 0 2px 6px rgba(0,0,0,0.35)`,
        }}
      >
        <svg aria-hidden="true" viewBox="0 0 184 78" className="h-full w-full">
          <path
            d={describeArc(92, 102, 78, -42, -7)}
            fill="none"
            stroke={pal.vuDanger}
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <path
            d={describeArc(92, 102, 78, -7, 40)}
            fill="none"
            stroke={pal.vuScale}
            strokeWidth="1.8"
            strokeLinecap="round"
            opacity="0.82"
          />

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
                  strokeWidth="1.5"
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
            opacity="0.68"
          >
            GR · VU
          </text>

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
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </g>
          <circle cx="92" cy="102" r="7" fill={pal.vuScale} opacity="0.88" />
        </svg>
        <div className="rack-screen-glass pointer-events-none absolute inset-0" />
      </div>

      <div className="mt-1 flex items-center gap-1.5">
        <span className="hw-text-secondary hw-control-label font-semibold tracking-[0.1em] uppercase">
          {label}
        </span>
        <span
          ref={readoutRef}
          className="font-mono-tech hw-text-primary hw-control-readout font-semibold"
        >
          0.0 dB
        </span>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Dynamic Full-Height 20-Segment Peak-Hold LED Bridge                       */
/* -------------------------------------------------------------------------- */

const LED_SEGMENTS = 20;
const LED_SLOTS = Array.from({ length: LED_SEGMENTS }, (_, n) => ({
  slotId: `led-${n}`,
  slotIdx: n,
}));

interface MeterChannel {
  label: string;
  source: MeterSource;
}

function readMeterSample(
  source: MeterSource,
  tel: ReturnType<typeof dspEngine.getTelemetry>,
  graph: CompiledGraphSpec,
  bypassed: boolean,
  rawBypass: boolean,
): { level01: number; displayText: string } {
  if (source === "hum") {
    const db =
      bypassed || rawBypass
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
    const gr = tel.isPlaying && !bypassed && !rawBypass ? tel.gainReductionDb : 0;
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
  bypassed: boolean,
  pal: SkinCanvasPalette,
) {
  const total = segs.length;
  const winampMode = pal.winampBars;
  const wszBars = pal.isWsz && pal.visBars && pal.visBars.length > 0 ? pal.visBars : null;

  for (let i = 0; i < total; i++) {
    const el = segs[i];
    if (!el) continue;
    const fromBottom = total - 1 - i;
    const isLit = fromBottom < litCount;
    const isPeak = isPlaying && peakIdx > 0 && fromBottom === peakIdx;
    if (!isLit && !isPeak) {
      if (wszBars) {
        el.style.backgroundColor = pal.isLight
          ? "rgba(0, 0, 0, 0.12)"
          : "rgba(255, 255, 255, 0.08)";
      } else {
        el.style.backgroundColor = winampMode ? "#0a160e" : "#1a1f28";
      }
      el.style.boxShadow = "none";
      continue;
    }
    if (wszBars) {
      if (isPeak && !isLit) {
        const peakColor = bypassed ? "#848996" : (pal.visPeak ?? "#f8fafc");
        el.style.backgroundColor = peakColor;
        el.style.boxShadow = bypassed || pal.isLight ? "none" : `0 0 5px ${peakColor}`;
        continue;
      }
      const frac = fromBottom / Math.max(1, total - 1);
      const barIdx = Math.min(wszBars.length - 1, Math.floor(frac * wszBars.length));
      const color = bypassed ? "#5b606e" : (wszBars[barIdx] ?? pal.postStroke);
      el.style.backgroundColor = color;
      el.style.boxShadow = isPeak && !bypassed && !pal.isLight ? `0 0 6px ${color}` : "none";
      continue;
    }
    if (winampMode && isPeak && !isLit) {
      el.style.backgroundColor = "#f8fafc";
      el.style.boxShadow = "0 0 5px rgba(255,255,255,0.85)";
      continue;
    }
    const frac = fromBottom / Math.max(1, total - 1);
    let color = winampMode ? "#00ff41" : "#10b981";
    if (source === "gr") color = frac > 0.65 ? "#f59e0b" : "#22d3ee";
    else if (source === "hum") color = bypassed ? "#4a505d" : winampMode ? "#00ff41" : "#2dd4bf";
    else if (frac >= 0.84) color = winampMode ? "#ff3b30" : "#ef4444";
    else if (frac >= 0.58) color = winampMode ? "#ffde00" : "#f59e0b";
    el.style.backgroundColor = color;
    el.style.boxShadow = isPeak ? `0 0 6px ${color}` : "none";
  }
}

function StudioMeter({ channels }: { channels: MeterChannel[] }) {
  const { bypassed, controlCount } = useModuleVisual();
  const { rawBypass, compiledGraph, canvasPalette } = useRackRuntime();

  const isHero = controlCount <= 2;
  const meterHeightCls = isHero ? "hw-meter-hero" : "hw-meter-grid";

  const stateRef = useRef({ bypassed, rawBypass, compiledGraph, canvasPalette, channels });
  stateRef.current = { bypassed, rawBypass, compiledGraph, canvasPalette, channels };

  const segCols = useRef<Array<Array<HTMLDivElement | null>>>(channels.map(() => []));
  const readouts = useRef<Array<HTMLSpanElement | null>>([]);
  const smooth = useRef<number[]>(channels.map(() => 0));
  const peaks = useRef<number[]>(channels.map(() => 0));

  useEffect(() => {
    let rafId = 0;
    const tick = () => {
      const {
        bypassed: byp,
        rawBypass: raw,
        compiledGraph: gr,
        canvasPalette: pal,
        channels: list,
      } = stateRef.current;
      const tel = dspEngine.getTelemetry();

      for (let ci = 0; ci < list.length; ci++) {
        const ch = list[ci];
        if (!ch) continue;
        const sample = readMeterSample(ch.source, tel, gr, byp, raw);
        const prev = smooth.current[ci] ?? 0;
        const next =
          sample.level01 > prev
            ? prev + (sample.level01 - prev) * 0.55
            : prev + (sample.level01 - prev) * 0.14;
        smooth.current[ci] = next;
        peaks.current[ci] = tel.isPlaying
          ? Math.max(next, Math.max(0, (peaks.current[ci] ?? 0) - 0.008))
          : 0;

        const suppressed = byp && ch.source !== "input";
        const lit = suppressed
          ? 0
          : Math.round((tel.isPlaying ? next : sample.level01) * LED_SEGMENTS);
        const pk =
          tel.isPlaying && !suppressed
            ? Math.min(LED_SEGMENTS - 1, Math.round((peaks.current[ci] ?? 0) * LED_SEGMENTS))
            : 0;
        paintColumn(segCols.current[ci] ?? [], ch.source, lit, pk, tel.isPlaying, byp, pal);
        const ro = readouts.current[ci];
        if (ro) ro.textContent = sample.displayText;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const isDual = channels.length > 1;

  return (
    <div
      className={`flex flex-col items-center justify-center select-none ${bypassed && channels[0]?.source !== "input" ? "opacity-45" : ""}`}
    >
      <div className="flex items-stretch gap-1">
        <div
          className={`rack-screen relative flex ${meterHeightCls} items-stretch gap-2 overflow-hidden border px-2.5 py-2`}
        >
          {channels.map((ch, ci) => (
            <React.Fragment key={`${ch.source}-${ch.label}`}>
              {ci > 0 && (
                <div
                  className="w-px self-stretch bg-white/[0.08]"
                  style={canvasPalette.isWsz ? { backgroundColor: canvasPalette.grid } : undefined}
                />
              )}
              <div className="flex flex-col justify-between gap-[2px]">
                {LED_SLOTS.map(({ slotId, slotIdx }) => (
                  <div
                    key={slotId}
                    ref={(el) => {
                      const col = segCols.current[ci] ?? [];
                      col[slotIdx] = el;
                      segCols.current[ci] = col;
                    }}
                    className={`min-h-[2px] flex-1 rounded-[1px] ${
                      canvasPalette.isWsz ? "" : "bg-[#1a1e26]"
                    } ${isHero ? (isDual ? "w-4 sm:w-5" : "w-6 sm:w-8") : isDual ? "w-3.5" : "w-5"}`}
                  />
                ))}
              </div>
            </React.Fragment>
          ))}
          <div className="rack-screen-glass pointer-events-none absolute inset-0" />
        </div>

        {isHero && (
          <div className="font-mono-tech hw-text-muted pointer-events-none hidden flex-col justify-between py-2 text-[7px] leading-none opacity-65 sm:flex">
            <span>0</span>
            <span>-6</span>
            <span>-18</span>
            <span>-36</span>
            <span>-∞</span>
          </div>
        )}
      </div>

      <span className="hw-text-secondary hw-control-label mt-1 max-w-[92px] truncate font-semibold tracking-[0.1em] uppercase">
        {isDual
          ? channels
              .map((c) =>
                c.source === "input" ? "IN" : c.source === "output" ? "OUT" : c.label.slice(0, 4),
              )
              .join(" / ")
          : channels[0]?.label}
      </span>
      <div className="font-mono-tech hw-text-primary hw-control-readout flex items-center gap-1 font-medium leading-tight">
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

function isFaderElement(item: unknown): boolean {
  if (!item || typeof item !== "object") return false;
  const el = item as { type?: string; typeName?: string };
  return el.type === "element" && el.typeName === "Fader";
}

interface RenderedControlItem {
  key: string;
  isFader: boolean;
  node: React.ReactNode;
}

function buildRenderedControls(
  raw: unknown[],
  renderNode: (v: unknown) => React.ReactNode,
): RenderedControlItem[] {
  const out: RenderedControlItem[] = [];
  for (let i = 0; i < raw.length; i++) {
    const curr = raw[i];
    const next = raw[i + 1];
    if (
      isMeterElement(curr) &&
      isMeterElement(next) &&
      curr.props.source !== "gr" &&
      next.props.source !== "gr"
    ) {
      out.push({
        key: `dual-${curr.props.source}-${next.props.source}`,
        isFader: false,
        node: (
          <StudioMeter
            channels={[
              { label: String(curr.props.label ?? curr.props.source), source: curr.props.source },
              { label: String(next.props.label ?? next.props.source), source: next.props.source },
            ]}
          />
        ),
      });
      i += 1;
    } else {
      out.push({
        key: `ctrl-${i}`,
        isFader: isFaderElement(curr),
        node: renderNode(curr),
      });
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
  controls: RenderedControlItem[];
  statementId?: string;
}) {
  const bypassField = useStateField(`bypass_${id}`, rawBypassed);
  const {
    patchedIds,
    patchGeneration,
    rawBypass,
    activeStageId,
    compiledGraph,
    skin,
    wszSkin,
    canvasPalette,
  } = useRackRuntime();
  const isBypassed = Boolean(bypassField.value);
  const tokens = ACCENT_TOKENS[accent] ?? ACCENT_TOKENS.amber;
  const isJustPatched =
    (statementId !== undefined && patchedIds.has(statementId)) || patchedIds.has(id);
  const isFocused = activeStageId === id;

  const compiledStage = compiledGraph.stages.find((s) => s.id === id);
  const isUnsupported = Boolean(compiledStage?.unsupported) || !VALID_DSP_STAGE_SET.has(stageType);
  const safeType = VALID_DSP_STAGE_SET.has(stageType) ? (stageType as DspStageType) : null;
  const isWsz = Boolean(wszSkin);
  const isWinamp = skin === "winamp" || isWsz;
  const hasWszTitlebar = Boolean(
    isWsz && (wszSkin?.sprites.titlebarCenterUrl || wszSkin?.sprites.titlebarLeftUrl),
  );
  const hasWszBypassSprite = Boolean(
    isWsz &&
      !rawBypass &&
      !isUnsupported &&
      wszSkin?.sprites.toggleOnUrl &&
      wszSkin?.sprites.toggleOffUrl,
  );
  const wszAccent = canvasPalette.isLight
    ? canvasPalette.knobPointer
    : (wszSkin?.accentSwatch ?? canvasPalette.scopeWave);

  // Split console layout: 2-3 knobs/toggles on the left + 1 full-throw Fader channel strip on the right!
  const lastCtrl = controls[controls.length - 1];
  const isSplitFaderConsole =
    controls.length >= 3 &&
    controls.length <= 4 &&
    Boolean(lastCtrl?.isFader) &&
    controls.slice(0, -1).every((c) => !c.isFader);

  return (
    <ModuleVisualContext.Provider
      value={{
        accent,
        bypassed: isBypassed,
        stageId: id,
        controlCount: controls.length,
        splitFader: isSplitFaderConsole,
      }}
    >
      <section
        key={isJustPatched ? `${id}-patch-${patchGeneration}` : id}
        data-rack-module={id}
        data-stage-type={stageType}
        data-unsupported={isUnsupported ? "true" : "false"}
        data-patched={isJustPatched ? "true" : "false"}
        className={`rack-faceplate relative flex min-h-[224px] min-w-[196px] flex-1 basis-0 flex-col overflow-hidden border transition-all duration-200 ${
          isUnsupported
            ? "border-amber-400/65"
            : isJustPatched
              ? "rack-module-patched border-emerald-400/75"
              : isFocused
                ? "border-amber-400/75 shadow-[0_0_20px_rgba(245,158,11,0.22)]"
                : "hw-border"
        } ${isBypassed ? "opacity-55" : rawBypass ? "opacity-85" : "opacity-100"}`}
      >
        {/* Top Accent LED Bar or authentic 3-piece pixelated titlebar.bmp strip */}
        {hasWszTitlebar ? (
          <>
            <div aria-hidden="true" className="wsz-titlebar-strip shrink-0">
              <span className="wsz-titlebar-cap-left" />
              <span className="wsz-titlebar-mid" />
              <span className="wsz-titlebar-cap-right" />
            </div>
            {(isFocused || isJustPatched || isUnsupported) && (
              <div
                className={`h-[2px] w-full shrink-0 ${
                  isUnsupported ? "bg-amber-400" : isJustPatched ? "bg-emerald-400" : "bg-amber-400"
                }`}
                style={
                  isFocused && !isJustPatched && !isUnsupported
                    ? { backgroundColor: wszAccent }
                    : undefined
                }
              />
            )}
          </>
        ) : (
          <div
            className={`h-[3px] w-full shrink-0 ${
              isBypassed
                ? "bg-[#565c6a]"
                : isUnsupported
                  ? "bg-amber-400"
                  : isWsz
                    ? ""
                    : isWinamp
                      ? "bg-[#00ff41] shadow-[0_0_8px_rgba(0,255,65,0.65)]"
                      : tokens.stripClass
            }`}
            style={
              isWsz && !isBypassed && !isUnsupported
                ? {
                    backgroundColor: wszAccent,
                    boxShadow: canvasPalette.isLight ? "none" : `0 0 8px ${wszAccent}`,
                  }
                : undefined
            }
          />
        )}

        {/* Module Header with subtle corner screws or Winamp horizontal embossed ridges */}
        <div className="hw-border relative flex h-[36px] shrink-0 items-center justify-between gap-1.5 border-b px-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {!isWinamp && <span aria-hidden="true" className="rack-screw shrink-0 opacity-70" />}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                {isWsz && wszSkin?.sprites.textSheetUrl ? (
                  <div className="min-w-0 overflow-hidden">
                    <WszBitmapText
                      text={name}
                      textSheetUrl={wszSkin.sprites.textSheetUrl}
                      textSheetWidth={wszSkin.sprites.textSheetWidth}
                      textSheetHeight={wszSkin.sprites.textSheetHeight}
                      scale={2}
                      maxChars={14}
                      className="shrink-0"
                      fallbackClassName="font-display hw-text-primary truncate text-[11px] font-bold tracking-[0.06em] uppercase"
                    />
                  </div>
                ) : (
                  <h3 className="font-display hw-text-primary truncate text-[11px] font-bold tracking-[0.06em] uppercase">
                    {name}
                  </h3>
                )}
                {isUnsupported ? (
                  <span
                    className={`font-mono-tech shrink-0 rounded border px-1 text-[7.5px] font-bold uppercase ${
                      canvasPalette.isLight
                        ? "border-amber-600/70 bg-amber-500/20 text-amber-900"
                        : "border-amber-400/70 bg-amber-500/20 text-amber-400"
                    }`}
                  >
                    PASS
                  </span>
                ) : isJustPatched ? (
                  <span
                    className={`font-mono-tech shrink-0 rounded border px-1 text-[7.5px] font-semibold uppercase ${
                      canvasPalette.isLight
                        ? "border-emerald-600/60 bg-emerald-500/20 text-emerald-900"
                        : "border-emerald-400/50 bg-emerald-500/20 text-emerald-400"
                    }`}
                  >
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
            {isWinamp && !hasWszTitlebar && (
              <div aria-hidden="true" className="winamp-ridge hidden flex-1 sm:block" />
            )}
          </div>

          {hasWszBypassSprite && wszSkin?.sprites.toggleOnUrl && wszSkin.sprites.toggleOffUrl ? (
            <button
              type="button"
              onClick={() => bypassField.setValue(!isBypassed)}
              title={isBypassed ? "Engage DSP stage" : "Bypass DSP stage"}
              aria-label={isBypassed ? "Engage DSP stage" : "Bypass DSP stage"}
              aria-pressed={!isBypassed}
              className="flex shrink-0 cursor-pointer items-center justify-center rounded-[2px] p-0.5 transition-transform active:translate-y-px focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70"
            >
              <img
                src={isBypassed ? wszSkin.sprites.toggleOffUrl : wszSkin.sprites.toggleOnUrl}
                alt=""
                aria-hidden="true"
                draggable={false}
                className="wsz-pixel block h-[20px] w-auto select-none"
              />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => bypassField.setValue(!isBypassed)}
              title={isBypassed ? "Engage DSP stage" : "Bypass DSP stage"}
              aria-label={isBypassed ? "Engage DSP stage" : "Bypass DSP stage"}
              className={`font-mono-tech flex shrink-0 cursor-pointer items-center gap-1 rounded border px-1.5 py-0.5 text-[8.5px] font-semibold tracking-wider uppercase ${
                isBypassed
                  ? "hw-chip hw-text-muted"
                  : rawBypass
                    ? canvasPalette.isLight
                      ? "border-amber-600/55 bg-amber-500/15 text-amber-900"
                      : "border-amber-400/55 bg-amber-500/15 text-amber-400"
                    : isUnsupported
                      ? canvasPalette.isLight
                        ? "border-amber-600/55 bg-amber-500/15 text-amber-900"
                        : "border-amber-400/50 bg-amber-500/15 text-amber-400"
                      : isWsz
                        ? "hw-chip"
                        : isWinamp
                          ? "border-[#00ff41]/60 bg-[#00ff41]/14 text-[#00ff41]"
                          : "border-emerald-500/45 bg-emerald-500/14 text-emerald-500"
              }`}
              style={
                isWsz && !isBypassed && !rawBypass && !isUnsupported
                  ? {
                      borderColor: canvasPalette.isLight
                        ? canvasPalette.knobPointer
                        : canvasPalette.scopeWave,
                      color: canvasPalette.isLight ? "var(--ink-primary)" : canvasPalette.scopeWave,
                    }
                  : undefined
              }
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isBypassed
                    ? "bg-[#5e6472]"
                    : rawBypass
                      ? "bg-amber-400"
                      : isUnsupported
                        ? "bg-amber-400"
                        : isWsz
                          ? ""
                          : isWinamp
                            ? "bg-[#00ff41] shadow-[0_0_6px_rgba(0,255,65,0.95)]"
                            : "bg-emerald-400 shadow-[0_0_6px_rgba(16,185,129,0.9)]"
                }`}
                style={
                  isWsz && !isBypassed && !rawBypass && !isUnsupported
                    ? {
                        backgroundColor: canvasPalette.isLight
                          ? canvasPalette.knobPointer
                          : canvasPalette.scopeWave,
                        boxShadow: canvasPalette.isLight
                          ? "none"
                          : `0 0 6px ${canvasPalette.scopeWave}`,
                      }
                    : undefined
                }
              />
              {isBypassed ? "BYP" : rawBypass ? "RAW" : isUnsupported ? "PASS" : "ON"}
            </button>
          )}
        </div>

        {/* Container-queried body: Scope + Dynamic Hardware Control Deck */}
        <div className="hw-module-body relative flex min-h-0 flex-1 flex-col">
          <ModuleScope
            stage={compiledStage}
            accent={accent}
            bypassed={isBypassed}
            unsupported={isUnsupported}
          />

          {isSplitFaderConsole && lastCtrl ? (
            <div className="hw-control-deck mt-1.5 grid min-h-0 flex-1 grid-cols-[1.2fr_0.8fr] items-center gap-1.5 px-2 py-1.5">
              <div className="flex flex-col items-center justify-evenly gap-1 self-stretch">
                {controls.slice(0, -1).map((c) => (
                  <React.Fragment key={c.key}>{c.node}</React.Fragment>
                ))}
              </div>
              <div className="hw-border flex h-full items-center justify-center border-l pl-1.5">
                {lastCtrl.node}
              </div>
            </div>
          ) : (
            <div
              className={`hw-control-deck mt-1.5 grid min-h-0 flex-1 content-evenly place-items-center gap-x-2 gap-y-1.5 px-2.5 py-1.5 ${
                controls.length === 1 ? "grid-cols-1" : "grid-cols-2"
              }`}
            >
              {controls.length % 2 === 1 && controls.length > 1
                ? controls.map((ctrl, idx) =>
                    idx === controls.length - 1 ? (
                      <div key={ctrl.key} className="col-span-2 flex justify-center">
                        {ctrl.node}
                      </div>
                    ) : (
                      <React.Fragment key={ctrl.key}>{ctrl.node}</React.Fragment>
                    ),
                  )
                : controls.map((ctrl) => (
                    <React.Fragment key={ctrl.key}>{ctrl.node}</React.Fragment>
                  ))}
            </div>
          )}

          {/* Subtle bottom corner mounting bolts */}
          {!isWinamp && (
            <>
              <span
                aria-hidden="true"
                className="rack-screw pointer-events-none absolute bottom-1.5 left-1.5 opacity-45"
              />
              <span
                aria-hidden="true"
                className="rack-screw pointer-events-none absolute right-1.5 bottom-1.5 opacity-45"
              />
            </>
          )}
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
      controls={buildRenderedControls(props.controls ?? [], renderNode)}
      statementId={statementId}
    />
  ),
});

export const Note = defineComponent({
  name: "Note",
  description: COMPONENT_DESCRIPTIONS.Note,
  props: notePropsSchema,
  component: ({ props, statementId }) => {
    const { patchedIds, wszSkin, canvasPalette } = useRackRuntime();
    const isPatched = Boolean(statementId && patchedIds.has(statementId));
    const wszTagColor = wszSkin
      ? canvasPalette.isLight
        ? canvasPalette.knobPointer
        : wszSkin.accentSwatch
      : undefined;
    return (
      <div
        className={`flex shrink-0 items-center gap-1.5 rounded border px-2 py-[3px] text-[10px] ${
          isPatched
            ? canvasPalette.isLight
              ? "border-emerald-600/60 bg-emerald-500/15"
              : "border-emerald-400/65 bg-emerald-500/15"
            : "hw-chip"
        }`}
      >
        <span
          className={`font-mono-tech shrink-0 text-[8.5px] font-bold tracking-wider uppercase ${
            isPatched
              ? canvasPalette.isLight
                ? "text-emerald-800"
                : "text-emerald-400"
              : wszTagColor
                ? ""
                : canvasPalette.isLight
                  ? "text-amber-800"
                  : "text-amber-500"
          }`}
          style={!isPatched && wszTagColor ? { color: wszTagColor } : undefined}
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
  component: ({ props }) => {
    const { wszSkin, canvasPalette } = useRackRuntime();
    const isLight = canvasPalette.isLight;
    const wszAccent = wszSkin
      ? isLight
        ? canvasPalette.knobPointer
        : wszSkin.accentSwatch
      : undefined;
    return (
      <div
        className={`font-mono-tech flex shrink-0 items-center gap-1.5 rounded border px-2 py-0.5 text-[9px] font-semibold tracking-wider uppercase ${
          wszSkin
            ? "hw-chip hw-text-primary"
            : isLight
              ? "border-cyan-700/45 bg-cyan-600/12 text-cyan-900"
              : "border-cyan-500/45 bg-cyan-500/12 text-cyan-400"
        }`}
        style={wszAccent ? { borderColor: wszAccent } : undefined}
      >
        <span
          className={`h-1.5 w-1.5 animate-pulse rounded-full ${
            wszAccent ? "" : isLight ? "bg-cyan-700" : "bg-cyan-400"
          }`}
          style={wszAccent ? { backgroundColor: wszAccent } : undefined}
        />
        <span>GROOVE · {Math.round(props.bpm)} BPM</span>
        <span className="hidden opacity-85 sm:inline">
          · {props.instrument} / {props.drumStyle}
        </span>
      </div>
    );
  },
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
    const { rawBypass, isStreaming, demoRevealSecLeft, onEngageNow, wszSkin, canvasPalette } =
      useRackRuntime();
    const hasNotes = Array.isArray(props.notes) && props.notes.length > 0;
    const isWsz = Boolean(wszSkin);
    const isLight = canvasPalette.isLight;
    const wszAccent = isLight
      ? canvasPalette.knobPointer
      : (wszSkin?.accentSwatch ?? canvasPalette.scopeWave);

    return (
      <div
        className={`rack-faceplate flex h-full min-h-0 flex-col overflow-hidden border ${
          isWsz ? "wsz-tiled-panel" : ""
        }`}
      >
        <div className="hw-border flex shrink-0 items-center justify-between gap-2 border-b px-3 py-1.5">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                rawBypass
                  ? "animate-led-pulse bg-amber-400"
                  : isStreaming
                    ? "animate-led-pulse bg-emerald-400"
                    : isWsz
                      ? ""
                      : "bg-amber-400"
              }`}
              style={
                isWsz && !rawBypass && !isStreaming
                  ? {
                      backgroundColor: wszAccent,
                      boxShadow: isLight ? "none" : `0 0 6px ${wszAccent}`,
                    }
                  : undefined
              }
            />
            {isWsz && wszSkin?.sprites.textSheetUrl ? (
              <h2 className="flex min-w-0 shrink-0 items-center overflow-hidden">
                <WszBitmapText
                  text={props.title}
                  textSheetUrl={wszSkin.sprites.textSheetUrl}
                  textSheetWidth={wszSkin.sprites.textSheetWidth}
                  textSheetHeight={wszSkin.sprites.textSheetHeight}
                  scale={2}
                  maxChars={28}
                  className="shrink-0"
                  fallbackClassName="font-display hw-text-primary shrink-0 text-[12.5px] font-bold tracking-tight"
                />
              </h2>
            ) : (
              <h2 className="font-display hw-text-primary shrink-0 text-[12.5px] font-bold tracking-tight">
                {props.title}
              </h2>
            )}
            {props.subtitle && (
              <span className="hw-text-muted hidden truncate text-[11px] md:inline">
                — {props.subtitle}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {demoRevealSecLeft !== null && rawBypass && (
              <button
                type="button"
                onClick={onEngageNow}
                className={`font-mono-tech flex cursor-pointer items-center gap-1.5 rounded border px-2 py-0.5 text-[9px] font-semibold uppercase ${
                  isLight
                    ? "border-amber-600/55 bg-amber-500/15 text-amber-900 hover:bg-amber-500/25"
                    : "border-amber-400/65 bg-amber-500/18 text-amber-400 hover:bg-amber-500/28"
                }`}
              >
                <span>RAW PREVIEW · {demoRevealSecLeft.toFixed(1)}s</span>
                <span className="underline">ENGAGE NOW</span>
              </button>
            )}
            {props.source && renderNode(props.source)}
          </div>
        </div>

        <div className="flex min-h-0 flex-1 items-stretch gap-2.5 overflow-x-auto overflow-y-hidden p-2.5">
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
