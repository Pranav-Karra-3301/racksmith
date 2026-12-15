import type { DemoClipMeta } from "./demoCatalog";

import { type AudioFaultPin, DEMO_FAULT_PINS } from "./faultCatalog";

export type { AudioFaultKind, AudioFaultPin } from "./faultCatalog";

export type FaultEvaluationStatus = "resolved" | "worsened" | "unresolved";

export interface FaultEvaluation {
  status: FaultEvaluationStatus;
  transferDb: number;
  isFixed: boolean;
  isWorsened: boolean;
}

export function evaluateFaultPinStatus(
  pin: Pick<AudioFaultPin, "hz" | "fixDeltaDb" | "faultKind">,
  transferDb: number,
  rawBypass = false,
): FaultEvaluation {
  if (rawBypass) {
    return { status: "unresolved", transferDb: 0, isFixed: false, isWorsened: false };
  }
  const isBoostTarget = pin.fixDeltaDb > 0;
  const isFixed = isBoostTarget ? transferDb >= pin.fixDeltaDb : transferDb <= pin.fixDeltaDb;
  const isWorsened = isBoostTarget ? transferDb <= -1.5 : transferDb >= 1.5;
  return {
    status: isFixed ? "resolved" : isWorsened ? "worsened" : "unresolved",
    transferDb,
    isFixed,
    isWorsened,
  };
}

/** Narrow-band peak level in dBFS. Windowing keeps a nearby loud tone out of a quiet bin. */
export function measureToneDb(samples: Float32Array, sampleRate: number, targetHz: number): number {
  const n = samples.length;
  if (n < 256 || !(targetHz > 0 && targetHz < sampleRate / 2)) return -120;
  const coeff = 2 * Math.cos((2 * Math.PI * targetHz) / sampleRate);
  const windowStep = (2 * Math.PI) / (n - 1);
  let q1 = 0;
  let q2 = 0;
  for (let i = 0; i < n; i++) {
    const q0 = coeff * q1 - q2 + (samples[i] ?? 0) * (1 - Math.cos(windowStep * i));
    q2 = q1;
    q1 = q0;
  }
  const mag = (2 * Math.sqrt(Math.max(0, q1 * q1 + q2 * q2 - q1 * q2 * coeff))) / (n - 1);
  return mag > 1e-6 && Number.isFinite(mag) ? 20 * Math.log10(mag) : -120;
}

/** Scan a bounded set of windows across the recording, including the beginning and end. */
export function analyzeAudioBufferFaults(
  buffer: AudioBuffer | null,
  clipMeta: DemoClipMeta | null,
): AudioFaultPin[] {
  if (clipMeta) return DEMO_FAULT_PINS[clipMeta.id];
  if (!buffer) return [];

  const sr = buffer.sampleRate;
  const size = Math.min(buffer.length, Math.round(sr * 0.25));
  if (size < 256) return [];
  const count = Math.min(5, Math.ceil(buffer.length / size));
  const windows: Float32Array[] = [];
  for (let channel = 0; channel < Math.min(2, buffer.numberOfChannels); channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < count; i++) {
      const start = Math.round(((buffer.length - size) * i) / Math.max(1, count - 1));
      const samples = data.subarray(start, start + size);
      let power = 0;
      for (const value of samples) power += value * value;
      if (power / size > 1e-7) windows.push(samples);
    }
  }
  if (!windows.length) return [];
  // Analyze channels independently. A stereo downmix could cancel opposite-phase signals.
  const peak = (hz: number) => Math.max(...windows.map((w) => measureToneDb(w, sr, hz)));
  const pins: AudioFaultPin[] = [];

  const e50 = peak(50);
  const e60 = peak(60);
  const humFloor = Math.max(peak(42), peak(82));
  if (e60 >= e50 && e60 > -42 && e60 - humFloor > 4.5) {
    pins.push({
      id: "fault-hum-60",
      hz: 60,
      label: "60Hz HUM",
      shortLabel: "60Hz HUM",
      severity: "warn",
      faultKind: "hum",
      patchPrompt: "Add surgical 60Hz hum notch filter to eliminate detected mains hum",
      fixDeltaDb: -6,
    });
  } else if (e50 > -42 && e50 - humFloor > 4.5) {
    pins.push({
      id: "fault-hum-50",
      hz: 50,
      label: "50Hz HUM",
      shortLabel: "50Hz HUM",
      severity: "warn",
      faultKind: "hum",
      patchPrompt: "Add surgical 50Hz hum notch filter to eliminate detected 50Hz mains hum",
      fixDeltaDb: -6,
    });
  }

  const e180 = peak(180);
  if (e180 > -36 && e180 - peak(450) > 4) {
    pins.push({
      id: "fault-mud-180",
      hz: 180,
      label: "180Hz MUD",
      shortLabel: "180Hz MUD",
      severity: "warn",
      faultKind: "mud",
      patchPrompt: "Carve 180Hz boxy room mud detected in audio",
      fixDeltaDb: -3.5,
    });
  }

  const e3500 = peak(3500);
  if (e3500 > -44 && e3500 - peak(1800) > 2.5) {
    pins.push({
      id: "fault-brittle-3500",
      hz: 3500,
      label: "3.5kHz BRITTLE",
      shortLabel: "3.5kHz BRITTLE",
      severity: "warn",
      faultKind: "harsh",
      patchPrompt: "Add surgical 3.5kHz peaking cut to tame brittle upper-mid bite",
      fixDeltaDb: -3.5,
    });
  }

  if (peak(6500) > -46) {
    pins.push({
      id: "fault-ess-6500",
      hz: 6500,
      label: "6.5kHz ESS",
      shortLabel: "6.5kHz ESS",
      severity: "info",
      faultKind: "sibilance",
      patchPrompt: "Add 6.5kHz de-esser cut to smooth upper sibilance",
      fixDeltaDb: -2.5,
    });
  }

  return pins.slice(0, 3);
}
