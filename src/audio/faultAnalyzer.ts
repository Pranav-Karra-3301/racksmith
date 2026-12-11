import type { DemoClipId, DemoClipMeta } from "./demoClips";

export type AudioFaultKind = "hum" | "mud" | "harsh" | "sibilance" | "thin";

export interface AudioFaultPin {
  id: string;
  hz: number;
  label: string;
  shortLabel: string;
  severity: "warn" | "info";
  faultKind: AudioFaultKind;
  patchPrompt: string;
  fixDeltaDb: number;
}

export type FaultEvaluationStatus = "resolved" | "worsened" | "unresolved";

export interface FaultEvaluation {
  status: FaultEvaluationStatus;
  transferDb: number;
  isFixed: boolean;
  isWorsened: boolean;
}

const DEMO_FAULT_PINS: Record<DemoClipId, AudioFaultPin[]> = {
  "podcast-mic": [
    {
      id: "fault-hum-60",
      hz: 60,
      label: "60Hz HUM",
      shortLabel: "60Hz HUM",
      severity: "warn",
      faultKind: "hum",
      patchPrompt: "Add surgical 60Hz hum notch filter to eliminate AC mains hum",
      fixDeltaDb: -6,
    },
    {
      id: "fault-mud-180",
      hz: 180,
      label: "180Hz MUD",
      shortLabel: "180Hz MUD",
      severity: "warn",
      faultKind: "mud",
      patchPrompt: "Add surgical 180Hz mud dip to remove boxy room resonance",
      fixDeltaDb: -4,
    },
    {
      id: "fault-ess-6500",
      hz: 6500,
      label: "6.5kHz ESS",
      shortLabel: "6.5kHz ESS",
      severity: "info",
      faultKind: "sibilance",
      patchPrompt: "Add 6.5kHz de-esser cut to tame harsh vocal sibilance",
      fixDeltaDb: -2.5,
    },
  ],
  "bedroom-acoustic": [
    {
      id: "fault-thin-180",
      hz: 180,
      label: "THIN BODY",
      shortLabel: "THIN BODY",
      severity: "info",
      faultKind: "thin",
      patchPrompt: "Boost warm 180Hz low shelf to restore missing acoustic body",
      fixDeltaDb: 3.0,
    },
    {
      id: "fault-brittle-3400",
      hz: 3400,
      label: "3.4kHz BRITTLE",
      shortLabel: "3.4kHz BRITTLE",
      severity: "warn",
      faultKind: "harsh",
      patchPrompt: "Add surgical 3.4kHz peaking cut to soften brittle metallic harshness",
      fixDeltaDb: -3.5,
    },
  ],
  "raw-synth-arp": [
    {
      id: "fault-bite-4800",
      hz: 4800,
      label: "4.8kHz BITE",
      shortLabel: "4.8kHz BITE",
      severity: "warn",
      faultKind: "harsh",
      patchPrompt: "Add surgical 4.8kHz cut to smooth piercing synth bite",
      fixDeltaDb: -3.5,
    },
    {
      id: "fault-mud-180",
      hz: 180,
      label: "180Hz BOOM",
      shortLabel: "180Hz BOOM",
      severity: "info",
      faultKind: "mud",
      patchPrompt: "Carve 180Hz low-mid buildup for cleaner synth punch",
      fixDeltaDb: -3.5,
    },
  ],
};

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

function goertzelDb(samples: Float32Array, sampleRate: number, targetHz: number): number {
  const n = Math.min(samples.length, Math.floor(sampleRate * 1.5));
  if (n < 256) return -90;
  const coeff = 2 * Math.cos((2 * Math.PI * targetHz) / sampleRate);
  let q1 = 0;
  let q2 = 0;
  for (let i = 0; i < n; i++) {
    const q0 = coeff * q1 - q2 + (samples[i] ?? 0);
    q2 = q1;
    q1 = q0;
  }
  const mag = Math.sqrt(Math.max(0, q1 * q1 + q2 * q2 - q1 * q2 * coeff)) / (n * 0.5);
  return mag < 1e-6 ? -96 : 20 * Math.log10(mag);
}

/** Runs a fast local spectral fault scan (<15ms) on any WebAudio AudioBuffer. */
export function analyzeAudioBufferFaults(
  buffer: AudioBuffer | null,
  clipMeta: DemoClipMeta | null,
): AudioFaultPin[] {
  if (clipMeta) return DEMO_FAULT_PINS[clipMeta.id];
  if (!buffer) return [];

  const data = buffer.getChannelData(0);
  const sr = buffer.sampleRate;
  const pins: AudioFaultPin[] = [];

  const e50 = goertzelDb(data, sr, 50);
  const e60 = goertzelDb(data, sr, 60);
  const humFloor = Math.max(goertzelDb(data, sr, 42), goertzelDb(data, sr, 82));
  if (e60 > -42 && e60 - humFloor > 4.5) {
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

  const e180 = goertzelDb(data, sr, 180);
  if (e180 > -36 && e180 - goertzelDb(data, sr, 450) > 4) {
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

  const e3500 = goertzelDb(data, sr, 3500);
  if (e3500 > -44 && e3500 - goertzelDb(data, sr, 1800) > 2.5) {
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

  if (goertzelDb(data, sr, 6500) > -46) {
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

  if (pins.length === 0) {
    pins.push({
      id: "fault-mud-180",
      hz: 180,
      label: "180Hz TRIM",
      shortLabel: "180Hz TRIM",
      severity: "info",
      faultKind: "mud",
      patchPrompt: "Add gentle 180Hz clarity trim for cleaner midrange focus",
      fixDeltaDb: -3,
    });
  }

  return pins.slice(0, 3);
}
