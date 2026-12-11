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
  type CompiledGraphSpec,
  type DspStageType,
  evaluateCompiledTransferCurveDb,
} from "../audio/graphCompiler";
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

type MeterSource = "input" | "output" | "gr" | "hum";
const METER_SEGMENTS = 10;

const STAGE_LABEL: Record<DspStageType, string> = {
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

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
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
  const s = polarToCartesian(cx, cy, r, startAngle);
  const e = polarToCartesian(cx, cy, r, endAngle);
  return `M ${s.x.toFixed(2)} ${s.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} ${sweep} ${e.x.toFixed(2)} ${e.y.toFixed(2)}`;
}

function formatKnobValue(val: number, unit: string, step: number): string {
  const decimals = step < 1 ? 1 : 0;
  const rounded = Number(val.toFixed(decimals));
  const fixed = decimals > 0 ? rounded.toFixed(decimals) : String(Math.round(rounded));
  if (unit === "dB") return `${rounded > 0 ? "+" : ""}${fixed} dB`;
  if (unit === "Hz")
    return rounded >= 1000
      ? `${(rounded / 1000).toFixed(rounded >= 10000 ? 1 : 2)}k`
      : `${Math.round(rounded)} Hz`;
  if (unit === ":1") return `${fixed}:1`;
  if (unit === "%") return `${Math.round(rounded)}%`;
  if (unit === "ms") return `${Math.round(rounded)} ms`;
  if (unit === "Q") return rounded.toFixed(1);
  return unit ? `${fixed} ${unit}` : fixed;
}

function snapToStep(val: number, min: number, max: number, step: number): number {
  const s = step > 0 ? step : 1;
  const clamped = Math.min(max, Math.max(min, val));
  const snapped = min + Math.round((clamped - min) / s) * s;
  return Number(Math.min(max, Math.max(min, snapped)).toFixed(s < 1 ? 2 : 0));
}

/* -------------------------------------------------------------------------- */
/*  Tactile Rotary Encoder (touch-safe, Shift-fine, double-click reset)       */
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

  const dragRef = useRef<{ startY: number; startVal: number; active: boolean } | null>(null);

  const commitValue = useCallback(
    (next: number) => field.setValue(snapToStep(next, safeMin, safeMax, safeStep)),
    [field, safeMin, safeMax, safeStep],
  );

  useEffect(() => {
    if (!targetVarName) return;
    return registerVarSetter(targetVarName, commitValue);
  }, [targetVarName, registerVarSetter, commitValue]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { startY: e.clientY, startVal: currentVal, active: true };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current?.active) return;
    const dy = dragRef.current.startY - e.clientY;
    commitValue(dragRef.current.startVal + (dy / (e.shiftKey ? 520 : 140)) * (safeMax - safeMin));
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current?.active) return;
    dragRef.current.active = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const dir = e.deltaY < 0 ? 1 : -1;
    const mult = e.shiftKey ? 1 : Math.max(1, Math.round((safeMax - safeMin) / (safeStep * 45)));
    commitValue(currentVal + dir * safeStep * mult);
  };

  const onDoubleClick = () => {
    const declared = declaredDefaults[targetVarName ?? `$${param}`];
    if (typeof declared === "number" && Number.isFinite(declared)) {
      commitValue(declared);
      return;
    }
    commitValue(safeMin < 0 && safeMax > 0 ? 0 : safeMin);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const delta = e.shiftKey ? safeStep * 5 : safeStep;
    if (e.key === "ArrowUp" || e.key === "ArrowRight") {
      e.preventDefault();
      commitValue(currentVal + delta);
    } else if (e.key === "ArrowDown" || e.key === "ArrowLeft") {
      e.preventDefault();
      commitValue(currentVal - delta);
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
  const zeroDeg = isBipolar ? startDeg + ((0 - safeMin) / (safeMax - safeMin)) * 270 : startDeg;
  const arcStart = isBipolar ? Math.min(zeroDeg, angleDeg) : startDeg;
  const arcEnd = isBipolar ? Math.max(zeroDeg, angleDeg) : angleDeg;
  const dimmed = bypassed || rawBypass;
  const activeColor = dimmed ? "#555b66" : tokens.hex;
  const tip = polarToCartesian(40, 40, 20.5, angleDeg);
  const base = polarToCartesian(40, 40, 9.5, angleDeg);

  return (
    <div className="group flex flex-col items-center justify-center select-none">
      <div
        role="slider"
        tabIndex={0}
        aria-label={`${label} (${targetVarName ?? param})`}
        aria-valuemin={safeMin}
        aria-valuemax={safeMax}
        aria-valuenow={currentVal}
        aria-valuetext={formatKnobValue(currentVal, unit, safeStep)}
        title={`Drag vertically to adjust ${label} · Double-click to reset · Shift for fine`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
        onDoubleClick={onDoubleClick}
        onKeyDown={onKeyDown}
        className="relative flex h-[50px] w-[50px] touch-none cursor-ns-resize items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 2xl:h-[58px] 2xl:w-[58px]"
      >
        <svg aria-hidden="true" viewBox="0 0 80 80" className="h-full w-full overflow-visible">
          <defs>
            <radialGradient id={`cap-${uid}`} cx="38%" cy="32%" r="68%">
              <stop offset="0%" stopColor="#3e4553" />
              <stop offset="55%" stopColor="#22262f" />
              <stop offset="100%" stopColor="#13151b" />
            </radialGradient>
          </defs>
          <path
            d={describeArc(40, 40, 29, startDeg, endDeg)}
            fill="none"
            stroke="#111317"
            strokeWidth="4"
            strokeLinecap="round"
          />
          {Math.abs(arcEnd - arcStart) > 0.5 && (
            <path
              d={describeArc(40, 40, 29, arcStart, arcEnd)}
              fill="none"
              stroke={activeColor}
              strokeWidth="3.8"
              strokeLinecap="round"
              style={{ filter: dimmed ? "none" : `drop-shadow(0 0 4px ${tokens.glow})` }}
            />
          )}
          <circle cx="40" cy="41.5" r="22.5" fill="rgba(0,0,0,0.65)" />
          <circle
            cx="40"
            cy="40"
            r="22"
            fill={`url(#cap-${uid})`}
            stroke="rgba(255,255,255,0.12)"
            strokeWidth="1"
          />
          <line
            x1={base.x}
            y1={base.y}
            x2={tip.x}
            y2={tip.y}
            stroke={dimmed ? "#848995" : "#f4f1ea"}
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          <circle cx={tip.x} cy={tip.y} r="1.9" fill={activeColor} />
        </svg>
      </div>
      <span className="mt-0.5 max-w-[80px] truncate text-[8.5px] font-semibold tracking-[0.1em] text-[#b4b0a8] uppercase">
        {label}
      </span>
      <span
        className={`font-mono-tech mt-0.5 rounded border px-1.5 py-[1.5px] text-[9.5px] font-medium leading-none ${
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
  const { rawBypass } = useRackRuntime();
  const checked = Boolean(field.value);
  const dimmed = bypassed || rawBypass;

  return (
    <div className="flex flex-col items-center justify-center select-none">
      <span className="mb-1 max-w-[82px] truncate text-[8.5px] font-semibold tracking-[0.1em] text-[#b4b0a8] uppercase">
        {label}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => field.setValue(!checked)}
        className={`flex h-[40px] w-[74px] cursor-pointer flex-col items-center justify-between rounded-md border p-1.5 transition-all ${
          checked && !dimmed
            ? "border-emerald-500/45 bg-[#15171c] shadow-[inset_0_2px_6px_rgba(0,0,0,0.7),0_0_12px_rgba(16,185,129,0.16)]"
            : "border-[#2c303a] bg-[#121418] shadow-[inset_0_2px_6px_rgba(0,0,0,0.75)]"
        }`}
      >
        <span
          className={`h-1.5 w-6 rounded-full ${
            checked && !dimmed
              ? "bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.9)]"
              : "bg-[#262a33]"
          }`}
        />
        <span
          className={`font-mono-tech flex w-full items-center justify-center rounded-[3px] border py-0.5 text-[8.5px] font-semibold tracking-wider uppercase ${
            checked
              ? "border-white/15 bg-[#292e38] text-[#f4f1ea]"
              : "border-white/8 bg-[#1e2129] text-[#8d8a82]"
          }`}
        >
          {checked ? onLabel : offLabel}
        </span>
      </button>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Unified Single / Dual 60fps LED Studio Meter                              */
/* -------------------------------------------------------------------------- */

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
    if (tel.rawBypass) return { level01: 0, displayText: "0 dB" };
    if (isDim) return { level01: 0, displayText: "BYP" };
    const attenDb = tel.isPlaying
      ? Math.min(0, tel.postHumDb - tel.preHumDb)
      : Math.min(0, evaluateCompiledTransferCurveDb(60, compiledGraph));
    return {
      level01: Math.min(1, Math.abs(attenDb) / 24),
      displayText: `${Math.round(attenDb)} dB`,
    };
  }
  const db = source === "input" ? tel.inputDb : tel.outputDb;
  return {
    level01: tel.isPlaying ? Math.max(0, Math.min(1, (db + 54) / 48)) : 0,
    displayText:
      isDim && source !== "input" ? "BYP" : tel.isPlaying && db > -58 ? db.toFixed(1) : "-∞",
  };
}

function paintColumn(
  segs: Array<HTMLDivElement | null>,
  source: MeterSource,
  lit: number,
  peak: number,
  isPlaying: boolean,
  isDim: boolean,
) {
  for (let i = 0; i < METER_SEGMENTS; i++) {
    const el = segs[i];
    if (!el) continue;
    const fromBottom = METER_SEGMENTS - 1 - i;

    if (source === "gr") {
      const active = isPlaying && i < lit;
      el.style.backgroundColor = !isPlaying
        ? !isDim && i === 0
          ? "rgba(34,211,238,0.28)"
          : "#1a1e26"
        : active
          ? i >= 7
            ? "#f59e0b"
            : "#22d3ee"
          : peak > 0 && i === peak
            ? "rgba(34,211,238,0.72)"
            : "#1a1e26";
      continue;
    }

    if (source === "hum") {
      if (!isPlaying) {
        el.style.backgroundColor =
          !isDim && fromBottom < lit
            ? fromBottom === lit - 1
              ? "rgba(16,185,129,0.55)"
              : "rgba(16,185,129,0.22)"
            : "#1a1e26";
      } else {
        el.style.backgroundColor =
          fromBottom < lit
            ? fromBottom >= 6
              ? "#10b981"
              : "#22d3ee"
            : peak > 0 && fromBottom === peak
              ? "rgba(16,185,129,0.75)"
              : "#1a1e26";
      }
      continue;
    }

    if (!isPlaying) {
      el.style.backgroundColor =
        !isDim && fromBottom === 0
          ? "rgba(16,185,129,0.34)"
          : !isDim && fromBottom === 4
            ? "rgba(245,158,11,0.2)"
            : "#1a1e26";
    } else if (fromBottom < lit) {
      el.style.backgroundColor =
        fromBottom >= 8 ? "#ef4444" : fromBottom >= 6 ? "#f59e0b" : "#10b981";
    } else if (peak > 0 && fromBottom === peak) {
      el.style.backgroundColor = fromBottom >= 8 ? "rgba(239,68,68,0.85)" : "rgba(245,158,11,0.8)";
    } else {
      el.style.backgroundColor = "#1a1e26";
    }
  }
}

function StudioMeter({ channels }: { channels: Array<{ label: string; source: MeterSource }> }) {
  const { bypassed } = useModuleVisual();
  const { rawBypass, compiledGraph } = useRackRuntime();
  const dimmed = bypassed || rawBypass;
  const dimmedRef = useRef(dimmed);
  dimmedRef.current = dimmed;
  const graphRef = useRef(compiledGraph);
  graphRef.current = compiledGraph;

  const segCols = useRef<Array<Array<HTMLDivElement | null>>>(channels.map(() => []));
  const readouts = useRef<Array<HTMLSpanElement | null>>([]);
  const smooth = useRef<number[]>(channels.map(() => 0));
  const peaks = useRef<number[]>(channels.map(() => 0));

  const channelsRef = useRef(channels);
  channelsRef.current = channels;

  useEffect(() => {
    let rafId = 0;
    const tick = () => {
      const tel = dspEngine.getTelemetry();
      const isDim = dimmedRef.current;
      const list = channelsRef.current;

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
        const lit = suppressed
          ? 0
          : Math.round((tel.isPlaying ? next : sample.level01) * METER_SEGMENTS);
        const pk =
          tel.isPlaying && !suppressed
            ? Math.min(METER_SEGMENTS - 1, Math.round((peaks.current[ci] ?? 0) * METER_SEGMENTS))
            : 0;
        paintColumn(segCols.current[ci] ?? [], ch.source, lit, pk, tel.isPlaying, isDim);
        const ro = readouts.current[ci];
        if (ro) ro.textContent = sample.displayText;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const isDual = channels.length > 1;
  const meterSlots = Array.from({ length: METER_SEGMENTS }, (_, n) => ({
    slotId: `seg-${n}`,
    slotIdx: n,
  }));
  return (
    <div
      className={`flex flex-col items-center justify-center select-none ${dimmed && channels[0]?.source !== "input" ? "opacity-45" : ""}`}
    >
      <div className="rack-well flex items-center gap-1.5 rounded border border-[#2a2e38] px-2 py-1">
        {channels.map((ch, ci) => (
          <React.Fragment key={`${ch.source}-${ch.label}`}>
            {ci > 0 && <div className="h-[46px] w-px bg-white/[0.06]" />}
            <div className="flex flex-col gap-[2px]">
              {meterSlots.map(({ slotId, slotIdx }) => (
                <div
                  key={slotId}
                  ref={(el) => {
                    const col = segCols.current[ci] ?? [];
                    col[slotIdx] = el;
                    segCols.current[ci] = col;
                  }}
                  className={`h-[3px] rounded-[1px] bg-[#1a1e26] ${isDual ? "w-3" : "w-4"}`}
                />
              ))}
            </div>
          </React.Fragment>
        ))}
      </div>
      <span className="mt-1 max-w-[76px] truncate text-[8px] font-semibold tracking-[0.1em] text-[#b4b0a8] uppercase">
        {isDual
          ? channels
              .map((c) =>
                c.source === "input" ? "IN" : c.source === "output" ? "OUT" : c.label.slice(0, 4),
              )
              .join(" / ")
          : channels[0]?.label}
      </span>
      <div className="font-mono-tech flex items-center gap-1 text-[9px] font-medium leading-tight text-[#d8d4cb]">
        {channels.map((ch, ci) => (
          <React.Fragment key={`${ch.source}-${ch.label}-val`}>
            {ci > 0 && <span className="text-[#4a505d]">·</span>}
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
  component: ({ props }) => (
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
    if (isMeterElement(curr) && isMeterElement(next)) {
      out.push(
        <StudioMeter
          key={`dual-${i}`}
          channels={[
            { label: String(curr.props.label ?? curr.props.source), source: curr.props.source },
            { label: String(next.props.label ?? next.props.source), source: next.props.source },
          ]}
        />,
      );
      i += 1;
    } else {
      out.push(<React.Fragment key={`c-${i}`}>{renderNode(curr)}</React.Fragment>);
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
  const { patchedIds, patchGeneration, rawBypass, activeStageId, compiledGraph } = useRackRuntime();
  const isBypassed = Boolean(bypassField.value);
  const tokens = ACCENT_TOKENS[accent] ?? ACCENT_TOKENS.amber;
  const isJustPatched = (statementId != null && patchedIds.has(statementId)) || patchedIds.has(id);
  const isFocused = activeStageId === id;
  const dimmed = isBypassed || rawBypass;

  const compiledStage = compiledGraph.stages.find((s) => s.id === id);
  const isUnsupported = Boolean(compiledStage?.unsupported) || !VALID_DSP_STAGE_SET.has(stageType);
  const safeType = VALID_DSP_STAGE_SET.has(stageType) ? (stageType as DspStageType) : null;

  return (
    <ModuleVisualContext.Provider value={{ accent, bypassed: isBypassed, stageId: id }}>
      <section
        key={isJustPatched ? `${id}-patch-${patchGeneration}` : id}
        data-rack-module={id}
        data-stage-type={stageType}
        data-unsupported={isUnsupported ? "true" : "false"}
        data-patched={isJustPatched ? "true" : "false"}
        className={`rack-faceplate relative flex min-h-[214px] min-w-[178px] flex-1 basis-0 flex-col overflow-hidden rounded-lg border transition-all duration-200 ${
          isUnsupported
            ? "border-amber-400/65"
            : isJustPatched
              ? "rack-module-patched border-emerald-400/70"
              : isFocused
                ? "border-amber-400/70 shadow-[0_0_20px_rgba(245,158,11,0.22)]"
                : "border-[#2c303b]"
        } ${dimmed ? "opacity-55" : "opacity-100"}`}
      >
        <div
          className={`h-[3px] w-full shrink-0 ${dimmed ? "bg-[#383d48]" : isUnsupported ? "bg-amber-400" : tokens.stripClass}`}
        />

        <div className="flex h-[40px] shrink-0 items-center justify-between gap-1.5 border-b border-black/45 px-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h3 className="font-display truncate text-[11px] font-bold tracking-[0.06em] text-[#f4f1ea] uppercase">
                {name}
              </h3>
              {isUnsupported ? (
                <span className="font-mono-tech shrink-0 rounded border border-amber-400/70 bg-amber-500/20 px-1 text-[7.5px] font-bold text-amber-200 uppercase">
                  PASS
                </span>
              ) : isJustPatched ? (
                <span className="font-mono-tech shrink-0 rounded border border-emerald-400/50 bg-emerald-500/20 px-1 text-[7.5px] font-semibold text-emerald-200 uppercase">
                  NEW
                </span>
              ) : null}
            </div>
            <span className="font-mono-tech block truncate text-[8px] tracking-[0.1em] text-[#838894] uppercase">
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
                ? "border-[#343944] bg-[#13151a] text-[#7a7f8a]"
                : isUnsupported
                  ? "border-amber-400/50 bg-amber-500/15 text-amber-200"
                  : "border-emerald-500/40 bg-emerald-500/12 text-emerald-300"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                dimmed
                  ? "bg-[#464b57]"
                  : isUnsupported
                    ? "bg-amber-400"
                    : "bg-emerald-400 shadow-[0_0_6px_rgba(16,185,129,0.9)]"
              }`}
            />
            {isBypassed ? "BYP" : rawBypass ? "RAW" : isUnsupported ? "PASS" : "ON"}
          </button>
        </div>

        <div
          className={`grid flex-1 content-center place-items-center gap-x-1.5 gap-y-2 px-2 py-2 ${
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
    controls: z.array(z.union([Knob.ref, Toggle.ref, Meter.ref])),
  }),
  component: ({ props, renderNode, statementId }) => (
    <ModuleFaceplate
      id={props.id}
      name={props.name}
      accent={props.accent}
      stageType={props.stageType}
      rawBypassed={props.bypassed}
      controls={renderPairedControls(
        Array.isArray(props.controls) ? props.controls : [],
        renderNode,
      )}
      statementId={statementId}
    />
  ),
});

export const Note = defineComponent({
  name: "Note",
  description: COMPONENT_DESCRIPTIONS.Note,
  props: notePropsSchema,
  component: ({ props }) => (
    <div className="flex shrink-0 items-center gap-1.5 rounded border border-[#2a2e38] bg-[#14161b] px-2 py-0.5">
      <span className="font-mono-tech shrink-0 text-[8.5px] font-semibold tracking-wider text-amber-300 uppercase">
        {props.tag}
      </span>
      <span className="whitespace-nowrap text-[10px] text-[#bbb6ac]">{props.detail}</span>
    </div>
  ),
});

export const Groove = defineComponent({
  name: "Groove",
  description: COMPONENT_DESCRIPTIONS.Groove,
  props: groovePropsSchema,
  component: ({ props }) => (
    <span className="font-mono-tech inline-flex shrink-0 items-center gap-1.5 rounded border border-cyan-400/45 bg-cyan-500/14 px-2 py-0.5 text-[8.5px] font-semibold tracking-wider text-cyan-200 uppercase">
      <span className="h-1.5 w-1.5 rounded-full bg-cyan-300" />
      GROOVE · {Math.round(props.bpm)} BPM · {props.instrument} / {props.drumStyle}
    </span>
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
    const { isStreaming, rawBypass } = useRackRuntime();

    return (
      <div className="relative flex h-full flex-col overflow-hidden rounded-xl border border-[#2c303a] bg-[#14161b] shadow-[0_18px_42px_-20px_rgba(0,0,0,0.85)]">
        {/* Clean single-row Rack Bay Header (34px, no duplicate node count pills!) */}
        <div className="relative flex h-[34px] shrink-0 items-center justify-between gap-2 overflow-hidden border-b border-[#252932] bg-gradient-to-b from-[#1d2027] to-[#17191f] px-3">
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
                  ? "animate-led-pulse bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.9)]"
                  : rawBypass
                    ? "bg-red-400"
                    : "bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.85)]"
              }`}
            />
            <h2 className="font-display truncate text-[12.5px] font-bold tracking-tight text-[#f4f1ea]">
              {props.title}
            </h2>
            <span className="hidden truncate text-[11px] text-[#949088] lg:inline">
              — {props.subtitle}
            </span>
          </div>

          <div className="font-mono-tech flex shrink-0 items-center gap-1.5 text-[9px]">
            {props.source && renderNode(props.source)}
            {isStreaming && (
              <span className="flex items-center gap-1 rounded border border-amber-400/55 bg-amber-500/18 px-2 py-0.5 font-semibold tracking-wider text-amber-200 uppercase">
                <span className="h-1.5 w-1.5 animate-ping rounded-full bg-amber-300" />
                REWIRING...
              </span>
            )}
            {rawBypass && (
              <span className="rounded border border-red-500/45 bg-red-500/15 px-2 py-0.5 font-semibold text-red-300 uppercase">
                RAW BYPASS
              </span>
            )}
          </div>
        </div>

        {/* Horizontal 500-Series Module Bay (cards sit left-to-right in exact series order) */}
        <div className="flex min-h-0 flex-1 flex-nowrap gap-2 overflow-x-auto px-2.5 py-2">
          {renderNode(props.modules)}
        </div>

        {/* Compact Engineering Notes Strip (only when present; hidden on very short viewports if tight) */}
        {props.notes && props.notes.length > 0 && (
          <div className="flex h-[28px] shrink-0 items-center gap-2 border-t border-[#232730] bg-[#101216] px-3">
            <div className="relative min-w-0 flex-1 overflow-hidden">
              <div className="notes-scroll flex items-center gap-1.5 overflow-x-auto pr-8">
                {renderNode(props.notes)}
              </div>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-[#101216] to-transparent"
              />
            </div>
          </div>
        )}
      </div>
    );
  },
});

export const rackLibrary = createLibrary({
  id: "racksmith-dsp-rack",
  root: "Rack",
  components: [Rack, Module, Knob, Toggle, Meter, Note, Groove],
  componentGroups: RACK_COMPONENT_GROUPS,
});

export const library = rackLibrary;
export default rackLibrary;
