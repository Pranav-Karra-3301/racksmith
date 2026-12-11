export type DemoClipId = "podcast-mic" | "bedroom-acoustic" | "raw-synth-arp";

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
  {
    id: "raw-synth-arp",
    name: "Raw Synth Arp — Harsh & Piercing",
    shortName: "Raw Synth Arp",
    issueTag: "4.8kHz BITE · DYNAMIC PEAKS",
    description:
      "Punchy D-minor analog arpeggio with spiky transient highs — great for live chorus, reverb, or AM radio patching.",
    durationSec: 8.0,
    highlightFreqs: [
      { hz: 1350, label: "1.35kHz AM", severity: "info" },
      { hz: 4800, label: "4.8kHz BITE", severity: "warn" },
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

function finalizeLoopChannel(samples: Float32Array, sampleRate: number, targetPeak = 0.82): void {
  const fadeLen = Math.min(Math.floor(sampleRate * 0.025), Math.floor(samples.length / 8));
  for (let i = 0; i < fadeLen; i++) {
    const g = i / fadeLen;
    samples[i] = (samples[i] ?? 0) * g;
    const tail = samples.length - 1 - i;
    samples[tail] = (samples[tail] ?? 0) * g;
  }
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i] ?? 0);
    if (a > peak) peak = a;
  }
  if (peak > 1e-5) {
    const scale = targetPeak / peak;
    for (let i = 0; i < samples.length; i++) samples[i] = (samples[i] ?? 0) * scale;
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

function renderBedroomAcoustic(
  sampleRate: number,
  durationSec: number,
): [Float32Array, Float32Array] {
  const total = Math.floor(sampleRate * durationSec);
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  const rng = createRng(88421);

  const chords = [
    { start: 0.04, amp: 0.24, step: 0.024, freqs: [130.81, 196.0, 246.94, 293.66, 329.63, 392.0] },
    { start: 0.72, amp: 0.13, step: 0.016, freqs: [329.63, 293.66, 246.94] },
    { start: 1.18, amp: 0.19, step: 0.02, freqs: [130.81, 246.94, 293.66, 329.63, 493.88] },
    { start: 1.68, amp: 0.12, step: 0.015, freqs: [392.0, 329.63, 293.66] },
    { start: 2.02, amp: 0.27, step: 0.022, freqs: [110.0, 164.81, 220.0, 246.94, 329.63, 392.0] },
    { start: 2.84, amp: 0.15, step: 0.018, freqs: [246.94, 329.63, 440.0] },
    { start: 3.32, amp: 0.21, step: 0.021, freqs: [110.0, 220.0, 246.94, 329.63, 440.0] },
    { start: 4.0, amp: 0.29, step: 0.025, freqs: [87.31, 174.61, 220.0, 261.63, 329.63, 440.0] },
    { start: 4.66, amp: 0.14, step: 0.014, freqs: [440.0, 329.63, 261.63] },
    { start: 5.12, amp: 0.22, step: 0.019, freqs: [174.61, 220.0, 261.63, 329.63, 523.25] },
    { start: 5.74, amp: 0.16, step: 0.015, freqs: [329.63, 261.63, 220.0] },
    { start: 6.04, amp: 0.25, step: 0.023, freqs: [98.0, 196.0, 246.94, 293.66, 329.63, 392.0] },
    { start: 6.9, amp: 0.18, step: 0.019, freqs: [196.0, 246.94, 293.66, 329.63, 493.88] },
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
    const lGain = amp * Math.cos((pan + 1) * (Math.PI / 4));
    const rGain = amp * Math.sin((pan + 1) * (Math.PI / 4));

    for (let n = 0; n < pluckDur; n++) {
      const curr = ring[ptr] ?? 0;
      const next = (curr * 0.62 + prev * 0.38) * 0.996;
      prev = curr;
      ring[ptr] = next;
      ptr = (ptr + 1) % delayLen;
      const idx = startIdx + n;
      if (idx < total) {
        const pick = n < 1800 ? (rng() * 2 - 1) * Math.exp(-n / 340) * 0.18 : 0;
        const sparkle =
          Math.sin(2 * Math.PI * freq * 11 * (n / sampleRate)) * Math.exp(-n / 8500) * 0.055;
        const val = (curr + pick + sparkle) * (n < 90 ? n / 90 : 1);
        left[idx] = (left[idx] ?? 0) + val * lGain;
        right[idx] = (right[idx] ?? 0) + val * rGain;
      }
    }
  };

  for (const chord of chords) {
    chord.freqs.forEach((f, idx) => {
      const pan = -0.45 + (idx / Math.max(1, chord.freqs.length - 1)) * 0.9;
      addPluck(chord.start + idx * chord.step, f, chord.amp, pan);
    });
  }

  const thinL = new OfflineBiquad();
  const thinR = new OfflineBiquad();
  const harshL = new OfflineBiquad();
  const harshR = new OfflineBiquad();
  const air = new OfflineBiquad();
  thinL.setHighpass(245, 0.7, sampleRate);
  thinR.setHighpass(245, 0.7, sampleRate);
  harshL.setPeaking(3400, 2.4, 10.5, sampleRate);
  harshR.setPeaking(3400, 2.4, 10.5, sampleRate);
  air.setHighpass(5200, 0.7, sampleRate);

  for (let i = 0; i < total; i++) {
    const sheen =
      air.process(rng() * 2 - 1) * (0.015 + Math.exp(-((i / sampleRate) % 1.0) * 5.2) * 0.055);
    left[i] = harshL.process(thinL.process(left[i] ?? 0)) + sheen;
    right[i] = harshR.process(thinR.process(right[i] ?? 0)) + sheen * 0.85;
  }
  finalizeLoopChannel(left, sampleRate);
  finalizeLoopChannel(right, sampleRate);
  return [left, right];
}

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

export function synthesizeDemoClip(ctx: BaseAudioContext, clipId: DemoClipId): AudioBuffer {
  const sr = ctx.sampleRate;
  const channels =
    clipId === "podcast-mic"
      ? renderPodcastPlaceholder(sr, 11.15)
      : clipId === "bedroom-acoustic"
        ? renderBedroomAcoustic(sr, 8.0)
        : renderRawSynthArp(sr, 8.0);
  const buffer = ctx.createBuffer(2, channels[0].length, sr);
  buffer.copyToChannel(channels[0] as Float32Array<ArrayBuffer>, 0);
  buffer.copyToChannel(channels[1] as Float32Array<ArrayBuffer>, 1);
  return buffer;
}
