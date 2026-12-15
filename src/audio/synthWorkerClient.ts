import type { DemoClipId } from "./demoClips";
import type { CompiledGrooveSpec } from "./grooveConstants";
import {
  getDecodedDrumEntries,
  getDecodedInstrumentEntries,
  grooveInstruments,
} from "./sampleBank";
import type { SynthWorkerRequest, SynthWorkerResponse } from "./synthWorker";

export interface WorkerSynthResult {
  sampleRate: number;
  left: Float32Array<ArrayBuffer>;
  right: Float32Array<ArrayBuffer>;
  peaks: number[];
  standby: Float32Array<ArrayBuffer>;
}

interface PendingJob {
  resolve: (res: WorkerSynthResult | null) => void;
}

class SynthWorkerClient {
  private worker: Worker | null = null;
  private workerBroken = false;
  private nextId = 1;
  private pending = new Map<number, PendingJob>();
  private syncedDrumCount = 0;
  private syncedInstruments = new Map<string, number>();

  private ensureWorker(): Worker | null {
    if (this.workerBroken || typeof Worker === "undefined" || typeof window === "undefined") {
      return null;
    }
    if (this.worker) return this.worker;
    try {
      const w = new Worker(new URL("./synthWorker.ts", import.meta.url), { type: "module" });
      w.onmessage = (ev: MessageEvent<SynthWorkerResponse>) => {
        const msg = ev.data;
        const job = this.pending.get(msg.id);
        if (!job) return;
        this.pending.delete(msg.id);
        if (msg.type === "result") {
          job.resolve({
            sampleRate: msg.sampleRate,
            left: msg.left,
            right: msg.right,
            peaks: msg.peaks,
            standby: msg.standby,
          });
        } else {
          job.resolve(null);
        }
      };
      w.onerror = w.onmessageerror = () => this.fail(w);
      this.worker = w;
      return w;
    } catch {
      this.workerBroken = true;
      return null;
    }
  }

  private fail(w: Worker): void {
    if (this.worker !== w) return;
    this.dispose();
    this.workerBroken = true;
  }

  /** Pushes newly decoded drum/instrument PCM banks once to the worker (structured clone, no re-fetch). */
  private syncSampleBank(w: Worker, instruments: string | readonly string[] = []): void {
    const drums = getDecodedDrumEntries();
    if (drums.length > this.syncedDrumCount) {
      this.syncedDrumCount = drums.length;
      const req: SynthWorkerRequest = { type: "sync-drums", entries: drums };
      w.postMessage(req);
    }
    for (const instrument of typeof instruments === "string" ? [instruments] : instruments) {
      const samples = getDecodedInstrumentEntries(instrument);
      if (
        samples &&
        samples.length >= 4 &&
        samples.length !== this.syncedInstruments.get(instrument)
      ) {
        this.syncedInstruments.set(instrument, samples.length);
        const req: SynthWorkerRequest = { type: "sync-instrument", instrument, samples };
        w.postMessage(req);
      }
    }
  }

  private submit(
    request: Extract<SynthWorkerRequest, { id: number }>,
    instruments?: string | readonly string[],
  ): Promise<WorkerSynthResult | null> {
    const w = this.ensureWorker();
    if (!w) return Promise.resolve(null);
    return new Promise((resolve) => {
      this.pending.set(request.id, { resolve });
      try {
        this.syncSampleBank(w, instruments);
        w.postMessage(request);
      } catch {
        // Structured clone can fail synchronously, before a worker error event.
        this.fail(w);
      }
    });
  }

  public synthesizeDemo(
    clipId: DemoClipId,
    sampleRate: number,
    instrumentHint?: string | readonly string[],
  ): Promise<WorkerSynthResult | null> {
    return this.submit(
      { type: "synth-demo", id: this.nextId++, clipId, sampleRate },
      instrumentHint,
    );
  }

  public synthesizeGroove(
    spec: CompiledGrooveSpec,
    sampleRate: number,
  ): Promise<WorkerSynthResult | null> {
    return this.submit(
      { type: "synth-groove", id: this.nextId++, spec, sampleRate },
      grooveInstruments(spec),
    );
  }

  public dispose(): void {
    this.workerBroken = false;
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    for (const job of this.pending.values()) job.resolve(null);
    this.pending.clear();
    this.syncedDrumCount = 0;
    this.syncedInstruments.clear();
  }
}

export const synthWorkerClient = new SynthWorkerClient();
