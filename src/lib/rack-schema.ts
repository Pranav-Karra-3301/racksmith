import {
  createLibrary,
  defineComponent,
  type LibrarySpec,
  markReactive,
} from "@openuidev/lang-core";
import { z } from "zod/v4";
import { GROOVE_DRUM_STYLES, GROOVE_INSTRUMENTS } from "../audio/grooveSynth";

export const MODULE_ACCENTS = ["amber", "vermilion", "emerald", "cyan", "violet"] as const;
export type ModuleAccent = (typeof MODULE_ACCENTS)[number];

export const DSP_STAGE_TYPES = [
  "highpass",
  "lowpass",
  "notch",
  "peaking",
  "lowshelf",
  "highshelf",
  "bandpass",
  "eq3",
  "saturator",
  "compressor",
  "delay",
  "reverb",
  "chorus",
  "phaser",
  "tremolo",
  "lofi",
  "gain",
] as const;

export type DspStageType = (typeof DSP_STAGE_TYPES)[number];

export const VALID_DSP_STAGE_SET = new Set<string>(DSP_STAGE_TYPES);
export const VALID_ACCENT_SET = new Set<string>(MODULE_ACCENTS);

export const COMPONENT_DESCRIPTIONS = {
  Knob: "Rotary studio hardware encoder bound two-way to a reactive numeric $variable. param identifies the local DSP stage parameter (freq, gain, q, mix, drive, tone, time, feedback, damp, decay, predelay, rate, depth, stereo, threshold, ratio, makeup, lowGain, midFreq, midGain, highGain) compiled directly into WebAudio AudioParams.",
  Fader:
    "Vertical machined studio channel fader bound two-way to a reactive numeric $variable (identical arguments to Knob). Ideal for master gain, wet/dry mix sends, and graphic EQ gain bands.",
  Toggle:
    'Illuminated hardware toggle switch bound two-way to a reactive boolean $variable (e.g. param "crackle" for vinyl crackle layer).',
  Meter:
    'Live 60fps calibrated LED studio meter reading WebAudio DSP telemetry. source must be "input", "output", "gr" (compressor gain reduction), or "hum" (60Hz attenuation).',
  Module:
    "Anodized 500-series studio rack module compiled directly into a live WebAudio DSP processing stage in series order. stageType selects the WebAudio node topology: highpass, lowpass, notch, peaking, lowshelf, highshelf, bandpass, eq3, saturator, compressor, delay, reverb, chorus, phaser, tremolo, lofi, or gain.",
  Note: "Concise one-line audio engineering rationale chip explaining why a DSP stage or live edit patch was wired.",
  Groove:
    "Procedural stereo musical beat or full multi-section song (4 to 32 bars, up to 60s max) compiled directly into a fresh WebAudio AudioBuffer. Emit as the 6th argument of Rack(..., source) whenever the user asks for original music, a song cover/reimagining, a beat, or a musical vibe. Omit when processing existing audio.",
  Rack: "Root 500-series outboard studio rack chassis holding ordered signal-chain Modules compiled directly into WebAudio nodes, optional engineering Notes, and an optional procedural Groove music generator source.",
} as const;

export const RACK_COMPONENT_GROUPS = [
  {
    name: "Dynamic WebAudio Chassis",
    components: ["Rack", "Module", "Note", "Groove"],
    notes: [
      "Always start with root = Rack(title, subtitle, signalTag, [modules...], [notes...]) — or pass a 6th argument `groove` when composing brand-new original music/beats.",
      "Every Module compiles directly into real WebAudio nodes in exact series order. stageType: highpass, lowpass, notch, peaking, lowshelf, highshelf, bandpass, eq3, saturator, compressor, delay, reverb, chorus, phaser, tremolo, lofi, gain.",
      "Groove(title, bpm, instrument, drumStyle, melody, bass, chords, swing) synthesizes a stereo track from 4 bars (~8s) up to 24–32 bars (~45–60s max). Bar length scales automatically from the chord & melody length! bpm: 54..190 (full-time tempo for trap e.g. 115–156 BPM!). instrument: marimba|brass|piano|rhodes|wurlitzer|guitar|distguitar|strings|choir|bell|pad|arp|synth|chiptune|pluck|organ. drumStyle: trap|rock|dnb|afro|swing|four-on-floor|disco|psych|boom-bap|bossa|chiptune|funk|none. melody & bass: space-grouped bars with exact 8 tokens/bar melody & constant 4 or 8 tokens/bar bass ('.' rest, '~' sustain honored on BOTH melody & 808/bass; optional '!' accent, '?' ghost, '>' legato glide, '+' dyad, '/' ornament; never below C1). chords: 1 clean chord per bar (NEVER '->' or 'N.C.'; supports slash chords Bb/D, G#m/F#, plus m7b5, 7b9, maj9, m9, 11, 13, dim, aug, 5). swing: 0..0.45.",
      'Keep module names crisp (<= 14 chars, e.g. "HPF-95", "VISOR RING", "LEX HALL", "MASTER OUT") so 500-series faceplates never truncate.',
    ],
  },
  {
    name: "Controls & Telemetry",
    components: ["Knob", "Fader", "Toggle", "Meter"],
    notes: [
      "Bind every Knob, Fader, and Toggle value to a unique reactive $variable and every Module bypassed prop to a unique reactive boolean like $bypassHpf = false.",
      "Use Fader(...) for vertical studio sliders like master output gain, wet/dry mix sends, or graphic EQ bands; use Knob(...) for rotary frequencies, Q, threshold, ratio, drive, and time.",
      "Local stage param names per stageType: highpass/lowpass/notch (freq, q); peaking/lowshelf/highshelf (freq, gain, q); bandpass (freq, q, mix, drive); eq3 (lowGain, midFreq, midGain, highGain); saturator (drive, tone, mix); compressor (threshold, ratio, makeup); delay (time, feedback, damp, mix); reverb (decay in s, predelay in ms, damp in Hz, mix in %); chorus (rate in Hz, depth in %, tone in Hz, mix in %); phaser (rate in Hz, depth in %, feedback in %, mix in %); tremolo (rate in Hz, depth in %, stereo in % where 0=sidechain pump & 100=autopan, mix in %); lofi (crackle, drive, tone, mix); gain (gain).",
    ],
  },
];

export function makeKnobProps<T extends z.ZodType>(valueSchema: T) {
  return z.object({
    param: z.string(),
    label: z.string(),
    unit: z.string(),
    min: z.number(),
    max: z.number(),
    step: z.number(),
    value: valueSchema,
  });
}

export function makeToggleProps<T extends z.ZodType>(valueSchema: T) {
  return z.object({
    param: z.string(),
    label: z.string(),
    onLabel: z.string(),
    offLabel: z.string(),
    value: valueSchema,
  });
}

export const meterPropsSchema = z.object({
  label: z.string(),
  source: z.enum(["input", "output", "gr", "hum"]),
});

export const notePropsSchema = z.object({
  tag: z.string(),
  detail: z.string(),
});

export const groovePropsSchema = z.object({
  title: z.string(),
  bpm: z.number(),
  instrument: z.enum(GROOVE_INSTRUMENTS),
  drumStyle: z.enum(GROOVE_DRUM_STYLES),
  melody: z.string(),
  bass: z.string(),
  chords: z.string(),
  swing: z.number(),
});

function coreReactive<T extends z.ZodType>(schema: T): T {
  markReactive(schema);
  return schema;
}

const noop = () => null;

let cachedLibrarySpec: LibrarySpec | null = null;

/** Server-safe LibrarySpec for generateSystemPrompt (identical schema to browser rackLibrary). */
export function getRackLibrarySpec(): LibrarySpec {
  if (!cachedLibrarySpec) {
    const KnobSpec = defineComponent({
      name: "Knob",
      description: COMPONENT_DESCRIPTIONS.Knob,
      props: makeKnobProps(coreReactive(z.number())),
      component: noop,
    });
    const FaderSpec = defineComponent({
      name: "Fader",
      description: COMPONENT_DESCRIPTIONS.Fader,
      props: makeKnobProps(coreReactive(z.number())),
      component: noop,
    });
    const ToggleSpec = defineComponent({
      name: "Toggle",
      description: COMPONENT_DESCRIPTIONS.Toggle,
      props: makeToggleProps(coreReactive(z.boolean())),
      component: noop,
    });
    const MeterSpec = defineComponent({
      name: "Meter",
      description: COMPONENT_DESCRIPTIONS.Meter,
      props: meterPropsSchema,
      component: noop,
    });
    const ModuleSpec = defineComponent({
      name: "Module",
      description: COMPONENT_DESCRIPTIONS.Module,
      props: z.object({
        id: z.string(),
        name: z.string(),
        accent: z.enum(MODULE_ACCENTS),
        stageType: z.enum(DSP_STAGE_TYPES),
        bypassed: coreReactive(z.boolean()),
        controls: z.array(z.union([KnobSpec.ref, FaderSpec.ref, ToggleSpec.ref, MeterSpec.ref])),
      }),
      component: noop,
    });
    const NoteSpec = defineComponent({
      name: "Note",
      description: COMPONENT_DESCRIPTIONS.Note,
      props: notePropsSchema,
      component: noop,
    });
    const GrooveSpec = defineComponent({
      name: "Groove",
      description: COMPONENT_DESCRIPTIONS.Groove,
      props: groovePropsSchema,
      component: noop,
    });
    const RackSpec = defineComponent({
      name: "Rack",
      description: COMPONENT_DESCRIPTIONS.Rack,
      props: z.object({
        title: z.string(),
        subtitle: z.string(),
        signalTag: z.string(),
        modules: z.array(ModuleSpec.ref),
        notes: z.array(NoteSpec.ref).optional(),
        source: z.optional(GrooveSpec.ref),
      }),
      component: noop,
    });

    const coreLib = createLibrary({
      id: "racksmith-dsp-rack",
      root: "Rack",
      components: [
        RackSpec,
        ModuleSpec,
        KnobSpec,
        FaderSpec,
        ToggleSpec,
        MeterSpec,
        NoteSpec,
        GrooveSpec,
      ],
      componentGroups: RACK_COMPONENT_GROUPS,
    });
    cachedLibrarySpec = {
      ...coreLib.toSpec(),
      schema: coreLib.toJSONSchema(),
    };
  }
  return cachedLibrarySpec;
}
