import { mergeStatements } from "@openuidev/lang-core";
import { type AudioFaultPin, faultForPrompt } from "../audio/faultCatalog";
import type { CompiledGrooveSpec, GroovePerformance } from "../audio/grooveConstants";
import { grooveStatement } from "../audio/grooveScore";
import { requestedPassage, wantsPassage } from "../audio/passage";
import { createSketch } from "../audio/sketches";
import { arrangeSong, findSong } from "../audio/songCatalog";
import { EFFECTS, isMusicPrompt, namedReference } from "./music-intent";
import type { DspStageType, ModuleAccent } from "./rack-schema";
import { arrangementPatch, toggleEffect } from "./score-edit";

export type EditPatchId =
  | "am-radio"
  | "canyon-echo"
  | "hall-reverb"
  | "stereo-chorus"
  | "analog-phaser"
  | "sidechain-pump"
  | "tape-crush"
  | "lofi-vinyl"
  | "surgical-dehum"
  | "demud-highs";

export interface PromptSuggestionChip {
  id: string;
  label: string;
  prompt: string;
  mode: "build" | "edit";
  editId?: EditPatchId;
  tag: string;
}

export const PROMPT_SUGGESTION_CHIPS: PromptSuggestionChip[] = [
  {
    id: "tame-impala",
    label: '"Tame Impala psych"',
    prompt: "Tame Impala Currents psychedelic synth groove with swirling Small Stone phaser",
    mode: "build",
    tag: "PSYCH",
  },
  {
    id: "parcels-disco",
    label: '"Parcels disco funk"',
    prompt: "Parcels French-touch disco funk band with Nile Rodgers rhythm guitar and Wurlitzer",
    mode: "build",
    tag: "DISCO",
  },
  {
    id: "scenic-mesmerised",
    label: '"Scenic dreamy synth"',
    prompt: "Mesmerised by Scenic dreamy Balearic nu-disco synth arp with sunset reverb",
    mode: "build",
    tag: "SYNTH",
  },
  {
    id: "patch-phaser",
    label: "+ Small Stone phaser",
    prompt: "add swirling 4-stage Small Stone analog phaser and stereo chorus",
    mode: "edit",
    tag: "PATCH",
  },
];

/* -------------------------------------------------------------------------- */
/*  Compact programmatic OpenUI Lang builders (guarantees Groove preservation) */
/* -------------------------------------------------------------------------- */

type ControlSpec =
  | {
      kind: "Knob" | "Fader";
      stmt: string;
      varName: string;
      init: number;
      param: string;
      label: string;
      unit: string;
      min: number;
      max: number;
      step: number;
    }
  | {
      kind: "Toggle";
      stmt: string;
      varName: string;
      init: boolean;
      param: string;
      label: string;
      onLabel: string;
      offLabel: string;
    }
  | { kind: "Meter"; stmt: string; label: string; source: "input" | "output" | "gr" | "hum" };

interface ModuleBlock {
  stmt: string;
  id: string;
  name: string;
  accent: ModuleAccent;
  stageType: DspStageType;
  bypassVar: string;
  controls: ControlSpec[];
  note?: [stmt: string, tag: string, detail: string];
}

const K = (
  stmt: string,
  varName: string,
  init: number,
  param: string,
  label: string,
  unit: string,
  min: number,
  max: number,
  step: number,
): ControlSpec => ({ kind: "Knob", stmt, varName, init, param, label, unit, min, max, step });

const F = (
  stmt: string,
  varName: string,
  init: number,
  param: string,
  label: string,
  unit: string,
  min: number,
  max: number,
  step: number,
): ControlSpec => ({ kind: "Fader", stmt, varName, init, param, label, unit, min, max, step });

const T = (
  stmt: string,
  varName: string,
  init: boolean,
  param: string,
  label: string,
  onLabel: string,
  offLabel: string,
): ControlSpec => ({ kind: "Toggle", stmt, varName, init, param, label, onLabel, offLabel });

const M = (
  stmt: string,
  label: string,
  source: "input" | "output" | "gr" | "hum",
): ControlSpec => ({
  kind: "Meter",
  stmt,
  label,
  source,
});

const mod = (
  stmt: string,
  id: string,
  name: string,
  accent: ModuleAccent,
  stageType: DspStageType,
  bypassVar: string,
  controls: ControlSpec[],
  note?: [stmt: string, tag: string, detail: string],
): ModuleBlock => ({ stmt, id, name, accent, stageType, bypassVar, controls, note });

function renderModuleLines(m: ModuleBlock): string[] {
  const lines: string[] = [`${m.bypassVar} = false`];
  const ctrlIds: string[] = [];
  const ctrlLines: string[] = [];
  for (const c of m.controls) {
    ctrlIds.push(c.stmt);
    if (c.kind === "Knob" || c.kind === "Fader") {
      lines.push(`${c.varName} = ${c.init}`);
      ctrlLines.push(
        `${c.stmt} = ${c.kind}("${c.param}", "${c.label}", "${c.unit}", ${c.min}, ${c.max}, ${c.step}, ${c.varName})`,
      );
    } else if (c.kind === "Toggle") {
      lines.push(`${c.varName} = ${c.init}`);
      ctrlLines.push(
        `${c.stmt} = Toggle("${c.param}", "${c.label}", "${c.onLabel}", "${c.offLabel}", ${c.varName})`,
      );
    } else if (c.kind === "Meter") {
      ctrlLines.push(`${c.stmt} = Meter("${c.label}", "${c.source}")`);
    }
  }
  lines.push(
    `${m.stmt} = Module("${m.id}", "${m.name}", "${m.accent}", "${m.stageType}", ${m.bypassVar}, [${ctrlIds.join(", ")}])`,
    ...ctrlLines,
  );
  if (m.note) lines.push(`${m.note[0]} = Note("${m.note[1]}", "${m.note[2]}")`);
  return lines;
}

function renderRootLine(
  title: string,
  subtitle: string,
  tag: string,
  modules: string[],
  notes: string[],
  source?: string,
): string {
  const sourceArg = source ? `, ${source}` : "";
  return `root = Rack(${JSON.stringify(title)}, ${JSON.stringify(subtitle)}, ${JSON.stringify(tag)}, [${modules.join(", ")}], [${notes.join(", ")}]${sourceArg})`;
}

function buildFullRack(
  title: string,
  subtitle: string,
  tag: string,
  modules: ModuleBlock[],
  opts?: { extraNotes?: Array<[string, string, string]>; grooveLine?: string },
): string {
  const modIds = modules.map((m) => m.stmt);
  const noteIds = [
    ...(opts?.extraNotes?.map((n) => n[0]) ?? []),
    ...modules.flatMap((m) => (m.note ? [m.note[0]] : [])),
  ];
  const lines = [
    renderRootLine(title, subtitle, tag, modIds, noteIds, opts?.grooveLine ? "groove" : undefined),
  ];
  if (opts?.grooveLine) lines.push(opts.grooveLine);
  for (const m of modules) lines.push(...renderModuleLines(m));
  for (const [stmt, nTag, detail] of opts?.extraNotes ?? []) {
    lines.push(`${stmt} = Note("${nTag}", "${detail}")`);
  }
  return lines.join("\n");
}

const outMod = (name = "MASTER OUT", gain = 1.5, accent: ModuleAccent = "amber") =>
  mod("modOut", "output", name, accent, "gain", "$bypassOut", [
    F("fOut", "$outputGain", gain, "gain", "MASTER", "dB", -12, 12, 0.5),
    M("mIn", "INPUT", "input"),
    M("mOut", "OUTPUT", "output"),
  ]);

export const STARTER_PODCAST_PROGRAM = buildFullRack(
  "Podcast Voice Rescue",
  "60Hz hum stripped, boxy mud carved, vocal locked forward",
  "48kHz · RESCUE",
  [
    mod(
      "modHpf",
      "hpf",
      "HPF-145",
      "amber",
      "highpass",
      "$bypassHpf",
      [
        K("kHpf", "$hpfFreq", 145, "freq", "CUTOFF", "Hz", 20, 500, 1),
        M("mHum", "60Hz ATTEN", "hum"),
      ],
      ["noteHpf", "HPF 145Hz · 24dB", "Wiped 60Hz + 120Hz AC mains buzz"],
    ),
    mod(
      "modEq",
      "eq",
      "CONSOLE EQ-3",
      "emerald",
      "eq3",
      "$bypassEq",
      [
        K("kLow", "$lowGain", -10, "lowGain", "180Hz MUD", "dB", -14, 12, 0.5),
        K("kMidFreq", "$midFreq", 2600, "midFreq", "PRES FREQ", "Hz", 300, 4500, 50),
        K("kMidGain", "$midGain", 6, "midGain", "PRESENCE", "dB", -12, 12, 0.5),
        K("kHigh", "$highGain", -0.5, "highGain", "AIR SHELF", "dB", -12, 12, 0.5),
      ],
      ["noteEq", "180Hz -10dB", "Carved boxy mud, lifted +6dB vocal clarity"],
    ),
    mod(
      "modComp",
      "comp",
      "OPTO-2A",
      "cyan",
      "compressor",
      "$bypassComp",
      [
        K("kThresh", "$compThreshold", -18, "threshold", "THRESH", "dB", -42, 0, 1),
        K("kRatio", "$compRatio", 3.2, "ratio", "RATIO", ":1", 1, 12, 0.2),
        M("mGr", "GAIN RED", "gr"),
      ],
      ["noteComp", "OPTO 3.2:1", "Locked broadcast voice dynamics smoothly"],
    ),
    outMod("MASTER OUT", 0),
  ],
);

// Distinct from an explicitly chosen blank bus so switching back to a song can restore its preset.
export const AUTO_INPUT_PROGRAM = buildFullRack("Studio input", "Current audio", "AUDIO", [
  outMod("MASTER OUT", 0),
]);

export const CLEAN_SCRATCH_PROGRAM = buildFullRack(
  "Clean Studio Bus",
  "Empty 500-series rack. Type a sound or beat below.",
  "48kHz · CLEAN",
  [outMod("MASTER OUT", 0)],
  { extraNotes: [["noteStart", "CLEAN BUS", "Type any sound, beat, or click a red fault pin"]] },
);

/* -------------------------------------------------------------------------- */
/*  Root AST Inspector + Groove-Preserving Patch Splicers                     */
/* -------------------------------------------------------------------------- */

export interface ParsedRootShape {
  title: string;
  subtitle: string;
  modules: string[];
  notes: string[];
  source?: string;
}

export function inspectRackRoot(program: string): ParsedRootShape {
  const fallback: ParsedRootShape = {
    title: "Studio DSP Rack",
    subtitle: "Live OpenUI audio chain",
    modules: [],
    notes: [],
  };
  const m = program.match(
    /^root\s*=\s*Rack\(\s*"([^"]*)"\s*,\s*"([^"]*)"\s*,\s*"([^"]*)"\s*,\s*\[([^\]]*)\](?:\s*,\s*\[([^\]]*)\])?(?:\s*,\s*([A-Za-z_][\w]*))?\s*\)/m,
  );
  if (!m) return fallback;
  const splitIds = (raw?: string) =>
    (raw ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter((s) => /^[A-Za-z_][\w]*$/.test(s));
  return {
    title: m[1] || fallback.title,
    subtitle: m[2] || fallback.subtitle,
    modules: splitIds(m[4]),
    notes: splitIds(m[5]),
    source: m[6] || undefined,
  };
}

function spliceModule(modules: string[], id: string, atFront = false): string[] {
  if (modules.includes(id)) return [...modules];
  if (atFront) return [id, ...modules];
  const outIdx = modules.indexOf("modOut");
  return outIdx !== -1
    ? [...modules.slice(0, outIdx), id, ...modules.slice(outIdx)]
    : [...modules, id];
}

function splicePatch(
  currentProgram: string,
  titleSuffix: string,
  subtitle: string,
  tag: string,
  blocks: Array<{ mod: ModuleBlock; atFront?: boolean }>,
): string {
  const shape = inspectRackRoot(currentProgram);
  const baseTitle = shape.title.split(" · ")[0] ?? shape.title;
  let nextModules = [...shape.modules];
  const nextNotes = [...shape.notes];
  const lines: string[] = [];

  for (const { mod: block, atFront } of blocks) {
    nextModules = spliceModule(nextModules, block.stmt, atFront);
    if (block.note && !nextNotes.includes(block.note[0])) nextNotes.push(block.note[0]);
    lines.push(...renderModuleLines(block));
  }

  return [
    renderRootLine(
      `${baseTitle} · ${titleSuffix}`,
      subtitle,
      tag,
      nextModules,
      nextNotes,
      shape.source,
    ),
    ...lines,
  ].join("\n");
}

function parseExplicitFreqHz(prompt: string): number | null {
  const khz = prompt.match(/(\d+(?:\.\d+)?)\s*khz\b/i);
  if (khz?.[1]) return Math.round(Number(khz[1]) * 1000);
  const hz = prompt.match(/(\d+(?:\.\d+)?)\s*hz\b/i);
  if (hz?.[1]) return Math.round(Number(hz[1]));
  return null;
}

/* -------------------------------------------------------------------------- */
/*  Reusable Offline/Fallback Module Templates                                */
/* -------------------------------------------------------------------------- */

const MOD = {
  amRadio: () =>
    mod(
      "modRadio",
      "radio",
      "AM-94",
      "vermilion",
      "bandpass",
      "$bypassRadio",
      [
        K("kRadioFreq", "$radioFreq", 1350, "freq", "AM CENTER", "Hz", 400, 3200, 25),
        K("kRadioQ", "$radioQ", 2.4, "q", "RESONANCE", "Q", 0.8, 6, 0.1),
        K("kRadioMix", "$radioMix", 84, "mix", "AM BAND", "%", 0, 100, 1),
        K("kRadioGrit", "$radioDrive", 48, "drive", "XFMR GRIT", "%", 0, 100, 1),
      ],
      ["noteRadio", "AM 1.35kHz", "Patched 90s AM bandpass + carbon grit"],
    ),
  delay: (ms = 145, fb = 46, name = "TAPE ECHO") =>
    mod(
      "modDelay",
      "delay",
      name,
      "violet",
      "delay",
      "$bypassDelay",
      [
        K("kDelayMs", "$delayMs", ms, "time", "DELAY TIME", "ms", 20, 850, 5),
        K("kDelayFb", "$delayFb", fb, "feedback", "FEEDBACK", "%", 0, 80, 1),
        K("kDelayDamp", "$delayDamp", 3200, "damp", "DAMPING", "Hz", 600, 10000, 100),
        F("kDelayMix", "$delayMix", 38, "mix", "ECHO MIX", "%", 0, 100, 1),
      ],
      ["noteDelay", `DELAY ${ms}ms`, "Spliced feedback DelayNode mid-loop"],
    ),
  reverb: (decay = 2.6, name = "LEX HALL") =>
    mod(
      "modReverb",
      "reverb",
      name,
      "violet",
      "reverb",
      "$bypassReverb",
      [
        K("kRevDecay", "$revDecay", decay, "decay", "DECAY", "s", 0.4, 6, 0.2),
        K("kRevPre", "$revPredelay", 22, "predelay", "PRE-DELAY", "ms", 0, 140, 2),
        K("kRevDamp", "$revDamp", 6400, "damp", "DAMPING", "Hz", 1500, 14000, 100),
        F("kRevMix", "$revMix", 36, "mix", "WET MIX", "%", 0, 100, 1),
      ],
      ["noteReverb", `HALL ${decay}s`, "Stereo ConvolverNode hall reverb"],
    ),
  chorus: () =>
    mod(
      "modChorus",
      "chorus",
      "BBD CHORUS",
      "cyan",
      "chorus",
      "$bypassChorus",
      [
        K("kChorusRate", "$chorusRate", 1.2, "rate", "LFO RATE", "Hz", 0.1, 5.5, 0.1),
        K("kChorusDepth", "$chorusDepth", 60, "depth", "DEPTH", "%", 0, 100, 1),
        K("kChorusTone", "$chorusTone", 9600, "tone", "BBD TONE", "Hz", 1800, 15000, 100),
        F("kChorusMix", "$chorusMix", 48, "mix", "CHORUS MIX", "%", 0, 100, 1),
      ],
      ["noteChorus", "CHORUS 1.2Hz", "Quadrature stereo BBD modulation"],
    ),
  phaser: (rate = 0.42, feedback = 62, mix = 66, name = "SMALL STONE") =>
    mod(
      "modPhaser",
      "phaser",
      name,
      "violet",
      "phaser",
      "$bypassPhaser",
      [
        K("kPhaserRate", "$phaserRate", rate, "rate", "SWEEP RATE", "Hz", 0.08, 4.5, 0.05),
        K("kPhaserDepth", "$phaserDepth", 76, "depth", "SWEEP DEPTH", "%", 0, 100, 1),
        K("kPhaserFb", "$phaserFb", feedback, "feedback", "COLOR RES", "%", 0, 80, 1),
        F("kPhaserMix", "$phaserMix", mix, "mix", "PHASE MIX", "%", 0, 100, 1),
      ],
      ["notePhaser", `PHASER ${rate}Hz`, "4-stage cascading allpass analog swirl"],
    ),
  tremolo: (rate = 1.95, depth = 48, stereo = 15, name = "PULSE PUMP") =>
    mod(
      "modTremolo",
      "tremolo",
      name,
      "cyan",
      "tremolo",
      "$bypassTremolo",
      [
        K("kTremRate", "$tremRate", rate, "rate", "PULSE HZ", "Hz", 0.3, 10, 0.05),
        K("kTremDepth", "$tremDepth", depth, "depth", "DEPTH", "%", 0, 100, 1),
        K("kTremStereo", "$tremStereo", stereo, "stereo", "STEREO PAN", "%", 0, 100, 1),
        F("kTremMix", "$tremMix", 74, "mix", "PULSE MIX", "%", 0, 100, 1),
      ],
      [
        "noteTremolo",
        stereo <= 25 ? `PUMP ${rate}Hz` : `AUTOPAN ${rate}Hz`,
        stereo <= 25
          ? "French-touch rhythmic sidechain breath"
          : "Wide psychedelic stereo auto-pan",
      ],
    ),
  tape: (drive = 72) =>
    mod(
      "modTape",
      "tape",
      "TAPE-88",
      "vermilion",
      "saturator",
      "$bypassTape",
      [
        K("kTapeDrive", "$tapeDrive", drive, "drive", "TAPE DRIVE", "%", 0, 100, 1),
        K("kTapeTone", "$tapeTone", 8200, "tone", "HEAD SILK", "Hz", 2000, 16000, 100),
      ],
      ["noteTape", `TAPE ${drive}%`, "Warm asymmetric tape harmonics"],
    ),
  lofi: () =>
    mod(
      "modLofi",
      "lofi",
      "VINYL DECK",
      "violet",
      "lofi",
      "$bypassLofi",
      [
        T("tCrackle", "$lofiCrackle", true, "crackle", "VINYL DUST", "DUST ON", "CLEAN"),
        K("kLofiTape", "$lofiDrive", 64, "drive", "TAPE WARM", "%", 0, 100, 1),
        K("kLofiTone", "$lofiTone", 3600, "tone", "WARM LP", "Hz", 1200, 10000, 100),
      ],
      ["noteLofi", "LO-FI DECK", "Vinyl dust crackle & warm 3.6kHz LP"],
    ),
  notch: (hz: number) =>
    mod(
      `modNotch${hz}`,
      `notch${hz}`,
      `NOTCH ${hz}Hz`,
      "vermilion",
      "notch",
      `$bypassNotch${hz}`,
      [
        K(
          `kNotch${hz}Freq`,
          `$notch${hz}Freq`,
          hz,
          "freq",
          "NOTCH HZ",
          "Hz",
          Math.min(40, hz),
          Math.max(240, hz),
          0.5,
        ),
        K(`kNotch${hz}Q`, `$notch${hz}Q`, 9.5, "q", "SHARPNESS", "Q", 2, 18, 0.5),
        M(`mNotch${hz}Hum`, "60Hz ATTEN", "hum"),
      ],
      [`noteNotch${hz}`, `NOTCH ${hz}Hz`, "Surgical Q=9.5 mains hum notch"],
    ),
};

export function buildFaultPinPatch(
  currentProgram: string,
  fault: Pick<AudioFaultPin, "hz" | "label" | "faultKind"> &
    Partial<Pick<AudioFaultPin, "fixDeltaDb" | "id">>,
): string {
  const hz = Math.max(40, Math.min(12000, Math.round(fault.hz)));

  if (fault.faultKind === "hum") {
    return splicePatch(
      currentProgram,
      `${hz}Hz Notch`,
      `Surgical ${hz}Hz notch spliced at input`,
      "48kHz · SURGICAL",
      [{ mod: MOD.notch(hz), atFront: true }],
    );
  }
  if (fault.faultKind === "thin") {
    // A low shelf is at half of its dB gain at the corner frequency.
    const shelf = Math.min(12, 2 * (fault.fixDeltaDb ?? 3) + 0.2);
    return splicePatch(currentProgram, "Warm Body", `Low shelf at ${hz} Hz`, "48kHz · SURGICAL", [
      {
        mod: mod(
          "modBodyShelf",
          "body_shelf",
          "WARM BODY",
          "amber",
          "lowshelf",
          "$bypassBodyShelf",
          [
            K("kBodyFreq", "$bodyFreq", hz, "freq", "SHELF HZ", "Hz", 80, 420, 5),
            K("kBodyGain", "$bodyGain", shelf, "gain", "BODY BOOST", "dB", -12, 12, 0.1),
          ],
          ["noteBodyShelf", `BODY +${shelf}dB`, `Low shelf at ${hz} Hz`],
        ),
      },
    ]);
  }

  const freqLabel = hz >= 1000 ? `${(hz / 1000).toFixed(1)}k` : `${hz}Hz`;
  // A pin specifies a minimum change. One control step clears the threshold after
  // Web Audio's float32 rounding. Preserve exact dB values on manual EQ requests.
  const target = fault.fixDeltaDb ?? (fault.faultKind === "mud" ? -7.5 : -6.5);
  const gainDb = Math.max(-15, Math.min(12, target + (fault.id ? Math.sign(target) * 0.1 : 0)));
  const tagWord =
    gainDb > 0
      ? "BOOST"
      : fault.faultKind === "mud"
        ? "DE-MUD"
        : fault.faultKind === "sibilance"
          ? "DE-ESS"
          : "DE-HARSH";
  const qVal = fault.faultKind === "sibilance" ? 3.8 : 2.8;
  return splicePatch(
    currentProgram,
    `${tagWord} ${freqLabel}`,
    `${gainDb} dB at ${freqLabel}`,
    "48kHz · SURGICAL",
    [
      {
        mod: mod(
          `modFix${hz}`,
          `fix_${hz}`,
          `${tagWord} ${freqLabel}`,
          "emerald",
          "peaking",
          `$bypassFix${hz}`,
          [
            K(
              `kFix${hz}Freq`,
              `$fix${hz}Freq`,
              hz,
              "freq",
              "TARGET HZ",
              "Hz",
              Math.max(40, Math.round(hz * 0.45)),
              Math.min(12000, Math.round(hz * 1.9)),
              hz >= 1000 ? 50 : 5,
            ),
            K(`kFix${hz}Gain`, `$fix${hz}Gain`, gainDb, "gain", "GAIN", "dB", -15, 12, 0.1),
            K(`kFix${hz}Q`, `$fix${hz}Q`, qVal, "q", "BAND Q", "Q", 0.8, 10, 0.2),
          ],
          [`noteFix${hz}`, `${tagWord} ${freqLabel}`, `${gainDb} dB at ${freqLabel}`],
        ),
      },
    ],
  );
}

export function buildEditModePatch(currentProgram: string, patchId: EditPatchId): string {
  switch (patchId) {
    case "am-radio":
      return splicePatch(
        currentProgram,
        "90s AM Radio",
        "Narrowband 1.35kHz AM resonator wired live",
        "48kHz · PATCHED",
        [{ mod: MOD.amRadio() }],
      );
    case "canyon-echo":
      return splicePatch(
        currentProgram,
        "Slapback Echo",
        "Feedback DelayNode + damping wired live",
        "48kHz · PATCHED",
        [{ mod: MOD.delay() }],
      );
    case "hall-reverb":
      return splicePatch(
        currentProgram,
        "Studio Hall",
        "Stereo algorithmic ConvolverNode hall reverb",
        "48kHz · PATCHED",
        [{ mod: MOD.reverb() }],
      );
    case "stereo-chorus":
      return splicePatch(
        currentProgram,
        "BBD Chorus",
        "Quadrature-LFO stereo analog chorus",
        "48kHz · PATCHED",
        [{ mod: MOD.chorus() }],
      );
    case "analog-phaser":
      return splicePatch(
        currentProgram,
        "Small Stone Phaser",
        "4-stage analog allpass phase swirl wired live",
        "48kHz · PHASER",
        [{ mod: MOD.phaser() }],
      );
    case "sidechain-pump":
      return splicePatch(
        currentProgram,
        "Sidechain Pump",
        "Beat-synced French-touch breathing pulse wired live",
        "48kHz · PULSE",
        [{ mod: MOD.tremolo(1.95, 52, 0, "FRENCH PUMP") }],
      );
    case "tape-crush":
      return splicePatch(
        currentProgram,
        "Tape Crush",
        "Hot 2-inch tape saturation wired live",
        "48kHz · PATCHED",
        [{ mod: MOD.tape(78) }],
      );
    case "lofi-vinyl":
      return splicePatch(
        currentProgram,
        "Lo-Fi Vinyl",
        "Dusty vinyl crackle + warm tape saturation",
        "48kHz · LO-FI",
        [{ mod: MOD.lofi() }],
      );
    case "surgical-dehum":
      return buildFaultPinPatch(currentProgram, { hz: 60, label: "60Hz HUM", faultKind: "hum" });
    case "demud-highs":
      return buildFaultPinPatch(currentProgram, { hz: 180, label: "180Hz MUD", faultKind: "mud" });
  }
}

export function rackForScore(score: CompiledGrooveSpec, description = "Local reference") {
  return buildFullRack(
    score.title,
    description,
    `${score.bpm} BPM · ${score.meter ?? "4/4"}`,
    [outMod("MASTER OUT", 0)],
    { grooveLine: grooveStatement(score) },
  );
}

export function rackForSong(
  score: CompiledGrooveSpec,
  song: NonNullable<ReturnType<typeof findSong>>,
  prompt = "",
) {
  const defaults =
    song.id === "mesmerised" || song.id === "tieduprightnow" || song.id === "one-more-time"
      ? [MOD.tremolo(score.bpm / 60, 25, 8, "DISCO PULSE"), MOD.chorus()]
      : score.drumStyle === "none"
        ? [MOD.reverb(1.8, "RECITAL ROOM")]
        : score.drumStyle === "trap"
          ? [MOD.tape(18)]
          : [MOD.tape(12)];
  const text = prompt.toLowerCase().replace(song.title.toLowerCase(), "");
  const effects = new Map(defaults.map((m) => [m.stageType, m]));
  const commands = [
    ["reverb|hall|plate", MOD.reverb(/\b(huge|cathedral|canyon)\b/.test(text) ? 4.2 : 2.6)],
    ["echo|delay", MOD.delay(/\b(canyon|huge)\b/.test(text) ? 310 : 140, 46)],
    ["phaser|phase|small stone", MOD.phaser()],
    ["tape|saturation|drive", MOD.tape(42)],
    [
      "tremolo|autopan|sidechain",
      MOD.tremolo(Number((score.bpm / 60).toFixed(2)), 45, /autopan/.test(text) ? 90 : 8),
    ],
    [
      "stereo chorus|chorus effect|chorus pedal|(?:add|with|plus|use) (?:a |the )?chorus",
      MOD.chorus(),
    ],
    ["lo-?fi|vinyl", MOD.lofi()],
  ] as const;
  for (const [names, mod] of commands) {
    const term = `(?:The )?(?:${names})\\b`;
    const negative = mod.stageType === "chorus" ? "(?:the )?(?:stereo )?chorus\\b" : term;
    if (
      new RegExp(`\\b(?:without|no|remove|disable|bypass|drop|turn off) ${negative}`, "i").test(
        text,
      )
    )
      effects.delete(mod.stageType);
    else if (new RegExp(`\\b${term}`, "i").test(text)) effects.set(mod.stageType, mod);
  }
  if (/\b(?:dry|no effects|without (?:any )?(?:effects|fx)|no fx)\b/.test(text)) effects.clear();
  return buildFullRack(
    score.title,
    song.hook,
    `${score.bpm} BPM · ${score.meter}`,
    [...effects.values(), outMod("MASTER OUT", 0)],
    { grooveLine: grooveStatement(score) },
  );
}

function unavailable(message: string, isEdit = false) {
  return { code: "", isEdit, unavailable: message };
}

/** Local offline fallback compiler when OpenUI Gateway is unavailable. */
export function resolveDemoOpenUIResponse(input: {
  prompt: string;
  currentProgram?: string | null;
  mode?: "build" | "edit" | "arrange";
  editId?: EditPatchId;
  performance?: GroovePerformance;
}): {
  code: string;
  isEdit: boolean;
  kind?: "catalog" | "sketch" | "rack" | "patch" | "arrangement";
  unavailable?: string;
} {
  const { prompt, currentProgram, mode, editId } = input;
  const lower = prompt.toLowerCase();

  if (editId && currentProgram?.trim()) {
    return { code: buildEditModePatch(currentProgram, editId), isEdit: true };
  }

  if (mode === "arrange") {
    const code = currentProgram && arrangementPatch(currentProgram, prompt);
    return code
      ? { code, isEdit: true, kind: "arrangement" }
      : unavailable(
          wantsPassage(prompt)
            ? "That passage isn’t available in this take. Pick a section in Songs."
            : "I couldn’t apply that change to this score. Your take is unchanged.",
          true,
        );
  }
  if (currentProgram && mode === "edit") {
    const fault = faultForPrompt(prompt);
    if (fault)
      return { isEdit: true, kind: "patch", code: buildFaultPinPatch(currentProgram, fault) };
    const hz = parseExplicitFreqHz(prompt);
    if (
      hz &&
      /\b(boost|cut|trim|attenuate|raise|lift|reduce|dip|increase|decrease)\b/.test(lower)
    ) {
      const amount = lower.match(/([+-]?\d+(?:\.\d+)?)\s*db\b/)?.[1];
      const boost = /\b(boost|raise|lift|increase)\b/.test(lower);
      const db = (boost ? 1 : -1) * Math.abs(Number(amount ?? 3));
      return {
        isEdit: true,
        kind: "patch",
        code: buildFaultPinPatch(currentProgram, {
          hz,
          label: `${hz}Hz`,
          faultKind: hz < 350 ? "mud" : "harsh",
          fixDeltaDb: db,
        }),
      };
    }
    const code = toggleEffect(currentProgram, prompt);
    if (code !== null)
      return code
        ? { code, isEdit: true, kind: "patch" }
        : unavailable("That effect isn’t on this rack. Your take is unchanged.", true);
  }
  const song = findSong(prompt);
  if (song && mode !== "edit") {
    if (requestedPassage(song, lower.replace(song.title.toLowerCase(), "")) === "missing")
      return unavailable(
        "That section isn't in the local score. Pick an available passage in Songs.",
      );
    const score = arrangeSong(song, prompt, input.performance);
    return { isEdit: false, kind: "catalog", code: rackForSong(score, song, prompt) };
  }
  if (/(apollo|capsule|astronaut|spacesuit|helmet|nasa)/.test(lower)) {
    return {
      isEdit: false,
      code: buildFullRack(
        "1969 Apollo Capsule",
        "Apollo S-band bandpass, visor cavity ring, tight capsule echo",
        "48kHz · APOLLO TX",
        [
          mod(
            "modCommBp",
            "comm_bp",
            "APOLLO BP",
            "cyan",
            "bandpass",
            "$bypassCommBp",
            [
              K("kCommFreq", "$commFreq", 1180, "freq", "CENTER", "Hz", 450, 3200, 20),
              K("kCommQ", "$commQ", 2.6, "q", "NARROW Q", "Q", 0.7, 7, 0.1),
              K("kCommMix", "$commMix", 94, "mix", "COMM MIX", "%", 0, 100, 1),
            ],
            ["noteComm", "BP 1.18kHz", "Narrow headset transducer bandwidth"],
          ),
          mod(
            "modVisorPeak",
            "visor_ring",
            "VISOR CAVITY",
            "amber",
            "peaking",
            "$bypassVisor",
            [
              K("kVisorFreq", "$visorFreq", 1850, "freq", "CAVITY HZ", "Hz", 600, 3400, 25),
              K("kVisorGain", "$visorGain", 8.5, "gain", "RING PEAK", "dB", -12, 14, 0.5),
              K("kVisorQ", "$visorQ", 4.2, "q", "CAVITY Q", "Q", 1, 10, 0.2),
            ],
            ["noteVisor", "RING +8.5dB", "Hollow acrylic visor cavity resonance"],
          ),
          MOD.delay(36, 44, "CAPSULE ECHO"),
          MOD.tape(62),
          outMod("CAPCOM OUT", 2.5, "emerald"),
        ],
      ),
    };
  }

  if (/(drive[- ]?thru|intercom|megaphone|bullhorn)/.test(lower)) {
    return {
      isEdit: false,
      code: buildFullRack(
        "Drive-Thru Intercom",
        "3-inch horn cone, overdriven amp, concrete lane slap & AGC",
        "48kHz · INTERCOM",
        [
          mod(
            "modHornHpf",
            "horn_hpf",
            "HORN HPF",
            "amber",
            "highpass",
            "$bypassHornHpf",
            [K("kHornHpf", "$hornHpfFreq", 420, "freq", "BASS CUT", "Hz", 120, 900, 10)],
            ["noteHorn", "HPF 420Hz", "Stripped lows for tiny 3-inch horn"],
          ),
          MOD.amRadio(),
          MOD.tape(76),
          MOD.delay(28, 32, "LANE SLAP"),
          mod("modAgcComp", "agc_comp", "AGC SQUASH", "emerald", "compressor", "$bypassAgc", [
            K("kAgcThresh", "$agcThresh", -28, "threshold", "THRESH", "dB", -42, 0, 1),
            K("kAgcRatio", "$agcRatio", 8.5, "ratio", "RATIO", ":1", 1, 14, 0.5),
            M("mGr", "GAIN RED", "gr"),
          ]),
        ],
      ),
    };
  }

  if (/(through a wall|next room|neighbor|behind a door)/.test(lower)) {
    return {
      isEdit: false,
      code: buildFullRack(
        "Through A Wall",
        "Stacked 24dB drywall low-pass filters, 135Hz wall thump & hall tail",
        "48kHz · MUFFLED",
        [
          mod(
            "modWallLp1",
            "wall_lp1",
            "DRYWALL LP1",
            "cyan",
            "lowpass",
            "$bypassWallLp1",
            [K("kWallLp1Freq", "$wallLp1Freq", 420, "freq", "CUTOFF 1", "Hz", 160, 4500, 20)],
            ["noteWall", "2× LP 24dB", "Stacked twin low-pass filters absorb highs"],
          ),
          mod("modWallLp2", "wall_lp2", "WALL 24DB LP", "violet", "lowpass", "$bypassWallLp2", [
            K("kWallLp2Freq", "$wallLp2Freq", 740, "freq", "CUTOFF 2", "Hz", 200, 6000, 20),
          ]),
          mod("modWallThump", "wall_thump", "WALL THUMP", "amber", "peaking", "$bypassWallThump", [
            K("kThumpFreq", "$thumpFreq", 135, "freq", "RESONANCE", "Hz", 60, 400, 5),
            K("kThumpGain", "$thumpGain", 6.5, "gain", "THUMP", "dB", -12, 12, 0.5),
          ]),
          MOD.delay(48, 36, "HALLWAY TAIL"),
          outMod("NEXT ROOM", 3.5),
        ],
      ),
    };
  }

  if (mode === "edit" && currentProgram?.trim()) {
    const blocks: Array<{ mod: ModuleBlock; atFront?: boolean }> = [];
    if (/\b(notch|60\s*hz|50\s*hz|hum)\b/.test(lower))
      blocks.push({ mod: MOD.notch(parseExplicitFreqHz(prompt) ?? 60), atFront: true });
    if (/(radio|am |90s|telephone|bandpass)/.test(lower)) blocks.push({ mod: MOD.amRadio() });
    if (/(lofi|lo-fi|vinyl|crackle)/.test(lower)) blocks.push({ mod: MOD.lofi() });
    else if (/(tape|warm|crush|saturat|drive|analog|tube)/.test(lower))
      blocks.push({ mod: MOD.tape(66) });
    if (/(delay|echo|slapback|canyon)/.test(lower))
      blocks.push({ mod: MOD.delay(/(canyon|huge)/.test(lower) ? 310 : 140, 46) });
    if (/(phaser|small stone|swirl|phase)/.test(lower)) blocks.push({ mod: MOD.phaser() });
    if (/(tremolo|autopan|auto-pan|sidechain|pump|pulse)/.test(lower))
      blocks.push({
        mod: MOD.tremolo(
          2.0,
          54,
          /(autopan|auto-pan|pan)/.test(lower) ? 95 : 10,
          /(autopan|auto-pan|pan)/.test(lower) ? "STEREO PAN" : "FRENCH PUMP",
        ),
      });
    if (/(chorus|shimmer|80s|ensemble)/.test(lower)) blocks.push({ mod: MOD.chorus() });
    if (/(reverb|hall|plate|cathedral|space)/.test(lower))
      blocks.push({ mod: MOD.reverb(/(cathedral|huge|church)/.test(lower) ? 4.2 : 2.6) });

    if (blocks.length > 0) {
      return {
        isEdit: true,
        code: splicePatch(
          currentProgram,
          "Live Patch",
          `Mid-loop splice: ${prompt.replace(/"/g, "'").slice(0, 48)}`,
          "48kHz · PATCHED",
          blocks,
        ),
      };
    }

    const hz = parseExplicitFreqHz(prompt);
    if (hz) {
      const kind = hz <= 90 ? "hum" : hz <= 320 ? "mud" : hz >= 5500 ? "sibilance" : "harsh";
      return {
        isEdit: true,
        code: buildFaultPinPatch(currentProgram, { hz, label: `${hz}Hz`, faultKind: kind }),
      };
    }
    return unavailable("I couldn’t match that edit locally. Your rack is unchanged.", true);
  }

  const missingSong =
    "No local score for that title. Choose a song, import a reference or try again online.";
  if (namedReference(prompt)) return unavailable(missingSong);

  if (isMusicPrompt(prompt) || /kitchen|chillwave|8bit|arcade/.test(lower)) {
    const { score, palette } = createSketch(prompt, input.performance);
    const blocks =
      palette === "psych"
        ? [
            MOD.phaser(0.38, 66, 68, "SMALL STONE"),
            MOD.chorus(),
            MOD.tape(54),
            MOD.reverb(3, "PSYCH HALL"),
          ]
        : palette === "disco"
          ? [
              MOD.phaser(0.4, 44, 34, "DISCO PHASE"),
              MOD.tremolo(Number((score.bpm / 60).toFixed(2)), 36, 12, "FRENCH PUMP"),
              MOD.tape(32),
              MOD.reverb(2.2, "STUDIO PLATE"),
            ]
          : palette === "scenic"
            ? [
                MOD.chorus(),
                MOD.tremolo(Number((score.bpm / 60).toFixed(2)), 44, 24, "SUNSET PUMP"),
                MOD.delay(256, 44, "BALEARIC ECHO"),
                MOD.reverb(3.4, "SUNSET HALL"),
              ]
            : palette === "neon"
              ? [MOD.chorus(), MOD.delay(210, 25), MOD.reverb(2.4)]
              : [palette === "lofi" ? MOD.lofi() : MOD.tape(28), MOD.delay(108, 22, "ROOM SLAP")];
    return {
      isEdit: false,
      kind: "sketch",
      code: buildFullRack(
        score.title,
        `Original sketch · ${score.instrument} and ${score.drumStyle}`,
        `${score.bpm} BPM · ${score.meter}`,
        [...blocks, outMod("MASTER OUT", 0)],
        { grooveLine: grooveStatement(score) },
      ),
    };
  }

  if (/(reverb|cathedral|hall|church|dreamy|chorus|shimmer|80s)/.test(lower)) {
    return {
      isEdit: false,
      code: buildFullRack(
        "Cathedral Shimmer Hall",
        "Quadrature BBD stereo chorus into 4.2s stereo convolution hall",
        "48kHz · SPACE",
        [
          mod("modEq", "eq", "SILK EQ-3", "emerald", "eq3", "$bypassEq", [
            K("kLow", "$lowGain", 1.5, "lowGain", "WARMTH", "dB", -12, 12, 0.5),
            K("kMidFreq", "$midFreq", 2400, "midFreq", "AIR HZ", "Hz", 400, 4500, 50),
            K("kMidGain", "$midGain", 2, "midGain", "PRESENCE", "dB", -12, 12, 0.5),
            K("kHigh", "$highGain", 3, "highGain", "SHEEN", "dB", -12, 12, 0.5),
          ]),
          MOD.chorus(),
          MOD.reverb(4.2, "CATHEDRAL"),
          outMod(),
        ],
      ),
    };
  }

  if (mode !== "edit" && EFFECTS.test(prompt)) {
    const patch = resolveDemoOpenUIResponse({
      prompt,
      mode: "edit",
      currentProgram: CLEAN_SCRATCH_PROGRAM,
    });
    if (patch.code)
      return {
        isEdit: false,
        kind: "rack",
        code: mergeStatements(CLEAN_SCRATCH_PROGRAM, patch.code),
      };
  }
  if (/podcast|voice|hum|mud|nois|de-ess|rescue|mic/.test(lower))
    return { isEdit: false, kind: "rack", code: STARTER_PODCAST_PROGRAM };
  return unavailable(missingSong);
}

export function extractStatementIds(program: string): string[] {
  const ids: string[] = [];
  for (const rawLine of program.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("//") || line.startsWith("#")) continue;
    const match = line.match(/^(\$?[A-Za-z_][\w]*)\s*=/);
    if (match?.[1]) ids.push(match[1]);
  }
  return ids;
}

export function extractPatchedStateLiterals(patch: string): Record<string, number | boolean> {
  const out: Record<string, number | boolean> = {};
  for (const rawLine of patch.split(/\r?\n/)) {
    const line = rawLine.trim();
    const num = line.match(/^(\$[A-Za-z_][\w]*)\s*=\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (num?.[1] && num[2] !== undefined) {
      out[num[1]] = Number(num[2]);
      continue;
    }
    const bool = line.match(/^(\$[A-Za-z_][\w]*)\s*=\s*(true|false)\s*$/);
    if (bool?.[1] && bool[2]) out[bool[1]] = bool[2] === "true";
  }
  return out;
}
