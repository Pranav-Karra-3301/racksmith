import {
  computeStandbySpectrumFromChannel,
  computeWaveformPeaksFromChannels,
} from "./audioAnalysis";
import { type DemoClipId, synthesizeDemoClipChannels } from "./demoClips";
import type { CompiledGrooveSpec } from "./grooveConstants";
import { synthesizeGrooveChannels } from "./grooveSynth";
import {
  type CachedPcmSample,
  type CachedPitchSample,
  type DrumSampleKind,
  hydrateDrumSamples,
  hydrateInstrumentSamples,
} from "./sampleBank";

export type SynthWorkerRequest =
  | {
      type: "sync-drums";
      entries: Array<[DrumSampleKind, CachedPcmSample]>;
    }
  | {
      type: "sync-instrument";
      instrument: string;
      samples: CachedPitchSample[];
    }
  | {
      type: "synth-demo";
      id: number;
      clipId: DemoClipId;
      sampleRate: number;
    }
  | {
      type: "synth-groove";
      id: number;
      spec: CompiledGrooveSpec;
      sampleRate: number;
    };

export type SynthWorkerResponse =
  | {
      type: "result";
      id: number;
      sampleRate: number;
      left: Float32Array<ArrayBuffer>;
      right: Float32Array<ArrayBuffer>;
      peaks: number[];
      standby: Float32Array<ArrayBuffer>;
    }
  | {
      type: "error";
      id: number;
      message: string;
    };

const workerSelf = globalThis as unknown as {
  onmessage: ((ev: MessageEvent<SynthWorkerRequest>) => void) | null;
  postMessage: (msg: SynthWorkerResponse, transfer?: Transferable[]) => void;
};

workerSelf.onmessage = (ev: MessageEvent<SynthWorkerRequest>) => {
  const msg = ev.data;
  if (msg.type === "sync-drums") {
    hydrateDrumSamples(msg.entries);
    return;
  }
  if (msg.type === "sync-instrument") {
    hydrateInstrumentSamples(msg.instrument, msg.samples);
    return;
  }

  try {
    const [left, right] =
      msg.type === "synth-demo"
        ? synthesizeDemoClipChannels(msg.sampleRate, msg.clipId)
        : synthesizeGrooveChannels(msg.sampleRate, msg.spec);
    const peaks = computeWaveformPeaksFromChannels(left, right, 128);
    const standby = computeStandbySpectrumFromChannel(left, msg.sampleRate);

    workerSelf.postMessage(
      {
        type: "result",
        id: msg.id,
        sampleRate: msg.sampleRate,
        left,
        right,
        peaks,
        standby,
      },
      [left.buffer, right.buffer, standby.buffer],
    );
  } catch (err) {
    workerSelf.postMessage({
      type: "error",
      id: msg.id,
      message: err instanceof Error ? err.message : "Worker synthesis failed",
    });
  }
};
