import {
  createParser,
  generateSystemPrompt,
  mergeStatements,
} from "@openuidev/react-lang";
import { describe, expect, it } from "vitest";
import { DEMO_CLIPS } from "../audio/demoClips";
import { DspEngine } from "../audio/dspEngine";
import {
  analyzeAudioBufferFaults,
  evaluateFaultPinStatus,
} from "../audio/faultAnalyzer";
import {
  compileRackGraph,
  evaluateCompiledTransferCurveDb,
  isCreativeFxGraph,
  summarizeCreativeTopology,
} from "../audio/graphCompiler";
import { synthesizeGrooveBuffer } from "../audio/grooveSynth";
import { rackLibrary } from "./openui";
import { promptOptions } from "./prompt-options";
import {
  CLEAN_SCRATCH_PROGRAM,
  PRESET_PROGRAMS,
  buildEditModePatch,
  buildFaultPinPatch,
  extractPatchedStateLiterals,
  resolveDemoOpenUIResponse,
  type EditPatchId,
  type PresetRackId,
} from "./rack-presets";
import { getRackLibrarySpec } from "./rack-spec";

const schema = rackLibrary.toJSONSchema();
const parser = createParser(schema, "Rack");

function expectCleanParse(program: string, label: string) {
  const result = parser.parse(program);
  expect(result.root, `${label}: root should be non-null`).not.toBeNull();
  expect(result.meta.incomplete, `${label}: should not be incomplete`).toBe(false);
  expect(result.meta.errors, `${label}: parser errors`).toEqual([]);
  expect(result.meta.unresolved, `${label}: unresolved refs`).toEqual([]);
  expect(result.meta.orphaned, `${label}: orphaned statements`).toEqual([]);
  return result;
}

/** Lightweight instrumented mock AudioContext that counts EVERY real AudioNode factory call */
function createInstrumentedAudioContext() {
  let totalCreatedNodes = 0;

  const makeParam = (initial = 0) => ({
    value: initial,
    cancelScheduledValues: () => {},
    setValueAtTime: () => {},
    setTargetAtTime: () => {},
    linearRampToValueAtTime: () => {},
  });

  const makeNode = (extra: Record<string, unknown> = {}) => {
    totalCreatedNodes += 1;
    return {
      connect: () => {},
      disconnect: () => {},
      ...extra,
    };
  };

  const ctx = {
    sampleRate: 48000,
    currentTime: 0,
    state: "running",
    destination: { connect: () => {}, disconnect: () => {} },
    resume: async () => {},
    close: async () => {},
    createBuffer: (channels: number, length: number, sampleRate: number) => {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData: (c: number) => data[c],
        copyToChannel: (src: Float32Array, c: number) => {
          data[c].set(src);
        },
      };
    },
    createGain: () => makeNode({ gain: makeParam(1) }),
    createBiquadFilter: () =>
      makeNode({
        type: "peaking",
        frequency: makeParam(1000),
        Q: makeParam(1),
        gain: makeParam(0),
      }),
    createWaveShaper: () => makeNode({ curve: null, oversample: "none" }),
    createDynamicsCompressor: () =>
      makeNode({
        threshold: makeParam(-24),
        knee: makeParam(30),
        ratio: makeParam(12),
        attack: makeParam(0.003),
        release: makeParam(0.25),
        reduction: 0,
      }),
    createDelay: () => makeNode({ delayTime: makeParam(0) }),
    createConvolver: () => makeNode({ buffer: null, normalize: true }),
    createOscillator: () =>
      makeNode({
        type: "sine",
        frequency: makeParam(440),
        detune: makeParam(0),
        start: () => {},
        stop: () => {},
      }),
    createChannelMerger: () => makeNode({}),
    createAnalyser: () =>
      makeNode({
        fftSize: 2048,
        frequencyBinCount: 1024,
        smoothingTimeConstant: 0.8,
        minDecibels: -90,
        maxDecibels: -10,
        getFloatFrequencyData: () => {},
        getFloatTimeDomainData: () => {},
      }),
    createBufferSource: () =>
      makeNode({
        buffer: null,
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        start: () => {},
        stop: () => {},
      }),
  };

  return {
    ctx: ctx as unknown as AudioContext,
    getTotalCreatedNodes: () => totalCreatedNodes,
    resetCounter: () => {
      totalCreatedNodes = 0;
    },
  };
}

describe("Racksmith OpenUI Lang library & dynamic DSP prompt contract", () => {
  it("keeps browser rackLibrary schema in sync with server-safe rack-spec including stageType", () => {
    const serverSpec = getRackLibrarySpec();
    expect(serverSpec.root).toBe("Rack");
    expect(Object.keys(serverSpec.components).sort()).toEqual(
      Object.keys(rackLibrary.components).sort(),
    );

    const systemPrompt = generateSystemPrompt({
      library: serverSpec,
      promptOptions,
    });
    expect(systemPrompt).toContain("Rack(");
    expect(systemPrompt).toContain("Module(");
    expect(systemPrompt).toContain("Knob(");
    expect(systemPrompt).toContain("Toggle(");
    expect(systemPrompt).toContain("Meter(");
    expect(systemPrompt).toContain("Note(");
    expect(systemPrompt).toContain("highpass");
    expect(systemPrompt).toContain("delay");
    expect(systemPrompt).toContain("reverb");
    expect(systemPrompt).toContain("chorus");
    expect(systemPrompt).toContain("notch");
    expect(systemPrompt).toContain("saturator");
    expect(systemPrompt).toContain("1969 Apollo capsule");
    expect(systemPrompt).not.toContain("1978");
  });

  it("validates every example program in promptOptions with 0 errors, 0 orphans, 0 unresolved", () => {
    for (const [idx, example] of (promptOptions.examples ?? []).entries()) {
      expectCleanParse(example, `promptOptions.examples[${idx}]`);
    }
  });

  it("validates all 3 built-in starter preset OpenUI Lang programs and clean scratch canvas cleanly", () => {
    for (const [id, program] of Object.entries(PRESET_PROGRAMS)) {
      const result = expectCleanParse(program, `preset:${id}`);
      expect(result.root?.typeName).toBe("Rack");
      expect(Object.keys(result.stateDeclarations).length).toBeGreaterThanOrEqual(4);
    }
    const clean = expectCleanParse(CLEAN_SCRATCH_PROGRAM, "clean-scratch");
    expect(clean.root?.typeName).toBe("Rack");
    const graph = compileRackGraph(clean, clean.stateDeclarations);
    expect(graph.stages).toHaveLength(1);
    expect(graph.stages[0]?.stageType).toBe("gain");
  });

  it("compiles bespoke creative freeform prompts into distinct multi-stage WebAudio DSP topologies", () => {
    const creativeCases = [
      {
        prompt: "1969 Apollo capsule",
        expectedTypes: ["bandpass", "peaking", "delay", "saturator", "gain"],
      },
      {
        prompt: "drive-thru intercom speaker",
        expectedTypes: ["highpass", "bandpass", "saturator", "delay", "compressor"],
      },
      {
        prompt: "sounds like it's through a wall",
        expectedTypes: ["lowpass", "lowpass", "peaking", "delay", "gain"],
      },
      {
        prompt: "underwater canyon echo",
        expectedTypes: ["lowpass", "peaking", "delay", "saturator", "gain"],
      },
    ];

    for (const tc of creativeCases) {
      const resolved = resolveDemoOpenUIResponse({
        prompt: tc.prompt,
        currentProgram: PRESET_PROGRAMS["clean-podcast"],
        mode: "build",
      });
      expect(resolved.isEdit).toBe(false);
      const parsed = expectCleanParse(resolved.code, `creative:${tc.prompt}`);
      const graph = compileRackGraph(parsed, parsed.stateDeclarations);

      expect(graph.stages.map((s) => s.stageType)).toEqual(tc.expectedTypes);
      expect(graph.stages.every((s) => !s.unsupported)).toBe(true);
      expect(graph.eqHandles.length).toBeGreaterThanOrEqual(2);
      expect(isCreativeFxGraph(graph)).toBe(true);

      const summary = summarizeCreativeTopology(graph);
      expect(summary.stageCount).toBe(tc.expectedTypes.length);
      expect(summary.bandwidthLabel).toMatch(/Hz–/);
      expect(summary.fxTag.length).toBeGreaterThan(2);
    }
  });

  it("validates every Edit-Mode patch merged onto every base preset via mergeStatements", () => {
    const baseIds: PresetRackId[] = ["clean-podcast", "warm-analog", "broadcast-voice"];
    const editIds: EditPatchId[] = [
      "am-radio",
      "canyon-echo",
      "hall-reverb",
      "stereo-chorus",
      "tape-crush",
      "lofi-vinyl",
      "surgical-dehum",
      "demud-highs",
    ];

    for (const baseId of baseIds) {
      for (const editId of editIds) {
        const base = PRESET_PROGRAMS[baseId];
        const patch = buildEditModePatch(base, editId);
        const merged = mergeStatements(base, patch);
        const result = expectCleanParse(merged, `merge:${baseId}+${editId}`);
        expect(result.root?.typeName).toBe("Rack");
      }
    }
  });

  it("compiles multi-stage compositional edit prompts like 'surgical 60Hz hum notch + slapback delay'", () => {
    const base = PRESET_PROGRAMS["warm-analog"];
    const resolved = resolveDemoOpenUIResponse({
      prompt: "add surgical 60Hz hum notch + slapback delay",
      currentProgram: base,
      mode: "edit",
    });
    expect(resolved.isEdit).toBe(true);
    const merged = mergeStatements(base, resolved.code);
    const parsed = expectCleanParse(merged, "compositional:notch+delay");
    const graph = compileRackGraph(parsed, parsed.stateDeclarations);

    const types = graph.stages.map((s) => s.stageType);
    expect(types[0]).toBe("notch");
    expect(types).toContain("delay");
    expect(types).toContain("saturator");

    const cutAt60 = evaluateCompiledTransferCurveDb(60, graph);
    expect(cutAt60).toBeLessThan(-16);
  });

  it("validates click-to-fix Fault Pin surgical patches for hum, mud, harsh, sibilance, and thin body", () => {
    const faults = [
      { hz: 60, label: "60Hz HUM", faultKind: "hum" as const },
      { hz: 180, label: "180Hz MUD", faultKind: "mud" as const },
      { hz: 3400, label: "3.4kHz BRITTLE", faultKind: "harsh" as const },
      { hz: 6500, label: "6.5kHz ESS", faultKind: "sibilance" as const },
      { hz: 180, label: "THIN BODY", faultKind: "thin" as const },
    ];

    for (const fault of faults) {
      const base = PRESET_PROGRAMS["warm-analog"];
      const patch = buildFaultPinPatch(base, fault);
      const merged = mergeStatements(base, patch);
      const parsed = expectCleanParse(merged, `fault:${fault.faultKind}:${fault.hz}`);
      const graph = compileRackGraph(parsed, parsed.stateDeclarations);

      if (fault.faultKind === "hum") {
        expect(graph.stages[0].stageType).toBe("notch");
        expect(evaluateCompiledTransferCurveDb(60, graph)).toBeLessThan(-15);
      } else if (fault.faultKind === "thin") {
        expect(graph.stages.some((s) => s.stageType === "lowshelf")).toBe(true);
      } else {
        expect(graph.stages.some((s) => s.stageType === "peaking")).toBe(true);
      }
    }
  });

  it("supports chaining multiple Edit-Mode patches sequentially plus arbitrary custom prompt", () => {
    let current = PRESET_PROGRAMS["clean-podcast"];
    expectCleanParse(current, "chain:start");

    const sequence: EditPatchId[] = [
      "surgical-dehum",
      "am-radio",
      "canyon-echo",
      "lofi-vinyl",
      "tape-crush",
    ];
    for (const patchId of sequence) {
      const patch = buildEditModePatch(current, patchId);
      current = mergeStatements(current, patch);
      expectCleanParse(current, `chain:${patchId}`);
    }

    const custom = resolveDemoOpenUIResponse({
      prompt: "boost deep bass punch",
      currentProgram: current,
      mode: "edit",
    });
    expect(custom.isEdit).toBe(true);
    const mergedCustom = mergeStatements(current, custom.code);
    expectCleanParse(mergedCustom, "chain:custom-natural-language");
  });

  it("survives progressive line-by-line streaming mergeStatements without crashing", () => {
    const base = PRESET_PROGRAMS["clean-podcast"];
    const patchLines = buildEditModePatch(base, "canyon-echo").split("\n");
    let acc = "";
    for (const line of patchLines) {
      acc = acc ? `${acc}\n${line}` : line;
      const partialMerged = mergeStatements(base, acc);
      const parsed = parser.parse(partialMerged);
      expect(parsed.root).not.toBeNull();
    }
    expectCleanParse(mergeStatements(base, acc), "streaming:final-merged");
  });

  it("extracts literal $variable updates from edit patches accurately", () => {
    const patch = buildEditModePatch(PRESET_PROGRAMS["clean-podcast"], "lofi-vinyl");
    const literals = extractPatchedStateLiterals(patch);
    expect(literals.$lofiCrackle).toBe(true);
    expect(literals.$lofiDrive).toBe(64);
    expect(literals.$lofiTone).toBe(3600);
    expect(literals.$bypassLofi).toBe(false);
  });
});

describe("Honest DSP Telemetry, Passthrough Flagging & Direction-Aware Fault Evaluation", () => {
  it("counts ACTUAL instantiated WebAudio AudioNodes in DspEngine.getInstantiatedNodeCount()", () => {
    const mock = createInstrumentedAudioContext();
    const engine = new DspEngine(() => mock.ctx);

    // Before syncing any graph, instantiated chain node count is 0
    expect(engine.getInstantiatedNodeCount()).toBe(0);

    // First sync creates permanent shell (7 nodes) + compiled chain
    const parsedPodcast = expectCleanParse(PRESET_PROGRAMS["clean-podcast"], "dsp:podcast");
    const podcastGraph = compileRackGraph(parsedPodcast, parsedPodcast.stateDeclarations);
    engine.syncGraph(podcastGraph);

    // Podcast chain: 2 chain bus + hpf(6, 24dB/oct dual-biquad) + eq3(7) + compressor(6) + gain(6) = 27 real AudioNodes
    expect(engine.getInstantiatedNodeCount()).toBe(27);

    // Reset creation counter and swap topology to 1969 Apollo Capsule — verify EXACT node count matches factory calls!
    mock.resetCounter();
    const apollo = resolveDemoOpenUIResponse({ prompt: "1969 Apollo capsule", mode: "build" });
    const parsedApollo = expectCleanParse(apollo.code, "dsp:apollo");
    const apolloGraph = compileRackGraph(parsedApollo, parsedApollo.stateDeclarations);
    engine.syncGraph(apolloGraph);

    // Apollo chain: 2 chain bus + bandpass(10) + peaking(5) + delay(9) + saturator(9) + gain(6) = 41 real AudioNodes
    const liveApolloCount = engine.getInstantiatedNodeCount();
    expect(liveApolloCount).toBe(41);
    expect(liveApolloCount).toBe(mock.getTotalCreatedNodes());

    engine.dispose();
  });

  it("compiles & instantiates REAL stereo ConvolverNode reverb and quadrature-LFO BBD chorus stages", () => {
    const resolved = resolveDemoOpenUIResponse({
      prompt: "cathedral reverb and 80s stereo chorus",
      mode: "build",
    });
    expect(resolved.isEdit).toBe(false);
    const parsed = expectCleanParse(resolved.code, "dsp:reverb+chorus");
    const graph = compileRackGraph(parsed, parsed.stateDeclarations);

    expect(graph.stages.map((s) => s.stageType)).toEqual(["eq3", "chorus", "reverb", "gain"]);
    expect(graph.stages.every((s) => !s.unsupported)).toBe(true);
    expect(isCreativeFxGraph(graph)).toBe(true);
    expect(summarizeCreativeTopology(graph).fxTag).toBe("REVERB 4.2s");

    const mock = createInstrumentedAudioContext();
    const engine = new DspEngine(() => mock.ctx);
    engine.syncGraph(graph);
    // 2 chain bus + eq3(7) + chorus(13) + reverb(10) + gain(6) = 38 real WebAudio nodes!
    expect(engine.getInstantiatedNodeCount()).toBe(38);
    engine.dispose();
  });

  it("flags unknown LLM stageType (e.g. 'granular') as unsupported PASSTHROUGH instead of failing silently", () => {
    const programWithUnknown = [
      `root = Rack("Grain Space", "Experimental granular stage", "48kHz · CUSTOM", [modGrain, modOut], [noteGrain])`,
      `$bypassGrain = false`,
      `$grainSize = 72`,
      `modGrain = Module("grain_fx", "GRAIN CLOUD", "violet", "granular", $bypassGrain, [kGrainSize])`,
      `kGrainSize = Knob("size", "GRAIN SIZE", "%", 0, 100, 1, $grainSize)`,
      `$bypassOut = false`,
      `$outputGain = 0`,
      `modOut = Module("output", "MASTER OUT", "amber", "gain", $bypassOut, [kOut])`,
      `kOut = Knob("gain", "GAIN", "dB", -12, 12, 0.5, $outputGain)`,
      `noteGrain = Note("GRANULAR", "Unsupported stage should render as honest passthrough")`,
    ].join("\n");

    const parsed = expectCleanParse(programWithUnknown, "unsupported:granular");
    const graph = compileRackGraph(parsed, parsed.stateDeclarations);

    expect(graph.stages[0].unsupported).toBe(true);
    expect(graph.stages[0].requestedStageType).toBe("granular");
    expect(graph.stages[1].unsupported).toBe(false);

    // Unsupported stage contributes 0 dB flat transfer curve
    expect(evaluateCompiledTransferCurveDb(1000, graph)).toBe(0);

    // And instantiates as a pure 4-node passthrough stage in DspEngine (no fake processing nodes!)
    const mock = createInstrumentedAudioContext();
    const engine = new DspEngine(() => mock.ctx);
    engine.syncGraph(graph);
    // 2 chain bus + unsupported passthrough(4) + gain(6) = 12 real AudioNodes
    expect(engine.getInstantiatedNodeCount()).toBe(12);
    engine.dispose();
  });

  it("evaluates fault pins direction-aware: cutting THIN BODY is flagged WORSENED (never green!)", () => {
    const acousticMeta = DEMO_CLIPS.find((c) => c.id === "bedroom-acoustic")!;
    const pins = analyzeAudioBufferFaults(null, acousticMeta);
    const thinPin = pins.find((p) => p.faultKind === "thin")!;
    const brittlePin = pins.find((p) => p.hz === 3400)!;

    // Clip subtitle & pin terminology match 100% (BRITTLE <-> BRITTLE, THIN BODY <-> THIN BODY)
    expect(acousticMeta.issueTag).toContain("THIN BODY");
    expect(acousticMeta.issueTag).toContain("3.4kHz BRITTLE");
    expect(thinPin.shortLabel).toBe("THIN BODY");
    expect(brittlePin.shortLabel).toBe("3.4kHz BRITTLE");

    // Cutting a THIN BODY fault (-18 -> -30 dB, delta = -12 dB) MUST be worsened, NEVER fixed!
    const overCut = evaluateFaultPinStatus(thinPin, -12, false);
    expect(overCut.status).toBe("worsened");
    expect(overCut.isFixed).toBe(false);
    expect(overCut.isWorsened).toBe(true);

    // Flat 0 dB is unresolved
    const flat = evaluateFaultPinStatus(thinPin, 0, false);
    expect(flat.status).toBe("unresolved");
    expect(flat.isFixed).toBe(false);

    // Boosting 180Hz by +5.5 dB resolves THIN BODY cleanly
    const boosted = evaluateFaultPinStatus(thinPin, 5.5, false);
    expect(boosted.status).toBe("resolved");
    expect(boosted.isFixed).toBe(true);
    expect(boosted.isWorsened).toBe(false);

    // Boosting a cut-fault (3.4kHz BRITTLE) by +4 dB flags worsened!
    const worsenedBrittle = evaluateFaultPinStatus(brittlePin, 4.0, false);
    expect(worsenedBrittle.status).toBe("worsened");
    expect(worsenedBrittle.isFixed).toBe(false);
  });

  it("tunes default Podcast Voice Rescue so 60Hz HUM & 180Hz MUD are green ✓ and 6.5kHz ESS is red ⚡ demo bait", () => {
    const podcastMeta = DEMO_CLIPS.find((c) => c.id === "podcast-mic")!;
    const pins = analyzeAudioBufferFaults(null, podcastMeta);
    const parsed = expectCleanParse(PRESET_PROGRAMS["clean-podcast"], "default:podcast");
    const graph = compileRackGraph(parsed, parsed.stateDeclarations);

    expect(isCreativeFxGraph(graph)).toBe(false);

    const humPin = pins.find((p) => p.hz === 60)!;
    const mudPin = pins.find((p) => p.hz === 180)!;
    const essPin = pins.find((p) => p.hz === 6500)!;

    const humEval = evaluateFaultPinStatus(humPin, evaluateCompiledTransferCurveDb(60, graph));
    const mudEval = evaluateFaultPinStatus(mudPin, evaluateCompiledTransferCurveDb(180, graph));
    const essEval = evaluateFaultPinStatus(essPin, evaluateCompiledTransferCurveDb(6500, graph));

    expect(humEval.status).toBe("resolved");
    expect(mudEval.status).toBe("resolved");
    expect(essEval.status).toBe("unresolved");

    // Clicking the glowing red 6.5kHz ESS pin resolves it cleanly while keeping HUM & MUD green!
    const essPatch = buildFaultPinPatch(PRESET_PROGRAMS["clean-podcast"], essPin);
    const merged = mergeStatements(PRESET_PROGRAMS["clean-podcast"], essPatch);
    const fixedParsed = expectCleanParse(merged, "podcast:ess-fixed");
    const fixedGraph = compileRackGraph(fixedParsed, fixedParsed.stateDeclarations);

    expect(
      evaluateFaultPinStatus(humPin, evaluateCompiledTransferCurveDb(60, fixedGraph)).status,
    ).toBe("resolved");
    expect(
      evaluateFaultPinStatus(mudPin, evaluateCompiledTransferCurveDb(180, fixedGraph)).status,
    ).toBe("resolved");
    expect(
      evaluateFaultPinStatus(essPin, evaluateCompiledTransferCurveDb(6500, fixedGraph)).status,
    ).toBe("resolved");
  });

  it("compiles reactive $variables into ordered stages & auto-derives labeled draggable Spectrum EQ handles", () => {
    const parsed = expectCleanParse(PRESET_PROGRAMS["clean-podcast"], "compile:podcast");
    const graph = compileRackGraph(parsed, parsed.stateDeclarations);

    expect(graph.stages.map((s) => s.stageType)).toEqual([
      "highpass",
      "eq3",
      "compressor",
      "gain",
    ]);
    expect(graph.topologySignature).toBe("hpf:highpass>eq:eq3>comp:compressor>output:gain");

    const hpfHandle = graph.eqHandles.find((h) => h.stageId === "hpf");
    expect(hpfHandle?.freqVar).toBe("$hpfFreq");
    expect(hpfHandle?.freqHz).toBe(145);
    expect(hpfHandle?.label).toBe("HPF");

    const lowHandle = graph.eqHandles.find((h) => h.id === "eq-low");
    expect(lowHandle?.label).toBe("LO");

    const midHandle = graph.eqHandles.find((h) => h.id === "eq-mid");
    expect(midHandle?.freqVar).toBe("$midFreq");
    expect(midHandle?.gainVar).toBe("$midGain");
    expect(midHandle?.freqHz).toBe(2600);
    expect(midHandle?.gainDb).toBe(6);
    expect(midHandle?.label).toBe("MID");

    const hiHandle = graph.eqHandles.find((h) => h.id === "eq-high");
    expect(hiHandle?.label).toBe("HI");
  });

  it("updates compiled stage values & transfer response immediately when reactive $state mutates", () => {
    const parsed = expectCleanParse(PRESET_PROGRAMS["clean-podcast"], "compile:mutate");
    const initialGraph = compileRackGraph(parsed, parsed.stateDeclarations);

    const bypassedState = {
      ...parsed.stateDeclarations,
      $bypassHpf: true,
      $midFreq: 1200,
      $midGain: -8,
    };
    const mutatedGraph = compileRackGraph(parsed, bypassedState);

    expect(mutatedGraph.stages[0].bypassed).toBe(true);
    expect(mutatedGraph.stages[1].params.midFreq).toBe(1200);
    expect(mutatedGraph.stages[1].params.midGain).toBe(-8);

    const active60 = evaluateCompiledTransferCurveDb(60, initialGraph);
    const bypassed60 = evaluateCompiledTransferCurveDb(60, mutatedGraph);
    expect(active60).toBeLessThan(bypassed60 - 5);

    expect(evaluateCompiledTransferCurveDb(1200, mutatedGraph)).toBeLessThan(
      evaluateCompiledTransferCurveDb(1200, initialGraph) - 6,
    );
  });

  it("evaluates stacked twin lowpass filters (through a wall) with steep >20dB HF rolloff", () => {
    const resolved = resolveDemoOpenUIResponse({
      prompt: "through a wall",
      mode: "build",
    });
    const parsed = expectCleanParse(resolved.code, "compile:wall");
    const graph = compileRackGraph(parsed, parsed.stateDeclarations);

    expect(isCreativeFxGraph(graph)).toBe(true);
    const at135Hz = evaluateCompiledTransferCurveDb(135, graph);
    const at4kHz = evaluateCompiledTransferCurveDb(4000, graph);
    expect(at135Hz).toBeGreaterThan(0);
    expect(at4kHz).toBeLessThan(-24);
  });

  it("compiles & synthesizes fresh procedural Groove music tracks (e.g. 'overcooked music') from OpenUI Lang", () => {
    const resolved = resolveDemoOpenUIResponse({
      prompt: "overcooked music",
      mode: "build",
    });
    expect(resolved.isEdit).toBe(false);
    const parsed = expectCleanParse(resolved.code, "groove:overcooked");
    const graph = compileRackGraph(parsed, parsed.stateDeclarations);

    expect(graph.source).not.toBeNull();
    expect(graph.source?.bpm).toBe(138);
    expect(graph.source?.instrument).toBe("marimba");
    expect(graph.source?.drumStyle).toBe("swing");

    const { ctx } = createInstrumentedAudioContext();
    const buf = synthesizeGrooveBuffer(ctx, graph.source!);
    expect(buf.numberOfChannels).toBe(2);
    expect(buf.duration).toBeGreaterThan(6);
    const ch0 = buf.getChannelData(0);
    let peak = 0;
    for (let i = 0; i < ch0.length; i += 32) {
      peak = Math.max(peak, Math.abs(ch0[i]));
    }
    expect(peak).toBeGreaterThan(0.5);
  });
});
