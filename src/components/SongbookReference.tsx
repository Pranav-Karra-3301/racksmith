import { FileMusic, FolderOpen } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { importClipReference } from "../audio/clipReference";
import { MAX_GROOVE_BPM, MIN_GROOVE_BPM } from "../audio/grooveConstants";
import { grooveTiming } from "../audio/grooveGrid";
import { importMidiReference } from "../audio/midiReference";
import type { SongbookProps } from "./Songbook";
import { TakeAction } from "./SongbookAction";
import { readReference } from "./SongbookModel";

type Source = Awaited<ReturnType<typeof readReference>>;
type Apply = Pick<SongbookProps, "onApply">;
type Result = ReturnType<typeof importMidiReference>;

function message(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Couldn’t read this file. Choose a MIDI or audio recording.";
}

export function SongbookReference({
  initialFile,
  onApply,
}: Apply & Pick<SongbookProps, "initialFile">) {
  const [file, setFile] = useState(initialFile);
  const input = useRef<HTMLInputElement>(null);
  const [loaded, setLoaded] = useState<{ file: File; source?: Source; error?: string }>();
  useEffect(() => {
    if (!file) return;
    let stale = false;
    const timer = setTimeout(() => {
      readReference(file).then(
        (source) => {
          if (!stale) setLoaded({ file, source });
        },
        (error) => {
          if (!stale) setLoaded({ file, error: message(error) });
        },
      );
    }, 0);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [file]);
  const source = loaded?.file === file ? loaded?.source : undefined;
  const error = loaded?.file === file ? loaded?.error : undefined;
  const pick = (
    <button
      type="button"
      className={file ? "sb-secondary" : "sb-primary"}
      onClick={() => input.current?.click()}
    >
      <FolderOpen size={16} aria-hidden="true" />
      {file ? "Change file" : "Choose MIDI or audio"}
    </button>
  );
  return (
    <>
      <input
        hidden
        ref={input}
        type="file"
        aria-label="Local MIDI or audio file"
        accept=".mid,.midi,audio/*"
        onChange={(e) => {
          const selected = e.target.files?.item(0);
          if (selected) setFile(selected);
          e.target.value = "";
        }}
      />
      {!file ? (
        <div className="sb-empty">
          <FileMusic size={34} aria-hidden="true" />
          <h3>Start from a local file</h3>
          <p>
            Choose a MIDI file up to 4 MiB or a short recording of one instrument. Your file stays
            in this browser.
          </p>
          {pick}
        </div>
      ) : (
        <div className="sb-editor sb-wide">
          <div className="sb-title">
            {pick}
            <h3>{file.name}</h3>
            <p>Local file · Stays in this browser</p>
          </div>
          {error ? (
            <p role="alert">{error}</p>
          ) : !source ? (
            <p role="status">Reading file…</p>
          ) : source.kind === "midi" ? (
            <Midi source={source} onApply={onApply} />
          ) : (
            <Audio source={source} onApply={onApply} />
          )}
        </div>
      )}
    </>
  );
}

function Midi({ source, onApply }: Apply & { source: Extract<Source, { kind: "midi" }> }) {
  const { info, bytes } = source;
  const tracks = info.tracks.filter((track) => !track.drums);
  const [lead, setLead] = useState("");
  const [bass, setBass] = useState("");
  const [first, setFirst] = useState("1");
  const [count, setCount] = useState(
    String(Math.min(info.bars, grooveTiming(info.bpm, info.meter).maxBars)),
  );
  const remaining = info.bars - Number(first) + 1;
  function selector(name: string, value: string, setValue: (id: string) => void) {
    return (
      <label>
        {name}
        <select value={value} onChange={(e) => setValue(e.target.value)} disabled={!tracks.length}>
          <option value="">{tracks.length ? "Auto" : "No pitched tracks"}</option>
          {tracks.map((track) => (
            <option key={track.id} value={track.id}>
              {track.name} · {track.noteCount} notes
            </option>
          ))}
          <option value="-1">Mute</option>
        </select>
      </label>
    );
  }
  const prepare = useCallback(() => {
    if (Number(count) > remaining) throw Error(`Select bars within the ${info.bars}-bar file.`);
    return importMidiReference(bytes, {
      startBar: Number(first) - 1,
      bars: Number(count),
      leadTrack: lead ? Number(lead) : undefined,
      bassTrack: bass ? Number(bass) : undefined,
    });
  }, [bytes, count, first, lead, bass, remaining, info.bars]);
  return (
    <>
      <p className="sb-mono">
        {info.meter} · {info.bpm} BPM at start · {info.bars} {info.bars === 1 ? "bar" : "bars"} ·{" "}
        {info.tracks.length} {info.tracks.length === 1 ? "track" : "tracks"}
      </p>
      <div className="sb-fields">
        {selector("Lead track", lead, setLead)}
        {selector("Bass track", bass, setBass)}
        <label>
          First bar
          <input
            type="number"
            min={1}
            max={info.bars}
            value={first}
            onChange={(e) => {
              const value = e.target.valueAsNumber;
              setFirst(e.target.value);
              if (
                Number.isInteger(value) &&
                value > 0 &&
                value <= info.bars &&
                value + Number(count) > info.bars + 1
              )
                setCount(String(info.bars - value + 1));
            }}
          />
        </label>
        <label>
          Bar count
          <input
            type="number"
            min={1}
            max={Math.max(1, remaining)}
            value={count}
            onChange={(e) => setCount(e.target.value)}
          />
        </label>
      </div>
      <Preview onApply={onApply} source={source} prepare={prepare} />
    </>
  );
}

function Audio({ source, onApply }: Apply & { source: Extract<Source, { kind: "reference" }> }) {
  const { info, decoded } = source;
  const [tempo, setTempo] = useState(String(info.bpm));
  const [offset, setOffset] = useState(String(info.offsetSec));
  const prepare = useCallback(
    () =>
      importClipReference(decoded, {
        bpm: Number(tempo),
        offsetSec: offset ? Number(offset) : Number.NaN,
      }),
    [decoded, tempo, offset],
  );
  return (
    <>
      <div>
        <p className="sb-mono">
          {info.durationSec.toFixed(1)} s · {Math.round(100 * info.confidence)}% beat confidence
        </p>
        <p>
          A rough 4/4 melody guide for one instrument. Reads up to 30 seconds from your downbeat.
        </p>
      </div>
      <div className="sb-fields">
        <label>
          Tempo (BPM)
          <input
            type="number"
            min={MIN_GROOVE_BPM}
            max={MAX_GROOVE_BPM}
            value={tempo}
            onChange={(e) => setTempo(e.target.value)}
          />
        </label>
        <label>
          Downbeat (s)
          <input
            type="number"
            min={0}
            max={info.durationSec}
            step={0.001}
            value={offset}
            onChange={(e) => setOffset(e.target.value)}
          />
        </label>
      </div>
      <Preview onApply={onApply} source={source} prepare={prepare} />
    </>
  );
}

// Wait out a quick sequence of field edits. A previous analysis is never
// playable while the new bar range or downbeat is being processed.
function Preview({ prepare, source, onApply }: Apply & { prepare: () => Result; source: Source }) {
  const [preview, setPreview] = useState<{
    prepare: () => Result;
    result?: Result;
    error?: string;
  }>();
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        setPreview({ prepare, result: prepare() });
      } catch (error) {
        setPreview({ prepare, error: message(error) });
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [prepare]);
  if (preview?.prepare !== prepare) return <p role="status">Analyzing passage…</p>;
  const { result } = preview;
  if (!result) return <p role="alert">{preview.error}</p>;
  return (
    <TakeAction
      score={result.score}
      warnings={[...new Set([...source.info.warnings, ...result.warnings])]}
      onPlay={() => onApply(result.score, source.kind)}
    />
  );
}
