import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_UPLOAD_SEC } from "./dspEngine";
import { createMicSession } from "./microphone";

function fixture() {
  const tracks = [{ stop: vi.fn() }, { stop: vi.fn() }];
  const stream = { getTracks: () => tracks };
  const getUserMedia = vi.fn().mockResolvedValue(stream);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  const start = vi.fn();
  const stop = vi.fn();
  const construct = vi.fn();
  const instances: Recorder[] = [];
  class Recorder {
    state = "inactive";
    mimeType = "audio/webm;codecs=opus";
    ondataavailable: ((ev: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    onerror: ((ev: { error: unknown }) => void) | null = null;
    constructor() {
      construct();
      instances.push(this);
    }
    start() {
      start();
      this.state = "recording";
    }
    stop() {
      stop();
      this.state = "inactive";
    }
  }
  vi.stubGlobal("MediaRecorder", Recorder);
  function recorder() {
    const active = instances[0];
    if (!active) throw new Error("recorder not created");
    return active;
  }
  const onStop = vi.fn<(blob: Blob) => void>();
  const onError = vi.fn<(error: Error) => void>();
  const session = createMicSession(onStop, onError);
  const released = () => {
    for (const t of tracks) expect(t.stop).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  };
  return { getUserMedia, construct, start, stop, recorder, onStop, onError, session, released };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("microphone session", () => {
  it("fails before requesting permission on an unsupported browser", async () => {
    const { session, getUserMedia } = fixture();
    vi.stubGlobal("MediaRecorder", undefined);
    await expect(session.start()).rejects.toThrow(/unavailable|unsupported/i);
    expect(getUserMedia).not.toHaveBeenCalled();
  });
  it("reports permission denial separately from device and recorder failures", async () => {
    const { session, getUserMedia, onError } = fixture();
    getUserMedia.mockRejectedValueOnce({ name: "NotAllowedError" });
    await expect(session.start()).rejects.toThrow(/permission/i);
    expect(onError).not.toHaveBeenCalled();
    const missing = fixture();
    missing.getUserMedia.mockRejectedValueOnce({ name: "NotFoundError" });
    await expect(missing.session.start()).rejects.toThrow(/device|no microphone/i);
  });
  it.each(["construct", "start"] as const)("cleans up all tracks when %s fails", async (method) => {
    const f = fixture();
    f[method].mockImplementationOnce(() => {
      throw new Error("broken encoder");
    });
    await expect(f.session.start()).rejects.toThrow(/recorder|recording/i);
    f.session.cancel();
    f.released();
    expect(f.onError).not.toHaveBeenCalled();
    expect(f.onStop).not.toHaveBeenCalled();
  });
  it.each(["stop", "cancel"] as const)(
    "handles %s while waiting for permission",
    async (method) => {
      const f = fixture();
      const request = f.session.start();
      const repeated = f.session.start();
      f.session[method]();
      await expect(repeated).rejects.toThrow();
      await request;
      expect(f.getUserMedia).toHaveBeenCalledTimes(1);
      expect(f.construct).not.toHaveBeenCalled();
      f.released();
      expect(f.onStop).not.toHaveBeenCalled();
      expect(f.onError).not.toHaveBeenCalled();
    },
  );
  it("drops a take on unmount even if the last data and stop events are queued", async () => {
    const f = fixture();
    await f.session.start();
    const { ondataavailable, onstop, onerror } = f.recorder();
    f.session.cancel();
    f.session.cancel();
    ondataavailable?.({ data: new Blob(["discard"]) });
    onstop?.();
    onerror?.({ error: new Error("late") });
    f.released();
    expect(f.stop).toHaveBeenCalledTimes(1);
    expect(f.onStop).not.toHaveBeenCalled();
    expect(f.onError).not.toHaveBeenCalled();
  });
  it.each(["manual", "timer"] as const)(
    "keeps the final chunk after %s stop and completes once",
    async (mode) => {
      const f = fixture();
      await f.session.start();
      const { ondataavailable, onstop, onerror, mimeType } = f.recorder();
      ondataavailable?.({ data: new Blob(["first"]) });
      if (mode === "timer") {
        vi.advanceTimersByTime(MAX_UPLOAD_SEC * 1000 - 1);
        expect(f.stop).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
      } else {
        f.session.stop();
      }
      f.session.stop();
      expect(f.stop).toHaveBeenCalledTimes(1);
      f.released();
      ondataavailable?.({ data: new Blob([]) });
      ondataavailable?.({ data: new Blob(["last"]) });
      onstop?.();
      onstop?.();
      onerror?.({ error: new Error("late") });
      f.session.cancel();
      expect(f.onStop).toHaveBeenCalledTimes(1);
      const blob = f.onStop.mock.calls[0]?.[0];
      expect(blob?.type).toBe(mimeType);
      expect(await blob?.text()).toBe("firstlast");
      expect(f.onError).not.toHaveBeenCalled();
      f.released();
    },
  );
  it.each(["runtime", "stop", "empty"] as const)(
    "surfaces %s failure once and releases the stream",
    async (mode) => {
      const f = fixture();
      await f.session.start();
      const { onerror, onstop } = f.recorder();
      if (mode === "runtime") onerror?.({ error: new Error("device gone") });
      if (mode === "stop") {
        f.stop.mockImplementationOnce(() => {
          throw new Error("failed to stop");
        });
        f.session.stop();
      }
      onstop?.();
      onerror?.({ error: new Error("late") });
      f.released();
      expect(f.onError).toHaveBeenCalledTimes(1);
      expect(f.onError).toHaveBeenCalledWith(expect.any(Error));
      expect(f.onStop).not.toHaveBeenCalled();
    },
  );
});
