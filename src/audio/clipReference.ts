import type { CompiledGrooveSpec } from "./grooveConstants";
import { MAX_GROOVE_BPM, MIN_GROOVE_BPM } from "./grooveConstants";
import { grooveTiming } from "./grooveGrid";
import { groupBars, signScore } from "./grooveScore";

const MAX_SECONDS = 30;
const FRAMES_PER_SEC = 200; // 5 ms attack resolution
const FLOOR = 0.0003;
const MIN_VOICE_SEC = 0.045;

function channels(decoded: AudioBuffer) {
  if (
    !decoded.numberOfChannels ||
    !decoded.length ||
    !Number.isFinite(decoded.sampleRate) ||
    decoded.sampleRate < 1000
  ) {
    throw new Error("Choose a recording with playable audio.");
  }
  return Array.from({ length: Math.min(decoded.numberOfChannels, 2) }, (_, ch) =>
    decoded.getChannelData(ch),
  );
}

interface Attack {
  time: number;
  weight: number;
}

/** Local energy increases, with a short refractory period to coalesce a single drum hit. */
function attacks(decoded: AudioBuffer) {
  const data = channels(decoded);
  const rate = decoded.sampleRate;
  const end = Math.min(decoded.length, Math.floor(rate * MAX_SECONDS));
  const levels = new Float32Array(Math.ceil((end / rate) * FRAMES_PER_SEC));
  let peak = 0;
  for (let frame = 0; frame < levels.length; frame++) {
    const from = Math.round((frame * rate) / FRAMES_PER_SEC);
    const to = Math.min(end, Math.round(((frame + 1) * rate) / FRAMES_PER_SEC));
    let power = 0;
    for (const channel of data) {
      for (let i = from; i < to; i++) {
        const x = channel[i] ?? 0;
        power += x * x;
      }
    }
    const rms = Math.sqrt(power / Math.max(1, (to - from) * data.length));
    levels[frame] = rms;
    peak = Math.max(rms, peak);
  }
  if (!(peak > FLOOR))
    throw new Error("No clear audio signal in the opening 30 seconds. Trim any leading silence.");
  const events: Attack[] = [];
  for (let i = 0; i < levels.length; i++) {
    let before = 0;
    for (let j = Math.max(0, i - 8); j < i; j++) before = Math.max(before, levels[j] ?? 0);
    const rise = ((levels[i] ?? 0) - 1.15 * before) / peak;
    if (rise < 0.04) continue;
    // Use the top of the attack for weight, even when its first frame is partial.
    const top = Math.max(levels[i] ?? 0, levels[i + 1] ?? 0, levels[i + 2] ?? 0);
    const weight = ((top - 1.15 * before) / peak) ** 2;
    const time = (i + 0.5) / FRAMES_PER_SEC;
    const last = events.at(-1);
    if (last && time - last.time < 0.075) {
      last.weight = Math.max(last.weight, weight);
    } else events.push({ time, weight });
  }
  return events;
}

/** Fold attacks onto each possible beat period. Reward timing agreement and
 * populated beats so double-time grids with every other beat missing lose. */
function fitPulse(events: Attack[]) {
  const first = events[0];
  const last = events.at(-1);
  if (!first || !last || events.length < 3) return null;
  const total = events.reduce((sum, event) => sum + event.weight, 0);
  const strongest = Math.max(...events.map((e) => e.weight));
  let best = { bpm: 120, phase: 0, strength: 0 };
  for (let bpm = MIN_GROOVE_BPM; bpm <= MAX_GROOVE_BPM; bpm++) {
    const period = 60 / bpm;
    const bins = Math.ceil(period * FRAMES_PER_SEC);
    const votes = new Float32Array(bins);
    const width = (Math.min(0.05, period * 0.1) * bins) / period;
    for (const event of events) {
      const center = ((event.time % period) * bins) / period;
      for (let i = Math.ceil(center - width); i <= center + width; i++) {
        const index = (i + bins) % bins;
        votes[index] = (votes[index] ?? 0) + event.weight * (1 - ((i - center) / width) ** 2);
      }
    }
    const fit = Math.max(...votes);
    const expected = 1 + (last.time - first.time) / period;
    const strength = (fit / total) * Math.sqrt(Math.min(1, fit / (strongest * expected)));
    if (strength > best.strength)
      best = { bpm, phase: (votes.indexOf(fit) * period) / bins, strength };
  }
  if (best.strength < 0.12) return null;
  const beat = 60 / best.bpm;
  const aligned = events.filter(({ time }) => {
    const cycles = (time - best.phase) / beat;
    return Math.abs(cycles - Math.round(cycles)) * beat < 0.05;
  });
  if (aligned.length < 3) return null;
  const start = aligned[0]?.time ?? 0;
  return {
    bpm: best.bpm,
    offsetSec: start < 0.005 ? 0 : Math.round(start * 1000) / 1000,
    confidence: Math.min(1, best.strength * Math.min(1, (aligned.length - 1) / 5)),
  };
}

export function inspectClipReference(decoded: AudioBuffer) {
  const estimated = fitPulse(attacks(decoded));
  const durationSec = decoded.length / decoded.sampleRate;
  const warnings: string[] = [];
  if (durationSec > MAX_SECONDS) warnings.push("Tempo uses the first 30 seconds.");
  if (!estimated) warnings.push("No steady beat detected. Set the tempo and downbeat manually.");
  else if (estimated.confidence < 0.5)
    warnings.push("Weak pulse. Check the tempo and first beat before importing.");
  else warnings.push("Check the first beat. A pickup or half-time rhythm can shift the grid.");
  return { ...(estimated ?? { bpm: 120, offsetSec: 0, confidence: 0 }), durationSec, warnings };
}

const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/** YIN-style cumulative normalized difference. The first deep local minimum
 * identifies a repeating period without favoring multiples of the same note. */
function pitchName(samples: Float32Array, rate: number) {
  const minLag = Math.max(2, Math.floor(rate / 1800));
  const maxLag = Math.min(Math.floor(samples.length / 3), Math.ceil(rate / 55) + 1);
  const width = samples.length - maxLag;
  let cumulative = 0;
  let older = 1;
  let olderDistance = 0;
  let previousDistance = 0;
  let previous = 1;
  for (let lag = 1; lag <= maxLag; lag++) {
    let distance = 0;
    for (let i = 0; i < width; i++) {
      const delta = (samples[i] ?? 0) - (samples[i + lag] ?? 0);
      distance += delta * delta;
    }
    cumulative += distance;
    const current = cumulative > 0 ? (distance * lag) / cumulative : 1;
    if (lag > minLag && previous < 0.3 && previous <= older && current > previous) {
      // Parabolic interpolation reduces high-note rounding errors at 8 kHz.
      const curvature = olderDistance - 2 * previousDistance + distance;
      const fraction = curvature > 0 ? (0.5 * (olderDistance - distance)) / curvature : 0;
      const period = lag - 1 + Math.max(-0.5, Math.min(0.5, fraction));
      const hz = rate / period;
      if (hz < 54 || hz > 1800) return null;
      const midi = Math.round(69 + 12 * Math.log2(hz / 440));
      return NOTES[midi % 12] + String(Math.floor(midi / 12) - 1);
    }
    olderDistance = previousDistance;
    previousDistance = distance;
    older = previous;
    previous = current;
  }
  return null;
}

function energy(data: Float32Array, from: number, to: number) {
  let sum = 0;
  for (let i = from; i < to; i++) {
    const x = data[i] ?? 0;
    sum += x * x;
  }
  return sum;
}

/** Use the stronger channel in each slot instead of phase-canceling stereo.
 * Block averages reduce the pitch search to about 8 kHz, independent of device rate. */
function slotNote(data: Float32Array[], sr: number, from: number, to: number) {
  if (to - from < sr * MIN_VOICE_SEC) return null;
  const left = data[0];
  const right = data[1];
  if (!left) return null;
  const input = right && energy(right, from, to) > energy(left, from, to) ? right : left;
  const stride = Math.max(1, Math.round(sr / 8000));
  const rate = sr / stride;
  const mono = new Float32Array(Math.floor((to - from) / stride));
  for (let i = 0; i < mono.length; i++) {
    const start = from + i * stride;
    let sum = 0;
    for (let j = 0; j < stride; j++) sum += input[start + j] ?? 0;
    mono[i] = sum / stride;
  }
  const meanPower = energy(mono, 0, mono.length) / mono.length;
  if (!(meanPower > FLOOR * FLOOR)) return null;
  const edge = Math.round(rate * 0.015);
  const active = (i: number) => energy(mono, i, i + edge) > meanPower * edge * 0.05;
  // Ignore short drum clicks. Look near the middle first, then a staccato
  // attack or delayed entrance, always staying inside this edited grid slot.
  let activeWindows = 0;
  for (let i = 0; i + edge <= mono.length; i += edge) if (active(i)) activeWindows++;
  if (activeWindows < 3) return null;
  const size = Math.min(mono.length, Math.round(rate * 0.085));
  const last = mono.length - size;
  let strongest = 0;
  let windowEnergy = energy(mono, 0, size);
  let bestEnergy = windowEnergy;
  for (let i = 1; i <= last; i++) {
    const next = mono[i + size - 1] ?? 0;
    const previous = mono[i - 1] ?? 0;
    windowEnergy += next * next - previous * previous;
    if (windowEnergy > bestEnergy) {
      strongest = i;
      bestEnergy = windowEnergy;
    }
  }
  for (const start of [Math.round(last / 2), strongest]) {
    if (energy(mono, start, start + size) < meanPower * size * 0.1) continue;
    const note = pitchName(mono.subarray(start, start + size), rate);
    if (note) return { note, head: active(0), tail: active(mono.length - edge) };
  }
  return null;
}

export function importClipReference(
  decoded: AudioBuffer,
  options: { bpm: number; offsetSec: number; bars?: number; title?: string },
): { score: CompiledGrooveSpec; warnings: string[] } {
  const { bpm, offsetSec, bars } = options;
  const data = channels(decoded);
  const rate = decoded.sampleRate;
  const remaining = decoded.length / rate - offsetSec;
  if (!Number.isFinite(bpm) || bpm < MIN_GROOVE_BPM || bpm > MAX_GROOVE_BPM)
    throw new Error(`Choose a tempo from ${MIN_GROOVE_BPM} to ${MAX_GROOVE_BPM} BPM.`);
  if (!Number.isFinite(offsetSec) || offsetSec < 0 || remaining <= 0)
    throw new Error("Place the downbeat inside the recording.");
  if (bars !== undefined && (!Number.isInteger(bars) || bars < 1))
    throw new Error("Choose at least one whole bar.");

  const timing = grooveTiming(bpm);
  const steps = timing.eighthsPerBar;
  const slotSec = timing.barSec / steps;
  const duration = Math.min(remaining, MAX_SECONDS, (bars ?? Infinity) * timing.barSec);
  // Include the last partial note, but an encoder pad alone must not add a silent bar.
  const slots = Math.max(1, Math.ceil((duration - MIN_VOICE_SEC) / slotSec));
  const count = Math.ceil(slots / steps);
  const end = Math.min(decoded.length, Math.round((offsetSec + duration) * rate));
  const warnings = [
    "One note per 4/4 eighth-note step. Bass or overtones can dominate a mix. Check the sketch by ear.",
  ];
  if (remaining > MAX_SECONDS && (bars ?? Infinity) * timing.barSec > MAX_SECONDS) {
    warnings.push("Only the first 30 seconds from the selected beat were analyzed.");
  }
  if (bars && bars > count)
    warnings.push(`The selected passage contains only ${count} ${count === 1 ? "bar" : "bars"}.`);
  if (slots % steps) warnings.push("The last partial bar ends with rests.");
  if (timing.bpm !== bpm) warnings.push(`Rounded playback to ${timing.bpm} BPM.`);

  const tokens: string[] = [];
  let held = "";
  for (let i = 0; i < slots; i++) {
    const from = Math.round((offsetSec + i * slotSec) * rate);
    const to = Math.min(end, Math.round((offsetSec + (i + 1) * slotSec) * rate));
    const pitch = slotNote(data, rate, from, to);
    tokens.push(!pitch ? "." : held === pitch.note && pitch.head ? "~" : pitch.note);
    held = pitch?.tail ? pitch.note : "";
  }
  if (tokens.every((t) => t === "."))
    throw new Error("No clear pitched notes found. Try a single voice or instrument.");
  while (tokens.length < count * steps) tokens.push(".");
  const score = signScore({
    title:
      options.title
        ?.replace(/\p{Cc}/gu, " ")
        .trim()
        .slice(0, 96) || "Audio reference",
    bpm: timing.bpm,
    meter: timing.meter,
    leadSteps: steps,
    performance: "faithful",
    instrument: "piano",
    drumStyle: "none",
    swing: 0,
    melody: groupBars(tokens, steps),
    bass: "",
    chords: "",
  });
  return { score, warnings };
}
