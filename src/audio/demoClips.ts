import { synthesizeGrooveBuffer } from "./grooveSynth";

export type DemoClipId =
  | "podcast-mic"
  | "bohemian-rhapsody"
  | "billie-jean"
  | "hotel-california"
  | "copacabana"
  | "nu-disco-psych"
  | "raw-synth-arp"
  | "arcade-platformer"
  | "arcade-maze"
  | "funk-rhodes"
  | "bedroom-acoustic";

export interface DemoClipMeta {
  id: DemoClipId;
  name: string;
  shortName: string;
  issueTag: string;
  description: string;
  durationSec: number;
  audioUrl?: string;
  highlightFreqs: Array<{ hz: number; label: string; severity: "warn" | "info" }>;
}

export const DEMO_CLIPS: DemoClipMeta[] = [
  {
    id: "podcast-mic",
    name: "Podcast Mic — Hum + Mud",
    shortName: "Podcast Mic",
    issueTag: "60Hz HUM · 180Hz MUD · 6.5kHz ESS",
    description:
      "Real spoken podcast host recorded on a noisy desk mic with 60Hz AC mains hum, boxy 180Hz room mud, and harsh 6.5kHz sibilance.",
    durationSec: 11.15,
    audioUrl: "/audio/podcast-mic-raw.wav",
    highlightFreqs: [
      { hz: 60, label: "60Hz HUM", severity: "warn" },
      { hz: 180, label: "180Hz MUD", severity: "warn" },
      { hz: 6500, label: "6.5kHz ESS", severity: "info" },
    ],
  },
  {
    id: "bohemian-rhapsody",
    name: "Bohemian Rhapsody — Bb Piano Ballad",
    shortName: "Bohemian Rhapsody",
    issueTag: "72 BPM · Bb BALLAD · 53s",
    description:
      "16-bar concert grand piano ballad in Bb major with rolling intro arpeggios, Bb7/Ab & Bb/D slash bass inversions, and a rising emotional climax.",
    durationSec: 53.33,
    highlightFreqs: [
      { hz: 260, label: "72 BPM · PIANO", severity: "info" },
      { hz: 3200, label: "HAMMER SHINE", severity: "warn" },
    ],
  },
  {
    id: "billie-jean",
    name: "Billie Jean — F#m Bass & Synth Pocket",
    shortName: "Billie Jean",
    issueTag: "117 BPM · F#m FUNK · 41s",
    description:
      "20-bar 117 BPM F# minor funk pocket anchored by the iconic pumping bassline, tight kick–snare groove, and glassy G#m/F# synth string stabs.",
    durationSec: 41.03,
    highlightFreqs: [
      { hz: 92, label: "117 BPM · FUNK", severity: "info" },
      { hz: 2800, label: "SYNTH STABS", severity: "warn" },
    ],
  },
  {
    id: "hotel-california",
    name: "Hotel California — Bm Piano Arpeggio",
    shortName: "Hotel California",
    issueTag: "75 BPM · Bm BALLAD · 51s",
    description:
      "16-bar 75 BPM B minor ballad tracing the iconic Bm–F#7–A–E–G–D–Em–F#7 descending arpeggios into a soaring upper-register chorus.",
    durationSec: 51.2,
    highlightFreqs: [
      { hz: 247, label: "75 BPM · BALLAD", severity: "info" },
      { hz: 3600, label: "ARPEGGIO AIR", severity: "warn" },
    ],
  },
  {
    id: "copacabana",
    name: "Copacabana — Gm Latin-Disco Brass",
    shortName: "Copacabana",
    issueTag: "116 BPM · Gm DISCO · 41s",
    description:
      "20-bar 116 BPM Latin-disco brass showcase opening with the chromatic Gm9–Gbm9–Fm9 shuttle, octave disco bass, and Am7b5–D7b9 jazz turnaround.",
    durationSec: 41.38,
    highlightFreqs: [
      { hz: 196, label: "116 BPM · BRASS", severity: "info" },
      { hz: 2400, label: "LATIN BRASS", severity: "warn" },
    ],
  },
  {
    id: "nu-disco-psych",
    name: "Sunlit Nu-Disco — Psych Synth & Guitar",
    shortName: "Sunlit Nu-Disco",
    issueTag: "117 BPM · NU-DISCO",
    description:
      "Dreamy 117 BPM Balearic nu-disco & indie-psych groove with Juno stereo pads, shimmering 16th arps, Nile Rodgers guitar chops, and French-touch disco drums.",
    durationSec: 8.21,
    highlightFreqs: [
      { hz: 220, label: "WARM PAD", severity: "info" },
      { hz: 3600, label: "GUITAR SHINE", severity: "warn" },
    ],
  },
  {
    id: "raw-synth-arp",
    name: "Raw Synth Arp — Harsh & Piercing",
    shortName: "Raw Synth Arp",
    issueTag: "4.8kHz BITE · DYNAMIC PEAKS",
    description:
      "Punchy D-minor analog arpeggio with spiky transient highs — great for live phaser, chorus, reverb, or AM radio patching.",
    durationSec: 8.0,
    highlightFreqs: [
      { hz: 1350, label: "1.35kHz AM", severity: "info" },
      { hz: 4800, label: "4.8kHz BITE", severity: "warn" },
    ],
  },
  {
    id: "arcade-platformer",
    name: "8-Bit Platformer — NES Overworld",
    shortName: "8-Bit Platformer",
    issueTag: "152 BPM · NES 2A03",
    description:
      "Bouncy 8-bit NES pulse-wave overworld anthem with 25%/50% duty lead, rapid 30Hz chord arpeggios, staccato triangle bass, and LFSR noise percussion.",
    durationSec: 6.32,
    highlightFreqs: [
      { hz: 1400, label: "PULSE LEAD", severity: "info" },
      { hz: 5200, label: "8-BIT EDGE", severity: "warn" },
    ],
  },
  {
    id: "arcade-maze",
    name: "Retro Maze Chase — Arcade Synth",
    shortName: "Retro Maze Chase",
    issueTag: "136 BPM · ARCADE",
    description:
      "Quirky 1980s arcade maze chase theme with rapid octave-jump square-wave hooks, chromatic turnaround, waka-blip synth accents, and bouncy bass.",
    durationSec: 7.06,
    highlightFreqs: [
      { hz: 980, label: "ARCADE LEAD", severity: "info" },
      { hz: 4200, label: "SYNTH CHIRP", severity: "warn" },
    ],
  },
  {
    id: "funk-rhodes",
    name: "Funk Clav & Rhodes — E-Dorian Groove",
    shortName: "Funk Rhodes",
    issueTag: "116 BPM · FUNK",
    description:
      "Warm 1970s Rhodes tines, snappy Clavinet syncopation, slap-funk bass, and crisp drums — built to shine through chorus, reverb, tape, or AM radio.",
    durationSec: 8.28,
    highlightFreqs: [
      { hz: 240, label: "FUNK BODY", severity: "info" },
      { hz: 3200, label: "CLAV BITE", severity: "warn" },
    ],
  },
  {
    id: "bedroom-acoustic",
    name: "Bedroom Acoustic — Thin & Brittle",
    shortName: "Bedroom Acoustic",
    issueTag: "THIN BODY · 3.4kHz BRITTLE",
    description:
      "Strummed acoustic guitar lacking low-end chest warmth with metallic 3.4kHz string brittleness.",
    durationSec: 8.0,
    highlightFreqs: [
      { hz: 180, label: "THIN BODY", severity: "info" },
      { hz: 3400, label: "3.4kHz BRITTLE", severity: "warn" },
    ],
  },
];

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

function mixPan(left: Float32Array, right: Float32Array, idx: number, s: number, pan: number) {
  if (idx < 0 || idx >= left.length) return;
  const p = Math.max(-1, Math.min(1, pan));
  left[idx] = (left[idx] ?? 0) + s * Math.cos((p + 1) * (Math.PI / 4));
  right[idx] = (right[idx] ?? 0) + s * Math.sin((p + 1) * (Math.PI / 4));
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
  const len = Math.max(64, Math.floor(durSec * sr));
  const hz = midiToHz(midi);
  let ph = 0;
  let lp = 0;
  for (let n = 0; n < len; n++) {
    const t = n / sr;
    ph = (ph + hz / sr) % 1;
    const d = t < 0.03 ? Math.min(0.5, duty * 1.4) : duty;
    const sq = ph < d ? 1 : -1;
    lp += 0.42 * (sq - lp);
    const env = Math.min(1, t / 0.003) * Math.exp(-t * 2.2) * (n > len - 180 ? (len - n) / 180 : 1);
    mixPan(left, right, start + n, lp * env * amp, pan);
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
  const len = Math.max(64, Math.floor(durSec * sr));
  const hz = midiToHz(midi);
  let ph = 0;
  for (let n = 0; n < len; n++) {
    ph = (ph + hz / sr) % 1;
    const tri = Math.abs(((ph * 4) % 4) - 2) - 1;
    const gate = n < 40 ? n / 40 : n > len - 140 ? (len - n) / 140 : 1;
    mixPan(left, right, start + n, tri * gate * amp, 0);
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
  const len = Math.floor((kind === "kick" ? 0.11 : kind === "snare" ? 0.1 : 0.04) * sr);
  let ph = 0;
  let hold = 0;
  for (let n = 0; n < len; n++) {
    const t = n / sr;
    let s = 0;
    if (kind === "kick") {
      const f = 52 + 195 * Math.exp(-t * 48);
      ph += (2 * Math.PI * f) / sr;
      s = Math.sin(ph) * Math.exp(-t * 22);
    } else if (kind === "blip") {
      // Iconic retro arcade pitch-chirp accent
      const f = 420 + 680 * (n / len);
      ph = (ph + f / sr) % 1;
      s = (ph < 0.35 ? 0.8 : -0.8) * Math.exp(-t * 16);
    } else {
      // Quantized LFSR-style 8-bit metallic noise
      const step = kind === "snare" ? 7 : 3;
      if (n % step === 0) hold = rng() > 0.5 ? 1 : -1;
      s = hold * Math.exp(-t * (kind === "snare" ? 28 : 85));
    }
    mixPan(left, right, start + n, s * amp, kind === "hat" ? 0.25 : 0);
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
    for (let n = 0; n < barLen; n++) {
      const midi = chord[Math.floor(n / arpTick) % chord.length] ?? 60;
      ph = (ph + midiToHz(midi) / sampleRate) % 1;
      const sq = ph < 0.125 ? 0.1 : -0.1;
      mixPan(left, right, startIdx + n, sq, -0.35);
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
      for (let n = 0; n < len; n++) {
        const t = n / sampleRate;
        const bark = Math.sin(
          2 * Math.PI * f * t + Math.sin(4 * Math.PI * f * t) * 0.8 * Math.exp(-t * 14),
        );
        const tine = Math.sin(2 * Math.PI * f * 7 * t) * Math.exp(-t * 22) * 0.16;
        const env = Math.min(1, t / 0.005) * Math.exp(-t * (s % 8 === 0 ? 2.4 : 5.5));
        mixPan(left, right, start + n, (bark + tine) * env * 0.16, pan);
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
    for (let n = 0; n < len; n++) {
      const t = n / sampleRate;
      ph = (ph + f / sampleRate) % 1;
      const pulse = (ph < 0.2 ? 0.7 : -0.7) + (2 * ph - 1) * 0.35;
      const env = Math.min(1, t / 0.003) * Math.exp(-t * 9.5);
      mixPan(left, right, start + n, pulse * env * 0.24, 0.28);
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
      for (let n = 0; n < len; n++) {
        const t = n / sampleRate;
        ph = (ph + f / sampleRate) % 1;
        const body = Math.sin(2 * Math.PI * ph) * 0.65 + (2 * ph - 1) * 0.25 * Math.exp(-t * 10);
        const env = Math.min(1, t / 0.004) * Math.exp(-t * 4.8);
        mixPan(left, right, start + n, body * env * 0.42, -0.05);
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
      for (let n = 0; n < len && start + n < total; n++) {
        const cur = buf[ptr] ?? 0;
        const next = (cur * 0.56 + prev * 0.44) * 0.995;
        prev = cur;
        buf[ptr] = next;
        ptr = (ptr + 1) % delayLen;
        const sample = cur * 0.22 * (n < 60 ? n / 60 : 1);
        mixPan(left, right, start + n, sample, pan);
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
function renderNuDiscoPsych(ctx: BaseAudioContext): AudioBuffer {
  // Layer 1: Shimmering stereo arp + Juno pad + French-touch sidechain disco drums + driving octave bass
  const arpLayer = synthesizeGrooveBuffer(ctx, {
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
  const guitarLayer = synthesizeGrooveBuffer(ctx, {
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

  const len = Math.min(arpLayer.length, guitarLayer.length);
  const left = new Float32Array(len);
  const right = new Float32Array(len);
  const aL = arpLayer.getChannelData(0);
  const aR = arpLayer.getChannelData(1);
  const gL = guitarLayer.getChannelData(0);
  const gR = guitarLayer.getChannelData(1);
  for (let i = 0; i < len; i++) {
    left[i] = (aL[i] ?? 0) * 0.78 + (gL[i] ?? 0) * 0.34;
    right[i] = (aR[i] ?? 0) * 0.78 + (gR[i] ?? 0) * 0.34;
  }
  finalizeLoopChannel(left, ctx.sampleRate);
  finalizeLoopChannel(right, ctx.sampleRate);
  const out = ctx.createBuffer(2, len, ctx.sampleRate);
  out.getChannelData(0).set(left);
  out.getChannelData(1).set(right);
  return out;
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

function renderBohemianRhapsody(ctx: BaseAudioContext): AudioBuffer {
  const introMel =
    "F4,Bb4,D5,Bb4,F4,Bb4,D5,F5,G4,Bb4,D5,Bb4,G4,Bb4,D5,~,G4,C5,Eb5,C5,G4,C5,Eb5,G5,A4,C5,F5,C5,A4,C5,Eb5,C5";
  const verseMel =
    "D5,~,F5,D5,Bb4,~,D5,F5,G5,~,F5,D5,Bb4,~,D5,~,G5,~,Eb5,C5,Eb5,G5,F5,Eb5,F5,~,C5,A4,C5,Eb5,D5,C5";
  const liftMel =
    "D5,F5,Bb5,~,Ab5,G5,F5,D5,Ab5,~,F5,D5,Bb4,D5,F5,Ab5,G5,~,Eb5,Bb4,Eb5,G5,Bb5,G5,F5,~,D5,Bb4,D5,F5,G5,F5";
  const resolveMel =
    "Eb5,~,C5,G4,C5,Eb5,G5,Eb5,F5,~,Db5,Ab4,Db5,F5,Ab5,F5,A5,~,G5,F5,Eb5,D5,C5,A4,Bb4,~,D5,F5,Bb5,~,~,.";
  const bass = [
    "Bb2,F2,Bb2,A2,G2,D2,G2,Bb2,C2,G2,C3,G2,F2,C2,F2,A2",
    "Bb2,F2,Bb2,A2,G2,D2,G2,Bb2,C2,G2,C3,Eb2,F2,C2,F2,A2",
    "Bb2,F2,Bb2,F2,Ab2,F2,Ab2,F2,Eb2,Bb2,Eb3,Bb2,D2,F2,Bb2,F2",
    "C2,G2,C3,G2,Db2,Ab2,Db3,Ab2,F2,C3,F2,Eb2,Bb2,F2,Bb1,~",
  ].join(",");

  return synthesizeGrooveBuffer(ctx, {
    signature: "demo:bohemian-rhapsody:v1",
    title: "Bohemian Rhapsody — Bb Piano Ballad",
    bpm: 72,
    instrument: "piano",
    drumStyle: "none",
    melody: `${introMel},${verseMel},${liftMel},${resolveMel}`,
    bass,
    chords: "Bb,Gm,Cm,F,Bb,Gm,Cm,F,Bb7,Bb7/Ab,Eb,Bb/D,Cm,Db,F7,Bb",
    swing: 0.03,
  });
}

function renderBillieJean(ctx: BaseAudioContext): AudioBuffer {
  const fSharpBass = "F#2,C#3,B2,C#3,E3,C#3,B2,C#3";
  const bBass = "B2,F#3,E3,F#3,A3,F#3,E3,F#3";
  const dBass = "D2,.,D2,A2,D3,A2,F#2,A2";
  const cSharpBass = "C#2,.,C#2,G#2,C#3,G#2,B2,G#2";
  const bass = [
    fSharpBass,
    fSharpBass,
    fSharpBass,
    fSharpBass,
    fSharpBass,
    fSharpBass,
    fSharpBass,
    fSharpBass,
    bBass,
    bBass,
    fSharpBass,
    fSharpBass,
    dBass,
    dBass,
    fSharpBass,
    cSharpBass,
    fSharpBass,
    fSharpBass,
    fSharpBass,
    fSharpBass,
  ].join(",");

  const melody = [
    "C#5,~,.,D#5,~,.,.,.,A4,~,.,B4,~,.,.,.,C#5,~,.,D#5,~,.,.,.,A4,~,.,B4,~,.,.,.",
    "C#5,~,.,D#5,~,.,F#5,.,E5,~,.,D#5,~,.,B4,.,C#5,~,.,D#5,~,.,A5,.,G#5,~,.,F#5,~,.,.,.",
    "D5,~,.,F#5,~,.,E5,.,D5,~,.,B4,~,.,.,.,C#5,~,.,D#5,~,.,F#5,.,E5,~,.,D#5,~,.,B4,.",
    "F#5,~,.,A5,~,.,F#5,.,D5,~,.,F#5,E5,D5,.,C#5,~,.,F#5,~,.,E5,.,G#5,~,.,F#5,E5,C#5,.",
    "C#5,~,.,D#5,~,.,F#5,.,A5,~,.,G#5,~,.,F#5,.,C#5,~,.,D#5,~,.,F#5,.,E5,~,.,C#5,~,.,.,.",
  ].join(",");

  return synthesizeGrooveBuffer(ctx, {
    signature: "demo:billie-jean:v1",
    title: "Billie Jean — F#m Bass & Synth Pocket",
    bpm: 117,
    instrument: "synth",
    drumStyle: "funk",
    melody,
    bass,
    chords:
      "F#m,G#m/F#,F#m7,G#m/F#,F#m,G#m/F#,F#m7,G#m/F#,Bm7,Bm7,F#m,G#m/F#,D,D,F#m,C#7,F#m,G#m/F#,F#m7,G#m/F#",
    swing: 0.02,
  });
}

function renderHotelCalifornia(ctx: BaseAudioContext): AudioBuffer {
  const introArp =
    "F#4,B4,D5,F#5,D5,B4,F#4,B4,F#4,A#4,C#5,F#5,C#5,A#4,F#4,A#4,E4,A4,C#5,E5,C#5,A4,E4,A4,E4,G#4,B4,E5,B4,G#4,E4,G#4,D4,G4,B4,D5,B4,G4,D4,G4,D4,F#4,A4,D5,A4,F#4,D4,F#4,E4,G4,B4,E5,B4,G4,E4,G4,F#4,A#4,C#5,F#5,E5,D5,C#5,A#4";
  const chorusLine =
    "F#5,~,D5,B4,D5,F#5,E5,D5,C#5,~,A#4,F#4,A#4,C#5,D5,C#5,E5,~,C#5,A4,C#5,E5,D5,C#5,B4,~,G#4,E4,G#4,B4,C#5,B4,D5,~,B4,G4,B4,D5,C#5,B4,A4,~,F#4,D4,F#4,A4,B4,A4,G4,B4,E5,~,G5,F#5,E5,D5,C#5,~,A#4,C#5,F#5,~,D5,B4";
  const bassHalf =
    "B2,.,F#2,B2,F#2,.,C#3,A#2,A2,.,E2,A2,E2,.,B2,G#2,G2,.,D2,G2,D2,.,A2,F#2,E2,.,B2,G2,F#2,.,C#3,A#2";

  return synthesizeGrooveBuffer(ctx, {
    signature: "demo:hotel-california:v1",
    title: "Hotel California — Bm Piano Arpeggio",
    bpm: 75,
    instrument: "piano",
    drumStyle: "none",
    melody: `${introArp},${chorusLine}`,
    bass: `${bassHalf},${bassHalf}`,
    chords: "Bm,F#7,A,E,G,D,Em,F#7,Bm,F#7,A,E,G,D,Em,F#7",
    swing: 0.03,
  });
}

function renderCopacabana(ctx: BaseAudioContext): AudioBuffer {
  const vampBass = "G2,D2,G3,Gb2,Gb2,Db2,Gb3,F2,F2,C2,F3,Gb2,Gb2,Db2,E2,Gb2";
  const verseBass =
    "C2,G2,C3,G2,F2,C2,F3,C2,Bb1,F2,Bb2,F2,Eb2,Bb2,Eb3,Bb2,A1,Eb2,A2,Eb2,D2,A2,D3,C2,G2,D2,G3,F2,D2,A2,D3,F#2";
  const melody = [
    "D5,.,F5,G5,.,D5,.,Bb4,Db5,.,E5,Gb5,.,Db5,.,A4,C5,.,Eb5,F5,.,C5,.,Ab4,Db5,.,E5,Gb5,.,E5,.,Db5",
    "D5,.,F5,A5,.,G5,.,F5,Db5,.,E5,Ab5,.,Gb5,.,E5,C5,.,Eb5,G5,.,F5,.,Eb5,Db5,.,Gb5,Ab5,.,Gb5,.,E5",
    "G5,~,Eb5,C5,Eb5,G5,Bb5,G5,A5,~,G5,F5,D5,C5,A4,.,F5,~,D5,Bb4,D5,F5,A5,F5,G5,~,F5,Eb5,C5,Bb4,G4,.",
    "G5,~,Eb5,C5,Eb5,G5,A5,G5,F#5,~,Eb5,D5,C5,A4,F#4,.,G4,Bb4,D5,G5,A5,G5,F5,D5,Eb5,~,D5,C5,A4,D5,F#5,A5",
    "D5,.,F5,G5,.,Bb5,.,G5,Db5,.,E5,Gb5,.,A5,.,Gb5,C5,.,Eb5,F5,.,Ab5,.,F5,Db5,.,E5,Gb5,.,A5,.,G5",
  ].join(",");

  return synthesizeGrooveBuffer(ctx, {
    signature: "demo:copacabana:v1",
    title: "Copacabana — Gm Latin-Disco Brass",
    bpm: 116,
    instrument: "brass",
    drumStyle: "disco",
    melody,
    bass: `${vampBass},${vampBass},${verseBass},${vampBass}`,
    chords:
      "Gm9,Gbm9,Fm9,Gbm9,Gm9,Gbm9,Fm9,Gbm9,Cm9,F13,Bbmaj7,Ebmaj7,Am7b5,D7b9,Gm9,D7b9,Gm9,Gbm9,Fm9,Gbm9",
    swing: 0.06,
  });
}

export function synthesizeDemoClip(ctx: BaseAudioContext, clipId: DemoClipId): AudioBuffer {
  if (clipId === "bohemian-rhapsody") return renderBohemianRhapsody(ctx);
  if (clipId === "billie-jean") return renderBillieJean(ctx);
  if (clipId === "hotel-california") return renderHotelCalifornia(ctx);
  if (clipId === "copacabana") return renderCopacabana(ctx);
  if (clipId === "nu-disco-psych") {
    return renderNuDiscoPsych(ctx);
  }
  const meta = DEMO_CLIPS.find((c) => c.id === clipId) ?? DEMO_CLIPS[0];
  const duration = meta?.durationSec ?? 8.0;
  const sr = ctx.sampleRate;
  const [left, right] =
    clipId === "raw-synth-arp"
      ? renderRawSynthArp(sr, duration)
      : clipId === "arcade-platformer"
        ? renderArcadePlatformer(sr, duration)
        : clipId === "arcade-maze"
          ? renderArcadeMaze(sr, duration)
          : clipId === "funk-rhodes"
            ? renderFunkRhodes(sr, duration)
            : clipId === "bedroom-acoustic"
              ? renderBedroomAcoustic(sr, duration)
              : renderPodcastPlaceholder(sr, duration);

  const buffer = ctx.createBuffer(2, left.length, sr);
  buffer.getChannelData(0).set(left);
  buffer.getChannelData(1).set(right);
  return buffer;
}
