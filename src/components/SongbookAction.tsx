import { Play } from "lucide-react";
import type { CompiledGrooveSpec } from "../audio/grooveConstants";
import { buildGrooveGrid } from "../audio/grooveGrid";

export function TakeAction({
  score,
  warnings = [],
  onPlay,
  label = score.performance === "loop" ? "Play loop" : "Play take",
}: {
  score: CompiledGrooveSpec;
  warnings?: string[];
  onPlay: () => void;
  label?: string;
}) {
  const grid = buildGrooveGrid(score);
  return (
    <>
      {warnings.length > 0 && (
        <ul className="sb-warnings" aria-live="polite">
          {warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
      <div className="sb-action">
        <div>
          <span className="sb-mono" aria-live="polite">
            {grid.bars} {grid.bars === 1 ? "bar" : "bars"} · {grid.durationSec.toFixed(1)} s
          </span>
          <button type="button" className="sb-primary" onClick={onPlay}>
            <Play size={14} fill="currentColor" aria-hidden="true" />
            {label}
          </button>
        </div>
      </div>
    </>
  );
}
