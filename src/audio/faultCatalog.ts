import type { DemoClipId } from "./demoCatalog";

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

export const DEMO_FAULT_PINS: Record<DemoClipId, AudioFaultPin[]> = {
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
  "bohemian-rhapsody": [
    {
      id: "fault-bohemian-3200",
      hz: 3200,
      label: "3.2kHz HAMMER",
      shortLabel: "3.2kHz HAMMER",
      severity: "info",
      faultKind: "harsh",
      patchPrompt:
        "Add concert hall reverb, warm tape saturation, and gentle 3.2kHz felt piano polish",
      fixDeltaDb: -2.5,
    },
    {
      id: "fault-bohemian-260",
      hz: 260,
      label: "260Hz BODY",
      shortLabel: "260Hz BODY",
      severity: "info",
      faultKind: "mud",
      patchPrompt: "Gently trim 260Hz piano cabinet resonance so the Bb arpeggios bloom cleanly",
      fixDeltaDb: -2.5,
    },
  ],
  "billie-jean": [
    {
      id: "fault-billie-2800",
      hz: 2800,
      label: "2.8kHz STABS",
      shortLabel: "2.8kHz STABS",
      severity: "info",
      faultKind: "harsh",
      patchPrompt: "Add vintage 80s studio plate reverb and smooth 2.8kHz synth stab edge",
      fixDeltaDb: -2.5,
    },
    {
      id: "fault-billie-92",
      hz: 92,
      label: "92Hz POCKET",
      shortLabel: "92Hz POCKET",
      severity: "info",
      faultKind: "thin",
      patchPrompt: "Add punchy glue compression and warm low-end polish for the F#m bass pocket",
      fixDeltaDb: 2.5,
    },
  ],
  "hotel-california": [
    {
      id: "fault-hotel-3600",
      hz: 3600,
      label: "3.6kHz AIR",
      shortLabel: "3.6kHz AIR",
      severity: "info",
      faultKind: "harsh",
      patchPrompt:
        "Add lush desert hall reverb, subtle stereo chorus, and smooth 3.6kHz arpeggio shimmer",
      fixDeltaDb: -2.5,
    },
    {
      id: "fault-hotel-247",
      hz: 247,
      label: "247Hz WARMTH",
      shortLabel: "247Hz WARMTH",
      severity: "info",
      faultKind: "mud",
      patchPrompt:
        "Trim 247Hz low-mid buildup so the descending B minor arpeggios stay crystal clear",
      fixDeltaDb: -2.5,
    },
  ],
  copacabana: [
    {
      id: "fault-copa-2400",
      hz: 2400,
      label: "2.4kHz BRASS",
      shortLabel: "2.4kHz BRASS",
      severity: "info",
      faultKind: "harsh",
      patchPrompt: "Add vintage 70s disco plate reverb, tape warmth, and smooth 2.4kHz brass bite",
      fixDeltaDb: -2.5,
    },
    {
      id: "fault-copa-196",
      hz: 196,
      label: "196Hz DISCO",
      shortLabel: "196Hz DISCO",
      severity: "info",
      faultKind: "mud",
      patchPrompt: "Tighten 196Hz low-mids so the Latin-disco octave bass and kick punch cleanly",
      fixDeltaDb: -2.5,
    },
  ],
  "nu-disco-psych": [
    {
      id: "fault-nudisco-3600",
      hz: 3600,
      label: "3.6kHz SHINE",
      shortLabel: "3.6kHz SHINE",
      severity: "warn",
      faultKind: "harsh",
      patchPrompt: "Add swirling Small Stone analog phaser and smooth 3.6kHz guitar shimmer",
      fixDeltaDb: -3.5,
    },
    {
      id: "fault-nudisco-220",
      hz: 220,
      label: "WARM PAD",
      shortLabel: "WARM PAD",
      severity: "info",
      faultKind: "mud",
      patchPrompt: "Carve 220Hz synth pad buildup so the disco kick and bass punch cleanly",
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
  "arcade-platformer": [
    {
      id: "fault-nes-5200",
      hz: 5200,
      label: "5.2kHz 8-BIT EDGE",
      shortLabel: "8-BIT EDGE",
      severity: "warn",
      faultKind: "harsh",
      patchPrompt: "Tame sharp 5.2kHz NES pulse aliasing edge and add warm tape saturation",
      fixDeltaDb: -3.5,
    },
    {
      id: "fault-nes-180",
      hz: 180,
      label: "THIN SUB",
      shortLabel: "THIN SUB",
      severity: "info",
      faultKind: "thin",
      patchPrompt: "Boost warm 180Hz low shelf to fatten the NES triangle bass",
      fixDeltaDb: 3.0,
    },
  ],
  "arcade-maze": [
    {
      id: "fault-maze-4200",
      hz: 4200,
      label: "4.2kHz CHIRP",
      shortLabel: "4.2kHz CHIRP",
      severity: "warn",
      faultKind: "harsh",
      patchPrompt: "Soften piercing 4.2kHz square-wave arcade chirp and add stereo chorus",
      fixDeltaDb: -3.5,
    },
    {
      id: "fault-maze-190",
      hz: 190,
      label: "THIN CABINET",
      shortLabel: "THIN CABINET",
      severity: "info",
      faultKind: "thin",
      patchPrompt: "Boost 190Hz cabinet punch for thicker retro arcade bass",
      fixDeltaDb: 3.0,
    },
  ],
  "funk-rhodes": [
    {
      id: "fault-funk-3200",
      hz: 3200,
      label: "3.2kHz CLAV BITE",
      shortLabel: "3.2kHz BITE",
      severity: "warn",
      faultKind: "harsh",
      patchPrompt: "Tame spiky 3.2kHz clavinet bite and add lush stereo BBD chorus",
      fixDeltaDb: -3.5,
    },
    {
      id: "fault-funk-220",
      hz: 220,
      label: "220Hz MUD",
      shortLabel: "220Hz MUD",
      severity: "info",
      faultKind: "mud",
      patchPrompt: "Tighten 220Hz funk low-mid buildup for cleaner bass slap",
      fixDeltaDb: -3.5,
    },
  ],
};

const byPrompt = new Map(
  Object.values(DEMO_FAULT_PINS)
    .flat()
    .map((pin) => [pin.patchPrompt.toLowerCase(), pin]),
);
export function faultForPrompt(text: string) {
  return byPrompt.get(text.trim().toLowerCase());
}
