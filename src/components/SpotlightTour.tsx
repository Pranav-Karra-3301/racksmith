import { ArrowLeft, ArrowRight, Play, X } from "lucide-react";
import React, { useEffect, useLayoutEffect, useState } from "react";

interface TourStep {
  id: string;
  selector: string;
  title: string;
  body: React.ReactNode;
  placement: "top" | "bottom" | "right" | "left";
  accent: "amber" | "emerald" | "cyan";
}

interface SpotlightTourProps {
  onPlayDemo: () => void;
  onStartFromScratch: () => void;
  onDismiss: () => void;
}

const STEPS: TourStep[] = [
  {
    id: "prompt",
    selector: '[data-tour="prompt-console"]',
    title: "Just type any sound",
    body: (
      <>
        Describe any vibe or fix — <span className="text-amber-300">Live Edit</span> tweaks this
        rack, or switch to <span className="text-emerald-300">New Rack</span> to build from scratch.
      </>
    ),
    placement: "bottom",
    accent: "amber",
  },
  {
    id: "transport",
    selector: '[data-tour="transport"]',
    title: "Play & flip A/B",
    body: (
      <>
        Hit <span className="text-amber-300">Play Loop</span> (Space) and toggle{" "}
        <span className="text-emerald-300">Processed / Raw</span> (B) to hear the before &amp;
        after — or switch clips / load your own audio.
      </>
    ),
    placement: "right",
    accent: "emerald",
  },
  {
    id: "spectrum",
    selector: '[data-tour="spectrum"]',
    title: "Click faults or drag the curve",
    body: (
      <>
        Click any red <span className="text-rose-300">⚡ fault pin</span> to auto-fix it live, or
        drag the glowing EQ dots directly on the graph.
      </>
    ),
    placement: "bottom",
    accent: "cyan",
  },
  {
    id: "rack",
    selector: '[data-tour="rack-bay"]',
    title: "Real live WebAudio hardware",
    body: (
      <>
        Every knob here is live DSP compiled by OpenUI. Press{" "}
        <span className="text-amber-300">I</span> anytime to watch OpenUI Lang stream &amp; patch
        live.
      </>
    ),
    placement: "top",
    accent: "amber",
  },
];

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const PAD = 7;
const CARD_W = 336;
const CARD_EST_H = 166;

export const SpotlightTour: React.FC<SpotlightTourProps> = ({
  onPlayDemo,
  onStartFromScratch,
  onDismiss,
}) => {
  const [stepIdx, setStepIdx] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight });

  const step = STEPS[stepIdx];
  const isFirst = stepIdx === 0;
  const isLast = stepIdx === STEPS.length - 1;

  // Measure highlighted element cleanly on step change or window resize
  useLayoutEffect(() => {
    const measure = () => {
      setVp({ w: window.innerWidth, h: window.innerHeight });
      const el = document.querySelector(step.selector);
      if (!el) {
        setRect(null);
        return;
      }
      const r = el.getBoundingClientRect();
      setRect({
        top: Math.max(4, r.top - PAD),
        left: Math.max(4, r.left - PAD),
        width: r.width + PAD * 2,
        height: r.height + PAD * 2,
      });
    };

    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    const t = window.setTimeout(measure, 60);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
      window.clearTimeout(t);
    };
  }, [step.selector]);

  // Keyboard navigation (Enter / ArrowRight / ArrowLeft / Escape)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onDismiss();
      } else if (e.key === "ArrowRight" || e.key === "Enter") {
        e.preventDefault();
        if (isLast) onPlayDemo();
        else setStepIdx((i) => Math.min(STEPS.length - 1, i + 1));
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setStepIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [isLast, onDismiss, onPlayDemo]);

  // Compute crisp non-overlapping tooltip coordinates
  const cardStyle: React.CSSProperties = (() => {
    if (!rect) {
      return {
        top: "50%",
        left: "50%",
        transform: "translate(-50%, -50%)",
      };
    }

    const gap = 14;
    let top = rect.top + rect.height + gap;
    let left = rect.left + rect.width / 2 - CARD_W / 2;

    if (step.placement === "top") {
      top = rect.top - CARD_EST_H - gap;
    } else if (step.placement === "right") {
      top = rect.top + 16;
      left = rect.left + rect.width + gap;
    } else if (step.placement === "left") {
      top = rect.top + 16;
      left = rect.left - CARD_W - gap;
    }

    // Clamp cleanly inside viewport margins
    left = Math.max(16, Math.min(vp.w - CARD_W - 16, left));
    top = Math.max(16, Math.min(vp.h - CARD_EST_H - 16, top));
    return { top, left };
  })();

  const ringColor =
    step.accent === "emerald"
      ? "rgba(52, 211, 153, 0.85)"
      : step.accent === "cyan"
        ? "rgba(34, 211, 238, 0.85)"
        : "rgba(245, 158, 11, 0.9)";

  return (
    <div
      className="fixed inset-0 z-50"
      role="dialog"
      aria-modal="true"
      aria-label={`Racksmith Guide Step ${stepIdx + 1} of ${STEPS.length}`}
    >
      {/* Dimmed Backdrop with crisp SVG Cutout */}
      <svg
        className="fixed inset-0 h-full w-full"
        width={vp.w}
        height={vp.h}
        onClick={onDismiss}
      >
        <defs>
          <mask id="racksmith-tour-mask">
            <rect x="0" y="0" width={vp.w} height={vp.h} fill="white" />
            {rect && (
              <rect
                x={rect.left}
                y={rect.top}
                width={rect.width}
                height={rect.height}
                rx="13"
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width={vp.w}
          height={vp.h}
          fill="rgba(5, 7, 11, 0.72)"
          mask="url(#racksmith-tour-mask)"
        />
      </svg>

      {/* Glowing Spotlight Ring around highlighted UI element */}
      {rect && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed rounded-[13px] transition-all duration-200 ease-out"
          style={{
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
            border: `2px solid ${ringColor}`,
            boxShadow: `0 0 0 1px rgba(255,255,255,0.08), 0 0 28px ${ringColor.replace("0.85", "0.32").replace("0.9", "0.34")}`,
          }}
        />
      )}

      {/* Single Minimal Floating Tooltip Card (Zero clutter, zero nested boxes) */}
      <div
        className="fixed z-10 w-[336px] rounded-xl border border-[#3a404f] bg-[#141820]/96 px-4 py-3.5 shadow-[0_20px_50px_rgba(0,0,0,0.85)] backdrop-blur-md transition-all duration-200 ease-out"
        style={cardStyle}
      >
        {/* Top Row: Step Dots + Skip */}
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            {STEPS.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStepIdx(idx)}
                aria-label={`Go to step ${idx + 1}`}
                className={`h-1.5 cursor-pointer rounded-full transition-all ${
                  idx === stepIdx
                    ? "w-5 bg-amber-400"
                    : idx < stepIdx
                      ? "w-1.5 bg-emerald-400/70"
                      : "w-1.5 bg-[#3a404e] hover:bg-[#576075]"
                }`}
              />
            ))}
            <span className="font-mono-tech ml-1.5 text-[9.5px] font-semibold text-[#858a96]">
              {stepIdx + 1} / {STEPS.length}
            </span>
          </div>

          <button
            type="button"
            onClick={onDismiss}
            className="font-mono-tech flex cursor-pointer items-center gap-1 text-[10px] text-[#8d929e] transition-colors hover:text-white"
          >
            <span>Skip</span>
            <X className="h-3 w-3" />
          </button>
        </div>

        {/* Title & 1-sentence Body */}
        <h3 className="font-display text-[15px] font-bold tracking-wide text-[#f6f3ec]">
          {step.title}
        </h3>
        <p className="mt-1 text-[12.5px] leading-relaxed text-[#c3bfb6]">{step.body}</p>

        {/* Clean Action Footer */}
        <div className="mt-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {!isFirst && (
              <button
                type="button"
                onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                className="font-mono-tech flex cursor-pointer items-center gap-1 text-[10.5px] font-semibold text-[#9aa0ad] transition-colors hover:text-white"
              >
                <ArrowLeft className="h-3 w-3" />
                Back
              </button>
            )}
            {(isFirst || isLast) && (
              <button
                type="button"
                onClick={onStartFromScratch}
                className="font-mono-tech cursor-pointer text-[10.5px] font-semibold text-cyan-300/90 transition-colors hover:text-cyan-200"
              >
                Start blank
              </button>
            )}
          </div>

          {isLast ? (
            <button
              type="button"
              onClick={onPlayDemo}
              className="font-mono-tech flex cursor-pointer items-center gap-1.5 rounded-lg bg-gradient-to-b from-amber-400 to-amber-500 px-3.5 py-1.5 text-[11px] font-bold tracking-wider text-[#111214] uppercase shadow-[0_0_16px_rgba(245,158,11,0.35)] hover:brightness-105"
            >
              <Play className="h-3 w-3 fill-current" />
              Play Demo
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setStepIdx((i) => Math.min(STEPS.length - 1, i + 1))}
              className="font-mono-tech flex cursor-pointer items-center gap-1 rounded-lg bg-amber-400 px-3.5 py-1.5 text-[11px] font-bold tracking-wider text-[#111214] uppercase hover:bg-amber-300"
            >
              Next
              <ArrowRight className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
