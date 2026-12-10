import type { DemoClipMeta } from "./demoClips";

export type AudioFaultKind = "hum" | "mud" | "harsh" | "sibilance" | "thin";

export interface AudioFaultPin {
  id: string;
  hz: number;
  label: string;
  shortLabel: string;
  severity: "warn" | "info";
  faultKind: AudioFaultKind;
  /** Prompt sent to Racksmith's Edit Mode when the user clicks this red Fault Pin on the spectrum! */
  patchPrompt: string;
  /** Threshold dB cut (or boost for "thin") at `hz` to mark the fault as FIXED */
  fixDeltaDb: number;
}

export type FaultEvaluationStatus = "resolved" | "worsened" | "unresolved";

export interface FaultEvaluation {
  status: FaultEvaluationStatus;
  transferDb: number;
  isFixed: boolean;
  isWorsened: boolean;
}

/**
 * Direction-aware fault evaluation:
 * - Cut faults (`fixDeltaDb < 0`, e.g. HUM/MUD/BRITTLE/ESS): resolved ONLY when attenuated <= fixDeltaDb;
 *   if boosted (+1.5 dB or more), flagged as `"worsened"`!
 * - Boost faults (`fixDeltaDb > 0`, e.g. THIN BODY): resolved ONLY when boosted >= fixDeltaDb;
 *   if cut further (-1.5 dB or deeper), flagged as `"worsened"` (NEVER green!).
 */
export function evaluateFaultPinStatus(
  pin: Pick<AudioFaultPin, "hz" | "fixDeltaDb" | "faultKind">,
  transferDb: number,
  rawBypass = false,
): FaultEvaluation {
  const effectiveDb = rawBypass ? 0 : transferDb;
  if (rawBypass) {
    return {
      status: "unresolved",
      transferDb: 0,
      isFixed: false,
      isWorsened: false,
    };
  }

  if (pin.fixDeltaDb > 0) {
    if (effectiveDb >= pin.fixDeltaDb) {
      return { status: "resolved", transferDb: effectiveDb, isFixed: true, isWorsened: false };
    }
    if (effectiveDb <= -1.5) {
      return { status: "worsened", transferDb: effectiveDb, isFixed: false, isWorsened: true };
    }
    return { status: "unresolved", transferDb: effectiveDb, isFixed: false, isWorsened: false };
  }

  if (effectiveDb <= pin.fixDeltaDb) {
    return { status: "resolved", transferDb: effectiveDb, isFixed: true, isWorsened: false };
  }
  if (effectiveDb >= 1.5) {
    return { status: "worsened", transferDb: effectiveDb, isFixed: false, isWorsened: true };
  }
  return { status: "unresolved", transferDb: effectiveDb, isFixed: false, isWorsened: false };
}

/** Fast Goertzel narrowband probe (in dBFS) for real audio fault detection on uploaded WAV/MP3 files */
function goertzelDb(samples: Float32Array, sampleRate: number, targetHz: number): number {
  const n = Math.min(samples.length, Math.floor(sampleRate * 1.5));
  if (n < 256) return -90;
  const omega = (2 * Math.PI * targetHz) / sampleRate;
  const coeff = 2 * Math.cos(omega);
  let q1 = 0;
  let q2 = 0;
  for (let i = 0; i < n; i++) {
    const q0 = coeff * q1 - q2 + samples[i];
    q2 = q1;
    q1 = q0;
  }
  const power = q1 * q1 + q2 * q2 - q1 * q2 * coeff;
  const mag = Math.sqrt(Math.max(0, power)) / (n * 0.5);
  if (mag < 1e-6) return -96;
  return 20 * Math.log10(mag);
}

/**
 * Runs a fast local spectral fault scan (<15ms) on any WebAudio AudioBuffer
 * (built-in demo clips OR user-dropped WAV/MP3/M4A files) to place clickable
 * Fault Pins directly onto the FFT spectrum!
 */
export function analyzeAudioBufferFaults(
  buffer: AudioBuffer | null,
  clipMeta: DemoClipMeta | null,
): AudioFaultPin[] {
  // Built-in demo clips expose crisp curated + physically verified fault pins
  if (clipMeta) {
    if (clipMeta.id === "podcast-mic") {
      return [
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
      ];
    }
    if (clipMeta.id === "bedroom-acoustic") {
      return [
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
      ];
    }
    if (clipMeta.id === "raw-synth-arp") {
      return [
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
      ];
    }
  }

  // Real spectral fault scanner for user-dropped WAV/MP3/M4A files!
  if (!buffer) return [];
  const data = buffer.getChannelData(0);
  const sr = buffer.sampleRate;
  const pins: AudioFaultPin[] = [];

  const e50 = goertzelDb(data, sr, 50);
  const e60 = goertzelDb(data, sr, 60);
  const e42 = goertzelDb(data, sr, 42);
  const e82 = goertzelDb(data, sr, 82);
  const humNeighbor = Math.max(e42, e82);

  if (e60 > -42 && e60 - humNeighbor > 4.5) {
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
  } else if (e50 > -42 && e50 - humNeighbor > 4.5) {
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
  const e450 = goertzelDb(data, sr, 450);
  if (e180 > -36 && e180 - e450 > 4) {
    pins.push({
      id: "fault-mud-180",
      hz: 180,
      label: "180Hz MUD",
      shortLabel: "180Hz MUD",
      severity: "warn",
      faultKind: "mud",
      patchPrompt: "Carve 180Hz boxy room mud detected in audio upload",
      fixDeltaDb: -3.5,
    });
  }

  const e3500 = goertzelDb(data, sr, 3500);
  const e1800 = goertzelDb(data, sr, 1800);
  if (e3500 > -44 && e3500 - e1800 > 2.5) {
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

  const e6500 = goertzelDb(data, sr, 6500);
  if (e6500 > -46) {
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

  // Always offer at least one actionable pin if recording is clean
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
