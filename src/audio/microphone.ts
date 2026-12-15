import { MAX_UPLOAD_SEC } from "./dspEngine";

function startupError(cause: unknown, hasStream: boolean) {
  const name = cause && typeof cause === "object" && "name" in cause ? cause.name : "";
  if (hasStream)
    return new Error("Could not start the audio recorder. Try loading a file.", { cause });
  if (name === "NotAllowedError" || name === "SecurityError") {
    return new Error("Allow microphone permission to record a take.", { cause });
  }
  if (name === "NotFoundError") return new Error("No microphone was found.", { cause });
  return new Error("Could not open the microphone. Check the input device and try again.", {
    cause,
  });
}

/** A single take. Reserve the session before awaiting start so cancellation can win permission races. */
export function createMicSession(onStop: (blob: Blob) => void, onError: (error: Error) => void) {
  let requested = false;
  let closed = false;
  let stopping = false;
  let stream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const chunks: Blob[] = [];

  function release() {
    clearTimeout(timer);
    timer = undefined;
    const active = stream;
    stream = null;
    for (const track of active?.getTracks() ?? []) {
      try {
        track.stop();
      } catch {
        // A disconnected device must not prevent release of the other tracks.
      }
    }
  }

  function cancel() {
    if (closed) return;
    closed = true;
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      try {
        if (!stopping && recorder.state !== "inactive") recorder.stop();
      } catch {
        // Always release tracks even if the recorder has already shut down.
      }
      recorder = null;
    }
    chunks.length = 0;
    release();
  }

  function fail(error: Error) {
    if (closed) return;
    cancel();
    onError(error);
  }

  function stop() {
    if (closed || stopping) return;
    if (!recorder) return cancel();
    stopping = true;
    try {
      // The final dataavailable is queued before stop. Keep both listeners until then.
      if (recorder.state !== "inactive") recorder.stop();
    } catch (cause) {
      fail(new Error("Could not finish the microphone recording.", { cause }));
    } finally {
      release();
    }
  }

  async function start() {
    if (requested || closed) throw new Error("This recording session has already been used.");
    requested = true;
    if (!globalThis.navigator?.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      throw new Error(
        "Microphone recording is unavailable in this browser. Load an audio file instead.",
      );
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (closed) return release();

      const active = new MediaRecorder(stream);
      recorder = active;
      active.ondataavailable = (event) => {
        if (!closed && event.data.size > 0) chunks.push(event.data);
      };
      active.onerror = (event) => fail(new Error("Microphone recording failed.", { cause: event }));
      active.onstop = () => {
        if (closed) return;
        if (!chunks.length)
          return fail(new Error("The recording contained no audio. Try a longer take."));
        const blob = new Blob(chunks, { type: active.mimeType || chunks[0]?.type || "audio/webm" });
        cancel();
        onStop(blob);
      };
      active.start();
      if (!closed) timer = setTimeout(stop, MAX_UPLOAD_SEC * 1000);
    } catch (cause) {
      if (closed) return;
      const error = startupError(cause, !!stream);
      cancel();
      throw error;
    }
  }

  return { start, stop, cancel };
}
