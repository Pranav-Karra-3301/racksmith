import { MAX_GROOVE_BPM, MIN_GROOVE_BPM } from "../audio/grooveConstants";
import "./Songbook.css";
import { AudioLines, Disc3, ListMusic, Search, SlidersHorizontal, X } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import {
  type CompiledGrooveSpec,
  GROOVE_INSTRUMENTS,
  type GrooveInstrument,
  type GroovePerformance,
} from "../audio/grooveConstants";
import { signScore } from "../audio/grooveScore";
import type { Song } from "../audio/songs/score";
import { ScoreStrip } from "./ScoreStrip";
import { TakeAction } from "./SongbookAction";
import { catalogTake, matchingSongs } from "./SongbookModel";
import { SongbookReference } from "./SongbookReference";

export interface SongbookProps {
  onClose: () => void;
  onApply: (score: CompiledGrooveSpec, origin: "catalog" | "midi" | "reference" | "mix") => void;
  initialFile?: File | null;
  current?: CompiledGrooveSpec | null;
}

const tabs = [
  ["Catalog", Disc3],
  ["Reference", AudioLines],
  ["Mix", SlidersHorizontal],
] as const;
type ApplyProps = Pick<SongbookProps, "onApply">;

export function Songbook({ onClose, onApply, current, initialFile }: SongbookProps) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [active, setActive] = useState(initialFile ? 1 : 0);
  function select(index: number) {
    setActive(index);
    document.getElementById(`${id}-tab-${index}`)?.focus();
  }
  useLayoutEffect(() => {
    const el = dialog.current;
    if (!el) return;
    const trigger = document.activeElement;
    el.showModal();
    if (!initialFile && window.matchMedia("(pointer: fine)").matches)
      el.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
    return () => {
      el.close();
      if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true });
    };
  }, [initialFile]);

  const panels = [
    <Catalog key="songs" onApply={onApply} />,
    <SongbookReference key="reference" initialFile={initialFile} onApply={onApply} />,
    current ? (
      <Mix key={current.signature} current={current} onApply={onApply} />
    ) : (
      <div key="empty" className="sb-empty">
        <SlidersHorizontal aria-hidden="true" size={32} />
        <h3>No arrangement to mix yet</h3>
        <p>Play a song or import a reference first.</p>
        <button type="button" className="sb-primary" onClick={() => select(0)}>
          Browse catalog
        </button>
      </div>
    ),
  ];
  return (
    <dialog
      className="songbook"
      ref={dialog}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <header className="sb-toolbar">
        <h2 id={id}>
          <ListMusic size={22} aria-hidden="true" />
          Songbook
        </h2>
        <div className="sb-tabs" role="tablist" aria-label="Songbook tools">
          {tabs.map(([label, Icon], i) => (
            <button
              type="button"
              role="tab"
              key={label}
              id={`${id}-tab-${i}`}
              aria-controls={`${id}-panel-${i}`}
              aria-selected={active === i}
              tabIndex={active === i ? 0 : -1}
              onClick={() => select(i)}
              onKeyDown={(event) => {
                const next = (
                  {
                    ArrowLeft: (i + tabs.length - 1) % tabs.length,
                    ArrowRight: (i + 1) % tabs.length,
                    Home: 0,
                    End: tabs.length - 1,
                  } as Record<string, number>
                )[event.key];
                if (next !== undefined) {
                  event.preventDefault();
                  select(next);
                }
              }}
            >
              <Icon size={16} aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
        <button type="button" className="sb-close" onClick={onClose} aria-label="Close songbook">
          <X size={19} />
        </button>
      </header>
      {tabs.map(([label], i) => (
        <div
          key={label}
          className="sb-panel"
          role="tabpanel"
          id={`${id}-panel-${i}`}
          aria-labelledby={`${id}-tab-${i}`}
          hidden={i !== active}
        >
          {panels[i]}
        </div>
      ))}
    </dialog>
  );
}

function Catalog({ onApply }: ApplyProps) {
  const [query, setQuery] = useState("");
  const [id, setId] = useState("");
  const songs = matchingSongs(query);
  const song = songs.find((s) => s.id === id) ?? songs[0];
  const list = useRef<HTMLFieldSetElement>(null);
  const search = useRef<HTMLInputElement>(null);
  function filter(value: string) {
    setQuery(value);
    setId("");
    list.current?.scrollTo(0, 0);
  }
  function clear() {
    filter("");
    search.current?.focus();
  }
  return (
    <div className="sb-catalog">
      <div className="sb-index">
        <div className="sb-search">
          <Search size={16} aria-hidden="true" />
          <input
            ref={search}
            type="search"
            placeholder="Title or artist"
            aria-label="Search by title or artist"
            value={query}
            onChange={(event) => filter(event.target.value)}
          />
          {query && (
            <button
              className="sb-clear"
              type="button"
              aria-label="Clear song search"
              onClick={clear}
            >
              <X size={15} aria-hidden="true" />
            </button>
          )}
          <span role="status" aria-label="Matching songs">
            {songs.length}
          </span>
        </div>
        <div className="sb-columns" aria-hidden="true">
          <span>Song / Artist</span>
          <span>BPM</span>
        </div>
        <fieldset ref={list} className="sb-songs" aria-label="Songs">
          {songs.map((item) => (
            <label key={item.id}>
              <input
                type="radio"
                name="song"
                value={item.id}
                checked={item === song}
                onChange={() => setId(item.id)}
              />
              <span>
                <strong>{item.title}</strong>
                <small>{item.artist}</small>
              </span>
              <span className="sb-mono">
                {item.bpm}
                <small className="sr-only"> BPM</small>
              </span>
            </label>
          ))}
        </fieldset>
      </div>
      {song ? (
        <Arrangement key={song.id} song={song} onApply={onApply} />
      ) : (
        <div className="sb-empty">
          <h3>No matching songs</h3>
          <button type="button" className="sb-secondary" onClick={clear}>
            Clear search
          </button>
        </div>
      )}
    </div>
  );
}

function voices() {
  return GROOVE_INSTRUMENTS.map((name) => (
    <option key={name} value={name}>
      {voiceLabel(name)}
    </option>
  ));
}
function voiceLabel(name: GrooveInstrument) {
  if (name === "saw") return "Saw lead";
  if (name === "twelve") return "12-string guitar";
  if (name === "pluck") return "Acoustic guitar";
  if (name === "guitar") return "Clean guitar";
  if (name === "distguitar") return "Distorted guitar";
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function Arrangement({ song, onApply }: ApplyProps & { song: Song }) {
  const [section, setSection] = useState(-1);
  const [performance, setPerformance] = useState<GroovePerformance>("faithful");
  const [instrument, setInstrument] = useState<GrooveInstrument>();
  const [muteDrums, setMuteDrums] = useState(false);
  const [tempo, setTempo] = useState(String(song.bpm));
  const bpm = Number(tempo);
  const valid = Number.isInteger(bpm) && bpm >= MIN_GROOVE_BPM && bpm <= MAX_GROOVE_BPM;
  const take = catalogTake(song, {
    performance,
    section,
    instrument,
    muteDrums,
    bpm: valid ? bpm : song.bpm,
  });
  return (
    <div className="sb-editor">
      <div className="sb-title">
        <div>
          <h3>{song.title}</h3>
          <p>{song.artist}</p>
        </div>
        <div className="sb-meta sb-mono">
          <span>{song.key}</span>
          <span>{song.meter ?? "4/4"}</span>
          {!!song.tuningCents && (
            <span>
              {song.tuningCents > 0 ? "+" : ""}
              {song.tuningCents}¢
            </span>
          )}
        </div>
      </div>
      <div className="sb-overview">
        <ScoreStrip score={take.score} bassHook={song.hookPart === "bass"} />
        <p>{song.hook}</p>
      </div>
      <fieldset className="sb-sections">
        <legend>Passage</legend>
        {["Full arrangement", ...song.sections.map((s) => s.name)].map((name, i) => (
          <label key={name} title={i === 1 ? "Most recognizable part" : undefined}>
            <input
              type="radio"
              name="passage"
              checked={section === i - 1}
              onChange={() => setSection(i - 1)}
            />
            {i === 1 && <AudioLines size={13} aria-hidden="true" />}
            {name}
          </label>
        ))}
      </fieldset>
      <div className="sb-fields">
        <label>
          Melody, bass & chords
          <select
            value={instrument ?? ""}
            onChange={(event) =>
              setInstrument((event.target.value as GrooveInstrument) || undefined)
            }
          >
            <option value="">{performance === "variation" ? "Reinterpreted" : "As written"}</option>
            {voices()}
          </select>
        </label>
        <label>
          Tempo (BPM)
          <input
            type="number"
            min={MIN_GROOVE_BPM}
            max={MAX_GROOVE_BPM}
            required
            aria-invalid={!valid}
            value={tempo}
            onChange={(event) => setTempo(event.target.value)}
          />
        </label>
      </div>
      <div className="sb-performance">
        <fieldset className="sb-modes">
          <legend>Performance</legend>
          {(
            [
              ["faithful", "Faithful"],
              ["variation", "Reinterpret"],
              ["loop", "Loop"],
            ] as const
          ).map(([value, label]) => (
            <label key={value}>
              <input
                type="radio"
                name="performance"
                value={value}
                checked={performance === value}
                onChange={() => setPerformance(value)}
              />
              {label}
            </label>
          ))}
        </fieldset>
        {song.drums !== "none" && (
          <label className="sb-no-drums">
            <input
              type="checkbox"
              checked={muteDrums}
              onChange={(e) => setMuteDrums(e.target.checked)}
            />
            No drums
          </label>
        )}
      </div>
      {valid ? (
        <TakeAction {...take} onPlay={() => onApply(take.score, "catalog")} />
      ) : (
        <p role="alert">
          Enter a whole tempo from {MIN_GROOVE_BPM} to {MAX_GROOVE_BPM} BPM.
        </p>
      )}
    </div>
  );
}

const parts = [
  ["Lead", "leadDb", "instrument"],
  ["Bass", "bassDb", "bassInstrument"],
  ["Harmony", "harmonyDb", "harmonyInstrument"],
  ["Drums", "drumsDb", null],
] as const;
function Mix({ current, onApply }: ApplyProps & { current: CompiledGrooveSpec }) {
  const initial = {
    ...current,
    harmonyInstrument: current.harmonyInstrument ?? current.instrument,
  };
  const [score, setScore] = useState(initial);
  return (
    <div className="sb-editor sb-wide">
      <div className="sb-title">
        <button type="button" className="sb-secondary" onClick={() => setScore(initial)}>
          Reset mix
        </button>
        <h3>{score.title}</h3>
        <p>Choose voices and set each level. Slide all the way left to mute.</p>
      </div>
      <div className="sb-mix">
        {parts.map(([name, level, voice]) => {
          const db = score[level] ?? 0;
          const text = db === -60 ? "Muted" : `${(db > 0 ? "+" : "") + db} dB`;
          return (
            <div key={name}>
              <strong>{name}</strong>
              {voice ? (
                <select
                  aria-label={`${name} voice`}
                  value={score[voice] ?? "auto"}
                  onChange={(event) => setScore({ ...score, [voice]: event.target.value })}
                >
                  {voice === "bassInstrument" && <option value="auto">Auto</option>}
                  {voices()}
                </select>
              ) : (
                <span>{score.drumStyle === "none" ? "No drums" : score.drumStyle}</span>
              )}
              <input
                type="range"
                aria-label={`${name} level`}
                aria-valuetext={text}
                min={-60}
                max={12}
                value={db}
                onChange={(event) => setScore({ ...score, [level]: event.target.valueAsNumber })}
              />
              <span className="sb-mono">{text}</span>
            </div>
          );
        })}
      </div>
      <TakeAction score={score} label="Apply mix" onPlay={() => onApply(signScore(score), "mix")} />
    </div>
  );
}
