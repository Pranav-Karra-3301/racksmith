import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getDecodedInstrumentEntries,
  getLoadedDrumSampleCount,
  grooveInstruments,
  hydrateInstrumentSamples,
  preloadDrumSamples,
  preloadGrooveSamples,
  preloadInstrumentSamples,
} from "./sampleBank";
import type { SynthWorkerRequest } from "./synthWorker";
import { synthWorkerClient } from "./synthWorkerClient";

const ctx = {
  decodeAudioData: async () => ({
    numberOfChannels: 1,
    length: 1024,
    sampleRate: 48000,
    getChannelData: () => new Float32Array(1024).fill(0.5),
  }),
};

function mockSamples(missing: string) {
  vi.stubGlobal("document", {});
  let dropped = false;
  const fetch = vi.fn(async (url: string) => {
    if (!dropped && url.endsWith(missing)) {
      dropped = true;
      return new Response(null, { status: 503 });
    }
    return new Response(new ArrayBuffer(512));
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

afterEach(() => {
  synthWorkerClient.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("sample loading and worker handoff", () => {
  it("loads a duet in parallel, deduplicating repeated voices", async () => {
    const requests = mockSamples("missing.mp3");
    await preloadGrooveSamples(ctx, ["piano", "rhodes", "piano"], "none");
    expect(requests).toHaveBeenCalledTimes(16);
    expect(getDecodedInstrumentEntries("piano")).toHaveLength(8);
    expect(getDecodedInstrumentEntries("rhodes")).toHaveLength(8);
  });

  it("retries only missing pitch samples after a partial load", async () => {
    const requests = mockSamples("/Gb5.mp3");
    expect(await preloadInstrumentSamples(ctx, "organ")).toBe(true);
    expect(getDecodedInstrumentEntries("organ")).toHaveLength(7);
    expect(await preloadInstrumentSamples(ctx, "organ")).toBe(true);
    expect(getDecodedInstrumentEntries("organ")).toHaveLength(8);
    expect(requests).toHaveBeenCalledTimes(9);
    expect(await preloadInstrumentSamples(ctx, "organ")).toBe(false);
  });

  it("retries missing drums after a partial load", async () => {
    const requests = mockSamples("/kick.mp3");
    await preloadDrumSamples(ctx);
    expect(getLoadedDrumSampleCount()).toBe(13);
    await preloadDrumSamples(ctx);
    expect(getLoadedDrumSampleCount()).toBe(14);
    expect(requests).toHaveBeenCalledTimes(15);
  });

  it("syncs both selected voices and fills new roots on the next render", async () => {
    const messages: SynthWorkerRequest[] = [];
    vi.stubGlobal("window", {});
    vi.stubGlobal(
      "Worker",
      class {
        onmessage?: (event: unknown) => void;
        terminate() {}
        postMessage(req: SynthWorkerRequest) {
          messages.push(req);
          if ("id" in req) this.onmessage?.({ data: { id: req.id, type: "result" } });
        }
      },
    );
    const bank = Array.from({ length: 8 }, (_, i) => ({
      midi: 48 + i,
      freq: 128 + i,
      sampleRate: 48000,
      data: new Float32Array(512),
    }));
    hydrateInstrumentSamples("guitar", bank.slice(0, 4));
    hydrateInstrumentSamples("strings", bank);
    await synthWorkerClient.synthesizeGroove(
      {
        title: "Duet",
        signature: "duet",
        instrument: "guitar",
        harmonyInstrument: "strings",
        drumStyle: "none",
        bpm: 120,
        melody: "C4",
        bass: "",
        chords: "C",
        swing: 0,
      },
      48000,
    );
    hydrateInstrumentSamples("guitar", bank);
    await synthWorkerClient.synthesizeDemo("hotel-california", 48000, ["guitar", "strings"]);
    expect(
      messages.flatMap((m) =>
        m.type === "sync-instrument" ? [[m.instrument, m.samples.length]] : [],
      ),
    ).toEqual([
      ["guitar", 4],
      ["strings", 8],
      ["guitar", 8],
    ]);
  });
});

it("falls back when the browser cannot clone the worker message", async () => {
  vi.stubGlobal("window", {});
  const terminate = vi.fn();
  vi.stubGlobal(
    "Worker",
    class {
      terminate = terminate;
      postMessage() {
        throw new Error("cannot clone");
      }
    },
  );
  expect(await synthWorkerClient.synthesizeDemo("raw-synth-arp", 48000)).toBeNull();
  expect(terminate).toHaveBeenCalledTimes(1);
});

it("includes an explicitly voiced bass without duplicating existing banks or auto bass", () => {
  const score = {
    title: "Bass",
    signature: "bass",
    instrument: "piano",
    harmonyInstrument: "strings",
    drumStyle: "none",
    melody: "C4",
    bass: "C2",
    chords: "C",
    swing: 0,
    bpm: 120,
  } as const;
  expect(grooveInstruments({ ...score, bassInstrument: "rhodes" })).toEqual([
    "piano",
    "strings",
    "rhodes",
  ]);
  expect(grooveInstruments({ ...score, bassInstrument: "strings" })).toEqual(["piano", "strings"]);
  expect(grooveInstruments({ ...score, bassInstrument: "auto" })).toEqual(["piano", "strings"]);
});

it("recovers an unavailable CDN root from the original bank, with bounded downloads", async () => {
  vi.stubGlobal("document", {});
  const fetch = vi.fn(async (url: string, options: RequestInit) => {
    if (!options.signal) return new Response(null, { status: 400 });
    if (url.includes("cdn.jsdelivr.net") && url.endsWith("C4.mp3"))
      return new Response(null, { status: 403 });
    return new Response(new ArrayBuffer(512));
  });
  vi.stubGlobal("fetch", fetch);
  expect(await preloadInstrumentSamples(ctx, "flute")).toBe(true);
  expect(getDecodedInstrumentEntries("flute")).toHaveLength(8);
  expect(
    fetch.mock.calls
      .filter(([url]) => url.startsWith("https://raw.githubusercontent.com/"))
      .map(([url]) => url.split("/").at(-1)),
  ).toEqual(["C4.mp3"]);
});
