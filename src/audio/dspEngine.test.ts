import { createParser } from "@openuidev/lang-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getRackLibrarySpec } from "../lib/rack-schema";
import * as demos from "./demoClips";
import { DspEngine, readBool, readDelay, readPredelay } from "./dspEngine";
import {
  type CompiledGraphSpec,
  type CompiledStageSpec,
  compileRackGraph,
  type DspStageType,
  evaluateCompiledTransferCurveDb,
  evaluateStageTransferCurveDb,
  summarizeCreativeTopology,
} from "./graphCompiler";
import type { CompiledGrooveSpec } from "./grooveConstants";
import * as sampleBank from "./sampleBank";
import { songDemoSpec } from "./songCatalog";
import { synthWorkerClient } from "./synthWorkerClient";

function stage(
  type: DspStageType,
  params: CompiledStageSpec["params"] = {},
  bypassed = false,
): CompiledStageSpec {
  return {
    id: type,
    name: type,
    statementId: type,
    stageType: type,
    accent: "amber",
    bypassed,
    unsupported: false,
    bypassVarName: null,
    controls: [],
    params,
  };
}

function graph(...stages: CompiledStageSpec[]): CompiledGraphSpec {
  return {
    topologySignature: stages.map((s) => s.id).join(">"),
    stages,
    source: null,
    eqHandles: [],
  };
}

function pcm(channels = 1, length = 48000, sampleRate = 48000) {
  const data = Array.from({ length: channels }, () => new Float32Array(length));
  return {
    sampleRate,
    length,
    duration: length / sampleRate,
    numberOfChannels: channels,
    getChannelData: (n: number) => data[n],
    copyToChannel: (samples: Float32Array, n: number) => data[n]?.set(samples),
  } as AudioBuffer;
}

// Vitest runs in Node. Capture the parameters sent to Web Audio, leaving scheduling,
// bindings, state transitions, analysis and WAV serialization in the real engine.
function context(sampleRate = 48000) {
  const sources: ReturnType<typeof source>[] = [];
  const filters: ReturnType<typeof biquad>[] = [];
  const analysers: ReturnType<typeof analyser>[] = [];
  const splitterFeeds: ReturnType<typeof node>[] = [];
  const impulses: AudioBuffer[] = [];
  type Sink = { kind?: string; gain?: { value: number } };
  const edges = new Map<object, Set<Sink>>();
  function hasSignalPath(from: object, to: object, seen = new Set<object>()): boolean {
    if (from === to) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    for (const next of edges.get(from) ?? []) {
      if (next.kind === "gain" && next.gain?.value === 0) continue;
      if (hasSignalPath(next, to, seen)) return true;
    }
    return false;
  }
  function param(value = 0) {
    const set = (next: number) => {
      p.value = next;
    };
    const p = {
      value,
      cancelScheduledValues() {},
      setTargetAtTime: set,
      setValueAtTime: set,
      linearRampToValueAtTime: set,
    };
    return p;
  }
  function node(kind = "") {
    return {
      kind,
      channelCount: 2,
      channelCountMode: "max",
      connect(target: Sink) {
        if (!edges.has(this)) edges.set(this, new Set());
        edges.get(this)?.add(target);
        if (target.kind === "splitter") splitterFeeds.push(this);
        return target;
      },
      disconnect(target?: Sink) {
        if (target) edges.get(this)?.delete(target);
        else edges.delete(this);
      },
    };
  }
  function source() {
    return {
      ...node(),
      buffer: null,
      loop: false,
      onended: null as (() => void) | null,
      start: vi.fn(),
      stop: vi.fn(),
    };
  }
  function biquad() {
    return { ...node(), type: "lowpass", frequency: param(), gain: param(), Q: param() };
  }
  function analyser() {
    return {
      ...node(),
      fftSize: 2048,
      frequencyBinCount: 1024,
      getFloatFrequencyData(out: Float32Array) {
        out.fill(-Infinity);
      },
      getFloatTimeDomainData(out: Float32Array) {
        out.fill(0);
      },
    };
  }
  const ctx = {
    sampleRate,
    currentTime: 0,
    state: "running",
    destination: node(),
    createBuffer: pcm,
    createGain: () => ({ ...node("gain"), gain: param(1) }),
    createBiquadFilter: () => {
      const b = biquad();
      filters.push(b);
      return b;
    },
    createBufferSource: () => {
      const s = source();
      sources.push(s);
      return s;
    },
    createAnalyser: () => {
      const a = analyser();
      analysers.push(a);
      return a;
    },
    createDynamicsCompressor: () => ({
      ...node(),
      threshold: param(),
      knee: param(),
      ratio: param(),
      attack: param(),
      release: param(),
      reduction: -7,
    }),
    createWaveShaper: () => node(),
    createConvolver: () => ({
      ...node(),
      set buffer(ir: AudioBuffer) {
        impulses.push(ir);
      },
    }),
    createDelay: () => ({ ...node(), delayTime: param() }),
    createOscillator: () => ({ ...node(), frequency: param(), start() {}, stop() {} }),
    createChannelSplitter: () => node("splitter"),
    createChannelMerger: () => node(),
    resume: async () => {},
    close: async () => {},
  } as unknown as AudioContext;
  return { ctx, sources, filters, analysers, splitterFeeds, hasSignalPath, edges, impulses };
}

function setup(...stages: CompiledStageSpec[]) {
  const fixture = context();
  const engine = new DspEngine(() => fixture.ctx);
  engine.syncGraph(graph(...stages));
  engine.restoreAudioBuffer(pcm());
  return { ...fixture, engine };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the displayed response follows the audio controls", () => {
  it("converts only low/high-pass linear Q to Web Audio resonance in dB", () => {
    const { filters } = setup(
      stage("highpass", { freq: 145 }),
      stage("lowpass", { freq: 8000, q: 0.85 }),
      stage("peaking", { freq: 1600, q: 1.6 }),
      stage("notch", { freq: 60, q: 10 }),
    );
    const cutoffs = filters.filter((f) => f.frequency.value === 145);
    expect(cutoffs).toHaveLength(2);
    for (const f of cutoffs) expect(f.Q.value).toBeCloseTo(-3.0103, 3);
    expect(filters.find((f) => f.frequency.value === 8000)?.Q.value).toBeCloseTo(
      20 * Math.log10(0.85),
      3,
    );
    expect(filters.find((f) => f.type === "peaking")?.Q.value).toBe(1.6);
    expect(filters.find((f) => f.type === "notch")?.Q.value).toBe(10);
  });

  it("matches gain", () => {
    expect(evaluateStageTransferCurveDb(440, stage("gain", { gain: -10 }))).toBe(-10);
  });
  it.each(["saturator", "lofi"] as const)("matches zero wet mix for %s", (type) => {
    const dry = stage(type, { drive: 100, mix: 0, tone: 1800, crackle: false });
    expect(evaluateStageTransferCurveDb(8000, dry)).toBe(0);
  });

  it("retains edge filters", () => {
    expect(evaluateStageTransferCurveDb(20, stage("highpass", { freq: 20 }))).toBeCloseTo(
      -6.0206,
      3,
    );
  });
  it("uses the same default cutoff as playback", () => {
    expect(evaluateStageTransferCurveDb(5000, stage("lowpass"))).toBeCloseTo(
      20 * Math.log10(0.85),
      3,
    );
  });
  it("uses the context sample rate", () => {
    const filter = stage("lowpass", { freq: 12000, q: Math.SQRT1_2 });
    for (const sr of [44100, 48000]) {
      const ratio = Math.tan((Math.PI * 16000) / sr) / Math.tan((Math.PI * 12000) / sr);
      const expected = -10 * Math.log10(1 + ratio ** 4);
      expect(evaluateCompiledTransferCurveDb(16000, graph(filter), sr)).toBeCloseTo(expected, 3);
    }
  });

  it("reports no gain reduction for a bypassed compressor", async () => {
    const { engine } = setup(stage("compressor", {}, true));
    await engine.play();
    expect(engine.getTelemetry().gainReductionDb).toBe(0);
  });
});

describe("transport and source ownership", () => {
  it("stops at the actual end and replays a non-looping song from its start", async () => {
    const { engine, ctx, sources } = setup(stage("gain"));
    const states: boolean[] = [];
    const unsubscribe = engine.subscribePlayback(() => states.push(engine.getIsPlaying()));
    engine.setLooping(false);
    await engine.play();
    const source = sources.at(-1);
    expect(source?.loop).toBe(false);
    Object.assign(ctx, { currentTime: 1.05 });
    expect(engine.getCurrentTime()).toBe(1);
    source?.onended?.();
    expect(engine.getIsPlaying()).toBe(false);
    expect(engine.getTelemetry().progress).toBe(1);
    await engine.play();
    expect(sources.at(-1)?.start).toHaveBeenCalledWith(0, 0);
    expect(states).toEqual([true, false, true]);
    unsubscribe();
    engine.pause();
    expect(states).toHaveLength(3);
  });

  it("preserves the playhead across loop changes and ignores old end events", async () => {
    const { engine, ctx, sources } = setup(stage("gain"));
    await engine.play();
    const staleEnd = sources.at(-1)?.onended;
    Object.assign(ctx, { currentTime: 2.3 });
    engine.setLooping(false);
    expect(engine.getCurrentTime()).toBeCloseTo(0.3);
    expect(sources.at(-1)?.loop).toBe(false);
    engine.seek(0.55);
    staleEnd?.();
    expect(engine.getIsPlaying()).toBe(true);
    expect(engine.getCurrentTime()).toBeCloseTo(0.55);
    engine.setLooping(true);
    expect(engine.getLooping()).toBe(true);
    expect(sources.at(-1)?.loop).toBe(true);
  });

  it("ignores a decoded recording when another clip has already won", async () => {
    const { engine, ctx } = setup(stage("gain"));
    let finish: (value: AudioBuffer) => void = () => {};
    const decode = new Promise<AudioBuffer>((resolve) => {
      finish = resolve;
    });
    ctx.decodeAudioData = () => decode;
    const stale = engine.loadAudioBlob(new Blob(["test"]), "old.wav");
    const selected = pcm(2, 96000);
    engine.restoreAudioBuffer(selected);
    finish(pcm());
    expect((await stale).applied).toBe(false);
    expect(engine.getCurrentBuffer()).toBe(selected);
    const next = await engine.loadAudioBlob(new Blob(["test"]), "next.wav");
    expect(next.applied).toBe(true);
    expect(engine.getCurrentBuffer()).toBe(next.buffer);
  });

  it("cancels URL upgrades before a different selection finishes decoding", async () => {
    const { engine, ctx } = setup(stage("gain"));
    const selected = engine.getCurrentBuffer();
    vi.stubGlobal("fetch", async () => new Response(new ArrayBuffer(10)));
    ctx.decodeAudioData = async () => pcm(1, 200);
    const upgrade = engine.loadDemoClipFromUrl("podcast-mic", "/podcast.mp3");
    engine.cancelPendingSelection();
    expect(await upgrade).toBeNull();
    expect(engine.isDemoClipCached("podcast-mic")).toBe(false);
    expect(engine.getCurrentBuffer()).toBe(selected);
  });
});

describe("live repair levels", () => {
  it("requires playback and an audible input at the pin frequency", async () => {
    const { engine, analysers } = setup(stage("gain"));
    expect(engine.getPinLevels(6500)).toBeNull();
    await engine.play();
    expect(engine.getPinLevels(6500)).toBeNull();
    for (const analyser of analysers) {
      analyser.getFloatTimeDomainData = (out) => {
        for (let n = 0; n < out.length; n++)
          out[n] = 0.4 * Math.sin((2 * Math.PI * 180 * n) / 48000);
      };
    }
    expect(engine.getPinLevels(6500)).toBeNull();
    expect(engine.getPinLevels(180)?.beforeDb).toBeCloseTo(20 * Math.log10(0.4), 1);
    expect(engine.getPinLevels(24001)).toBeNull();
    engine.pause();
    expect(engine.getPinLevels(180)).toBeNull();
  });
});

function mockOffline() {
  const renders: ReturnType<typeof context>[] = [];
  vi.stubGlobal(
    "OfflineAudioContext",
    class {
      constructor(channels: number, frames: number, sampleRate: number) {
        const fixture = context(sampleRate);
        renders.push(fixture);
        Object.assign(this, fixture.ctx, {
          startRendering: async () => pcm(channels, frames, sampleRate),
        });
      }
    },
  );
  return renders;
}

async function wavInfo(wav: Blob) {
  const view = new DataView(await wav.arrayBuffer());
  const channels = view.getUint16(22, true);
  return {
    channels,
    frames: view.getUint32(40, true) / (2 * channels),
    sampleRate: view.getUint32(24, true),
  };
}

describe("offline and live channel routing", () => {
  it.each(["chorus", "tremolo"] as const)("upmixes mono before the %s splitter", async (type) => {
    const { splitterFeeds, engine } = setup(stage(type, { mix: 100, stereo: 100 }));
    const renders = mockOffline();
    const info = await wavInfo(await engine.exportProcessedWav());
    for (const feeds of [splitterFeeds, renders[0]?.splitterFeeds ?? []]) {
      expect(feeds.length).toBeGreaterThan(0);
      expect(feeds.at(-1)?.channelCountMode).toBe("explicit");
      expect(feeds.at(-1)?.channelCount).toBe(2);
    }
    expect(info).toEqual({ channels: 2, frames: 48000, sampleRate: 48000 });
  });

  it("keeps loop length by default and includes delayed reverb when requested", async () => {
    const { engine } = setup(
      stage("delay", { time: 1400, feedback: 0 }),
      stage("reverb", { decay: 1 }),
    );
    mockOffline();
    expect(await wavInfo(await engine.exportProcessedWav())).toEqual({
      channels: 2,
      frames: 48000,
      sampleRate: 48000,
    });
    const tail = await wavInfo(await engine.exportProcessedWav({ includeTail: true }));
    expect(tail.frames).toBeGreaterThanOrEqual(48000 * (1 + 1.4 + 1));
    engine.setBypass(true);
    expect(await wavInfo(await engine.exportProcessedWav({ includeTail: true }))).toEqual({
      channels: 1,
      frames: 48000,
      sampleRate: 48000,
    });
  });

  it("accounts for feedback repeats while ignoring dry and bypassed tails", async () => {
    const { engine } = setup(stage("delay", { time: 250, feedback: 50 }));
    mockOffline();
    const wet = await wavInfo(await engine.exportProcessedWav({ includeTail: true }));
    expect(wet.frames).toBeGreaterThanOrEqual(48000 * 3.5);
    engine.syncGraph(graph(stage("delay", { mix: 0 }), stage("reverb", { decay: 6 }, true)));
    const dry = await wavInfo(await engine.exportProcessedWav({ includeTail: true }));
    expect(dry).toEqual({ channels: 1, frames: 48000, sampleRate: 48000 });
  });

  it("does not measure the intro again at the end of a one-shot comparison", async () => {
    const { engine } = setup(stage("gain"));
    const renders = mockOffline();
    engine.setLooping(false);
    engine.seek(0.95);
    await engine.play();
    await engine.compareWithout("gain");
    expect(renders[0]?.sources[0]?.loop).toBe(false);
  });
});

const duet: CompiledGrooveSpec = {
  title: "Duet",
  signature: "duet",
  instrument: "piano",
  harmonyInstrument: "strings",
  drumStyle: "none",
  bpm: 120,
  melody: "C4",
  chords: "C",
  bass: "",
  swing: 0,
};

function workerResult(frames = 16) {
  return {
    sampleRate: 48000,
    left: new Float32Array(frames),
    right: new Float32Array(frames),
    peaks: [0.1],
    standby: new Float32Array(48),
  };
}

describe("on-demand rendering and sample revisions", () => {
  it("starts a fresh song at zero but stays on the same beat during tempo and mix edits", async () => {
    const { engine, ctx, sources } = setup(stage("gain"));
    vi.spyOn(sampleBank, "preloadGrooveSamples").mockResolvedValue(false);
    vi.spyOn(synthWorkerClient, "synthesizeGroove").mockResolvedValue(workerResult(48000 * 4));
    await engine.play();
    Object.assign(ctx, { currentTime: 0.75 });
    await engine.loadGeneratedGrooveAsync(duet);
    expect(engine.getCurrentTime()).toBe(0);
    Object.assign(ctx, { currentTime: 1.25 });
    const slow = { ...duet, bpm: 60, signature: "slower" };
    const count = sources.length;
    const job = engine.loadGeneratedGrooveAsync(slow, false, undefined, duet);
    Object.assign(ctx, { currentTime: 1.5 });
    await job;
    expect(engine.getCurrentTime()).toBeCloseTo(1.5);
    expect(sources).toHaveLength(count + 1);
    expect(sources.at(-1)?.start).toHaveBeenCalledWith(0, 1.5);
    engine.pause();
    await engine.loadGeneratedGrooveAsync(slow, false, undefined, slow);
    expect(engine.getCurrentTime()).toBeCloseTo(1.5);
    expect(engine.getIsPlaying()).toBe(false);
  });
  it("does not start a sample pack for an effects rack with an upload", () => {
    const drums = vi.spyOn(sampleBank, "preloadDrumSamples");
    setup(stage("gain"));
    expect(drums).not.toHaveBeenCalled();
  });

  it("evicts the least recently used PCM across demos and generated grooves by byte size", async () => {
    const { ctx } = context();
    const engine = new DspEngine(() => ctx, 256);
    const render = vi.spyOn(synthWorkerClient, "synthesizeDemo").mockResolvedValue(workerResult());
    vi.spyOn(synthWorkerClient, "synthesizeGroove").mockResolvedValue(workerResult());
    await engine.loadDemoClipAsync("raw-synth-arp");
    await engine.loadDemoClipAsync("arcade-maze");
    await engine.loadDemoClipAsync("raw-synth-arp");
    await engine.loadGeneratedGrooveAsync(duet);
    expect(engine.isDemoClipCached("raw-synth-arp")).toBe(true);
    expect(engine.isDemoClipCached("arcade-maze")).toBe(false);
    render.mockResolvedValueOnce(workerResult(64));
    const oversized = await engine.loadDemoClipAsync("arcade-platformer");
    expect(engine.getCurrentBuffer()).toBe(oversized.buffer);
    expect(engine.isDemoClipCached("arcade-platformer")).toBe(false);
    expect(render).toHaveBeenCalledTimes(3);
    engine.dispose();
    expect(engine.getCurrentBuffer()).toBeNull();
    expect(engine.isDemoClipCached("raw-synth-arp")).toBe(false);
  });

  it("uses all active instrument banks, and replaces a procedural cache hit once samples are ready", async () => {
    const { engine } = setup(stage("gain"));
    const preload = vi.spyOn(sampleBank, "preloadGrooveSamples").mockResolvedValue(false);
    const render = vi
      .spyOn(synthWorkerClient, "synthesizeGroove")
      .mockResolvedValue(workerResult());
    const initial = await engine.loadGeneratedGrooveAsync(duet);
    expect(preload).toHaveBeenCalledWith(expect.anything(), ["piano", "strings"], "none");
    const harmony = Array.from({ length: 4 }, (_, i) => ({
      midi: 48 + i,
      freq: 128 + i,
      sampleRate: 48000,
      data: new Float32Array(512),
    }));
    sampleBank.hydrateInstrumentSamples("strings", harmony);
    const next = await engine.loadGeneratedGrooveAsync(duet);
    expect(next.buffer).not.toBe(initial.buffer);
    const cached = await engine.loadGeneratedGrooveAsync(duet);
    expect(cached.buffer).toBe(next.buffer);
    expect(render).toHaveBeenCalledTimes(2);
  });

  it("rejects a late upgrade even when the buffer is selected again", async () => {
    const { engine } = setup(stage("gain"));
    const onUpgrade = vi.fn();
    let finish: () => void = () => {};
    const samplesPending = new Promise<boolean>((resolve) => {
      finish = () => resolve(true);
    });
    vi.spyOn(sampleBank, "preloadGrooveSamples").mockReturnValue(samplesPending);
    vi.spyOn(synthWorkerClient, "synthesizeGroove").mockResolvedValue(workerResult());
    const loaded = await engine.loadGeneratedGrooveAsync(duet, false, onUpgrade);
    if (!loaded.buffer) throw new Error("missing initial render");
    engine.restoreAudioBuffer(loaded.buffer);
    sampleBank.hydrateInstrumentSamples(
      "piano",
      Array.from({ length: 4 }, (_, i) => ({
        midi: 48 + i,
        freq: 128 + i,
        sampleRate: 48000,
        data: new Float32Array(512),
      })),
    );
    finish();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(engine.getCurrentBuffer()).toBe(loaded.buffer);
    expect(onUpgrade).not.toHaveBeenCalled();
  });

  it("deduplicates concurrent renders of the same groove and commits only the newest request", async () => {
    const { engine } = setup(stage("gain"));
    const render = vi
      .spyOn(synthWorkerClient, "synthesizeGroove")
      .mockResolvedValue(workerResult());
    const [first, second] = await Promise.all([
      engine.loadGeneratedGrooveAsync(duet),
      engine.loadGeneratedGrooveAsync(duet),
    ]);
    expect(render).toHaveBeenCalledTimes(1);
    expect(first.applied).toBe(false);
    expect(second.applied).toBe(true);
    expect(engine.getCurrentBuffer()).toBe(second.buffer);
  });
});

describe("picker and prompt parity", () => {
  it("renders the same score once and syncs the same banks in either entry point", async () => {
    const { engine } = setup(stage("gain"));
    const score = songDemoSpec("billie-jean");
    if (!score) throw new Error("missing example");
    const preload = vi.spyOn(sampleBank, "preloadGrooveSamples").mockResolvedValue(false);
    const render = vi.spyOn(synthWorkerClient, "synthesizeDemo").mockResolvedValue(workerResult());
    const generate = vi
      .spyOn(synthWorkerClient, "synthesizeGroove")
      .mockResolvedValue(workerResult());
    const chosen = await engine.loadDemoClipAsync("billie-jean");
    const generated = await engine.loadGeneratedGrooveAsync(score);
    expect(preload.mock.calls.map((c) => [c[1], c[2]])).toEqual([
      [["synth", "strings"], "funk"],
      [["synth", "strings"], "funk"],
    ]);
    expect(render).toHaveBeenCalledWith("billie-jean", 48000, ["synth", "strings"]);
    expect(generate).not.toHaveBeenCalled();
    expect(generated.buffer).toBe(chosen.buffer);
    expect(engine.isDemoClipCached("billie-jean")).toBe(true);
  });

  it("upgrades the active take when samples load before its first render finishes", async () => {
    const { engine } = setup(stage("gain"));
    const render = vi.spyOn(synthWorkerClient, "synthesizeDemo").mockResolvedValue(workerResult());
    const onUpgrade = vi.fn();
    vi.spyOn(sampleBank, "preloadGrooveSamples").mockImplementation(async () => {
      await Promise.resolve();
      sampleBank.hydrateInstrumentSamples(
        "brass",
        Array.from({ length: 8 }, (_, i) => ({
          midi: 48 + i,
          freq: 128 + i,
          sampleRate: 48000,
          data: new Float32Array(512),
        })),
      );
      return true;
    });
    const initial = await engine.loadDemoClipAsync("copacabana", onUpgrade);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const final = engine.getCurrentBuffer();
    expect(onUpgrade).toHaveBeenCalledTimes(1);
    expect(final).not.toBe(initial.buffer);
    expect(render).toHaveBeenCalledTimes(2);
    const again = await engine.loadDemoClipAsync("copacabana");
    expect(again.buffer).toBe(final);
    expect(render).toHaveBeenCalledTimes(2);
  });
});

describe("audio graph edge cases", () => {
  it("keeps a source-only rack audible and retires the old signal path", async () => {
    vi.useFakeTimers();
    try {
      const { ctx, hasSignalPath, engine, sources, edges } = setup();
      await engine.play();
      const source = sources.at(-1);
      if (!source) throw new Error("missing source");
      const input = [...(edges.get(source) ?? [])][0];
      if (!input) throw new Error("missing shell input");
      const initial = edges.get(input)?.size;
      expect(hasSignalPath(source, ctx.destination)).toBe(true);
      engine.syncGraph(graph(stage("lowpass")));
      vi.advanceTimersByTime(80);
      expect(hasSignalPath(source, ctx.destination)).toBe(true);
      engine.syncGraph(graph());
      vi.advanceTimersByTime(80);
      expect(hasSignalPath(source, ctx.destination)).toBe(true);
      expect(edges.get(input)?.size).toBe(initial);
    } finally {
      vi.useRealTimers();
    }
  });

  it("sums actual filter attenuation before applying output gain", () => {
    const ratio = Math.tan((Math.PI * 200) / 48000) / Math.tan((Math.PI * 50) / 48000);
    const response = evaluateCompiledTransferCurveDb(
      50,
      graph(stage("highpass", { freq: 200 }), stage("gain", { gain: 15 })),
    );
    expect(response).toBeCloseTo(-20 * Math.log10(1 + ratio ** 4) + 15, 3);
  });

  it("does not report invented hum and mud levels while paused", () => {
    const { engine } = setup(stage("gain"));
    const telemetry = engine.getTelemetry();
    expect(
      Math.max(telemetry.preHumDb, telemetry.preMudDb, telemetry.postHumDb, telemetry.postMudDb),
    ).toBeLessThanOrEqual(-60);
  });

  it("keeps the meter taps independent and measures a right-only output", async () => {
    const { engine, analysers } = setup(stage("gain"));
    await engine.play();
    const meters = analysers.filter((m) => m.fftSize >= 8192);
    const gains = [0.4, -0.4, 0, 0.2];
    for (const [channel, meter] of meters.entries()) {
      meter.getFloatTimeDomainData = (out) => {
        for (let i = 0; i < out.length; i++)
          out[i] = (gains[channel] ?? 0) * Math.sin((2 * Math.PI * 6500 * i) / 48000);
      };
    }
    const levels = engine.getPinLevels(6500);
    expect(levels?.beforeDb).toBeCloseTo(20 * Math.log10(0.4), 2);
    expect(levels?.afterDb).toBeCloseTo(20 * Math.log10(0.2 / Math.SQRT2), 2);
  });

  it("prevents a pending audio context resume from restarting a paused clip", async () => {
    const { engine, ctx, sources } = setup(stage("gain"));
    Object.assign(ctx, { state: "suspended" });
    const pending = engine.play();
    engine.pause();
    await pending;
    expect(sources).toHaveLength(0);
    expect(engine.getIsPlaying()).toBe(false);
  });
});

it("places EQ handles at the same frequencies and Q values as the audio nodes", () => {
  const schema = getRackLibrarySpec().schema;
  if (!schema) throw new Error("missing rack schema");
  const parsed = createParser(
    schema,
    "Rack",
  ).parse(`root = Rack("EQ","Handle check","CLEAN",[hp,peak,eq],[])
hp = Module("hp","HPF","amber","highpass",false,[cutoff])
peak = Module("peak","MID","cyan","peaking",false,[increase])
eq = Module("eq","EQ","emerald","eq3",false,[low])
cutoff = Knob("freq","CUT","Hz",20,1000,1,$cutoff)
increase = Knob("gain","BOOST","dB",-18,18,1,$increase)
low = Knob("lowGain","LOW","dB",-18,18,1,$low)
$cutoff = 145
$increase = 2
$low = -3`);
  expect(parsed.meta.errors).toEqual([]);
  const compiled = compileRackGraph(parsed, parsed.stateDeclarations);
  const { filters } = setup(...compiled.stages);
  const hp = filters.find((f) => f.type === "highpass" && f.frequency.value === 145);
  const peak = filters.find((f) => f.type === "peaking");
  const low = filters.find((f) => f.type === "lowshelf");
  expect(compiled.eqHandles[0]?.q).toBeCloseTo(10 ** ((hp?.Q.value ?? 0) / 20), 4);
  expect(compiled.eqHandles[1]).toMatchObject({ freqHz: peak?.frequency.value, q: peak?.Q.value });
  expect(compiled.eqHandles[2]).toMatchObject({ freqHz: low?.frequency.value, q: Math.SQRT1_2 });
});

describe("render recovery", () => {
  it("does not run the synchronous fallback for a canceled worker response", async () => {
    const { engine } = setup(stage("gain"));
    const render = vi.spyOn(demos, "synthesizeDemoClip").mockReturnValue(pcm());
    vi.spyOn(synthWorkerClient, "synthesizeDemo").mockResolvedValue(null);
    const load = engine.loadDemoClipAsync("arcade-maze");
    engine.cancelPendingSelection();
    expect((await load).applied).toBe(false);
    expect(render).not.toHaveBeenCalled();
  });

  it("does not report a cached procedural demo after a newer sample bank becomes available", async () => {
    const { engine } = setup(stage("gain"));
    vi.spyOn(synthWorkerClient, "synthesizeDemo").mockResolvedValue(workerResult());
    await engine.loadDemoClipAsync("hotel-california");
    expect(engine.isDemoClipCached("hotel-california")).toBe(true);
    const samples = Array.from({ length: 8 }, (_, i) => ({
      midi: 48 + i,
      freq: 128 + i,
      sampleRate: 48000,
      data: new Float32Array(512),
    }));
    try {
      sampleBank.hydrateInstrumentSamples("guitar", samples);
      expect(engine.isDemoClipCached("hotel-california")).toBe(true);
      sampleBank.hydrateInstrumentSamples("pluck", samples);
      expect(engine.isDemoClipCached("hotel-california")).toBe(false);
    } finally {
      sampleBank.hydrateInstrumentSamples("guitar", []);
      sampleBank.hydrateInstrumentSamples("pluck", []);
    }
  });

  it("releases a partly initialized audio context and can open a replacement", async () => {
    const bad = context();
    const good = context();
    bad.ctx.createAnalyser = () => {
      throw new Error("no analyser");
    };
    const close = vi.spyOn(bad.ctx, "close");
    const factory = vi.fn().mockReturnValueOnce(bad.ctx).mockReturnValue(good.ctx);
    const engine = new DspEngine(factory);
    engine.syncGraph(graph(stage("gain")));
    expect(close).toHaveBeenCalledTimes(1);
    engine.restoreAudioBuffer(pcm());
    await engine.play();
    expect(engine.getIsPlaying()).toBe(true);
    expect(good.sources).toHaveLength(1);
    engine.dispose();
  });
});

describe("reverb control parity", () => {
  it("keeps adjacent stock decay steps distinct and exports the same impulse", async () => {
    const { engine, impulses } = setup(stage("reverb", { decay: 2.4 }));
    const first = impulses.at(-1);
    engine.syncGraph(graph(stage("reverb", { decay: 2.6, predelay: 0 })));
    const second = impulses.at(-1);
    expect(second).not.toBe(first);
    expect(second?.duration).toBeCloseTo(2.6 * 1.12, 4);
    const renders = mockOffline();
    const wav = await wavInfo(await engine.exportProcessedWav({ includeTail: true }));
    expect(renders[0]?.impulses.at(-1)?.length).toBe(second?.length);
    expect(wav.frames / 48000).toBeCloseTo(1 + 2.6 * 1.12 + 0.02, 4);
  });

  it("reports size-based decay and speed aliases with their actual units", () => {
    expect(summarizeCreativeTopology(graph(stage("reverb", { size: 50 }))).fxTag).toBe(
      "REVERB 2.7s",
    );
    expect(summarizeCreativeTopology(graph(stage("tremolo", { width: 0, speed: 3 }))).fxTag).toBe(
      "PUMP 3.0Hz",
    );
    expect(summarizeCreativeTopology(graph(stage("phaser", { speed: 3 }))).fxTag).toBe(
      "PHASER 3.00Hz",
    );
    expect(summarizeCreativeTopology(graph(stage("chorus", { speed: 3 }))).fxTag).toBe(
      "CHORUS 3.0Hz",
    );
  });
});

it("shares normalized delay, predelay and crackle aliases with module scopes", () => {
  expect(readDelay({})).toEqual({ seconds: 0.14, feedback: 0.38, mix: 0.34, damp: 3600 });
  expect(readDelay({ delayMs: 1700, tone: 7000, feedback: 110, mix: 0 })).toEqual({
    seconds: 1.4,
    feedback: 0.82,
    mix: 0,
    damp: 7000,
  });
  expect(readPredelay({ preDelay: 110 })).toBe(0.11);
  expect(readBool({ lofiCrackle: false }, ["crackle", "lofiCrackle"], true)).toBe(false);
});

it("restarts after a late end event if looping was switched on at the last frame", async () => {
  const { engine, ctx, sources } = setup(stage("gain"));
  engine.setLooping(false);
  await engine.play();
  const ending = sources.at(-1)?.onended;
  Object.assign(ctx, { currentTime: 1.1 });
  engine.setLooping(true);
  ending?.();
  expect(sources).toHaveLength(2);
  expect(sources.at(-1)?.loop).toBe(true);
  expect(engine.getCurrentTime()).toBe(0);
});
