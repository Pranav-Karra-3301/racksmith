export type DemoClipId = "podcast-mic" | "bedroom-acoustic" | "raw-synth-arp";

export interface DemoClipMeta {
  id: DemoClipId;
  name: string;
  shortName: string;
  issueTag: string;
  description: string;
  recommendedPrompt: string;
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
      "Real spoken podcast host recorded on a rough desk mic with 60Hz AC mains hum, boxy 180Hz room resonance, and harsh 6.5kHz sibilance.",
    recommendedPrompt: "Clean for podcast",
    durationSec: 11.15,
    audioUrl: "/audio/podcast-mic-raw.wav",
    highlightFreqs: [
      { hz: 60, label: "60Hz HUM", severity: "warn" },
      { hz: 180, label: "180Hz MUD", severity: "warn" },
      { hz: 6500, label: "6.5kHz ESS", severity: "info" },
    ],
  },
  {
    id: "bedroom-acoustic",
    name: "Bedroom Acoustic — Thin & Brittle",
    shortName: "Bedroom Acoustic",
    issueTag: "THIN BODY · 3.4kHz BRITTLE",
    description:
      "Strummed acoustic chord progression lacking low-end chest warmth with piercing metallic 3.4kHz string brittleness.",
    recommendedPrompt: "Warm analog studio",
    durationSec: 8.0,
    highlightFreqs: [
      { hz: 180, label: "THIN BODY", severity: "info" },
      { hz: 3400, label: "3.4kHz BRITTLE", severity: "warn" },
    ],
  },
  {
    id: "raw-synth-arp",
    name: "Raw Synth Arp — Harsh & Piercing",
    shortName: "Raw Synth Arp",
    issueTag: "4.8kHz BITE · DYNAMIC PEAKS",
    description:
      "Punchy D-minor analog arpeggio with spiky transient highs — ideal for mid-loop AM radio, helmet, or canyon echo rewiring.",
    recommendedPrompt: "Warm analog studio",
    durationSec: 8.0,
    highlightFreqs: [
      { hz: 1350, label: "1.35kHz AM", severity: "info" },
      { hz: 4800, label: "4.8kHz BITE", severity: "warn" },
    ],
  },
];

/** Deterministic PRNG (Mulberry32) so synthesized buffers are identical across runs */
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

/** Simple 2nd-order resonant biquad filter (RBJ) for offline synthesis */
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

  setBandpass(freq: number, q: number, sampleRate: number) {
    const w0 = (2 * Math.PI * Math.min(freq, sampleRate * 0.45)) / sampleRate;
    const alpha = Math.sin(w0) / (2 * q);
    const cosw0 = Math.cos(w0);
    const a0 = 1 + alpha;
    this.b0 = alpha / a0;
    this.b1 = 0;
    this.b2 = -alpha / a0;
    this.a1 = (-2 * cosw0) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  setPeaking(freq: number, q: number, gainDb: number, sampleRate: number) {
    const a = Math.pow(10, gainDb / 40);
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
    this.b0 = ((1 + cosw0) / 2) / a0;
    this.b1 = -(1 + cosw0) / a0;
    this.b2 = ((1 + cosw0) / 2) / a0;
    this.a1 = (-2 * cosw0) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  process(x: number): number {
    const y =
      this.b0 * x +
      this.b1 * this.x1 +
      this.b2 * this.x2 -
      this.a1 * this.y1 -
      this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

/** Apply tiny seamless loop crossfade at ends + soft peak normalization */
function finalizeLoopChannel(samples: Float32Array, sampleRate: number, targetPeak = 0.82): void {
  const fadeLen = Math.min(Math.floor(sampleRate * 0.025), Math.floor(samples.length / 8));
  for (let i = 0; i < fadeLen; i++) {
    const g = i / fadeLen;
    samples[i] *= g;
    samples[samples.length - 1 - i] *= g;
  }

  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
  }
  if (peak > 1e-5) {
    const scale = targetPeak / peak;
    for (let i = 0; i < samples.length; i++) {
      samples[i] *= scale;
    }
  }
}

/**
 * 1. Podcast Mic (Hum + Mud + Full-Spectrum Vocal Air & Sibilance up to 14kHz)
 * Warm human vowel-formant speech cadence polluted with prominent 60Hz AC mains hum,
 * 180Hz boxy desk resonance, natural breath/air shimmer up to 13kHz, and harsh 6.5kHz sibilance.
 */
function renderPodcastMic(sampleRate: number, durationSec: number): [Float32Array, Float32Array] {
  const total = Math.floor(sampleRate * durationSec);
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  const rng = createRng(104729);

  // Spoken phrase syllables: [startSec, durSec, basePitchHz, f1, f2, f3, sibilantTail, emphasis]
  // Varied cadence, breath pauses & syllable stress so RMS waveform has natural speech contour
  const syllables: Array<[number, number, number, number, number, number, boolean, number]> = [
    [0.12, 0.34, 128, 520, 1450, 2650, true, 0.95],
    [0.52, 0.22, 142, 410, 1950, 2850, true, 0.62],
    [0.80, 0.48, 134, 680, 1180, 2550, false, 1.18],
    [1.36, 0.26, 122, 480, 1650, 2700, true, 0.72],
    [1.70, 0.44, 116, 560, 1320, 2580, false, 0.92],
    // Natural breath pause (~0.45s)
    [2.58, 0.32, 138, 460, 1820, 2800, true, 0.84],
    [2.96, 0.42, 148, 640, 1220, 2600, false, 1.22],
    [3.44, 0.22, 136, 390, 2050, 2900, true, 0.56],
    [3.74, 0.46, 124, 540, 1400, 2620, false, 0.96],
    // Short clause pause (~0.32s)
    [4.52, 0.28, 132, 580, 1350, 2590, true, 0.78],
    [4.86, 0.24, 145, 430, 1900, 2820, true, 0.64],
    [5.18, 0.52, 140, 690, 1160, 2540, false, 1.25],
    [5.78, 0.28, 126, 490, 1700, 2720, true, 0.70],
    [6.14, 0.34, 120, 530, 1380, 2600, false, 0.88],
    [6.64, 0.48, 112, 620, 1210, 2520, true, 1.06],
    [7.22, 0.42, 108, 490, 1480, 2610, true, 0.68],
  ];

  const f1Filter = new OfflineBiquad();
  const f2Filter = new OfflineBiquad();
  const f3Filter = new OfflineBiquad();
  const f4Filter = new OfflineBiquad();
  const mudFilter = new OfflineBiquad();
  const sibFilter = new OfflineBiquad();
  const airFilter = new OfflineBiquad();
  const roomAirFilter = new OfflineBiquad();

  mudFilter.setPeaking(180, 2.2, 11.5, sampleRate);
  f4Filter.setBandpass(3800, 3.8, sampleRate);
  sibFilter.setBandpass(6500, 3.6, sampleRate);
  airFilter.setBandpass(9800, 1.4, sampleRate);
  roomAirFilter.setHighpass(3200, 0.7, sampleRate);

  let phase = 0;
  let activeIdx = -1;

  for (let i = 0; i < total; i++) {
    const t = i / sampleRate;

    let sylIdx = -1;
    let sylEnv = 0;
    let pitch = 125;
    let sibEnv = 0;
    let consonantAttack = 0;

    for (let s = 0; s < syllables.length; s++) {
      const [start, dur, basePitch, , , , hasSib, emphasis] = syllables[s];
      if (t >= start && t <= start + dur + 0.09) {
        sylIdx = s;
        const local = t - start;
        if (local <= dur) {
          const norm = local / dur;
          const attack = Math.min(1, local / 0.025);
          const release = Math.min(1, (dur - local) / 0.05);
          sylEnv =
            Math.max(0, attack * release * (0.86 + 0.14 * Math.sin(norm * Math.PI))) * emphasis;
          pitch = basePitch * (1 + 0.06 * Math.sin(norm * Math.PI) - 0.07 * norm);
          // Natural consonant plosive/fricative burst at syllable onset
          if (local < 0.045) {
            consonantAttack = Math.sin((local / 0.045) * Math.PI) * emphasis;
          }
        }
        if (hasSib && local >= dur - 0.065 && local <= dur + 0.08) {
          const sibLocal = (local - (dur - 0.065)) / 0.145;
          sibEnv = Math.sin(Math.max(0, Math.min(1, sibLocal)) * Math.PI) * emphasis;
        }
        break;
      }
    }

    if (sylIdx !== -1 && sylIdx !== activeIdx) {
      activeIdx = sylIdx;
      const [, , , f1, f2, f3] = syllables[sylIdx];
      f1Filter.setBandpass(f1, 4.2, sampleRate);
      f2Filter.setBandpass(f2, 5.5, sampleRate);
      f3Filter.setBandpass(f3, 6.2, sampleRate);
    }

    // Glottal pulse wave with richer natural upper harmonics
    phase += (pitch / sampleRate) * (1 + 0.004 * Math.sin(2 * Math.PI * 5.2 * t));
    if (phase >= 1) phase -= 1;
    const glottal =
      phase < 0.36
        ? Math.sin((Math.PI * phase) / 0.36)
        : phase < 0.48
          ? Math.cos(((phase - 0.36) / 0.12) * (Math.PI / 2)) * 0.45
          : -0.10;
    const white = rng() * 2 - 1;
    const breath = white * 0.11;
    const excite = (glottal + breath) * sylEnv;

    const voice =
      f1Filter.process(excite) * 2.5 +
      f2Filter.process(excite) * 2.0 +
      f3Filter.process(excite) * 1.6 +
      f4Filter.process(excite + white * consonantAttack * 0.32) * 1.5;

    // Harsh 6.5 kHz sibilant burst + realistic vocal upper air (4k–14kHz)
    const sibNoise = sibFilter.process(white * (sibEnv * 0.95 + sylEnv * 0.16)) * 2.4;
    const vocalAir = airFilter.process(white * (sylEnv * 0.34 + consonantAttack * 0.45 + 0.035)) * 1.1;
    const micAir = roomAirFilter.process(white) * (0.025 + sylEnv * 0.055);

    // Prominent 60Hz AC mains hum + 120Hz/180Hz harmonics + subtle desk rumble
    const hum60 =
      0.24 * Math.sin(2 * Math.PI * 60 * t) +
      0.105 * Math.sin(2 * Math.PI * 120 * t + 0.4) +
      0.065 * Math.sin(2 * Math.PI * 180 * t + 1.1) +
      0.042 * Math.sin(2 * Math.PI * 46 * t);

    // Boxy desk room resonance via 180 Hz peaking bump
    const rawVoice = mudFilter.process(voice) + sibNoise + vocalAir + micAir;
    const sample = rawVoice * 0.72 + hum60;

    left[i] = sample;
    right[i] = sample * 0.96 + hum60 * 0.06 + sibNoise * 0.09 - micAir * 0.25;
  }

  finalizeLoopChannel(left, sampleRate, 0.84);
  finalizeLoopChannel(right, sampleRate, 0.84);
  return [left, right];
}

/**
 * 2. Bedroom Acoustic (Thin & Brittle — Full-Spectrum Pick & String Air up to 14kHz)
 * Karplus-Strong plucked acoustic guitar progression (Cmaj9 → Am9 → Fmaj7 → G6)
 * with realistic pick transient air (5–13kHz), thinned lows, and brittle 3.4kHz harshness.
 */
function renderBedroomAcoustic(sampleRate: number, durationSec: number): [Float32Array, Float32Array] {
  const total = Math.floor(sampleRate * durationSec);
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  const rng = createRng(88421);

  // Human strummed phrasing with syncopated upstrokes, gentle fingerpicked accents & velocity dynamics
  const chords: Array<{ start: number; amp: number; strumStep: number; freqs: number[] }> = [
    { start: 0.04, amp: 0.24, strumStep: 0.024, freqs: [130.81, 196.0, 246.94, 293.66, 329.63, 392.0] },
    { start: 0.72, amp: 0.13, strumStep: 0.016, freqs: [329.63, 293.66, 246.94] },
    { start: 1.18, amp: 0.19, strumStep: 0.020, freqs: [130.81, 246.94, 293.66, 329.63, 493.88] },
    { start: 1.68, amp: 0.12, strumStep: 0.015, freqs: [392.0, 329.63, 293.66] },
    { start: 2.02, amp: 0.27, strumStep: 0.022, freqs: [110.0, 164.81, 220.0, 246.94, 329.63, 392.0] },
    { start: 2.84, amp: 0.15, strumStep: 0.018, freqs: [246.94, 329.63, 440.0] },
    { start: 3.32, amp: 0.21, strumStep: 0.021, freqs: [110.0, 220.0, 246.94, 329.63, 440.0] },
    { start: 4.00, amp: 0.29, strumStep: 0.025, freqs: [87.31, 174.61, 220.0, 261.63, 329.63, 440.0] },
    { start: 4.66, amp: 0.14, strumStep: 0.014, freqs: [440.0, 329.63, 261.63] },
    { start: 5.12, amp: 0.22, strumStep: 0.019, freqs: [174.61, 220.0, 261.63, 329.63, 523.25] },
    { start: 5.74, amp: 0.16, strumStep: 0.015, freqs: [329.63, 261.63, 220.0] },
    { start: 6.04, amp: 0.25, strumStep: 0.023, freqs: [98.0, 196.0, 246.94, 293.66, 329.63, 392.0] },
    { start: 6.90, amp: 0.18, strumStep: 0.019, freqs: [196.0, 246.94, 293.66, 329.63, 493.88] },
  ];

  const addPluck = (startSec: number, freq: number, amp: number, pan: number) => {
    const startIdx = Math.floor(startSec * sampleRate);
    const delayLen = Math.max(8, Math.round(sampleRate / freq));
    const ring = new Float32Array(delayLen);
    for (let k = 0; k < delayLen; k++) {
      ring[k] = (rng() * 2 - 1) * 0.85 + Math.sin((2 * Math.PI * k) / delayLen) * 0.15;
    }
    const pluckDur = Math.min(total - startIdx, Math.floor(sampleRate * 1.95));
    let ptr = 0;
    let prev = 0;
    const damp = 0.996;
    const lGain = amp * Math.cos((pan + 1) * (Math.PI / 4));
    const rGain = amp * Math.sin((pan + 1) * (Math.PI / 4));

    for (let n = 0; n < pluckDur; n++) {
      const curr = ring[ptr];
      // Brighter acoustic steel-string damping blend so upper harmonics sustain cleanly
      const next = (curr * 0.62 + prev * 0.38) * damp;
      prev = curr;
      ring[ptr] = next;
      ptr = (ptr + 1) % delayLen;
      const idx = startIdx + n;
      if (idx < total) {
        const env = n < 90 ? n / 90 : 1;
        // Crisp pick transient sheen + upper overtone sparkle (4–13kHz)
        const pickBurst = n < 1800 ? (rng() * 2 - 1) * Math.exp(-n / 340) * 0.18 : 0;
        const sparkle =
          Math.sin(2 * Math.PI * (freq * 11) * (n / sampleRate)) * Math.exp(-n / 8500) * 0.055;
        const val = (curr + pickBurst + sparkle) * env;
        left[idx] += val * lGain;
        right[idx] += val * rGain;
      }
    }
  };

  for (const chord of chords) {
    chord.freqs.forEach((f, idx) => {
      const strumOffset = idx * chord.strumStep;
      const pan = -0.45 + (idx / Math.max(1, chord.freqs.length - 1)) * 0.9;
      addPluck(chord.start + strumOffset, f, chord.amp, pan);
    });
  }

  // Thin out low body (<240Hz), spike brittle 3.4kHz, and preserve bright room air up to 13kHz
  const thinL = new OfflineBiquad();
  const thinR = new OfflineBiquad();
  const harshL = new OfflineBiquad();
  const harshR = new OfflineBiquad();
  const airShaper = new OfflineBiquad();
  thinL.setHighpass(245, 0.7, sampleRate);
  thinR.setHighpass(245, 0.7, sampleRate);
  harshL.setPeaking(3400, 2.4, 10.5, sampleRate);
  harshR.setPeaking(3400, 2.4, 10.5, sampleRate);
  airShaper.setHighpass(5200, 0.7, sampleRate);

  for (let i = 0; i < total; i++) {
    const t = i / sampleRate;
    const strumPulse = Math.exp(-(t % 1.0) * 5.2);
    const roomSheen = airShaper.process(rng() * 2 - 1) * (0.015 + strumPulse * 0.055);
    left[i] = harshL.process(thinL.process(left[i])) + roomSheen;
    right[i] = harshR.process(thinR.process(right[i])) + roomSheen * 0.85;
  }

  finalizeLoopChannel(left, sampleRate, 0.82);
  finalizeLoopChannel(right, sampleRate, 0.82);
  return [left, right];
}

/**
 * 3. Raw Synth Arp (Harsh & Piercing — Full-Spectrum Harmonics + Crisp Hi-Hat Shimmer up to 14kHz)
 * Punchy 120 BPM 16th-note analog saw/pulse D-minor 9 arpeggio with piercing 4.8kHz bite.
 */
function renderRawSynthArp(sampleRate: number, durationSec: number): [Float32Array, Float32Array] {
  const total = Math.floor(sampleRate * durationSec);
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  const rng = createRng(55109);

  const stepSec = 0.125; // 120 BPM 16th notes
  const pattern = [
    146.83, 220.0, 261.63, 329.63, 349.23, 329.63, 261.63, 220.0,
    174.61, 220.0, 261.63, 329.63, 392.0, 329.63, 261.63, 220.0,
    196.0, 233.08, 293.66, 349.23, 440.0, 349.23, 293.66, 233.08,
    164.81, 220.0, 277.18, 329.63, 392.0, 329.63, 277.18, 220.0,
  ];
  const bassNotes = [73.42, 87.31, 98.0, 82.41];

  const biteL = new OfflineBiquad();
  const biteR = new OfflineBiquad();
  const hatFilter = new OfflineBiquad();
  biteL.setPeaking(4800, 2.0, 9.0, sampleRate);
  biteR.setPeaking(4800, 2.0, 9.0, sampleRate);
  hatFilter.setHighpass(6800, 0.85, sampleRate);

  let arpPhase1 = 0;
  let arpPhase2 = 0;
  let bassPhase = 0;

  for (let i = 0; i < total; i++) {
    const t = i / sampleRate;
    const step = Math.floor(t / stepSec);
    const local = t - step * stepSec;
    const noteFreq = pattern[step % pattern.length];
    const barIdx = Math.floor(t / 2.0) % bassNotes.length;
    const bassFreq = bassNotes[barIdx];

    const phraseSwell = 0.62 + 0.42 * Math.sin((t / durationSec) * Math.PI * 2 - 0.6) * Math.sin((t / durationSec) * Math.PI * 2 - 0.6) + 0.18 * Math.sin(t * 1.4);
    const accent = (step % 4 === 0 ? 1.35 : step % 4 === 2 ? 0.95 : 0.62) * phraseSwell;
    const arpEnv = Math.min(1, local / 0.004) * Math.exp(-local * 13.5) * accent;

    arpPhase1 = (arpPhase1 + noteFreq / sampleRate) % 1;
    arpPhase2 = (arpPhase2 + (noteFreq * 1.004) / sampleRate) % 1;
    const saw1 = 2 * arpPhase1 - 1;
    const pulse2 = arpPhase2 < 0.35 ? 1 : -1;

    // Punchy sub-bass quarter-note pulse
    const beatLocal = t % 0.5;
    const bassEnv = Math.min(1, beatLocal / 0.008) * Math.exp(-beatLocal * 4.5);
    bassPhase = (bassPhase + bassFreq / sampleRate) % 1;
    const bass = (Math.sin(2 * Math.PI * bassPhase) * 0.7 + (2 * bassPhase - 1) * 0.3) * bassEnv * 0.42;

    // Crisp analog 16th hi-hat shimmer filling 7kHz–14kHz cleanly
    const hatAccent = step % 2 === 1 ? 0.14 : 0.06;
    const hatEnv = Math.exp(-local * 36) * hatAccent;
    const hat = hatFilter.process(rng() * 2 - 1) * hatEnv;

    const lRaw = (saw1 * 0.48 + pulse2 * 0.25) * arpEnv + bass + hat * 0.9;
    const rRaw = (pulse2 * 0.48 + saw1 * 0.25) * arpEnv + bass + hat * 1.1;

    left[i] = biteL.process(lRaw);
    right[i] = biteR.process(rRaw);
  }

  finalizeLoopChannel(left, sampleRate, 0.82);
  finalizeLoopChannel(right, sampleRate, 0.82);
  return [left, right];
}

/** Synthesizes one of the 3 built-in broken demo clips into a real WebAudio AudioBuffer. */
export function synthesizeDemoClip(
  ctx: BaseAudioContext,
  clipId: DemoClipId,
): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const durationSec = 8.0;
  let channels: [Float32Array, Float32Array];

  switch (clipId) {
    case "podcast-mic":
      channels = renderPodcastMic(sampleRate, durationSec);
      break;
    case "bedroom-acoustic":
      channels = renderBedroomAcoustic(sampleRate, durationSec);
      break;
    case "raw-synth-arp":
      channels = renderRawSynthArp(sampleRate, durationSec);
      break;
  }

  const buffer = ctx.createBuffer(2, channels[0].length, sampleRate);
  buffer.copyToChannel(channels[0] as Float32Array<ArrayBuffer>, 0);
  buffer.copyToChannel(channels[1] as Float32Array<ArrayBuffer>, 1);
  return buffer;
}
