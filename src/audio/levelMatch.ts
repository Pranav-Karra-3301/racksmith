import { clamp } from "./graphCompiler";

const MIN_TRIM_DB = -24;
const MAX_TRIM_DB = 12;
export const MATCH_WINDOW_SEC = 2.4;

export function comparisonLevelLabel(trimDb: number | null): string {
  if (trimDb === null) return "Unmatched";
  const capped = trimDb === MIN_TRIM_DB || trimDb === MAX_TRIM_DB;
  const db = Number(trimDb.toFixed(1));
  return `${capped ? "Limited" : "Matched"} ${db > 0 ? "+" : ""}${db.toFixed(1)} dB`;
}

/** A relative measurement, not a track LUFS meter. Both stereo pairs are K-weighted. */
export function comparisonTrimDb(render: AudioBuffer, skipFrames: number): number | null {
  const pairPower = (channel: number) => {
    let energy = 0;
    for (let i = channel; i < channel + 2; i++) {
      const samples = render.getChannelData(i);
      for (let n = skipFrames; n < samples.length; n++) {
        const x = samples[n] ?? 0;
        energy += x * x;
      }
    }
    return energy / (render.length - skipFrames);
  };
  const reference = pairPower(0);
  const bypass = pairPower(2);
  // Never turn silence, corrupt samples, or a very quiet noise floor into a gain boost.
  if (!Number.isFinite(reference + bypass) || Math.min(reference, bypass) < 1e-7) return null;
  return clamp(10 * Math.log10(reference / bypass), MIN_TRIM_DB, MAX_TRIM_DB);
}

/**
 * Render the same passage through both versions of the entire rack. Measuring just
 * the module's output misses interactions such as two low-pass filters in series.
 * Only the monitor gets a fixed trim. No automatic gain riding on individual beats.
 */
export async function measureBypass(
  buffer: AudioBuffer,
  position: number,
  sampleRate: number,
  build: (ctx: OfflineAudioContext, source: AudioNode, bypass: boolean) => AudioNode,
  looping = true,
): Promise<number | null> {
  if (buffer.duration <= 0) return null;
  // At the end of a one-shot, use the last available passage instead of the intro.
  const span = looping ? MATCH_WINDOW_SEC : Math.min(buffer.duration, MATCH_WINDOW_SEC);
  const start = looping ? position : clamp(position, 0, buffer.duration - span);
  const warmup = looping ? 0.25 : Math.min(0.25, start);
  const frames = Math.ceil(sampleRate * (warmup + span));
  const ctx = new OfflineAudioContext(4, frames, sampleRate);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = looping;
  const pairs = ctx.createChannelMerger(4);
  for (const bypass of [false, true]) {
    const output = build(ctx, source, bypass);
    // Approximate K-weighting with a treble shelf and bass roll-off. Keep L/R
    // independent so stereo width or opposite phase doesn't fool the comparison.
    const shelf = ctx.createBiquadFilter();
    shelf.type = "highshelf";
    shelf.frequency.value = 1682;
    shelf.gain.value = 4;
    const highPass = ctx.createBiquadFilter();
    highPass.type = "highpass";
    highPass.frequency.value = 38;
    highPass.Q.value = -6;
    highPass.channelCountMode = "explicit";
    highPass.channelCount = 2;
    const split = ctx.createChannelSplitter(2);
    output.connect(shelf).connect(highPass).connect(split);
    split.connect(pairs, 0, bypass ? 2 : 0);
    split.connect(pairs, 1, bypass ? 3 : 1);
  }
  pairs.connect(ctx.destination);
  source.start(
    0,
    looping
      ? (((start - warmup) % buffer.duration) + buffer.duration) % buffer.duration
      : start - warmup,
  );
  return comparisonTrimDb(await ctx.startRendering(), Math.round(sampleRate * warmup));
}
