import {
  createLibrary,
  defineComponent,
  markReactive,
  type LibrarySpec,
} from "@openuidev/lang-core";
import { z } from "zod/v4";
import { DSP_STAGE_TYPES } from "../audio/graphCompiler";
import { GROOVE_DRUM_STYLES, GROOVE_INSTRUMENTS } from "../audio/grooveSynth";

function coreReactive<T extends z.ZodType>(schema: T): T {
  markReactive(schema);
  return schema;
}

const noop = () => null;

const KnobSpec = defineComponent({
  name: "Knob",
  description:
    "Rotary studio hardware encoder bound two-way to any reactive numeric $variable. param identifies the local DSP stage parameter (e.g. freq, gain, q, mix, drive, tone, time, feedback, damp, decay, predelay, rate, depth, threshold, ratio, lowGain, midFreq, midGain, highGain) and is compiled directly into WebAudio AudioParams.",
  props: z.object({
    param: z.string(),
    label: z.string(),
    unit: z.string(),
    min: z.number(),
    max: z.number(),
    step: z.number(),
    value: coreReactive(z.number()),
  }),
  component: noop,
});

const ToggleSpec = defineComponent({
  name: "Toggle",
  description:
    "Illuminated hardware toggle switch bound two-way to a reactive boolean $variable (e.g. param \"crackle\" for vinyl crackle layer).",
  props: z.object({
    param: z.string(),
    label: z.string(),
    onLabel: z.string(),
    offLabel: z.string(),
    value: coreReactive(z.boolean()),
  }),
  component: noop,
});

const MeterSpec = defineComponent({
  name: "Meter",
  description:
    "Live 60fps calibrated LED studio meter reading WebAudio DSP telemetry. source must be \"input\", \"output\", \"gr\" (compressor gain reduction), or \"hum\" (60Hz mains hum energy).",
  props: z.object({
    label: z.string(),
    source: z.enum(["input", "output", "gr", "hum"]),
  }),
  component: noop,
});

const ModuleSpec = defineComponent({
  name: "Module",
  description:
    "Anodized 500-series studio rack module that compiles directly into a live WebAudio DSP processing stage in series order. stageType selects the actual WebAudio node topology: highpass, lowpass, notch, peaking, lowshelf, highshelf, bandpass, eq3, saturator, compressor, delay, reverb, chorus, lofi, or gain.",
  props: z.object({
    id: z.string(),
    name: z.string(),
    accent: z.enum(["amber", "vermilion", "emerald", "cyan", "violet"]),
    stageType: z.enum(DSP_STAGE_TYPES),
    bypassed: coreReactive(z.boolean()),
    controls: z.array(z.union([KnobSpec.ref, ToggleSpec.ref, MeterSpec.ref])),
  }),
  component: noop,
});

const NoteSpec = defineComponent({
  name: "Note",
  description:
    "Concise one-line audio engineering rationale chip explaining why a DSP stage or live edit patch was wired.",
  props: z.object({
    tag: z.string(),
    detail: z.string(),
  }),
  component: noop,
});

const GrooveSpec = defineComponent({
  name: "Groove",
  description:
    "Procedural 4-bar stereo musical beat & synth loop compiled directly into a fresh WebAudio AudioBuffer! Emit this as the 6th argument of Rack(..., source) whenever the user asks to create original music, a beat, a game soundtrack, or a musical vibe (e.g. 'overcooked music', 'lo-fi hip hop', '8-bit boss battle', 'cafe bossa nova'). Omit Groove when only processing or fixing the currently loaded audio clip.",
  props: z.object({
    title: z.string(),
    bpm: z.number(),
    instrument: z.enum(GROOVE_INSTRUMENTS),
    drumStyle: z.enum(GROOVE_DRUM_STYLES),
    melody: z.string(),
    bass: z.string(),
    chords: z.string(),
    swing: z.number(),
  }),
  component: noop,
});

const RackSpec = defineComponent({
  name: "Rack",
  description:
    "Root 500-series outboard studio rack chassis holding ordered signal-chain Modules compiled directly into WebAudio nodes, optional engineering Notes, and an optional procedural Groove music generator source.",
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

let cachedLibrarySpec: LibrarySpec | null = null;

/** Node & Cloudflare-Worker safe LibrarySpec for server-side generateSystemPrompt (identical schema to browser library). */
export function getRackLibrarySpec(): LibrarySpec {
  if (!cachedLibrarySpec) {
    const coreRackLibrary = createLibrary({
      id: "racksmith-dsp-rack",
      root: "Rack",
      components: [RackSpec, ModuleSpec, KnobSpec, ToggleSpec, MeterSpec, NoteSpec, GrooveSpec],
      componentGroups: [
        {
          name: "Dynamic WebAudio Chassis",
          components: ["Rack", "Module", "Note", "Groove"],
          notes: [
            "Always start with root = Rack(title, subtitle, signalTag, [modules...], [notes...]) — or pass a 6th argument `groove` when composing brand-new original music/beats!",
            "Every Module compiles directly into real WebAudio nodes in exact series order! Choose stageType from: highpass, lowpass, notch, peaking, lowshelf, highshelf, bandpass, eq3, saturator, compressor, delay, reverb, chorus, lofi, gain.",
            "Groove(title, bpm, instrument, drumStyle, melody, bass, chords, swing) synthesizes a brand-new 4-bar stereo track from scratch! instrument: marimba|brass|piano|rhodes|synth|chiptune|pluck|organ. drumStyle: swing|four-on-floor|boom-bap|bossa|chiptune|funk|none. melody & bass: 16 or 32 comma-separated note names like 'C5,E5,G5,.,A5' ('.' rest, '~' sustain). chords: 4 comma-separated bar chords like 'Cmaj7,Am7,Dm7,G7'. swing: 0..0.45.",
            "Keep module names crisp (<= 14 chars, e.g. \"HPF-95\", \"VISOR RING\", \"CANYON ECHO\", \"AM-94\", \"MASTER OUT\") so 500-series faceplates never truncate.",
          ],
        },
        {
          name: "Controls & Telemetry",
          components: ["Knob", "Toggle", "Meter"],
          notes: [
            "Bind every Knob and Toggle value to a unique reactive $variable (e.g. $hpfFreq, $visorFreq, $visorGain, $delayMs, $delayFb, $notch60Freq).",
            "Use local stage param names matching stageType: highpass/lowpass/notch (freq, q), peaking/lowshelf/highshelf (freq, gain, q), bandpass (freq, q, mix, drive), eq3 (lowGain, midFreq, midGain, highGain), saturator (drive, tone, mix), compressor (threshold, ratio, makeup), delay (time, feedback, damp, mix), reverb (decay in s, predelay in ms, damp in Hz, mix in %), chorus (rate in Hz, depth in %, tone in Hz, mix in %), lofi (crackle, drive, tone, mix), gain (gain).",
            "Bind every Module bypassed prop to a unique reactive boolean like $bypassHpf = false.",
          ],
        },
      ],
    });
    cachedLibrarySpec = {
      ...coreRackLibrary.toSpec(),
      schema: coreRackLibrary.toJSONSchema(),
    };
  }
  return cachedLibrarySpec;
}
