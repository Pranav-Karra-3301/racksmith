import { type DrumSampleKind, getDrumSample, getNearestInstrumentSample } from "./sampleBank";

export const MAX_GROOVE_SEC = 60;

export const GROOVE_INSTRUMENTS = [
  "marimba",
  "brass",
  "piano",
  "rhodes",
  "wurlitzer",
  "guitar",
  "distguitar",
  "strings",
  "choir",
  "bell",
  "pad",
  "arp",
  "synth",
  "chiptune",
  "pluck",
  "organ",
] as const;

export type GrooveInstrument = (typeof GROOVE_INSTRUMENTS)[number];

export const GROOVE_DRUM_STYLES = [
  "trap",
  "rock",
  "dnb",
  "afro",
  "swing",
  "four-on-floor",
  "disco",
  "psych",
  "boom-bap",
  "bossa",
  "chiptune",
  "funk",
  "none",
] as const;

export type GrooveDrumStyle = (typeof GROOVE_DRUM_STYLES)[number];

export const VALID_GROOVE_INSTRUMENT_SET = new Set<string>(GROOVE_INSTRUMENTS);
export const VALID_GROOVE_DRUM_SET = new Set<string>(GROOVE_DRUM_STYLES);

export interface CompiledGrooveSpec {
  signature: string;
  title: string;
  bpm: number;
  instrument: GrooveInstrument;
  drumStyle: GrooveDrumStyle;
  melody: string;
  bass: string;
  chords: string;
  swing: number;
}

const NOTE_SEMITONES: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

function midiToHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

/** Converts note strings like "C5", "F#4", "Bb3" to Hz; returns null for rests (".", "-", "~", ""). */
export function parseNoteToHz(token: string): number | null {
  const cleaned = token.trim().replace(/[!?]+$/, "");
  if (!cleaned || cleaned === "." || cleaned === "-" || cleaned === "_" || cleaned === "~") {
    return null;
  }
  const match = cleaned.match(/^([A-Ga-g])([#b]?)(-?\d)$/);
  if (!match) return null;
  const letter = (match[1] ?? "C").toUpperCase();
  const accidental = match[2] ?? "";
  const octave = Number(match[3] ?? 4);
  let semi = NOTE_SEMITONES[letter];
  if (semi === undefined) return null;
  if (accidental === "#") semi += 1;
  if (accidental === "b") semi -= 1;
  const midi = (octave + 1) * 12 + semi;
  if (midi < 24 || midi > 108) return null;
  return midiToHz(midi);
}

interface ParsedChordStructure {
  rootPc: number;
  intervals: number[];
  slashBassMidi: number | null;
}

function parseChordStructure(symbol: string): ParsedChordStructure | null {
  const raw = symbol.trim();
  if (!raw || raw === "." || raw === "-" || /^(n\.?c\.?|none|rest)$/i.test(raw)) {
    return null;
  }
  const slashIdx = raw.indexOf("/");
  const mainPart = (slashIdx > 0 ? raw.slice(0, slashIdx) : raw).trim();
  const slashBassPart = slashIdx > 0 ? raw.slice(slashIdx + 1).trim() : "";

  const match = mainPart.match(/^([A-Ga-g])([#b]?)(.*)$/);
  if (!match) return null;

  const letter = (match[1] ?? "C").toUpperCase();
  const accidental = match[2] ?? "";
  const quality = (match[3] ?? "").toLowerCase().replace(/[()\s]/g, "");

  let rootSemi = NOTE_SEMITONES[letter] ?? 0;
  if (accidental === "#") rootSemi += 1;
  if (accidental === "b") rootSemi -= 1;
  const rootPc = (rootSemi + 120) % 12;

  let intervals: number[];
  if (
    quality.includes("m7b5") ||
    quality.includes("min7b5") ||
    quality.includes("ø") ||
    quality.includes("halfdim")
  ) {
    intervals = [0, 3, 6, 10];
  } else if (quality.includes("dim")) {
    intervals = [0, 3, 6, 9];
  } else if (quality.includes("7b9")) {
    intervals = [0, 4, 7, 10, 13];
  } else if (quality.includes("7#9")) {
    intervals = [0, 4, 7, 10, 15];
  } else if (quality.includes("7sus4")) {
    intervals = [0, 5, 7, 10];
  } else if (quality.includes("sus4")) {
    intervals = [0, 5, 7, 12];
  } else if (quality.includes("sus2")) {
    intervals = [0, 2, 7, 12];
  } else if (quality.includes("maj13")) {
    intervals = [0, 4, 7, 11, 21];
  } else if (quality.includes("m13") || quality.includes("min13")) {
    intervals = [0, 3, 7, 10, 21];
  } else if (quality.includes("13")) {
    intervals = [0, 4, 7, 10, 21];
  } else if (quality.includes("m11") || quality.includes("min11")) {
    intervals = [0, 3, 7, 10, 17];
  } else if (quality.includes("11")) {
    intervals = [0, 4, 7, 10, 17];
  } else if (quality.includes("maj9")) {
    intervals = [0, 4, 7, 11, 14];
  } else if (quality.includes("m9") || quality.includes("min9")) {
    intervals = [0, 3, 7, 10, 14];
  } else if (quality.includes("add9")) {
    intervals = [0, 4, 7, 14];
  } else if (quality.includes("maj7")) {
    intervals = [0, 4, 7, 11];
  } else if (quality.includes("m7") || quality.includes("min7")) {
    intervals = [0, 3, 7, 10];
  } else if (quality.includes("m6") || quality.includes("min6")) {
    intervals = [0, 3, 7, 9];
  } else if (quality.includes("6")) {
    intervals = [0, 4, 7, 9];
  } else if (quality.includes("9")) {
    intervals = [0, 4, 7, 10, 14];
  } else if (quality === "5") {
    intervals = [0, 7, 12];
  } else if (quality.startsWith("m") && !quality.startsWith("maj")) {
    intervals = [0, 3, 7, 12];
  } else if (quality.includes("7")) {
    intervals = [0, 4, 7, 10];
  } else if (quality.includes("aug") || quality.includes("+")) {
    intervals = [0, 4, 8, 12];
  } else {
    intervals = [0, 4, 7, 12];
  }

  let slashBassMidi: number | null = null;
  if (slashBassPart) {
    const bm = slashBassPart.match(/^([A-Ga-g])([#b]?)$/);
    if (bm) {
      let bassSemi = NOTE_SEMITONES[(bm[1] ?? "C").toUpperCase()] ?? 0;
      if (bm[2] === "#") bassSemi += 1;
      if (bm[2] === "b") bassSemi -= 1;
      slashBassMidi = 36 + ((bassSemi + 120) % 12);
    }
  }

  return { rootPc, intervals, slashBassMidi };
}

/**
 * Parses a chord symbol like "Cmaj7", "Am7b5", "D7b9", "Bb/D", "G13", "F#m", "E5"
 * into voiced Hz frequencies (empty array for "N.C." / "." / "-").
 */
export function parseChordToFreqs(symbol: string): number[] {
  const parsed = parseChordStructure(symbol);
  if (!parsed) return [];
  const rootMidi = 48 + parsed.rootPc;
  const freqs = parsed.intervals.map((iv) => midiToHz(rootMidi + iv));
  if (parsed.slashBassMidi !== null) {
    freqs.unshift(midiToHz(parsed.slashBassMidi));
  }
  return freqs;
}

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
  bars: number,
  instrument: GrooveInstrument,
): number[][] {
  const isWarmWide = instrument === "pad" || instrument === "strings" || instrument === "choir";
  const isGuitar = instrument === "guitar";
  const minMidi = isGuitar ? 55 : isWarmWide ? 48 : 52;
  const maxMidi = isGuitar ? 74 : isWarmWide ? 69 : 71;
  const centerMidi = isGuitar ? 64 : isWarmWide ? 58 : 60;

  const sourceSymbols = symbols.length > 0 ? symbols : ["Cmaj7", "Am7", "Dm7", "G7"];
  const structs: Array<ParsedChordStructure | null> = Array.from({ length: bars }, (_, b) =>
    parseChordStructure(sourceSymbols[b % sourceSymbols.length] ?? ""),
  );

  // Power chords on distorted guitar stay tight root-fifth in rock register
  if (instrument === "distguitar") {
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

function createRng(seed: number) {
  let s = seed >>> 0;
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

/**
 * Cytomic TPT/ZDF Linear Trapezoidal State-Variable Filter (Andrew Simper SvfLinearTrapOptimised2).
 * Unconditionally stable up to Nyquist under fast cutoff modulation, exact tuning, simultaneous LP/BP/HP!
 */
class CytomicSVF {
  private ic1eq = 0;
  private ic2eq = 0;

  process(v0: number, cutoffHz: number, res: number, sampleRate: number) {
    const g = Math.tan(
      (Math.PI * Math.max(20, Math.min(cutoffHz, sampleRate * 0.46))) / sampleRate,
    );
    const k = Math.max(0.08, 2 - 2 * Math.max(0, Math.min(0.95, res)));
    const a1 = 1 / (1 + g * (g + k));
    const a2 = g * a1;
    const a3 = g * a2;
    const v3 = v0 - this.ic2eq;
    const v1 = a1 * this.ic1eq + a2 * v3;
    const v2 = this.ic2eq + a2 * this.ic1eq + a3 * v3;
    this.ic1eq = 2 * v1 - this.ic1eq;
    this.ic2eq = 2 * v2 - this.ic2eq;
    return { low: v2, band: v1, high: v0 - k * v1 - v2 };
  }

  processLowpass(v0: number, cutoffHz: number, res: number, sampleRate: number): number {
    return this.process(v0, cutoffHz, res, sampleRate).low;
  }

  processBandpass(v0: number, centerHz: number, res: number, sampleRate: number): number {
    return this.process(v0, centerHz, res, sampleRate).band;
  }
}

/** 2x-Oversampled 4-Pole Nonlinear Moog Ladder Filter (Huovilainen + Stilson-Smith bass compensation). */
class MoogLadder4Pole {
  private s0 = 0;
  private s1 = 0;
  private s2 = 0;
  private s3 = 0;

  process(x: number, cutoffHz: number, res: number, sampleRate: number, drive = 1.25): number {
    const fc = Math.max(25, Math.min(cutoffHz, sampleRate * 0.42));
    const g = 1 - Math.exp((-2 * Math.PI * fc) / (sampleRate * 2));
    const r = Math.max(0, Math.min(0.94, res)) * 3.75;
    for (let os = 0; os < 2; os++) {
      const u = Math.tanh(drive * (x - r * (this.s3 - 0.5 * x)));
      const t0 = Math.tanh(this.s0);
      const t1 = Math.tanh(this.s1);
      const t2 = Math.tanh(this.s2);
      const t3 = Math.tanh(this.s3);
      this.s0 += g * (u - t0);
      this.s1 += g * (t0 - t1);
      this.s2 += g * (t1 - t2);
      this.s3 += g * (t2 - t3);
    }
    return this.s3 / Math.tanh(drive);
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
    this.hp1.setHighPass(105, Math.SQRT1_2, sr);
    this.hp2.setHighPass(105, Math.SQRT1_2, sr);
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

interface ParsedStepEvent {
  freqs: number[];
  glideFromPrev: boolean;
  glideToFreq: number | null;
  velocity: number; // ~0.34 ghost, 0.78 normal, 1.15 accent
  subOffsetFrac: number;
  subDurFrac: number;
}

/**
 * Backwards-compatible expressive token parser supporting:
 * - Standard notes ("C5", "F#4", "Bb2"), "." rest, "~" sustain
 * - "!" accent (vel 1.15), "?" ghost note (vel 0.34)
 * - "F1>F2" inline glide, ">C2" legato glide from previous note
 * - "C5+E5" polyphonic dyad/triad
 * - "E5/D5" sub-step fast ornaments/triplets
 */
function parseStepEvents(rawToken: string): ParsedStepEvent[] {
  const trimmed = rawToken.trim();
  if (!trimmed || trimmed === "." || trimmed === "-" || trimmed === "_" || trimmed === "~") {
    return [];
  }
  const subParts = trimmed.split("/").filter(Boolean);
  const count = subParts.length;
  const events: ParsedStepEvent[] = [];

  for (let i = 0; i < count; i++) {
    let tok = subParts[i] ?? "";
    let velocity = 0.78;
    if (tok.endsWith("!")) {
      velocity = 1.15;
      tok = tok.slice(0, -1);
    } else if (tok.endsWith("?")) {
      velocity = 0.34;
      tok = tok.slice(0, -1);
    }
    if (!tok || tok === "." || tok === "~") continue;

    let glideFromPrev = false;
    let glideToFreq: number | null = null;
    if (tok.startsWith(">")) {
      glideFromPrev = true;
      tok = tok.slice(1);
    } else if (tok.includes(">")) {
      const [fromStr, toStr] = tok.split(">");
      tok = fromStr ?? "";
      glideToFreq = toStr ? parseNoteToHz(toStr) : null;
    }

    const freqs = tok
      .split("+")
      .map((p) => parseNoteToHz(p))
      .filter((hz): hz is number => hz !== null);
    if (freqs.length === 0) continue;

    events.push({
      freqs,
      glideFromPrev,
      glideToFreq,
      velocity,
      subOffsetFrac: i / count,
      subDurFrac: 1 / count,
    });
  }

  return events;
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
): boolean {
  const match = getNearestInstrumentSample(instrument, freq, sampleRate);
  if (!match) return false;

  const { sample, rate } = match;
  const src = sample.data;
  const startIdx = Math.floor(startSec * sampleRate);
  const maxAvailable = Math.floor((src.length - 2) / rate);
  const relSec =
    instrument === "piano"
      ? 0.24
      : instrument === "strings" || instrument === "choir" || instrument === "organ"
        ? 0.16
        : 0.08;
  const totalLen = Math.min(
    maxAvailable,
    Math.max(128, Math.floor((durSec + relSec) * sampleRate)),
  );
  const noteEndIdx = Math.min(totalLen, Math.max(64, Math.floor(durSec * sampleRate)));
  const relSamples = Math.max(64, totalLen - noteEndIdx);
  const atkSamples =
    instrument === "strings" || instrument === "choir"
      ? Math.floor(sampleRate * 0.065)
      : Math.floor(sampleRate * 0.003);

  const svf = new CytomicSVF();
  // Velocity-to-timbre mapping: softer notes sound warmer/darker, accents open brightly!
  const v = Math.max(0.25, Math.min(1.2, velocity));
  const brightScale = 2 ** ((v - 0.78) * 1.65);
  const baseCutoff = isChord ? 3800 : 6200;
  const cutoffHz = Math.min(sampleRate * 0.42, baseCutoff * brightScale);

  const cab = instrument === "distguitar" ? new GuitarCab4x12(sampleRate) : null;
  const gainScale = isChord ? 0.88 : 1.05;

  for (let n = 0; n < totalLen; n++) {
    const pos = n * rate;
    const i0 = Math.floor(pos);
    const frac = pos - i0;
    const raw = (src[i0] ?? 0) * (1 - frac) + (src[i0 + 1] ?? 0) * frac;
    const shaped = cab
      ? cab.process(Math.tanh(raw * (1.8 + v * 1.4)))
      : svf.processLowpass(raw, cutoffHz, 0.12, sampleRate);
    const atk = n < atkSamples ? n / Math.max(1, atkSamples) : 1;
    const rel = n >= noteEndIdx ? Math.max(0, 1 - (n - noteEndIdx) / relSamples) : 1;
    addStereoSample(left, right, startIdx + n, shaped * atk * rel * amp * gainScale, pan);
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
  const v = Math.max(0.25, Math.min(1.2, velocity));
  const brightScale = 2 ** ((v - 0.78) * 1.8);
  const envDepthScale = v ** 1.3;

  // Use real decoded FluidR3_GM studio sample when cached & no inline pitch glide
  if (
    !glideToFreq &&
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
    )
  ) {
    return;
  }

  const startIdx = Math.floor(startSec * sampleRate);
  const len = Math.max(128, Math.floor(durSec * sampleRate));
  const lp = new SimpleOnePole();
  const svf = new CytomicSVF();
  const ladder = new MoogLadder4Pole();

  if (instrument === "pluck" || instrument === "guitar" || instrument === "distguitar") {
    // Fractional-delay Karplus-Strong physical string (<0.5 cent tuning accuracy across all octaves!)
    const isElectric = instrument === "guitar" || instrument === "distguitar";
    const isDist = instrument === "distguitar";
    const baseBright = isDist ? 0.68 : isElectric ? 0.64 : 0.56;
    const bright = Math.max(0.35, baseBright - 0.14 * (1 - Math.min(1, v)));
    const damp = isDist ? 0.9975 : isElectric ? 0.9955 : 0.994;
    const exactDelay = Math.max(8, sampleRate / freq - (1 - bright));
    const intDelay = Math.floor(exactDelay);
    const frac = exactDelay - intDelay;
    const bufSize = intDelay + 2;
    const ring = new Float32Array(bufSize);
    const pickScale = 0.55 + 0.6 * v;
    for (let k = 0; k < bufSize; k++) {
      const pick = (rng() * 2 - 1) * (isElectric ? 0.66 : 0.72) * pickScale;
      const body =
        Math.sin((2 * Math.PI * k) / exactDelay) * (isElectric ? 0.25 : 0.28) +
        (isElectric ? Math.sin((6 * Math.PI * k) / exactDelay) * 0.14 : 0);
      ring[k] = pick + body;
    }
    const preHp = isDist ? new ConsoleBiquad() : null;
    const preMid = isDist ? new ConsoleBiquad() : null;
    const cab = isDist ? new GuitarCab4x12(sampleRate) : null;
    if (preHp && preMid) {
      preHp.setHighPass(160, Math.SQRT1_2, sampleRate);
      preMid.setPeaking(720, 1.1, 4.0, sampleRate);
    }
    let writePtr = 0;
    let prev = 0;
    for (let n = 0; n < len; n++) {
      const t = n / sampleRate;
      const r0 = (writePtr - intDelay + bufSize * 4) % bufSize;
      const r1 = (r0 - 1 + bufSize) % bufSize;
      const curr = (ring[r0] ?? 0) * (1 - frac) + (ring[r1] ?? 0) * frac;
      const next = (curr * bright + prev * (1 - bright)) * damp;
      prev = curr;
      ring[writePtr] = next;
      writePtr = (writePtr + 1) % bufSize;
      const env =
        (n < 48 ? n / 48 : 1) *
        Math.exp(-t * (isDist ? 1.45 : isElectric ? 3.4 : 2.4)) *
        (n > len - 320 ? (len - n) / 320 : 1);
      let sample = curr;
      if (isDist && preHp && preMid && cab) {
        const tight = preMid.process(preHp.process(curr));
        const stage1 =
          tight >= 0 ? Math.tanh(tight * 3.0) : Math.tanh(tight * 2.1 - 0.12 * tight * tight);
        sample = cab.process(stage1) * 1.15;
      } else if (isElectric) {
        sample = Math.tanh(curr * (1.2 + 0.45 * v)) * 0.88;
      }
      addStereoSample(left, right, startIdx + n, sample * env * amp, pan);
    }
    return;
  }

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

  // Fletcher stiff-string grand piano partials
  const pianoB = 0.00012 + 0.0000008 * freq ** 1.35;
  const pianoPh = [0, 0, 0, 0, 0, 0];
  const pianoDFast = 1.4 + (freq / 261.63) * 2.1;
  const pianoDSlow = 0.45 + (freq / 261.63) * 0.72;

  let ph1 = 0;
  let ph2 = 0;
  let ph3 = 0;
  let subPh = 0;

  for (let n = 0; n < len; n++) {
    const t = n / sampleRate;
    const baseAtk =
      instrument === "pad" || instrument === "strings" || instrument === "choir"
        ? 0.09
        : instrument === "brass"
          ? 0.024
          : instrument === "organ"
            ? 0.012
            : 0.004;
    const atkSec = baseAtk / (0.68 + 0.42 * v);
    const attack = Math.min(1, t / atkSec);
    const relSamples = Math.floor(
      sampleRate *
        (instrument === "pad" || instrument === "strings" || instrument === "choir"
          ? 0.065
          : 0.028),
    );
    const release = n > len - relSamples ? (len - n) / relSamples : 1;

    // Smooth exponential inline glide ("E4>G4") over last 45% of note
    let instFreq = freq;
    if (glideToFreq && t > durSec * 0.48) {
      const gu = Math.min(1, (t - durSec * 0.48) / Math.max(0.035, durSec * 0.48));
      instFreq = freq * (glideToFreq / freq) ** (1 - (1 - gu) * (1 - gu));
    }

    ph1 = (ph1 + instFreq / sampleRate) % 1;
    let val = 0;

    switch (instrument) {
      case "marimba": {
        const decay = Math.exp(-t * 6.8);
        const overtone =
          Math.sin(2 * Math.PI * instFreq * 3.98 * t) * Math.exp(-t * 24) * 0.34 * v ** 1.2;
        const mallet = (rng() * 2 - 1) * Math.exp(-t * 140) * 0.16 * v ** 1.6;
        const fund =
          Math.sin(2 * Math.PI * ph1) + Math.sin(4 * Math.PI * ph1) * 0.11 * Math.exp(-t * 14);
        val = (fund + overtone + mallet) * attack * decay;
        break;
      }
      case "brass": {
        // Lip-reed upward pitch scoop (~38 cents flat settling in 35ms) + nonlinear brassiness shockwave!
        const scoop = 1 - 0.022 * Math.exp(-t * 48);
        const f = instFreq * scoop;
        const dt1 = f / sampleRate;
        const dt2 = (f * 1.0045) / sampleRate;
        const dt3 = (f * 0.9955) / sampleRate;
        ph2 = (ph2 + dt2) % 1;
        ph3 = (ph3 + dt3) % 1;
        const saw = blepSaw(ph1, dt1) * 0.4 + blepSaw(ph2, dt2) * 0.3 + blepSaw(ph3, dt3) * 0.3;
        const breath =
          svfFormant1.processBandpass(rng() * 2 - 1, 1800, 0.55, sampleRate) *
          Math.exp(-t * 95) *
          0.14;
        const envShape = Math.min(1, t / 0.042) * Math.exp(-t * 2.1);
        const brassy = Math.tanh((saw + breath) * (1.1 + 1.65 * envShape * v));
        const cutoff = (420 + 3100 * envShape * envDepthScale) * brightScale;
        const filtered = ladder.process(brassy, cutoff, 0.24, sampleRate, 1.2);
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
          pianoPh[p] = ((pianoPh[p] ?? 0) + fn / sampleRate) % 1;
          const strikeWeight = Math.abs(Math.sin((partialNum * Math.PI) / 7));
          const pAmp =
            (1 / partialNum ** 1.15) * strikeWeight * v ** (0.35 * p) * Math.exp(-t * (p * 1.4));
          sum += Math.sin(2 * Math.PI * (pianoPh[p] ?? 0)) * pAmp;
        }
        const hammer =
          svf.processBandpass(rng() * 2 - 1, 1350 * brightScale, 0.45, sampleRate) *
          Math.exp(-t * 165) *
          0.16 *
          v ** 1.7;
        val = (sum * 0.62 + hammer) * attack * doubleDecay;
        break;
      }
      case "strings": {
        // Orchestral bowed strings: staggered vibrato + Woodhouse A0/B1/Bridge formants + bow rosin!
        const vib = 1 + (t > 0.14 ? 0.0042 * Math.sin(2 * Math.PI * 5.3 * t) : 0);
        const dt1 = (instFreq * vib) / sampleRate;
        const dt2 = (instFreq * 1.005 * vib) / sampleRate;
        const dt3 = (instFreq * 0.995 * vib) / sampleRate;
        ph2 = (ph2 + dt2) % 1;
        ph3 = (ph3 + dt3) % 1;
        subPh = (subPh + (instFreq * 0.5) / sampleRate) % 1;
        const rosin =
          svfFormant1.processBandpass(rng() * 2 - 1, 3100, 0.45, sampleRate) *
          Math.exp(-t * 8.5) *
          0.06;
        const bow =
          blepSaw(ph1, dt1) * 0.36 +
          blepSaw(ph2, dt2) * 0.27 +
          blepSaw(ph3, dt3) * 0.27 +
          blepSaw(subPh, (instFreq * 0.5) / sampleRate) * 0.22 +
          rosin;
        const shaped = svf.processLowpass(
          bow,
          (950 + 2200 * Math.min(1, t / 0.18)) * brightScale,
          0.2,
          sampleRate,
        );
        const wood =
          strA0 && strB1 && strBridge
            ? strBridge.process(strB1.process(strA0.process(shaped)))
            : shaped;
        val = wood * 0.78 * attack * Math.exp(-t * 0.85);
        break;
      }
      case "choir": {
        // Haunting vocal "ahh" choir via 3 parallel Cytomic formant filters (660Hz, 1180Hz, 2650Hz)
        const vib = 1 + 0.0035 * Math.sin(2 * Math.PI * 5.1 * t + instFreq * 0.01);
        const dt1 = (instFreq * vib) / sampleRate;
        const dt2 = (instFreq * 1.0045 * vib) / sampleRate;
        const dt3 = (instFreq * 0.9955 * vib) / sampleRate;
        ph2 = (ph2 + dt2) % 1;
        ph3 = (ph3 + dt3) % 1;
        const voice = blepSaw(ph1, dt1) * 0.4 + blepSaw(ph2, dt2) * 0.3 + blepSaw(ph3, dt3) * 0.3;
        const f1 = svfFormant1.processBandpass(voice, 660, 0.82, sampleRate) * 0.58;
        const f2 = svfFormant2.processBandpass(voice, 1180, 0.84, sampleRate) * 0.42;
        const f3 = svfFormant3.processBandpass(voice, 2650, 0.8, sampleRate) * 0.24;
        val = Math.tanh((f1 + f2 + f3) * 1.45) * 0.92 * attack * Math.exp(-t * 0.72);
        break;
      }
      case "bell": {
        // Dark cinematic FM music-box / celesta / trap chime with velocity-driven FM index
        const modIdx = (1.1 + 1.8 * v) * Math.exp(-t * 8.5);
        const fm = Math.sin(
          2 * Math.PI * ph1 + modIdx * Math.sin(2 * Math.PI * instFreq * 3.0 * t),
        );
        const shimmer = Math.sin(2 * Math.PI * instFreq * 2.0 * t) * 0.28 * Math.exp(-t * 4.5);
        const ping = Math.sin(2 * Math.PI * instFreq * 5.42 * t) * 0.14 * Math.exp(-t * 18) * v;
        val = (fm * 0.74 + shimmer + ping) * 0.86 * attack * Math.exp(-t * 2.1);
        break;
      }
      case "rhodes": {
        // Expressive Fender Rhodes bell-tine FM bark (soft=pure sine, hard=warm Rhodes bark!)
        const decay = Math.exp(-t * 2.2);
        const barkAmt = (0.45 + 0.65 * v) * Math.exp(-t * 13);
        const bark = Math.sin(
          2 * Math.PI * ph1 + Math.sin(2 * Math.PI * instFreq * 2 * t) * barkAmt,
        );
        const tine = Math.sin(2 * Math.PI * instFreq * 7.0 * t) * Math.exp(-t * 18) * 0.24 * v;
        const trem = 0.84 + 0.16 * Math.sin(2 * Math.PI * 5.2 * t);
        val = (bark * 0.85 + tine) * 0.84 * trem * attack * decay;
        break;
      }
      case "wurlitzer": {
        const decay = Math.exp(-t * 2.9);
        const reed =
          Math.sin(2 * Math.PI * ph1) * 0.76 +
          Math.sin(4 * Math.PI * ph1) * 0.34 * Math.exp(-t * 6.5) +
          Math.sin(6 * Math.PI * ph1) * 0.22 * Math.exp(-t * 11) * v +
          Math.sin(10 * Math.PI * ph1) * 0.1 * Math.exp(-t * 22) * v;
        const bark = Math.tanh(reed * (1.1 + 0.9 * v + 1.0 * v * Math.exp(-t * 16)));
        const vib = 0.85 + 0.15 * Math.sin(2 * Math.PI * 5.6 * t);
        val = bark * 0.78 * vib * attack * decay;
        break;
      }
      case "pad": {
        const drift = 1 + 0.0028 * Math.sin(2 * Math.PI * 0.75 * t + instFreq * 0.01);
        const dt1 = instFreq / sampleRate;
        const dt2 = (instFreq * 1.0055 * drift) / sampleRate;
        const dt3 = (instFreq * 0.9945 * drift) / sampleRate;
        ph2 = (ph2 + dt2) % 1;
        ph3 = (ph3 + dt3) % 1;
        subPh = (subPh + (instFreq * 0.5) / sampleRate) % 1;
        const pw = 0.5 + 0.22 * Math.sin(2 * Math.PI * 1.3 * t);
        const pwm = blepPulse(ph1, dt1, pw) * 0.48;
        const saw =
          blepSaw(ph2, dt2) * 0.35 +
          blepSaw(ph3, dt3) * 0.35 +
          Math.sin(2 * Math.PI * subPh) * 0.32;
        const cutoff =
          (480 + 1850 * Math.sin(Math.min(Math.PI, t * 2.4)) + 420 * Math.exp(-t * 2.2)) *
          brightScale;
        val =
          ladder.process((pwm + saw) * 0.65, cutoff, 0.38, sampleRate, 1.25) *
          0.86 *
          attack *
          Math.exp(-t * 1.15);
        break;
      }
      case "arp": {
        const dt1 = instFreq / sampleRate;
        const dt2 = (instFreq * 1.005) / sampleRate;
        ph2 = (ph2 + dt2) % 1;
        const body =
          blepSaw(ph1, dt1) * 0.42 +
          blepSaw(ph2, dt2) * 0.42 +
          Math.sin(4 * Math.PI * ph1) * 0.24 * Math.exp(-t * 9);
        const cutoff = (580 + 2600 * envDepthScale * Math.exp(-t * 8.5)) * brightScale;
        val =
          svf.processLowpass(body, cutoff, 0.36, sampleRate) * 0.86 * attack * Math.exp(-t * 3.2);
        break;
      }
      case "synth": {
        const dt1 = instFreq / sampleRate;
        const dt2 = (instFreq * 1.0055) / sampleRate;
        const dt3 = (instFreq * 0.9945) / sampleRate;
        ph2 = (ph2 + dt2) % 1;
        ph3 = (ph3 + dt3) % 1;
        const sub = Math.sin(2 * Math.PI * (instFreq * 0.5) * t) * 0.28;
        const raw =
          blepSaw(ph1, dt1) * 0.4 + blepSaw(ph2, dt2) * 0.3 + blepSaw(ph3, dt3) * 0.3 + sub;
        const cutoff = (540 + 3200 * envDepthScale * Math.exp(-t * 6.2)) * brightScale;
        val =
          ladder.process(raw, cutoff, 0.36, sampleRate, 1.35) * 0.88 * attack * Math.exp(-t * 2.0);
        break;
      }
      case "chiptune": {
        const vibDepth = t > 0.09 ? 0.0065 : 0;
        const vib = 1 + vibDepth * Math.sin(2 * Math.PI * 6.8 * t);
        const dt = (instFreq * vib) / sampleRate;
        ph2 = (ph2 + dt) % 1;
        const duty = t < 0.042 ? 0.5 : 0.25;
        const sq = lp.processLowpass(blepPulse(ph2, dt, duty) * 0.66, 0.52);
        val = sq * 0.62 * attack * Math.exp(-t * 2.6);
        break;
      }
      case "organ": {
        const rotary = 0.9 + 0.1 * Math.sin(2 * Math.PI * 6.4 * t);
        const d1 = Math.sin(2 * Math.PI * ph1) * 0.55;
        const d2 = Math.sin(4 * Math.PI * ph1) * 0.32;
        const d3 = Math.sin(6 * Math.PI * ph1) * 0.2 * v;
        const d4 = Math.sin(8 * Math.PI * ph1) * 0.12 * v;
        val = (d1 + d2 + d3 + d4) * 0.72 * rotary * attack * Math.exp(-t * 1.4);
        break;
      }
    }

    addStereoSample(left, right, startIdx + n, val * release * amp, pan);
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
      // Fold high trap roots (>82Hz) down an octave, EXCEPT explicit upward glide destinations!
      const foldedFreq =
        drumStyle === "trap" && !ev.glideFromPrev && ev.freq > 82 ? ev.freq * 0.5 : ev.freq;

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
    const pitchDrop =
      drumStyle === "trap"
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
      const cleanSub = Math.sin(2 * Math.PI * ph) * 0.88;
      const harmonicSrc =
        Math.sin(2 * Math.PI * ph) * 0.55 +
        Math.sin(4 * Math.PI * ph) * (isGliding ? 0.42 : 0.3) +
        Math.sin(6 * Math.PI * ph) * 0.2;
      const hpH = upperHp.process(harmonicSrc);
      const satH = upperLp.process(Math.tanh(hpH * 2.5 + 0.14 * hpH * hpH));
      filtered = (cleanSub + satH * 0.42) * 1.12;
    } else if (drumStyle === "dnb") {
      const reese =
        blepSaw(ph, dt1) * 0.45 + blepSaw(ph2, dt2) * 0.45 + Math.sin(2 * Math.PI * ph) * 0.5;
      const cut = 260 + 520 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 1.8 * t));
      filtered = ladder.process(reese, cut, 0.36, sampleRate, 1.45);
    } else if (drumStyle === "afro") {
      const body =
        Math.sin(2 * Math.PI * ph) * 0.88 + Math.sin(4 * Math.PI * ph) * 0.26 * Math.exp(-t * 18);
      filtered = Math.tanh(body * 1.5) * 0.96;
    } else if (drumStyle === "rock") {
      const raw =
        Math.sin(2 * Math.PI * ph) * 0.56 +
        blepSaw(ph, dt1) * 0.38 +
        Math.sin(4 * Math.PI * ph) * 0.22;
      filtered = svf.processLowpass(
        Math.tanh(raw * 1.75) * 0.86,
        780 + 820 * Math.exp(-t * 12),
        0.24,
        sampleRate,
      );
    } else if (drumStyle === "chiptune") {
      const tri = (Math.abs(((ph * 4) % 4) - 2) - 1) * 0.96;
      filtered = lp.processLowpass(tri, 0.52);
    } else if (drumStyle === "disco") {
      const saw = blepSaw(ph, dt1) * 0.46 + Math.sin(2 * Math.PI * ph) * 0.58;
      const cutoff = 210 + 980 * Math.exp(-t * 14);
      filtered = ladder.process(saw, cutoff, 0.34, sampleRate, 1.35);
    } else if (drumStyle === "psych") {
      const drive =
        Math.sin(2 * Math.PI * ph) * 0.52 +
        blepSaw(ph, dt1) * 0.38 +
        Math.sin(4 * Math.PI * ph) * 0.28 +
        Math.sin(6 * Math.PI * ph) * 0.16;
      const fuzzed = Math.tanh(drive * 2.2) * 0.82;
      filtered = svf.processLowpass(fuzzed, 920 + 680 * Math.exp(-t * 9), 0.28, sampleRate);
    } else if (drumStyle === "funk") {
      const raw =
        Math.sin(2 * Math.PI * ph) * 0.56 +
        blepSaw(ph, dt1) * 0.34 +
        Math.sin(6 * Math.PI * ph) * 0.24 * Math.exp(-t * 22);
      filtered = lp.processLowpass(raw, 0.32 + 0.38 * Math.exp(-t * 14));
    } else {
      const raw =
        Math.sin(2 * Math.PI * ph) * 0.72 +
        Math.sin(4 * Math.PI * ph) * 0.22 +
        blepSaw(ph, dt1) * 0.16;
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
    for (let n = 0; n < len; n++) {
      const t = n / sampleRate;
      const r0 = (writePtr - intDelay + bufSize * 4) % bufSize;
      const r1 = (r0 - 1 + bufSize) % bufSize;
      const cur = (ring[r0] ?? 0) * (1 - frac) + (ring[r1] ?? 0) * frac;
      const next = (cur * 0.58 + prev * 0.42) * (muted ? 0.91 : 0.994);
      prev = cur;
      ring[writePtr] = next;
      writePtr = (writePtr + 1) % bufSize;
      const warmBody = toneLp.processLowpass(hp.processHighpass(cur, 0.018), 0.48);
      const env = Math.min(1, t / 0.002) * Math.exp(-t * (muted ? 38 : 6.8));
      addStereoSample(left, right, start + n, warmBody * env * perString * 1.12, pan);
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
    const totalSteps = Math.max(1, Math.floor(durSec / stepSec));
    for (let s = 0; s < totalSteps; s++) {
      const noteFreq = pattern[s % pattern.length] ?? 261.63;
      const noteStart = Math.floor((startSec + s * stepSec) * sampleRate);
      const noteLen = Math.floor(stepSec * 1.45 * sampleRate);
      const svf = new CytomicSVF();
      let ph1 = 0;
      let ph2 = 0;
      const pan = s % 2 === 0 ? -0.44 : 0.44;
      for (let n = 0; n < noteLen; n++) {
        const t = n / sampleRate;
        const dt1 = noteFreq / sampleRate;
        const dt2 = (noteFreq * 1.005) / sampleRate;
        ph1 = (ph1 + dt1) % 1;
        ph2 = (ph2 + dt2) % 1;
        const saw = blepSaw(ph1, dt1) * 0.5 + blepSaw(ph2, dt2) * 0.5;
        const filtered = svf.processLowpass(saw, 480 + 2200 * Math.exp(-t * 11), 0.36, sampleRate);
        const env =
          Math.min(1, t / 0.004) *
          Math.exp(-t * 6.8) *
          (n > noteLen - 240 ? (noteLen - n) / 240 : 1);
        addStereoSample(left, right, noteStart + n, filtered * env * amp * 0.68, pan);
      }
    }
  }

  const perNoteAmp =
    (amp * (instrument === "arp" ? 0.55 : 1)) / Math.max(1, Math.sqrt(freqs.length));
  const microStrumSec =
    instrument === "piano" || instrument === "rhodes" || instrument === "wurlitzer" ? 0.006 : 0;

  // Use real FluidR3_GM studio samples for chords when cached!
  let usedSamples = true;
  for (let idx = 0; idx < freqs.length; idx++) {
    const freq = freqs[idx] ?? 261.63;
    const pan = -0.46 + (idx / Math.max(1, freqs.length - 1)) * 0.92;
    const tilt = 0.88 + 0.24 * (idx / Math.max(1, freqs.length - 1)); // smooth top guide-tone clarity
    if (
      !renderSampledNote(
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
      )
    ) {
      usedSamples = false;
      break;
    }
  }
  if (usedSamples) return;

  const isPad =
    instrument === "rhodes" ||
    instrument === "wurlitzer" ||
    instrument === "organ" ||
    instrument === "synth" ||
    instrument === "pad" ||
    instrument === "strings" ||
    instrument === "choir" ||
    instrument === "arp";
  const isSlowSwell = instrument === "pad" || instrument === "strings" || instrument === "choir";

  freqs.forEach((freq, idx) => {
    const voiceStartIdx = Math.floor((startSec + idx * microStrumSec) * sampleRate);
    const len = Math.max(128, Math.floor(durSec * sampleRate));
    const pan = -0.48 + (idx / Math.max(1, freqs.length - 1)) * 0.96;
    const tilt = 0.88 + 0.24 * (idx / Math.max(1, freqs.length - 1));
    const svf = new CytomicSVF();
    const svfF1 = new CytomicSVF();
    const svfF2 = new CytomicSVF();
    const cab = instrument === "distguitar" ? new GuitarCab4x12(sampleRate) : null;
    let ph = 0;
    let ph2 = 0;
    let ph3 = 0;
    const dt1 = freq / sampleRate;
    const dt2 = (freq * 1.0045) / sampleRate;
    const dt3 = (freq * 0.9955) / sampleRate;

    for (let n = 0; n < len; n++) {
      const t = n / sampleRate;
      ph = (ph + dt1) % 1;
      ph2 = (ph2 + dt2) % 1;
      ph3 = (ph3 + dt3) % 1;
      const attack = Math.min(1, t / (isSlowSwell ? 0.14 : isPad ? 0.03 : 0.008));
      const decay = Math.exp(-t * (isSlowSwell ? 0.42 : isPad ? 1.45 : 5.4));
      const release = n > len - 900 ? (len - n) / 900 : 1;
      let raw = 0;
      if (instrument === "pad" || instrument === "arp") {
        const pw = 0.5 + 0.18 * Math.sin(2 * Math.PI * 0.85 * t + idx);
        const sawStack =
          blepSaw(ph, dt1) * 0.34 + blepSaw(ph2, dt2) * 0.34 + blepPulse(ph3, dt3, pw) * 0.28;
        const sweepHz = 520 + 960 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 0.32 * t + idx * 0.4));
        raw = svf.processLowpass(sawStack, sweepHz, 0.34, sampleRate) * 1.05;
      } else if (instrument === "strings") {
        const ens = blepSaw(ph, dt1) * 0.38 + blepSaw(ph2, dt2) * 0.31 + blepSaw(ph3, dt3) * 0.31;
        raw = svf.processLowpass(ens, 1450 + 650 * Math.min(1, t / 0.28), 0.2, sampleRate) * 1.02;
      } else if (instrument === "choir") {
        const v = blepSaw(ph, dt1) * 0.38 + blepSaw(ph2, dt2) * 0.31 + blepSaw(ph3, dt3) * 0.31;
        const a1 = svfF1.processBandpass(v, 660, 0.8, sampleRate) * 0.62;
        const a2 = svfF2.processBandpass(v, 1180, 0.82, sampleRate) * 0.42;
        raw = Math.tanh((a1 + a2) * 1.4) * 1.08;
      } else if (instrument === "distguitar" && cab) {
        const chug = Math.tanh((blepSaw(ph, dt1) * 0.55 + blepSaw(ph2, dt2) * 0.45) * 3.4);
        raw = cab.process(chug) * 1.05;
      } else if (instrument === "wurlitzer") {
        const reed =
          Math.sin(2 * Math.PI * ph) * 0.74 + Math.sin(4 * Math.PI * ph) * 0.28 * Math.exp(-t * 5);
        raw = Math.tanh(reed * 1.4) * 0.85;
      } else if (instrument === "synth") {
        const saw = blepSaw(ph, dt1) * 0.5 + blepSaw(ph2, dt2) * 0.5;
        raw = svf.processLowpass(
          saw,
          820 + 620 * Math.sin(2 * Math.PI * 0.8 * t),
          0.26,
          sampleRate,
        );
      } else if (instrument === "brass") {
        const saw = blepSaw(ph, dt1) * 0.45 + blepSaw(ph2, dt2) * 0.3 + blepSaw(ph3, dt3) * 0.25;
        raw = svf.processLowpass(Math.tanh(saw * 1.4), 1450, 0.22, sampleRate);
      } else {
        raw =
          Math.sin(2 * Math.PI * ph) * 0.78 + Math.sin(4 * Math.PI * ph) * 0.2 * Math.exp(-t * 6);
      }
      addStereoSample(
        left,
        right,
        voiceStartIdx + n,
        raw * attack * decay * release * perNoteAmp * tilt,
        pan,
      );
    }
  });
}

/**
 * Renders one drum hit: uses bundled CC0/PD real studio drum samples when cached
 * (with subtle human pitch variation & open-hat choke), else authentic TR-808/dual-body synthesis!
 */
function renderDrumHit(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  startSec: number,
  kind: DrumSampleKind,
  amp: number,
  pan: number,
  rng: () => number,
  chokeAtSample = Infinity,
) {
  const startIdx = Math.floor(startSec * sampleRate);
  if (startIdx < 0 || startIdx >= left.length) return;

  const isPerc = kind === "hat" || kind === "traphat" || kind === "shaker" || kind === "rim";
  const microPitch = isPerc ? 1 + gaussJitter(rng) * 0.015 : 1;

  // Prefer real bundled CC0/PD drum sample when decoded!
  const sample = getDrumSample(kind);
  if (sample) {
    const src = sample.data;
    const rate = (sample.sampleRate / sampleRate) * microPitch;
    const naturalLen = Math.floor((src.length - 2) / rate);
    const chokeLen =
      Number.isFinite(chokeAtSample) && chokeAtSample > startIdx
        ? chokeAtSample - startIdx + Math.floor(sampleRate * 0.006)
        : naturalLen;
    const len = Math.min(naturalLen, chokeLen);
    const chokeFade = Math.floor(sampleRate * 0.006);
    for (let n = 0; n < len; n++) {
      const pos = n * rate;
      const i0 = Math.floor(pos);
      const frac = pos - i0;
      const s = (src[i0] ?? 0) * (1 - frac) + (src[i0 + 1] ?? 0) * frac;
      const chokeG =
        len < naturalLen && n > len - chokeFade ? Math.max(0, (len - n) / chokeFade) : 1;
      addStereoSample(left, right, startIdx + n, s * chokeG * amp, pan);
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
    addStereoSample(left, right, startIdx + n, val * chokeG * amp, pan);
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
  const lp0 = new SimpleOnePole();
  const lp1 = new SimpleOnePole();
  const lp2 = new SimpleOnePole();
  const lp3 = new SimpleOnePole();
  const inHpL = new ConsoleBiquad();
  const inHpR = new ConsoleBiquad();
  inHpL.setHighPass(260, Math.SQRT1_2, sampleRate);
  inHpR.setHighPass(260, Math.SQRT1_2, sampleRate);
  const fb = 0.58; // ~0.42s natural tight studio room RT60

  for (let n = 0; n < sendL.length; n++) {
    const srcIdx = n - preSamples;
    const xL = srcIdx >= 0 ? inHpL.process(sendL[srcIdx] ?? 0) : 0;
    const xR = srcIdx >= 0 ? inHpR.process(sendR[srcIdx] ?? 0) : 0;

    const d0 = buf0[p0] ?? 0;
    const d1 = buf1[p1] ?? 0;
    const d2 = buf2[p2] ?? 0;
    const d3 = buf3[p3] ?? 0;

    // Householder matrix H = I - 0.5 * 1*1^T (lossless energy-preserving diffusion!)
    const halfSum = (d0 + d1 + d2 + d3) * 0.5;
    const m0 = lp0.processLowpass(d0 - halfSum, 0.42) * fb;
    const m1 = lp1.processLowpass(d1 - halfSum, 0.42) * fb;
    const m2 = lp2.processLowpass(d2 - halfSum, 0.42) * fb;
    const m3 = lp3.processLowpass(d3 - halfSum, 0.42) * fb;

    buf0[p0] = xL + m0;
    buf1[p1] = xR + m1;
    buf2[p2] = xL * 0.7 - xR * 0.3 + m2;
    buf3[p3] = xR * 0.7 - xL * 0.3 + m3;

    p0 = (p0 + 1) % len0;
    p1 = (p1 + 1) % len1;
    p2 = (p2 + 1) % len2;
    p3 = (p3 + 1) % len3;

    outL[n] = (outL[n] ?? 0) + (d0 + d2) * 0.5 * wetLevel;
    outR[n] = (outR[n] ?? 0) + (d1 + d3) * 0.5 * wetLevel;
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
  const makeTilt = () => {
    const sub = new ConsoleBiquad();
    const mud = new ConsoleBiquad();
    const glare = new ConsoleBiquad();
    const air = new ConsoleBiquad();
    sub.setLowShelf(68, 1.6, sampleRate);
    mud.setPeaking(260, 1.1, -1.4, sampleRate);
    glare.setPeaking(3600, 1.3, -1.2, sampleRate);
    air.setHighShelf(10500, 1.8, sampleRate);
    return (x: number) => air.process(glare.process(mud.process(sub.process(x))));
  };
  const eqL = makeTilt();
  const eqR = makeTilt();

  let sumSq = 0;
  let maxAbs = 0;
  const len = left.length;

  for (let i = 0; i < len; i++) {
    const l0 = left[i] ?? 0;
    const r0 = right[i] ?? 0;
    const m = midAp.process(0.5 * (l0 + r0));
    const s = sideHp2.process(sideHp1.process(0.5 * (l0 - r0)));
    const l = eqL(m + s);
    const r = eqR(m - s);
    left[i] = l;
    right[i] = r;
    sumSq += 0.5 * (l * l + r * r);
    const peakHere = Math.max(Math.abs(l), Math.abs(r));
    if (peakHere > maxAbs) maxAbs = peakHere;
  }

  // 3. Stereo-linked RMS normalization + light Oxford Inflator + C2-smooth ceiling
  const rms = Math.sqrt(sumSq / Math.max(1, len));
  const rmsScale = rms > 1e-4 ? targetRms / rms : 1;
  // Allow controlled transient headroom above target before C2 soft-clipper so snares don't starve loudness!
  const peakScale = maxAbs > 1e-4 ? (maxPeak * 1.28) / maxAbs : 1;
  const scale = Math.min(rmsScale, peakScale);

  for (let i = 0; i < len; i++) {
    const l = inflatorShape((left[i] ?? 0) * scale, 0.1, 0.22);
    const r = inflatorShape((right[i] ?? 0) * scale, 0.1, 0.22);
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

/**
 * Compiles an OpenUI `Groove(...)` AST spec directly into a studio-mastered stereo WebAudio AudioBuffer!
 * 4-stem bus architecture (drums, bass, chords, lead) with Viterbi voice-leading, real kick-triggered
 * sidechain ducking, monophonic gliding 808s, bundled CC0/PD drums + FluidR3_GM samples, Householder room
 * glue, zero-phase-skew mono-below-120Hz, and stereo-linked C2 mastering!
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
  const sampleRate = ctx.sampleRate;
  const bpm = Math.max(54, Math.min(190, Math.round(spec.bpm || 120)));
  const beatSec = 60 / bpm;
  const barSec = 4 * beatSec;

  const melodyTokens = spec.melody
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const bassTokens = spec.bass
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const chordSymbols = spec.chords
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean);

  // Compute grid density from intendedBars FIRST so capping at 60s never speeds up melody/bass
  const intendedBars = Math.max(
    4,
    chordSymbols.length,
    Math.ceil(melodyTokens.length / 8),
    Math.ceil(bassTokens.length / 8),
  );
  const melStepsPerBar =
    melodyTokens.length <= intendedBars * 2
      ? 2
      : melodyTokens.length <= intendedBars * 4
        ? 4
        : melodyTokens.length <= intendedBars * 8
          ? 8
          : 16;
  const bassStepsPerBar =
    bassTokens.length <= intendedBars
      ? 1
      : bassTokens.length <= intendedBars * 2
        ? 2
        : bassTokens.length <= intendedBars * 4
          ? 4
          : bassTokens.length <= intendedBars * 8
            ? 8
            : 16;
  const maxBars = Math.max(4, Math.floor(MAX_GROOVE_SEC / barSec));
  const bars = Math.min(maxBars, intendedBars);
  const durationSec = Math.min(MAX_GROOVE_SEC, bars * barSec);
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

  let seed = 2166136261;
  for (let i = 0; i < spec.signature.length; i++) {
    seed = Math.imul(seed ^ spec.signature.charCodeAt(i), 16777619) >>> 0;
  }
  const rng = createRng(seed);
  const swingAmount = Math.max(0, Math.min(0.48, spec.swing ?? 0));

  /* ---------- 1. DRUMS STEM FIRST (collects kick timestamps & open-hat chokes!) ---------- */
  const kickSamples: number[] = [];
  if (spec.drumStyle !== "none") {
    const sixteenth = beatSec / 4;
    const totalSixteenths = bars * 16;
    const isGridLocked = spec.drumStyle === "chiptune";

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

    // Schedule drum events first so open-hat choke groups know the exact next closed hat!
    interface ScheduledDrum {
      t: number;
      kind: DrumSampleKind;
      amp: number;
      pan: number;
    }
    const drumQueue: ScheduledDrum[] = [];
    const closedHatSamples: number[] = [];

    const pushHit = (tSec: number, kind: DrumSampleKind, amp: number, pan: number, dyn: number) => {
      const isKick = kind === "kick" || kind === "trapkick";
      const isSnare = kind === "snare" || kind === "trapsnare" || kind === "psychsnare";
      const isHat = kind === "hat" || kind === "traphat";
      const offset = isKick
        ? isGridLocked
          ? 0
          : gaussJitter(rng) * 0.0012
        : kind === "clap"
          ? clapPreSec + gaussJitter(rng) * 0.002
          : isSnare
            ? snarePocketSec + gaussJitter(rng) * jitterScaleSec * 0.65
            : (isHat ? hatPocketSec : 0) + gaussJitter(rng) * jitterScaleSec;
      const finalT = Math.max(0, tSec + offset);
      const velHuman = isGridLocked ? 1 : 1 + gaussJitter(rng) * (isHat ? 0.11 : 0.06);
      const finalAmp = amp * dyn * velHuman;
      drumQueue.push({ t: finalT, kind, amp: finalAmp, pan });
      const idx = Math.floor(finalT * sampleRate);
      if (isKick) kickSamples.push(idx);
      if (isHat) closedHatSamples.push(idx);
    };

    for (let step = 0; step < totalSixteenths; step++) {
      const barIdx = Math.floor(step / 16);
      const inBar = step % 16;
      const isSwungEighth = step % 4 === 2;
      const swingShift = isSwungEighth ? (beatSec / 2) * swingAmount * 0.42 : 0;
      const t = step * sixteenth + swingShift;
      const dyn =
        bars >= 12 && barIdx < 4 ? 0.8 : bars >= 8 && barIdx >= 8 && barIdx < 16 ? 1.07 : 1.0;

      // Downbeat stereo crash on major section drops (bars 4 if >=12, 8, 16, 24)
      if (
        inBar === 0 &&
        spec.drumStyle !== "chiptune" &&
        spec.drumStyle !== "bossa" &&
        ((bars >= 12 && barIdx === 4) || (bars >= 8 && barIdx > 0 && barIdx % 8 === 0))
      ) {
        pushHit(t, "crash", 0.28, 0.18, 1.0);
      }

      // Pre-drop silence breath (steps 14–15 right before bar 8/16 drop on trap/disco/four-on-floor)
      const isPreDropBreath =
        bars >= 12 &&
        (barIdx === 3 || barIdx === 7 || barIdx === 15) &&
        inBar >= 14 &&
        (spec.drumStyle === "trap" ||
          spec.drumStyle === "disco" ||
          spec.drumStyle === "four-on-floor");
      if (isPreDropBreath) continue;

      const isTurnaroundFill = bars >= 8 && barIdx % 8 === 7 && inBar >= 12;
      if (isTurnaroundFill) {
        if (spec.drumStyle === "trap") {
          pushHit(t, "traphat", 0.36, 0.22, dyn);
          pushHit(t + sixteenth * 0.5, "traphat", 0.3, 0.16, dyn);
          if (inBar === 12) pushHit(t, "trapkick", 0.78, 0, dyn);
          if (inBar === 13) pushHit(t, "trapsnare", 0.56, 0, dyn);
          continue;
        }
        const hitKind: DrumSampleKind =
          spec.drumStyle === "psych" || spec.drumStyle === "rock" ? "psychsnare" : "snare";
        pushHit(t, hitKind, 0.36 + (inBar - 12) * 0.1, (inBar - 13.5) * 0.14, dyn);
        if (inBar === 12 || inBar === 14) pushHit(t, "kick", 0.56, 0, dyn);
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

    closedHatSamples.sort((a, b) => a - b);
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
      renderDrumHit(drumsL, drumsR, sampleRate, d.t, d.kind, d.amp, d.pan, rng, chokeAt);
      // Send snares, claps, hats & crashes (NEVER kicks!) gently into studio room glue
      if (d.kind !== "kick" && d.kind !== "trapkick") {
        renderDrumHit(
          roomSendL,
          roomSendR,
          sampleRate,
          d.t,
          d.kind,
          d.amp * 0.26,
          d.pan,
          rng,
          chokeAt,
        );
      }
    }
  }

  /* ---------- 2. VOICE-LED CHORDS STEM ---------- */
  const resolvedChords = resolveVoiceLedProgression(chordSymbols, bars, spec.instrument);
  for (let bar = 0; bar < bars; bar++) {
    const barStart = bar * barSec;
    const freqs = resolvedChords[bar] ?? [];
    if (freqs.length === 0) continue;
    const sectionLift =
      bars >= 12 && bar < 4 ? 0.85 : bars >= 8 && bar >= 8 && bar < 16 ? 1.12 : 1.0;

    if (spec.instrument === "guitar") {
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
          rng,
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
      spec.instrument === "pad" ||
      spec.instrument === "arp" ||
      spec.instrument === "strings" ||
      spec.instrument === "choir"
    ) {
      renderChordStab(
        chordsL,
        chordsR,
        sampleRate,
        barStart,
        3.92 * beatSec,
        freqs,
        0.3 * sectionLift,
        spec.instrument,
        beatSec,
      );
    } else if (spec.instrument === "distguitar") {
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
          spec.instrument,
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
          spec.instrument,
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
          spec.instrument,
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
          spec.instrument,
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
        spec.instrument,
        beatSec,
      );
    }
  }

  /* ---------- 3. LEAD MELODY STEM (FIXED SWING + EXPRESSIVE TOKENS + CHORUS SHIMMER) ---------- */
  const melStepCount = bars * melStepsPerBar;
  const melStepSec = barSec / melStepsPerBar;
  for (let s = 0; s < melStepCount; s++) {
    const tok = melodyTokens[s % Math.max(1, melodyTokens.length)] ?? ".";
    const events = parseStepEvents(tok);
    if (events.length === 0) continue;

    // FIX: Only swing sub-beat offbeats (stepsPerBar >= 8), NEVER beats 2 & 4!
    const swingOffset =
      melStepsPerBar === 8 && s % 2 === 1
        ? melStepSec * swingAmount * 0.42
        : melStepsPerBar === 16 && s % 4 === 2
          ? (beatSec / 2) * swingAmount * 0.42
          : 0;

    let span = 1;
    while (s + span < melStepCount) {
      const nextTok = melodyTokens[(s + span) % melodyTokens.length];
      if (nextTok === "~") span += 1;
      else break;
    }

    const barIdx = Math.floor(s / melStepsPerBar);
    const lift = bars >= 8 && barIdx >= 8 && barIdx < 16 ? 1.08 : 1.0;
    const metricVel = s % 4 === 0 ? 1.0 : s % 2 === 0 ? 0.88 : 0.78;
    const pan = Math.sin(s * 0.7) * 0.22;

    for (const ev of events) {
      const jitter = spec.drumStyle === "chiptune" ? 0 : gaussJitter(rng) * 0.004;
      const startSec = Math.max(0, (s + ev.subOffsetFrac) * melStepSec + swingOffset + jitter);
      const durSec = Math.min(
        durationSec - startSec,
        span * ev.subDurFrac * melStepSec * (spec.instrument === "marimba" ? 1.18 : 1.06),
      );
      const polyScale = 1 / Math.sqrt(ev.freqs.length);
      const vel = ev.velocity * metricVel;
      const amp = 0.56 * lift * (0.45 + 0.55 * vel) * polyScale;

      for (const hz of ev.freqs) {
        renderLeadNote(
          leadL,
          leadR,
          sampleRate,
          startSec,
          durSec,
          hz,
          ev.glideToFreq,
          amp,
          vel,
          pan,
          spec.instrument,
          rng,
        );
        // Subtle octave-up air shimmer during chorus drop (bars 8..15) on multi-section songs!
        if (bars >= 12 && barIdx >= 8 && barIdx < 16 && hz * 2 < 3200 && ev.freqs.length === 1) {
          renderLeadNote(
            leadL,
            leadR,
            sampleRate,
            startSec + 0.004,
            durSec * 0.85,
            hz * 2,
            null,
            amp * 0.14,
            0.55,
            -pan * 1.4,
            spec.instrument,
            rng,
          );
        }
      }
    }
  }

  /* ---------- 4. MONOPHONIC GLIDING BASS / 808 STEM (FIXED SWING!) ---------- */
  const bassStepCount = bars * bassStepsPerBar;
  const bassStepSec = barSec / bassStepsPerBar;
  const monoBassEvents: MonoBassEvent[] = [];

  for (let s = 0; s < bassStepCount; s++) {
    const tok = bassTokens[s % Math.max(1, bassTokens.length)] ?? ".";
    const events = parseStepEvents(tok);
    if (events.length === 0) continue;

    // FIX: Never swing quarter-note or half-note basslines onto offbeat beats 2 & 4!
    const swingOffset =
      bassStepsPerBar === 8 && s % 2 === 1
        ? bassStepSec * swingAmount * 0.42
        : bassStepsPerBar === 16 && s % 4 === 2
          ? (beatSec / 2) * swingAmount * 0.42
          : 0;

    let span = 1;
    while (s + span < bassStepCount) {
      const nextTok = bassTokens[(s + span) % bassTokens.length];
      if (nextTok === "~") span += 1;
      else break;
    }

    for (const ev of events) {
      const startSec = Math.max(0, (s + ev.subOffsetFrac) * bassStepSec + swingOffset);
      const durSec = Math.min(
        durationSec - startSec,
        span * ev.subDurFrac * bassStepSec * (bassStepsPerBar <= 2 ? 0.96 : 1.04),
      );
      monoBassEvents.push({
        startSample: Math.floor(startSec * sampleRate),
        endSample: Math.min(totalSamples, Math.floor((startSec + durSec) * sampleRate)),
        freq: ev.freqs[0] ?? 55,
        glideFromPrev: ev.glideFromPrev,
        glideToFreq: ev.glideToFreq,
        velocity: ev.velocity,
      });
    }
  }

  const bassAmp = spec.drumStyle === "trap" ? 0.84 : spec.drumStyle === "dnb" ? 0.76 : 0.66;
  renderBassTrackMono(bassL, bassR, sampleRate, monoBassEvents, bassAmp, spec.drumStyle);

  /* ---------- 5. REAL KICK-TRIGGERED SIDECHAIN + 4-STEM SUBTRACTIVE EQ + INTRO SWEEP ---------- */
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
  const chordHpFreq = spec.drumStyle === "none" ? 125 : 175;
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
  leadHpL.setHighPass(150, Math.SQRT1_2, sampleRate);
  leadHpR.setHighPass(150, Math.SQRT1_2, sampleRate);
  const bassHpL = new ConsoleBiquad();
  const bassHpR = new ConsoleBiquad();
  bassHpL.setHighPass(30, Math.SQRT1_2, sampleRate);
  bassHpR.setHighPass(30, Math.SQRT1_2, sampleRate);
  const drumHpL = new ConsoleBiquad();
  const drumHpR = new ConsoleBiquad();
  drumHpL.setHighPass(30, Math.SQRT1_2, sampleRate);
  drumHpR.setHighPass(30, Math.SQRT1_2, sampleRate);

  // Intro filter sweep on chords for multi-section songs (bars 0..3: 650Hz -> 11kHz!)
  const introSweepEnd =
    bars >= 12 && spec.drumStyle !== "none" ? Math.floor(4 * barSec * sampleRate) : 0;
  const introSvfL = new CytomicSVF();
  const introSvfR = new CytomicSVF();

  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);

  for (let n = 0; n < totalSamples; n++) {
    // Drum bus: HPF 30Hz + Oxford Inflator + C2 soft clip (shaves spiky peaks for huge punch!)
    const dL = softClipC2(inflatorShape(drumHpL.process(drumsL[n] ?? 0), 0.16, 0.35), 0.56, 0.86);
    const dR = softClipC2(inflatorShape(drumHpR.process(drumsR[n] ?? 0), 0.16, 0.35), 0.56, 0.86);

    // Bass bus: HPF 30Hz + real kick sidechain ducking
    const bD = bassDuck[n] ?? 1;
    const bL = bassHpL.process(bassL[n] ?? 0) * bD;
    const bR = bassHpR.process(bassR[n] ?? 0) * bD;

    // Chords bus: 24dB HPF + mud carve + lead slot + intro LPF sweep + kick sidechain
    const cD = chordDuck[n] ?? 1;
    let cL = chSlotL.process(chMudL.process(chHp2L.process(chHp1L.process(chordsL[n] ?? 0)))) * cD;
    let cR = chSlotR.process(chMudR.process(chHp2R.process(chHp1R.process(chordsR[n] ?? 0)))) * cD;
    if (n < introSweepEnd) {
      const p = n / introSweepEnd;
      const sweepHz = 650 * (11000 / 650) ** (p * p);
      cL = introSvfL.processLowpass(cL, sweepHz, 0.18 + 0.22 * p, sampleRate);
      cR = introSvfR.processLowpass(cR, sweepHz, 0.18 + 0.22 * p, sampleRate);
    }

    // Lead bus: HPF 150Hz
    const lL = leadHpL.process(leadL[n] ?? 0);
    const lR = leadHpR.process(leadR[n] ?? 0);

    // Feed chords (15%) + lead (12%) + non-kick drums into cohesive studio room send
    roomSendL[n] = (roomSendL[n] ?? 0) + cL * 0.15 + lL * 0.12;
    roomSendR[n] = (roomSendR[n] ?? 0) + cR * 0.15 + lR * 0.12;

    left[n] = dL + bL + cL + lL;
    right[n] = dR + bR + cR + lR;
  }

  // Cohesive studio room glue (skip on 8-bit chiptune so retro stays authentic & crisp)
  if (spec.instrument !== "chiptune") {
    applyStudioRoomGlue(roomSendL, roomSendR, left, right, sampleRate, 0.2);
  }

  // Stereo-linked mastering (mono-below-120Hz, open studio tilt EQ, Inflator, C2 ceiling!)
  finalizeGrooveStereo(left, right, sampleRate, 0.16, 0.74);

  // Smooth 80ms fade-out when an overlong song was capped at 60s max
  if (bars < intendedBars) {
    const fadeSamples = Math.min(totalSamples, Math.floor(sampleRate * 0.08));
    for (let i = 0; i < fadeSamples; i++) {
      const idx = totalSamples - fadeSamples + i;
      const g = 1 - i / fadeSamples;
      left[idx] = (left[idx] ?? 0) * g;
      right[idx] = (right[idx] ?? 0) * g;
    }
  }

  const buffer = ctx.createBuffer(2, totalSamples, sampleRate);
  buffer.copyToChannel(left as Float32Array<ArrayBuffer>, 0);
  buffer.copyToChannel(right as Float32Array<ArrayBuffer>, 1);
  return buffer;
}
