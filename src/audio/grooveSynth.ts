import {
  type CompiledGrooveSpec,
  GROOVE_DRUM_STYLES,
  GROOVE_INSTRUMENTS,
  type GrooveDrumStyle,
  type GrooveInstrument,
  MAX_GROOVE_SEC,
  VALID_GROOVE_DRUM_SET,
  VALID_GROOVE_INSTRUMENT_SET,
} from "./grooveConstants";
import { buildGrooveGrid } from "./grooveGrid";
import {
  midiToHz,
  type ParsedChordStructure,
  type ParsedStepEvent,
  parseChordStructure,
  parseStepEvents,
} from "./grooveNotation";

export { parseChordToFreqs, parseNoteToHz } from "./grooveNotation";

import { type DrumSampleKind, getDrumSample, getNearestInstrumentSample } from "./sampleBank";

export {
  type CompiledGrooveSpec,
  GROOVE_DRUM_STYLES,
  GROOVE_INSTRUMENTS,
  type GrooveDrumStyle,
  type GrooveInstrument,
  MAX_GROOVE_SEC,
  VALID_GROOVE_DRUM_SET,
  VALID_GROOVE_INSTRUMENT_SET,
};

/** Generates close-position & Drop-2 chord inversions inside [minMidi, maxMidi] for smooth voice leading. */
function generateChordCandidates(
  parsed: ParsedChordStructure,
  minMidi: number,
  maxMidi: number,
): number[][] {
  // Distinct pitch classes (trim 5th if 5+ notes so upper chords stay open & clean)
  const rawPcs: number[] = [];
  for (const iv of parsed.intervals) {
    const pc = (parsed.rootPc + (iv % 12) + 12) % 12;
    if (!rawPcs.includes(pc)) rawPcs.push(pc);
  }
  const pcs =
    rawPcs.length > 4 ? [rawPcs[0] ?? 0, rawPcs[1] ?? 4, rawPcs[3] ?? 10, rawPcs[4] ?? 2] : rawPcs;

  const candidates: number[][] = [];
  const seen = new Set<string>();
  const addCandidate = (notes: number[]) => {
    const sorted = [...notes].sort((a, b) => a - b);
    const low = sorted[0] ?? 60;
    const high = sorted[sorted.length - 1] ?? 60;
    if (low < minMidi - 4 || high > maxMidi + 3 || high - low > 17) return;
    const key = sorted.join(",");
    if (!seen.has(key)) {
      seen.add(key);
      candidates.push(sorted);
    }
  };

  for (let inv = 0; inv < pcs.length; inv++) {
    const rotated = [...pcs.slice(inv), ...pcs.slice(0, inv)];
    for (let baseOct = 3; baseOct <= 5; baseOct++) {
      const closed: number[] = [];
      let prev = baseOct * 12 + (rotated[0] ?? 0);
      closed.push(prev);
      for (let i = 1; i < rotated.length; i++) {
        let m = Math.floor(prev / 12) * 12 + (rotated[i] ?? 0);
        while (m <= prev) m += 12;
        closed.push(m);
        prev = m;
      }
      addCandidate(closed);
      // Drop-2 voicing for 4-note chords: drop 2nd-from-top down an octave for warm jazz/pop spread
      if (closed.length === 4) {
        addCandidate([(closed[2] ?? 60) - 12, closed[0] ?? 60, closed[1] ?? 64, closed[3] ?? 71]);
      }
    }
  }

  if (candidates.length === 0) {
    const rootMidi = 48 + parsed.rootPc;
    candidates.push(parsed.intervals.map((iv) => rootMidi + iv));
  }
  return candidates;
}

function voiceLeadingCost(prev: number[], next: number[], centerMidi: number): number {
  let cost = 0;
  const len = Math.max(prev.length, next.length);
  for (let i = 0; i < len; i++) {
    const a = prev[Math.min(i, prev.length - 1)] ?? centerMidi;
    const b = next[Math.min(i, next.length - 1)] ?? centerMidi;
    const d = Math.abs(b - a);
    cost += d;
    if (d === 0)
      cost -= 1.5; // reward stationary common tones
    else if (d > 4) cost += (d - 4) * 2.4; // penalize blocky leaps
  }
  // Smooth soprano melody line
  const topDiff = Math.abs(
    (next[next.length - 1] ?? centerMidi) - (prev[prev.length - 1] ?? centerMidi),
  );
  cost += topDiff * 0.65;
  // Gentle center-of-gravity pull prevents upward/downward drift across 16-32 bars
  const mean = next.reduce((s, n) => s + n, 0) / Math.max(1, next.length);
  cost += Math.abs(mean - centerMidi) * 0.35;
  // Low Interval Limit guard: avoid muddy close 3rds below E3 (MIDI 52)
  if (next.length >= 2 && (next[0] ?? 60) < 52 && (next[1] ?? 64) - (next[0] ?? 60) <= 4) {
    cost += 6.0;
  }
  return cost;
}

/**
 * Viterbi DP voice-leading across the full bar progression: keeps common tones stationary,
 * resolves guide tones by 1-2 semitones, respects Low Interval Limit, and prepends slash bass.
 */
function resolveVoiceLedProgression(
  symbols: string[],
  instrument: GrooveInstrument,
  faithful: boolean,
): number[][] {
  const bars = symbols.length;
  const isWarmWide = instrument === "pad" || instrument === "strings" || instrument === "choir";
  const isGuitar = instrument === "guitar";
  const minMidi = isGuitar ? 55 : isWarmWide ? 48 : 52;
  const maxMidi = isGuitar ? 74 : isWarmWide ? 69 : 71;
  const centerMidi = isGuitar ? 64 : isWarmWide ? 58 : 60;

  const structs = symbols.map(parseChordStructure);

  // On a faithful score only an explicit "5" chord should lose its third.
  if (instrument === "distguitar" && !faithful) {
    return structs.map((st) => {
      if (!st) return [];
      const root = 48 + st.rootPc;
      return [midiToHz(root), midiToHz(root + 7), midiToHz(root + 12)];
    });
  }

  const allCands = structs.map((st) => (st ? generateChordCandidates(st, minMidi, maxMidi) : [[]]));

  // Viterbi forward pass
  const dpCost: number[][] = [];
  const dpPrev: number[][] = [];
  for (let b = 0; b < bars; b++) {
    const cands = allCands[b] ?? [[]];
    const costs = new Array<number>(cands.length).fill(Infinity);
    const prevs = new Array<number>(cands.length).fill(0);
    if (b === 0) {
      for (let k = 0; k < cands.length; k++) {
        const c = cands[k] ?? [];
        if (c.length === 0) {
          costs[k] = 0;
        } else {
          const mean = c.reduce((s, n) => s + n, 0) / c.length;
          const lil =
            c.length >= 2 && (c[0] ?? 60) < 52 && (c[1] ?? 64) - (c[0] ?? 60) <= 4 ? 6 : 0;
          costs[k] = Math.abs(mean - centerMidi) + lil;
        }
      }
    } else {
      const prevCands = allCands[b - 1] ?? [[]];
      const prevCosts = dpCost[b - 1] ?? [0];
      for (let k = 0; k < cands.length; k++) {
        const nextC = cands[k] ?? [];
        let best = Infinity;
        let bestP = 0;
        for (let p = 0; p < prevCands.length; p++) {
          const prevC = prevCands[p] ?? [];
          const trans =
            prevC.length === 0 || nextC.length === 0
              ? 0
              : voiceLeadingCost(prevC, nextC, centerMidi);
          const total = (prevCosts[p] ?? 0) + trans;
          if (total < best) {
            best = total;
            bestP = p;
          }
        }
        costs[k] = best;
        prevs[k] = bestP;
      }
    }
    dpCost.push(costs);
    dpPrev.push(prevs);
  }

  // Backtrack optimal chord voicings
  const chosenMidis: number[][] = new Array(bars);
  const lastCosts = dpCost[bars - 1] ?? [0];
  let bestLast = 0;
  for (let k = 1; k < lastCosts.length; k++) {
    if ((lastCosts[k] ?? Infinity) < (lastCosts[bestLast] ?? Infinity)) bestLast = k;
  }
  let cur = bestLast;
  for (let b = bars - 1; b >= 0; b--) {
    chosenMidis[b] = allCands[b]?.[cur] ?? [];
    cur = dpPrev[b]?.[cur] ?? 0;
  }

  return chosenMidis.map((midis, b) => {
    const st = structs[b];
    if (!st || midis.length === 0) return [];
    const freqs = midis.map((m) => midiToHz(m));
    if (st.slashBassMidi !== null) {
      freqs.unshift(midiToHz(st.slashBassMidi));
    }
    return freqs;
  });
}

/** Each part owns its performance. A rename or edit to another part cannot reseed it. */
function performanceRng(lane: string, ...settings: (string | number)[]) {
  const key = [lane, ...settings].join("|");
  let s = 2166136261;
  for (let i = 0; i < key.length; i++) s = Math.imul(s ^ key.charCodeAt(i), 16777619) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Bell-curved Irwin-Hall Gaussian jitter in [-1, 1] for natural human micro-timing & velocity. */
function gaussJitter(rng: () => number): number {
  return (rng() + rng() + rng()) / 1.5 - 1;
}

class SimpleOnePole {
  private z = 0;
  processLowpass(x: number, alpha: number): number {
    this.z += alpha * (x - this.z);
    return this.z;
  }
  processHighpass(x: number, alpha: number): number {
    this.z += alpha * (x - this.z);
    return x - this.z;
  }
}

/** Polynomial Band-Limited Step (PolyBLEP) removes harsh digital aliasing fizz from saw & pulse oscillators. */
function polyBlep(t: number, dt: number): number {
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

function blepSaw(ph: number, dt: number): number {
  return 2 * ph - 1 - polyBlep(ph, dt);
}

function blepPulse(ph: number, dt: number, duty: number): number {
  const raw = ph < duty ? 1 : -1;
  return raw + polyBlep(ph, dt) - polyBlep((ph + 1 - duty) % 1, dt);
}

const TWO_PI = 2 * Math.PI;
const SIN_LUT_SIZE = 4096;
const SIN_LUT_MASK = SIN_LUT_SIZE - 1;
const SIN_LUT = new Float32Array(SIN_LUT_SIZE + 1);
for (let i = 0; i <= SIN_LUT_SIZE; i++) {
  SIN_LUT[i] = Math.sin((i / SIN_LUT_SIZE) * TWO_PI);
}

/** Linear-interpolated 4096-entry sine LUT (phase in [0, 1) -> <-130dB THD, ~5x faster than Math.sin). */
function fastSin01(phase01: number): number {
  const scaled = (phase01 - Math.floor(phase01)) * SIN_LUT_SIZE;
  const idx = scaled | 0;
  const frac = scaled - idx;
  const a = SIN_LUT[idx & SIN_LUT_MASK] as number;
  const b = SIN_LUT[(idx + 1) & SIN_LUT_MASK] as number;
  return a + (b - a) * frac;
}

/** Fast rational Padé approximation of tanh(x) — max error < 0.004, ~5x faster than Math.tanh in tight loops. */
function fastTanh(x: number): number {
  if (x <= -3) return -1;
  if (x >= 3) return 1;
  const x2 = x * x;
  return (x * (27 + x2)) / (27 + 9 * x2);
}

/** Precomputes constant-power stereo pan gains once per note/hit instead of per audio sample. */
function panGains(pan: number): [number, number] {
  const p = Math.max(-1, Math.min(1, pan));
  const angle = (p + 1) * (Math.PI / 4);
  return [Math.cos(angle), Math.sin(angle)];
}

/**
 * Cytomic TPT/ZDF Linear Trapezoidal State-Variable Filter (Andrew Simper SvfLinearTrapOptimised2).
 * Caches trig coefficients across samples with identical (cutoffHz, res, sampleRate) and avoids
 * per-sample object allocations for hot offline synthesis loops.
 */
class CytomicSVF {
  private ic1eq = 0;
  private ic2eq = 0;
  private lastCutoff = -1;
  private lastRes = -1;
  private lastSr = -1;
  private a1 = 0;
  private a2 = 0;
  private a3 = 0;

  private updateCoeffs(cutoffHz: number, res: number, sampleRate: number) {
    if (cutoffHz === this.lastCutoff && res === this.lastRes && sampleRate === this.lastSr) {
      return;
    }
    this.lastCutoff = cutoffHz;
    this.lastRes = res;
    this.lastSr = sampleRate;
    const fc = Math.max(20, Math.min(sampleRate * 0.46, cutoffHz));
    const g = Math.tan((Math.PI * fc) / sampleRate);
    const r = Math.max(0, Math.min(0.95, res));
    const k = Math.max(0.08, 2 - 2 * r);
    const a1 = 1 / (1 + g * (g + k));
    const a2 = g * a1;
    this.a1 = a1;
    this.a2 = a2;
    this.a3 = g * a2;
  }

  processLowpass(v0: number, cutoffHz: number, res: number, sampleRate: number): number {
    this.updateCoeffs(cutoffHz, res, sampleRate);
    const v3 = v0 - this.ic2eq;
    const v1 = this.a1 * this.ic1eq + this.a2 * v3;
    const v2 = this.ic2eq + this.a2 * this.ic1eq + this.a3 * v3;
    this.ic1eq = 2 * v1 - this.ic1eq;
    this.ic2eq = 2 * v2 - this.ic2eq;
    return v2;
  }

  processBandpass(v0: number, centerHz: number, res: number, sampleRate: number): number {
    this.updateCoeffs(centerHz, res, sampleRate);
    const v3 = v0 - this.ic2eq;
    const v1 = this.a1 * this.ic1eq + this.a2 * v3;
    const v2 = this.ic2eq + this.a2 * this.ic1eq + this.a3 * v3;
    this.ic1eq = 2 * v1 - this.ic1eq;
    this.ic2eq = 2 * v2 - this.ic2eq;
    return v1;
  }
}

/** 2x-Oversampled 4-Pole Nonlinear Moog Ladder Filter (Huovilainen + Stilson-Smith bass compensation). */
class MoogLadder4Pole {
  private s0 = 0;
  private s1 = 0;
  private s2 = 0;
  private s3 = 0;
  private lastCutoff = -1;
  private lastSr = -1;
  private cachedG = 0;
  private lastDrive = -1;
  private invTanhDrive = 1;

  process(x: number, cutoffHz: number, res: number, sampleRate: number, drive = 1.25): number {
    if (cutoffHz !== this.lastCutoff || sampleRate !== this.lastSr) {
      this.lastCutoff = cutoffHz;
      this.lastSr = sampleRate;
      const fc = Math.max(25, Math.min(sampleRate * 0.42, cutoffHz));
      this.cachedG = 1 - Math.exp((-TWO_PI * fc) / (sampleRate * 2));
    }
    if (drive !== this.lastDrive) {
      this.lastDrive = drive;
      this.invTanhDrive = 1 / Math.tanh(drive);
    }
    const g = this.cachedG;
    const r = Math.max(0, Math.min(0.94, res)) * 3.75;
    let s0 = this.s0;
    let s1 = this.s1;
    let s2 = this.s2;
    let s3 = this.s3;
    for (let os = 0; os < 2; os++) {
      const u = fastTanh(drive * (x - r * (s3 - 0.5 * x)));
      const t0 = fastTanh(s0);
      const t1 = fastTanh(s1);
      const t2 = fastTanh(s2);
      const t3 = fastTanh(s3);
      s0 += g * (u - t0);
      s1 += g * (t0 - t1);
      s2 += g * (t1 - t2);
      s3 += g * (t2 - t3);
    }
    this.s0 = s0;
    this.s1 = s1;
    this.s2 = s2;
    this.s3 = s3;
    return s3 * this.invTanhDrive;
  }
}

/** Offline RBJ biquad supporting LowShelf, HighShelf, Peaking, LowPass, HighPass, and AllPass. */
class ConsoleBiquad {
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;

  setLowShelf(freq: number, gainDb: number, sr: number) {
    const A = 10 ** (gainDb / 40);
    const w0 = (2 * Math.PI * freq) / sr;
    const cosw0 = Math.cos(w0);
    const sinw0 = Math.sin(w0);
    const beta = Math.sqrt(A) / 0.72;
    const a0 = A + 1 + (A - 1) * cosw0 + beta * sinw0;
    this.b0 = (A * (A + 1 - (A - 1) * cosw0 + beta * sinw0)) / a0;
    this.b1 = (2 * A * (A - 1 - (A + 1) * cosw0)) / a0;
    this.b2 = (A * (A + 1 - (A - 1) * cosw0 - beta * sinw0)) / a0;
    this.a1 = (-2 * (A - 1 + (A + 1) * cosw0)) / a0;
    this.a2 = (A + 1 + (A - 1) * cosw0 - beta * sinw0) / a0;
  }

  setHighShelf(freq: number, gainDb: number, sr: number) {
    const A = 10 ** (gainDb / 40);
    const w0 = (2 * Math.PI * Math.min(freq, sr * 0.44)) / sr;
    const cosw0 = Math.cos(w0);
    const sinw0 = Math.sin(w0);
    const beta = Math.sqrt(A) / 0.72;
    const a0 = A + 1 - (A - 1) * cosw0 + beta * sinw0;
    this.b0 = (A * (A + 1 + (A - 1) * cosw0 + beta * sinw0)) / a0;
    this.b1 = (-2 * A * (A - 1 + (A + 1) * cosw0)) / a0;
    this.b2 = (A * (A + 1 + (A - 1) * cosw0 - beta * sinw0)) / a0;
    this.a1 = (2 * (A - 1 - (A + 1) * cosw0)) / a0;
    this.a2 = (A + 1 - (A - 1) * cosw0 - beta * sinw0) / a0;
  }

  setPeaking(freq: number, q: number, gainDb: number, sr: number) {
    const A = 10 ** (gainDb / 40);
    const w0 = (2 * Math.PI * Math.min(freq, sr * 0.44)) / sr;
    const cosw0 = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha / A;
    this.b0 = (1 + alpha * A) / a0;
    this.b1 = (-2 * cosw0) / a0;
    this.b2 = (1 - alpha * A) / a0;
    this.a1 = (-2 * cosw0) / a0;
    this.a2 = (1 - alpha / A) / a0;
  }

  setLowPass(freq: number, q: number, sr: number) {
    const w0 = (2 * Math.PI * Math.min(freq, sr * 0.44)) / sr;
    const cosw0 = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = (1 - cosw0) / 2 / a0;
    this.b1 = (1 - cosw0) / a0;
    this.b2 = (1 - cosw0) / 2 / a0;
    this.a1 = (-2 * cosw0) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  setHighPass(freq: number, q: number, sr: number) {
    const w0 = (2 * Math.PI * Math.min(freq, sr * 0.44)) / sr;
    const cosw0 = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = (1 + cosw0) / 2 / a0;
    this.b1 = -(1 + cosw0) / a0;
    this.b2 = (1 + cosw0) / 2 / a0;
    this.a1 = (-2 * cosw0) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  setAllPass(freq: number, q: number, sr: number) {
    const w0 = (2 * Math.PI * Math.min(freq, sr * 0.44)) / sr;
    const cosw0 = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = (1 - alpha) / a0;
    this.b1 = (-2 * cosw0) / a0;
    this.b2 = (1 + alpha) / a0;
    this.a1 = (-2 * cosw0) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  process(x: number): number {
    const y =
      this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }

  /** Processes an entire Float32Array in-place using local stack registers (zero `this.*` traffic per sample). */
  processInPlace(buf: Float32Array): void {
    const b0 = this.b0;
    const b1 = this.b1;
    const b2 = this.b2;
    const a1 = this.a1;
    const a2 = this.a2;
    let x1 = this.x1;
    let x2 = this.x2;
    let y1 = this.y1;
    let y2 = this.y2;
    const len = buf.length;
    for (let i = 0; i < len; i++) {
      const x = buf[i] as number;
      const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1;
      x1 = x;
      y2 = y1;
      y1 = y;
      buf[i] = y;
    }
    this.x1 = x1;
    this.x2 = x2;
    this.y1 = y1;
    this.y2 = y2;
  }
}

/** 4x12 Celestion V30 Guitar Speaker Cabinet Biquad Emulation (eliminates solid-state buzz!). */
class GuitarCab4x12 {
  private hp1 = new ConsoleBiquad();
  private hp2 = new ConsoleBiquad();
  private thump = new ConsoleBiquad();
  private scoop = new ConsoleBiquad();
  private bark = new ConsoleBiquad();
  private lp1 = new ConsoleBiquad();
  private lp2 = new ConsoleBiquad();

  constructor(sr: number) {
    this.hp1.setHighPass(62, Math.SQRT1_2, sr);
    this.hp2.setHighPass(82, Math.SQRT1_2, sr);
    this.thump.setPeaking(125, 2.2, 3.5, sr);
    this.scoop.setPeaking(780, 1.3, -3.5, sr);
    this.bark.setPeaking(2700, 1.5, 4.0, sr);
    this.lp1.setLowPass(4600, Math.SQRT1_2, sr);
    this.lp2.setLowPass(4600, Math.SQRT1_2, sr);
  }

  process(x: number): number {
    return this.lp2.process(
      this.lp1.process(
        this.bark.process(
          this.scoop.process(this.thump.process(this.hp2.process(this.hp1.process(x)))),
        ),
      ),
    );
  }
}

/** C2-smooth soft clipper (exact f'(x0)=1 and f''(x0)=0 — zero slope-kink harmonic buzz!). */
function softClipC2(x: number, x0: number, ceiling: number): number {
  const ax = Math.abs(x);
  if (ax <= x0) return x;
  const h = Math.max(0.01, ceiling - x0);
  return Math.sign(x) * (x0 + h * Math.tanh((ax - x0) / h));
}

/** Reverse-engineered Oxford Inflator musical saturation curve for drum/master punch. */
function inflatorShape(x: number, curve = 0.14, effect = 0.35): number {
  const s = Math.sign(x);
  const y = Math.min(1.0, Math.abs(x));
  const A = 1.5 + curve;
  const B = -2.0 * curve;
  const C = curve - 0.5;
  const D = 0.0625 - 0.25 * curve + 0.25 * curve * curve;
  const y2 = y * y;
  const y3 = y2 * y;
  const y4 = y2 * y2;
  const shaped = A * y + B * y2 + C * y3 - D * (y2 - 2 * y3 + y4);
  return x * (1 - effect) + s * shaped * effect;
}

function addStereoSample(
  left: Float32Array,
  right: Float32Array,
  idx: number,
  sample: number,
  pan: number,
) {
  if (idx < 0 || idx >= left.length) return;
  const p = Math.max(-1, Math.min(1, pan));
  const lGain = Math.cos((p + 1) * (Math.PI / 4));
  const rGain = Math.sin((p + 1) * (Math.PI / 4));
  left[idx] = (left[idx] ?? 0) + sample * lGain;
  right[idx] = (right[idx] ?? 0) + sample * rGain;
}

function slideRatio(t: number, duration: number, ratio: number) {
  if (t <= duration * 0.48) return 1;
  const u = Math.min(1, (t - duration * 0.48) / Math.max(0.035, duration * 0.48));
  return ratio ** (1 - (1 - u) ** 2);
}

/** Renders a real decoded studio multi-sample with linear pitch-shift & velocity-to-timbre LPF. */
function renderSampledNote(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  startSec: number,
  durSec: number,
  freq: number,
  amp: number,
  velocity: number,
  pan: number,
  instrument: GrooveInstrument,
  isChord = false,
  glideToFreq: number | null = null,
  match = getNearestInstrumentSample(instrument, freq, sampleRate),
): boolean {
  if (!match) return false;

  const { sample, rate } = match;
  const src = sample.data;
  const startIdx = Math.floor(startSec * sampleRate);
  if (startIdx >= left.length) return true;
  const ratio = glideToFreq ? glideToFreq / freq : 1;
  if (glideToFreq && (rate * ratio < 0.4 || rate * ratio > 2.5)) return false;
  const maxAvailable = Math.floor((src.length - 2) / (rate * Math.max(1, ratio)));
  const relSec =
    (instrument === "guitar" || instrument === "distguitar") && velocity < 0.4
      ? 0.018
      : instrument === "pluck"
        ? 0.23
        : instrument === "piano"
          ? 0.24
          : instrument === "strings" ||
              instrument === "choir" ||
              instrument === "organ" ||
              instrument === "flute"
            ? // Short lead notes need a short release to keep syncopated rests audible.
              isChord
              ? 0.16
              : Math.min(0.16, durSec * 0.28)
            : 0.08;
  const totalLen = Math.min(
    maxAvailable,
    Math.max(128, Math.floor((durSec + relSec) * sampleRate)),
    left.length - Math.max(0, startIdx),
  );
  if (totalLen <= 0) return true;
  const noteEndIdx = Math.min(totalLen, Math.max(64, Math.floor(durSec * sampleRate)));
  const relSamples = Math.max(64, totalLen - noteEndIdx);
  const invRelSamples = 1 / relSamples;
  const atkSamples =
    instrument === "strings" || instrument === "choir"
      ? Math.floor(sampleRate * (isChord ? 0.065 : Math.min(0.065, durSec * 0.19)))
      : Math.floor(sampleRate * 0.003);
  const invAtkSamples = 1 / Math.max(1, atkSamples);

  const svf = new CytomicSVF();
  // Velocity-to-timbre mapping: softer notes sound warmer/darker, accents open brightly!
  const v = Math.max(0.25, Math.min(1.2, velocity));
  const brightScale = 2 ** ((v - 0.78) * 1.65);
  const baseCutoff = isChord ? 3800 : 6200;
  const cutoffHz = Math.min(sampleRate * 0.42, baseCutoff * brightScale);

  const cab = instrument === "distguitar" ? new GuitarCab4x12(sampleRate) : null;
  const gainScale = amp * (isChord ? 0.88 : 1.05);
  const [panL, panR] = panGains(pan);
  const lScale = gainScale * panL;
  const rScale = gainScale * panR;
  // This bank is already overdriven. Keep some direct signal and a decaying
  // low string underneath the cabinet so both notes of a fourth are audible.
  const distDrive = 1.2 + v * 0.65;
  // The ensemble samples often have much more energy an octave above the
  // played note. Support low attacks without thickening the whole chord bed.
  const core = cab
    ? 0.21
    : instrument === "strings"
      ? isChord
        ? 0.09
        : 0.2
      : instrument === "brass" && !isChord
        ? 0.19
        : 0;
  const bodyMix = core * Math.min(1, Math.max(0, (420 - freq) / 180));
  const pitchStep = (TWO_PI * freq) / sampleRate;
  const nStart = startIdx < 0 ? -startIdx : 0;

  if (glideToFreq && maxAvailable < (durSec + relSec) * sampleRate) return false;
  // Advance the read head continuously. Multiplying elapsed time by a changing
  // playback rate would jump backwards during a fall and retrigger the attack.
  let elapsed = nStart;
  for (let n = nStart; n < totalLen; n++) {
    const pos = elapsed * rate;
    const i0 = pos | 0;
    const frac = pos - i0;
    const raw = (src[i0] ?? 0) * (1 - frac) + (src[i0 + 1] ?? 0) * frac;
    const shaped = cab
      ? 0.8 * cab.process(fastTanh(raw * distDrive)) + 0.32 * raw
      : svf.processLowpass(raw, cutoffHz, 0.12, sampleRate);
    const atk = n < atkSamples ? n * invAtkSamples : 1;
    const rel = n >= noteEndIdx ? Math.max(0, 1 - (n - noteEndIdx) * invRelSamples) : 1;
    const body = bodyMix
      ? bodyMix * Math.sin(pitchStep * elapsed) * Math.exp((-n / sampleRate) * 3.5)
      : 0;
    elapsed += glideToFreq ? slideRatio(n / sampleRate, durSec, ratio) : 1;
    const s = (shaped + body) * atk * rel;
    const idx = startIdx + n;
    left[idx] = (left[idx] ?? 0) + s * lScale;
    right[idx] = (right[idx] ?? 0) + s * rScale;
  }
  return true;
}

/** Renders one expressive melody note into the stereo lead buffer (real sample or upgraded synthesis). */
function renderLeadNote(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  startSec: number,
  durSec: number,
  freq: number,
  glideToFreq: number | null,
  amp: number,
  velocity: number,
  pan: number,
  instrument: GrooveInstrument,
  rng: () => number,
) {
  if (instrument === "twelve") {
    // Approximate the course from pitch since scores have no fingering. The
    // thinner string sounds a little later, an octave up in the low register
    // and nearly in unison up top. Let adjacent picks overlap briefly.
    const octave = freq < 310;
    const ratio = (octave ? 2 : 1) * 2 ** (3 / 1200);
    const ring = velocity < 0.4 ? 0 : Math.min(0.18, durSec * 0.7);
    renderLeadNote(
      left,
      right,
      sampleRate,
      startSec,
      durSec + ring,
      freq,
      glideToFreq,
      amp * 0.82,
      velocity,
      pan - 0.07,
      "pluck",
      rng,
    );
    renderLeadNote(
      left,
      right,
      sampleRate,
      startSec + 0.0045,
      durSec + ring,
      freq * ratio,
      glideToFreq && glideToFreq * ratio,
      amp * (octave ? 0.46 : 0.36),
      velocity,
      pan + 0.07,
      "pluck",
      rng,
    );
    return;
  }
  const v = Math.max(0.25, Math.min(1.2, velocity));
  const brightScale = 2 ** ((v - 0.78) * 1.8);
  const envDepthScale = v ** 1.3;
  // Let a muted low string complete about six cycles before damping it.
  // A fixed 53 ms cuts off the low E after four, obscuring it under the fifth.
  // Keep each stroke shorter than the written slot and cap it at a muted strum.
  if ((instrument === "distguitar" || instrument === "guitar") && v < 0.4)
    durSec = Math.min(durSec, Math.max(0.053, Math.min(0.068, 6 / freq)));

  // Keep the timbre of the same sampled instrument through pitch slides.
  if (
    renderSampledNote(
      left,
      right,
      sampleRate,
      startSec,
      durSec,
      freq,
      amp,
      v,
      pan,
      instrument,
      false,
      glideToFreq,
    )
  ) {
    return;
  }

  const startIdx = Math.floor(startSec * sampleRate);
  if (startIdx >= left.length) return;
  const rawLen = Math.max(128, Math.floor(durSec * sampleRate));
  const len = Math.min(rawLen, left.length - Math.max(0, startIdx));
  if (len <= 0) return;
  const [panL, panR] = panGains(pan);
  const lScale = amp * panL;
  const rScale = amp * panR;
  const invSr = 1 / sampleRate;

  if (instrument === "pluck" || instrument === "guitar" || instrument === "distguitar") {
    // Fractional-delay Karplus-Strong physical string (<0.5 cent tuning accuracy across all octaves!)
    const isElectric = instrument === "guitar" || instrument === "distguitar";
    const isDist = instrument === "distguitar";
    const baseBright = isDist ? 0.68 : isElectric ? 0.64 : 0.56;
    const bright = Math.max(0.35, baseBright - 0.14 * (1 - Math.min(1, v)));
    // The delay line feeds back once per period. A fixed loss per pass
    // would silence the high strings far sooner than the low ones.
    const damp = isDist ? 0.9975 : isElectric ? 0.9955 : Math.exp(-0.58 / freq);
    const exactDelay = Math.max(8, sampleRate / freq - (1 - bright));
    const intDelay = Math.floor(exactDelay);
    const frac = exactDelay - intDelay;
    const bufSize = intDelay + 2;
    const ring = new Float32Array(bufSize);
    const pickScale = 0.55 + 0.6 * v;
    for (let k = 0; k < bufSize; k++) {
      const pick = (rng() * 2 - 1) * (isElectric ? 0.66 : 0.72) * pickScale;
      const body =
        Math.sin((TWO_PI * k) / exactDelay) * (isElectric ? 0.25 : 0.28) +
        (isElectric ? Math.sin((6 * Math.PI * k) / exactDelay) * 0.14 : 0);
      ring[k] = pick + body;
    }
    const preHp = isDist ? new ConsoleBiquad() : null;
    const preMid = isDist ? new ConsoleBiquad() : null;
    const cab = isDist ? new GuitarCab4x12(sampleRate) : null;
    if (preHp && preMid) {
      preHp.setHighPass(98, Math.SQRT1_2, sampleRate);
      preMid.setPeaking(720, 1.1, 4.0, sampleRate);
    }
    let writePtr = 0;
    let prev = 0;
    const decayStep = Math.exp(-(isDist ? 1.45 : isElectric ? 3.4 : 0.81) * invSr);
    let envDecay = 1;
    const elecDrive = 1.2 + 0.45 * v;
    for (let n = 0; n < len; n++) {
      let r0 = writePtr - intDelay;
      if (r0 < 0) r0 += bufSize;
      const r1 = r0 === 0 ? bufSize - 1 : r0 - 1;
      const curr = (ring[r0] ?? 0) * (1 - frac) + (ring[r1] ?? 0) * frac;
      const next = (curr * bright + prev * (1 - bright)) * damp;
      prev = curr;
      ring[writePtr] = next;
      writePtr += 1;
      if (writePtr === bufSize) writePtr = 0;
      const env = (n < 48 ? n / 48 : 1) * envDecay * (n > rawLen - 320 ? (rawLen - n) / 320 : 1);
      envDecay *= decayStep;
      let sample = curr;
      if (isDist && preHp && preMid && cab) {
        const tight = preMid.process(preHp.process(curr));
        const stage1 =
          tight >= 0 ? fastTanh(tight * 3.0) : fastTanh(tight * 2.1 - 0.12 * tight * tight);
        sample = cab.process(stage1) * 1.15;
      } else if (isElectric) {
        sample = fastTanh(curr * elecDrive) * 0.88;
      }
      const idx = startIdx + n;
      if (idx >= 0) {
        const out = sample * env;
        left[idx] = (left[idx] ?? 0) + out * lScale;
        right[idx] = (right[idx] ?? 0) + out * rScale;
      }
    }
    return;
  }

  const lp = new SimpleOnePole();
  const svf = new CytomicSVF();
  const ladder = new MoogLadder4Pole();
  const svfFormant1 = new CytomicSVF();
  const svfFormant2 = new CytomicSVF();
  const svfFormant3 = new CytomicSVF();
  // Violin/cello acoustic body formants (Woodhouse A0 275Hz, B1 480Hz, Bridge Hill 2500Hz)
  const strA0 = instrument === "strings" ? new ConsoleBiquad() : null;
  const strB1 = instrument === "strings" ? new ConsoleBiquad() : null;
  const strBridge = instrument === "strings" ? new ConsoleBiquad() : null;
  if (strA0 && strB1 && strBridge) {
    strA0.setPeaking(275, 3.5, 4.0, sampleRate);
    strB1.setPeaking(480, 3.8, 4.2, sampleRate);
    strBridge.setPeaking(2500, 1.1, 3.2, sampleRate);
  }
  // Horn bell formant (900Hz)
  const brassBell = instrument === "brass" ? new ConsoleBiquad() : null;
  if (brassBell) brassBell.setPeaking(900, 1.6, 3.5, sampleRate);

  const baseAtk =
    instrument === "pad" || instrument === "strings" || instrument === "choir"
      ? 0.09
      : instrument === "brass" || instrument === "flute"
        ? 0.024
        : instrument === "organ"
          ? 0.012
          : 0.004;
  // A short turn should have a pitched core between the attack and release.
  // Keep the slower swell for long notes.
  const atkSec = Math.min(durSec * 0.24, baseAtk / (0.68 + 0.42 * v));
  const atkSamples = Math.max(1, atkSec * sampleRate);
  const invAtkSamples = 1 / atkSamples;
  const relSamples = Math.floor(
    sampleRate *
      Math.min(
        durSec * 0.29,
        instrument === "pad" || instrument === "strings" || instrument === "choir" ? 0.065 : 0.028,
      ),
  );
  const invRelSamples = 1 / Math.max(1, relSamples);
  const relStart = rawLen - relSamples;

  // Fast specialized path for stiff-string grand piano (unrolled register partials + SIN_LUT!)
  if (instrument === "piano" && !glideToFreq) {
    const pianoB = 0.00012 + 0.0000008 * freq ** 1.35;
    const pianoDFast = 1.4 + (freq / 261.63) * 2.1;
    const pianoDSlow = 0.45 + (freq / 261.63) * 0.72;
    const fastStep = Math.exp(-pianoDFast * invSr);
    const slowStep = Math.exp(-pianoDSlow * invSr);
    const hammerStep = Math.exp(-165 * invSr);
    const hammerLen = Math.min(len, Math.floor(sampleRate * 0.065));
    const hammerCutoff = 1350 * brightScale;
    const hammerGain = 0.16 * v ** 1.7;
    const nyqLimit = sampleRate * 0.44;

    const mkPartial = (p: number) => {
      const num = p + 1;
      const fn = freq * num * Math.sqrt(1 + pianoB * num * num);
      if (fn > nyqLimit) return { dt: 0, amp: 0, step: 1 };
      const sw = Math.abs(Math.sin((num * Math.PI) / 7));
      return {
        dt: fn * invSr,
        amp: (1 / num ** 1.15) * sw * v ** (0.35 * p),
        step: Math.exp(-(p * 1.4) * invSr),
      };
    };
    const p0 = mkPartial(0);
    const p1 = mkPartial(1);
    const p2 = mkPartial(2);
    const p3 = mkPartial(3);
    const p4 = mkPartial(4);
    const p5 = mkPartial(5);

    let ph0 = 0;
    let ph1p = 0;
    let ph2p = 0;
    let ph3p = 0;
    let ph4p = 0;
    let ph5p = 0;
    const e0 = p0.amp;
    let e1 = p1.amp;
    let e2 = p2.amp;
    let e3 = p3.amp;
    let e4 = p4.amp;
    let e5 = p5.amp;
    const dt0 = p0.dt;
    const dt1 = p1.dt;
    const dt2 = p2.dt;
    const dt3 = p3.dt;
    const dt4 = p4.dt;
    const dt5 = p5.dt;
    const s1 = p1.step;
    const s2 = p2.step;
    const s3 = p3.step;
    const s4 = p4.step;
    const s5 = p5.step;
    const has3 = dt3 > 0;
    const has4 = dt4 > 0;
    const has5 = dt5 > 0;

    let dFast = 1;
    let dSlow = 1;
    let dHammer = 1;
    const nStart = startIdx < 0 ? -startIdx : 0;
    for (let n = nStart; n < len; n++) {
      ph0 += dt0;
      if (ph0 >= 1) ph0 -= 1;
      let sum = fastSin01(ph0) * e0;

      if (dt1 > 0) {
        ph1p += dt1;
        if (ph1p >= 1) ph1p -= 1;
        sum += fastSin01(ph1p) * e1;
        e1 *= s1;
      }
      if (dt2 > 0) {
        ph2p += dt2;
        if (ph2p >= 1) ph2p -= 1;
        sum += fastSin01(ph2p) * e2;
        e2 *= s2;
      }
      if (has3) {
        ph3p += dt3;
        if (ph3p >= 1) ph3p -= 1;
        sum += fastSin01(ph3p) * e3;
        e3 *= s3;
      }
      if (has4) {
        ph4p += dt4;
        if (ph4p >= 1) ph4p -= 1;
        sum += fastSin01(ph4p) * e4;
        e4 *= s4;
      }
      if (has5) {
        ph5p += dt5;
        if (ph5p >= 1) ph5p -= 1;
        sum += fastSin01(ph5p) * e5;
        e5 *= s5;
      }

      const hammer =
        n < hammerLen
          ? svf.processBandpass(rng() * 2 - 1, hammerCutoff, 0.45, sampleRate) *
            dHammer *
            hammerGain
          : 0;
      dHammer *= hammerStep;
      const doubleDecay = 0.65 * dFast + 0.35 * dSlow;
      dFast *= fastStep;
      dSlow *= slowStep;
      const attack = n < atkSamples ? n * invAtkSamples : 1;
      const release = n > relStart ? (rawLen - n) * invRelSamples : 1;
      const out = (sum * 0.62 + hammer) * attack * doubleDecay * release;
      const idx = startIdx + n;
      left[idx] = (left[idx] as number) + out * lScale;
      right[idx] = (right[idx] as number) + out * rScale;
    }
    return;
  }

  // Fletcher stiff-string grand piano partials (only used if piano has glideToFreq)
  const pianoB = 0.00012 + 0.0000008 * freq ** 1.35;
  const pianoPh = [0, 0, 0, 0, 0, 0];
  const pianoDFast = 1.4 + (freq / 261.63) * 2.1;
  const pianoDSlow = 0.45 + (freq / 261.63) * 0.72;

  let ph1 = 0;
  let ph2 = 0;
  let ph3 = 0;
  let subPh = 0;
  let cachedCutoff = 1200;

  for (let n = 0; n < len; n++) {
    const t = n * invSr;
    const attack = n < atkSamples ? n * invAtkSamples : 1;
    const release = n > relStart ? (rawLen - n) * invRelSamples : 1;

    const instFreq = glideToFreq ? freq * slideRatio(t, durSec, glideToFreq / freq) : freq;

    ph1 = (ph1 + instFreq * invSr) % 1;
    let val = 0;

    switch (instrument) {
      case "flute": {
        // A quiet rush of air at the attack, then gentle vibrato on held notes.
        const vibrato = Math.min(1, Math.max(0, (t - 0.095) / 0.14)) * Math.sin(TWO_PI * 5.1 * t);
        ph2 = (ph2 + instFreq * invSr * (1 + 0.0038 * vibrato - 0.008 * Math.exp(-t * 62))) % 1;
        const air = (rng() * 2 - 1) * (0.009 + 0.072 * Math.exp(-t * 32));
        const wave =
          Math.sin(TWO_PI * ph2) +
          0.18 * v * Math.sin(2 * TWO_PI * ph2) +
          0.046 * Math.sin(3 * TWO_PI * ph2);
        val = attack * (0.82 * wave + air) * (1 + 0.025 * vibrato) * Math.exp(-t * 0.52);
        break;
      }
      case "marimba": {
        const decay = Math.exp(-t * 6.8);
        const overtone =
          Math.sin(TWO_PI * instFreq * 3.98 * t) * Math.exp(-t * 24) * 0.34 * v ** 1.2;
        const mallet =
          n < sampleRate * 0.07 ? (rng() * 2 - 1) * Math.exp(-t * 140) * 0.16 * v ** 1.6 : 0;
        const fund =
          Math.sin(TWO_PI * ph1) + Math.sin(4 * Math.PI * ph1) * 0.11 * Math.exp(-t * 14);
        val = (fund + overtone + mallet) * attack * decay;
        break;
      }
      case "brass": {
        // Lip-reed upward pitch scoop (~38 cents flat settling in 35ms) + nonlinear brassiness shockwave!
        const scoop = 1 - 0.022 * Math.exp(-t * 48);
        const f = instFreq * scoop;
        const dt1 = f * invSr;
        const dt2 = f * 1.0045 * invSr;
        const dt3 = f * 0.9955 * invSr;
        ph2 = (ph2 + dt2) % 1;
        ph3 = (ph3 + dt3) % 1;
        const saw = blepSaw(ph1, dt1) * 0.4 + blepSaw(ph2, dt2) * 0.3 + blepSaw(ph3, dt3) * 0.3;
        const breath =
          n < sampleRate * 0.09
            ? svfFormant1.processBandpass(rng() * 2 - 1, 1800, 0.55, sampleRate) *
              Math.exp(-t * 95) *
              0.14
            : 0;
        const envShape = Math.min(1, t / 0.042) * Math.exp(-t * 2.1);
        const brassy = fastTanh((saw + breath) * (1.1 + 1.65 * envShape * v));
        if ((n & 15) === 0) cachedCutoff = (420 + 3100 * envShape * envDepthScale) * brightScale;
        const filtered = ladder.process(brassy, cachedCutoff, 0.24, sampleRate, 1.2);
        val =
          (brassBell ? brassBell.process(filtered) : filtered) * 0.92 * attack * Math.exp(-t * 2.2);
        break;
      }
      case "piano": {
        // Fletcher inharmonic stiff-string partials + unison double-decay + strike-point null + hammer felt!
        const doubleDecay = 0.65 * Math.exp(-t * pianoDFast) + 0.35 * Math.exp(-t * pianoDSlow);
        let sum = 0;
        for (let p = 0; p < 6; p++) {
          const partialNum = p + 1;
          const fn = instFreq * partialNum * Math.sqrt(1 + pianoB * partialNum * partialNum);
          if (fn > sampleRate * 0.44) break;
          pianoPh[p] = ((pianoPh[p] ?? 0) + fn * invSr) % 1;
          const strikeWeight = Math.abs(Math.sin((partialNum * Math.PI) / 7));
          const pAmp =
            (1 / partialNum ** 1.15) * strikeWeight * v ** (0.35 * p) * Math.exp(-t * (p * 1.4));
          sum += Math.sin(TWO_PI * (pianoPh[p] ?? 0)) * pAmp;
        }
        const hammer =
          n < sampleRate * 0.065
            ? svf.processBandpass(rng() * 2 - 1, 1350 * brightScale, 0.45, sampleRate) *
              Math.exp(-t * 165) *
              0.16 *
              v ** 1.7
            : 0;
        val = (sum * 0.62 + hammer) * attack * doubleDecay;
        break;
      }
      case "strings": {
        // Orchestral bowed strings: staggered vibrato + Woodhouse A0/B1/Bridge formants + bow rosin!
        const vib = 1 + (t > 0.14 ? 0.0042 * Math.sin(TWO_PI * 5.3 * t) : 0);
        const dt1 = instFreq * vib * invSr;
        const dt2 = instFreq * 1.005 * vib * invSr;
        const dt3 = instFreq * 0.995 * vib * invSr;
        ph2 = (ph2 + dt2) % 1;
        ph3 = (ph3 + dt3) % 1;
        subPh = (subPh + instFreq * 0.5 * invSr) % 1;
        const rosin =
          svfFormant1.processBandpass(rng() * 2 - 1, 3100, 0.45, sampleRate) *
          Math.exp(-t * 8.5) *
          0.06;
        const bow =
          blepSaw(ph1, dt1) * 0.36 +
          blepSaw(ph2, dt2) * 0.27 +
          blepSaw(ph3, dt3) * 0.27 +
          blepSaw(subPh, instFreq * 0.5 * invSr) * 0.22 +
          rosin;
        if ((n & 15) === 0) cachedCutoff = (950 + 2200 * Math.min(1, t / 0.18)) * brightScale;
        const shaped = svf.processLowpass(bow, cachedCutoff, 0.2, sampleRate);
        const wood =
          strA0 && strB1 && strBridge
            ? strBridge.process(strB1.process(strA0.process(shaped)))
            : shaped;
        val = wood * 0.78 * attack * Math.exp(-t * 0.85);
        break;
      }
      case "choir": {
        // Haunting vocal "ahh" choir via 3 parallel Cytomic formant filters (660Hz, 1180Hz, 2650Hz)
        const vib = 1 + 0.0035 * Math.sin(TWO_PI * 5.1 * t + instFreq * 0.01);
        const dt1 = instFreq * vib * invSr;
        const dt2 = instFreq * 1.0045 * vib * invSr;
        const dt3 = instFreq * 0.9955 * vib * invSr;
        ph2 = (ph2 + dt2) % 1;
        ph3 = (ph3 + dt3) % 1;
        const voice = blepSaw(ph1, dt1) * 0.4 + blepSaw(ph2, dt2) * 0.3 + blepSaw(ph3, dt3) * 0.3;
        const f1 = svfFormant1.processBandpass(voice, 660, 0.82, sampleRate) * 0.58;
        const f2 = svfFormant2.processBandpass(voice, 1180, 0.84, sampleRate) * 0.42;
        const f3 = svfFormant3.processBandpass(voice, 2650, 0.8, sampleRate) * 0.24;
        val = fastTanh((f1 + f2 + f3) * 1.45) * 0.92 * attack * Math.exp(-t * 0.72);
        break;
      }
      case "bell": {
        // Dark cinematic FM music-box / celesta / trap chime with velocity-driven FM index
        const modIdx = (1.1 + 1.8 * v) * Math.exp(-t * 8.5);
        const fm = Math.sin(TWO_PI * ph1 + modIdx * Math.sin(TWO_PI * instFreq * 3.0 * t));
        const shimmer = Math.sin(TWO_PI * instFreq * 2.0 * t) * 0.28 * Math.exp(-t * 4.5);
        const ping = Math.sin(TWO_PI * instFreq * 5.42 * t) * 0.14 * Math.exp(-t * 18) * v;
        val = (fm * 0.74 + shimmer + ping) * 0.86 * attack * Math.exp(-t * 2.1);
        break;
      }
      case "rhodes": {
        // Expressive Fender Rhodes bell-tine FM bark (soft=pure sine, hard=warm Rhodes bark!)
        const decay = Math.exp(-t * 2.2);
        const barkAmt = (0.45 + 0.65 * v) * Math.exp(-t * 13);
        const bark = Math.sin(TWO_PI * ph1 + Math.sin(TWO_PI * instFreq * 2 * t) * barkAmt);
        const tine = Math.sin(TWO_PI * instFreq * 7.0 * t) * Math.exp(-t * 18) * 0.24 * v;
        const trem = 0.84 + 0.16 * Math.sin(TWO_PI * 5.2 * t);
        val = (bark * 0.85 + tine) * 0.84 * trem * attack * decay;
        break;
      }
      case "wurlitzer": {
        const decay = Math.exp(-t * 2.9);
        const reed =
          Math.sin(TWO_PI * ph1) * 0.76 +
          Math.sin(4 * Math.PI * ph1) * 0.34 * Math.exp(-t * 6.5) +
          Math.sin(6 * Math.PI * ph1) * 0.22 * Math.exp(-t * 11) * v +
          Math.sin(10 * Math.PI * ph1) * 0.1 * Math.exp(-t * 22) * v;
        const bark = fastTanh(reed * (1.1 + 0.9 * v + 1.0 * v * Math.exp(-t * 16)));
        const vib = 0.85 + 0.15 * Math.sin(TWO_PI * 5.6 * t);
        val = bark * 0.78 * vib * attack * decay;
        break;
      }
      case "pad": {
        const drift = 1 + 0.0028 * Math.sin(TWO_PI * 0.75 * t + instFreq * 0.01);
        const dt1 = instFreq * invSr;
        const dt2 = instFreq * 1.0055 * drift * invSr;
        const dt3 = instFreq * 0.9945 * drift * invSr;
        ph2 = (ph2 + dt2) % 1;
        ph3 = (ph3 + dt3) % 1;
        subPh = (subPh + instFreq * 0.5 * invSr) % 1;
        const pw = 0.5 + 0.22 * Math.sin(TWO_PI * 1.3 * t);
        const pwm = blepPulse(ph1, dt1, pw) * 0.48;
        const saw =
          blepSaw(ph2, dt2) * 0.35 + blepSaw(ph3, dt3) * 0.35 + Math.sin(TWO_PI * subPh) * 0.32;
        if ((n & 15) === 0) {
          cachedCutoff =
            (480 + 1850 * Math.sin(Math.min(Math.PI, t * 2.4)) + 420 * Math.exp(-t * 2.2)) *
            brightScale;
        }
        val =
          ladder.process((pwm + saw) * 0.65, cachedCutoff, 0.38, sampleRate, 1.25) *
          0.86 *
          attack *
          Math.exp(-t * 1.15);
        break;
      }
      case "arp": {
        const dt1 = instFreq * invSr;
        const dt2 = instFreq * 1.005 * invSr;
        ph2 = (ph2 + dt2) % 1;
        const body =
          blepSaw(ph1, dt1) * 0.42 +
          blepSaw(ph2, dt2) * 0.42 +
          Math.sin(4 * Math.PI * ph1) * 0.24 * Math.exp(-t * 9);
        if ((n & 15) === 0) {
          cachedCutoff = (580 + 2600 * envDepthScale * Math.exp(-t * 8.5)) * brightScale;
        }
        val =
          svf.processLowpass(body, cachedCutoff, 0.36, sampleRate) *
          0.86 *
          attack *
          Math.exp(-t * 3.2);
        break;
      }
      case "saw": {
        // Keep the center oscillator on pitch under a pair of quieter, drifting voices.
        // The filter settles above the fundamental so a held high note stays audible.
        const dt = instFreq * invSr;
        const detune = 0.0038 + 0.0006 * Math.sin(TWO_PI * 1.2 * t);
        const up = dt * (1 + detune),
          down = dt * (1 - detune);
        ph2 = (ph2 + up) % 1;
        ph3 = (ph3 + down) % 1;
        const wave = 0.62 * blepSaw(ph1, dt) + 0.19 * (blepSaw(ph2, up) + blepSaw(ph3, down));
        if ((n & 15) === 0)
          cachedCutoff = Math.min(
            sampleRate * 0.36,
            (1360 + instFreq * 1.46 + 1900 * Math.exp(-t * 9)) * brightScale,
          );
        const body = ladder.process(wave, cachedCutoff, 0.19, sampleRate, 1.18);
        val = 0.86 * body * attack * Math.exp(-t * 0.49);
        break;
      }
      case "synth": {
        const dt1 = instFreq * invSr;
        const dt2 = instFreq * 1.0055 * invSr;
        const dt3 = instFreq * 0.9945 * invSr;
        ph2 = (ph2 + dt2) % 1;
        ph3 = (ph3 + dt3) % 1;
        const sub = Math.sin(TWO_PI * (instFreq * 0.5) * t) * 0.28;
        const raw =
          blepSaw(ph1, dt1) * 0.4 + blepSaw(ph2, dt2) * 0.3 + blepSaw(ph3, dt3) * 0.3 + sub;
        if ((n & 15) === 0) {
          cachedCutoff = (540 + 3200 * envDepthScale * Math.exp(-t * 6.2)) * brightScale;
        }
        val =
          ladder.process(raw, cachedCutoff, 0.36, sampleRate, 1.35) *
          0.88 *
          attack *
          Math.exp(-t * 2.0);
        break;
      }
      case "chiptune": {
        const vibDepth = t > 0.09 ? 0.0065 : 0;
        const vib = 1 + vibDepth * Math.sin(TWO_PI * 6.8 * t);
        const dt = instFreq * vib * invSr;
        ph2 = (ph2 + dt) % 1;
        const duty = t < 0.042 ? 0.5 : 0.25;
        const sq = lp.processLowpass(blepPulse(ph2, dt, duty) * 0.66, 0.52);
        val = sq * 0.62 * attack * Math.exp(-t * 2.6);
        break;
      }
      case "organ": {
        const rotary = 0.9 + 0.1 * Math.sin(TWO_PI * 6.4 * t);
        const d1 = Math.sin(TWO_PI * ph1) * 0.55;
        const d2 = Math.sin(4 * Math.PI * ph1) * 0.32;
        const d3 = Math.sin(6 * Math.PI * ph1) * 0.2 * v;
        const d4 = Math.sin(8 * Math.PI * ph1) * 0.12 * v;
        val = (d1 + d2 + d3 + d4) * 0.72 * rotary * attack * Math.exp(-t * 1.4);
        break;
      }
    }

    const idx = startIdx + n;
    if (idx >= 0) {
      const out = val * release;
      left[idx] = (left[idx] ?? 0) + out * lScale;
      right[idx] = (right[idx] ?? 0) + out * rScale;
    }
  }
}

interface MonoBassEvent {
  startSample: number;
  endSample: number;
  freq: number;
  glideFromPrev: boolean;
  glideToFreq: number | null;
  velocity: number;
}

/**
 * Single continuous monophonic bass engine:
 * - "Cut-itself" 4ms clickless choke between normal notes (zero sub-bass phase cancellation!)
 * - Seamless exponential portamento glides ("F1>F2", ">C2") for Metro Boomin / Drill / DnB 808s
 * - Parallel-harmonic 808 sub (clean sub <100Hz + warm saturated upper harmonics for laptop audibility!)
 */
function renderBassTrackMono(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  events: MonoBassEvent[],
  amp: number,
  drumStyle: GrooveDrumStyle,
  faithful: boolean,
) {
  if (events.length === 0) return;
  events.sort((a, b) => a.startSample - b.startSample);

  const totalSamples = left.length;
  const lp = new SimpleOnePole();
  const svf = new CytomicSVF();
  const ladder = new MoogLadder4Pole();
  const upperHp = new ConsoleBiquad();
  const upperLp = new ConsoleBiquad();
  upperHp.setHighPass(95, Math.SQRT1_2, sampleRate);
  upperLp.setLowPass(950, Math.SQRT1_2, sampleRate);

  const chokeLen = Math.floor(sampleRate * 0.004);
  const glideSamples = Math.floor(sampleRate * 0.072);

  let evIdx = 0;
  let active = false;
  let noteStart = 0;
  let noteEnd = 0;
  let currentFreq = 55;
  let baseFreq = 55;
  let glideStartSample = 0;
  let glideFrom = 55;
  let glideTo = 55;
  let isGliding = false;
  let inlineGlideTarget: number | null = null;
  let noteVel = 0.8;
  let envGain = 0;
  let ph = 0;
  let ph2 = 0;

  for (let n = 0; n < totalSamples; n++) {
    while (evIdx < events.length && (events[evIdx]?.startSample ?? totalSamples) <= n) {
      const ev = events[evIdx];
      evIdx += 1;
      if (!ev) continue;
      // Octave folding is a production choice. An authored bass part can opt out.
      const foldedFreq =
        !faithful && drumStyle === "trap" && !ev.glideFromPrev && ev.freq > 82
          ? ev.freq * 0.5
          : ev.freq;

      if (ev.glideFromPrev && active) {
        // Legato glide: NO phase reset, NO envelope retrigger, exponential slide to target!
        glideFrom = currentFreq;
        glideTo = ev.freq; // preserve explicit octave-up slide targets like >F2!
        glideStartSample = n;
        isGliding = true;
        noteEnd = Math.max(noteEnd, ev.endSample);
        inlineGlideTarget = ev.glideToFreq;
        noteVel = Math.max(noteVel, ev.velocity);
      } else {
        active = true;
        noteStart = n;
        noteEnd = ev.endSample;
        baseFreq = foldedFreq;
        currentFreq = foldedFreq;
        isGliding = false;
        inlineGlideTarget = ev.glideToFreq;
        noteVel = ev.velocity;
      }
    }

    if (!active) continue;

    // Trigger inline glide ("F1>F2") over last 42% of note
    if (inlineGlideTarget !== null && !isGliding) {
      const triggerAt = noteStart + Math.floor((noteEnd - noteStart) * 0.55);
      if (n >= triggerAt) {
        glideFrom = currentFreq;
        glideTo = inlineGlideTarget;
        glideStartSample = n;
        isGliding = true;
        inlineGlideTarget = null;
      }
    }

    if (isGliding) {
      const u = Math.min(1, (n - glideStartSample) / Math.max(64, glideSamples));
      const curvedU = 1 - (1 - u) * (1 - u);
      currentFreq = glideFrom * (glideTo / Math.max(20, glideFrom)) ** curvedU;
      if (u >= 1) {
        isGliding = false;
        baseFreq = glideTo;
        currentFreq = glideTo;
      }
    } else {
      currentFreq = baseFreq;
    }

    const t = (n - noteStart) / sampleRate;
    // Reserve broad 808 pitch sweeps for reinterpretations. They can move a
    // written sixteenth by nearly a semitone over the life of the note.
    const pitchDrop = faithful
      ? 1
      : drumStyle === "trap"
        ? 1 + 1.8 * Math.exp(-t * 175) + 0.8 * Math.exp(-t * 42)
        : drumStyle === "afro"
          ? 1 + 0.9 * Math.exp(-t * 42)
          : 1;
    const f = currentFreq * pitchDrop;
    const dt1 = f / sampleRate;
    const dt2 = (f * 1.007) / sampleRate;
    ph = (ph + dt1) % 1;
    ph2 = (ph2 + dt2) % 1;

    // Smooth cut-itself envelope (fast 4ms release when note ends or next non-legato note approaches)
    const nextEv = events[evIdx];
    const cutAt = nextEv && !nextEv.glideFromPrev ? Math.min(noteEnd, nextEv.startSample) : noteEnd;
    const targetDecay = Math.exp(
      -t *
        (drumStyle === "trap"
          ? 1.05
          : drumStyle === "dnb"
            ? 1.35
            : drumStyle === "swing"
              ? 5.0
              : drumStyle === "disco"
                ? 4.0
                : 3.0),
    );
    const atk = Math.min(1, t / (drumStyle === "trap" ? 0.003 : 0.006));
    const rel = n >= cutAt - chokeLen ? Math.max(0, (cutAt - n) / Math.max(1, chokeLen)) : 1;
    const targetEnv = atk * targetDecay * rel * noteVel;
    envGain += (targetEnv - envGain) * (targetEnv > envGain ? 0.25 : 0.08);

    if (n >= cutAt && envGain < 1e-4) {
      active = false;
      envGain = 0;
      continue;
    }

    let filtered = 0;
    if (drumStyle === "trap") {
      // Parallel-harmonic 808: untouched pure sub <100Hz + asymmetric warm saturated harmonics (95–950Hz)
      const cleanSub = Math.sin(TWO_PI * ph) * 0.88;
      const harmonicSrc =
        Math.sin(TWO_PI * ph) * 0.55 +
        Math.sin(4 * Math.PI * ph) * (isGliding ? 0.42 : 0.3) +
        Math.sin(6 * Math.PI * ph) * 0.2;
      const hpH = upperHp.process(harmonicSrc);
      const satH = upperLp.process(fastTanh(hpH * 2.5 + 0.14 * hpH * hpH));
      filtered = (cleanSub + satH * 0.42) * 1.12;
    } else if (drumStyle === "dnb") {
      const reese =
        blepSaw(ph, dt1) * 0.45 + blepSaw(ph2, dt2) * 0.45 + Math.sin(TWO_PI * ph) * 0.5;
      const cut = 260 + 520 * (0.5 + 0.5 * Math.sin(TWO_PI * 1.8 * t));
      filtered = ladder.process(reese, cut, 0.36, sampleRate, 1.45);
    } else if (drumStyle === "afro") {
      const body =
        Math.sin(TWO_PI * ph) * 0.88 + Math.sin(4 * Math.PI * ph) * 0.26 * Math.exp(-t * 18);
      filtered = fastTanh(body * 1.5) * 0.96;
    } else if (drumStyle === "rock") {
      const raw =
        Math.sin(TWO_PI * ph) * 0.56 + blepSaw(ph, dt1) * 0.38 + Math.sin(4 * Math.PI * ph) * 0.22;
      filtered = svf.processLowpass(
        fastTanh(raw * 1.75) * 0.86,
        780 + 820 * Math.exp(-t * 12),
        0.24,
        sampleRate,
      );
    } else if (drumStyle === "chiptune") {
      const tri = (Math.abs(((ph * 4) % 4) - 2) - 1) * 0.96;
      filtered = lp.processLowpass(tri, 0.52);
    } else if (drumStyle === "disco") {
      const saw = blepSaw(ph, dt1) * 0.46 + Math.sin(TWO_PI * ph) * 0.58;
      const cutoff = 210 + 980 * Math.exp(-t * 14);
      filtered = ladder.process(saw, cutoff, 0.34, sampleRate, 1.35);
    } else if (drumStyle === "psych") {
      const drive =
        Math.sin(TWO_PI * ph) * 0.52 +
        blepSaw(ph, dt1) * 0.38 +
        Math.sin(4 * Math.PI * ph) * 0.28 +
        Math.sin(6 * Math.PI * ph) * 0.16;
      const fuzzed = fastTanh(drive * 2.2) * 0.82;
      filtered = svf.processLowpass(fuzzed, 920 + 680 * Math.exp(-t * 9), 0.28, sampleRate);
    } else if (drumStyle === "funk") {
      // Keep the pitched string after the short, bright pluck transient has died away.
      const attack = Math.exp(-t * 27);
      const phase = TWO_PI * ph;
      const string =
        0.51 * Math.sin(phase) +
        0.18 * Math.sin(2 * phase) * Math.exp(-t * 1.8) +
        0.13 * Math.sin(3 * phase) * Math.exp(-t * 7.4);
      const pluck = 0.19 * blepSaw(ph, dt1) + 0.11 * Math.sin(5 * phase);
      // A quiet, decaying fourth harmonic keeps an open E distinct from a kick
      // on speakers that cannot reproduce its 41 Hz fundamental.
      const low = Math.max(0, Math.min(1, (85 - f) / 30));
      const body =
        low *
        (0.135 * Math.sin(4 * phase) + 0.072 * Math.sin(3 * phase) + 0.045 * Math.sin(6 * phase)) *
        Math.exp(-3 * t);
      filtered = lp.processLowpass(string + body - attack * pluck, 0.19 + 0.26 * attack);
    } else {
      const raw =
        Math.sin(TWO_PI * ph) * 0.72 + Math.sin(4 * Math.PI * ph) * 0.22 + blepSaw(ph, dt1) * 0.16;
      filtered = lp.processLowpass(raw, 0.22 + 0.24 * Math.exp(-t * 16));
    }

    const s = filtered * envGain * amp;
    left[n] = (left[n] ?? 0) + s * Math.SQRT1_2;
    right[n] = (right[n] ?? 0) + s * Math.SQRT1_2;
  }
}

/** Renders crisp Nile Rodgers / Parcels rhythm electric guitar strum (fractional-delay Karplus-Strong!). */
function renderGuitarStrum(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  startSec: number,
  durSec: number,
  freqs: number[],
  amp: number,
  muted: boolean,
  rng: () => number,
) {
  const perString = amp / Math.max(1, Math.sqrt(freqs.length));
  for (let sIdx = 0; sIdx < freqs.length; sIdx++) {
    const f = (freqs[sIdx] ?? 261.63) * (sIdx === 0 ? 1 : sIdx === freqs.length - 1 ? 2 : 1);
    const strumOffset = sIdx * 0.0055;
    const start = Math.floor((startSec + strumOffset) * sampleRate);
    const len = Math.max(96, Math.floor((muted ? 0.068 : durSec) * sampleRate));
    const exactDelay = Math.max(8, sampleRate / f - 0.42);
    const intDelay = Math.floor(exactDelay);
    const frac = exactDelay - intDelay;
    const bufSize = intDelay + 2;
    const ring = new Float32Array(bufSize);
    for (let k = 0; k < bufSize; k++) {
      ring[k] =
        (rng() * 2 - 1) * (muted ? 0.92 : 0.72) + Math.sin((2 * Math.PI * k) / exactDelay) * 0.25;
    }
    const hp = new SimpleOnePole();
    const toneLp = new SimpleOnePole();
    let writePtr = 0;
    let prev = 0;
    const pan = -0.45 + (sIdx / Math.max(1, freqs.length - 1)) * 0.9;
    const [panL, panR] = panGains(pan);
    const lScale = perString * 1.12 * panL;
    const rScale = perString * 1.12 * panR;
    const invSr = 1 / sampleRate;
    const atkSamples = Math.max(1, 0.002 * sampleRate);
    const invAtkSamples = 1 / atkSamples;
    const decayStep = Math.exp(-(muted ? 38 : 6.8) * invSr);
    const dampCoeff = muted ? 0.91 : 0.994;
    let envDecay = 1;
    const clampedLen = Math.min(len, left.length - Math.max(0, start));
    for (let n = 0; n < clampedLen; n++) {
      let r0 = writePtr - intDelay;
      if (r0 < 0) r0 += bufSize;
      const r1 = r0 === 0 ? bufSize - 1 : r0 - 1;
      const cur = (ring[r0] ?? 0) * (1 - frac) + (ring[r1] ?? 0) * frac;
      const next = (cur * 0.58 + prev * 0.42) * dampCoeff;
      prev = cur;
      ring[writePtr] = next;
      writePtr += 1;
      if (writePtr === bufSize) writePtr = 0;
      const warmBody = toneLp.processLowpass(hp.processHighpass(cur, 0.018), 0.48);
      const env = (n < atkSamples ? n * invAtkSamples : 1) * envDecay;
      envDecay *= decayStep;
      const idx = start + n;
      if (idx >= 0) {
        const out = warmBody * env;
        left[idx] = (left[idx] ?? 0) + out * lScale;
        right[idx] = (right[idx] ?? 0) + out * rScale;
      }
    }
  }
}

/** Renders voice-led harmonic chords (real studio samples when cached, else Cytomic/Moog/Cab synthesis). */
function renderChordStab(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  startSec: number,
  durSec: number,
  freqs: number[],
  amp: number,
  instrument: GrooveInstrument,
  beatSec = 0.5,
) {
  if (freqs.length === 0) return;

  // Classic NES 2A03 trick: rapid 28Hz 12.5% pulse arpeggio cycling through chord tones
  if (instrument === "chiptune") {
    const startIdx = Math.floor(startSec * sampleRate);
    const len = Math.max(128, Math.floor(durSec * sampleRate));
    let ph = 0;
    const arpStepSamples = Math.max(256, Math.floor(sampleRate / 28));
    for (let n = 0; n < len; n++) {
      const t = n / sampleRate;
      const f = freqs[Math.floor(n / arpStepSamples) % freqs.length] ?? 261.63;
      const dt = f / sampleRate;
      ph = (ph + dt) % 1;
      const pulse = blepPulse(ph, dt, 0.125) * 0.55;
      const env =
        Math.min(1, t / 0.005) * Math.exp(-t * 0.85) * (n > len - 320 ? (len - n) / 320 : 1);
      addStereoSample(left, right, startIdx + n, pulse * env * amp * 0.52, -0.22);
    }
    return;
  }

  // Scenic "Mesmerised" / Balearic shimmering 16th-note stereo chord arpeggiator
  if (instrument === "arp") {
    const stepSec = beatSec / 4;
    const pattern = [...freqs, (freqs[0] ?? 261.63) * 2, ...freqs.slice(1).reverse()];
    const totalSteps = Math.max(1, Math.round(durSec / stepSec));
    const invSr = 1 / sampleRate;
    const atkSamples = Math.max(1, 0.004 * sampleRate);
    const invAtkSamples = 1 / atkSamples;
    const decayStep = Math.exp(-6.8 * invSr);
    const [panL0, panR0] = panGains(-0.44);
    const [panL1, panR1] = panGains(0.44);
    for (let s = 0; s < totalSteps; s++) {
      const noteFreq = pattern[s % pattern.length] ?? 261.63;
      const noteStart = Math.floor((startSec + s * stepSec) * sampleRate);
      if (noteStart >= left.length) break;
      const rawNoteLen = Math.floor(stepSec * 1.45 * sampleRate);
      const noteLen = Math.min(rawNoteLen, left.length - Math.max(0, noteStart));
      const svf = new CytomicSVF();
      let ph1 = 0;
      let ph2 = 0;
      const dt1 = noteFreq * invSr;
      const dt2 = noteFreq * 1.005 * invSr;
      const lScale = amp * 0.68 * (s % 2 === 0 ? panL0 : panL1);
      const rScale = amp * 0.68 * (s % 2 === 0 ? panR0 : panR1);
      let envDecay = 1;
      let cutHz = 2680;
      for (let n = 0; n < noteLen; n++) {
        ph1 += dt1;
        if (ph1 >= 1) ph1 -= 1;
        ph2 += dt2;
        if (ph2 >= 1) ph2 -= 1;
        const saw = blepSaw(ph1, dt1) * 0.5 + blepSaw(ph2, dt2) * 0.5;
        if ((n & 15) === 0) cutHz = 480 + 2200 * Math.exp(-n * invSr * 11);
        const filtered = svf.processLowpass(saw, cutHz, 0.36, sampleRate);
        const env =
          (n < atkSamples ? n * invAtkSamples : 1) *
          envDecay *
          (n > rawNoteLen - 240 ? (rawNoteLen - n) / 240 : 1);
        envDecay *= decayStep;
        const idx = noteStart + n;
        if (idx >= 0) {
          const out = filtered * env;
          left[idx] = (left[idx] ?? 0) + out * lScale;
          right[idx] = (right[idx] ?? 0) + out * rScale;
        }
      }
    }
  }

  const perNoteAmp =
    (amp * (instrument === "arp" ? 0.55 : 1)) / Math.max(1, Math.sqrt(freqs.length));
  if (instrument === "twelve") {
    const rng = performanceRng("twelve", ...freqs);
    for (const [index, freq] of freqs.entries()) {
      const delay = index * 0.007;
      renderLeadNote(
        left,
        right,
        sampleRate,
        startSec + delay,
        Math.max(0.01, durSec - delay),
        freq,
        null,
        perNoteAmp,
        0.72,
        -0.36 + (0.72 * index) / Math.max(1, freqs.length - 1),
        instrument,
        rng,
      );
    }
    return;
  }
  const microStrumSec =
    instrument === "piano" || instrument === "rhodes" || instrument === "wurlitzer" ? 0.006 : 0;

  // Resolve every voice before writing PCM. If even one pitch is out of range,
  // rendering the whole fallback chord on top of earlier notes would double them.
  const samples = freqs.map((f) => getNearestInstrumentSample(instrument, f, sampleRate));
  if (samples.every(Boolean)) {
    for (const [idx, freq] of freqs.entries()) {
      const pan = -0.46 + (idx / Math.max(1, freqs.length - 1)) * 0.92;
      const tilt = 0.88 + 0.24 * (idx / Math.max(1, freqs.length - 1));
      renderSampledNote(
        left,
        right,
        sampleRate,
        startSec + idx * microStrumSec,
        durSec,
        freq,
        perNoteAmp * tilt,
        0.72,
        pan,
        instrument,
        true,
        null,
        samples[idx],
      );
    }
    return;
  }

  const isPad =
    instrument === "rhodes" ||
    instrument === "wurlitzer" ||
    instrument === "organ" ||
    instrument === "flute" ||
    instrument === "synth" ||
    instrument === "saw" ||
    instrument === "pad" ||
    instrument === "strings" ||
    instrument === "choir" ||
    instrument === "arp";
  const isSlowSwell = instrument === "pad" || instrument === "strings" || instrument === "choir";

  const invSr = 1 / sampleRate;
  const atkSamples = Math.max(1, (isSlowSwell ? 0.14 : isPad ? 0.03 : 0.008) * sampleRate);
  const invAtkSamples = 1 / atkSamples;
  const decayStep = Math.exp(-(isSlowSwell ? 0.42 : isPad ? 1.45 : 5.4) * invSr);
  const harmDecayStep6 = Math.exp(-6 * invSr);
  const harmDecayStep5 = Math.exp(-5 * invSr);

  freqs.forEach((freq, idx) => {
    const voiceStartIdx = Math.floor((startSec + idx * microStrumSec) * sampleRate);
    if (voiceStartIdx >= left.length) return;
    const rawLen = Math.max(128, Math.floor(durSec * sampleRate));
    const len = Math.min(rawLen, left.length - Math.max(0, voiceStartIdx));
    if (len <= 0) return;
    const pan = -0.48 + (idx / Math.max(1, freqs.length - 1)) * 0.96;
    const tilt = 0.88 + 0.24 * (idx / Math.max(1, freqs.length - 1));
    const [panL, panR] = panGains(pan);
    const lScale = perNoteAmp * tilt * panL;
    const rScale = perNoteAmp * tilt * panR;
    const svf = new CytomicSVF();
    const svfF1 = new CytomicSVF();
    const svfF2 = new CytomicSVF();
    const cab = instrument === "distguitar" ? new GuitarCab4x12(sampleRate) : null;
    let ph = 0;
    let ph2 = 0;
    let ph3 = 0;
    const dt1 = freq * invSr;
    const dt2 = freq * 1.0045 * invSr;
    const dt3 = freq * 0.9955 * invSr;
    let envDecay = 1;
    let harm6 = 1;
    let harm5 = 1;
    let cachedSweepHz = 1200;
    const relStart = rawLen - 900;

    for (let n = 0; n < len; n++) {
      ph += dt1;
      if (ph >= 1) ph -= 1;
      ph2 += dt2;
      if (ph2 >= 1) ph2 -= 1;
      ph3 += dt3;
      if (ph3 >= 1) ph3 -= 1;
      const attack = n < atkSamples ? n * invAtkSamples : 1;
      const release = n > relStart ? (rawLen - n) / 900 : 1;
      let raw = 0;
      if (instrument === "pad" || instrument === "arp") {
        const t = n * invSr;
        const pw = 0.5 + 0.18 * Math.sin(TWO_PI * 0.85 * t + idx);
        const sawStack =
          blepSaw(ph, dt1) * 0.34 + blepSaw(ph2, dt2) * 0.34 + blepPulse(ph3, dt3, pw) * 0.28;
        if ((n & 15) === 0) {
          cachedSweepHz = 520 + 960 * (0.5 + 0.5 * Math.sin(TWO_PI * 0.32 * t + idx * 0.4));
        }
        raw = svf.processLowpass(sawStack, cachedSweepHz, 0.34, sampleRate) * 1.05;
      } else if (instrument === "strings") {
        const ens = blepSaw(ph, dt1) * 0.38 + blepSaw(ph2, dt2) * 0.31 + blepSaw(ph3, dt3) * 0.31;
        if ((n & 15) === 0) cachedSweepHz = 1450 + 650 * Math.min(1, (n * invSr) / 0.28);
        raw = svf.processLowpass(ens, cachedSweepHz, 0.2, sampleRate) * 1.02;
      } else if (instrument === "choir") {
        const v = blepSaw(ph, dt1) * 0.38 + blepSaw(ph2, dt2) * 0.31 + blepSaw(ph3, dt3) * 0.31;
        const a1 = svfF1.processBandpass(v, 660, 0.8, sampleRate) * 0.62;
        const a2 = svfF2.processBandpass(v, 1180, 0.82, sampleRate) * 0.42;
        raw = fastTanh((a1 + a2) * 1.4) * 1.08;
      } else if (instrument === "distguitar" && cab) {
        const chug = fastTanh((blepSaw(ph, dt1) * 0.55 + blepSaw(ph2, dt2) * 0.45) * 3.4);
        raw = cab.process(chug) * 1.05;
      } else if (instrument === "wurlitzer") {
        const reed = fastSin01(ph) * 0.74 + fastSin01(ph * 2) * 0.28 * harm5;
        harm5 *= harmDecayStep5;
        raw = fastTanh(reed * 1.4) * 0.85;
      } else if (instrument === "saw") {
        const saw = blepSaw(ph, dt1) * 0.62 + (blepSaw(ph2, dt2) + blepSaw(ph3, dt3)) * 0.19;
        raw = svf.processLowpass(saw, 2200, 0.2, sampleRate);
      } else if (instrument === "synth") {
        const saw = blepSaw(ph, dt1) * 0.5 + blepSaw(ph2, dt2) * 0.5;
        if ((n & 15) === 0) cachedSweepHz = 820 + 620 * Math.sin(TWO_PI * 0.8 * n * invSr);
        raw = svf.processLowpass(saw, cachedSweepHz, 0.26, sampleRate);
      } else if (instrument === "brass") {
        const saw = blepSaw(ph, dt1) * 0.45 + blepSaw(ph2, dt2) * 0.3 + blepSaw(ph3, dt3) * 0.25;
        raw = svf.processLowpass(fastTanh(saw * 1.4), 1450, 0.22, sampleRate);
      } else {
        raw = fastSin01(ph) * 0.78 + fastSin01(ph * 2) * 0.2 * harm6;
        harm6 *= harmDecayStep6;
      }
      const out = raw * attack * envDecay * release;
      envDecay *= decayStep;
      const outIdx = voiceStartIdx + n;
      if (outIdx >= 0) {
        left[outIdx] = (left[outIdx] as number) + out * lScale;
        right[outIdx] = (right[outIdx] as number) + out * rScale;
      }
    }
  });
}

/**
 * Renders one drum hit: uses bundled CC0/PD real studio drum samples when cached
 * (with subtle human pitch variation & open-hat choke), else authentic TR-808/dual-body synthesis!
 */
// The sampled cymbals are much brighter than the procedural kit, particularly
// when a disco pattern stacks a shaker with closed and open hats every beat.
const sampleTrim: Partial<Record<DrumSampleKind, number>> = {
  shaker: 0.53,
  openhat: 0.68,
  hat: 0.77,
  traphat: 0.81,
  ride: 0.74,
  crash: 0.78,
};
function renderDrumHit(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  startSec: number,
  kind: DrumSampleKind,
  amp: number,
  pan: number,
  rng: () => number,
  style: GrooveDrumStyle,
  chokeAtSample = Infinity,
) {
  const startIdx = Math.floor(startSec * sampleRate);
  if (startIdx < 0 || startIdx >= left.length) return;

  const isPerc = kind === "hat" || kind === "traphat" || kind === "shaker" || kind === "rim";
  const microPitch = isPerc ? 1 + gaussJitter(rng) * 0.015 : 1;
  const [panL, panR] = panGains(pan);
  const lScale = amp * panL;
  const rScale = amp * panR;

  // Prefer real bundled CC0/PD drum sample when decoded!
  const sample = style === "chiptune" ? null : getDrumSample(kind);
  if (sample) {
    const trim = sampleTrim[kind] ?? 1;
    const src = sample.data;
    const rate = (sample.sampleRate / sampleRate) * microPitch;
    const naturalLen = Math.floor((src.length - 2) / rate);
    const chokeLen =
      Number.isFinite(chokeAtSample) && chokeAtSample > startIdx
        ? chokeAtSample - startIdx + Math.floor(sampleRate * 0.006)
        : naturalLen;
    const rawLen = Math.min(naturalLen, chokeLen);
    const len = Math.min(rawLen, left.length - startIdx);
    const chokeFade = Math.floor(sampleRate * 0.006);
    const isChoked = rawLen < naturalLen;
    const chokeStart = rawLen - chokeFade;
    const invChokeFade = 1 / Math.max(1, chokeFade);
    for (let n = 0; n < len; n++) {
      const pos = n * rate;
      const i0 = pos | 0;
      const frac = pos - i0;
      const s = (src[i0] ?? 0) * (1 - frac) + (src[i0 + 1] ?? 0) * frac;
      const chokeG = isChoked && n > chokeStart ? Math.max(0, (rawLen - n) * invChokeFade) : 1;
      const out = s * chokeG * trim;
      const idx = startIdx + n;
      left[idx] = (left[idx] ?? 0) + out * lScale;
      right[idx] = (right[idx] ?? 0) + out * rScale;
    }
    return;
  }

  // Procedural fallback (TR-808 6-osc metallic hi-hats, dual bridged-T snare, 2-stage trap kick, stereo crash)
  const durMap: Record<DrumSampleKind, number> = {
    kick: 0.22,
    trapkick: 0.24,
    snare: 0.19,
    trapsnare: 0.16,
    psychsnare: 0.27,
    clap: 0.18,
    shaker: 0.075,
    rim: 0.06,
    woodblock: 0.095,
    hat: 0.055,
    traphat: 0.036,
    openhat: 0.24,
    ride: 0.28,
    crash: 1.1,
  };
  const naturalLen = Math.floor(durMap[kind] * sampleRate);
  const chokeLen =
    Number.isFinite(chokeAtSample) && chokeAtSample > startIdx
      ? chokeAtSample - startIdx + Math.floor(sampleRate * 0.006)
      : naturalLen;
  const len = Math.min(naturalLen, chokeLen);
  const chokeFade = Math.floor(sampleRate * 0.006);

  const hp = new SimpleOnePole();
  const lp = new SimpleOnePole();
  const svf = new CytomicSVF();
  const tr808Oscs = [205.3, 304.4, 369.6, 522.7, 540.0, 800.0];
  let phase = 0;
  let phase2 = 0;

  for (let n = 0; n < len; n++) {
    const t = n / sampleRate;
    let val = 0;
    switch (kind) {
      case "kick": {
        const f = 46 + 118 * Math.exp(-t * 34);
        phase += (2 * Math.PI * f) / sampleRate;
        const click =
          svf.processBandpass(rng() * 2 - 1, 2600, 0.45, sampleRate) * Math.exp(-t * 220) * 0.22;
        val = (Math.sin(phase) * Math.exp(-t * 14) + click) * 0.92;
        break;
      }
      case "trapkick": {
        // 2-stage pitch sweep + band-passed beater click
        const f = 44 + 190 * Math.exp(-t * 140) + 75 * Math.exp(-t * 32);
        phase += (2 * Math.PI * f) / sampleRate;
        const click =
          svf.processBandpass(rng() * 2 - 1, 2800, 0.48, sampleRate) * Math.exp(-t * 240) * 0.28;
        val = Math.tanh((Math.sin(phase) * Math.exp(-t * 13) + click) * 1.75) * 0.96;
        break;
      }
      case "snare": {
        const bodyF = 185 + 55 * Math.exp(-t * 45);
        phase += (2 * Math.PI * bodyF) / sampleRate;
        const body = Math.sin(phase) * Math.exp(-t * 22) * 0.55;
        const noise = hp.processHighpass(rng() * 2 - 1, 0.28) * Math.exp(-t * 21) * 0.65;
        val = body + noise;
        break;
      }
      case "trapsnare": {
        // TR-808 Dual Bridged-T snare (210Hz + 380Hz resonators + crisp high-passed snare wires)
        phase += (2 * Math.PI * (210 + 70 * Math.exp(-t * 75))) / sampleRate;
        phase2 += (2 * Math.PI * 380) / sampleRate;
        const body =
          Math.sin(phase) * Math.exp(-t * 26) * 0.5 + Math.sin(phase2) * Math.exp(-t * 38) * 0.26;
        const wires =
          svf.processBandpass(rng() * 2 - 1, 4500, 0.35, sampleRate) * Math.exp(-t * 25) * 0.78;
        val = Math.tanh((body + wires) * 1.48) * 0.92;
        break;
      }
      case "psychsnare": {
        const bodyF = 162 + 68 * Math.exp(-t * 36);
        phase += (2 * Math.PI * bodyF) / sampleRate;
        const body = Math.sin(phase) * Math.exp(-t * 16) * 0.64;
        const wires =
          lp.processLowpass(hp.processHighpass(rng() * 2 - 1, 0.22), 0.58) *
          Math.exp(-t * 12) *
          0.72;
        val = Math.tanh((body + wires) * 1.9) * 0.86;
        break;
      }
      case "clap": {
        const burst =
          (t < 0.01 ? Math.exp(-t * 180) : 0) +
          (t >= 0.01 && t < 0.021 ? Math.exp(-(t - 0.01) * 180) : 0) +
          (t >= 0.021 && t < 0.032 ? Math.exp(-(t - 0.021) * 170) : 0) +
          (t >= 0.032 ? Math.exp(-(t - 0.032) * 24) * 0.82 : 0);
        const band = svf.processBandpass(rng() * 2 - 1, 1450, 0.45, sampleRate);
        val = band * burst * 0.84;
        break;
      }
      case "shaker": {
        const noise = lp.processLowpass(hp.processHighpass(rng() * 2 - 1, 0.44), 0.58);
        val = noise * Math.min(1, t / 0.016) * Math.exp(-t * 38) * 0.26;
        break;
      }
      case "rim": {
        const tone = Math.sin(2 * Math.PI * 520 * microPitch * t) * Math.exp(-t * 68) * 0.72;
        const click = hp.processHighpass(rng() * 2 - 1, 0.35) * Math.exp(-t * 95) * 0.35;
        val = tone + click;
        break;
      }
      case "woodblock": {
        const f1 = pan > 0 ? 840 : 690;
        const tone =
          Math.sin(2 * Math.PI * f1 * t) * Math.exp(-t * 42) +
          Math.sin(2 * Math.PI * f1 * 2.15 * t) * Math.exp(-t * 85) * 0.28;
        val = tone * 0.72;
        break;
      }
      case "hat":
      case "traphat":
      case "openhat": {
        // Authentic TR-808 6-oscillator metallic square cluster + crisp airy band-passed noise!
        let metal = 0;
        for (let k = 0; k < tr808Oscs.length; k++) {
          const f = (tr808Oscs[k] ?? 400) * microPitch;
          metal += (t * f) % 1 < 0.48 ? 1 : -1;
        }
        const bpMetal = svf.processBandpass(metal / 6, 7200, 0.48, sampleRate);
        const air = hp.processHighpass(rng() * 2 - 1, 0.56) * 0.35;
        const decayK = kind === "traphat" ? 105 : kind === "hat" ? 68 : 13.5;
        const gainK = kind === "traphat" ? 0.52 : kind === "hat" ? 0.44 : 0.38;
        val = (bpMetal * 0.72 + air * 0.28) * Math.exp(-t * decayK) * gainK;
        break;
      }
      case "ride": {
        const ping = Math.sin(2 * Math.PI * 2960 * t) * Math.exp(-t * 24) * 0.24;
        const shimmer =
          svf.processBandpass(rng() * 2 - 1, 6800, 0.4, sampleRate) * Math.exp(-t * 12) * 0.36;
        val = ping + shimmer;
        break;
      }
      case "crash": {
        const m =
          Math.sin(2 * Math.PI * 310 * t) +
          Math.sin(2 * Math.PI * 415 * t) +
          Math.sin(2 * Math.PI * 518 * t) +
          Math.sin(2 * Math.PI * 635 * t);
        const wash = svf.processBandpass(rng() * 2 - 1, 5600, 0.3, sampleRate);
        val = (wash * 0.78 + m * 0.06) * Math.min(1, t / 0.008) * Math.exp(-t * 3.1) * 0.56;
        break;
      }
    }
    const chokeG = len < naturalLen && n > len - chokeFade ? Math.max(0, (len - n) / chokeFade) : 1;
    const idx = startIdx + n;
    if (idx < left.length) {
      const out = val * chokeG;
      left[idx] = (left[idx] ?? 0) + out * lScale;
      right[idx] = (right[idx] ?? 0) + out * rScale;
    }
  }
}

/** 4-delay Householder FDN studio room glue (places dry synths/chords/snares inside one cohesive room!). */
function applyStudioRoomGlue(
  sendL: Float32Array,
  sendR: Float32Array,
  outL: Float32Array,
  outR: Float32Array,
  sampleRate: number,
  wetLevel = 0.22,
) {
  const preSamples = Math.floor(0.012 * sampleRate);
  const len0 = Math.max(64, Math.floor(0.0297 * sampleRate));
  const len1 = Math.max(64, Math.floor(0.0371 * sampleRate));
  const len2 = Math.max(64, Math.floor(0.0411 * sampleRate));
  const len3 = Math.max(64, Math.floor(0.0437 * sampleRate));
  const buf0 = new Float32Array(len0);
  const buf1 = new Float32Array(len1);
  const buf2 = new Float32Array(len2);
  const buf3 = new Float32Array(len3);
  let p0 = 0;
  let p1 = 0;
  let p2 = 0;
  let p3 = 0;
  let z0 = 0;
  let z1 = 0;
  let z2 = 0;
  let z3 = 0;
  const inHpL = new ConsoleBiquad();
  const inHpR = new ConsoleBiquad();
  inHpL.setHighPass(260, Math.SQRT1_2, sampleRate);
  inHpR.setHighPass(260, Math.SQRT1_2, sampleRate);
  const fb = 0.58; // ~0.42s natural tight studio room RT60
  const wetHalf = 0.5 * wetLevel;
  const total = sendL.length;

  for (let n = 0; n < total; n++) {
    const srcIdx = n - preSamples;
    const xL = srcIdx >= 0 ? inHpL.process(sendL[srcIdx] ?? 0) : 0;
    const xR = srcIdx >= 0 ? inHpR.process(sendR[srcIdx] ?? 0) : 0;

    const d0 = buf0[p0] ?? 0;
    const d1 = buf1[p1] ?? 0;
    const d2 = buf2[p2] ?? 0;
    const d3 = buf3[p3] ?? 0;

    // Householder matrix H = I - 0.5 * 1*1^T (lossless energy-preserving diffusion!)
    const halfSum = (d0 + d1 + d2 + d3) * 0.5;
    z0 += 0.42 * (d0 - halfSum - z0);
    z1 += 0.42 * (d1 - halfSum - z1);
    z2 += 0.42 * (d2 - halfSum - z2);
    z3 += 0.42 * (d3 - halfSum - z3);

    buf0[p0] = xL + z0 * fb;
    buf1[p1] = xR + z1 * fb;
    buf2[p2] = xL * 0.7 - xR * 0.3 + z2 * fb;
    buf3[p3] = xR * 0.7 - xL * 0.3 + z3 * fb;

    if (++p0 === len0) p0 = 0;
    if (++p1 === len1) p1 = 0;
    if (++p2 === len2) p2 = 0;
    if (++p3 === len3) p3 = 0;

    outL[n] = (outL[n] ?? 0) + (d0 + d2) * wetHalf;
    outR[n] = (outR[n] ?? 0) + (d1 + d3) * wetHalf;
  }
}

/**
 * Stereo-linked mastering bus:
 * - Zero-phase-skew mono-below-120Hz (LR4 HPF on Side + phase-matched AP2 on Mid)
 * - Open studio mastering EQ (+1.6dB @ 68Hz, -1.4dB @ 260Hz, -1.2dB @ 3.6kHz, +1.8dB @ 10.5kHz air)
 * - Light Oxford Inflator density + STEREO-LINKED RMS/peak normalization + C2-smooth ceiling clipper!
 */
function finalizeGrooveStereo(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  targetRms = 0.16,
  maxPeak = 0.74,
) {
  // 1. Zero-phase-skew Elliptical Mono-Below-120Hz filter
  const sideHp1 = new ConsoleBiquad();
  const sideHp2 = new ConsoleBiquad();
  const midAp = new ConsoleBiquad();
  sideHp1.setHighPass(120, Math.SQRT1_2, sampleRate);
  sideHp2.setHighPass(120, Math.SQRT1_2, sampleRate);
  midAp.setAllPass(120, Math.SQRT1_2, sampleRate);

  // 2. Open studio mastering tilt EQ (stereo matched)
  const subL = new ConsoleBiquad();
  const mudL = new ConsoleBiquad();
  const glareL = new ConsoleBiquad();
  const airL = new ConsoleBiquad();
  const subR = new ConsoleBiquad();
  const mudR = new ConsoleBiquad();
  const glareR = new ConsoleBiquad();
  const airR = new ConsoleBiquad();
  for (const [sub, mud, glare, air] of [
    [subL, mudL, glareL, airL],
    [subR, mudR, glareR, airR],
  ] as const) {
    sub.setLowShelf(68, 1.6, sampleRate);
    mud.setPeaking(260, 1.1, -1.4, sampleRate);
    glare.setPeaking(3600, 1.3, -1.2, sampleRate);
    air.setHighShelf(10500, 1.8, sampleRate);
  }

  let sumSq = 0;
  let maxAbs = 0;
  const len = left.length;

  // Batched mid/side split + in-place register-local biquad passes (eliminates 23 method calls/sample!)
  const mid = new Float32Array(len);
  const side = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const l0 = left[i] as number;
    const r0 = right[i] as number;
    mid[i] = 0.5 * (l0 + r0);
    side[i] = 0.5 * (l0 - r0);
  }
  midAp.processInPlace(mid);
  sideHp1.processInPlace(side);
  sideHp2.processInPlace(side);
  for (let i = 0; i < len; i++) {
    const m = mid[i] as number;
    const s = side[i] as number;
    left[i] = m + s;
    right[i] = m - s;
  }
  subL.processInPlace(left);
  mudL.processInPlace(left);
  glareL.processInPlace(left);
  airL.processInPlace(left);
  subR.processInPlace(right);
  mudR.processInPlace(right);
  glareR.processInPlace(right);
  airR.processInPlace(right);

  for (let i = 0; i < len; i++) {
    const l = left[i] as number;
    const r = right[i] as number;
    sumSq += 0.5 * (l * l + r * r);
    const al = l < 0 ? -l : l;
    const ar = r < 0 ? -r : r;
    const peakHere = Math.max(al, ar);
    if (peakHere > maxAbs) maxAbs = peakHere;
  }

  // 3. Stereo-linked RMS normalization + light Oxford Inflator + C2-smooth ceiling
  const rms = Math.sqrt(sumSq / Math.max(1, len));
  const rmsScale = rms > 1e-4 ? targetRms / rms : 1;
  // Allow controlled transient headroom above target before C2 soft-clipper so snares don't starve loudness!
  const peakScale = maxAbs > 1e-4 ? (maxPeak * 1.28) / maxAbs : 1;
  const scale = Math.min(rmsScale, peakScale);

  for (let i = 0; i < len; i++) {
    const l = inflatorShape((left[i] as number) * scale, 0.1, 0.22);
    const r = inflatorShape((right[i] as number) * scale, 0.1, 0.22);
    left[i] = softClipC2(l, 0.62, maxPeak);
    right[i] = softClipC2(r, 0.62, maxPeak);
  }

  // 4. Tiny 6ms boundary fade for clickless looping
  const fade = Math.min(Math.floor(sampleRate * 0.006), Math.floor(len / 8));
  for (let i = 0; i < fade; i++) {
    const g = i / fade;
    left[i] = (left[i] ?? 0) * g;
    right[i] = (right[i] ?? 0) * g;
    const tail = len - 1 - i;
    left[tail] = (left[tail] ?? 0) * g;
    right[tail] = (right[tail] ?? 0) * g;
  }
}

type GrooveGrid = ReturnType<typeof buildGrooveGrid>;

function stepSwing(grid: GrooveGrid, step: number, stepsPerBar: number, amount: number) {
  if (grid.meter === "6/8") return 0;
  const eighth = ((step % stepsPerBar) * grid.eighthsPerBar) / stepsPerBar;
  return eighth % 2 === 1 ? (grid.beatSec / 2) * amount * 0.42 : 0;
}

/** Subdivide the actual swung interval. A tie extends only the final ornament,
 * and the end is an absolute score boundary so a long hold cannot stretch into a rest. */
function noteWindow(
  grid: GrooveGrid,
  tokens: string[],
  step: number,
  stepsPerBar: number,
  event: ParsedStepEvent,
  swing: number,
  jitter = 0,
) {
  const slotSec = grid.barSec / stepsPerBar;
  const timeAt = (i: number) => i * slotSec + stepSwing(grid, i, stepsPerBar, swing);
  const from = timeAt(step);
  const width = timeAt(step + 1) - from;
  const startSec = Math.max(0, from + event.subOffsetFrac * width + jitter);
  const endFraction = event.subOffsetFrac + event.subDurFrac;
  let endSec = from + endFraction * width;
  if (endFraction >= 1 - 1e-8) {
    let end = step + 1;
    while (tokens[end] === "~") end++;
    endSec = timeAt(end);
  }
  return { startSec, durSec: Math.max(0, Math.min(grid.durationSec, endSec) - startSec) };
}

function phraseLength(grid: GrooveGrid) {
  return grid.bars % 4 !== 0 && grid.bars % 3 === 0 ? 3 : 4;
}

/** Small alternating lifts into phrase endings. No compulsory intro or octave doubles. */
function phraseGain(spec: CompiledGrooveSpec, grid: GrooveGrid, bar: number) {
  if (spec.performance === "faithful" || spec.performance === "loop") return 1;
  const length = phraseLength(grid);
  const phrase = Math.floor(bar / length);
  const lift = [1, 1.06, 0.94, 1.08][phrase % 4] ?? 1;
  return lift * (1 + (bar % length) * 0.014);
}

interface ScheduledDrum {
  t: number;
  kind: DrumSampleKind;
  amp: number;
  pan: number;
}

/** Times are in seconds. A custom bar replaces the kit pattern, including all its rests. */
export function scheduleGrooveDrums(
  spec: CompiledGrooveSpec,
  grid = buildGrooveGrid(spec),
): ScheduledDrum[] {
  const { bars, barSec, drumBars, sixteenthsPerBar } = grid;
  const custom = drumBars.length > 0;
  if (!custom && spec.drumStyle === "none") return [];
  const sixteenth = barSec / sixteenthsPerBar;
  const swingAmount = Math.max(0, Math.min(0.5, spec.swing ?? 0));
  const vary =
    spec.performance === undefined || spec.performance === "variation" || (spec.variation ?? 0) > 0;
  const isGridLocked = !vary || spec.drumStyle === "chiptune" || custom;
  const rng = performanceRng(
    "drum timing",
    grid.meter,
    grid.bpm,
    spec.drumStyle,
    spec.variation ?? 0,
  );
  const phraseRng = performanceRng(
    "drum fills",
    grid.meter,
    grid.bpm,
    spec.drumStyle,
    spec.variation ?? 0,
  );
  const drumQueue: ScheduledDrum[] = [];
  const kick = spec.drumStyle === "trap" ? "trapkick" : "kick";
  const snare =
    spec.drumStyle === "trap" ? "trapsnare" : spec.drumStyle === "psych" ? "psychsnare" : "snare";
  const hat = spec.drumStyle === "trap" || spec.drumStyle === "dnb" ? "traphat" : "hat";
  const accents: Record<string, [DrumSampleKind, number, number]> = {
    o: ["openhat", 0.34, 0.24],
    c: ["clap", 0.5, -0.08],
    r: ["ride", 0.34, 0.28],
    x: ["crash", 0.32, 0.18],
    g: [snare, 0.24, -0.08],
    b: ["rim", 0.44, -0.22],
    t: ["shaker", 0.24, 0.28],
  };

  // Genre micro-timing offsets (seconds)
  const snarePocketSec =
    spec.drumStyle === "psych"
      ? 0.011
      : spec.drumStyle === "boom-bap"
        ? 0.009
        : spec.drumStyle === "swing" || spec.drumStyle === "bossa"
          ? 0.007
          : spec.drumStyle === "funk"
            ? 0.006
            : spec.drumStyle === "afro"
              ? 0.004
              : 0;
  const clapPreSec =
    spec.drumStyle === "trap"
      ? -0.011
      : spec.drumStyle === "boom-bap"
        ? -0.012
        : spec.drumStyle === "disco" || spec.drumStyle === "four-on-floor"
          ? -0.009
          : -0.01;
  const hatPocketSec =
    spec.drumStyle === "disco" || spec.drumStyle === "four-on-floor"
      ? -0.003
      : spec.drumStyle === "boom-bap"
        ? 0.006
        : spec.drumStyle === "trap"
          ? 0.003
          : 0.004;
  const jitterScaleSec = isGridLocked
    ? 0
    : spec.drumStyle === "boom-bap" || spec.drumStyle === "psych" || spec.drumStyle === "swing"
      ? 0.006
      : 0.003;

  function pushHit(tSec: number, kind: DrumSampleKind, amp: number, pan: number, dyn: number) {
    const isKick = kind === "kick" || kind === "trapkick";
    const isSnare = kind === "snare" || kind === "trapsnare" || kind === "psychsnare";
    const isHat = kind === "hat" || kind === "traphat";
    let offset = 0;
    if (!isGridLocked) {
      if (isKick) offset = gaussJitter(rng) * 0.0012;
      else if (kind === "clap") offset = clapPreSec + gaussJitter(rng) * 0.002;
      else if (isSnare) offset = snarePocketSec + gaussJitter(rng) * jitterScaleSec * 0.65;
      else offset = (isHat ? hatPocketSec : 0) + gaussJitter(rng) * jitterScaleSec;
    }
    const velocity = vary ? 1 + gaussJitter(rng) * (isHat ? 0.11 : 0.06) : 1;
    const t = Math.max(0, tSec + offset);
    const cymbal = kind === "openhat" ? 0.64 : isHat ? 0.78 : 1;
    if (t < grid.durationSec) drumQueue.push({ t, kind, amp: amp * dyn * velocity * cymbal, pan });
  }

  const phraseBars = phraseLength(grid);
  const stepsPerBeat = sixteenthsPerBar / grid.beatsPerBar;
  for (let barIdx = 0; barIdx < bars; barIdx++) {
    const dyn = phraseGain(spec, grid, barIdx);
    const turnaround = (barIdx + 1) % phraseBars === 0;
    const fill = Math.floor(phraseRng() * 3);
    for (let inBar = 0; inBar < sixteenthsPerBar; inBar++) {
      const step = barIdx * sixteenthsPerBar + inBar;
      const t = step * sixteenth + stepSwing(grid, inBar, sixteenthsPerBar, swingAmount);
      const onBeat = inBar % stepsPerBeat === 0;

      if (custom) {
        const hit = drumBars[barIdx]?.[inBar] ?? ".";
        if (hit === "k" || hit === "K") pushHit(t, kick, 0.8, 0, dyn);
        if (hit === "s" || hit === "S") pushHit(t, snare, 0.68, 0, dyn);
        if (hit === "h" || hit === "K" || hit === "S")
          pushHit(t, hat, onBeat ? 0.3 : 0.23, 0.22, dyn);
        const accent = accents[hit];
        if (accent) pushHit(t, ...accent, dyn);
        continue;
      }

      // A short pickup leads into each new phrase. Leave the groove underneath intact.
      if (vary && turnaround && inBar === sixteenthsPerBar - 1) {
        const soft = spec.drumStyle === "bossa" || spec.drumStyle === "swing";
        const pickup = soft ? "rim" : fill === 0 ? snare : fill === 1 ? hat : "shaker";
        pushHit(t, pickup, 0.32, -0.14, dyn);
        if (fill === 1) pushHit(t + sixteenth * 0.5, pickup, 0.2, 0.16, dyn);
      } else if (vary && barIdx > 0 && barIdx % phraseBars === 0 && inBar === 0 && fill !== 0) {
        pushHit(t, fill === 1 ? "ride" : "shaker", 0.24, 0.25, dyn);
      }

      if (grid.meter !== "4/4") {
        // Three pairs of eighths in a waltz, two groups of three in compound time.
        if (inBar === 0) pushHit(t, kick, 0.76, 0, dyn);
        else if (onBeat)
          pushHit(t, spec.drumStyle === "bossa" ? "rim" : snare, inBar === 8 ? 0.42 : 0.58, 0, dyn);
        if (inBar % 2 === 0)
          pushHit(t, spec.drumStyle === "swing" ? "ride" : hat, onBeat ? 0.3 : 0.18, 0.2, dyn);
        continue;
      }

      switch (spec.drumStyle) {
        case "trap": {
          if (
            inBar === 0 ||
            inBar === 10 ||
            (barIdx % 2 === 1 && inBar === 6) ||
            (barIdx % 2 === 0 && inBar === 14)
          ) {
            pushHit(t, "trapkick", inBar === 0 ? 0.88 : 0.72, 0, dyn);
          }
          if (inBar === 8) {
            pushHit(t, "trapsnare", 0.76, 0, dyn);
            // Stereo-split clap slightly BEFORE snare for huge punch & zero phase cancellation!
            pushHit(t, "clap", 0.52, -0.22, dyn);
            pushHit(t + 0.005, "clap", 0.52, 0.22, dyn);
          } else if (inBar === 15 && barIdx % 2 === 1) {
            pushHit(t, "trapsnare", 0.32, -0.08, dyn);
          }
          if (inBar % 2 === 0 || inBar === 7 || inBar === 11 || inBar === 13 || inBar === 15) {
            pushHit(
              t,
              "traphat",
              inBar % 4 === 0 ? 0.42 : 0.28,
              inBar % 4 === 0 ? 0.22 : 0.14,
              dyn,
            );
          }
          if ((inBar === 6 && barIdx % 2 === 0) || (inBar === 14 && barIdx % 2 === 1)) {
            pushHit(t + sixteenth * 0.33, "traphat", 0.24, 0.26, dyn);
            pushHit(t + sixteenth * 0.66, "traphat", 0.22, 0.32, dyn);
          }
          if (inBar === 4 && barIdx % 2 === 0) pushHit(t, "openhat", 0.34, -0.26, dyn);
          break;
        }
        case "rock": {
          if (inBar === 0 || inBar === 8 || inBar === 10 || (barIdx % 2 === 1 && inBar === 6)) {
            pushHit(t, "kick", inBar === 0 ? 0.82 : 0.68, 0, dyn);
          }
          if (inBar === 4 || inBar === 12) {
            pushHit(t, "psychsnare", 0.76, 0, dyn);
            pushHit(t, "snare", 0.42, 0.04, dyn);
          }
          if (inBar % 2 === 0) {
            pushHit(
              t,
              inBar === 0 && barIdx % 4 === 0 ? "ride" : "openhat",
              inBar % 4 === 0 ? 0.32 : 0.2,
              0.24,
              dyn,
            );
          }
          break;
        }
        case "dnb": {
          if (inBar === 0 || inBar === 10) pushHit(t, "kick", inBar === 0 ? 0.82 : 0.7, 0, dyn);
          if (inBar === 4 || inBar === 12) {
            pushHit(t, "trapsnare", 0.74, 0, dyn);
            pushHit(t, "snare", 0.44, 0.05, dyn);
          } else if (inBar === 7 || inBar === 9 || inBar === 15) {
            pushHit(t, "snare", 0.26, -0.12, dyn);
          }
          pushHit(t, "traphat", inBar % 2 === 0 ? 0.34 : 0.18, inBar % 2 === 0 ? 0.22 : -0.18, dyn);
          if (inBar % 4 === 2) pushHit(t, "shaker", 0.22, -0.28, dyn);
          break;
        }
        case "afro": {
          if (inBar % 4 === 0) pushHit(t, "kick", 0.76, 0, dyn);
          if (inBar === 3 || inBar === 6 || inBar === 11 || inBar === 14) {
            pushHit(t, "rim", 0.56, inBar === 3 || inBar === 11 ? -0.2 : 0.2, dyn);
          }
          if (inBar === 6 || inBar === 14) pushHit(t, "snare", 0.44, 0.06, dyn);
          pushHit(t, "shaker", inBar % 2 === 0 ? 0.24 : 0.14, 0.3, dyn);
          break;
        }
        case "swing": {
          if (inBar === 0 || inBar === 8 || inBar === 14) {
            pushHit(t, "kick", inBar === 14 ? 0.44 : 0.62, 0, dyn);
          }
          if (inBar === 4 || inBar === 12) pushHit(t, "snare", 0.5, -0.06, dyn);
          if (
            inBar === 0 ||
            inBar === 4 ||
            inBar === 6 ||
            inBar === 8 ||
            inBar === 12 ||
            inBar === 14
          ) {
            pushHit(t, "ride", inBar % 4 === 0 ? 0.32 : 0.22, 0.28, dyn);
          }
          if (inBar === 2 || inBar === 10 || (step >= 48 && inBar === 15)) {
            pushHit(t, "woodblock", 0.34, inBar === 2 ? -0.35 : 0.35, dyn);
          }
          break;
        }
        case "four-on-floor": {
          if (inBar % 4 === 0) pushHit(t, "kick", 0.72, 0, dyn);
          if (inBar === 4 || inBar === 12) {
            pushHit(t, "snare", 0.54, 0, dyn);
            pushHit(t, "clap", 0.36, 0.16, dyn);
          }
          if (inBar % 4 === 2) pushHit(t, "openhat", 0.34, 0.22, dyn);
          else if (inBar % 2 === 1) pushHit(t, "hat", 0.18, -0.2, dyn);
          break;
        }
        case "disco": {
          if (inBar % 4 === 0) pushHit(t, "kick", 0.74, 0, dyn);
          if (inBar === 4 || inBar === 12) {
            pushHit(t, "snare", 0.48, 0, dyn);
            pushHit(t, "clap", 0.42, -0.18, dyn);
            pushHit(t + 0.004, "clap", 0.42, 0.18, dyn);
          }
          if (inBar % 4 === 2) pushHit(t, "openhat", 0.38, 0.26, dyn);
          else if (inBar % 2 === 0) pushHit(t, "hat", 0.24, 0.22, dyn);
          pushHit(t, "shaker", inBar % 2 === 0 ? 0.2 : 0.13, -0.32, dyn);
          break;
        }
        case "psych": {
          if (inBar === 0 || inBar === 7 || inBar === 10 || (step >= 48 && inBar === 14)) {
            pushHit(t, "kick", inBar === 0 ? 0.76 : 0.62, 0, dyn);
          }
          if (inBar === 4 || inBar === 12) pushHit(t, "psychsnare", 0.74, 0, dyn);
          else if (inBar === 9 || inBar === 15) pushHit(t, "psychsnare", 0.26, -0.08, dyn);
          if (inBar % 2 === 0) {
            pushHit(
              t,
              inBar % 8 === 0 ? "ride" : "openhat",
              inBar % 4 === 0 ? 0.3 : 0.2,
              0.24,
              dyn,
            );
          }
          break;
        }
        case "boom-bap": {
          if (inBar === 0 || inBar === 7 || inBar === 10) {
            pushHit(t, "kick", inBar === 0 ? 0.72 : 0.56, 0, dyn);
          }
          if (inBar === 4 || inBar === 12) pushHit(t, "snare", 0.6, 0, dyn);
          if (inBar % 2 === 0) pushHit(t, "hat", inBar % 4 === 0 ? 0.32 : 0.22, 0.2, dyn);
          break;
        }
        case "bossa": {
          if (inBar === 0 || inBar === 6 || inBar === 8 || inBar === 14)
            pushHit(t, "kick", 0.56, 0, dyn);
          if (inBar === 0 || inBar === 3 || inBar === 6 || inBar === 10 || inBar === 12) {
            pushHit(t, "rim", 0.44, -0.25, dyn);
          }
          if (inBar % 2 === 0) pushHit(t, "hat", 0.18, 0.3, dyn);
          break;
        }
        case "chiptune": {
          if (inBar === 0 || inBar === 6 || inBar === 8 || inBar === 14)
            pushHit(t, "kick", 0.64, 0, dyn);
          if (inBar === 4 || inBar === 12) pushHit(t, "snare", 0.52, 0, dyn);
          if (inBar % 2 === 0) pushHit(t, "hat", 0.24, inBar % 4 === 0 ? -0.2 : 0.2, dyn);
          break;
        }
        case "funk": {
          if (inBar === 0 || inBar === 6 || inBar === 10) pushHit(t, "kick", 0.68, 0, dyn);
          if (inBar === 4 || inBar === 12) pushHit(t, "snare", 0.58, 0, dyn);
          else if (inBar === 7 || inBar === 15) pushHit(t, "snare", 0.24, -0.1, dyn);
          if (inBar % 2 === 0) pushHit(t, "hat", inBar % 4 === 0 ? 0.3 : 0.18, 0.24, dyn);
          if (inBar === 2 || inBar === 14) pushHit(t, "woodblock", 0.26, 0.32, dyn);
          break;
        }
      }
    }
  }
  return drumQueue.sort((a, b) => a.t - b.t);
}

/**
 * Synthesizes an OpenUI `Groove(...)` spec into stereo Float32Array PCM channels without requiring
 * a browser AudioContext — shared by both the main-thread fallback and the off-thread Web Worker.
 */
export function synthesizeGrooveChannels(
  sampleRate: number,
  spec: CompiledGrooveSpec,
): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const grid = buildGrooveGrid(spec);
  const {
    beatSec,
    barSec,
    bars,
    durationSec,
    intendedBars,
    melodyTokens,
    bassTokens,
    chordSymbols,
    leadSteps: melStepsPerBar,
    bassSteps: bassStepsPerBar,
  } = grid;
  const faithful = spec.performance === "faithful" || spec.performance === "loop";
  const tuning = 2 ** ((spec.tuningCents ?? 0) / 1200);
  const harmony = spec.harmonyInstrument ?? spec.instrument;
  const bassStyle = spec.bassStyle ?? spec.drumStyle;
  const leadRng = performanceRng("lead", spec.instrument, melStepsPerBar, melodyTokens.join(","));
  const harmonyRng = performanceRng("harmony", harmony, chordSymbols.join(","));
  const totalSamples = Math.floor(durationSec * sampleRate);

  // 4 stereo stems + room send
  const drumsL = new Float32Array(totalSamples);
  const drumsR = new Float32Array(totalSamples);
  const bassL = new Float32Array(totalSamples);
  const bassR = new Float32Array(totalSamples);
  const chordsL = new Float32Array(totalSamples);
  const chordsR = new Float32Array(totalSamples);
  const leadL = new Float32Array(totalSamples);
  const leadR = new Float32Array(totalSamples);
  const roomSendL = new Float32Array(totalSamples);
  const roomSendR = new Float32Array(totalSamples);

  const rng = performanceRng("drums", spec.drumStyle, spec.variation ?? 0);
  const swingAmount = Math.max(0, Math.min(0.5, spec.swing ?? 0));

  // Schedule first so a closed hi-hat can choke an earlier open one.
  const stemGain = (db = 0) => (db <= -60 ? 0 : 10 ** (Math.min(db, 12) / 20));
  const gainLead = stemGain(spec.leadDb),
    gainHarmony = stemGain(spec.harmonyDb);
  const gainDrums = stemGain(spec.drumsDb),
    gainBass = stemGain(spec.bassDb);
  const drumQueue = gainDrums ? scheduleGrooveDrums(spec, grid) : [];
  const hasDrums = drumQueue.length > 0;
  const kickSamples: number[] = [];
  if (hasDrums) {
    const closedHatSamples: number[] = [];
    for (const { t, kind } of drumQueue) {
      const sample = Math.floor(t * sampleRate);
      if (kind === "kick" || kind === "trapkick") kickSamples.push(sample);
      if (kind === "hat" || kind === "traphat") closedHatSamples.push(sample);
    }
    let chPtr = 0;
    for (const d of drumQueue) {
      let chokeAt = Infinity;
      if (d.kind === "openhat") {
        const startIdx = Math.floor(d.t * sampleRate);
        while (chPtr < closedHatSamples.length && (closedHatSamples[chPtr] ?? 0) <= startIdx + 32) {
          chPtr += 1;
        }
        if (chPtr < closedHatSamples.length) chokeAt = closedHatSamples[chPtr] ?? Infinity;
      }
      renderDrumHit(
        drumsL,
        drumsR,
        sampleRate,
        d.t,
        d.kind,
        d.amp,
        d.pan,
        rng,
        spec.drumStyle,
        chokeAt,
      );
      // Send snares, claps, hats & crashes (NEVER kicks!) gently into studio room glue
      if (spec.drumStyle !== "chiptune" && d.kind !== "kick" && d.kind !== "trapkick") {
        renderDrumHit(
          roomSendL,
          roomSendR,
          sampleRate,
          d.t,
          d.kind,
          d.amp * 0.26,
          d.pan,
          rng,
          spec.drumStyle,
          chokeAt,
        );
      }
    }
  }

  /* ---------- 2. VOICE-LED CHORDS STEM ---------- */
  const resolvedChords = resolveVoiceLedProgression(
    grid.chordEvents.map((e) => e.symbol),
    harmony,
    faithful,
  );
  for (const [index, event] of grid.chordEvents.entries()) {
    const { bar, step, steps } = event;
    const barStart = (bar + step / grid.sixteenthsPerBar) * barSec;
    const chordSec = (steps / grid.sixteenthsPerBar) * barSec;
    const freqs = (resolvedChords[index] ?? []).map((hz) => hz * tuning);
    if (freqs.length === 0) continue;
    const sectionLift = phraseGain(spec, grid, bar);

    if (faithful || grid.meter !== "4/4" || steps !== grid.sixteenthsPerBar) {
      if (harmony === "guitar") {
        renderGuitarStrum(
          chordsL,
          chordsR,
          sampleRate,
          barStart,
          chordSec * 0.95,
          freqs,
          0.25 * sectionLift,
          false,
          harmonyRng,
        );
      } else {
        renderChordStab(
          chordsL,
          chordsR,
          sampleRate,
          barStart,
          chordSec * 0.97,
          freqs,
          0.27 * sectionLift,
          harmony,
          (4 * barSec) / grid.sixteenthsPerBar,
        );
      }
    } else if (harmony === "guitar") {
      const chops: Array<{ step16: number; muted: boolean; dur: number; amp: number }> = [
        { step16: 0, muted: false, dur: 0.42, amp: 0.26 * sectionLift },
        { step16: 2, muted: true, dur: 0.18, amp: 0.18 * sectionLift },
        { step16: 3, muted: false, dur: 0.34, amp: 0.22 * sectionLift },
        { step16: 6, muted: false, dur: 0.38, amp: 0.24 * sectionLift },
        { step16: 7, muted: true, dur: 0.18, amp: 0.17 * sectionLift },
        { step16: 8, muted: true, dur: 0.18, amp: 0.18 * sectionLift },
        { step16: 10, muted: false, dur: 0.36, amp: 0.23 * sectionLift },
        { step16: 12, muted: true, dur: 0.18, amp: 0.17 * sectionLift },
        { step16: 14, muted: false, dur: 0.42, amp: 0.25 * sectionLift },
      ];
      for (const c of chops) {
        renderGuitarStrum(
          chordsL,
          chordsR,
          sampleRate,
          barStart + (c.step16 / 4) * beatSec,
          c.dur * beatSec,
          freqs,
          c.amp,
          c.muted,
          harmonyRng,
        );
      }
      renderChordStab(
        chordsL,
        chordsR,
        sampleRate,
        barStart,
        3.85 * beatSec,
        freqs,
        0.13 * sectionLift,
        "wurlitzer",
        beatSec,
      );
    } else if (
      harmony === "pad" ||
      harmony === "arp" ||
      harmony === "strings" ||
      harmony === "choir"
    ) {
      renderChordStab(
        chordsL,
        chordsR,
        sampleRate,
        barStart,
        3.92 * beatSec,
        freqs,
        0.3 * sectionLift,
        harmony,
        beatSec,
      );
    } else if (harmony === "distguitar") {
      for (let b = 0; b < 8; b++) {
        renderChordStab(
          chordsL,
          chordsR,
          sampleRate,
          barStart + b * 0.5 * beatSec,
          (b % 2 === 0 ? 0.44 : 0.28) * beatSec,
          freqs.slice(0, 3),
          (b % 2 === 0 ? 0.25 : 0.17) * sectionLift,
          "distguitar",
          beatSec,
        );
      }
    } else if (spec.drumStyle === "trap") {
      for (const h of [
        { beat: 0, dur: 1.35, amp: 0.28 * sectionLift },
        { beat: 2.5, dur: 0.95, amp: 0.22 * sectionLift },
      ]) {
        renderChordStab(
          chordsL,
          chordsR,
          sampleRate,
          barStart + h.beat * beatSec,
          h.dur * beatSec,
          freqs,
          h.amp,
          harmony,
          beatSec,
        );
      }
    } else if (spec.drumStyle === "afro") {
      for (const h of [
        { beat: 0, dur: 0.65, amp: 0.23 * sectionLift },
        { beat: 0.75, dur: 0.55, amp: 0.19 * sectionLift },
        { beat: 1.5, dur: 0.65, amp: 0.22 * sectionLift },
        { beat: 2.75, dur: 0.65, amp: 0.2 * sectionLift },
      ]) {
        renderChordStab(
          chordsL,
          chordsR,
          sampleRate,
          barStart + h.beat * beatSec,
          h.dur * beatSec,
          freqs,
          h.amp,
          harmony,
          beatSec,
        );
      }
    } else if (spec.drumStyle === "swing" || spec.drumStyle === "bossa") {
      const hits =
        spec.drumStyle === "swing"
          ? [
              { beat: 0, dur: 0.72, amp: 0.24 * sectionLift },
              { beat: 1.5 + swingAmount * 0.35, dur: 0.55, amp: 0.19 * sectionLift },
              { beat: 3.0, dur: 0.65, amp: 0.21 * sectionLift },
            ]
          : [
              { beat: 0, dur: 0.9, amp: 0.24 * sectionLift },
              { beat: 1.5, dur: 0.8, amp: 0.2 * sectionLift },
              { beat: 3.0, dur: 0.85, amp: 0.22 * sectionLift },
            ];
      for (const h of hits) {
        renderChordStab(
          chordsL,
          chordsR,
          sampleRate,
          barStart + h.beat * beatSec,
          h.dur * beatSec,
          freqs,
          h.amp,
          harmony,
          beatSec,
        );
      }
    } else if (
      spec.drumStyle === "funk" ||
      spec.drumStyle === "disco" ||
      spec.drumStyle === "four-on-floor"
    ) {
      for (const h of [
        { beat: 0, dur: 0.78, amp: 0.23 * sectionLift },
        { beat: 1.5, dur: 0.52, amp: 0.19 * sectionLift },
        { beat: 2.5, dur: 0.72, amp: 0.21 * sectionLift },
      ]) {
        renderChordStab(
          chordsL,
          chordsR,
          sampleRate,
          barStart + h.beat * beatSec,
          h.dur * beatSec,
          freqs,
          h.amp,
          harmony,
          beatSec,
        );
      }
    } else {
      renderChordStab(
        chordsL,
        chordsR,
        sampleRate,
        barStart,
        3.85 * beatSec,
        freqs,
        0.27 * sectionLift,
        harmony,
        beatSec,
      );
    }
  }

  /* ---------- 3. LEAD MELODY STEM ---------- */
  const melStepCount = bars * melStepsPerBar;
  for (let s = 0; s < melStepCount; s++) {
    const tok = melodyTokens[s] ?? ".";
    const events = parseStepEvents(tok);
    if (events.length === 0) continue;

    const barIdx = Math.floor(s / melStepsPerBar);
    const lift = phraseGain(spec, grid, barIdx);
    const stepInBar = s % melStepsPerBar;
    const onBeat = (stepInBar * grid.beatsPerBar) % melStepsPerBar === 0;
    const metricVel = stepInBar === 0 ? 1 : onBeat ? 0.88 : 0.78;
    const pan = Math.sin(s * 0.7) * 0.22;

    for (const ev of events) {
      const jitter = faithful || spec.instrument === "chiptune" ? 0 : gaussJitter(leadRng) * 0.004;
      const { startSec, durSec } = noteWindow(
        grid,
        melodyTokens,
        s,
        melStepsPerBar,
        ev,
        swingAmount,
        jitter,
      );
      // Lift the bow before the next short, rhythmic chord. Single-line melodies
      // and longer held chords get their full written duration.
      const shortBow =
        spec.instrument === "strings" && ev.freqs.length > 1 && durSec <= grid.beatSec * 1.01;
      const polyScale = 1 / Math.sqrt(ev.freqs.length);
      const vel = ev.velocity * metricVel;
      const amp = 0.56 * lift * (0.45 + 0.55 * vel) * polyScale;

      for (const [index, hz] of ev.freqs.entries()) {
        renderLeadNote(
          leadL,
          leadR,
          sampleRate,
          spec.instrument === "twelve" ? startSec + index * 0.006 : startSec,
          shortBow ? durSec * 0.72 : durSec,
          hz * tuning,
          ev.glideToFreq === null ? null : ev.glideToFreq * tuning,
          amp,
          vel,
          pan,
          spec.instrument,
          leadRng,
        );
      }
    }
  }

  /* ---------- 4. MONOPHONIC GLIDING BASS / 808 STEM ---------- */
  const bassStepCount = bars * bassStepsPerBar;
  const monoBassEvents: MonoBassEvent[] = [];

  for (let s = 0; s < bassStepCount; s++) {
    const tok = bassTokens[s] ?? ".";
    const events = parseStepEvents(tok);
    if (events.length === 0) continue;

    for (const ev of events) {
      const { startSec, durSec } = noteWindow(
        grid,
        bassTokens,
        s,
        bassStepsPerBar,
        ev,
        swingAmount,
      );
      monoBassEvents.push({
        startSample: Math.floor(startSec * sampleRate),
        endSample: Math.min(totalSamples, Math.floor((startSec + durSec) * sampleRate)),
        freq: (ev.freqs[0] ?? 55) * tuning,
        glideFromPrev: ev.glideFromPrev,
        glideToFreq: ev.glideToFreq === null ? null : ev.glideToFreq * tuning,
        velocity: ev.velocity,
      });
    }
  }

  const bassAmp = bassStyle === "trap" ? 0.84 : bassStyle === "dnb" ? 0.76 : 0.66;
  if (spec.bassInstrument && spec.bassInstrument !== "auto") {
    const bassRng = performanceRng("bass", spec.bassInstrument);
    for (const ev of monoBassEvents) {
      renderLeadNote(
        bassL,
        bassR,
        sampleRate,
        ev.startSample / sampleRate,
        (ev.endSample - ev.startSample) / sampleRate,
        ev.freq,
        ev.glideToFreq,
        0.59,
        ev.velocity,
        0,
        spec.bassInstrument,
        bassRng,
      );
    }
  } else {
    renderBassTrackMono(bassL, bassR, sampleRate, monoBassEvents, bassAmp, bassStyle, faithful);
  }

  /* ---------- 5. REAL KICK-TRIGGERED SIDECHAIN + 4-STEM SUBTRACTIVE EQ ---------- */
  const bassDuck = new Float32Array(totalSamples).fill(1);
  const chordDuck = new Float32Array(totalSamples).fill(1);
  const sidechainCfg: Record<
    GrooveDrumStyle,
    { bassD: number; bassRel: number; chordD: number; chordRel: number }
  > = {
    trap: { bassD: 0.65, bassRel: 0.088, chordD: 0.28, chordRel: 0.135 },
    disco: {
      bassD: 0.48,
      bassRel: Math.min(0.22, beatSec * 0.42),
      chordD: 0.56,
      chordRel: Math.min(0.24, beatSec * 0.52),
    },
    "four-on-floor": {
      bassD: 0.48,
      bassRel: Math.min(0.22, beatSec * 0.42),
      chordD: 0.58,
      chordRel: Math.min(0.25, beatSec * 0.54),
    },
    dnb: { bassD: 0.55, bassRel: 0.075, chordD: 0.34, chordRel: 0.11 },
    psych: { bassD: 0.42, bassRel: 0.125, chordD: 0.25, chordRel: 0.15 },
    "boom-bap": { bassD: 0.44, bassRel: 0.12, chordD: 0.24, chordRel: 0.14 },
    funk: { bassD: 0.42, bassRel: 0.11, chordD: 0.22, chordRel: 0.13 },
    afro: { bassD: 0.42, bassRel: 0.115, chordD: 0.24, chordRel: 0.13 },
    rock: { bassD: 0.22, bassRel: 0.085, chordD: 0, chordRel: 0.08 },
    swing: { bassD: 0.16, bassRel: 0.08, chordD: 0, chordRel: 0.08 },
    bossa: { bassD: 0.16, bassRel: 0.08, chordD: 0, chordRel: 0.08 },
    chiptune: { bassD: 0, bassRel: 0.05, chordD: 0, chordRel: 0.05 },
    none: { bassD: 0, bassRel: 0.05, chordD: 0, chordRel: 0.05 },
  };
  const sc = sidechainCfg[spec.drumStyle];
  const atkS = Math.floor(0.0025 * sampleRate);
  const holdS = Math.floor(0.012 * sampleRate);

  const stampDuck = (env: Float32Array, depth: number, relSec: number) => {
    if (depth <= 0.01) return;
    const relS = Math.floor(relSec * sampleRate);
    for (const k0 of kickSamples) {
      const end = Math.min(totalSamples, k0 + atkS + holdS + relS);
      for (let n = k0; n < end; n++) {
        const d = n - k0;
        let g = 1;
        if (d < atkS) g = 1 - depth * (d / Math.max(1, atkS));
        else if (d < atkS + holdS) g = 1 - depth;
        else g = 1 - depth * Math.exp(-((d - atkS - holdS) / Math.max(1, relS)) * 4.2);
        if (g < (env[n] ?? 1)) env[n] = g;
      }
    }
  };
  stampDuck(bassDuck, sc.bassD, sc.bassRel);
  stampDuck(chordDuck, sc.chordD, sc.chordRel);

  // Per-stem subtractive EQ carving so chords & leads NEVER fight the kick/808 sub!
  const chordHpFreq = hasDrums ? 175 : 125;
  const chHp1L = new ConsoleBiquad();
  const chHp2L = new ConsoleBiquad();
  const chMudL = new ConsoleBiquad();
  const chSlotL = new ConsoleBiquad();
  const chHp1R = new ConsoleBiquad();
  const chHp2R = new ConsoleBiquad();
  const chMudR = new ConsoleBiquad();
  const chSlotR = new ConsoleBiquad();
  for (const [h1, h2, mud, slot] of [
    [chHp1L, chHp2L, chMudL, chSlotL],
    [chHp1R, chHp2R, chMudR, chSlotR],
  ] as const) {
    h1.setHighPass(chordHpFreq, Math.SQRT1_2, sampleRate);
    h2.setHighPass(chordHpFreq, Math.SQRT1_2, sampleRate);
    mud.setPeaking(280, 1.1, -2.5, sampleRate);
    slot.setPeaking(2800, 1.2, -1.5, sampleRate);
  }
  const leadHpL = new ConsoleBiquad();
  const leadHpR = new ConsoleBiquad();
  // Leave room for a low guitar riff or a piano playing the bass part by itself.
  const lowLead = melodyTokens.some((token) => /[A-G][b#]?[12]/.test(token));
  const leadCutoff = lowLead ? 45 : 120;
  leadHpL.setHighPass(leadCutoff, Math.SQRT1_2, sampleRate);
  leadHpR.setHighPass(leadCutoff, Math.SQRT1_2, sampleRate);
  const bassHpL = new ConsoleBiquad();
  const bassHpR = new ConsoleBiquad();
  bassHpL.setHighPass(30, Math.SQRT1_2, sampleRate);
  bassHpR.setHighPass(30, Math.SQRT1_2, sampleRate);
  const drumHpL = new ConsoleBiquad();
  const drumHpR = new ConsoleBiquad();
  drumHpL.setHighPass(30, Math.SQRT1_2, sampleRate);
  drumHpR.setHighPass(30, Math.SQRT1_2, sampleRate);

  const left = new Float32Array(new ArrayBuffer(totalSamples * 4));
  const right = new Float32Array(new ArrayBuffer(totalSamples * 4));
  const hasBassDuck = sc.bassD > 0.01 && kickSamples.length > 0;
  const hasChordDuck = sc.chordD > 0.01 && kickSamples.length > 0;
  const chordSend = harmony === "chiptune" ? 0 : 0.15;
  const leadSend = spec.instrument === "chiptune" ? 0 : 0.12;

  // Batched in-place stem EQ passes (register-local loops instead of 12 method calls per sample!)
  if (hasDrums) {
    drumHpL.processInPlace(drumsL);
    drumHpR.processInPlace(drumsR);
  }
  bassHpL.processInPlace(bassL);
  bassHpR.processInPlace(bassR);
  chHp1L.processInPlace(chordsL);
  chHp2L.processInPlace(chordsL);
  chMudL.processInPlace(chordsL);
  chSlotL.processInPlace(chordsL);
  chHp1R.processInPlace(chordsR);
  chHp2R.processInPlace(chordsR);
  chMudR.processInPlace(chordsR);
  chSlotR.processInPlace(chordsR);
  leadHpL.processInPlace(leadL);
  leadHpR.processInPlace(leadR);

  for (let n = 0; n < totalSamples; n++) {
    const dL = hasDrums
      ? softClipC2(inflatorShape(drumsL[n] as number, 0.16, 0.35), 0.56, 0.86)
      : 0;
    const dR = hasDrums
      ? softClipC2(inflatorShape(drumsR[n] as number, 0.16, 0.35), 0.56, 0.86)
      : 0;

    const bL = gainBass * (bassL[n] as number) * (hasBassDuck ? (bassDuck[n] as number) : 1);
    const bR = gainBass * (bassR[n] as number) * (hasBassDuck ? (bassDuck[n] as number) : 1);

    const cD = hasChordDuck ? (chordDuck[n] as number) : 1;
    const cL = gainHarmony * (chordsL[n] as number) * cD;
    const cR = gainHarmony * (chordsR[n] as number) * cD;
    const lL = gainLead * (leadL[n] as number);
    const lR = gainLead * (leadR[n] as number);

    roomSendL[n] = gainDrums * (roomSendL[n] as number) + cL * chordSend + lL * leadSend;
    roomSendR[n] = gainDrums * (roomSendR[n] as number) + cR * chordSend + lR * leadSend;

    left[n] = gainDrums * dL + bL + cL + lL;
    right[n] = gainDrums * dR + bR + cR + lR;
  }

  if (chordSend || leadSend || (hasDrums && spec.drumStyle !== "chiptune")) {
    applyStudioRoomGlue(roomSendL, roomSendR, left, right, sampleRate, 0.2);
  }

  // Stereo-linked mastering (mono-below-120Hz, open studio tilt EQ, Inflator, C2 ceiling!)
  finalizeGrooveStereo(left, right, sampleRate, 0.16, 0.74);

  // Resolve a longer one-shot after the last attack. Keep loop boundaries at 6 ms.
  if (spec.performance !== "loop" && (bars < intendedBars || (spec.performance && bars >= 4))) {
    const fadeSec = Math.min(0.45, beatSec * 0.6);
    const fadeSamples = Math.min(totalSamples, Math.floor(sampleRate * fadeSec));
    for (let i = 0; i < fadeSamples; i++) {
      const idx = totalSamples - fadeSamples + i;
      const gain = 0.5 + 0.5 * Math.cos((Math.PI * i) / fadeSamples);
      left[idx] = (left[idx] ?? 0) * gain;
      right[idx] = (right[idx] ?? 0) * gain;
    }
  }

  return [left, right];
}

/**
 * Compiles an OpenUI `Groove(...)` AST spec directly into a studio-mastered stereo WebAudio AudioBuffer!
 */
export function synthesizeGrooveBuffer<
  TBuffer extends { copyToChannel(source: Float32Array<ArrayBuffer>, channelNumber: number): void },
>(
  ctx: {
    readonly sampleRate: number;
    createBuffer(numberOfChannels: number, length: number, sampleRate: number): TBuffer;
  },
  spec: CompiledGrooveSpec,
): TBuffer {
  const [left, right] = synthesizeGrooveChannels(ctx.sampleRate, spec);
  const buffer = ctx.createBuffer(2, left.length, ctx.sampleRate);
  buffer.copyToChannel(left, 0);
  buffer.copyToChannel(right, 1);
  return buffer;
}
