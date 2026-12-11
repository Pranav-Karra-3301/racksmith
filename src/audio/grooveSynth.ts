export const GROOVE_INSTRUMENTS = [
  "marimba",
  "brass",
  "piano",
  "rhodes",
  "synth",
  "chiptune",
  "pluck",
  "organ",
] as const;

export type GrooveInstrument = (typeof GROOVE_INSTRUMENTS)[number];

export const GROOVE_DRUM_STYLES = [
  "swing",
  "four-on-floor",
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

/** Parses a chord symbol like "Cmaj7", "Am7", "F#m", "Bb7", "G" into voiced Hz frequencies around octave 3–4. */
export function parseChordToFreqs(symbol: string): number[] {
  const cleaned = symbol.trim();
  const match = cleaned.match(/^([A-Ga-g])([#b]?)(.*)$/);
  if (!match) return [261.63, 329.63, 392.0]; // safe C major fallback

  const letter = (match[1] ?? "C").toUpperCase();
  const accidental = match[2] ?? "";
  const quality = (match[3] ?? "").toLowerCase();

  let rootSemi = NOTE_SEMITONES[letter] ?? 0;
  if (accidental === "#") rootSemi += 1;
  if (accidental === "b") rootSemi -= 1;

  // Keep chord voicings warm in mid register (midi 52..67)
  const rootMidi = 54 + ((rootSemi + 120) % 12);
  let intervals: number[];
  if (quality.includes("dim")) {
    intervals = [0, 3, 6, 9];
  } else if (quality.includes("sus4")) {
    intervals = [0, 5, 7, 12];
  } else if (quality.includes("sus2")) {
    intervals = [0, 2, 7, 12];
  } else if (quality.includes("maj7")) {
    intervals = [0, 4, 7, 11];
  } else if (quality.includes("m7") || quality.includes("min7")) {
    intervals = [0, 3, 7, 10];
  } else if (quality.startsWith("m") && !quality.startsWith("maj")) {
    intervals = [0, 3, 7, 12];
  } else if (quality.includes("7")) {
    intervals = [0, 4, 7, 10];
  } else if (quality.includes("aug") || quality.includes("+")) {
    intervals = [0, 4, 8, 12];
  } else {
    intervals = [0, 4, 7, 12];
  }

  return intervals.map((iv) => 440 * 2 ** ((rootMidi + iv - 69) / 12));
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

  if (instrument === "pluck") {
    const delayLen = Math.max(8, Math.round(sampleRate / freq));
    const ring = new Float32Array(delayLen);
    for (let k = 0; k < delayLen; k++) {
      ring[k] = (rng() * 2 - 1) * 0.72 + Math.sin((2 * Math.PI * k) / delayLen) * 0.28;
    }
    let ptr = 0;
    let prev = 0;
    for (let n = 0; n < len; n++) {
      const curr = ring[ptr] ?? 0;
      const next = (curr * 0.56 + prev * 0.44) * 0.994;
      prev = curr;
      ring[ptr] = next;
      ptr = (ptr + 1) % delayLen;
      const env = (n < 60 ? n / 60 : 1) * Math.exp(-(n / sampleRate) * 2.4);
      addStereoSample(left, right, startIdx + n, curr * env * amp, pan);
    }
    return;
  }

  let ph1 = 0;
  let ph2 = 0;
  let ph3 = 0;

  for (let n = 0; n < len; n++) {
    const t = n / sampleRate;
    const attack = Math.min(
      1,
      t / (instrument === "brass" ? 0.022 : instrument === "organ" ? 0.012 : 0.004),
    );
    const release =
      n > len - Math.floor(sampleRate * 0.025) ? (len - n) / Math.floor(sampleRate * 0.025) : 1;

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
        // Punchy kitchen-jazz / arcade horn ensemble stab
        ph2 = (ph2 + (freq * 1.0055) / sampleRate) % 1;
        const saw = (2 * ph1 - 1) * 0.52 + (2 * ph2 - 1) * 0.48;
        const bright = 0.16 + 0.44 * Math.min(1, t / 0.045) * Math.exp(-t * 3.8);
        const shaped = lp.processLowpass(saw, bright);
        const decay = Math.exp(-t * 3.2);
        val = shaped * 1.15 * attack * decay;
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
        // Silky Fender Rhodes bell tine + warm sine body + gentle tremolo
        const decay = Math.exp(-t * 2.6);
        const tine = Math.sin(2 * Math.PI * freq * 7.0 * t) * Math.exp(-t * 19) * 0.18;
        const body =
          Math.sin(2 * Math.PI * ph1) + Math.sin(4 * Math.PI * ph1) * 0.14 * Math.exp(-t * 5);
        const trem = 0.88 + 0.12 * Math.sin(2 * Math.PI * 4.8 * t);
        val = (body + tine) * 0.82 * trem * attack * decay;
        break;
      }
      case "synth": {
        // Lush detuned analog saw/pulse synth lead with resonant pluck
        ph2 = (ph2 + (freq * 1.006) / sampleRate) % 1;
        ph3 = (ph3 + (freq * 0.5) / sampleRate) % 1;
        const raw =
          (2 * ph1 - 1) * 0.45 + (ph2 < 0.35 ? 0.32 : -0.32) + Math.sin(2 * Math.PI * ph3) * 0.25;
        const cutoffAlpha = 0.1 + 0.48 * Math.exp(-t * 7.5);
        val = lp.processLowpass(raw, cutoffAlpha) * attack * Math.exp(-t * 2.8);
        break;
      }
      case "chiptune": {
        // Authentic 25% duty NES pulse lead + slight 6Hz vibrato
        const vib = 1 + 0.005 * Math.sin(2 * Math.PI * 6.2 * t);
        ph2 = (ph2 + (freq * vib) / sampleRate) % 1;
        const sq = ph2 < 0.25 ? 0.65 : -0.65;
        const decay = Math.exp(-t * 4.0);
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
  let ph = 0;
  for (let n = 0; n < len; n++) {
    const t = n / sampleRate;
    ph = (ph + freq / sampleRate) % 1;
    const attack = Math.min(1, t / 0.006);
    const decay = Math.exp(-t * (drumStyle === "swing" ? 5.2 : 3.6));
    const release = n > len - 400 ? (len - n) / 400 : 1;
    const raw =
      drumStyle === "chiptune"
        ? (Math.abs(((ph * 4) % 4) - 2) - 1) * 0.95 // crisp NES triangle bass
        : Math.sin(2 * Math.PI * ph) * 0.72 +
          Math.sin(4 * Math.PI * ph) * 0.22 +
          (2 * ph - 1) * 0.16;
    const filtered = lp.processLowpass(raw, 0.22 + 0.24 * Math.exp(-t * 16));
    const s = filtered * attack * decay * release * amp;
    addStereoSample(left, right, startIdx + n, s, 0);
  }
}

/** Renders warm harmonic chord stab or pad backing. */
function renderChordStab(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  startSec: number,
  durSec: number,
  freqs: number[],
  amp: number,
  instrument: GrooveInstrument,
) {
  const startIdx = Math.floor(startSec * sampleRate);
  const len = Math.max(128, Math.floor(durSec * sampleRate));
  const perNoteAmp = amp / Math.max(1, Math.sqrt(freqs.length));
  const isPad = instrument === "rhodes" || instrument === "organ" || instrument === "synth";

  freqs.forEach((freq, idx) => {
    const pan = -0.42 + (idx / Math.max(1, freqs.length - 1)) * 0.84;
    const lp = new SimpleOnePole();
    let ph = 0;
    for (let n = 0; n < len; n++) {
      const t = n / sampleRate;
      ph = (ph + freq / sampleRate) % 1;
      const attack = Math.min(1, t / (isPad ? 0.025 : 0.008));
      const decay = Math.exp(-t * (isPad ? 1.8 : 6.2));
      const release = n > len - 600 ? (len - n) / 600 : 1;
      const raw =
        instrument === "brass" || instrument === "synth"
          ? lp.processLowpass((2 * ph - 1) * 0.55 + Math.sin(2 * Math.PI * ph) * 0.45, 0.18)
          : Math.sin(2 * Math.PI * ph) * 0.8 + Math.sin(4 * Math.PI * ph) * 0.18 * Math.exp(-t * 6);
      addStereoSample(left, right, startIdx + n, raw * attack * decay * release * perNoteAmp, pan);
    }
  });
}

/** Synthesizes punchy drum & kitchen percussion hits (kick, snare, rim, woodblock, hat, ride). */
function renderDrumHit(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  startSec: number,
  kind: "kick" | "snare" | "rim" | "woodblock" | "hat" | "openhat" | "ride",
  amp: number,
  pan: number,
  rng: () => number,
) {
  const startIdx = Math.floor(startSec * sampleRate);
  const durMap = {
    kick: 0.22,
    snare: 0.19,
    rim: 0.06,
    woodblock: 0.095,
    hat: 0.055,
    openhat: 0.19,
    ride: 0.24,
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
        const noise = hp.processHighpass(rng() * 2 - 1, 0.55);
        val = noise * Math.exp(-t * 72) * 0.42;
        break;
      }
      case "openhat": {
        const noise = hp.processHighpass(rng() * 2 - 1, 0.5);
        val = noise * Math.exp(-t * 15) * 0.36;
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

function finalizeGrooveChannel(buf: Float32Array, sampleRate: number, targetPeak = 0.84) {
  let maxAbs = 0;
  for (let i = 0; i < buf.length; i++) {
    const a = Math.abs(buf[i] ?? 0);
    if (a > maxAbs) maxAbs = a;
  }
  const scale = maxAbs > 0.001 ? targetPeak / maxAbs : 1;
  for (let i = 0; i < buf.length; i++) {
    const v = (buf[i] ?? 0) * scale;
    buf[i] =
      Math.abs(v) < 0.88 ? v : Math.sign(v) * (0.88 + 0.12 * Math.tanh((Math.abs(v) - 0.88) * 5));
  }
  // Tiny 6ms boundary fade for clickless infinite looping
  const fade = Math.min(Math.floor(sampleRate * 0.006), Math.floor(buf.length / 8));
  for (let i = 0; i < fade; i++) {
    const g = i / fade;
    buf[i] = (buf[i] ?? 0) * g;
    const tail = buf.length - 1 - i;
    buf[tail] = (buf[tail] ?? 0) * g;
  }
}

/**
 * Compiles an OpenUI `Groove(...)` AST spec directly into a real 4-bar stereo WebAudio AudioBuffer!
 * Runs in ~20ms in pure deterministic TypeScript so any creative music prompt ("overcooked music",
 * "lo-fi jazz beat", "8-bit boss battle") instantly produces a fresh musical loop!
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
  const bpm = Math.max(68, Math.min(180, Math.round(spec.bpm || 120)));
  const beatSec = 60 / bpm;
  const totalBeats = 16; // 4 crisp 4/4 bars
  const durationSec = totalBeats * beatSec;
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

  const bars = 4;
  const resolvedChords =
    chordSymbols.length > 0
      ? Array.from({ length: bars }, (_, b) =>
          parseChordToFreqs(chordSymbols[b % chordSymbols.length] ?? "Cmaj7"),
        )
      : [
          parseChordToFreqs("Cmaj7"),
          parseChordToFreqs("Am7"),
          parseChordToFreqs("Dm7"),
          parseChordToFreqs("G7"),
        ];

  // 1. Render rhythmic chord comping across 4 bars
  for (let bar = 0; bar < bars; bar++) {
    const barStart = bar * 4 * beatSec;
    const freqs = resolvedChords[bar] ?? [261.63, 329.63, 392.0];
    if (spec.drumStyle === "swing") {
      // Bouncy Overcooked / upbeat jazz comping on 1, 2-and, 4!
      const hits = [
        { beat: 0, dur: 0.72, amp: 0.24 },
        { beat: 1.5 + swingAmount * 0.35, dur: 0.55, amp: 0.19 },
        { beat: 3.0, dur: 0.65, amp: 0.21 },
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
        );
      }
    } else if (spec.drumStyle === "bossa") {
      const hits = [
        { beat: 0, dur: 0.9, amp: 0.24 },
        { beat: 1.5, dur: 0.8, amp: 0.2 },
        { beat: 3.0, dur: 0.85, amp: 0.22 },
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
        );
      }
    } else if (spec.drumStyle === "funk" || spec.drumStyle === "four-on-floor") {
      const hits = [
        { beat: 0, dur: 0.65, amp: 0.22 },
        { beat: 1.5, dur: 0.4, amp: 0.18 },
        { beat: 2.5, dur: 0.6, amp: 0.2 },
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
        );
      }
    } else {
      // Warm sustained pad across bar (boom-bap, chiptune, none)
      renderChordStab(
        left,
        right,
        sampleRate,
        barStart,
        3.85 * beatSec,
        freqs,
        0.26,
        spec.instrument,
      );
    }
  }

  // 2. Render Lead Melody (16 eighth-notes or 32 eighth/16th steps cleanly fitted across 4 bars)
  const melStepCount = melodyTokens.length >= 24 ? 32 : 16;
  const melStepSec = durationSec / melStepCount;
  for (let s = 0; s < melStepCount; s++) {
    const tok = melodyTokens[s % Math.max(1, melodyTokens.length)] ?? ".";
    const hz = parseNoteToHz(tok);
    if (!hz) continue;
    const isOffbeat = s % 2 === 1;
    const swingOffset = isOffbeat ? melStepSec * swingAmount * 0.45 : 0;
    const startSec = s * melStepSec + swingOffset;

    // Extend duration cleanly across trailing "~" sustain tokens or rests
    let span = 1;
    while (s + span < melStepCount) {
      const nextTok = melodyTokens[(s + span) % melodyTokens.length];
      if (nextTok === "~") span += 1;
      else break;
    }
    const durSec = Math.min(
      durationSec - startSec,
      span * melStepSec * (spec.instrument === "marimba" ? 1.18 : 1.05),
    );
    const accent = s % 4 === 0 ? 0.56 : s % 2 === 0 ? 0.48 : 0.42;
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

  // 3. Render Bassline across 16 steps (quarter/eighth grid over 4 bars)
  const bassStepCount = bassTokens.length >= 24 ? 32 : 16;
  const bassStepSec = durationSec / bassStepCount;
  for (let s = 0; s < bassStepCount; s++) {
    const tok = bassTokens[s % Math.max(1, bassTokens.length)] ?? ".";
    const hz = parseNoteToHz(tok);
    if (!hz) continue;
    const swingOffset = s % 2 === 1 ? bassStepSec * swingAmount * 0.4 : 0;
    const startSec = s * bassStepSec + swingOffset;
    const durSec = Math.min(durationSec - startSec, bassStepSec * 1.35);
    renderBassNote(left, right, sampleRate, startSec, durSec, hz, 0.52, spec.drumStyle);
  }

  // 4. Render Drum & Percussion Groove (32 eighth-note or 64 16th-note grid over 4 bars)
  if (spec.drumStyle !== "none") {
    const sixteenth = beatSec / 4;
    for (let step = 0; step < 64; step++) {
      const inBar = step % 16;
      const isSwungEighth = step % 4 === 2;
      const swingShift = isSwungEighth ? (beatSec / 2) * swingAmount * 0.42 : 0;
      const t = step * sixteenth + swingShift;

      switch (spec.drumStyle) {
        case "swing": {
          // Overcooked-style bouncy jazz/kitchen groove: kick + crisp brush snare + swing ride + playful woodblock!
          if (inBar === 0 || inBar === 8 || inBar === 14) {
            renderDrumHit(left, right, sampleRate, t, "kick", inBar === 14 ? 0.44 : 0.62, 0, rng);
          }
          if (inBar === 4 || inBar === 12) {
            renderDrumHit(left, right, sampleRate, t, "snare", 0.5, -0.08, rng);
          }
          if (
            inBar === 0 ||
            inBar === 4 ||
            inBar === 6 ||
            inBar === 8 ||
            inBar === 12 ||
            inBar === 14
          ) {
            renderDrumHit(
              left,
              right,
              sampleRate,
              t,
              "ride",
              inBar % 4 === 0 ? 0.32 : 0.22,
              0.28,
              rng,
            );
          }
          // Playful kitchen woodblock syncopation!
          if (inBar === 2 || inBar === 10 || (step >= 48 && inBar === 15)) {
            renderDrumHit(
              left,
              right,
              sampleRate,
              t,
              "woodblock",
              0.34,
              inBar === 2 ? -0.35 : 0.35,
              rng,
            );
          }
          break;
        }
        case "four-on-floor": {
          if (inBar % 4 === 0) {
            renderDrumHit(left, right, sampleRate, t, "kick", 0.72, 0, rng);
          }
          if (inBar === 4 || inBar === 12) {
            renderDrumHit(left, right, sampleRate, t, "snare", 0.54, 0.05, rng);
          }
          if (inBar % 4 === 2) {
            renderDrumHit(left, right, sampleRate, t, "openhat", 0.34, 0.22, rng);
          } else if (inBar % 2 === 1) {
            renderDrumHit(left, right, sampleRate, t, "hat", 0.18, -0.2, rng);
          }
          break;
        }
        case "boom-bap": {
          if (inBar === 0 || inBar === 7 || inBar === 10) {
            renderDrumHit(left, right, sampleRate, t, "kick", inBar === 0 ? 0.72 : 0.56, 0, rng);
          }
          if (inBar === 4 || inBar === 12) {
            renderDrumHit(left, right, sampleRate, t, "snare", 0.6, -0.05, rng);
          }
          if (inBar % 2 === 0) {
            renderDrumHit(
              left,
              right,
              sampleRate,
              t,
              "hat",
              inBar % 4 === 0 ? 0.32 : 0.22,
              0.2,
              rng,
            );
          }
          break;
        }
        case "bossa": {
          if (inBar === 0 || inBar === 6 || inBar === 8 || inBar === 14) {
            renderDrumHit(left, right, sampleRate, t, "kick", 0.56, 0, rng);
          }
          if (inBar === 0 || inBar === 3 || inBar === 6 || inBar === 10 || inBar === 12) {
            renderDrumHit(left, right, sampleRate, t, "rim", 0.44, -0.25, rng);
          }
          if (inBar % 2 === 0) {
            renderDrumHit(left, right, sampleRate, t, "hat", 0.18, 0.3, rng);
          }
          break;
        }
        case "chiptune": {
          if (inBar === 0 || inBar === 6 || inBar === 8 || inBar === 14) {
            renderDrumHit(left, right, sampleRate, t, "kick", 0.64, 0, rng);
          }
          if (inBar === 4 || inBar === 12) {
            renderDrumHit(left, right, sampleRate, t, "snare", 0.52, 0, rng);
          }
          if (inBar % 2 === 0) {
            renderDrumHit(
              left,
              right,
              sampleRate,
              t,
              "hat",
              0.24,
              inBar % 4 === 0 ? -0.2 : 0.2,
              rng,
            );
          }
          break;
        }
        case "funk": {
          if (inBar === 0 || inBar === 6 || inBar === 10) {
            renderDrumHit(left, right, sampleRate, t, "kick", 0.68, 0, rng);
          }
          if (inBar === 4 || inBar === 12) {
            renderDrumHit(left, right, sampleRate, t, "snare", 0.58, -0.06, rng);
          } else if (inBar === 7 || inBar === 15) {
            renderDrumHit(left, right, sampleRate, t, "snare", 0.22, -0.1, rng);
          }
          if (inBar % 2 === 0) {
            renderDrumHit(
              left,
              right,
              sampleRate,
              t,
              "hat",
              inBar % 4 === 0 ? 0.3 : 0.18,
              0.24,
              rng,
            );
          }
          if (inBar === 2 || inBar === 14) {
            renderDrumHit(left, right, sampleRate, t, "woodblock", 0.26, 0.32, rng);
          }
          break;
        }
      }
    }
  }

  finalizeGrooveChannel(left, sampleRate, 0.84);
  finalizeGrooveChannel(right, sampleRate, 0.84);

  const buffer = ctx.createBuffer(2, totalSamples, sampleRate);
  buffer.copyToChannel(left as Float32Array<ArrayBuffer>, 0);
  buffer.copyToChannel(right as Float32Array<ArrayBuffer>, 1);
  return buffer;
}
