import type { CompiledGrooveSpec } from "../audio/grooveConstants";
import { buildGrooveGrid } from "../audio/grooveGrid";
import { scoreLines } from "./SongbookModel";

const width = 500;
const height = 48;

/** A miniature piano roll of the current passage. A path per voice keeps long scores cheap. */
export function ScoreStrip({ score, bassHook }: { score: CompiledGrooveSpec; bassHook: boolean }) {
  const grid = buildGrooveGrid(score);
  const { melody, bass } = scoreLines(grid);
  const pitches = [...melody, ...bass].flatMap((n) => [n.pitch, n.target]);
  if (!pitches.length) return null;
  const low = Math.min(...pitches);
  const high = Math.max(...pitches);
  const scale = (height - 8) / Math.max(1, high - low);
  const y = (pitch: number) => (height / 2 - (pitch - (low + high) / 2) * scale).toFixed(1);
  function draw(notes: typeof melody) {
    return notes
      .map(({ start, end, pitch, target }) => {
        const gap = Math.min(0.65, (end - start) * width * 0.18);
        return `M${(width * start).toFixed(1)} ${y(pitch)}L${(width * end - gap).toFixed(1)} ${y(target)}`;
      })
      .join("");
  }
  const foreground = bass.length && (!melody.length || bassHook) ? bass : melody;
  return (
    <svg
      className="sb-score"
      aria-hidden="true"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      fill="none"
    >
      <path
        className="sb-grid"
        d={Array.from(
          { length: grid.bars - 1 },
          (_, i) => `M${(((i + 1) * width) / grid.bars).toFixed(1)} 0v${height}`,
        ).join("")}
      />
      <path className="sb-accompaniment" d={draw(foreground === bass ? melody : bass)} />
      <path className="sb-focus" d={draw(foreground)} />
    </svg>
  );
}
