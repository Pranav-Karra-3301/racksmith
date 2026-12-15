import {
  createLibrary,
  defineComponent,
  type LibrarySpec,
  markReactive,
} from "@openuidev/lang-core";
import { z } from "zod/v4";
import {
  GROOVE_DRUM_STYLES,
  GROOVE_INSTRUMENTS,
  GROOVE_METERS,
  GROOVE_PERFORMANCES,
} from "../audio/grooveConstants";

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
  Knob: "Rotary control for a numeric stage parameter.",
  Fader: "Vertical slider for gain, mix or EQ levels.",
  Toggle: 'Boolean switch for lofi "crackle".',
  Meter: 'Live input or output level, compressor reduction ("gr") or 60 Hz attenuation ("hum").',
  Module:
    "A stage in the serial signal chain. Give each module a distinct id and a name up to 14 characters.",
  Note: "One short explanation of an audible decision.",
  Groove:
    "Instrumental score for a beat, song or loop. The longest lane determines the number of bars.",
  Rack: "A series of effects in signal order with optional notes and a music source.",
} as const;

export const RACK_COMPONENT_GROUPS = [
  {
    name: "Audio rack",
    components: ["Rack", "Module", "Note", "Groove"],
    notes: [
      "A stage type may repeat with different ids. Give each bypass and control its own $variable. Initialize bypassed to false for active stages.",
    ],
  },
  {
    name: "Controls and meters",
    components: ["Knob", "Fader", "Toggle", "Meter"],
    notes: [
      "Set min below max, step above zero and each initial value within range. Use only local parameter names supported by the stage.",
      "highpass, lowpass, notch (freq, q), peaking (freq, gain, q), lowshelf and highshelf (freq, gain), bandpass (freq, q, mix, drive), eq3 (lowGain, midFreq, midGain, highGain).",
      "saturator (drive, tone, mix), compressor (threshold, ratio, makeup), lofi (crackle, drive, tone, mix), gain (gain). Use Hz for frequencies and tone, dB for gain, threshold and makeup.",
      "delay (time in ms, feedback, damp, mix), reverb (decay in seconds, predelay in ms, damp, mix), chorus (rate, depth, tone, mix), phaser (rate, depth, feedback, mix), tremolo (rate, depth, stereo, mix). Use Hz for rate and damp, percentages for drive, feedback, mix, depth and stereo. Tremolo stereo goes from 0 for pumping to 100 for autopan.",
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
  meter: z.enum(GROOVE_METERS).optional(),
  harmonyInstrument: z.enum(GROOVE_INSTRUMENTS).optional(),
  bassStyle: z.enum(GROOVE_DRUM_STYLES).optional(),
  drumPattern: z.string().optional(),
  performance: z.enum(GROOVE_PERFORMANCES).optional(),
  variation: z.number().optional(),
  leadSteps: z.number().optional(),
  bassSteps: z.number().optional(),
  bassInstrument: z.enum(["auto", ...GROOVE_INSTRUMENTS]).optional(),
  leadDb: z.number().min(-60).max(12).optional(),
  bassDb: z.number().min(-60).max(12).optional(),
  harmonyDb: z.number().min(-60).max(12).optional(),
  drumsDb: z.number().min(-60).max(12).optional(),
  tuningCents: z.number().min(-100).max(100).optional(),
  catalogBar: z.number().int().min(-1).max(255).optional(),
  catalogShift: z.number().int().min(-96).max(96).optional(),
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
