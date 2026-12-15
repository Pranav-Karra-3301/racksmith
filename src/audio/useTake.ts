import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { readProgramScore } from "../lib/score-edit";
import type { SharedRackPayload } from "../lib/share-hash";
import { DEMO_CLIPS, type DemoClipId } from "./demoClips";
import { dspEngine } from "./dspEngine";
import { type AudioFaultPin, analyzeAudioBufferFaults } from "./faultAnalyzer";
import type { CompiledGrooveSpec } from "./grooveConstants";
import { songDemoSpec } from "./songCatalog";

export type ActiveClipId = DemoClipId | "custom" | "generated";
export type TakeSource = {
  clipId: ActiveClipId;
  score?: CompiledGrooveSpec | null;
  name?: string | null;
  buffer?: AudioBuffer | null;
  file?: Blob;
};
type Take = {
  clipId: ActiveClipId;
  name: string | null;
  score: CompiledGrooveSpec | null;
  peaks: number[];
  duration: number;
  pins: AudioFaultPin[];
};
type LoadOptions = {
  loop?: boolean;
  play?: boolean;
  onCommit?: () => void;
  keepPositionFrom?: CompiledGrooveSpec | null;
};
const empty: Take = {
  clipId: "podcast-mic",
  name: null,
  score: null,
  peaks: [],
  duration: 0,
  pins: [],
};
const playing = () => dspEngine.getIsPlaying();

export function useTake(shared: SharedRackPayload | null, notify: (s: string) => void) {
  const [take, setTake] = useState<Take>(empty);
  const [loading, setLoading] = useState<ActiveClipId | null>(null);
  const [looping, setLoop] = useState(shared?.loop ?? true);
  const [includeTail, setIncludeTail] = useState(shared?.tail ?? false);
  const [reattach, setReattach] = useState(shared?.clip === "custom");
  const isPlaying = useSyncExternalStore(dspEngine.subscribePlayback, playing);
  const seq = useRef(0);
  const loopRevision = useRef(0);

  const setLooping = useCallback((on: boolean) => {
    loopRevision.current++;
    dspEngine.setLooping(on);
    setLoop(on);
  }, []);
  const cancel = useCallback(() => {
    ++seq.current;
    dspEngine.cancelPendingSelection();
    setLoading(null);
  }, []);

  const select = useCallback(
    async (next: TakeSource, options: LoadOptions = {}) => {
      const ticket = ++seq.current;
      const { clipId } = next;
      const active = () => seq.current === ticket;
      const score = next.score ?? songDemoSpec(clipId) ?? null;
      const meta = DEMO_CLIPS.find((c) => c.id === clipId) ?? null;
      const loop = options.loop ?? (!score || score.performance === "loop");
      const loopAtStart = loopRevision.current;
      const wasPlaying = dspEngine.getIsPlaying();
      setLoading(clipId);
      let name = next.name ?? null;
      const update = (loaded: { duration: number; peaks: number[]; buffer: AudioBuffer }) => {
        if (!active()) return;
        setTake({
          clipId,
          score,
          name,
          peaks: loaded.peaks,
          duration: loaded.duration,
          pins: score ? [] : analyzeAudioBufferFaults(loaded.buffer, meta),
        });
      };
      try {
        if (clipId === "custom" && !next.file && !next.buffer) {
          dspEngine.cancelPendingSelection();
          dspEngine.pause();
          setReattach(true);
          setTake({ ...empty, clipId, name: "Attach your audio to play" });
          setLooping(loop);
          options.onCommit?.();
          return true;
        }
        if (meta?.audioUrl) dspEngine.prefetchAudioUrl(meta.audioUrl);
        if (clipId === "custom") {
          if (next.buffer) {
            update({ ...dspEngine.restoreAudioBuffer(next.buffer), buffer: next.buffer });
          } else if (next.file) {
            const result = await dspEngine.loadAudioBlob(next.file, name ?? "Local audio");
            if (!active() || !result.applied) return false;
            name = result.name;
            update(result);
            if (result.trimmed) notify("Loaded the first five minutes of this recording.");
          }
        } else {
          if (clipId === "generated" && !score)
            throw Error("This take is missing its score. Choose a song to continue.");
          const result = score
            ? await dspEngine.loadGeneratedGrooveAsync(
                score,
                false,
                update,
                options.keepPositionFrom ?? undefined,
              )
            : clipId !== "generated"
              ? await dspEngine.loadDemoClipAsync(clipId, update)
              : null;
          if (!active()) return false;
          if (!result?.applied || !result.buffer)
            throw Error("Could not render this track. Kept the previous take.");
          update({ ...result, buffer: result.buffer });
        }
        if (!active()) return false;
        // A checkbox change during decoding takes precedence over the new source default.
        if (loopAtStart === loopRevision.current) setLooping(loop);
        setReattach(false);
        options.onCommit?.();
        if (meta?.audioUrl) {
          void dspEngine.loadDemoClipFromUrl(meta.id, meta.audioUrl).then((real) => {
            if (active() && real) update(real);
          });
        }
        if (options.play && !wasPlaying) {
          // A browser may require a separate user gesture before resuming Web Audio.
          void dspEngine.play().catch(() => {
            if (active()) notify("Track ready. Press Play to listen.");
          });
        }
        return true;
      } catch (error) {
        if (active()) {
          notify(error instanceof Error ? error.message : "Unable to load this audio.");
        }
        return false;
      } finally {
        if (active()) setLoading(null);
      }
    },
    [notify, setLooping],
  );

  useEffect(() => {
    const attached = shared?.program ? readProgramScore(shared.program)?.score : null;
    const clipId = shared?.clip ?? (attached ? "generated" : "podcast-mic");
    const score = clipId === "generated" || songDemoSpec(clipId) ? attached : null;
    dspEngine.setBypass(!!shared?.raw);
    void select({ clipId, score }, { loop: shared?.loop });
    if (shared) {
      const cue =
        shared.clip === "custom"
          ? "Rack only. Load your own audio to listen."
          : "Shared rack ready. Press Play to listen.";
      notify(cue + (shared.omittedSkin ? " The private skin was omitted." : ""));
    } else if (window.location.hash.startsWith("#rack=")) {
      notify("This share link is incomplete. Opened the starter rack.");
    }
    return () => {
      seq.current++;
      dspEngine.cancelPendingSelection();
      dspEngine.pause();
    };
  }, [select, shared, notify]);
  return {
    take,
    loading,
    reattach,
    looping,
    setLooping,
    includeTail,
    setIncludeTail,
    isPlaying,
    select,
    cancel,
  };
}
