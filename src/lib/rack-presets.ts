export type PresetRackId = "clean-podcast" | "warm-analog" | "broadcast-voice";
export type EditPatchId =
  | "am-radio"
  | "canyon-echo"
  | "hall-reverb"
  | "stereo-chorus"
  | "tape-crush"
  | "lofi-vinyl"
  | "surgical-dehum"
  | "demud-highs";

export interface PromptSuggestionChip {
  id: string;
  label: string;
  prompt: string;
  mode: "build" | "edit";
  presetId?: PresetRackId;
  editId?: EditPatchId;
  tag: string;
}

/** One compact non-wrapping row of 4 inspiring creative prompts (music beats + freeform worlds + live edits) */
export const PROMPT_SUGGESTION_CHIPS: PromptSuggestionChip[] = [
  {
    id: "overcooked-music",
    label: '"overcooked music"',
    prompt: "overcooked frantic kitchen jazz beat",
    mode: "build",
    tag: "BEAT",
  },
  {
    id: "apollo-capsule",
    label: '"1969 Apollo capsule"',
    prompt: "1969 Apollo capsule",
    mode: "build",
    tag: "GRAPH",
  },
  {
    id: "patch-am",
    label: "+ warm 90s AM radio",
    prompt: "add warm 90s AM radio bandpass resonator mid-loop",
    mode: "edit",
    editId: "am-radio",
    tag: "PATCH",
  },
  {
    id: "patch-echo",
    label: "+ canyon slapback delay",
    prompt: "add warm canyon slapback delay echo mid-loop",
    mode: "edit",
    editId: "canyon-echo",
    tag: "PATCH",
  },
];

export const PRESET_PROGRAMS: Record<PresetRackId, string> = {
  "clean-podcast": [
    `root = Rack("Podcast Voice Rescue", "60Hz hum stripped, boxy mud carved, vocal locked forward", "48kHz · RESCUE", [modHpf, modEq, modComp, modOut], [noteHpf, noteEq, noteComp])`,
    `$bypassHpf = false`,
    `$hpfFreq = 145`,
    `modHpf = Module("hpf", "HPF-145", "amber", "highpass", $bypassHpf, [kHpf, mHum])`,
    `kHpf = Knob("freq", "CUTOFF", "Hz", 20, 500, 1, $hpfFreq)`,
    `mHum = Meter("60Hz ATTEN", "hum")`,
    `$bypassEq = false`,
    `$lowGain = -10`,
    `$midFreq = 2600`,
    `$midGain = 6`,
    `$highGain = -0.5`,
    `modEq = Module("eq", "CONSOLE EQ-3", "emerald", "eq3", $bypassEq, [kLow, kMidFreq, kMidGain, kHigh])`,
    `kLow = Knob("lowGain", "180Hz MUD", "dB", -14, 12, 0.5, $lowGain)`,
    `kMidFreq = Knob("midFreq", "PRES FREQ", "Hz", 300, 4500, 50, $midFreq)`,
    `kMidGain = Knob("midGain", "PRESENCE", "dB", -12, 12, 0.5, $midGain)`,
    `kHigh = Knob("highGain", "AIR SHELF", "dB", -12, 12, 0.5, $highGain)`,
    `$bypassComp = false`,
    `$compThreshold = -18`,
    `$compRatio = 3.2`,
    `modComp = Module("comp", "OPTO-2A", "cyan", "compressor", $bypassComp, [kThresh, kRatio, mGr])`,
    `kThresh = Knob("threshold", "THRESH", "dB", -42, 0, 1, $compThreshold)`,
    `kRatio = Knob("ratio", "RATIO", ":1", 1, 12, 0.2, $compRatio)`,
    `mGr = Meter("GAIN RED", "gr")`,
    `$bypassOut = false`,
    `$outputGain = 1.5`,
    `modOut = Module("output", "MASTER OUT", "amber", "gain", $bypassOut, [kOut, mIn, mOut])`,
    `kOut = Knob("gain", "MAKEUP", "dB", -12, 12, 0.5, $outputGain)`,
    `mIn = Meter("INPUT", "input")`,
    `mOut = Meter("OUTPUT", "output")`,
    `noteHpf = Note("HPF 145Hz · 24dB", "Wiped 60Hz + 120Hz AC mains buzz")`,
    `noteEq = Note("180Hz -10dB", "Carved boxy mud, lifted +6dB vocal clarity")`,
    `noteComp = Note("OPTO 3.2:1", "Locked broadcast voice dynamics smoothly")`,
  ].join("\n"),

  "warm-analog": [
    `root = Rack("Warm Analog Console", "Restored low body, tamed 3.4kHz bite, saturated on 2-inch tape", "48kHz · ANALOG", [modEq, modTape, modComp, modOut], [noteBody, noteTape, noteGlue])`,
    `$bypassEq = false`,
    `$lowGain = 5.5`,
    `$midFreq = 3400`,
    `$midGain = -6`,
    `$highGain = -1.5`,
    `modEq = Module("eq", "PULTEX EQ", "emerald", "eq3", $bypassEq, [kLow, kMidFreq, kMidGain, kHigh])`,
    `kLow = Knob("lowGain", "180Hz BODY", "dB", -14, 12, 0.5, $lowGain)`,
    `kMidFreq = Knob("midFreq", "BRITTLE HZ", "Hz", 300, 4500, 50, $midFreq)`,
    `kMidGain = Knob("midGain", "TAME BITE", "dB", -12, 12, 0.5, $midGain)`,
    `kHigh = Knob("highGain", "SILK TOP", "dB", -12, 12, 0.5, $highGain)`,
    `$bypassTape = false`,
    `$tapeDrive = 52`,
    `$tapeTone = 9800`,
    `modTape = Module("tape", "TAPE-88", "vermilion", "saturator", $bypassTape, [kTapeDrive, kTapeTone, mTapeIn])`,
    `kTapeDrive = Knob("drive", "TAPE DRIVE", "%", 0, 100, 1, $tapeDrive)`,
    `kTapeTone = Knob("tone", "HEAD SILK", "Hz", 2400, 16000, 100, $tapeTone)`,
    `mTapeIn = Meter("INPUT", "input")`,
    `$bypassComp = false`,
    `$compThreshold = -16`,
    `$compRatio = 2.6`,
    `modComp = Module("comp", "VARIMU GLUE", "cyan", "compressor", $bypassComp, [kThresh, kRatio, mGr])`,
    `kThresh = Knob("threshold", "THRESH", "dB", -42, 0, 1, $compThreshold)`,
    `kRatio = Knob("ratio", "RATIO", ":1", 1, 12, 0.2, $compRatio)`,
    `mGr = Meter("GAIN RED", "gr")`,
    `$bypassOut = false`,
    `$outputGain = 2`,
    `modOut = Module("output", "CONSOLE OUT", "amber", "gain", $bypassOut, [kOut, mOut])`,
    `kOut = Knob("gain", "MAKEUP", "dB", -12, 12, 0.5, $outputGain)`,
    `mOut = Meter("OUTPUT", "output")`,
    `noteBody = Note("180Hz +5.5dB", "Rebuilt missing chest warmth & tamed 3.4kHz")`,
    `noteTape = Note("TAPE 52%", "Asymmetric even harmonics soften transients")`,
    `noteGlue = Note("GLUE 2.6:1", "Gentle bus leveling preserves acoustic tail")`,
  ].join("\n"),

  "broadcast-voice": [
    `root = Rack("FM Broadcast Chain", "Tight sub filter, chesty announcer presence, assertive FM limiter", "48kHz · ON-AIR", [modHpf, modEq, modTape, modComp], [noteHpf, noteAir, noteFm])`,
    `$bypassHpf = false`,
    `$hpfFreq = 115`,
    `modHpf = Module("hpf", "HPF-115", "amber", "highpass", $bypassHpf, [kHpf, mHum])`,
    `kHpf = Knob("freq", "LOW CUT", "Hz", 20, 500, 1, $hpfFreq)`,
    `mHum = Meter("60Hz ATTEN", "hum")`,
    `$bypassEq = false`,
    `$lowGain = 2.5`,
    `$midFreq = 2900`,
    `$midGain = 4.5`,
    `$highGain = 2.5`,
    `modEq = Module("eq", "ON-AIR EQ", "emerald", "eq3", $bypassEq, [kLow, kMidFreq, kMidGain, kHigh])`,
    `kLow = Knob("lowGain", "CHEST", "dB", -14, 12, 0.5, $lowGain)`,
    `kMidFreq = Knob("midFreq", "CLARITY HZ", "Hz", 300, 4500, 50, $midFreq)`,
    `kMidGain = Knob("midGain", "CLARITY", "dB", -12, 12, 0.5, $midGain)`,
    `kHigh = Knob("highGain", "AIR SHELF", "dB", -12, 12, 0.5, $highGain)`,
    `$bypassTape = false`,
    `$tapeDrive = 30`,
    `$tapeTone = 12500`,
    `modTape = Module("tape", "TUBE PRE", "violet", "saturator", $bypassTape, [kTapeDrive, kTapeTone])`,
    `kTapeDrive = Knob("drive", "TUBE WARM", "%", 0, 100, 1, $tapeDrive)`,
    `kTapeTone = Knob("tone", "SILK LP", "Hz", 3000, 16000, 100, $tapeTone)`,
    `$bypassComp = false`,
    `$compThreshold = -26`,
    `$compRatio = 6.5`,
    `$compMakeup = 4`,
    `modComp = Module("comp", "FM LIMITER", "cyan", "compressor", $bypassComp, [kThresh, kRatio, kMakeup, mGr])`,
    `kThresh = Knob("threshold", "THRESH", "dB", -42, 0, 1, $compThreshold)`,
    `kRatio = Knob("ratio", "RATIO", ":1", 1, 12, 0.2, $compRatio)`,
    `kMakeup = Knob("makeup", "MAKEUP", "dB", -6, 12, 0.5, $compMakeup)`,
    `mGr = Meter("GAIN RED", "gr")`,
    `noteHpf = Note("HPF 115Hz", "Eliminated proximity rumble & AC hum")`,
    `noteAir = Note("2.9kHz +4.5dB", "Announcer vocal cut-through & air")`,
    `noteFm = Note("LIMIT 6.5:1", "Broadcast loudness density")`,
  ].join("\n"),
};

/** Clean unity-gain empty bus for "Start From Scratch" mode */
export const CLEAN_SCRATCH_PROGRAM = [
  `root = Rack("Clean Studio Bus", "Empty 500-series rack — type any sound below to build your chain from scratch", "48kHz · CLEAN", [modOut], [noteStart])`,
  `$bypassOut = false`,
  `$outputGain = 0`,
  `modOut = Module("output", "MASTER OUT", "amber", "gain", $bypassOut, [kOut, mIn, mOut])`,
  `kOut = Knob("gain", "MAKEUP", "dB", -12, 12, 0.5, $outputGain)`,
  `mIn = Meter("INPUT", "input")`,
  `mOut = Meter("OUTPUT", "output")`,
  `noteStart = Note("CLEAN CANVAS", "Type any sound or click a red fault pin above to wire live modules")`,
].join("\n");

/* -------------------------------------------------------------------------- */
/*  Bespoke Freeform Creative DSP World Graphs (compiled dynamically!)        */
/* -------------------------------------------------------------------------- */

const CREATIVE_WORLD_PROGRAMS = {
  apolloCapsule: [
    `root = Rack("1969 Apollo Capsule", "Apollo S-band bandpass, hollow visor cavity ring, tight capsule echo", "48kHz · APOLLO TX", [modCommBp, modVisorPeak, modHelmetDelay, modSbandTx, modOut], [noteComm, noteVisor, noteSlap])`,
    `$bypassCommBp = false`,
    `$commFreq = 1180`,
    `$commQ = 2.6`,
    `$commMix = 94`,
    `modCommBp = Module("comm_bp", "APOLLO BP", "cyan", "bandpass", $bypassCommBp, [kCommFreq, kCommQ, kCommMix])`,
    `kCommFreq = Knob("freq", "CENTER", "Hz", 450, 3200, 20, $commFreq)`,
    `kCommQ = Knob("q", "NARROW Q", "Q", 0.7, 7, 0.1, $commQ)`,
    `kCommMix = Knob("mix", "COMM MIX", "%", 0, 100, 1, $commMix)`,
    `$bypassVisor = false`,
    `$visorFreq = 1850`,
    `$visorGain = 8.5`,
    `$visorQ = 4.2`,
    `modVisorPeak = Module("visor_ring", "VISOR CAVITY", "amber", "peaking", $bypassVisor, [kVisorFreq, kVisorGain, kVisorQ])`,
    `kVisorFreq = Knob("freq", "CAVITY HZ", "Hz", 600, 3400, 25, $visorFreq)`,
    `kVisorGain = Knob("gain", "RING PEAK", "dB", -12, 14, 0.5, $visorGain)`,
    `kVisorQ = Knob("q", "CAVITY Q", "Q", 1, 10, 0.2, $visorQ)`,
    `$bypassHelmetDelay = false`,
    `$helmetMs = 36`,
    `$helmetFb = 44`,
    `$helmetMix = 38`,
    `modHelmetDelay = Module("helmet_echo", "CAPSULE ECHO", "violet", "delay", $bypassHelmetDelay, [kHelmetMs, kHelmetFb, kHelmetMix])`,
    `kHelmetMs = Knob("time", "DELAY", "ms", 12, 480, 2, $helmetMs)`,
    `kHelmetFb = Knob("feedback", "FEEDBACK", "%", 0, 80, 1, $helmetFb)`,
    `kHelmetMix = Knob("mix", "ECHO MIX", "%", 0, 100, 1, $helmetMix)`,
    `$bypassSbandTx = false`,
    `$sbandDrive = 62`,
    `$sbandTone = 3400`,
    `modSbandTx = Module("sband_tx", "S-BAND TX", "vermilion", "saturator", $bypassSbandTx, [kSbandDrive, kSbandTone])`,
    `kSbandDrive = Knob("drive", "TX CRUNCH", "%", 0, 100, 1, $sbandDrive)`,
    `kSbandTone = Knob("tone", "HF ROLLOFF", "Hz", 1600, 12000, 100, $sbandTone)`,
    `$bypassOut = false`,
    `$outputGain = 2.5`,
    `modOut = Module("output", "CAPCOM OUT", "emerald", "gain", $bypassOut, [kOut, mOut])`,
    `kOut = Knob("gain", "GAIN", "dB", -12, 12, 0.5, $outputGain)`,
    `mOut = Meter("OUTPUT", "output")`,
    `noteComm = Note("BP 1.18kHz", "Narrow headset transducer bandwidth")`,
    `noteVisor = Note("RING +8.5dB", "Hollow acrylic visor cavity resonance")`,
    `noteSlap = Note("DELAY 36ms", "Internal capsule bounce + S-band crunch")`,
  ].join("\n"),

  driveThruSpeaker: [
    `root = Rack("Drive-Thru Intercom", "Tiny 3-inch horn cone, overdriven amp, concrete lane slap & AGC squash", "48kHz · INTERCOM", [modHornHpf, modHornBp, modAmpSat, modLaneDelay, modAgcComp], [noteHorn, noteAmp, noteLane])`,
    `$bypassHornHpf = false`,
    `$hornHpfFreq = 420`,
    `modHornHpf = Module("horn_hpf", "HORN HPF", "amber", "highpass", $bypassHornHpf, [kHornHpf, mIn])`,
    `kHornHpf = Knob("freq", "BASS CUT", "Hz", 120, 900, 10, $hornHpfFreq)`,
    `mIn = Meter("INPUT", "input")`,
    `$bypassHornBp = false`,
    `$hornFreq = 1680`,
    `$hornQ = 2.8`,
    `$hornMix = 92`,
    `modHornBp = Module("horn_bp", "3-INCH HORN", "cyan", "bandpass", $bypassHornBp, [kHornFreq, kHornQ, kHornMix])`,
    `kHornFreq = Knob("freq", "HORN HZ", "Hz", 500, 3800, 25, $hornFreq)`,
    `kHornQ = Knob("q", "HORN Q", "Q", 0.8, 7, 0.1, $hornQ)`,
    `kHornMix = Knob("mix", "HORN MIX", "%", 0, 100, 1, $hornMix)`,
    `$bypassAmpSat = false`,
    `$ampDrive = 76`,
    `$ampTone = 3600`,
    `modAmpSat = Module("amp_sat", "INTERCOM AMP", "vermilion", "saturator", $bypassAmpSat, [kAmpDrive, kAmpTone])`,
    `kAmpDrive = Knob("drive", "OVERDRIVE", "%", 0, 100, 1, $ampDrive)`,
    `kAmpTone = Knob("tone", "CONE LP", "Hz", 1500, 10000, 100, $ampTone)`,
    `$bypassLaneDelay = false`,
    `$laneMs = 28`,
    `$laneFb = 32`,
    `$laneMix = 28`,
    `modLaneDelay = Module("lane_slap", "LANE SLAP", "violet", "delay", $bypassLaneDelay, [kLaneMs, kLaneFb, kLaneMix])`,
    `kLaneMs = Knob("time", "BOUNCE", "ms", 10, 220, 2, $laneMs)`,
    `kLaneFb = Knob("feedback", "DECAY", "%", 0, 75, 1, $laneFb)`,
    `kLaneMix = Knob("mix", "WET MIX", "%", 0, 100, 1, $laneMix)`,
    `$bypassAgc = false`,
    `$agcThresh = -28`,
    `$agcRatio = 8.5`,
    `$agcMakeup = 4`,
    `modAgcComp = Module("agc_comp", "AGC SQUASH", "emerald", "compressor", $bypassAgc, [kAgcThresh, kAgcRatio, kAgcMakeup, mGr])`,
    `kAgcThresh = Knob("threshold", "THRESH", "dB", -42, 0, 1, $agcThresh)`,
    `kAgcRatio = Knob("ratio", "RATIO", ":1", 1, 14, 0.5, $agcRatio)`,
    `kAgcMakeup = Knob("makeup", "MAKEUP", "dB", -6, 12, 0.5, $agcMakeup)`,
    `mGr = Meter("GAIN RED", "gr")`,
    `noteHorn = Note("HPF+BP 1.7k", "Stripped lows & focused 3-inch horn cone")`,
    `noteAmp = Note("DRIVE 76%", "Clipped weathered intercom transistor stage")`,
    `noteLane = Note("SLAP 28ms", "Asphalt drive-thru bounce + 8.5:1 AGC")`,
  ].join("\n"),

  throughAWall: [
    `root = Rack("Through A Wall", "Stacked 24dB/oct drywall low-pass filters, 135Hz wall thump & hallway tail", "48kHz · MUFFLED", [modWallLp1, modWallLp2, modWallThump, modHallDelay, modOut], [noteWall, noteThump, noteHall])`,
    `$bypassWallLp1 = false`,
    `$wallLp1Freq = 420`,
    `$wallLp1Q = 0.8`,
    `modWallLp1 = Module("wall_lp1", "DRYWALL LP1", "cyan", "lowpass", $bypassWallLp1, [kWallLp1Freq, kWallLp1Q])`,
    `kWallLp1Freq = Knob("freq", "CUTOFF 1", "Hz", 160, 4500, 20, $wallLp1Freq)`,
    `kWallLp1Q = Knob("q", "SLOPE Q", "Q", 0.5, 4, 0.1, $wallLp1Q)`,
    `$bypassWallLp2 = false`,
    `$wallLp2Freq = 740`,
    `$wallLp2Q = 0.7`,
    `modWallLp2 = Module("wall_lp2", "WALL 24DB LP", "violet", "lowpass", $bypassWallLp2, [kWallLp2Freq, kWallLp2Q])`,
    `kWallLp2Freq = Knob("freq", "CUTOFF 2", "Hz", 200, 6000, 20, $wallLp2Freq)`,
    `kWallLp2Q = Knob("q", "DAMP Q", "Q", 0.5, 4, 0.1, $wallLp2Q)`,
    `$bypassWallThump = false`,
    `$thumpFreq = 135`,
    `$thumpGain = 6.5`,
    `modWallThump = Module("wall_thump", "WALL THUMP", "amber", "peaking", $bypassWallThump, [kThumpFreq, kThumpGain])`,
    `kThumpFreq = Knob("freq", "RESONANCE", "Hz", 60, 400, 5, $thumpFreq)`,
    `kThumpGain = Knob("gain", "THUMP", "dB", -12, 12, 0.5, $thumpGain)`,
    `$bypassHallDelay = false`,
    `$hallMs = 48`,
    `$hallFb = 36`,
    `$hallMix = 32`,
    `modHallDelay = Module("hall_tail", "HALLWAY TAIL", "emerald", "delay", $bypassHallDelay, [kHallMs, kHallFb, kHallMix])`,
    `kHallMs = Knob("time", "ROOM MS", "ms", 15, 350, 5, $hallMs)`,
    `kHallFb = Knob("feedback", "TAIL FB", "%", 0, 75, 1, $hallFb)`,
    `kHallMix = Knob("mix", "HALL MIX", "%", 0, 100, 1, $hallMix)`,
    `$bypassOut = false`,
    `$outputGain = 3.5`,
    `modOut = Module("output", "NEXT ROOM", "amber", "gain", $bypassOut, [kOut, mOut])`,
    `kOut = Knob("gain", "LEVEL", "dB", -12, 12, 0.5, $outputGain)`,
    `mOut = Meter("OUTPUT", "output")`,
    `noteWall = Note("2x LP 24dB", "Stacked twin low-pass filters absorb highs")`,
    `noteThump = Note("135Hz +6.5dB", "Structural stud resonance leaks bass")`,
    `noteHall = Note("HALL 48ms", "Muted adjacent-room ambient smear")`,
  ].join("\n"),

  underwaterCanyon: [
    `root = Rack("Underwater Canyon Echo", "Submerged resonant low-pass, watery 260Hz bloom & 320ms damped canyon delay", "48kHz · SUBMERGED", [modSubLp, modWaterPeak, modCanyonDelay, modPressSat, modOut], [noteSub, noteCanyon, notePress])`,
    `$bypassSubLp = false`,
    `$subLpFreq = 560`,
    `$subLpQ = 2.6`,
    `modSubLp = Module("sub_lp", "SUBMERGE LP", "cyan", "lowpass", $bypassSubLp, [kSubLpFreq, kSubLpQ])`,
    `kSubLpFreq = Knob("freq", "DEPTH LP", "Hz", 180, 4500, 20, $subLpFreq)`,
    `kSubLpQ = Knob("q", "WATER Q", "Q", 0.6, 7, 0.1, $subLpQ)`,
    `$bypassWaterPeak = false`,
    `$waterFreq = 250`,
    `$waterGain = 5.5`,
    `modWaterPeak = Module("water_bloom", "HYDRO BLOOM", "emerald", "peaking", $bypassWaterPeak, [kWaterFreq, kWaterGain])`,
    `kWaterFreq = Knob("freq", "BLOOM HZ", "Hz", 90, 900, 10, $waterFreq)`,
    `kWaterGain = Knob("gain", "BLOOM", "dB", -12, 12, 0.5, $waterGain)`,
    `$bypassCanyonDelay = false`,
    `$canyonMs = 320`,
    `$canyonFb = 62`,
    `$canyonDamp = 1400`,
    `$canyonMix = 52`,
    `modCanyonDelay = Module("canyon_echo", "CANYON ECHO", "violet", "delay", $bypassCanyonDelay, [kCanyonMs, kCanyonFb, kCanyonDamp, kCanyonMix])`,
    `kCanyonMs = Knob("time", "ECHO TIME", "ms", 40, 900, 10, $canyonMs)`,
    `kCanyonFb = Knob("feedback", "REPEATS", "%", 0, 82, 1, $canyonFb)`,
    `kCanyonDamp = Knob("damp", "DAMPING", "Hz", 500, 8000, 100, $canyonDamp)`,
    `kCanyonMix = Knob("mix", "WET MIX", "%", 0, 100, 1, $canyonMix)`,
    `$bypassPressSat = false`,
    `$pressDrive = 32`,
    `$pressTone = 2400`,
    `modPressSat = Module("press_sat", "HYDRO DRIVE", "amber", "saturator", $bypassPressSat, [kPressDrive, kPressTone])`,
    `kPressDrive = Knob("drive", "PRESSURE", "%", 0, 100, 1, $pressDrive)`,
    `kPressTone = Knob("tone", "WARM LP", "Hz", 1200, 8000, 100, $pressTone)`,
    `$bypassOut = false`,
    `$outputGain = 3`,
    `modOut = Module("output", "MASTER OUT", "amber", "gain", $bypassOut, [kOut, mOut])`,
    `kOut = Knob("gain", "GAIN", "dB", -12, 12, 0.5, $outputGain)`,
    `mOut = Meter("OUTPUT", "output")`,
    `noteSub = Note("LP 560Hz", "Resonant underwater high-frequency absorption")`,
    `noteCanyon = Note("ECHO 320ms", "62% damped recursive canyon feedback loop")`,
    `notePress = Note("BLOOM 250Hz", "Warm submerged pressure harmonics")`,
  ].join("\n"),
};

interface ParsedRootShape {
  title: string;
  subtitle: string;
  modules: string[];
  notes: string[];
  source?: string;
}

/** Extracts active module, note, and optional Groove source identifiers from an existing Rack root line */
export function inspectRackRoot(program: string): ParsedRootShape {
  const fallback: ParsedRootShape = {
    title: "Studio DSP Rack",
    subtitle: "Live OpenUI audio chain",
    modules: [],
    notes: [],
  };

  const rootMatch = program.match(
    /^root\s*=\s*Rack\(\s*"([^"]*)"\s*,\s*"([^"]*)"\s*,\s*"([^"]*)"\s*,\s*\[([^\]]*)\](?:\s*,\s*\[([^\]]*)\])?(?:\s*,\s*([A-Za-z_][\w]*))?\s*\)/m,
  );
  if (!rootMatch) return fallback;

  const splitIds = (raw?: string) =>
    (raw ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter((s) => /^[A-Za-z_][\w]*$/.test(s));

  return {
    title: rootMatch[1] || fallback.title,
    subtitle: rootMatch[2] || fallback.subtitle,
    modules: splitIds(rootMatch[4]),
    notes: splitIds(rootMatch[5]),
    source: rootMatch[6] || undefined,
  };
}

function insertModuleBeforeOutput(modules: string[], moduleId: string): string[] {
  if (modules.includes(moduleId)) return [...modules];
  const outIdx = modules.indexOf("modOut");
  if (outIdx !== -1) {
    return [...modules.slice(0, outIdx), moduleId, ...modules.slice(outIdx)];
  }
  return [...modules, moduleId];
}

function insertModuleAtFront(modules: string[], moduleId: string): string[] {
  if (modules.includes(moduleId)) return [...modules];
  return [moduleId, ...modules];
}

function appendUnique(list: string[], id: string): string[] {
  return list.includes(id) ? [...list] : [...list, id];
}

/** Extracts an explicit Hz / kHz number from free-text prompts (e.g. "60Hz", "3.4kHz", "180 hz") */
function parseExplicitFreqHz(prompt: string): number | null {
  const khzMatch = prompt.match(/(\d+(?:\.\d+)?)\s*khz\b/i);
  if (khzMatch) {
    return Math.round(Number(khzMatch[1]) * 1000);
  }
  const hzMatch = prompt.match(/(\d+(?:\.\d+)?)\s*hz\b/i);
  if (hzMatch) {
    return Math.round(Number(hzMatch[1]));
  }
  return null;
}

/**
 * Generates a surgical OpenUI Lang Edit-Mode patch for clicking a pulsing red Fault Pin
 * directly on the Spectrum Analyzer!
 */
export function buildFaultPinPatch(
  currentProgram: string,
  fault: { hz: number; label: string; faultKind: "hum" | "mud" | "harsh" | "sibilance" | "thin" },
): string {
  const shape = inspectRackRoot(currentProgram);
  const baseTitle = shape.title.split(" · ")[0];
  const hz = Math.max(40, Math.min(12000, Math.round(fault.hz)));

  if (fault.faultKind === "hum") {
    const modStmt = `modNotch${hz}`;
    const nextModules = insertModuleAtFront(shape.modules, modStmt);
    const noteStmt = `noteNotch${hz}`;
    const nextNotes = appendUnique(shape.notes, noteStmt);
    return [
      `root = Rack("${baseTitle} · ${hz}Hz Notch", "Live fault fix: surgical ${hz}Hz notch filter spliced at input", "48kHz · SURGICAL", [${nextModules.join(", ")}], [${nextNotes.join(", ")}])`,
      `$bypassNotch${hz} = false`,
      `$notch${hz}Freq = ${hz}`,
      `$notch${hz}Q = 9.5`,
      `${modStmt} = Module("notch${hz}", "NOTCH ${hz}Hz", "vermilion", "notch", $bypassNotch${hz}, [kNotch${hz}Freq, kNotch${hz}Q, mNotch${hz}Hum])`,
      `kNotch${hz}Freq = Knob("freq", "NOTCH HZ", "Hz", 40, 140, 0.5, $notch${hz}Freq)`,
      `kNotch${hz}Q = Knob("q", "SHARPNESS", "Q", 2, 18, 0.5, $notch${hz}Q)`,
      `mNotch${hz}Hum = Meter("60Hz ATTEN", "hum")`,
      `${noteStmt} = Note("NOTCH ${hz}Hz", "Surgical Q=9.5 notch eliminated mains hum")`,
    ].join("\n");
  }

  if (fault.faultKind === "thin") {
    const modStmt = "modBodyShelf";
    const nextModules = insertModuleBeforeOutput(shape.modules, modStmt);
    const noteStmt = "noteBodyShelf";
    const nextNotes = appendUnique(shape.notes, noteStmt);
    return [
      `root = Rack("${baseTitle} · Warm Body", "Live fault fix: warm 180Hz low-shelf boost spliced live", "48kHz · SURGICAL", [${nextModules.join(", ")}], [${nextNotes.join(", ")}])`,
      `$bypassBodyShelf = false`,
      `$bodyFreq = 190`,
      `$bodyGain = 6.5`,
      `${modStmt} = Module("body_shelf", "WARM BODY", "amber", "lowshelf", $bypassBodyShelf, [kBodyFreq, kBodyGain])`,
      `kBodyFreq = Knob("freq", "SHELF HZ", "Hz", 80, 420, 5, $bodyFreq)`,
      `kBodyGain = Knob("gain", "BODY BOOST", "dB", -12, 12, 0.5, $bodyGain)`,
      `${noteStmt} = Note("BODY +6.5dB", "Restored missing 190Hz low-end chest warmth")`,
    ].join("\n");
  }

  // Surgical peaking cut for mud / harshness / sibilance
  const freqLabel = hz >= 1000 ? `${(hz / 1000).toFixed(1)}k` : `${hz}Hz`;
  const tagWord =
    fault.faultKind === "mud" ? "DE-MUD" : fault.faultKind === "sibilance" ? "DE-ESS" : "DE-HARSH";
  const modStmt = `modFix${hz}`;
  const noteStmt = `noteFix${hz}`;
  const nextModules = insertModuleBeforeOutput(shape.modules, modStmt);
  const nextNotes = appendUnique(shape.notes, noteStmt);
  const cutDb = fault.faultKind === "mud" ? -7.5 : -6.5;
  const qVal = fault.faultKind === "sibilance" ? 3.8 : 2.8;
  const minHz = Math.max(60, Math.round(hz * 0.45));
  const maxHz = Math.min(12000, Math.round(hz * 1.9));

  return [
    `root = Rack("${baseTitle} · ${tagWord} ${freqLabel}", "Live fault fix: surgical ${cutDb}dB dip at ${freqLabel} spliced mid-loop", "48kHz · SURGICAL", [${nextModules.join(", ")}], [${nextNotes.join(", ")}])`,
    `$bypassFix${hz} = false`,
    `$fix${hz}Freq = ${hz}`,
    `$fix${hz}Gain = ${cutDb}`,
    `$fix${hz}Q = ${qVal}`,
    `${modStmt} = Module("fix_${hz}", "${tagWord} ${freqLabel}", "emerald", "peaking", $bypassFix${hz}, [kFix${hz}Freq, kFix${hz}Gain, kFix${hz}Q])`,
    `kFix${hz}Freq = Knob("freq", "TARGET HZ", "Hz", ${minHz}, ${maxHz}, ${hz >= 1000 ? 50 : 5}, $fix${hz}Freq)`,
    `kFix${hz}Gain = Knob("gain", "CUT GAIN", "dB", -15, 6, 0.5, $fix${hz}Gain)`,
    `kFix${hz}Q = Knob("q", "BAND Q", "Q", 0.8, 10, 0.2, $fix${hz}Q)`,
    `${noteStmt} = Note("${tagWord} ${freqLabel}", "Surgical ${cutDb}dB cut cleared detected spike")`,
  ].join("\n");
}

/**
 * Generates a minimal OpenUI Lang Edit-Mode patch that merges cleanly onto
 * ANY existing Rack program via `mergeStatements(currentProgram, patch)`!
 */
export function buildEditModePatch(
  currentProgram: string,
  patchId: EditPatchId,
): string {
  const shape = inspectRackRoot(currentProgram);
  const baseTitle = shape.title.split(" · ")[0];

  switch (patchId) {
    case "am-radio": {
      const nextModules = insertModuleBeforeOutput(shape.modules, "modRadio");
      const nextNotes = appendUnique(shape.notes, "noteRadio");
      return [
        `root = Rack("${baseTitle} · 90s AM Radio", "Mid-loop patch: narrowband 1.35kHz AM resonator wired live", "48kHz · PATCHED", [${nextModules.join(", ")}], [${nextNotes.join(", ")}])`,
        `$bypassRadio = false`,
        `$radioFreq = 1350`,
        `$radioQ = 2.4`,
        `$radioMix = 84`,
        `$radioDrive = 48`,
        `modRadio = Module("radio", "AM-94", "vermilion", "bandpass", $bypassRadio, [kRadioFreq, kRadioQ, kRadioMix, kRadioGrit])`,
        `kRadioFreq = Knob("freq", "AM CENTER", "Hz", 400, 3200, 25, $radioFreq)`,
        `kRadioQ = Knob("q", "RESONANCE", "Q", 0.8, 6, 0.1, $radioQ)`,
        `kRadioMix = Knob("mix", "AM BAND", "%", 0, 100, 1, $radioMix)`,
        `kRadioGrit = Knob("drive", "XFMR GRIT", "%", 0, 100, 1, $radioDrive)`,
        `noteRadio = Note("AM 1.35kHz", "Patched 90s AM bandpass + carbon grit live")`,
      ].join("\n");
    }

    case "canyon-echo": {
      const nextModules = insertModuleBeforeOutput(shape.modules, "modDelay");
      const nextNotes = appendUnique(shape.notes, "noteDelay");
      return [
        `root = Rack("${baseTitle} · Slapback Echo", "Mid-loop patch: feedback DelayNode + warm damping wired live", "48kHz · PATCHED", [${nextModules.join(", ")}], [${nextNotes.join(", ")}])`,
        `$bypassDelay = false`,
        `$delayMs = 145`,
        `$delayFb = 46`,
        `$delayDamp = 3200`,
        `$delayMix = 38`,
        `modDelay = Module("delay", "TAPE ECHO", "violet", "delay", $bypassDelay, [kDelayMs, kDelayFb, kDelayDamp, kDelayMix])`,
        `kDelayMs = Knob("time", "DELAY TIME", "ms", 20, 850, 5, $delayMs)`,
        `kDelayFb = Knob("feedback", "FEEDBACK", "%", 0, 80, 1, $delayFb)`,
        `kDelayDamp = Knob("damp", "DAMPING", "Hz", 600, 10000, 100, $delayDamp)`,
        `kDelayMix = Knob("mix", "ECHO MIX", "%", 0, 100, 1, $delayMix)`,
        `noteDelay = Note("DELAY 145ms", "Spliced real feedback DelayNode mid-loop")`,
      ].join("\n");
    }

    case "hall-reverb": {
      const nextModules = insertModuleBeforeOutput(shape.modules, "modReverb");
      const nextNotes = appendUnique(shape.notes, "noteReverb");
      return [
        `root = Rack("${baseTitle} · Studio Hall", "Mid-loop patch: stereo algorithmic ConvolverNode hall reverb", "48kHz · PATCHED", [${nextModules.join(", ")}], [${nextNotes.join(", ")}])`,
        `$bypassReverb = false`,
        `$revDecay = 2.6`,
        `$revPredelay = 22`,
        `$revDamp = 6400`,
        `$revMix = 36`,
        `modReverb = Module("reverb", "LEX HALL", "violet", "reverb", $bypassReverb, [kRevDecay, kRevPre, kRevDamp, kRevMix])`,
        `kRevDecay = Knob("decay", "DECAY", "s", 0.4, 6.0, 0.2, $revDecay)`,
        `kRevPre = Knob("predelay", "PRE-DELAY", "ms", 0, 140, 2, $revPredelay)`,
        `kRevDamp = Knob("damp", "DAMPING", "Hz", 1500, 14000, 100, $revDamp)`,
        `kRevMix = Knob("mix", "WET MIX", "%", 0, 100, 1, $revMix)`,
        `noteReverb = Note("HALL 2.6s", "Spliced real stereo ConvolverNode hall IR")`,
      ].join("\n");
    }

    case "stereo-chorus": {
      const nextModules = insertModuleBeforeOutput(shape.modules, "modChorus");
      const nextNotes = appendUnique(shape.notes, "noteChorus");
      return [
        `root = Rack("${baseTitle} · BBD Chorus", "Mid-loop patch: dual quadrature-LFO stereo analog chorus", "48kHz · PATCHED", [${nextModules.join(", ")}], [${nextNotes.join(", ")}])`,
        `$bypassChorus = false`,
        `$chorusRate = 1.2`,
        `$chorusDepth = 60`,
        `$chorusTone = 9600`,
        `$chorusMix = 48`,
        `modChorus = Module("chorus", "BBD CHORUS", "cyan", "chorus", $bypassChorus, [kChorusRate, kChorusDepth, kChorusTone, kChorusMix])`,
        `kChorusRate = Knob("rate", "LFO RATE", "Hz", 0.1, 5.5, 0.1, $chorusRate)`,
        `kChorusDepth = Knob("depth", "DEPTH", "%", 0, 100, 1, $chorusDepth)`,
        `kChorusTone = Knob("tone", "BBD TONE", "Hz", 1800, 15000, 100, $chorusTone)`,
        `kChorusMix = Knob("mix", "CHORUS MIX", "%", 0, 100, 1, $chorusMix)`,
        `noteChorus = Note("CHORUS 1.2Hz", "Spliced dual-LFO stereo BBD modulation")`,
      ].join("\n");
    }

    case "tape-crush": {
      const nextModules = insertModuleBeforeOutput(shape.modules, "modTape");
      const nextNotes = appendUnique(shape.notes, "noteTapeCrush");
      const hasComp = nextModules.includes("modComp");
      const lines = [
        `root = Rack("${baseTitle} · Tape Crush", "Mid-loop patch: hot 2-inch tape saturation + tight glue", "48kHz · PATCHED", [${nextModules.join(", ")}], [${nextNotes.join(", ")}])`,
        `$bypassTape = false`,
        `$tapeDrive = 78`,
        `$tapeTone = 7600`,
        `modTape = Module("tape", "TAPE-88", "vermilion", "saturator", $bypassTape, [kTapeDrive, kTapeTone, mTapeOut])`,
        `kTapeDrive = Knob("drive", "TAPE DRIVE", "%", 0, 100, 1, $tapeDrive)`,
        `kTapeTone = Knob("tone", "HEAD SILK", "Hz", 2000, 16000, 100, $tapeTone)`,
        `mTapeOut = Meter("OUTPUT", "output")`,
        `noteTapeCrush = Note("TAPE 78%", "Pushed asymmetric tape harmonics + HF silk")`,
      ];
      if (hasComp) {
        lines.push(`$compThreshold = -24`);
        lines.push(`$compRatio = 5.2`);
      }
      return lines.join("\n");
    }

    case "surgical-dehum": {
      return buildFaultPinPatch(currentProgram, {
        hz: 60,
        label: "60Hz HUM",
        faultKind: "hum",
      });
    }

    case "demud-highs": {
      const nextModules = insertModuleBeforeOutput(shape.modules, "modEq");
      const nextNotes = appendUnique(shape.notes, "noteDemud");
      const hasHpf = nextModules.includes("modHpf");
      const lines = [
        `root = Rack("${baseTitle} · De-Mud & Silk", "Mid-loop patch: carved 180Hz mud and smoothed brittle upper highs", "48kHz · PATCHED", [${nextModules.join(", ")}], [${nextNotes.join(", ")}])`,
        `$bypassEq = false`,
        `$lowGain = -7.5`,
        `$midFreq = 3200`,
        `$midGain = -3.5`,
        `$highGain = -4`,
        `modEq = Module("eq", "DE-MUD EQ", "emerald", "eq3", $bypassEq, [kLow, kMidFreq, kMidGain, kHigh])`,
        `kLow = Knob("lowGain", "180Hz MUD", "dB", -14, 12, 0.5, $lowGain)`,
        `kMidFreq = Knob("midFreq", "HARSH HZ", "Hz", 300, 4500, 50, $midFreq)`,
        `kMidGain = Knob("midGain", "TAME MID", "dB", -12, 12, 0.5, $midGain)`,
        `kHigh = Knob("highGain", "HIGH SILK", "dB", -12, 12, 0.5, $highGain)`,
        `noteDemud = Note("DE-MUD -7.5dB", "Scooped boxy 180Hz & softened harsh highs")`,
      ];
      if (hasHpf) {
        lines.push(`$hpfFreq = 105`);
      }
      return lines.join("\n");
    }

    case "lofi-vinyl": {
      const nextModules = insertModuleBeforeOutput(shape.modules, "modLofi");
      const nextNotes = appendUnique(shape.notes, "noteLofi");
      const hasEq = nextModules.includes("modEq");
      const lines = [
        `root = Rack("${baseTitle} · Lo-Fi Vinyl", "Mid-loop patch: dusty vinyl crackle + warm tape saturation wired live", "48kHz · LO-FI", [${nextModules.join(", ")}], [${nextNotes.join(", ")}])`,
        `$bypassLofi = false`,
        `$lofiCrackle = true`,
        `$lofiDrive = 64`,
        `$lofiTone = 3600`,
        `modLofi = Module("lofi", "VINYL DECK", "violet", "lofi", $bypassLofi, [tCrackle, kLofiTape, kLofiTone])`,
        `tCrackle = Toggle("crackle", "VINYL DUST", "DUST ON", "CLEAN", $lofiCrackle)`,
        `kLofiTape = Knob("drive", "TAPE WARM", "%", 0, 100, 1, $lofiDrive)`,
        `kLofiTone = Knob("tone", "WARM LP", "Hz", 1200, 10000, 100, $lofiTone)`,
        `noteLofi = Note("LO-FI DECK", "Engaged vinyl dust crackle & 3.6kHz warmth")`,
      ];
      if (hasEq) {
        lines.push(`$highGain = -5.5`);
      }
      return lines.join("\n");
    }
  }
}

/**
 * Smart freeform natural-language OpenUI Lang compiler for Demo Mode:
 * Parses arbitrary creative sound descriptions ("1969 Apollo capsule", "drive-thru speaker",
 * "through a wall", "underwater canyon echo", "surgical 60Hz hum notch + slapback delay", etc.)
 * into genuinely distinct, multi-stage dynamic WebAudio DSP graphs!
 */
export function resolveDemoOpenUIResponse(input: {
  prompt: string;
  currentProgram?: string | null;
  mode?: "build" | "edit";
  presetId?: PresetRackId;
  editId?: EditPatchId;
}): { code: string; isEdit: boolean } {
  const { prompt, currentProgram, mode, presetId, editId } = input;
  const lower = prompt.toLowerCase();

  // Explicit preset build button
  if (presetId && presetId in PRESET_PROGRAMS) {
    return { code: PRESET_PROGRAMS[presetId], isEdit: false };
  }

  // Explicit edit patch button
  if (editId && currentProgram && currentProgram.trim().length > 0) {
    return { code: buildEditModePatch(currentProgram, editId), isEdit: true };
  }

  // Full creative world builds — trigger full bespoke DSP topologies even if user is in Edit tab!
  if (/(apollo|capsule|astronaut|spacesuit|helmet|nasa|moon landing|capcom)/.test(lower)) {
    return { code: CREATIVE_WORLD_PROGRAMS.apolloCapsule, isEdit: false };
  }
  if (/(drive[- ]?thru|intercom|megaphone|bullhorn|pa speaker|fast food)/.test(lower)) {
    return { code: CREATIVE_WORLD_PROGRAMS.driveThruSpeaker, isEdit: false };
  }
  if (/(through a wall|next room|neighbor|club bathroom|behind a door|muffled wall)/.test(lower)) {
    return { code: CREATIVE_WORLD_PROGRAMS.throughAWall, isEdit: false };
  }
  if (/(underwater|submerge|ocean floor|aquarium)/.test(lower)) {
    return { code: CREATIVE_WORLD_PROGRAMS.underwaterCanyon, isEdit: false };
  }

  const hasExisting = Boolean(currentProgram && currentProgram.trim().length > 0);
  const wantsEdit =
    hasExisting &&
    (mode === "edit" ||
      lower.startsWith("+") ||
      /\b(add|more|less|patch|splice|warmer|brighter|darker|radio|vinyl|lofi|lo-fi|crackle|crush|de-mud|demud|notch|echo|delay|slapback|canyon|reverb|hall|plate|cathedral|chorus|shimmer|flange|tighten|tweak|boost|cut|strip|fix|remove)\b/.test(
        lower,
      ));

  if (wantsEdit && currentProgram) {
    // Check compositional multi-stage edit requests (e.g. "surgical 60Hz hum notch + slapback delay")!
    const wantsNotch = /(notch|60\s*hz|50\s*hz|hum)/.test(lower);
    const wantsDelay = /(delay|echo|slapback|slap|canyon|cave|dub|tunnel)/.test(lower);
    const wantsReverb = /(reverb|hall|plate|cathedral|chamber|ambient space|spacious)/.test(lower);
    const wantsChorus = /(chorus|shimmer|80s wide|ensemble|detune|dreamy)/.test(lower);
    const wantsRadio = /(radio|am |90s|telephone|bandpass|vintage)/.test(lower);
    const wantsLofi = /(lofi|lo-fi|vinyl|crackle|dust|late[- ]?night|cassette)/.test(lower);
    const wantsTape = /(tape|warm|crush|saturat|drive|analog|tube|grit|dirty|thick)/.test(lower);
    const wantsMuffle = /(muffle|dark|lowpass|low-pass|underwater|wall|roll[- ]?off)/.test(lower);

    // Multi-stage compositional splice when prompt asks for 2+ distinct processors!
    const multiCount = [
      wantsNotch,
      wantsDelay,
      wantsReverb,
      wantsChorus,
      wantsRadio,
      wantsLofi,
      wantsTape,
      wantsMuffle,
    ].filter(Boolean).length;
    if (multiCount >= 2) {
      const shape = inspectRackRoot(currentProgram);
      const baseTitle = shape.title.split(" · ")[0];
      let nextModules = [...shape.modules];
      let nextNotes = [...shape.notes];
      const stmts: string[] = [];

      if (wantsNotch) {
        const hz = parseExplicitFreqHz(prompt) ?? 60;
        nextModules = insertModuleAtFront(nextModules, "modNotch");
        nextNotes = appendUnique(nextNotes, "noteNotch");
        stmts.push(
          `$bypassNotch = false`,
          `$notchFreq = ${Math.max(40, Math.min(2000, hz))}`,
          `$notchQ = 9.5`,
          `modNotch = Module("notch", "NOTCH ${hz}Hz", "vermilion", "notch", $bypassNotch, [kNotchFreq, kNotchQ, mNotchHum])`,
          `kNotchFreq = Knob("freq", "NOTCH HZ", "Hz", 40, 240, 0.5, $notchFreq)`,
          `kNotchQ = Knob("q", "NOTCH Q", "Q", 2, 18, 0.5, $notchQ)`,
          `mNotchHum = Meter("60Hz ATTEN", "hum")`,
          `noteNotch = Note("NOTCH ${hz}Hz", "Surgical hum notch wired at input")`,
        );
      }
      if (wantsRadio) {
        nextModules = insertModuleBeforeOutput(nextModules, "modRadio");
        nextNotes = appendUnique(nextNotes, "noteRadio");
        stmts.push(
          `$bypassRadio = false`,
          `$radioFreq = 1350`,
          `$radioQ = 2.4`,
          `$radioMix = 82`,
          `modRadio = Module("radio", "AM-94", "vermilion", "bandpass", $bypassRadio, [kRadioFreq, kRadioQ, kRadioMix])`,
          `kRadioFreq = Knob("freq", "AM HZ", "Hz", 400, 3200, 25, $radioFreq)`,
          `kRadioQ = Knob("q", "AM Q", "Q", 0.8, 6, 0.1, $radioQ)`,
          `kRadioMix = Knob("mix", "AM MIX", "%", 0, 100, 1, $radioMix)`,
          `noteRadio = Note("AM 1.35k", "Narrowband broadcast bandpass spliced")`,
        );
      }
      if (wantsTape && !wantsLofi) {
        nextModules = insertModuleBeforeOutput(nextModules, "modTape");
        nextNotes = appendUnique(nextNotes, "noteTape");
        stmts.push(
          `$bypassTape = false`,
          `$tapeDrive = 66`,
          `$tapeTone = 8200`,
          `modTape = Module("tape", "TAPE-88", "amber", "saturator", $bypassTape, [kTapeDrive, kTapeTone])`,
          `kTapeDrive = Knob("drive", "DRIVE", "%", 0, 100, 1, $tapeDrive)`,
          `kTapeTone = Knob("tone", "SILK LP", "Hz", 2000, 16000, 100, $tapeTone)`,
          `noteTape = Note("TAPE 66%", "Warm asymmetric tape saturation added")`,
        );
      }
      if (wantsLofi) {
        nextModules = insertModuleBeforeOutput(nextModules, "modLofi");
        nextNotes = appendUnique(nextNotes, "noteLofi");
        stmts.push(
          `$bypassLofi = false`,
          `$lofiCrackle = true`,
          `$lofiDrive = 58`,
          `$lofiTone = 3800`,
          `modLofi = Module("lofi", "VINYL DECK", "violet", "lofi", $bypassLofi, [tCrackle, kLofiTape, kLofiTone])`,
          `tCrackle = Toggle("crackle", "VINYL DUST", "DUST ON", "CLEAN", $lofiCrackle)`,
          `kLofiTape = Knob("drive", "TAPE WARM", "%", 0, 100, 1, $lofiDrive)`,
          `kLofiTone = Knob("tone", "WARM LP", "Hz", 1200, 10000, 100, $lofiTone)`,
          `noteLofi = Note("LO-FI", "Vinyl crackle + warm rolloff spliced")`,
        );
      }
      if (wantsMuffle) {
        nextModules = insertModuleBeforeOutput(nextModules, "modDarkLp");
        nextNotes = appendUnique(nextNotes, "noteDarkLp");
        stmts.push(
          `$bypassDarkLp = false`,
          `$darkLpFreq = 1200`,
          `$darkLpQ = 1.1`,
          `modDarkLp = Module("dark_lp", "WARM LPF", "cyan", "lowpass", $bypassDarkLp, [kDarkLpFreq, kDarkLpQ])`,
          `kDarkLpFreq = Knob("freq", "CUTOFF", "Hz", 240, 8000, 25, $darkLpFreq)`,
          `kDarkLpQ = Knob("q", "RESONANCE", "Q", 0.5, 5, 0.1, $darkLpQ)`,
          `noteDarkLp = Note("LPF 1.2kHz", "Dark low-pass muffler spliced live")`,
        );
      }
      if (wantsDelay) {
        const isCanyon = /(canyon|cave|dub|tunnel|huge)/.test(lower);
        const ms = isCanyon ? 310 : 125;
        const fb = isCanyon ? 58 : 38;
        nextModules = insertModuleBeforeOutput(nextModules, "modDelay");
        nextNotes = appendUnique(nextNotes, "noteDelay");
        stmts.push(
          `$bypassDelay = false`,
          `$delayMs = ${ms}`,
          `$delayFb = ${fb}`,
          `$delayDamp = 3200`,
          `$delayMix = 40`,
          `modDelay = Module("delay", "${isCanyon ? "CANYON ECHO" : "SLAPBACK"}", "violet", "delay", $bypassDelay, [kDelayMs, kDelayFb, kDelayDamp, kDelayMix])`,
          `kDelayMs = Knob("time", "DELAY TIME", "ms", 20, 850, 5, $delayMs)`,
          `kDelayFb = Knob("feedback", "FEEDBACK", "%", 0, 80, 1, $delayFb)`,
          `kDelayDamp = Knob("damp", "DAMPING", "Hz", 600, 10000, 100, $delayDamp)`,
          `kDelayMix = Knob("mix", "ECHO MIX", "%", 0, 100, 1, $delayMix)`,
          `noteDelay = Note("ECHO ${ms}ms", "Live recursive feedback DelayNode spliced")`,
        );
      }
      if (wantsChorus) {
        nextModules = insertModuleBeforeOutput(nextModules, "modChorus");
        nextNotes = appendUnique(nextNotes, "noteChorus");
        stmts.push(
          `$bypassChorus = false`,
          `$chorusRate = 1.1`,
          `$chorusDepth = 62`,
          `$chorusMix = 48`,
          `modChorus = Module("chorus", "BBD CHORUS", "cyan", "chorus", $bypassChorus, [kChorusRate, kChorusDepth, kChorusMix])`,
          `kChorusRate = Knob("rate", "LFO RATE", "Hz", 0.1, 5.5, 0.1, $chorusRate)`,
          `kChorusDepth = Knob("depth", "DEPTH", "%", 0, 100, 1, $chorusDepth)`,
          `kChorusMix = Knob("mix", "CHORUS MIX", "%", 0, 100, 1, $chorusMix)`,
          `noteChorus = Note("CHORUS 1.1Hz", "Wide quadrature stereo BBD shimmer spliced")`,
        );
      }
      if (wantsReverb) {
        const isBig = /(cathedral|church|arena|huge|ambient|dreamy)/.test(lower);
        const decay = isBig ? 4.2 : 2.2;
        nextModules = insertModuleBeforeOutput(nextModules, "modReverb");
        nextNotes = appendUnique(nextNotes, "noteReverb");
        stmts.push(
          `$bypassReverb = false`,
          `$revDecay = ${decay}`,
          `$revPredelay = ${isBig ? 34 : 18}`,
          `$revDamp = ${isBig ? 5400 : 7200}`,
          `$revMix = ${isBig ? 46 : 34}`,
          `modReverb = Module("reverb", "${isBig ? "CATHEDRAL" : "LEX HALL"}", "violet", "reverb", $bypassReverb, [kRevDecay, kRevPre, kRevDamp, kRevMix])`,
          `kRevDecay = Knob("decay", "DECAY", "s", 0.4, 6.0, 0.2, $revDecay)`,
          `kRevPre = Knob("predelay", "PRE-DELAY", "ms", 0, 140, 2, $revPredelay)`,
          `kRevDamp = Knob("damp", "DAMPING", "Hz", 1500, 14000, 100, $revDamp)`,
          `kRevMix = Knob("mix", "WET MIX", "%", 0, 100, 1, $revMix)`,
          `noteReverb = Note("VERB ${decay}s", "Stereo convolution hall IR spliced live")`,
        );
      }

      return {
        isEdit: true,
        code: [
          `root = Rack("${baseTitle} · Live Patch", "Multi-stage live splice: ${prompt.replace(/"/g, "'").slice(0, 52)}", "48kHz · PATCHED", [${nextModules.join(", ")}], [${nextNotes.join(", ")}])`,
          ...stmts,
        ].join("\n"),
      };
    }

    // Explicit frequency target takes priority over generic tone words (e.g. "Boost warm 180Hz low shelf")
    const explicitHz = parseExplicitFreqHz(prompt);
    if (explicitHz && !wantsDelay && !wantsRadio && !wantsLofi) {
      if (wantsNotch || explicitHz <= 90) {
        return {
          code: buildFaultPinPatch(currentProgram, {
            hz: explicitHz,
            label: `${explicitHz}Hz HUM`,
            faultKind: "hum",
          }),
          isEdit: true,
        };
      }
      if (/(boost|add|more|warm|body|restore|lift)/.test(lower) && !/(cut|dip|carve|tame|remove|strip|de-ess|notch)/.test(lower) && explicitHz <= 350) {
        return {
          code: buildFaultPinPatch(currentProgram, {
            hz: explicitHz,
            label: `${explicitHz}Hz BODY`,
            faultKind: "thin",
          }),
          isEdit: true,
        };
      }
      const kind =
        explicitHz <= 320
          ? "mud"
          : explicitHz >= 5500
            ? "sibilance"
            : "harsh";
      return {
        code: buildFaultPinPatch(currentProgram, { hz: explicitHz, label: `${explicitHz}Hz`, faultKind: kind }),
        isEdit: true,
      };
    }

    // Single-target edit dispatches
    if (wantsNotch) {
      const hz = explicitHz ?? 60;
      return {
        code: buildFaultPinPatch(currentProgram, { hz, label: `${hz}Hz HUM`, faultKind: "hum" }),
        isEdit: true,
      };
    }
    if (wantsReverb) {
      return { code: buildEditModePatch(currentProgram, "hall-reverb"), isEdit: true };
    }
    if (wantsChorus) {
      return { code: buildEditModePatch(currentProgram, "stereo-chorus"), isEdit: true };
    }
    if (wantsDelay) {
      return { code: buildEditModePatch(currentProgram, "canyon-echo"), isEdit: true };
    }
    if (wantsRadio) {
      return { code: buildEditModePatch(currentProgram, "am-radio"), isEdit: true };
    }
    if (wantsLofi) {
      return { code: buildEditModePatch(currentProgram, "lofi-vinyl"), isEdit: true };
    }
    if (wantsTape) {
      return { code: buildEditModePatch(currentProgram, "tape-crush"), isEdit: true };
    }
    if (wantsMuffle) {
      const shape = inspectRackRoot(currentProgram);
      const baseTitle = shape.title.split(" · ")[0];
      const nextModules = insertModuleBeforeOutput(shape.modules, "modLpf");
      const nextNotes = appendUnique(shape.notes, "noteLpf");
      const cutoff = explicitHz ?? 900;
      return {
        isEdit: true,
        code: [
          `root = Rack("${baseTitle} · Dark LPF", "Mid-loop patch: warm low-pass rolloff spliced live", "48kHz · PATCHED", [${nextModules.join(", ")}], [${nextNotes.join(", ")}])`,
          `$bypassLpf = false`,
          `$lpfFreq = ${Math.max(200, Math.min(8000, cutoff))}`,
          `$lpfQ = 1.1`,
          `modLpf = Module("lpf", "WARM LPF", "cyan", "lowpass", $bypassLpf, [kLpfFreq, kLpfQ])`,
          `kLpfFreq = Knob("freq", "CUTOFF", "Hz", 200, 10000, 25, $lpfFreq)`,
          `kLpfQ = Knob("q", "RESONANCE", "Q", 0.5, 6, 0.1, $lpfQ)`,
          `noteLpf = Note("LPF ${cutoff}Hz", "Rolled off top-end brightness smoothly")`,
        ].join("\n"),
      };
    }

    if (/(mud|boomy|boxy|de-mud|demud|harsh|brittle|sibilan|de-ess|tight|clean)/.test(lower)) {
      return { code: buildEditModePatch(currentProgram, "demud-highs"), isEdit: true };
    }

    // Bespoke freeform tone/peaking stage splice for any other creative prompt!
    const shape = inspectRackRoot(currentProgram);
    const baseTitle = shape.title.split(" · ")[0];
    const nextModules = insertModuleBeforeOutput(shape.modules, "modCustomPeak");
    const nextNotes = appendUnique(shape.notes, "noteCustom");

    const boostBass = /(bass|low|sub|deep|heavy|punch|fuller|chest)/.test(lower);
    const boostHigh = /(bright|air|sparkle|crisp|shine|presence|clear|crystal)/.test(lower);
    const stageType = boostBass ? "lowshelf" : boostHigh ? "highshelf" : "peaking";
    const freq = boostBass ? 160 : boostHigh ? 5200 : 1900;
    const gain = boostBass ? 6.5 : boostHigh ? 5.0 : 4.0;
    const modName = boostBass ? "SUB BODY" : boostHigh ? "AIR EXCITER" : "TONE SCULPT";

    return {
      isEdit: true,
      code: [
        `root = Rack("${baseTitle} · Custom Patch", "Mid-loop splice for: ${prompt.replace(/"/g, "'").slice(0, 52)}", "48kHz · PATCHED", [${nextModules.join(", ")}], [${nextNotes.join(", ")}])`,
        `$bypassCustomPeak = false`,
        `$customFreq = ${freq}`,
        `$customGain = ${gain}`,
        `modCustomPeak = Module("custom_tone", "${modName}", "emerald", "${stageType}", $bypassCustomPeak, [kCustomFreq, kCustomGain])`,
        `kCustomFreq = Knob("freq", "CENTER HZ", "Hz", ${boostBass ? 60 : 300}, ${boostBass ? 450 : 12000}, ${boostBass ? 5 : 50}, $customFreq)`,
        `kCustomGain = Knob("gain", "GAIN", "dB", -12, 12, 0.5, $customGain)`,
        `noteCustom = Note("${modName}", "Custom ${stageType} compiled live mid-loop")`,
      ].join("\n"),
    };
  }

  // Fresh full rack builds — including procedural Groove music tracks when asked for music/beats!
  if (/(overcooked|kitchen|cooking|bistro|chef|chaos jazz)/.test(lower)) {
    return {
      isEdit: false,
      code: [
        `root = Rack("Kitchen Rush Swing", "Frantic bouncy marimba & woodblock kitchen soundtrack through warm console bus", "48kHz · GROOVE", [modEq, modTape, modDelay, modOut], [noteGroove, noteTape, noteSlap], groove)`,
        `groove = Groove("Kitchen Rush Beat", 138, "marimba", "swing", "C5,E5,G5,A5,G5,.,E5,D5,C5,E5,G5,C6,A5,G5,E5,D5,F5,A5,C6,B5,A5,.,G5,E5,D5,F5,A5,G5,F5,E5,D5,B4", "C3,.,G2,.,A2,.,E2,.,F2,.,C3,.,G2,.,D3,.", "Cmaj7,Am7,Dm7,G7", 0.34)`,
        `$bypassEq = false`,
        `$lowGain = 2.5`,
        `$midFreq = 2200`,
        `$midGain = 3.5`,
        `$highGain = 2`,
        `modEq = Module("eq", "BISTRO EQ-3", "emerald", "eq3", $bypassEq, [kLow, kMidFreq, kMidGain, kHigh])`,
        `kLow = Knob("lowGain", "UPRIGHT LOW", "dB", -12, 12, 0.5, $lowGain)`,
        `kMidFreq = Knob("midFreq", "WOOD HZ", "Hz", 400, 4500, 50, $midFreq)`,
        `kMidGain = Knob("midGain", "MARIMBA POP", "dB", -12, 12, 0.5, $midGain)`,
        `kHigh = Knob("highGain", "RIDE SHINE", "dB", -12, 12, 0.5, $highGain)`,
        `$bypassTape = false`,
        `$tapeDrive = 28`,
        `$tapeTone = 11500`,
        `modTape = Module("tape", "TAPE WARMTH", "amber", "saturator", $bypassTape, [kTapeDrive, kTapeTone])`,
        `kTapeDrive = Knob("drive", "DRIVE", "%", 0, 100, 1, $tapeDrive)`,
        `kTapeTone = Knob("tone", "TONE", "Hz", 2400, 16000, 100, $tapeTone)`,
        `$bypassDelay = false`,
        `$slapMs = 108`,
        `$slapFb = 18`,
        `$slapMix = 20`,
        `modDelay = Module("slap", "KITCHEN SLAP", "cyan", "delay", $bypassDelay, [kSlapMs, kSlapFb, kSlapMix])`,
        `kSlapMs = Knob("time", "SLAPBACK", "ms", 20, 450, 2, $slapMs)`,
        `kSlapFb = Knob("feedback", "FEEDBACK", "%", 0, 75, 1, $slapFb)`,
        `kSlapMix = Knob("mix", "ROOM MIX", "%", 0, 100, 1, $slapMix)`,
        `$bypassOut = false`,
        `$outputGain = 1.5`,
        `modOut = Module("output", "MASTER OUT", "amber", "gain", $bypassOut, [kOut, mIn, mOut])`,
        `kOut = Knob("gain", "MAKEUP", "dB", -12, 12, 0.5, $outputGain)`,
        `mIn = Meter("INPUT", "input")`,
        `mOut = Meter("OUTPUT", "output")`,
        `noteGroove = Note("138 BPM SWING", "Bouncy marimba + woodblock kitchen groove")`,
        `noteTape = Note("TAPE 28%", "Gentle analog warmth glues transients")`,
        `noteSlap = Note("ROOM 108ms", "Lively tiled-kitchen slapback space")`,
      ].join("\n"),
    };
  }
  if (/(lo-fi|lofi|hip hop|hip-hop|study beat|chill beat|rainy)/.test(lower)) {
    return {
      isEdit: false,
      code: [
        `root = Rack("Rainy Lo-Fi Rhodes", "Dusty 84 BPM Rhodes boom-bap groove through warm vinyl chain", "48kHz · GROOVE", [modLofi, modComp, modOut], [noteBeat, noteDust], groove)`,
        `groove = Groove("Midnight Study Loop", 84, "rhodes", "boom-bap", "E5,~,D5,C5,B4,.,G4,A4,C5,~,B4,A4,G4,.,E4,G4", "F2,.,.,C3,E2,.,.,B2,D2,.,.,A2,C2,.,G2,.", "Fmaj7,Em7,Dm7,Cmaj7", 0.28)`,
        `$bypassLofi = false`,
        `$lofiCrackle = true`,
        `$lofiDrive = 34`,
        `$lofiTone = 4200`,
        `$lofiMix = 78`,
        `modLofi = Module("lofi", "VINYL DECK", "violet", "lofi", $bypassLofi, [tCrackle, kLofiDrive, kLofiTone, kLofiMix])`,
        `tCrackle = Toggle("crackle", "DUST CRACKLE", "ON", "OFF", $lofiCrackle)`,
        `kLofiDrive = Knob("drive", "TAPE GRIT", "%", 0, 100, 1, $lofiDrive)`,
        `kLofiTone = Knob("tone", "WARM LP", "Hz", 1600, 12000, 100, $lofiTone)`,
        `kLofiMix = Knob("mix", "MIX", "%", 0, 100, 1, $lofiMix)`,
        `$bypassComp = false`,
        `$compThreshold = -18`,
        `$compRatio = 3.5`,
        `modComp = Module("comp", "SP-303 GLUE", "cyan", "compressor", $bypassComp, [kThresh, kRatio, mGr])`,
        `kThresh = Knob("threshold", "THRESH", "dB", -42, 0, 1, $compThreshold)`,
        `kRatio = Knob("ratio", "RATIO", ":1", 1, 12, 0.2, $compRatio)`,
        `mGr = Meter("GAIN RED", "gr")`,
        `$bypassOut = false`,
        `$outputGain = 1.5`,
        `modOut = Module("output", "MASTER OUT", "amber", "gain", $bypassOut, [kOut, mOut])`,
        `kOut = Knob("gain", "MAKEUP", "dB", -12, 12, 0.5, $outputGain)`,
        `mOut = Meter("OUTPUT", "output")`,
        `noteBeat = Note("84 BPM RHODES", "Swung boom-bap drums + warm Fmaj7 Rhodes")`,
        `noteDust = Note("VINYL 4.2kHz", "Dusty vinyl crackle + SP-303 pump")`,
      ].join("\n"),
    };
  }
  if (/(8-bit|8bit|chiptune|arcade|nes|boss battle|retro game|video game)/.test(lower)) {
    return {
      isEdit: false,
      code: [
        `root = Rack("8-Bit Boss Rush", "High-energy 152 BPM NES pulse lead + arcade crunch chain", "48kHz · GROOVE", [modSat, modDelay, modOut], [noteChip, noteCrunch], groove)`,
        `groove = Groove("Pixel Boss Theme", 152, "chiptune", "chiptune", "E5,E5,G5,B5,A5,G5,F#5,E5,D5,D5,F#5,A5,G5,F#5,E5,D5,C5,E5,G5,C6,B5,A5,G5,F#5,B4,D#5,F#5,B5,A5,G5,F#5,E5", "E2,E3,E2,E3,D2,D3,D2,D3,C2,C3,C2,C3,B1,B2,B1,B2", "Em,D,Cmaj7,B7", 0)`,
        `$bypassSat = false`,
        `$satDrive = 42`,
        `$satTone = 7800`,
        `modSat = Module("sat", "CRT CRUNCH", "vermilion", "saturator", $bypassSat, [kSatDrive, kSatTone])`,
        `kSatDrive = Knob("drive", "GRIT", "%", 0, 100, 1, $satDrive)`,
        `kSatTone = Knob("tone", "CAB LP", "Hz", 2000, 14000, 100, $satTone)`,
        `$bypassDelay = false`,
        `$echoMs = 98`,
        `$echoFb = 26`,
        `$echoMix = 24`,
        `modDelay = Module("echo", "ARCADE ECHO", "cyan", "delay", $bypassDelay, [kEchoMs, kEchoFb, kEchoMix])`,
        `kEchoMs = Knob("time", "DELAY", "ms", 20, 480, 2, $echoMs)`,
        `kEchoFb = Knob("feedback", "FEEDBACK", "%", 0, 80, 1, $echoFb)`,
        `kEchoMix = Knob("mix", "MIX", "%", 0, 100, 1, $echoMix)`,
        `$bypassOut = false`,
        `$outputGain = 1`,
        `modOut = Module("output", "MASTER OUT", "amber", "gain", $bypassOut, [kOut, mOut])`,
        `kOut = Knob("gain", "MAKEUP", "dB", -12, 12, 0.5, $outputGain)`,
        `mOut = Meter("OUTPUT", "output")`,
        `noteChip = Note("152 BPM 8-BIT", "NES 25% pulse lead + triangle octave bass")`,
        `noteCrunch = Note("CRT 42%", "Arcade cabinet saturation + 98ms bounce")`,
      ].join("\n"),
    };
  }
  if (/(music|beat|song|track|soundtrack|theme|groove|jazz|bossa|funk|disco|synthwave|house|techno)/.test(lower)) {
    const isJazz = /(jazz|bossa|cafe|elevator|lounge)/.test(lower);
    const isFunk = /(funk|disco)/.test(lower);
    return {
      isEdit: false,
      code: [
        `root = Rack("${isJazz ? "Bossa Cafe Lounge" : isFunk ? "Midnight Funk Bus" : "Neon Synthwave Drive"}", "Fresh procedural 4-bar groove compiled live through studio rack", "48kHz · GROOVE", [modTape, modDelay, modOut], [noteSrc, noteFx], groove)`,
        isJazz
          ? `groove = Groove("Cafe Bossa Groove", 112, "piano", "bossa", "G5,~,E5,C5,A4,.,D5,F5,E5,~,C5,A4,G4,.,B4,D5", "C3,.,G2,.,A2,.,E2,.,D2,.,A2,.,G2,.,D3,.", "Cmaj7,Am7,Dm7,G7", 0.14)`
          : isFunk
            ? `groove = Groove("Disco Funk Pocket", 118, "brass", "funk", "E5,.,G5,A5,.,G5,E5,D5,E5,.,B5,A5,G5,.,E5,.,D5,.,F#5,A5,.,G5,F#5,D5,E5,G5,A5,B5,.,A5,G5,E5", "E2,.,E2,G2,A2,.,G2,.,D2,.,D2,F#2,E2,.,G2,B2", "Em7,A7,Dmaj7,Em7", 0.18)`
            : `groove = Groove("Neon Night Drive", 116, "synth", "four-on-floor", "A4,C5,E5,G5,E5,C5,A4,G4,F4,A4,C5,E5,C5,A4,F4,E4,G4,B4,D5,F#5,D5,B4,G4,F#4,E4,G4,B4,E5,D5,B4,G4,E4", "A2,A2,A2,G2,F2,F2,F2,E2,G2,G2,G2,F#2,E2,E2,E2,G2", "Am7,Fmaj7,G,Em7", 0)`,
        `$bypassTape = false`,
        `$tapeDrive = 35`,
        `$tapeTone = 10200`,
        `modTape = Module("tape", "ANALOG TAPE", "amber", "saturator", $bypassTape, [kTapeDrive, kTapeTone])`,
        `kTapeDrive = Knob("drive", "WARMTH", "%", 0, 100, 1, $tapeDrive)`,
        `kTapeTone = Knob("tone", "SILK LP", "Hz", 2400, 16000, 100, $tapeTone)`,
        `$bypassDelay = false`,
        `$echoMs = 190`,
        `$echoFb = 28`,
        `$echoMix = 26`,
        `modDelay = Module("echo", "STEREO ECHO", "cyan", "delay", $bypassDelay, [kEchoMs, kEchoFb, kEchoMix])`,
        `kEchoMs = Knob("time", "TIME", "ms", 20, 520, 2, $echoMs)`,
        `kEchoFb = Knob("feedback", "FEEDBACK", "%", 0, 80, 1, $echoFb)`,
        `kEchoMix = Knob("mix", "MIX", "%", 0, 100, 1, $echoMix)`,
        `$bypassOut = false`,
        `$outputGain = 1.5`,
        `modOut = Module("output", "MASTER OUT", "amber", "gain", $bypassOut, [kOut, mIn, mOut])`,
        `kOut = Knob("gain", "MAKEUP", "dB", -12, 12, 0.5, $outputGain)`,
        `mIn = Meter("INPUT", "input")`,
        `mOut = Meter("OUTPUT", "output")`,
        `noteSrc = Note("LIVE GROOVE", "Fresh 4-bar procedural track synthesized from scratch")`,
        `noteFx = Note("TAPE + ECHO", "Warm console glue + stereo echo tail")`,
      ].join("\n"),
    };
  }
  if (/(reverb|cathedral|hall|church|shoegaze|dreamy|chorus|shimmer|80s)/.test(lower)) {
    return {
      isEdit: false,
      code: [
        `root = Rack("Cathedral Shimmer Hall", "Lush BBD stereo chorus into sweeping 4.2s stereo convolution hall", "48kHz · SPACE", [modEq, modChorus, modReverb, modOut], [noteChorus, noteRev])`,
        `$bypassEq = false`,
        `$lowGain = 1.5`,
        `$midFreq = 2400`,
        `$midGain = 2`,
        `$highGain = 3`,
        `modEq = Module("eq", "SILK EQ-3", "emerald", "eq3", $bypassEq, [kLow, kMidFreq, kMidGain, kHigh])`,
        `kLow = Knob("lowGain", "WARMTH", "dB", -12, 12, 0.5, $lowGain)`,
        `kMidFreq = Knob("midFreq", "AIR HZ", "Hz", 400, 4500, 50, $midFreq)`,
        `kMidGain = Knob("midGain", "PRESENCE", "dB", -12, 12, 0.5, $midGain)`,
        `kHigh = Knob("highGain", "SHEEN", "dB", -12, 12, 0.5, $highGain)`,
        `$bypassChorus = false`,
        `$chorusRate = 0.8`,
        `$chorusDepth = 64`,
        `$chorusMix = 44`,
        `modChorus = Module("chorus", "JUNO CHORUS", "cyan", "chorus", $bypassChorus, [kChRate, kChDepth, kChMix])`,
        `kChRate = Knob("rate", "LFO RATE", "Hz", 0.1, 5.5, 0.1, $chorusRate)`,
        `kChDepth = Knob("depth", "DEPTH", "%", 0, 100, 1, $chorusDepth)`,
        `kChMix = Knob("mix", "MIX", "%", 0, 100, 1, $chorusMix)`,
        `$bypassReverb = false`,
        `$revDecay = 4.2`,
        `$revPredelay = 32`,
        `$revDamp = 5800`,
        `$revMix = 46`,
        `modReverb = Module("reverb", "CATHEDRAL", "violet", "reverb", $bypassReverb, [kRevDecay, kRevPre, kRevDamp, kRevMix])`,
        `kRevDecay = Knob("decay", "DECAY", "s", 0.4, 6.0, 0.2, $revDecay)`,
        `kRevPre = Knob("predelay", "PRE-DELAY", "ms", 0, 140, 2, $revPredelay)`,
        `kRevDamp = Knob("damp", "DAMPING", "Hz", 1500, 14000, 100, $revDamp)`,
        `kRevMix = Knob("mix", "WET MIX", "%", 0, 100, 1, $revMix)`,
        `$bypassOut = false`,
        `$outputGain = 1`,
        `modOut = Module("output", "MASTER OUT", "amber", "gain", $bypassOut, [kOut, mIn, mOut])`,
        `kOut = Knob("gain", "MAKEUP", "dB", -12, 12, 0.5, $outputGain)`,
        `mIn = Meter("INPUT", "input")`,
        `mOut = Meter("OUTPUT", "output")`,
        `noteChorus = Note("CHORUS 0.8Hz", "Wide dual-LFO stereo BBD motion")`,
        `noteRev = Note("HALL 4.2s", "True stereo ConvolverNode cathedral tail")`,
      ].join("\n"),
    };
  }
  if (/(canyon|cave|echo|slapback|dub)/.test(lower)) {
    return { code: CREATIVE_WORLD_PROGRAMS.underwaterCanyon, isEdit: false };
  }
  if (/(broadcast|voiceover|announcer|fm|radio host|narration)/.test(lower)) {
    return { code: PRESET_PROGRAMS["broadcast-voice"], isEdit: false };
  }
  if (/(warm|analog|acoustic|guitar|tape|brittle|thin|synth|lush)/.test(lower)) {
    return { code: PRESET_PROGRAMS["warm-analog"], isEdit: false };
  }
  return { code: PRESET_PROGRAMS["clean-podcast"], isEdit: false };
}

/** Extracts statement IDs (including $variables) defined in an OpenUI Lang snippet/patch */
export function extractStatementIds(program: string): string[] {
  const ids: string[] = [];
  for (const rawLine of program.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("//") || line.startsWith("#")) continue;
    const match = line.match(/^(\$?[A-Za-z_][\w]*)\s*=/);
    if (match) ids.push(match[1]);
  }
  return ids;
}

/** Extracts literal $variable declarations (`$name = number|boolean`) from a patch */
export function extractPatchedStateLiterals(patch: string): Record<string, number | boolean> {
  const out: Record<string, number | boolean> = {};
  for (const rawLine of patch.split(/\r?\n/)) {
    const line = rawLine.trim();
    const numMatch = line.match(/^(\$[A-Za-z_][\w]*)\s*=\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (numMatch) {
      out[numMatch[1]] = Number(numMatch[2]);
      continue;
    }
    const boolMatch = line.match(/^(\$[A-Za-z_][\w]*)\s*=\s*(true|false)\s*$/);
    if (boolMatch) {
      out[boolMatch[1]] = boolMatch[2] === "true";
    }
  }
  return out;
}
