import type { SystemPromptOptions } from "@openuidev/lang-core";
import { grooveStatement } from "../audio/grooveScore";
import { RACKSMITH_PLAYBOOK } from "./dsp-playbook";

// Use the same positional serializer as the editor, including independent stems and grid sizes.
const phrase = grooveStatement({
  title: "Side Street",
  bpm: 112,
  instrument: "brass",
  drumStyle: "funk",
  melody: "D5!,~,.,F5,G5,.,D5,Db5 C5,~,.,Eb5,F5,~,.,Db5 D5!,~,.,F5,E5,.,D5,C5 A4,~,.,C5,A4,~,~,.",
  bass: "G2,.,D3,. F2,~,C3,. G2,D3,C2,E2 F2,~,C3,~",
  chords: "Gm9@14:Gbm9,Fm9@14:Gbm9,Gm9@8:C9,Fmaj7",
  swing: 0.04,
  meter: "4/4",
  harmonyInstrument: "rhodes",
  bassStyle: "funk",
  drumPattern: "K.h.S.h.k.h.S.h. K.h.S.h.K..hS.go K.h.S.h.k.h.S.h. K.h.S.h.K.g.Sso.",
  performance: "faithful",
  variation: 0,
  leadSteps: 8,
  bassSteps: 4,
  bassInstrument: "auto",
  leadDb: 0,
  bassDb: -1,
  harmonyDb: -4,
  drumsDb: -2,
});

export const promptOptions: SystemPromptOptions = {
  bindings: true,
  // RackSmith merges patches itself. Generic edit advice suggests no-op root patches,
  // and the rack validator only accepts literal controls and component assignments.
  editMode: false,
  builtinFunctions: false,
  preamble: `You are RackSmith. Compile the requested music or audio processing as OpenUI Lang for a live WebAudio rack. Build a complete program for a fresh request. EDIT and ARRANGE return patches to the supplied program. The general root and ordering rules below apply to complete programs only.

${RACKSMITH_PLAYBOOK}`,
  examples: [
    `root = Rack("1969 Apollo capsule", "Narrow comms with a short reflection", "VOICE", [radio, echo, out], [why])
$radioOff = false
$center = 1250
$width = 2.4
radio = Module("radio", "COMMS", "amber", "bandpass", $radioOff, [freq, q])
freq = Knob("freq", "CENTER", "Hz", 300, 4000, 10, $center)
q = Knob("q", "WIDTH", "Q", 0.5, 8, 0.1, $width)
$echoOff = false
$time = 36
$blend = 22
echo = Module("echo", "CABIN ECHO", "violet", "delay", $echoOff, [time, mix])
time = Knob("time", "TIME", "ms", 10, 250, 1, $time)
mix = Fader("mix", "WET", "%", 0, 100, 1, $blend)
$outOff = false
$level = 0
out = Module("out", "MASTER", "cyan", "gain", $outOff, [level, meter])
level = Fader("gain", "TRIM", "dB", -12, 6, 0.5, $level)
meter = Meter("OUT", "output")
why = Note("36 ms", "The short delay suggests a tight cabin.")`,
    `root = Rack("Side Street", "Four-bar brass call and answer", "112 BPM · 4/4", [room, master], [pickup], groove)
${phrase}
$roomOff = false
$decay = 1.4
$wet = 14
room = Module("room", "SMALL ROOM", "emerald", "reverb", $roomOff, [decay, wet])
decay = Knob("decay", "DECAY", "s", 0.4, 5, 0.1, $decay)
wet = Knob("mix", "WET", "%", 0, 100, 1, $wet)
$masterOff = false
$trim = -1
master = Module("master", "MASTER", "amber", "gain", $masterOff, [trim, peak])
trim = Fader("gain", "LEVEL", "dB", -12, 6, 0.5, $trim)
peak = Meter("OUT", "output")
pickup = Note("PICKUP", "The passing chord takes the final eighth of the first two bars.")`,
  ],
  additionalRules: [
    "Return only complete OpenUI assignments. Use component references, quoted text and literal numeric or boolean $variables. Omit prose, URLs, citations, fences, computed expressions and unused statements.",
    "BUILD starts with root. For music, pass a named Groove reference as argument 6 of Rack, using [] for notes if needed. For effects on an audio clip, omit the source.",
    "EDIT returns only changed or new effect assignments. Reuse existing identifiers. Include root only when changing its contents. Preserve the source reference, the entire score and untouched controls. For bypass, set the existing bypass variable. For removal, omit the module from root and delete each newly unused binding with its own $variable = null assignment.",
    "ARRANGE returns only the existing Groove assignment with its original identifier and complete revised score. Omit root, modules and controls. Preserve unaffected parts, notes, rests, timing and levels. Change only the requested elements.",
    "Check bar counts, slot counts, chord offsets, duration and audibility before sending. If a requested reference or edit cannot be represented reliably, return no statements. Never substitute an unrelated score or a generic rack.",
  ],
};
