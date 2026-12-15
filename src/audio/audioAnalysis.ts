import { clamp } from "./graphCompiler";

export const STANDBY_BANDS = 64;
const STANDBY_MIN_HZ = 35;
const STANDBY_MAX_HZ = 16000;

let cachedHannLen = 0;
let cachedHann: Float32Array | null = null;

function getHannWindow(winLen: number): Float32Array {
  if (cachedHann && cachedHannLen === winLen) return cachedHann;
  const hann = new Float32Array(winLen);
  const denom = Math.max(1, winLen - 1);
  for (let i = 0; i < winLen; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / denom));
  }
  cachedHannLen = winLen;
  cachedHann = hann;
  return hann;
}

export function computeWaveformPeaksFromChannels(
  ch0: Float32Array,
  ch1: Float32Array,
  bars = 128,
): number[] {
  const len = ch0.length;
  const step = Math.max(1, Math.floor(len / bars));
  const energies: number[] = new Array(bars);
  let maxEnergy = 0.001;
  // Cap per-bar sample stride so 53s+ tracks scan in <1ms instead of touching 2.5M floats
  const stride = Math.max(2, Math.floor(step / 512));

  for (let b = 0; b < bars; b++) {
    const start = b * step;
    const end = Math.min(len, start + step);
    let sumSq = 0;
    let peak = 0;
    let count = 0;
    for (let i = start; i < end; i += stride) {
      const a = ch0[i] as number;
      const c = ch1[i] as number;
      const v = ((a < 0 ? -a : a) + (c < 0 ? -c : c)) * 0.5;
      sumSq += v * v;
      if (v > peak) peak = v;
      count += 1;
    }
    const energy = Math.sqrt(sumSq / Math.max(1, count)) * 0.8 + peak * 0.2;
    energies[b] = energy;
    if (energy > maxEnergy) maxEnergy = energy;
  }
  const invMax = 1 / maxEnergy;
  return energies.map((e) => Math.max(0.08, Math.min(1, (e * invMax) ** 0.92)));
}

/** Computes a real 64-band log-spaced spectral snapshot (35Hz–16kHz) directly from PCM samples. */
export function computeStandbySpectrumFromChannel(
  ch: Float32Array,
  sampleRate: number,
): Float32Array<ArrayBuffer> {
  const out = new Float32Array(new ArrayBuffer(STANDBY_BANDS * 4));
  out.fill(-72);
  if (ch.length < 512) return out;

  const winLen = Math.min(2048, ch.length);
  const winCount = Math.min(5, Math.max(1, Math.floor(ch.length / winLen)));
  const logMin = Math.log10(STANDBY_MIN_HZ);
  const logMax = Math.log10(STANDBY_MAX_HZ);
  const hann = getHannWindow(winLen);

  // Pre-window the 5 segments once instead of multiplying by hann[i] 64 times per sample!
  const windows: Float32Array[] = new Array(winCount);
  for (let w = 0; w < winCount; w++) {
    const start = Math.floor(((w + 0.5) / winCount) * (ch.length - winLen));
    const seg = new Float32Array(winLen);
    for (let i = 0; i < winLen; i++) {
      seg[i] = (ch[start + i] as number) * (hann[i] as number);
    }
    windows[w] = seg;
  }

  const invNorm = 1 / (winLen * 0.25);
  for (let b = 0; b < STANDBY_BANDS; b++) {
    const freq = 10 ** (logMin + (b / (STANDBY_BANDS - 1)) * (logMax - logMin));
    const omega = (2 * Math.PI * freq) / sampleRate;
    const coeff = 2 * Math.cos(omega);
    let maxMag = 1e-6;

    for (let w = 0; w < winCount; w++) {
      const seg = windows[w] as Float32Array;
      let q1 = 0;
      let q2 = 0;
      for (let i = 0; i < winLen; i++) {
        const q0 = coeff * q1 - q2 + (seg[i] as number);
        q2 = q1;
        q1 = q0;
      }
      const power = q1 * q1 + q2 * q2 - q1 * q2 * coeff;
      const mag = Math.sqrt(Math.max(0, power)) * invNorm;
      if (mag > maxMag) maxMag = mag;
    }

    const tilt = 2.5 * Math.log2(Math.max(50, freq) / 220);
    out[b] = clamp(20 * Math.log10(maxMag) + 8 + tilt, -70, -10);
  }
  return out;
}
