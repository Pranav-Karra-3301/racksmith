import { DEMO_CLIPS, type DemoClipId } from "./demoCatalog";
import { synthesizeGrooveChannels } from "./grooveSynth";
import { songDemoSpec } from "./songCatalog";

export { DEMO_CLIPS, type DemoClipId, type DemoClipMeta } from "./demoCatalog";

function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class OfflineBiquad {
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;

  setPeaking(freq: number, q: number, gainDb: number, sampleRate: number) {
    const a = 10 ** (gainDb / 40);
    const w0 = (2 * Math.PI * Math.min(freq, sampleRate * 0.45)) / sampleRate;
    const alpha = Math.sin(w0) / (2 * q);
    const cosw0 = Math.cos(w0);
    const a0 = 1 + alpha / a;
    this.b0 = (1 + alpha * a) / a0;
    this.b1 = (-2 * cosw0) / a0;
    this.b2 = (1 - alpha * a) / a0;
    this.a1 = (-2 * cosw0) / a0;
    this.a2 = (1 - alpha / a) / a0;
  }

  setHighpass(freq: number, q: number, sampleRate: number) {
    const w0 = (2 * Math.PI * Math.min(freq, sampleRate * 0.45)) / sampleRate;
    const alpha = Math.sin(w0) / (2 * q);
    const cosw0 = Math.cos(w0);
    const a0 = 1 + alpha;
    this.b0 = (1 + cosw0) / 2 / a0;
    this.b1 = -(1 + cosw0) / a0;
    this.b2 = (1 + cosw0) / 2 / a0;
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

function finalizeLoopChannel(
  samples: Float32Array,
  sampleRate: number,
  targetRms = 0.145,
  maxPeak = 0.66,
): void {
  const fadeLen = Math.min(Math.floor(sampleRate * 0.02), Math.floor(samples.length / 8));
  for (let i = 0; i < fadeLen; i++) {
    const g = i / fadeLen;
    samples[i] = (samples[i] ?? 0) * g;
    const tail = samples.length - 1 - i;
    samples[tail] = (samples[tail] ?? 0) * g;
  }
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i] ?? 0;
    sumSq += v * v;
    const a = Math.abs(v);
    if (a > peak) peak = a;
  }
  const rms = Math.sqrt(sumSq / Math.max(1, samples.length));
  if (peak > 1e-5 && rms > 1e-5) {
    const scale = Math.min(targetRms / rms, maxPeak / peak);
    for (let i = 0; i < samples.length; i++) samples[i] = (samples[i] ?? 0) * scale;
  }
}

function midiToHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

function panWeights(pan: number): [number, number] {
  const p = Math.max(-1, Math.min(1, pan));
  const a = (p + 1) * (Math.PI / 4);
  return [Math.cos(a), Math.sin(a)];
}

function addPulseNote(
  left: Float32Array,
  right: Float32Array,
  sr: number,
  startSec: number,
  durSec: number,
  midi: number,
  duty: number,
  amp: number,
  pan: number,
) {
  const start = Math.floor(startSec * sr);
  if (start >= left.length) return;
  const rawLen = Math.max(64, Math.floor(durSec * sr));
  const len = Math.min(rawLen, left.length - Math.max(0, start));
  const hz = midiToHz(midi);
  const dt = hz / sr;
  const invSr = 1 / sr;
  const decayStep = Math.exp(-2.2 * invSr);
  const [panL, panR] = panWeights(pan);
  const lScale = amp * panL;
  const rScale = amp * panR;
  const dutyAlt = Math.min(0.5, duty * 1.4);
  const altSamples = 0.03 * sr;
  const atkSamples = 0.003 * sr;
  let ph = 0;
  let lp = 0;
  let decay = 1;
  for (let n = 0; n < len; n++) {
    ph += dt;
    if (ph >= 1) ph -= 1;
    const sq = ph < (n < altSamples ? dutyAlt : duty) ? 1 : -1;
    lp += 0.42 * (sq - lp);
    const env =
      (n < atkSamples ? n / atkSamples : 1) * decay * (n > rawLen - 180 ? (rawLen - n) / 180 : 1);
    decay *= decayStep;
    const idx = start + n;
    if (idx >= 0) {
      const s = lp * env;
      left[idx] = (left[idx] ?? 0) + s * lScale;
      right[idx] = (right[idx] ?? 0) + s * rScale;
    }
  }
}

function addTriangleBass(
  left: Float32Array,
  right: Float32Array,
  sr: number,
  startSec: number,
  durSec: number,
  midi: number,
  amp: number,
) {
  const start = Math.floor(startSec * sr);
  if (start >= left.length) return;
  const rawLen = Math.max(64, Math.floor(durSec * sr));
  const len = Math.min(rawLen, left.length - Math.max(0, start));
  const dt = midiToHz(midi) / sr;
  const scale = amp * Math.SQRT1_2;
  let ph = 0;
  for (let n = 0; n < len; n++) {
    ph += dt;
    if (ph >= 1) ph -= 1;
    const tri = Math.abs(((ph * 4) % 4) - 2) - 1;
    const gate = n < 40 ? n / 40 : n > rawLen - 140 ? (rawLen - n) / 140 : 1;
    const idx = start + n;
    if (idx >= 0) {
      const s = tri * gate * scale;
      left[idx] = (left[idx] ?? 0) + s;
      right[idx] = (right[idx] ?? 0) + s;
    }
  }
}

function addNesPerc(
  left: Float32Array,
  right: Float32Array,
  sr: number,
  startSec: number,
  kind: "kick" | "snare" | "hat" | "blip",
  amp: number,
  rng: () => number,
) {
  const start = Math.floor(startSec * sr);
  if (start >= left.length) return;
  const rawLen = Math.floor((kind === "kick" ? 0.11 : kind === "snare" ? 0.1 : 0.04) * sr);
  const len = Math.min(rawLen, left.length - Math.max(0, start));
  const [panL, panR] = panWeights(kind === "hat" ? 0.25 : 0);
  const lScale = amp * panL;
  const rScale = amp * panR;
  const invSr = 1 / sr;
  let ph = 0;
  let hold = 0;
  for (let n = 0; n < len; n++) {
    const t = n * invSr;
    let s = 0;
    if (kind === "kick") {
      const f = 52 + 195 * Math.exp(-t * 48);
      ph += 2 * Math.PI * f * invSr;
      s = Math.sin(ph) * Math.exp(-t * 22);
    } else if (kind === "blip") {
      // Iconic retro arcade pitch-chirp accent
      const f = 420 + 680 * (n / rawLen);
      ph = (ph + f * invSr) % 1;
      s = (ph < 0.35 ? 0.8 : -0.8) * Math.exp(-t * 16);
    } else {
      // Quantized LFSR-style 8-bit metallic noise
      const step = kind === "snare" ? 7 : 3;
      if (n % step === 0) hold = rng() > 0.5 ? 1 : -1;
      s = hold * Math.exp(-t * (kind === "snare" ? 28 : 85));
    }
    const idx = start + n;
    if (idx >= 0) {
      left[idx] = (left[idx] ?? 0) + s * lScale;
      right[idx] = (right[idx] ?? 0) + s * rScale;
    }
  }
}

/** Tiny placeholder buffer only used for ~100ms while /audio/podcast-mic-raw.wav loads. */
function renderPodcastPlaceholder(
  sampleRate: number,
  durationSec: number,
): [Float32Array, Float32Array] {
  const total = Math.floor(sampleRate * durationSec);
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    const t = i / sampleRate;
    const hum = 0.16 * Math.sin(2 * Math.PI * 60 * t) + 0.08 * Math.sin(2 * Math.PI * 180 * t);
    left[i] = hum;
    right[i] = hum;
  }
  return [left, right];
}

/** Joyful 152 BPM NES 2A03 overworld platformer anthem (50%/25% pulse lead + 30Hz arp + triangle bass). */
function renderArcadePlatformer(
  sampleRate: number,
  durationSec: number,
): [Float32Array, Float32Array] {
  const total = Math.floor(sampleRate * durationSec);
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  const rng = createRng(198509);
  const stepSec = durationSec / 32;

  // Bouncy syncopated C-major + chromatic platformer overworld hook (32 8th-note steps, 4 bars)
  const lead: Array<number | null> = [
    76,
    76,
    null,
    76,
    null,
    72,
    76,
    null,
    79,
    null,
    null,
    null,
    67,
    null,
    null,
    null,
    72,
    null,
    null,
    67,
    null,
    null,
    64,
    null,
    null,
    69,
    null,
    71,
    null,
    70,
    69,
    null,
  ];
  // Counter-harmony pulse 2 (thirds & bright coin-jump accents)
  const harm: Array<number | null> = [
    64,
    64,
    null,
    64,
    null,
    60,
    64,
    null,
    71,
    null,
    null,
    null,
    55,
    null,
    null,
    null,
    67,
    null,
    null,
    64,
    null,
    null,
    60,
    null,
    null,
    65,
    null,
    67,
    null,
    66,
    65,
    null,
  ];
  // Punchy staccato NES triangle walking bass
  const bass: Array<number | null> = [
    50,
    50,
    null,
    50,
    null,
    50,
    50,
    null,
    55,
    null,
    null,
    null,
    43,
    null,
    null,
    null,
    48,
    null,
    55,
    null,
    52,
    null,
    48,
    null,
    53,
    null,
    55,
    null,
    54,
    53,
    55,
    null,
  ];

  for (let s = 0; s < 32; s++) {
    const t = s * stepSec;
    const m = lead[s];
    if (m != null) addPulseNote(left, right, sampleRate, t, stepSec * 0.82, m, 0.25, 0.34, 0.18);
    const h = harm[s];
    if (h != null) addPulseNote(left, right, sampleRate, t, stepSec * 0.72, h, 0.125, 0.2, -0.26);
    const b = bass[s];
    if (b != null) addTriangleBass(left, right, sampleRate, t, stepSec * 0.78, b, 0.42);

    // Classic driving 8-bit drums
    if (s % 4 === 0 || s % 8 === 6) addNesPerc(left, right, sampleRate, t, "kick", 0.36, rng);
    if (s % 4 === 2) addNesPerc(left, right, sampleRate, t, "snare", 0.25, rng);
    if (s % 2 === 1) addNesPerc(left, right, sampleRate, t, "hat", 0.13, rng);
  }

  // Rapid 30Hz broken-chord sparkle in bar 2 (steps 8..15) for unmistakable NES authenticity!
  const arpChords = [
    [67, 71, 74],
    [60, 64, 67],
    [65, 69, 72],
    [67, 71, 74],
  ];
  for (let bar = 0; bar < 4; bar++) {
    const chord = arpChords[bar] ?? [60, 64, 67];
    const startIdx = Math.floor(bar * 8 * stepSec * sampleRate);
    const barLen = Math.floor(8 * stepSec * sampleRate);
    const arpTick = Math.floor(sampleRate / 30);
    let ph = 0;
    const [arpL, arpR] = panWeights(-0.35);
    const barEnd = Math.min(barLen, left.length - startIdx);
    for (let n = 0; n < barEnd; n++) {
      const midi = chord[Math.floor(n / arpTick) % chord.length] ?? 60;
      ph = (ph + midiToHz(midi) / sampleRate) % 1;
      const sq = ph < 0.125 ? 0.1 : -0.1;
      const idx = startIdx + n;
      left[idx] = (left[idx] ?? 0) + sq * arpL;
      right[idx] = (right[idx] ?? 0) + sq * arpR;
    }
  }

  finalizeLoopChannel(left, sampleRate);
  finalizeLoopChannel(right, sampleRate);
  return [left, right];
}

/** Quirky 136 BPM 1980s arcade maze chase theme (octave-jump square hooks + chromatic bounce + retro blips). */
function renderArcadeMaze(sampleRate: number, durationSec: number): [Float32Array, Float32Array] {
  const total = Math.floor(sampleRate * durationSec);
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  const rng = createRng(198005);
  const stepSec = durationSec / 32;

  // Classic octave-jumping quirky arcade maze riff (B -> C -> B -> chromatic climb!)
  const lead: Array<number | null> = [
    59,
    71,
    66,
    63,
    71,
    66,
    63,
    null,
    60,
    72,
    67,
    64,
    72,
    67,
    64,
    null,
    59,
    71,
    66,
    63,
    71,
    66,
    63,
    null,
    63,
    64,
    65,
    66,
    67,
    68,
    71,
    null,
  ];
  const bass: Array<number | null> = [
    47,
    null,
    54,
    null,
    47,
    null,
    54,
    null,
    48,
    null,
    55,
    null,
    48,
    null,
    55,
    null,
    47,
    null,
    54,
    null,
    47,
    null,
    54,
    null,
    51,
    null,
    53,
    null,
    54,
    null,
    59,
    null,
  ];

  for (let s = 0; s < 32; s++) {
    const t = s * stepSec;
    const m = lead[s];
    if (m != null) {
      addPulseNote(
        left,
        right,
        sampleRate,
        t,
        stepSec * 0.72,
        m,
        0.5,
        0.34,
        s % 2 === 0 ? -0.15 : 0.15,
      );
      addPulseNote(
        left,
        right,
        sampleRate,
        t,
        stepSec * 0.55,
        m + 12,
        0.125,
        0.11,
        s % 2 === 0 ? 0.3 : -0.3,
      );
    }
    const b = bass[s];
    if (b != null) addTriangleBass(left, right, sampleRate, t, stepSec * 0.85, b, 0.44);

    if (s % 4 === 0) addNesPerc(left, right, sampleRate, t, "kick", 0.34, rng);
    if (s % 4 === 2) addNesPerc(left, right, sampleRate, t, "snare", 0.24, rng);
    if (s % 8 === 7) addNesPerc(left, right, sampleRate, t, "blip", 0.22, rng);
  }

  finalizeLoopChannel(left, sampleRate);
  finalizeLoopChannel(right, sampleRate);
  return [left, right];
}

/** Warm 116 BPM E-Dorian Funk Clavinet & Rhodes groove (incredible through Chorus, Reverb, Tape & AM Radio). */
function renderFunkRhodes(sampleRate: number, durationSec: number): [Float32Array, Float32Array] {
  const total = Math.floor(sampleRate * durationSec);
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  const rng = createRng(197408);
  const stepSec = durationSec / 32;

  // 4-bar E-Dorian funk progression: Em7 | A7 | Em7 | Cmaj7 -> B7
  const chords = [
    [52, 55, 59, 62],
    [57, 61, 64, 67],
    [52, 55, 59, 62],
    [48, 52, 55, 59],
  ];
  const stabSteps = [0, 3, 6, 8, 11, 14, 16, 19, 22, 24, 27, 30];
  for (const s of stabSteps) {
    const t0 = s * stepSec;
    const chord = chords[Math.floor(s / 8) % chords.length] ?? [52, 55, 59, 62];
    const start = Math.floor(t0 * sampleRate);
    const len = Math.floor(stepSec * (s % 8 === 0 ? 2.4 : 1.15) * sampleRate);
    for (let ci = 0; ci < chord.length; ci++) {
      const f = midiToHz(chord[ci] ?? 60);
      const pan = -0.35 + (ci / Math.max(1, chord.length - 1)) * 0.7;
      const [panL, panR] = panWeights(pan);
      const lScale = 0.16 * panL;
      const rScale = 0.16 * panR;
      const clampedLen = Math.min(len, left.length - start);
      const invSr = 1 / sampleRate;
      const decayStep = Math.exp(-(s % 8 === 0 ? 2.4 : 5.5) * invSr);
      const barkDecayStep = Math.exp(-14 * invSr);
      const tineDecayStep = Math.exp(-22 * invSr);
      let dEnv = 1;
      let dBark = 1;
      let dTine = 1;
      const w = 2 * Math.PI * f * invSr;
      for (let n = 0; n < clampedLen; n++) {
        const bark = Math.sin(w * n + Math.sin(2 * w * n) * 0.8 * dBark);
        const tine = Math.sin(7 * w * n) * dTine * 0.16;
        const env = (n < 0.005 * sampleRate ? n / (0.005 * sampleRate) : 1) * dEnv;
        dEnv *= decayStep;
        dBark *= barkDecayStep;
        dTine *= tineDecayStep;
        const out = (bark + tine) * env;
        const idx = start + n;
        left[idx] = (left[idx] ?? 0) + out * lScale;
        right[idx] = (right[idx] ?? 0) + out * rScale;
      }
    }
  }

  // Snappy funk clavinet melody riff
  const clav: Array<number | null> = [
    64,
    null,
    67,
    69,
    null,
    71,
    69,
    67,
    69,
    null,
    67,
    64,
    null,
    62,
    64,
    null,
    64,
    67,
    null,
    71,
    74,
    null,
    71,
    69,
    72,
    null,
    71,
    69,
    66,
    null,
    64,
    null,
  ];
  for (let s = 0; s < 32; s++) {
    const m = clav[s];
    if (m == null) continue;
    const start = Math.floor(s * stepSec * sampleRate);
    const len = Math.floor(stepSec * 0.85 * sampleRate);
    const f = midiToHz(m);
    let ph = 0;
    const [cPanL, cPanR] = panWeights(0.28);
    const cLScale = 0.24 * cPanL;
    const cRScale = 0.24 * cPanR;
    const clavLen = Math.min(len, left.length - start);
    const clavDecayStep = Math.exp(-9.5 / sampleRate);
    let cDecay = 1;
    const clavDt = f / sampleRate;
    for (let n = 0; n < clavLen; n++) {
      ph += clavDt;
      if (ph >= 1) ph -= 1;
      const pulse = (ph < 0.2 ? 0.7 : -0.7) + (2 * ph - 1) * 0.35;
      const env = (n < 0.003 * sampleRate ? n / (0.003 * sampleRate) : 1) * cDecay;
      cDecay *= clavDecayStep;
      const out = pulse * env;
      const idx = start + n;
      left[idx] = (left[idx] ?? 0) + out * cLScale;
      right[idx] = (right[idx] ?? 0) + out * cRScale;
    }
  }

  // Syncopated slap bass + tight funk kit
  const bass: Array<number | null> = [
    40,
    null,
    40,
    52,
    null,
    43,
    45,
    null,
    45,
    null,
    57,
    null,
    43,
    45,
    47,
    null,
    40,
    null,
    52,
    null,
    40,
    43,
    45,
    47,
    48,
    null,
    48,
    null,
    47,
    null,
    47,
    null,
  ];
  for (let s = 0; s < 32; s++) {
    const t0 = s * stepSec;
    const b = bass[s];
    if (b != null) {
      const start = Math.floor(t0 * sampleRate);
      const len = Math.floor(stepSec * 1.15 * sampleRate);
      const f = midiToHz(b);
      let ph = 0;
      const [bPanL, bPanR] = panWeights(-0.05);
      const bLScale = 0.42 * bPanL;
      const bRScale = 0.42 * bPanR;
      const bassLen = Math.min(len, left.length - start);
      const bassDt = f / sampleRate;
      const bDecayStep = Math.exp(-4.8 / sampleRate);
      const bSawStep = Math.exp(-10 / sampleRate);
      let bDecay = 1;
      let bSaw = 1;
      for (let n = 0; n < bassLen; n++) {
        ph += bassDt;
        if (ph >= 1) ph -= 1;
        const body = Math.sin(2 * Math.PI * ph) * 0.65 + (2 * ph - 1) * 0.25 * bSaw;
        const env = (n < 0.004 * sampleRate ? n / (0.004 * sampleRate) : 1) * bDecay;
        bDecay *= bDecayStep;
        bSaw *= bSawStep;
        const out = body * env;
        const idx = start + n;
        left[idx] = (left[idx] ?? 0) + out * bLScale;
        right[idx] = (right[idx] ?? 0) + out * bRScale;
      }
    }
    if (s % 8 === 0 || s % 8 === 3 || s % 8 === 6)
      addNesPerc(left, right, sampleRate, t0, "kick", 0.4, rng);
    if (s % 8 === 2 || s % 8 === 6) addNesPerc(left, right, sampleRate, t0, "snare", 0.22, rng);
    addNesPerc(left, right, sampleRate, t0, "hat", s % 2 === 0 ? 0.14 : 0.08, rng);
  }

  finalizeLoopChannel(left, sampleRate);
  finalizeLoopChannel(right, sampleRate);
  return [left, right];
}

function renderBedroomAcoustic(
  sampleRate: number,
  durationSec: number,
): [Float32Array, Float32Array] {
  const total = Math.floor(sampleRate * durationSec);
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  const rng = createRng(88421);

  const chords = [
    [164.81, 246.94, 329.63, 392.0, 493.88],
    [130.81, 196.0, 261.63, 329.63, 392.0],
    [196.0, 246.94, 293.66, 392.0, 587.33],
    [146.83, 220.0, 293.66, 369.99, 440.0],
  ];

  const strumTimes = [
    0.05, 0.55, 1.05, 1.4, 1.75, 2.05, 2.55, 3.05, 3.4, 3.75, 4.05, 4.55, 5.05, 5.4, 5.75, 6.05,
    6.55, 7.05, 7.4, 7.72,
  ];

  for (const t0 of strumTimes) {
    const chord = chords[Math.floor(t0 / 2.0) % chords.length] ?? chords[0] ?? [];
    for (let sIdx = 0; sIdx < chord.length; sIdx++) {
      const f = chord[sIdx];
      if (!f) continue;
      const start = Math.floor((t0 + sIdx * 0.011) * sampleRate);
      const len = Math.floor(1.4 * sampleRate);
      const delayLen = Math.max(8, Math.round(sampleRate / f));
      const buf = new Float32Array(delayLen);
      for (let k = 0; k < delayLen; k++) {
        buf[k] = (rng() * 2 - 1) * 0.6 + Math.sin((2 * Math.PI * k) / delayLen) * 0.3;
      }
      let ptr = 0;
      let prev = 0;
      const pan = -0.35 + (sIdx / Math.max(1, chord.length - 1)) * 0.7;
      const [gPanL, gPanR] = panWeights(pan);
      const gLScale = 0.22 * gPanL;
      const gRScale = 0.22 * gPanR;
      const endN = Math.min(len, total - start);
      for (let n = 0; n < endN; n++) {
        const cur = buf[ptr] ?? 0;
        const next = (cur * 0.56 + prev * 0.44) * 0.995;
        prev = cur;
        buf[ptr] = next;
        ptr += 1;
        if (ptr === delayLen) ptr = 0;
        const sample = cur * (n < 60 ? n / 60 : 1);
        const idx = start + n;
        left[idx] = (left[idx] ?? 0) + sample * gLScale;
        right[idx] = (right[idx] ?? 0) + sample * gRScale;
      }
    }
  }

  const thinL = new OfflineBiquad();
  const thinR = new OfflineBiquad();
  const britL = new OfflineBiquad();
  const britR = new OfflineBiquad();
  thinL.setHighpass(230, 0.75, sampleRate);
  thinR.setHighpass(230, 0.75, sampleRate);
  britL.setPeaking(3400, 3.0, 9.5, sampleRate);
  britR.setPeaking(3400, 3.0, 9.5, sampleRate);

  for (let i = 0; i < total; i++) {
    left[i] = britL.process(thinL.process(left[i] ?? 0));
    right[i] = britR.process(thinR.process(right[i] ?? 0));
  }

  finalizeLoopChannel(left, sampleRate);
  finalizeLoopChannel(right, sampleRate);
  return [left, right];
}

/** Dreamy 117 BPM G-Major Balearic Nu-Disco / Parcels / Scenic showcase layered cleanly from GrooveSynth! */
function renderNuDiscoPsych(
  sampleRate: number,
): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  // Layer 1: Shimmering stereo arp + Juno pad + French-touch sidechain disco drums + driving octave bass
  const [aL, aR] = synthesizeGrooveChannels(sampleRate, {
    signature: "demo:sunlit-nu-disco:arp",
    title: "Sunlit Nu-Disco Arp",
    bpm: 117,
    instrument: "arp",
    drumStyle: "disco",
    melody: "B4,~,D5,.,E5,D5,B4,.,A4,~,B4,.,G4,.,E4,.,G4,~,B4,.,D5,E5,G5,.,F#5,~,E5,.,D5,~,.,.",
    bass: "G2,.,G3,G2,E2,.,E3,E2,C2,.,C3,C2,D2,.,D3,F#2",
    chords: "Gmaj9,Em9,Cmaj9,D6",
    swing: 0.06,
  });
  // Layer 2: Crisp Nile Rodgers / Parcels rhythm electric guitar chops (no duplicate drums/bass)
  const [gL, gR] = synthesizeGrooveChannels(sampleRate, {
    signature: "demo:sunlit-nu-disco:guitar",
    title: "Sunlit Nu-Disco Guitar",
    bpm: 117,
    instrument: "guitar",
    drumStyle: "none",
    melody: ".,.,.,.,.,.,.,.,.,.,.,.,.,.,.,.",
    bass: ".,.,.,.,.,.,.,.,.,.,.,.,.,.,.,.",
    chords: "Gmaj9,Em9,Cmaj9,D6",
    swing: 0.06,
  });

  const len = Math.min(aL.length, gL.length);
  const left = new Float32Array(new ArrayBuffer(len * 4));
  const right = new Float32Array(new ArrayBuffer(len * 4));
  for (let i = 0; i < len; i++) {
    left[i] = (aL[i] ?? 0) * 0.78 + (gL[i] ?? 0) * 0.34;
    right[i] = (aR[i] ?? 0) * 0.78 + (gR[i] ?? 0) * 0.34;
  }
  finalizeLoopChannel(left, sampleRate);
  finalizeLoopChannel(right, sampleRate);
  return [left, right];
}

/** Original punchy D-minor analog synth arpeggio with spiky 4.8kHz transient highs. */
function renderRawSynthArp(sampleRate: number, durationSec: number): [Float32Array, Float32Array] {
  const total = Math.floor(sampleRate * durationSec);
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  const rng = createRng(55109);
  const pattern = [
    146.83, 220.0, 261.63, 329.63, 349.23, 329.63, 261.63, 220.0, 174.61, 220.0, 261.63, 329.63,
    392.0, 329.63, 261.63, 220.0, 196.0, 233.08, 293.66, 349.23, 440.0, 349.23, 293.66, 233.08,
    164.81, 220.0, 277.18, 329.63, 392.0, 329.63, 277.18, 220.0,
  ];
  const bassNotes = [73.42, 87.31, 98.0, 82.41];

  const biteL = new OfflineBiquad();
  const biteR = new OfflineBiquad();
  const hatFilter = new OfflineBiquad();
  biteL.setPeaking(4800, 2.0, 9.0, sampleRate);
  biteR.setPeaking(4800, 2.0, 9.0, sampleRate);
  hatFilter.setHighpass(6800, 0.85, sampleRate);

  let p1 = 0;
  let p2 = 0;
  let bp = 0;

  for (let i = 0; i < total; i++) {
    const t = i / sampleRate;
    const step = Math.floor(t / 0.125);
    const local = t - step * 0.125;
    const noteFreq = pattern[step % pattern.length] ?? 220;
    const bassFreq = bassNotes[Math.floor(t / 2.0) % bassNotes.length] ?? 73.42;

    const swell =
      0.62 + 0.42 * Math.sin((t / durationSec) * Math.PI * 2 - 0.6) ** 2 + 0.18 * Math.sin(t * 1.4);
    const accent = (step % 4 === 0 ? 1.35 : step % 4 === 2 ? 0.95 : 0.62) * swell;
    const arpEnv = Math.min(1, local / 0.004) * Math.exp(-local * 13.5) * accent;

    p1 = (p1 + noteFreq / sampleRate) % 1;
    p2 = (p2 + (noteFreq * 1.004) / sampleRate) % 1;
    const saw1 = 2 * p1 - 1;
    const pulse2 = p2 < 0.35 ? 1 : -1;

    const beatLocal = t % 0.5;
    bp = (bp + bassFreq / sampleRate) % 1;
    const bass =
      (Math.sin(2 * Math.PI * bp) * 0.7 + (2 * bp - 1) * 0.3) *
      Math.min(1, beatLocal / 0.008) *
      Math.exp(-beatLocal * 4.5) *
      0.42;
    const hat =
      hatFilter.process(rng() * 2 - 1) * Math.exp(-local * 36) * (step % 2 === 1 ? 0.14 : 0.06);

    left[i] = biteL.process((saw1 * 0.48 + pulse2 * 0.25) * arpEnv + bass + hat * 0.9);
    right[i] = biteR.process((pulse2 * 0.48 + saw1 * 0.25) * arpEnv + bass + hat * 1.1);
  }
  finalizeLoopChannel(left, sampleRate);
  finalizeLoopChannel(right, sampleRate);
  return [left, right];
}

export const DEMO_CLIP_SAMPLE_HINTS: Partial<Record<DemoClipId, readonly [string, string]>> = {
  "bohemian-rhapsody": ["piano", "none"],
  "billie-jean": ["synth", "funk"],
  "hotel-california": ["pluck", "none"],
  copacabana: ["brass", "disco"],
  "nu-disco-psych": ["guitar", "disco"],
};

/** Synthesizes any built-in demo clip into raw stereo Float32Array channels (Worker-safe, no AudioContext needed). */
export function synthesizeDemoClipChannels(
  sampleRate: number,
  clipId: DemoClipId,
): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const song = songDemoSpec(clipId);
  if (song) return synthesizeGrooveChannels(sampleRate, song);
  if (clipId === "nu-disco-psych") return renderNuDiscoPsych(sampleRate);

  const meta = DEMO_CLIPS.find((c) => c.id === clipId) ?? DEMO_CLIPS[0];
  const duration = meta?.durationSec ?? 8.0;
  const [left, right] =
    clipId === "raw-synth-arp"
      ? renderRawSynthArp(sampleRate, duration)
      : clipId === "arcade-platformer"
        ? renderArcadePlatformer(sampleRate, duration)
        : clipId === "arcade-maze"
          ? renderArcadeMaze(sampleRate, duration)
          : clipId === "funk-rhodes"
            ? renderFunkRhodes(sampleRate, duration)
            : clipId === "bedroom-acoustic"
              ? renderBedroomAcoustic(sampleRate, duration)
              : renderPodcastPlaceholder(sampleRate, duration);

  return [left as Float32Array<ArrayBuffer>, right as Float32Array<ArrayBuffer>];
}

export function synthesizeDemoClip(ctx: BaseAudioContext, clipId: DemoClipId): AudioBuffer {
  const [left, right] = synthesizeDemoClipChannels(ctx.sampleRate, clipId);
  const buffer = ctx.createBuffer(2, left.length, ctx.sampleRate);
  buffer.getChannelData(0).set(left);
  buffer.getChannelData(1).set(right);
  return buffer;
}
