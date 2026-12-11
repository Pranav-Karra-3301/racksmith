export const MAX_GROOVE_SEC = 60;

export const GROOVE_INSTRUMENTS = [
  "marimba",
  "brass",
  "piano",
  "rhodes",
  "wurlitzer",
  "guitar",
  "pad",
  "arp",
  "synth",
  "chiptune",
  "pluck",
  "organ",
] as const;

export type GrooveInstrument = (typeof GROOVE_INSTRUMENTS)[number];

export const GROOVE_DRUM_STYLES = [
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

/** Converts note strings like "C5", "F#4", "Bb3" to Hz; returns null for rests (".", "-", "~", ""). */
export function parseNoteToHz(token: string): number | null {
  const cleaned = token.trim();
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
  return 440 * 2 ** ((midi - 69) / 12);
}

/**
 * Parses a chord symbol like "Cmaj7", "Am7b5", "D7b9", "Bb/D", "G13", "F#m", "E5"
 * into voiced Hz frequencies (chord tones in warm C3–B3 register + optional slash bass in C2–B2).
 */
export function parseChordToFreqs(symbol: string): number[] {
  const raw = symbol.trim();
  // Handle slash chords like "Bb/D", "D/F#", "F/A" by separating the explicit bass note first
  const slashIdx = raw.indexOf("/");
  const mainPart = (slashIdx > 0 ? raw.slice(0, slashIdx) : raw).trim();
  const slashBassPart = slashIdx > 0 ? raw.slice(slashIdx + 1).trim() : "";

  const match = mainPart.match(/^([A-Ga-g])([#b]?)(.*)$/);
  if (!match) return [261.63, 329.63, 392.0]; // safe C major fallback

  const letter = (match[1] ?? "C").toUpperCase();
  const accidental = match[2] ?? "";
  const quality = (match[3] ?? "").toLowerCase().replace(/[()\s]/g, "");

  let rootSemi = NOTE_SEMITONES[letter] ?? 0;
  if (accidental === "#") rootSemi += 1;
  if (accidental === "b") rootSemi -= 1;

  // Keep chord voicings warm in studio low-mid chest register (C3..B3, midi 48..59) so pads/guitars never sound thin
  const rootMidi = 48 + ((rootSemi + 120) % 12);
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

  const freqs = intervals.map((iv) => 440 * 2 ** ((rootMidi + iv - 69) / 12));

  // Prepend explicit slash bass note in low foundation octave (C2..B2, midi 36..47)
  if (slashBassPart) {
    const bm = slashBassPart.match(/^([A-Ga-g])([#b]?)$/);
    if (bm) {
      let bassSemi = NOTE_SEMITONES[(bm[1] ?? "C").toUpperCase()] ?? 0;
      if (bm[2] === "#") bassSemi += 1;
      if (bm[2] === "b") bassSemi -= 1;
      const bassMidi = 36 + ((bassSemi + 120) % 12);
      freqs.unshift(440 * 2 ** ((bassMidi - 69) / 12));
    }
  }

  return freqs;
}

function createRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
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

/** 2-pole State-Variable Resonant Lowpass Filter for creamy Juno-106 / Prophet-5 analog synth sweeps. */
class ResonantSVF {
  private low = 0;
  private band = 0;
  processLowpass(x: number, cutoffHz: number, resonance: number, sampleRate: number): number {
    const f = Math.min(
      0.82,
      2 * Math.sin((Math.PI * Math.min(cutoffHz, sampleRate * 0.24)) / sampleRate),
    );
    const q = Math.max(0.18, 1 - Math.min(0.86, resonance));
    const high = x - this.low - q * this.band;
    this.band += f * high;
    this.low += f * this.band;
    return this.low;
  }
}

/** Offline RBJ biquad for warm analog console mastering tilt inside GrooveSynth. */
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

  setPeaking(freq: number, q: number, gainDb: number, sr: number) {
    const A = 10 ** (gainDb / 40);
    const w0 = (2 * Math.PI * freq) / sr;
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

/** Renders one expressive melody note into the stereo buffer. */
function renderLeadNote(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  startSec: number,
  durSec: number,
  freq: number,
  amp: number,
  pan: number,
  instrument: GrooveInstrument,
  rng: () => number,
) {
  const startIdx = Math.floor(startSec * sampleRate);
  const len = Math.max(128, Math.floor(durSec * sampleRate));
  const lp = new SimpleOnePole();
  const svf = new ResonantSVF();

  if (instrument === "pluck" || instrument === "guitar") {
    // Karplus-Strong physical plucked string — electric single-coil Strat pickup tone for "guitar"
    const isElectric = instrument === "guitar";
    const delayLen = Math.max(8, Math.round(sampleRate / freq));
    const ring = new Float32Array(delayLen);
    for (let k = 0; k < delayLen; k++) {
      const pick = (rng() * 2 - 1) * (isElectric ? 0.65 : 0.72);
      const body =
        Math.sin((2 * Math.PI * k) / delayLen) * (isElectric ? 0.24 : 0.28) +
        (isElectric ? Math.sin((6 * Math.PI * k) / delayLen) * 0.14 : 0);
      ring[k] = pick + body;
    }
    let ptr = 0;
    let prev = 0;
    const damp = isElectric ? 0.9955 : 0.994;
    const bright = isElectric ? 0.64 : 0.56;
    for (let n = 0; n < len; n++) {
      const t = n / sampleRate;
      const curr = ring[ptr] ?? 0;
      const next = (curr * bright + prev * (1 - bright)) * damp;
      prev = curr;
      ring[ptr] = next;
      ptr = (ptr + 1) % delayLen;
      const env =
        (n < 48 ? n / 48 : 1) *
        Math.exp(-t * (isElectric ? 3.4 : 2.4)) *
        (n > len - 320 ? (len - n) / 320 : 1);
      const sample = isElectric ? Math.tanh(curr * 1.45) * 0.88 : curr;
      addStereoSample(left, right, startIdx + n, sample * env * amp, pan);
    }
    return;
  }

  let ph1 = 0;
  let ph2 = 0;
  let ph3 = 0;
  let subPh = 0;

  for (let n = 0; n < len; n++) {
    const t = n / sampleRate;
    const atkSec =
      instrument === "pad"
        ? 0.085
        : instrument === "brass"
          ? 0.022
          : instrument === "organ"
            ? 0.012
            : 0.004;
    const attack = Math.min(1, t / atkSec);
    const relSamples = Math.floor(sampleRate * (instrument === "pad" ? 0.06 : 0.025));
    const release = n > len - relSamples ? (len - n) / relSamples : 1;

    ph1 = (ph1 + freq / sampleRate) % 1;
    let val = 0;

    switch (instrument) {
      case "marimba": {
        // Classic tuned rosewood marimba bar: fundamental + 3.98x harmonic + woody mallet knock
        const decay = Math.exp(-t * 6.8);
        const overtone = Math.sin(2 * Math.PI * freq * 3.98 * t) * Math.exp(-t * 24) * 0.34;
        const mallet = (rng() * 2 - 1) * Math.exp(-t * 140) * 0.16;
        const fund =
          Math.sin(2 * Math.PI * ph1) + Math.sin(4 * Math.PI * ph1) * 0.11 * Math.exp(-t * 14);
        val = (fund + overtone + mallet) * attack * decay;
        break;
      }
      case "brass": {
        // Punchy warm horn ensemble stab (PolyBLEP band-limited saws — zero digital fizz)
        const dt1 = freq / sampleRate;
        const dt2 = (freq * 1.0065) / sampleRate;
        const dt3 = (freq * 0.994) / sampleRate;
        ph2 = (ph2 + dt2) % 1;
        ph3 = (ph3 + dt3) % 1;
        const saw = blepSaw(ph1, dt1) * 0.42 + blepSaw(ph2, dt2) * 0.34 + blepSaw(ph3, dt3) * 0.24;
        const cutoff = 620 + 2600 * Math.min(1, t / 0.038) * Math.exp(-t * 3.1);
        const shaped = svf.processLowpass(saw, cutoff, 0.28, sampleRate);
        const decay = Math.exp(-t * 2.6);
        val = Math.tanh(shaped * 1.38) * 0.9 * attack * decay;
        break;
      }
      case "piano": {
        const decay = Math.exp(-t * 4.2);
        const h1 = Math.sin(2 * Math.PI * ph1);
        const h2 = Math.sin(4 * Math.PI * ph1) * 0.42 * Math.exp(-t * 5.5);
        const h3 = Math.sin(6 * Math.PI * ph1) * 0.22 * Math.exp(-t * 9.0);
        const h4 = Math.sin(8 * Math.PI * ph1) * 0.1 * Math.exp(-t * 14.0);
        const hammer = (rng() * 2 - 1) * Math.exp(-t * 120) * 0.08;
        val = (h1 + h2 + h3 + h4 + hammer) * 0.72 * attack * decay;
        break;
      }
      case "rhodes": {
        // Expressive Fender Rhodes bell-tine FM bark + warm sine body + classic stereo tremolo
        const decay = Math.exp(-t * 2.2);
        const bark = Math.sin(
          2 * Math.PI * ph1 + Math.sin(2 * Math.PI * freq * 2 * t) * 0.75 * Math.exp(-t * 14),
        );
        const tine = Math.sin(2 * Math.PI * freq * 7.0 * t) * Math.exp(-t * 18) * 0.24;
        const trem = 0.84 + 0.16 * Math.sin(2 * Math.PI * 5.2 * t);
        val = (bark * 0.85 + tine) * 0.84 * trem * attack * decay;
        break;
      }
      case "wurlitzer": {
        // Classic 1970s Wurlitzer 200A reed piano (Parcels / Supertramp gritty mid-range bark + 5.5Hz vibrato)
        const decay = Math.exp(-t * 2.9);
        const reed =
          Math.sin(2 * Math.PI * ph1) * 0.76 +
          Math.sin(4 * Math.PI * ph1) * 0.34 * Math.exp(-t * 6.5) +
          Math.sin(6 * Math.PI * ph1) * 0.22 * Math.exp(-t * 11) +
          Math.sin(10 * Math.PI * ph1) * 0.1 * Math.exp(-t * 22);
        const bark = Math.tanh(reed * (1.55 + 1.1 * Math.exp(-t * 16)));
        const vib = 0.85 + 0.15 * Math.sin(2 * Math.PI * 5.6 * t);
        val = bark * 0.78 * vib * attack * decay;
        break;
      }
      case "pad": {
        // Lush Tame Impala / Scenic Juno-106 analog poly-lead with PolyBLEP PWM + creamy resonant filter swell
        const drift = 1 + 0.0028 * Math.sin(2 * Math.PI * 0.75 * t + freq * 0.01);
        const dt1 = freq / sampleRate;
        const dt2 = (freq * 1.007 * drift) / sampleRate;
        const dt3 = (freq * 0.9935 * drift) / sampleRate;
        ph2 = (ph2 + dt2) % 1;
        ph3 = (ph3 + dt3) % 1;
        subPh = (subPh + (freq * 0.5) / sampleRate) % 1;
        const pw = 0.5 + 0.22 * Math.sin(2 * Math.PI * 1.3 * t);
        const pwm = blepPulse(ph1, dt1, pw) * 0.5;
        const saw =
          blepSaw(ph2, dt2) * 0.35 +
          blepSaw(ph3, dt3) * 0.35 +
          Math.sin(2 * Math.PI * subPh) * 0.32;
        const cutoff = 460 + 1850 * Math.sin(Math.min(Math.PI, t * 2.4)) + 420 * Math.exp(-t * 2.2);
        val =
          Math.tanh(svf.processLowpass((pwm + saw) * 0.64, cutoff, 0.46, sampleRate) * 1.25) *
          0.82 *
          attack *
          Math.exp(-t * 1.15);
        break;
      }
      case "arp": {
        // Scenic "Mesmerised" / Balearic dreamy Juno/Prophet glassy bell-pluck lead (band-limited)
        const dt1 = freq / sampleRate;
        const dt2 = (freq * 1.0055) / sampleRate;
        ph2 = (ph2 + dt2) % 1;
        const body =
          blepSaw(ph1, dt1) * 0.42 +
          blepSaw(ph2, dt2) * 0.42 +
          Math.sin(4 * Math.PI * ph1) * 0.24 * Math.exp(-t * 9);
        const cutoff = 580 + 2600 * Math.exp(-t * 8.5);
        val =
          svf.processLowpass(body, cutoff, 0.38, sampleRate) * 0.86 * attack * Math.exp(-t * 3.2);
        break;
      }
      case "synth": {
        // Wide 3-oscillator detuned analog Juno/Pro-One lead with PolyBLEP saws & creamy filter sweep
        const dt1 = freq / sampleRate;
        const dt2 = (freq * 1.0085) / sampleRate;
        const dt3 = (freq * 0.992) / sampleRate;
        ph2 = (ph2 + dt2) % 1;
        ph3 = (ph3 + dt3) % 1;
        const sub = Math.sin(2 * Math.PI * (freq * 0.5) * t) * 0.3;
        const raw =
          blepSaw(ph1, dt1) * 0.4 + blepSaw(ph2, dt2) * 0.32 + blepSaw(ph3, dt3) * 0.28 + sub;
        const cutoff = 520 + 3200 * Math.exp(-t * 6.5);
        val =
          Math.tanh(svf.processLowpass(raw, cutoff, 0.42, sampleRate) * 1.3) *
          0.84 *
          attack *
          Math.exp(-t * 2.0);
        break;
      }
      case "chiptune": {
        // Warm CRT-speaker Ricoh 2A03 NES pulse: PolyBLEP smoothed edges (retro without ear-piercing aliasing)
        const vibDepth = t > 0.09 ? 0.0065 : 0;
        const vib = 1 + vibDepth * Math.sin(2 * Math.PI * 6.8 * t);
        const dt = (freq * vib) / sampleRate;
        ph2 = (ph2 + dt) % 1;
        const duty = t < 0.042 ? 0.5 : 0.25;
        const sq = lp.processLowpass(blepPulse(ph2, dt, duty) * 0.66, 0.52);
        const decay = Math.exp(-t * 2.6);
        val = sq * 0.62 * attack * decay;
        break;
      }
      case "organ": {
        // Warm drawbar Hammond organ with subtle rotary shimmer
        const rotary = 0.9 + 0.1 * Math.sin(2 * Math.PI * 6.4 * t);
        const d1 = Math.sin(2 * Math.PI * ph1) * 0.55;
        const d2 = Math.sin(4 * Math.PI * ph1) * 0.32;
        const d3 = Math.sin(6 * Math.PI * ph1) * 0.2;
        const d4 = Math.sin(8 * Math.PI * ph1) * 0.12;
        val = (d1 + d2 + d3 + d4) * 0.72 * rotary * attack * Math.exp(-t * 1.4);
        break;
      }
    }

    addStereoSample(left, right, startIdx + n, val * release * amp, pan);
  }
}

/** Renders warm punchy bass note locking tightly with the drum groove. */
function renderBassNote(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  startSec: number,
  durSec: number,
  freq: number,
  amp: number,
  drumStyle: GrooveDrumStyle,
) {
  const startIdx = Math.floor(startSec * sampleRate);
  const len = Math.max(128, Math.floor(durSec * sampleRate));
  const lp = new SimpleOnePole();
  const svf = new ResonantSVF();
  let ph = 0;
  for (let n = 0; n < len; n++) {
    const t = n / sampleRate;
    ph = (ph + freq / sampleRate) % 1;
    const attack = Math.min(1, t / 0.006);
    const decay = Math.exp(-t * (drumStyle === "swing" ? 5.2 : drumStyle === "disco" ? 4.1 : 3.2));
    const release = n > len - 400 ? (len - n) / 400 : 1;
    let filtered = 0;
    if (drumStyle === "chiptune") {
      const tri = (Math.abs(((ph * 4) % 4) - 2) - 1) * 0.96;
      filtered = lp.processLowpass(tri, 0.52);
    } else if (drumStyle === "disco") {
      // Parcels / Scenic Moog-Fender hybrid disco bass: tight sub + snappy filter envelope growl
      const saw = (2 * ph - 1) * 0.46 + Math.sin(2 * Math.PI * ph) * 0.58;
      const cutoff = 210 + 980 * Math.exp(-t * 14);
      filtered = Math.tanh(svf.processLowpass(saw, cutoff, 0.36, sampleRate) * 1.35);
    } else if (drumStyle === "psych") {
      // Tame Impala mid-forward fuzzy Rickenbacker / octave-guitar singing bass!
      const drive =
        Math.sin(2 * Math.PI * ph) * 0.52 +
        (2 * ph - 1) * 0.38 +
        Math.sin(4 * Math.PI * ph) * 0.28 +
        Math.sin(6 * Math.PI * ph) * 0.16;
      const fuzzed = Math.tanh(drive * 2.2) * 0.82;
      filtered = svf.processLowpass(fuzzed, 920 + 680 * Math.exp(-t * 9), 0.28, sampleRate);
    } else if (drumStyle === "funk") {
      const raw =
        Math.sin(2 * Math.PI * ph) * 0.56 +
        (2 * ph - 1) * 0.34 +
        Math.sin(6 * Math.PI * ph) * 0.24 * Math.exp(-t * 22);
      filtered = lp.processLowpass(raw, 0.32 + 0.38 * Math.exp(-t * 14));
    } else {
      const raw =
        Math.sin(2 * Math.PI * ph) * 0.72 + Math.sin(4 * Math.PI * ph) * 0.22 + (2 * ph - 1) * 0.16;
      filtered = lp.processLowpass(raw, 0.22 + 0.24 * Math.exp(-t * 16));
    }
    const s = filtered * attack * decay * release * amp;
    addStereoSample(left, right, startIdx + n, s, 0);
  }
}

/** Renders crisp Nile Rodgers / Parcels rhythm electric guitar strum (open bright chop or muted chicka!). */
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
    const delayLen = Math.max(8, Math.round(sampleRate / f));
    const ring = new Float32Array(delayLen);
    for (let k = 0; k < delayLen; k++) {
      ring[k] =
        (rng() * 2 - 1) * (muted ? 0.92 : 0.72) + Math.sin((2 * Math.PI * k) / delayLen) * 0.25;
    }
    const hp = new SimpleOnePole();
    const toneLp = new SimpleOnePole();
    let ptr = 0;
    let prev = 0;
    const pan = -0.45 + (sIdx / Math.max(1, freqs.length - 1)) * 0.9;
    for (let n = 0; n < len; n++) {
      const t = n / sampleRate;
      const cur = ring[ptr] ?? 0;
      const next = (cur * 0.58 + prev * 0.42) * (muted ? 0.91 : 0.994);
      prev = cur;
      ring[ptr] = next;
      ptr = (ptr + 1) % delayLen;
      // 135Hz gentle HPF (keeps warm guitar body!) + 4.8kHz warm vintage Strat pickup rolloff (zero tinny fizz!)
      const warmBody = toneLp.processLowpass(hp.processHighpass(cur, 0.018), 0.48);
      const env = Math.min(1, t / 0.002) * Math.exp(-t * (muted ? 38 : 6.8));
      addStereoSample(left, right, start + n, warmBody * env * perString * 1.12, pan);
    }
  }
}

/** Renders warm harmonic chord stab, lush Juno-106 stereo pad, Scenic shimmering arp, or 30Hz NES Pulse-2 arp! */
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
  sidechainPump = false,
) {
  const startIdx = Math.floor(startSec * sampleRate);
  const len = Math.max(128, Math.floor(durSec * sampleRate));

  // Classic NES 2A03 trick: rapid 30Hz 12.5% pulse arpeggio cycling through chord tones!
  if (instrument === "chiptune" && freqs.length > 0) {
    let ph = 0;
    const arpStepSamples = Math.max(256, Math.floor(sampleRate / 28));
    for (let n = 0; n < len; n++) {
      const t = n / sampleRate;
      const chordIdx = Math.floor(n / arpStepSamples) % freqs.length;
      const f = freqs[chordIdx] ?? 261.63;
      ph = (ph + f / sampleRate) % 1;
      const pulse = ph < 0.125 ? 0.55 : -0.55;
      const env =
        Math.min(1, t / 0.005) * Math.exp(-t * 0.85) * (n > len - 320 ? (len - n) / 320 : 1);
      addStereoSample(left, right, startIdx + n, pulse * env * amp * 0.52, -0.22);
    }
    return;
  }

  // Scenic "Mesmerised" / Balearic nu-disco shimmering 16th-note stereo chord arpeggiator + soft pad bed!
  if (instrument === "arp" && freqs.length > 0) {
    const stepSec = beatSec / 4;
    const pattern = [...freqs, (freqs[0] ?? 261.63) * 2, ...freqs.slice(1).reverse()];
    const totalSteps = Math.max(1, Math.floor(durSec / stepSec));
    for (let s = 0; s < totalSteps; s++) {
      const noteFreq = pattern[s % pattern.length] ?? 261.63;
      const noteStart = Math.floor((startSec + s * stepSec) * sampleRate);
      const noteLen = Math.floor(stepSec * 1.45 * sampleRate);
      const svf = new ResonantSVF();
      let ph1 = 0;
      let ph2 = 0;
      const pan = s % 2 === 0 ? -0.44 : 0.44;
      for (let n = 0; n < noteLen; n++) {
        const t = n / sampleRate;
        const absSec = startSec + s * stepSec + t;
        const beatPhase = (absSec % beatSec) / beatSec;
        const pump = sidechainPump ? 0.48 + 0.52 * (1 - Math.exp(-beatPhase * 6.5)) : 1;
        const dt1 = noteFreq / sampleRate;
        const dt2 = (noteFreq * 1.005) / sampleRate;
        ph1 = (ph1 + dt1) % 1;
        ph2 = (ph2 + dt2) % 1;
        const saw = blepSaw(ph1, dt1) * 0.5 + blepSaw(ph2, dt2) * 0.5;
        const cut = 480 + 2200 * Math.exp(-t * 11);
        const filtered = svf.processLowpass(saw, cut, 0.36, sampleRate);
        const env =
          Math.min(1, t / 0.004) *
          Math.exp(-t * 6.8) *
          (n > noteLen - 240 ? (noteLen - n) / 240 : 1);
        addStereoSample(left, right, noteStart + n, filtered * env * pump * amp * 0.68, pan);
      }
    }
  }

  const perNoteAmp =
    (amp * (instrument === "arp" ? 0.55 : 1)) / Math.max(1, Math.sqrt(freqs.length));
  const isPad =
    instrument === "rhodes" ||
    instrument === "wurlitzer" ||
    instrument === "organ" ||
    instrument === "synth" ||
    instrument === "pad" ||
    instrument === "arp";

  freqs.forEach((freq, idx) => {
    const pan = -0.58 + (idx / Math.max(1, freqs.length - 1)) * 1.16;
    const lp = new SimpleOnePole();
    const svf = new ResonantSVF();
    let ph = 0;
    let ph2 = 0;
    let ph3 = 0;
    for (let n = 0; n < len; n++) {
      const t = n / sampleRate;
      const absSec = startSec + t;
      const beatPhase = (absSec % beatSec) / beatSec;
      const pump = sidechainPump ? 0.36 + 0.64 * (1 - Math.exp(-beatPhase * 6.5)) : 1;
      ph = (ph + freq / sampleRate) % 1;
      ph2 = (ph2 + (freq * 1.0065) / sampleRate) % 1;
      ph3 = (ph3 + (freq * 0.994) / sampleRate) % 1;
      const attack = Math.min(1, t / (instrument === "pad" ? 0.14 : isPad ? 0.03 : 0.008));
      const decay = Math.exp(-t * (instrument === "pad" ? 0.42 : isPad ? 1.45 : 5.8));
      const release = n > len - 900 ? (len - n) / 900 : 1;
      let raw = 0;
      if (instrument === "pad" || instrument === "arp") {
        // Lush wide Juno-106 detuned stereo pad (PolyBLEP band-limited — warm & silky, zero metallic fizz)
        const dt1 = freq / sampleRate;
        const dt2 = (freq * 1.0065) / sampleRate;
        const dt3 = (freq * 0.994) / sampleRate;
        const pw = 0.5 + 0.18 * Math.sin(2 * Math.PI * 0.85 * t + idx);
        const sawStack =
          blepSaw(ph, dt1) * 0.34 + blepSaw(ph2, dt2) * 0.34 + blepPulse(ph3, dt3, pw) * 0.28;
        const sweepHz = 520 + 960 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 0.32 * t + idx * 0.4));
        raw = svf.processLowpass(sawStack, sweepHz, 0.34, sampleRate) * 1.05;
      } else if (instrument === "wurlitzer") {
        const reed =
          Math.sin(2 * Math.PI * ph) * 0.74 + Math.sin(4 * Math.PI * ph) * 0.28 * Math.exp(-t * 5);
        raw = Math.tanh(reed * 1.4) * 0.85;
      } else if (instrument === "synth") {
        raw = lp.processLowpass(
          (2 * ph - 1) * 0.5 + (2 * ph2 - 1) * 0.5,
          0.14 + 0.1 * Math.sin(2 * Math.PI * 0.8 * t),
        );
      } else if (instrument === "brass") {
        raw = lp.processLowpass((2 * ph - 1) * 0.62 + Math.sin(2 * Math.PI * ph) * 0.38, 0.24);
      } else {
        raw =
          Math.sin(2 * Math.PI * ph) * 0.78 + Math.sin(4 * Math.PI * ph) * 0.2 * Math.exp(-t * 6);
      }
      addStereoSample(
        left,
        right,
        startIdx + n,
        raw * attack * decay * release * pump * perNoteAmp,
        pan,
      );
    }
  });
}

/** Synthesizes punchy drum & kitchen percussion hits (kick, snare, rim, woodblock, hat, ride). */
function renderDrumHit(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  startSec: number,
  kind:
    | "kick"
    | "snare"
    | "psychsnare"
    | "clap"
    | "shaker"
    | "rim"
    | "woodblock"
    | "hat"
    | "openhat"
    | "ride",
  amp: number,
  pan: number,
  rng: () => number,
) {
  const startIdx = Math.floor(startSec * sampleRate);
  const durMap = {
    kick: 0.22,
    snare: 0.19,
    psychsnare: 0.27,
    clap: 0.17,
    shaker: 0.075,
    rim: 0.06,
    woodblock: 0.095,
    hat: 0.055,
    openhat: 0.2,
    ride: 0.26,
  };
  const len = Math.floor(durMap[kind] * sampleRate);
  const hp = new SimpleOnePole();
  const lp = new SimpleOnePole();
  let phase = 0;

  for (let n = 0; n < len; n++) {
    const t = n / sampleRate;
    let val = 0;
    switch (kind) {
      case "kick": {
        const f = 46 + 118 * Math.exp(-t * 34);
        phase += (2 * Math.PI * f) / sampleRate;
        const click = (rng() * 2 - 1) * Math.exp(-t * 220) * 0.18;
        val = (Math.sin(phase) * Math.exp(-t * 14) + click) * 0.92;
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
      case "psychsnare": {
        // Tame Impala crushed Ludwig psychedelic snare: fat warm 165Hz shell + saturated room bloom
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
        // Crisp 70s/French-Touch multi-burst stereo disco handclap (Parcels / Scenic)
        const burst =
          (t < 0.01 ? Math.exp(-t * 180) : 0) +
          (t >= 0.01 && t < 0.021 ? Math.exp(-(t - 0.01) * 180) : 0) +
          (t >= 0.021 && t < 0.032 ? Math.exp(-(t - 0.021) * 170) : 0) +
          (t >= 0.032 ? Math.exp(-(t - 0.032) * 24) * 0.82 : 0);
        const band = lp.processLowpass(hp.processHighpass(rng() * 2 - 1, 0.34), 0.64);
        val = band * burst * 0.78;
        break;
      }
      case "shaker": {
        // Silky nu-disco 16th shaker / tambourine pulse (band-limited so highs feel silky, never hissy)
        const noise = lp.processLowpass(hp.processHighpass(rng() * 2 - 1, 0.44), 0.56);
        const swell = Math.min(1, t / 0.016) * Math.exp(-t * 38);
        val = noise * swell * 0.24;
        break;
      }
      case "rim": {
        const tone = Math.sin(2 * Math.PI * 520 * t) * Math.exp(-t * 68) * 0.72;
        const click = hp.processHighpass(rng() * 2 - 1, 0.35) * Math.exp(-t * 95) * 0.35;
        val = tone + click;
        break;
      }
      case "woodblock": {
        // Classic bright hollow woodblock / Overcooked kitchen perc pop!
        const f1 = pan > 0 ? 840 : 690;
        const tone =
          Math.sin(2 * Math.PI * f1 * t) * Math.exp(-t * 42) +
          Math.sin(2 * Math.PI * f1 * 2.15 * t) * Math.exp(-t * 85) * 0.28;
        val = tone * 0.72;
        break;
      }
      case "hat": {
        const noise = lp.processLowpass(hp.processHighpass(rng() * 2 - 1, 0.45), 0.62);
        val = noise * Math.exp(-t * 72) * 0.36;
        break;
      }
      case "openhat": {
        const noise = lp.processLowpass(hp.processHighpass(rng() * 2 - 1, 0.42), 0.58);
        val = noise * Math.exp(-t * 15) * 0.3;
        break;
      }
      case "ride": {
        const ping = Math.sin(2 * Math.PI * 2960 * t) * Math.exp(-t * 28) * 0.22;
        const shimmer =
          lp.processLowpass(hp.processHighpass(rng() * 2 - 1, 0.52), 0.65) *
          Math.exp(-t * 14) *
          0.32;
        val = ping + shimmer;
        break;
      }
    }
    addStereoSample(left, right, startIdx + n, val * amp, pan);
  }
}

function finalizeGrooveChannel(
  buf: Float32Array,
  sampleRate: number,
  targetRms = 0.145,
  maxPeak = 0.64,
) {
  // 1. Warm analog console mastering tilt: rich low-end body + smooth 3.8kHz tamer + silky 11kHz tape ceiling
  const lowBody = new ConsoleBiquad();
  const antiTinny = new ConsoleBiquad();
  const silkLp = new ConsoleBiquad();
  lowBody.setLowShelf(135, 3.0, sampleRate);
  antiTinny.setPeaking(3800, 1.15, -3.2, sampleRate);
  silkLp.setLowPass(10800, 0.72, sampleRate);

  let sumSq = 0;
  let maxAbs = 0;
  for (let i = 0; i < buf.length; i++) {
    const warmed = silkLp.process(antiTinny.process(lowBody.process(buf[i] ?? 0)));
    buf[i] = warmed;
    sumSq += warmed * warmed;
    const a = Math.abs(warmed);
    if (a > maxAbs) maxAbs = a;
  }

  // 2. Consistent studio RMS loudness normalization (capped safely below maxPeak for clean DSP headroom!)
  const rms = Math.sqrt(sumSq / Math.max(1, buf.length));
  const rmsScale = rms > 1e-4 ? targetRms / rms : 1;
  const peakCapScale = maxAbs > 1e-4 ? maxPeak / maxAbs : 1;
  const scale = Math.min(rmsScale, peakCapScale);

  for (let i = 0; i < buf.length; i++) {
    const v = (buf[i] ?? 0) * scale;
    buf[i] =
      Math.abs(v) < 0.62 ? v : Math.sign(v) * (0.62 + 0.14 * Math.tanh((Math.abs(v) - 0.62) * 4.5));
  }

  // 3. Tiny 6ms boundary fade for clickless infinite looping
  const fade = Math.min(Math.floor(sampleRate * 0.006), Math.floor(buf.length / 8));
  for (let i = 0; i < fade; i++) {
    const g = i / fade;
    buf[i] = (buf[i] ?? 0) * g;
    const tail = buf.length - 1 - i;
    buf[tail] = (buf[tail] ?? 0) * g;
  }
}

/**
 * Compiles an OpenUI `Groove(...)` AST spec directly into a real stereo WebAudio AudioBuffer!
 * Dynamically scales from compact 4-bar loops (~8s) up to full multi-section 16–32 bar songs
 * (auto-capped at MAX_GROOVE_SEC = 60s) with natural verse/chorus lift and 8-bar turnaround fills!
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

  // Dynamically size bar count from chord progression & melody length, capped cleanly at 60s max.
  // Compute note grid density from intendedBars FIRST so capping at 60s never speeds up melody/bass!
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

  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);

  // Deterministic RNG seeded from the groove signature
  let seed = 2166136261;
  for (let i = 0; i < spec.signature.length; i++) {
    seed = Math.imul(seed ^ spec.signature.charCodeAt(i), 16777619) >>> 0;
  }
  const rng = createRng(seed);

  const swingAmount = Math.max(0, Math.min(0.48, spec.swing ?? 0));

  const resolvedChords =
    chordSymbols.length > 0
      ? Array.from({ length: bars }, (_, b) =>
          parseChordToFreqs(chordSymbols[b % chordSymbols.length] ?? "Cmaj7"),
        )
      : Array.from({ length: bars }, (_, b) =>
          parseChordToFreqs(["Cmaj7", "Am7", "Dm7", "G7"][b % 4] ?? "Cmaj7"),
        );

  // 1. Render rhythmic chord comping / Nile Rodgers guitar chops / Juno pads / Scenic stereo arps across all bars
  const usesSidechain = spec.drumStyle === "disco" || spec.drumStyle === "four-on-floor";
  for (let bar = 0; bar < bars; bar++) {
    const barStart = bar * barSec;
    const freqs = resolvedChords[bar] ?? [261.63, 329.63, 392.0];
    // Natural multi-section musical dynamics on longer 8..32 bar songs
    const sectionLift =
      bars >= 12 && bar < 4 ? 0.84 : bars >= 8 && bar >= 8 && bar < 16 ? 1.12 : 1.0;
    if (spec.instrument === "guitar") {
      // Nile Rodgers / Parcels crisp syncopated 16th-note disco-funk electric guitar strums + muted chickas!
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
          left,
          right,
          sampleRate,
          barStart + (c.step16 / 4) * beatSec,
          c.dur * beatSec,
          freqs,
          c.amp,
          c.muted,
          rng,
        );
      }
      // Subtle warm keys cushion underneath for disco/psych fullness
      renderChordStab(
        left,
        right,
        sampleRate,
        barStart,
        3.85 * beatSec,
        freqs,
        0.13 * sectionLift,
        "wurlitzer",
        beatSec,
        usesSidechain,
      );
    } else if (spec.instrument === "pad" || spec.instrument === "arp") {
      // Full-bar lush Juno-106 stereo swell or Scenic "Mesmerised" 16th bouncing stereo arp with sidechain breath!
      renderChordStab(
        left,
        right,
        sampleRate,
        barStart,
        3.92 * beatSec,
        freqs,
        0.3 * sectionLift,
        spec.instrument,
        beatSec,
        usesSidechain,
      );
    } else if (spec.drumStyle === "swing") {
      // Bouncy Overcooked / upbeat jazz comping on 1, 2-and, 4!
      const hits = [
        { beat: 0, dur: 0.72, amp: 0.24 * sectionLift },
        { beat: 1.5 + swingAmount * 0.35, dur: 0.55, amp: 0.19 * sectionLift },
        { beat: 3.0, dur: 0.65, amp: 0.21 * sectionLift },
      ];
      for (const h of hits) {
        renderChordStab(
          left,
          right,
          sampleRate,
          barStart + h.beat * beatSec,
          h.dur * beatSec,
          freqs,
          h.amp,
          spec.instrument,
          beatSec,
          false,
        );
      }
    } else if (spec.drumStyle === "bossa") {
      const hits = [
        { beat: 0, dur: 0.9, amp: 0.24 * sectionLift },
        { beat: 1.5, dur: 0.8, amp: 0.2 * sectionLift },
        { beat: 3.0, dur: 0.85, amp: 0.22 * sectionLift },
      ];
      for (const h of hits) {
        renderChordStab(
          left,
          right,
          sampleRate,
          barStart + h.beat * beatSec,
          h.dur * beatSec,
          freqs,
          h.amp,
          spec.instrument,
          beatSec,
          false,
        );
      }
    } else if (
      spec.drumStyle === "funk" ||
      spec.drumStyle === "disco" ||
      spec.drumStyle === "four-on-floor"
    ) {
      const hits = [
        { beat: 0, dur: 0.78, amp: 0.23 * sectionLift },
        { beat: 1.5, dur: 0.52, amp: 0.19 * sectionLift },
        { beat: 2.5, dur: 0.72, amp: 0.21 * sectionLift },
      ];
      for (const h of hits) {
        renderChordStab(
          left,
          right,
          sampleRate,
          barStart + h.beat * beatSec,
          h.dur * beatSec,
          freqs,
          h.amp,
          spec.instrument,
          beatSec,
          usesSidechain,
        );
      }
    } else {
      // Warm sustained pad / piano arpeggiated chord bed across bar
      renderChordStab(
        left,
        right,
        sampleRate,
        barStart,
        3.85 * beatSec,
        freqs,
        0.27 * sectionLift,
        spec.instrument,
        beatSec,
        false,
      );
    }
  }

  // 2. Render Lead Melody across ALL bars (locked to intended grid density — never double-times on 60s cap!)
  const melStepCount = bars * melStepsPerBar;
  const melStepSec = barSec / melStepsPerBar;
  for (let s = 0; s < melStepCount; s++) {
    const tok = melodyTokens[s % Math.max(1, melodyTokens.length)] ?? ".";
    const hz = parseNoteToHz(tok);
    if (!hz) continue;
    const isOffbeat = s % 2 === 1;
    const swingOffset = isOffbeat ? melStepSec * swingAmount * 0.45 : 0;
    const startSec = s * melStepSec + swingOffset;

    // Extend duration cleanly across trailing "~" sustain tokens
    let span = 1;
    while (s + span < melStepCount) {
      const nextTok = melodyTokens[(s + span) % melodyTokens.length];
      if (nextTok === "~") span += 1;
      else break;
    }
    const durSec = Math.min(
      durationSec - startSec,
      span * melStepSec * (spec.instrument === "marimba" ? 1.18 : 1.06),
    );
    const barIdx = Math.floor(s / melStepsPerBar);
    const lift = bars >= 8 && barIdx >= 8 && barIdx < 16 ? 1.08 : 1.0;
    const accent = (s % 4 === 0 ? 0.62 : s % 2 === 0 ? 0.54 : 0.47) * lift;
    const pan = Math.sin(s * 0.7) * 0.22;
    renderLeadNote(
      left,
      right,
      sampleRate,
      startSec,
      durSec,
      hz,
      accent,
      pan,
      spec.instrument,
      rng,
    );
  }

  // 3. Render Bassline across ALL bars (locked to intended grid density)
  const bassStepCount = bars * bassStepsPerBar;
  const bassStepSec = barSec / bassStepsPerBar;
  for (let s = 0; s < bassStepCount; s++) {
    const tok = bassTokens[s % Math.max(1, bassTokens.length)] ?? ".";
    const hz = parseNoteToHz(tok);
    if (!hz) continue;
    const swingOffset = s % 2 === 1 ? bassStepSec * swingAmount * 0.4 : 0;
    const startSec = s * bassStepSec + swingOffset;
    const durSec = Math.min(
      durationSec - startSec,
      bassStepSec * (bassStepsPerBar <= 2 ? 0.96 : 1.35),
    );
    renderBassNote(left, right, sampleRate, startSec, durSec, hz, 0.62, spec.drumStyle);
  }

  // 4. Render Drum & Percussion Groove across all bars (with 8-bar section lifts & turnaround fills!)
  if (spec.drumStyle !== "none") {
    const sixteenth = beatSec / 4;
    const totalSixteenths = bars * 16;
    for (let step = 0; step < totalSixteenths; step++) {
      const barIdx = Math.floor(step / 16);
      const inBar = step % 16;
      const isSwungEighth = step % 4 === 2;
      const swingShift = isSwungEighth ? (beatSec / 2) * swingAmount * 0.42 : 0;
      const t = step * sixteenth + swingShift;
      // Subtle intro restraint on multi-section songs (bars 0..3) + dynamic chorus energy + 8-bar turnaround fills
      const dyn =
        bars >= 12 && barIdx < 4 ? 0.78 : bars >= 8 && barIdx >= 8 && barIdx < 16 ? 1.06 : 1.0;
      const isTurnaroundFill = bars >= 8 && barIdx % 8 === 7 && inBar >= 12;
      const hit = (kind: Parameters<typeof renderDrumHit>[4], amp: number, pan: number) =>
        renderDrumHit(left, right, sampleRate, t, kind, amp * dyn, pan, rng);

      if (isTurnaroundFill) {
        const hitKind = spec.drumStyle === "psych" ? "psychsnare" : "snare";
        hit(hitKind, 0.36 + (inBar - 12) * 0.1, (inBar - 13.5) * 0.14);
        if (inBar === 12 || inBar === 14) {
          hit("kick", 0.56, 0);
        }
        continue;
      }

      switch (spec.drumStyle) {
        case "swing": {
          // Overcooked-style bouncy jazz/kitchen groove: kick + crisp brush snare + swing ride + playful woodblock!
          if (inBar === 0 || inBar === 8 || inBar === 14) {
            hit("kick", inBar === 14 ? 0.44 : 0.62, 0);
          }
          if (inBar === 4 || inBar === 12) {
            hit("snare", 0.5, -0.08);
          }
          if (
            inBar === 0 ||
            inBar === 4 ||
            inBar === 6 ||
            inBar === 8 ||
            inBar === 12 ||
            inBar === 14
          ) {
            hit("ride", inBar % 4 === 0 ? 0.32 : 0.22, 0.28);
          }
          // Playful kitchen woodblock syncopation!
          if (inBar === 2 || inBar === 10 || (step >= 48 && inBar === 15)) {
            hit("woodblock", 0.34, inBar === 2 ? -0.35 : 0.35);
          }
          break;
        }
        case "four-on-floor": {
          if (inBar % 4 === 0) {
            hit("kick", 0.72, 0);
          }
          if (inBar === 4 || inBar === 12) {
            hit("snare", 0.54, 0.05);
          }
          if (inBar % 4 === 2) {
            hit("openhat", 0.34, 0.22);
          } else if (inBar % 2 === 1) {
            hit("hat", 0.18, -0.2);
          }
          break;
        }
        case "disco": {
          // Parcels / Scenic "Mesmerised" / French-Touch crisp 4-on-floor + layered handclap + offbeat openhat + 16th shaker!
          if (inBar % 4 === 0) {
            hit("kick", 0.74, 0);
          }
          if (inBar === 4 || inBar === 12) {
            hit("snare", 0.48, -0.05);
            hit("clap", 0.52, 0.12);
          }
          if (inBar % 4 === 2) {
            hit("openhat", 0.38, 0.26);
          } else if (inBar % 2 === 0) {
            hit("hat", 0.24, 0.22);
          }
          hit("shaker", inBar % 2 === 0 ? 0.2 : 0.13, -0.32);
          break;
        }
        case "psych": {
          // Tame Impala crushed Ludwig psych-rock/synth breakbeat: heavy punchy kick + fat saturated snare + wash ride!
          if (inBar === 0 || inBar === 7 || inBar === 10 || (step >= 48 && inBar === 14)) {
            hit("kick", inBar === 0 ? 0.76 : 0.62, 0);
          }
          if (inBar === 4 || inBar === 12) {
            hit("psychsnare", 0.74, -0.04);
          } else if (inBar === 9 || inBar === 15) {
            hit("psychsnare", 0.26, -0.08);
          }
          if (inBar % 2 === 0) {
            hit(inBar % 8 === 0 ? "ride" : "openhat", inBar % 4 === 0 ? 0.3 : 0.2, 0.24);
          }
          break;
        }
        case "boom-bap": {
          if (inBar === 0 || inBar === 7 || inBar === 10) {
            hit("kick", inBar === 0 ? 0.72 : 0.56, 0);
          }
          if (inBar === 4 || inBar === 12) {
            hit("snare", 0.6, -0.05);
          }
          if (inBar % 2 === 0) {
            hit("hat", inBar % 4 === 0 ? 0.32 : 0.22, 0.2);
          }
          break;
        }
        case "bossa": {
          if (inBar === 0 || inBar === 6 || inBar === 8 || inBar === 14) {
            hit("kick", 0.56, 0);
          }
          if (inBar === 0 || inBar === 3 || inBar === 6 || inBar === 10 || inBar === 12) {
            hit("rim", 0.44, -0.25);
          }
          if (inBar % 2 === 0) {
            hit("hat", 0.18, 0.3);
          }
          break;
        }
        case "chiptune": {
          if (inBar === 0 || inBar === 6 || inBar === 8 || inBar === 14) {
            hit("kick", 0.64, 0);
          }
          if (inBar === 4 || inBar === 12) {
            hit("snare", 0.52, 0);
          }
          if (inBar % 2 === 0) {
            hit("hat", 0.24, inBar % 4 === 0 ? -0.2 : 0.2);
          }
          break;
        }
        case "funk": {
          if (inBar === 0 || inBar === 6 || inBar === 10) {
            hit("kick", 0.68, 0);
          }
          if (inBar === 4 || inBar === 12) {
            hit("snare", 0.58, -0.06);
          } else if (inBar === 7 || inBar === 15) {
            hit("snare", 0.22, -0.1);
          }
          if (inBar % 2 === 0) {
            hit("hat", inBar % 4 === 0 ? 0.3 : 0.18, 0.24);
          }
          if (inBar === 2 || inBar === 14) {
            hit("woodblock", 0.26, 0.32);
          }
          break;
        }
      }
    }
  }

  finalizeGrooveChannel(left, sampleRate, 0.145, 0.64);
  finalizeGrooveChannel(right, sampleRate, 0.145, 0.64);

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
