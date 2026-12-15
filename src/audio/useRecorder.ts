import { useCallback, useEffect, useRef, useState } from "react";
import { dspEngine } from "./dspEngine";
import { createMicSession } from "./microphone";

export function useRecorder(onTake: (file: Blob) => void, notify: (s: string) => void) {
  const session = useRef<ReturnType<typeof createMicSession> | null>(null);
  const timer = useRef<number | null>(null);
  const [status, setStatus] = useState<"idle" | "starting" | "recording" | "stopping">("idle");
  const [elapsed, setElapsed] = useState(0);
  const finish = useCallback(() => {
    if (timer.current !== null) window.clearInterval(timer.current);
    timer.current = null;
    session.current = null;
    setStatus("idle");
    setElapsed(0);
  }, []);
  const toggle = useCallback(async () => {
    if (session.current) {
      if (status === "starting") {
        session.current.cancel();
        finish();
      } else {
        setStatus("stopping");
        session.current.stop();
      }
      return;
    }
    dspEngine.pause();
    const next = createMicSession(
      (blob) => {
        if (next !== session.current) return;
        finish();
        onTake(blob);
      },
      (error) => {
        if (next !== session.current) return;
        finish();
        notify(error.message);
      },
    );
    session.current = next;
    setStatus("starting");
    try {
      await next.start();
      if (session.current !== next) return;
      const start = performance.now();
      setStatus("recording");
      notify("Recording. Press Stop to finish, up to 5 minutes.");
      timer.current = window.setInterval(() => setElapsed((performance.now() - start) / 1000), 250);
    } catch (error) {
      if (session.current !== next) return;
      finish();
      notify(error instanceof Error ? error.message : "Could not start the microphone.");
    }
  }, [finish, notify, onTake, status]);
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearInterval(timer.current);
      session.current?.cancel();
      session.current = null;
    },
    [],
  );
  return { toggle, status, elapsed };
}
