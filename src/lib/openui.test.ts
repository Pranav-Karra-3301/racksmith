import { createParser, generateSystemPrompt, mergeStatements } from "@openuidev/react-lang";
import { describe, expect, it, vi } from "vitest";
import { DEMO_CLIPS } from "../audio/demoClips";
import { DspEngine, MAX_UPLOAD_SEC } from "../audio/dspEngine";
import { analyzeAudioBufferFaults, evaluateFaultPinStatus } from "../audio/faultAnalyzer";
import {
  compileRackGraph,
  evaluateCompiledTransferCurveDb,
  evaluateStageTransferCurveDb,
  isCreativeFxGraph,
  summarizeCreativeTopology,
} from "../audio/graphCompiler";
import {
  GROOVE_DRUM_STYLES,
  GROOVE_INSTRUMENTS,
  MAX_GROOVE_SEC,
  parseChordToFreqs,
  synthesizeGrooveBuffer,
} from "../audio/grooveSynth";
import * as levelMatch from "../audio/levelMatch";
import {
  buildGatewayRequestBody,
  buildOpenAIRequestBody,
  classifyPromptMode,
  createSseToTextStream,
  getModelCandidates,
  getOpenAIModelCandidates,
  handleRackRequest,
  handleStatusRequest,
  SEARCHING_SENTINEL,
} from "../server/rackApi";
import { rackLibrary } from "./openui";
import { promptOptions } from "./prompt-options";
import {
  buildEditModePatch,
  buildFaultPinPatch,
  CLEAN_SCRATCH_PROGRAM,
  type EditPatchId,
  extractPatchedStateLiterals,
  resolveDemoOpenUIResponse,
  STARTER_PODCAST_PROGRAM,
} from "./rack-presets";
import { getRackLibrarySpec } from "./rack-schema";
import { decodeRackFromHash, encodeRackToHash } from "./share-hash";

const parser = createParser(rackLibrary.toJSONSchema(), "Rack");

function expectCleanParse(program: string, label: string) {
  const result = parser.parse(program);
  expect(result.root, `${label}: root should be non-null`).not.toBeNull();
  expect(result.meta.incomplete, `${label}: should not be incomplete`).toBe(false);
  expect(result.meta.errors, `${label}: parser errors`).toEqual([]);
  expect(result.meta.unresolved, `${label}: unresolved refs`).toEqual([]);
  expect(result.meta.orphaned, `${label}: orphaned statements`).toEqual([]);
  return result;
}

/** Instrumented mock AudioContext counting every real AudioNode factory call + node types */
function createInstrumentedAudioContext() {
  let totalCreatedNodes = 0;
  const createdByType: Record<string, number> = {};

  const makeParam = (initial = 0) => ({
    value: initial,
    cancelScheduledValues: () => {},
    setValueAtTime: () => {},
    setTargetAtTime: () => {},
    linearRampToValueAtTime: () => {},
  });

  const makeNode = (type: string, extra: Record<string, unknown> = {}) => {
    totalCreatedNodes += 1;
    createdByType[type] = (createdByType[type] ?? 0) + 1;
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
    createPeriodicWave: (real: Float32Array, imag: Float32Array) => ({ real, imag }),
    createBuffer: (channels: number, length: number, sampleRate: number) => {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData: (c: number) => data[c] ?? new Float32Array(length),
        copyToChannel: (src: Float32Array, c: number) => {
          data[c]?.set(src);
        },
      };
    },
    createGain: () => makeNode("gain", { gain: makeParam(1) }),
    createBiquadFilter: () =>
      makeNode("biquad", {
        type: "peaking",
        frequency: makeParam(1000),
        Q: makeParam(1),
        gain: makeParam(0),
      }),
    createWaveShaper: () => makeNode("shaper", { curve: null, oversample: "none" }),
    createDynamicsCompressor: () =>
      makeNode("compressor", {
        threshold: makeParam(-24),
        knee: makeParam(30),
        ratio: makeParam(12),
        attack: makeParam(0.003),
        release: makeParam(0.25),
        reduction: 0,
      }),
    createDelay: () => makeNode("delay", { delayTime: makeParam(0) }),
    createConvolver: () => makeNode("convolver", { buffer: null, normalize: true }),
    createOscillator: () =>
      makeNode("oscillator", {
        type: "sine",
        frequency: makeParam(440),
        detune: makeParam(0),
        setPeriodicWave: () => {},
        start: () => {},
        stop: () => {},
      }),
    createChannelSplitter: () => makeNode("splitter"),
    createChannelMerger: () => makeNode("merger"),
    createAnalyser: () =>
      makeNode("analyser", {
        fftSize: 2048,
        frequencyBinCount: 1024,
        smoothingTimeConstant: 0.8,
        minDecibels: -90,
        maxDecibels: -10,
        getFloatFrequencyData: () => {},
        getFloatTimeDomainData: () => {},
      }),
    createBufferSource: () =>
      makeNode("bufferSource", {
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
    getCreatedByType: () => ({ ...createdByType }),
    resetCounter: () => {
      totalCreatedNodes = 0;
      for (const k of Object.keys(createdByType)) delete createdByType[k];
    },
  };
}

describe("OpenUI Schema, Presets & Groove Preservation", () => {
  it("shares one exact schema between server rack-schema and browser rackLibrary", () => {
    const serverSpec = getRackLibrarySpec();
    expect(serverSpec.root).toBe("Rack");
    expect(Object.keys(serverSpec.components).sort()).toEqual(
      Object.keys(rackLibrary.components).sort(),
    );

    const systemPrompt = generateSystemPrompt({ library: serverSpec, promptOptions });
    for (const token of [
      "Rack(",
      "Module(",
      "Knob(",
      "Fader(",
      "Toggle(",
      "Meter(",
      "Note(",
      "Groove(",
      "reverb",
      "chorus",
      "phaser",
      "tremolo",
      "1969 Apollo capsule",
      "Tame Impala",
      "Parcels",
      "Scenic",
      "Gm9@14:Gbm9",
      "dotted quarter",
      "ARRANGE",
      "web_search",
      "Metro Boomin",
      "trap",
      "choir",
      "distguitar",
    ]) {
      expect(systemPrompt).toContain(token);
    }
  });

  it("validates all examples, starter podcast rack, Fader controls, and clean scratch bus cleanly", () => {
    for (const [idx, example] of (promptOptions.examples ?? []).entries()) {
      expectCleanParse(example, `example[${idx}]`);
    }
    const starter = expectCleanParse(STARTER_PODCAST_PROGRAM, "starter");
    expect(Object.keys(starter.stateDeclarations).length).toBeGreaterThanOrEqual(8);
    const starterGraph = compileRackGraph(starter, starter.stateDeclarations);
    const outStage = starterGraph.stages.find((s) => s.id === "output");
    expect(outStage?.controls.some((c) => c.kind === "Fader" && c.param === "gain")).toBe(true);
    const hpfStage = starterGraph.stages.find((s) => s.id === "hpf");
    expect(hpfStage).toBeDefined();
    if (hpfStage) expect(evaluateStageTransferCurveDb(60, hpfStage)).toBeLessThan(-14);

    const blank = expectCleanParse(CLEAN_SCRATCH_PROGRAM, "blank");
    const graph = compileRackGraph(blank, blank.stateDeclarations);
    expect(graph.stages).toHaveLength(1);
    expect(graph.stages[0]?.stageType).toBe("gain");
    expect(graph.stages[0]?.controls[0]?.kind).toBe("Fader");
  });

  it("compiles distinct bespoke creative topologies & compositional multi-stage edits", () => {
    const cases = [
      {
        prompt: "1969 Apollo capsule",
        expected: ["bandpass", "peaking", "delay", "saturator", "gain"],
      },
      {
        prompt: "drive-thru intercom speaker",
        expected: ["highpass", "bandpass", "saturator", "delay", "compressor"],
      },
      { prompt: "through a wall", expected: ["lowpass", "lowpass", "peaking", "delay", "gain"] },
      { prompt: "cathedral reverb and 80s chorus", expected: ["eq3", "chorus", "reverb", "gain"] },
    ];

    for (const tc of cases) {
      const resolved = resolveDemoOpenUIResponse({ prompt: tc.prompt, mode: "build" });
      expect(resolved.isEdit).toBe(false);
      const parsed = expectCleanParse(resolved.code, tc.prompt);
      const graph = compileRackGraph(parsed, parsed.stateDeclarations);
      expect(graph.stages.map((s) => s.stageType)).toEqual(tc.expected);
      expect(isCreativeFxGraph(graph)).toBe(true);
      expect(summarizeCreativeTopology(graph).stageCount).toBe(tc.expected.length);
    }

    // Stacked twin lowpass rolls off >20dB at 4kHz
    const wall = resolveDemoOpenUIResponse({ prompt: "through a wall", mode: "build" });
    const wallParsed = expectCleanParse(wall.code, "wall");
    const wallGraph = compileRackGraph(wallParsed, wallParsed.stateDeclarations);
    expect(evaluateCompiledTransferCurveDb(4000, wallGraph)).toBeLessThan(-24);

    // Compositional edit
    const comp = resolveDemoOpenUIResponse({
      prompt: "add surgical 60Hz hum notch + slapback delay",
      currentProgram: STARTER_PODCAST_PROGRAM,
      mode: "edit",
    });
    expect(comp.isEdit).toBe(true);
    const merged = mergeStatements(STARTER_PODCAST_PROGRAM, comp.code);
    const parsedComp = expectCleanParse(merged, "notch+delay");
    const compGraph = compileRackGraph(parsedComp, parsedComp.stateDeclarations);
    expect(compGraph.stages[0]?.stageType).toBe("notch");
    expect(compGraph.stages.some((s) => s.stageType === "delay")).toBe(true);
    expect(evaluateCompiledTransferCurveDb(60, compGraph)).toBeLessThan(-16);
  });

  it("preserves active Groove source on every demo Edit-Mode patch and Fault Pin splice", () => {
    const grooveResp = resolveDemoOpenUIResponse({ prompt: "overcooked music", mode: "build" });
    const grooveBase = grooveResp.code;
    const baseParsed = expectCleanParse(grooveBase, "groove:base");
    const baseGraph = compileRackGraph(baseParsed, baseParsed.stateDeclarations);
    expect(baseGraph.source).not.toBeNull();

    const edits: EditPatchId[] = [
      "am-radio",
      "canyon-echo",
      "hall-reverb",
      "stereo-chorus",
      "analog-phaser",
      "sidechain-pump",
      "tape-crush",
      "lofi-vinyl",
      "surgical-dehum",
      "demud-highs",
    ];
    for (const editId of edits) {
      const patch = buildEditModePatch(grooveBase, editId);
      const merged = mergeStatements(grooveBase, patch);
      const parsed = expectCleanParse(merged, `groove+${editId}`);
      const graph = compileRackGraph(parsed, parsed.stateDeclarations);
      expect(graph.source?.title, `${editId} must keep groove`).toBe(baseGraph.source?.title);
    }

    const faultPatch = buildFaultPinPatch(grooveBase, {
      hz: 6500,
      label: "6.5kHz ESS",
      faultKind: "sibilance",
    });
    const mergedFault = mergeStatements(grooveBase, faultPatch);
    const parsedFault = expectCleanParse(mergedFault, "groove+fault");
    expect(compileRackGraph(parsedFault, parsedFault.stateDeclarations).source?.title).toBe(
      baseGraph.source?.title,
    );
  });

  it("survives progressive line-by-line streaming mergeStatements and literal $var extraction", () => {
    const patch = buildEditModePatch(STARTER_PODCAST_PROGRAM, "lofi-vinyl");
    let acc = "";
    for (const line of patch.split("\n")) {
      acc = acc ? `${acc}\n${line}` : line;
      expect(parser.parse(mergeStatements(STARTER_PODCAST_PROGRAM, acc)).root).not.toBeNull();
    }
    expectCleanParse(mergeStatements(STARTER_PODCAST_PROGRAM, acc), "stream:final");

    const literals = extractPatchedStateLiterals(patch);
    expect(literals.$lofiCrackle).toBe(true);
    expect(literals.$lofiDrive).toBe(64);
    expect(literals.$bypassLofi).toBe(false);
  });
});

describe("Per-effect comparison", () => {
  it("measures stereo energy after warmup, limits correction and ignores silence", () => {
    const buffer = createInstrumentedAudioContext().ctx.createBuffer(4, 128, 48000);
    const setPair = (index: number, value: number) => {
      buffer.getChannelData(index).fill(value, 32);
      buffer.getChannelData(index + 1).fill(-value, 32);
    };
    buffer.getChannelData(0).fill(1, 0, 32);
    setPair(0, 0.2);
    expect(levelMatch.comparisonTrimDb(buffer, 32)).toBeNull();
    setPair(2, 0.1);
    expect(levelMatch.comparisonTrimDb(buffer, 32)).toBeCloseTo(6.02, 2);
    setPair(2, 0.001);
    expect(levelMatch.comparisonTrimDb(buffer, 32)).toBe(12);
    setPair(0, 0.001);
    setPair(2, 0.2);
    expect(levelMatch.comparisonTrimDb(buffer, 32)).toBe(-24);
    setPair(0, Number.NaN);
    expect(levelMatch.comparisonTrimDb(buffer, 32)).toBeNull();
  });

  it("uses saved switches even when a generated module has a literal bypass flag", () => {
    const parsed = expectCleanParse(
      'root = Rack("Mix", "Test", "48kHz", [fx], [])\nfx = Module("tone", "TONE", "amber", "lowpass", false, [])',
      "literal switch",
    );
    expect(compileRackGraph(parsed, { $bypass_tone: true }).stages[0]?.bypassed).toBe(true);
    expect(compileRackGraph(parsed, { $bypass_tone: false }).stages[0]?.bypassed).toBe(false);
  });

  it("keeps playing, preserves the mix and reuses the match until a knob changes", async () => {
    const mock = createInstrumentedAudioContext();
    const engine = new DspEngine(() => mock.ctx);
    const parsed = expectCleanParse(STARTER_PODCAST_PROGRAM, "compare");
    const graph = compileRackGraph(parsed, parsed.stateDeclarations);
    const measure = vi.spyOn(levelMatch, "measureBypass").mockResolvedValue(-4);
    try {
      engine.syncGraph(graph);
      engine.restoreAudioBuffer(mock.ctx.createBuffer(2, 48000, 48000));
      await engine.play();
      const initial = mock.getTotalCreatedNodes();
      await engine.compareWithout("hpf");
      expect(engine.getComparison()).toEqual({ stageId: "hpf", measuring: false, trimDb: -4 });
      engine.endComparison();
      await engine.compareWithout("hpf");
      expect(measure).toHaveBeenCalledTimes(1);
      expect(graph.stages[0]?.bypassed).toBe(false);
      expect(engine.getIsPlaying()).toBe(true);
      expect(mock.getTotalCreatedNodes()).toBe(initial);
      engine.syncGraph(compileRackGraph(parsed, { ...parsed.stateDeclarations, $midGain: 3 }));
      expect(engine.getComparison()).toBeNull();
      expect(measure).toHaveBeenCalledTimes(1);
      await engine.compareWithout("hpf");
      expect(measure).toHaveBeenCalledTimes(2);
      engine.setBypass(true);
      expect(engine.getComparison()).toBeNull();
    } finally {
      measure.mockRestore();
      engine.dispose();
    }
  });

  it("keeps an early comparison through the final streamed modules and discards stale renders", async () => {
    const mock = createInstrumentedAudioContext();
    const engine = new DspEngine(() => mock.ctx);
    const parsed = expectCleanParse(STARTER_PODCAST_PROGRAM, "compare:stream");
    const graph = compileRackGraph(parsed, parsed.stateDeclarations);
    const partial = { ...graph, topologySignature: "hpf", stages: graph.stages.slice(0, 1) };
    const measure = vi
      .spyOn(levelMatch, "measureBypass")
      .mockResolvedValueOnce(-4)
      .mockResolvedValue(1);
    try {
      engine.syncGraph(partial, true);
      engine.restoreAudioBuffer(mock.ctx.createBuffer(2, 48000, 48000));
      await engine.play();
      await engine.compareWithout("hpf");
      engine.syncGraph(partial, false);
      engine.syncGraph(graph, false);
      expect(engine.getComparison()?.measuring).toBe(false);
      await Promise.resolve();
      expect(measure).toHaveBeenCalledTimes(2);
      expect(engine.getComparison()?.trimDb).toBe(1);
      const pending = engine.compareWithout("eq");
      expect(engine.getComparison()?.measuring).toBe(true);
      engine.pause();
      await pending;
      expect(engine.getComparison()).toBeNull();
    } finally {
      measure.mockRestore();
      engine.dispose();
    }
  });
});

describe("Honest WebAudio DSP Engine, Quadrature Chorus, Clickless Reverb & Standby FFT", () => {
  it("instantiates exact real WebAudio nodes, true stereo quadrature chorus, and dual-convolver reverb", () => {
    const mock = createInstrumentedAudioContext();
    const engine = new DspEngine(() => mock.ctx);
    expect(engine.getInstantiatedNodeCount()).toBe(0);

    // Sync podcast starter first (builds shell + starter chain)
    const podParsed = expectCleanParse(STARTER_PODCAST_PROGRAM, "dsp:pod");
    engine.syncGraph(compileRackGraph(podParsed, podParsed.stateDeclarations));
    expect(engine.getInstantiatedNodeCount()).toBeGreaterThan(20);

    // Reset factory counter & swap to reverb + chorus chain
    mock.resetCounter();
    const fxResp = resolveDemoOpenUIResponse({
      prompt: "cathedral reverb and 80s stereo chorus",
      mode: "build",
    });
    const fxParsed = expectCleanParse(fxResp.code, "dsp:fx");
    const fxGraph = compileRackGraph(fxParsed, fxParsed.stateDeclarations);
    engine.syncGraph(fxGraph);

    expect(engine.getInstantiatedNodeCount()).toBe(mock.getTotalCreatedNodes());
    const counts = mock.getCreatedByType();
    // Dual-convolver clickless reverb + true stereo splitter/merger dual-LFO quadrature chorus
    expect(counts.convolver).toBe(2);
    expect(counts.splitter).toBe(1);
    expect(counts.merger).toBe(1);
    expect(counts.oscillator).toBe(2);

    // Changing decay smoothly crossfades to alternate convolver instead of throwing or zeroing nodes
    const updatedState = { ...fxParsed.stateDeclarations, $revDecay: 1.4 };
    engine.syncGraph(compileRackGraph(fxParsed, updatedState));
    expect(engine.getInstantiatedNodeCount()).toBe(mock.getTotalCreatedNodes());
    engine.dispose();
  });

  it("holds active WebAudio chain alive during mid-stream New Rack (no 0 LIVE NODES drop)", () => {
    const mock = createInstrumentedAudioContext();
    const engine = new DspEngine(() => mock.ctx);
    const podParsed = expectCleanParse(STARTER_PODCAST_PROGRAM, "hold:pod");
    engine.syncGraph(compileRackGraph(podParsed, podParsed.stateDeclarations));
    const initialNodes = engine.getInstantiatedNodeCount();
    expect(initialNodes).toBeGreaterThan(0);

    // Partial New Rack mid-stream parses to 0 stages -> MUST keep active chain alive while streaming!
    engine.syncGraph({ topologySignature: "", stages: [], eqHandles: [], source: null }, true);
    expect(engine.getInstantiatedNodeCount()).toBe(initialNodes);
    engine.dispose();
  });

  it("flags unknown LLM stageTypes as honest PASSTHROUGH with 0dB transfer curve", () => {
    const prog = [
      `root = Rack("Grain Space", "Experimental granular", "48kHz · CUSTOM", [modGrain, modOut], [noteGrain])`,
      `$bypassGrain = false`,
      `$grainSize = 72`,
      `modGrain = Module("grain_fx", "GRAIN CLOUD", "violet", "granular", $bypassGrain, [kGrainSize])`,
      `kGrainSize = Knob("size", "GRAIN SIZE", "%", 0, 100, 1, $grainSize)`,
      `$bypassOut = false`,
      `$outputGain = 0`,
      `modOut = Module("output", "MASTER OUT", "amber", "gain", $bypassOut, [kOut])`,
      `kOut = Knob("gain", "GAIN", "dB", -12, 12, 0.5, $outputGain)`,
      `noteGrain = Note("GRANULAR", "Honest passthrough")`,
    ].join("\n");

    const parsed = expectCleanParse(prog, "unsupported");
    const graph = compileRackGraph(parsed, parsed.stateDeclarations);
    expect(graph.stages[0]?.unsupported).toBe(true);
    expect(graph.stages[0]?.requestedStageType).toBe("granular");
    expect(evaluateCompiledTransferCurveDb(1000, graph)).toBe(0);
  });

  it("computes real standby spectrum directly from loaded AudioBuffer (never fake 60Hz hum)", () => {
    const mock = createInstrumentedAudioContext();
    const engine = new DspEngine(() => mock.ctx);

    // Synthesize a pure 1000Hz tone buffer and feed via groove loader
    const grooveResp = resolveDemoOpenUIResponse({ prompt: "overcooked music", mode: "build" });
    const parsed = expectCleanParse(grooveResp.code, "groove:fft");
    const graph = compileRackGraph(parsed, parsed.stateDeclarations);
    if (!graph.source) throw new Error("Expected compiled groove source");
    const loaded = engine.loadGeneratedGroove(graph.source, false);
    expect(loaded.buffer).not.toBeNull();

    const standby = engine.getStandbySpectrumDb();
    expect(standby.length).toBeGreaterThanOrEqual(48);
    expect(standby.some((db) => db > -65)).toBe(true);

    // Verify Groove audio buffer itself has healthy stereo output
    const buf = synthesizeGrooveBuffer(mock.ctx, graph.source);
    expect(buf.numberOfChannels).toBe(2);
    expect(buf.duration).toBeGreaterThan(5);

    // Verify all 11 built-in demo clips (including Bohemian Rhapsody, Billie Jean, Hotel California & Copacabana) synthesize healthy stereo audio
    expect(DEMO_CLIPS.length).toBe(11);
    for (const clip of DEMO_CLIPS) {
      const res = engine.loadDemoClip(clip.id);
      expect(res.buffer, clip.id).not.toBeNull();
      expect(res.peaks.length, clip.id).toBeGreaterThan(32);
      if (
        clip.id === "bohemian-rhapsody" ||
        clip.id === "billie-jean" ||
        clip.id === "hotel-california" ||
        clip.id === "copacabana"
      ) {
        expect(res.duration, clip.id).toBeGreaterThan(38);
        expect(res.duration, clip.id).toBeLessThanOrEqual(MAX_GROOVE_SEC + 0.01);
      }
    }
    engine.dispose();
  }, 15_000);

  it("instantiates 4-stage allpass phaser & stereo autopan/pump tremolo + renders the full instrument and drum registries cleanly", () => {
    const mock = createInstrumentedAudioContext();
    const engine = new DspEngine(() => mock.ctx);

    // Tame Impala psych preset uses 4-stage allpass phaser + quadrature chorus + saturator + reverb
    const tame = resolveDemoOpenUIResponse({
      prompt: "Tame Impala Currents psychedelic synth groove",
      mode: "build",
    });
    const tameParsed = expectCleanParse(tame.code, "tame:psych");
    const tameGraph = compileRackGraph(tameParsed, tameParsed.stateDeclarations);
    expect(tameGraph.stages.some((s) => s.stageType === "phaser")).toBe(true);
    expect(tameGraph.source?.instrument).toBe("pad");
    expect(tameGraph.source?.drumStyle).toBe("psych");

    mock.resetCounter();
    engine.syncGraph(tameGraph);
    const tameCounts = mock.getCreatedByType();
    // 4 allpass biquads in phaser + chorus toneLP + saturator toneLP + reverb tailHP/dampLP = >= 7 biquads
    expect(tameCounts.biquad).toBeGreaterThanOrEqual(7);
    expect(tameCounts.oscillator).toBeGreaterThanOrEqual(3); // 1 phaser LFO + 2 quadrature chorus LFOs

    // Parcels disco-funk preset uses guitar + disco + phaser + sidechain pump tremolo
    const parcels = resolveDemoOpenUIResponse({
      prompt: "Parcels disco funk jam",
      mode: "build",
    });
    const parcelsParsed = expectCleanParse(parcels.code, "parcels:disco");
    const parcelsGraph = compileRackGraph(parcelsParsed, parcelsParsed.stateDeclarations);
    expect(parcelsGraph.stages.some((s) => s.stageType === "tremolo")).toBe(true);
    expect(parcelsGraph.source?.instrument).toBe("guitar");
    expect(parcelsGraph.source?.drumStyle).toBe("disco");

    // Scenic "Mesmerised" nu-disco preset uses shimmering stereo arp + disco + tremolo + delay + reverb
    const scenic = resolveDemoOpenUIResponse({
      prompt: "Mesmerised by Scenic dreamy synth",
      mode: "build",
    });
    const scenicParsed = expectCleanParse(scenic.code, "scenic:nudisco");
    const scenicGraph = compileRackGraph(scenicParsed, scenicParsed.stateDeclarations);
    expect(scenicGraph.source?.instrument).toBe("arp");
    expect(scenicGraph.source?.drumStyle).toBe("disco");
    expect(isCreativeFxGraph(scenicGraph)).toBe(true);

    // Silent chord symbols return empty array (never fallback to jarring C major!)
    expect(parseChordToFreqs("N.C.")).toHaveLength(0);
    expect(parseChordToFreqs(".")).toHaveLength(0);

    // Rich jazz/indie/pop chord extensions + slash inversions + half-diminished + altered dominants
    expect(parseChordToFreqs("Gmaj9")).toHaveLength(5);
    expect(parseChordToFreqs("Em9")).toHaveLength(5);
    expect(parseChordToFreqs("D6")).toHaveLength(4);
    expect(parseChordToFreqs("F7sus4")).toHaveLength(4);
    expect(parseChordToFreqs("Am7b5")).toHaveLength(4);
    expect(parseChordToFreqs("D7b9")).toHaveLength(5);
    expect(parseChordToFreqs("G13")).toHaveLength(5);
    const slashBbD = parseChordToFreqs("Bb/D");
    expect(slashBbD.length).toBeGreaterThanOrEqual(4);
    // Slash bass note D2 (~73.4Hz) sits below the C3–B3 chord voicing
    expect(slashBbD[0]).toBeLessThan(90);

    // Cover every registered voice and drum style, in addition to the named genre pairs.
    expect(GROOVE_INSTRUMENTS).toContain("flute");
    expect(GROOVE_DRUM_STYLES).toContain("none");
    const matrix = [
      {
        inst: "brass" as const,
        drum: "trap" as const,
        bpm: 117,
        bass: "F1,~,~,.,F1,~,C2,.,Db1,~,~,.,C1,~,G1,.",
        chords: "Fm,Fm,Db,C7",
      },
      {
        inst: "choir" as const,
        drum: "trap" as const,
        bpm: 138,
        bass: "C1,~,~,.,Ab1,~,~,.,F1,~,~,.,G1,~,.,.",
        chords: "Cm,Ab,Fm,G7",
      },
      {
        inst: "strings" as const,
        drum: "dnb" as const,
        bpm: 172,
        bass: "F1,~,~,~,Eb1,~,~,~,Db1,~,~,~,C1,~,~,~",
        chords: "Fm9,Eb9,Dbmaj9,C7",
      },
      {
        inst: "bell" as const,
        drum: "afro" as const,
        bpm: 108,
        bass: "A1,.,A1,E2,F1,.,F1,C2,G1,.,G1,D2,E1,.,E1,B1",
        chords: "Am7,Fmaj7,G6,Em7",
      },
      {
        inst: "distguitar" as const,
        drum: "rock" as const,
        bpm: 118,
        bass: "F2,F2,Bb2,Bb2,Ab2,Ab2,Db2,Db2",
        chords: "F5,Bb5,Ab5,Db5",
      },
      {
        inst: "guitar" as const,
        drum: "disco" as const,
        bpm: 117,
        bass: "G2,.,G3,G2,E2,.,E3,E2,C2,.,C3,C2,D2,.,D3,F#2",
        chords: "Gmaj9,Em9,Cmaj9,D6",
      },
      {
        inst: "pad" as const,
        drum: "psych" as const,
        bpm: 112,
        bass: "C2,.,C3,B2,B1,.,B2,A2,A1,.,A2,G2,E2,.,G2,B2",
        chords: "Cmaj9,Bm7,Am9,Em7",
      },
      {
        inst: "arp" as const,
        drum: "disco" as const,
        bpm: 117,
        bass: "G2,.,G3,G2,E2,.,E3,E2,C2,.,C3,C2,D2,.,D3,F#2",
        chords: "Gmaj9,Em9,Cmaj9,D6",
      },
      {
        inst: "wurlitzer" as const,
        drum: "disco" as const,
        bpm: 118,
        bass: "G2,.,G3,G2,E2,.,E3,E2,C2,.,C3,C2,D2,.,D3,F#2",
        chords: "Gmaj9,Em9,Cmaj9,D6",
      },
    ];
    const instruments = new Set<string>(matrix.map((row) => row.inst));
    const drums = new Set<string>(matrix.map((row) => row.drum));
    const extraVoices = GROOVE_INSTRUMENTS.filter((voice) => !instruments.has(voice));
    const extraKits = GROOVE_DRUM_STYLES.filter((kit) => !drums.has(kit));
    const rest = Array.from({ length: Math.max(extraVoices.length, extraKits.length) }, (_, i) => ({
      inst: extraVoices[i] ?? ("piano" as const),
      drum: extraKits[i] ?? ("none" as const),
      bpm: 126,
      bass: "C2,.,G2,E2,F2,.,C3,F2,G2,.,D3,G2,C2,.,.,.",
      chords: "Cm,Fm,G7,Cm",
    }));
    for (const row of [...matrix, ...rest]) {
      const buf = synthesizeGrooveBuffer(mock.ctx, {
        signature: `test:${row.inst}:${row.drum}`,
        title: row.inst,
        bpm: row.bpm,
        instrument: row.inst,
        drumStyle: row.drum,
        melody: "C5,~,.,Eb5,F5,.,C5,.,Ab4,~,.,Bb4,C5,.,G4,.",
        bass: row.bass,
        chords: row.chords,
        swing: 0.04,
      });
      const ch0 = buf.getChannelData(0);
      let peak = 0;
      let sumSq = 0;
      let count = 0;
      for (let i = 0; i < ch0.length; i += 23) {
        const v = ch0[i] ?? 0;
        expect(Number.isFinite(v), `${row.inst}/${row.drum} NaN sample`).toBe(true);
        sumSq += v * v;
        count += 1;
        if (Math.abs(v) > peak) peak = Math.abs(v);
      }
      const rms = Math.sqrt(sumSq / Math.max(1, count));
      expect(peak, `${row.inst}/${row.drum} should be audible`).toBeGreaterThan(0.2);
      expect(
        peak,
        `${row.inst}/${row.drum} must stay below harsh clipping ceiling`,
      ).toBeLessThanOrEqual(0.78);
      expect(
        rms,
        `${row.inst}/${row.drum} RMS loudness must stay comfortable (not deafening)`,
      ).toBeLessThanOrEqual(0.19);
    }

    // Verify Karplus-Strong fractional-delay tuning + expressive tokens (!, ?, >, +, /) synthesize cleanly
    const tuneBuf = synthesizeGrooveBuffer(mock.ctx, {
      signature: "test:tuning:expressive",
      title: "Expressive Check",
      bpm: 117,
      instrument: "brass",
      drumStyle: "trap",
      melody: "F4!,~,.,Ab4/G4,F4+C5,~,.,F4? F4!,~,.,Ab4,C5>D5,~,.,.",
      bass: "F1!,~,~,.,F1,~,>F2,. Db1!,~,~,.,C1,~,G1,.",
      chords: "Fm,Fm,Db,C7",
      swing: 0.02,
    });
    expect(tuneBuf.duration).toBeGreaterThan(7.5);
    const tuneCh0 = tuneBuf.getChannelData(0);
    for (let i = 0; i < tuneCh0.length; i += 64) {
      expect(Number.isFinite(tuneCh0[i])).toBe(true);
    }

    engine.dispose();
  }, 15_000);

  it("supports multi-section songs up to 60s max and trims uploaded files cleanly at 5 min max", async () => {
    const mock = createInstrumentedAudioContext();

    // 1. 16-bar Hotel California piano arrangement (~50.5s at 76 BPM) synthesizes cleanly with comfortable RMS
    const hotelChords = "Bm,F#7,A,E,G,D,Em,F#7,Bm,F#7,A,E,G,D,Em,F#7";
    const hotelPhrase =
      "F#4,B4,D5,F#5,E5,D5,C#5,A#4,E4,A4,C#5,E5,D5,C#5,B4,G#4,D4,G4,B4,D5,C#5,B4,A4,F#4,E4,G4,B4,E5,F#5,E5,D5,C#5";
    const hotelBuf = synthesizeGrooveBuffer(mock.ctx, {
      signature: "test:hotel-california-16bar",
      title: "Hotel California Piano",
      bpm: 76,
      instrument: "piano",
      drumStyle: "none",
      melody: `${hotelPhrase},${hotelPhrase},${hotelPhrase},${hotelPhrase}`,
      bass: "B2,F#2,A2,E2,G2,D2,E2,F#2,B2,F#2,A2,E2,G2,D2,E2,F#2",
      chords: hotelChords,
      swing: 0.04,
    });
    expect(hotelBuf.duration).toBeGreaterThan(45);
    expect(hotelBuf.duration).toBeLessThanOrEqual(MAX_GROOVE_SEC + 0.01);
    const hotelCh0 = hotelBuf.getChannelData(0);
    let hotelPeak = 0;
    let hotelSumSq = 0;
    let hotelCount = 0;
    for (let i = 0; i < hotelCh0.length; i += 64) {
      const v = hotelCh0[i] ?? 0;
      expect(Number.isFinite(v)).toBe(true);
      hotelSumSq += v * v;
      hotelCount += 1;
      if (Math.abs(v) > hotelPeak) hotelPeak = Math.abs(v);
    }
    expect(hotelPeak).toBeGreaterThan(0.2);
    expect(Math.sqrt(hotelSumSq / Math.max(1, hotelCount))).toBeLessThanOrEqual(0.19);

    // 2. Overlong 48-bar spec at 120 BPM hard-caps cleanly at 60s max without speeding up
    const cappedBuf = synthesizeGrooveBuffer(mock.ctx, {
      signature: "test:capped-60s",
      title: "Extended 48-Bar Track",
      bpm: 120,
      instrument: "synth",
      drumStyle: "disco",
      melody: Array(384).fill("C5").join(","),
      bass: Array(192).fill("C2").join(","),
      chords: Array(48).fill("Cmaj7").join(","),
      swing: 0,
    });
    expect(cappedBuf.duration).toBeLessThanOrEqual(MAX_GROOVE_SEC + 0.01);
    expect(cappedBuf.duration).toBeGreaterThan(55);

    // 3. Uploaded audio > 5 minutes (360s) trims cleanly to MAX_UPLOAD_SEC (300s) with trimmed=true
    const longMockCtx = {
      ...mock.ctx,
      decodeAudioData: async () => {
        const len = 360 * 100; // 360s at 100 Hz lightweight mock sampleRate
        const buf = mock.ctx.createBuffer(2, len, 100);
        buf.getChannelData(0).fill(0.25);
        buf.getChannelData(1).fill(0.25);
        return buf;
      },
    } as unknown as AudioContext;
    const uploadEngine = new DspEngine(() => longMockCtx);
    const fakeBlob = new Blob([new Uint8Array(16)], { type: "audio/wav" });
    const loaded = await uploadEngine.loadAudioBlob(fakeBlob, "long-mix.wav");
    expect(loaded.trimmed).toBe(true);
    expect(loaded.buffer.duration).toBeCloseTo(MAX_UPLOAD_SEC, 2);
    // Smooth fade-out at the very end so trim never clicks
    expect(Math.abs(loaded.buffer.getChannelData(0)[loaded.buffer.length - 1] ?? 1)).toBeLessThan(
      0.05,
    );
    uploadEngine.dispose();
  }, 15_000);

  it("evaluates fault pins direction-aware and tunes default Podcast rack accurately", () => {
    const acousticMeta = DEMO_CLIPS.find((c) => c.id === "bedroom-acoustic");
    const podcastMeta = DEMO_CLIPS.find((c) => c.id === "podcast-mic");
    expect(acousticMeta).toBeDefined();
    expect(podcastMeta).toBeDefined();

    const acPins = analyzeAudioBufferFaults(null, acousticMeta ?? null);
    const thinPin = acPins.find((p) => p.faultKind === "thin");
    expect(thinPin).toBeDefined();
    if (thinPin) {
      expect(evaluateFaultPinStatus(thinPin, -10).status).toBe("worsened");
      expect(evaluateFaultPinStatus(thinPin, 5.5).status).toBe("resolved");
    }

    const podPins = analyzeAudioBufferFaults(null, podcastMeta ?? null);
    const parsed = expectCleanParse(STARTER_PODCAST_PROGRAM, "pod:faults");
    const graph = compileRackGraph(parsed, parsed.stateDeclarations);
    const humPin = podPins.find((p) => p.hz === 60);
    const mudPin = podPins.find((p) => p.hz === 180);
    const essPin = podPins.find((p) => p.hz === 6500);
    expect(
      humPin && evaluateFaultPinStatus(humPin, evaluateCompiledTransferCurveDb(60, graph)).status,
    ).toBe("resolved");
    expect(
      mudPin && evaluateFaultPinStatus(mudPin, evaluateCompiledTransferCurveDb(180, graph)).status,
    ).toBe("resolved");
    // The neutral master leaves sibilance for a separate, targeted repair.
    expect(Math.abs(evaluateCompiledTransferCurveDb(6500, graph))).toBeLessThanOrEqual(0.25);
    expect(
      essPin && evaluateFaultPinStatus(essPin, evaluateCompiledTransferCurveDb(6500, graph)).status,
    ).toBe("unresolved");
  });
});

describe("Shared Server API, Reasoning Effort Speed Fix, SSE Error Handling & Share URLs", () => {
  it("configures OpenAI Responses API (gpt-6.2-sol, medium reasoning, fast tier, selective web_search) and Gemini 4 fallback", async () => {
    const openaiCandidates = getOpenAIModelCandidates(undefined);
    expect(openaiCandidates[0]).toBe("gpt-6.2-sol");
    const buildReq = buildOpenAIRequestBody(
      "gpt-6.2-sol",
      [
        { role: "system", content: "sys" },
        { role: "user", content: "Copacabana" },
      ],
      "medium",
      "fast",
      true,
    );
    expect(buildReq.reasoning).toEqual({ effort: "medium" });
    expect(buildReq.service_tier).toBe("fast");
    expect(buildReq.stream).toBe(true);
    expect(buildReq.tools).toEqual([{ type: "web_search", search_context_size: "low" }]);

    const editReq = buildOpenAIRequestBody("gpt-6.2-sol", [], "medium", "fast", false);
    expect("tools" in editReq).toBe(false);

    // Responses API SSE emits SEARCHING_SENTINEL on web_search_call + streams output_text.delta
    const respSse = [
      `data: {"type":"response.web_search_call.in_progress"}\n\n`,
      `data: {"type":"response.output_text.delta","delta":"root = Rack(\\"Copa\\")"}\n\n`,
    ].join("");
    const respStream = createSseToTextStream(
      new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(new TextEncoder().encode(respSse));
          c.close();
        },
      }),
    );
    const respText = await new Response(respStream).text();
    expect(respText).toBe(`${SEARCHING_SENTINEL}root = Rack("Copa")`);

    const status = (await handleStatusRequest({ OPENAI_API_KEY: "sk-test" }).json()) as {
      mode: string;
      provider: string;
      model: string;
      reasoningEffort: string;
      serviceTier: string;
    };
    expect(status.mode).toBe("gateway");
    expect(status.provider).toBe("openai");
    expect(status.model).toBe("gpt-6.2-sol");
    expect(status.reasoningEffort).toBe("medium");
    expect(status.serviceTier).toBe("fast");

    const editCandidates = getModelCandidates(undefined, true);
    expect(editCandidates[0]).toBe("google/gemini-4-hydrogen-free");
    const buildCandidates = getModelCandidates(undefined, false);
    expect(buildCandidates[0]).toBe("google/gemini-4-neon-free");

    const hydroReq = buildGatewayRequestBody("google/gemini-4-hydrogen-free", []);
    expect(hydroReq.reasoning_effort).toBe("low");
    const neonReq = buildGatewayRequestBody("google/gemini-4-neon-free", []);
    expect(neonReq.reasoning_effort).toBe("minimal");
    const flashReq = buildGatewayRequestBody("google/gemini-3.6-flash-free", []);
    expect("reasoning_effort" in flashReq).toBe(false);
  });

  it("classifies smart prompt intent cleanly (edits vs bare song names/beats/worlds/blank)", () => {
    expect(classifyPromptMode("add lush hall reverb", STARTER_PODCAST_PROGRAM)).toBe("edit");
    expect(classifyPromptMode("tame harsh 6.5kHz sibilance", STARTER_PODCAST_PROGRAM)).toBe("edit");
    expect(classifyPromptMode("+ canyon slapback delay", STARTER_PODCAST_PROGRAM)).toBe("edit");
    expect(classifyPromptMode("too muddy at 200Hz", STARTER_PODCAST_PROGRAM)).toBe("edit");
    expect(classifyPromptMode("make the reverb wetter", STARTER_PODCAST_PROGRAM)).toBe("edit");
    expect(classifyPromptMode("Copacabana", STARTER_PODCAST_PROGRAM)).toBe("build");
    expect(classifyPromptMode("Billie Jean", STARTER_PODCAST_PROGRAM)).toBe("build");
    expect(classifyPromptMode("Bohemian Rhapsody", STARTER_PODCAST_PROGRAM)).toBe("build");
    expect(classifyPromptMode("overcooked music", STARTER_PODCAST_PROGRAM)).toBe("build");
    expect(classifyPromptMode("Tame Impala Currents psych synth", STARTER_PODCAST_PROGRAM)).toBe(
      "build",
    );
    expect(classifyPromptMode("Parcels disco funk jam", STARTER_PODCAST_PROGRAM)).toBe("build");
    expect(classifyPromptMode("Mesmerised by Scenic", STARTER_PODCAST_PROGRAM)).toBe("build");
    expect(classifyPromptMode("1969 Apollo capsule", STARTER_PODCAST_PROGRAM)).toBe("build");
    expect(classifyPromptMode("chill lo-fi jazz beat", STARTER_PODCAST_PROGRAM)).toBe("build");
    expect(classifyPromptMode("Bohemian Rhapsody in synth pop", STARTER_PODCAST_PROGRAM)).toBe(
      "build",
    );
    expect(classifyPromptMode("Hotel California piano", STARTER_PODCAST_PROGRAM)).toBe("build");
    expect(classifyPromptMode("add warmth", CLEAN_SCRATCH_PROGRAM)).toBe("build");
  });

  it("detects in-stream OpenUI Gateway JSON error chunks and fails over instead of returning silent empty 200", async () => {
    const ssePayload = `data: {"error":{"message":"You've used today's free-model requests.","type":"promotion_blocked","code":429}}\n\n`;
    const upstream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(ssePayload));
        controller.close();
      },
    });
    const out = createSseToTextStream(upstream);
    const reader = out.getReader();
    await expect(reader.read()).rejects.toThrow(/free-model requests/);

    // Verify full handleRackRequest failover when gateway sends HTTP 200 + SSE error chunk
    const origFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls += 1;
      return new Response(
        new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(new TextEncoder().encode(ssePayload));
            c.close();
          },
        }),
        { status: 200, headers: { "Content-Type": "text/event-stream" } },
      );
    }) as typeof fetch;

    try {
      const req = new Request("http://localhost/api/rack", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "Create a 55 second original synth pop song at 120 BPM",
          mode: "build",
        }),
      });
      const res = await handleRackRequest(req, { THESYS_API_KEY: "test-key" });
      expect(fetchCalls).toBe(3); // Tried all 3 models in failover chain
      expect(res.status).toBe(200);
      expect(res.headers.get("X-Racksmith-Mode")).toBe("demo");
      expect(res.headers.get("X-Racksmith-Fallback")).toBe("quota");
      const text = await res.text();
      const parsed = expectCleanParse(text, "failover:original");
      const graph = compileRackGraph(parsed, parsed.stateDeclarations);
      expect(graph.source?.title).toContain("Night Drive");
      const mock = createInstrumentedAudioContext();
      if (!graph.source) throw new Error("Expected Groove source");
      const buf = synthesizeGrooveBuffer(mock.ctx, graph.source);
      expect(buf.duration).toBeGreaterThan(50);
      expect(buf.duration).toBeLessThanOrEqual(MAX_GROOVE_SEC + 0.01);
    } finally {
      globalThis.fetch = origFetch;
    }
  }, 15_000);

  it("round-trips OpenUI Lang + reactive $state cleanly in stateless #rack= share URLs", () => {
    const state = { $hpfFreq: 160, $lowGain: -9.5, $bypassHpf: false };
    const hash = encodeRackToHash(STARTER_PODCAST_PROGRAM, state);
    expect(hash.startsWith("#rack=")).toBe(true);

    const decoded = decodeRackFromHash(hash);
    expect(decoded).not.toBeNull();
    expect(decoded?.program).toBe(STARTER_PODCAST_PROGRAM);
    expect(decoded?.state).toEqual(state);

    // Rejects malformed / empty / non-rack hashes safely
    expect(decodeRackFromHash("")).toBeNull();
    expect(decodeRackFromHash("#rack=!!!not-valid-base64!!!")).toBeNull();
    expect(decodeRackFromHash("#other=123")).toBeNull();
  });
});
