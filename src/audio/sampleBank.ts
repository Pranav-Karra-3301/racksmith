/**
 * Lightweight zero-dependency WebAudio sample bank for Racksmith:
 * - Self-hosted CC0 / Public Domain drum one-shots (`/samples/drums/*.mp3`, ~80 KB total):
 *   Boochi44 Hard Trap (CC0) + LinnDrum LM-2 (PD) + TR-808 Clave (PD)
 * - Lazy sparse-sampled acoustic & electromechanical instruments (8 root notes / instrument,
 *   ~160–220 KB via jsDelivr FluidR3_GM MP3s, universal Chrome/Safari/iOS, ±3 semitone max shift).
 *
 * Decodes every asset ONCE into cached Float32Array PCM buffers with MP3 encoder priming
 * silence stripped so drums fire on sample 0 and grooveSynth stays 100% deterministic & fast.
 */

export type DrumSampleKind =
  | "kick"
  | "trapkick"
  | "snare"
  | "trapsnare"
  | "psychsnare"
  | "clap"
  | "shaker"
  | "rim"
  | "woodblock"
  | "hat"
  | "traphat"
  | "openhat"
  | "ride"
  | "crash";

export interface CachedPcmSample {
  data: Float32Array;
  sampleRate: number;
}

export interface CachedPitchSample extends CachedPcmSample {
  midi: number;
  freq: number;
}

const DRUM_KINDS: readonly DrumSampleKind[] = [
  "kick",
  "trapkick",
  "snare",
  "trapsnare",
  "psychsnare",
  "clap",
  "shaker",
  "rim",
  "woodblock",
  "hat",
  "traphat",
  "openhat",
  "ride",
  "crash",
] as const;

const FLUID_CDN_BASE = "https://cdn.jsdelivr.net/gh/gleitz/midi-js-soundfonts@gh-pages/FluidR3_GM";

/** Maps acoustic/electromechanical Groove instruments to FluidR3_GM MP3 soundfont folders. */
const INSTRUMENT_FLUID_SLUGS: Readonly<Record<string, string>> = {
  piano: "acoustic_grand_piano",
  rhodes: "electric_piano_1",
  wurlitzer: "electric_piano_2",
  brass: "brass_section",
  strings: "string_ensemble_1",
  choir: "choir_aahs",
  organ: "rock_organ",
  marimba: "marimba",
  guitar: "electric_guitar_clean",
  distguitar: "overdriven_guitar",
  pluck: "acoustic_guitar_steel",
};

/** 8 sparse tritone-spaced roots spanning C2..Gb5 (max ±3 semitones shift anywhere in C2..A5). */
const SPARSE_ROOT_NOTES: ReadonlyArray<{ name: string; midi: number; freq: number }> = [
  { name: "C2", midi: 36, freq: 65.4064 },
  { name: "Gb2", midi: 42, freq: 92.4986 },
  { name: "C3", midi: 48, freq: 130.8128 },
  { name: "Gb3", midi: 54, freq: 184.9972 },
  { name: "C4", midi: 60, freq: 261.6256 },
  { name: "Gb4", midi: 66, freq: 369.9944 },
  { name: "C5", midi: 72, freq: 523.2511 },
  { name: "Gb5", midi: 78, freq: 739.9888 },
];

const drumCache = new Map<DrumSampleKind, CachedPcmSample>();
const instrumentCache = new Map<string, CachedPitchSample[]>();
let drumLoadPromise: Promise<boolean> | null = null;
const instrumentLoadPromises = new Map<string, Promise<boolean>>();

export interface DecodedBufferLike {
  readonly length: number;
  readonly sampleRate: number;
  readonly numberOfChannels: number;
  getChannelData(channel: number): Float32Array;
}

export interface DecodeAudioContextLike {
  decodeAudioData(audioData: ArrayBuffer): Promise<DecodedBufferLike>;
}

function isBrowserRuntime(): boolean {
  return (
    typeof globalThis !== "undefined" && "document" in globalThis && typeof fetch === "function"
  );
}

/**
 * Strips MP3 encoder priming silence (typically 528–1152 leading zero samples) so every
 * drum hit and instrument attack fires crisply on beat 0, with a tiny 1ms anti-click fade-in.
 */
function trimLeadingSilenceAndNormalize(
  decoded: DecodedBufferLike,
  targetPeak: number,
  threshold = 0.004,
): CachedPcmSample {
  const ch0 = decoded.getChannelData(0);
  const ch1 = decoded.numberOfChannels > 1 ? decoded.getChannelData(1) : null;
  const len = decoded.length;
  const mono = new Float32Array(len);
  let peak = 0;
  for (let i = 0; i < len; i++) {
    const s = ch1 ? ((ch0[i] ?? 0) + (ch1[i] ?? 0)) * 0.5 : (ch0[i] ?? 0);
    mono[i] = s;
    const a = Math.abs(s);
    if (a > peak) peak = a;
  }

  let start = 0;
  const minAmp = Math.max(threshold, peak * 0.015);
  while (start < len - 128 && Math.abs(mono[start] ?? 0) < minAmp) {
    start += 1;
  }
  // Keep 16 samples (~0.3ms) of pre-transient attack so we never clip the initial waveform rise
  start = Math.max(0, start - 16);

  const trimmed = mono.subarray(start);
  const out = new Float32Array(trimmed.length);
  const scale = peak > 1e-4 ? targetPeak / peak : 1;
  const fadeIn = Math.min(48, Math.floor(out.length / 8));
  for (let i = 0; i < out.length; i++) {
    const g = i < fadeIn ? i / fadeIn : 1;
    out[i] = (trimmed[i] ?? 0) * scale * g;
  }
  return { data: out, sampleRate: decoded.sampleRate };
}

async function fetchAndDecodeSample(
  ctx: DecodeAudioContextLike,
  url: string,
  targetPeak: number,
): Promise<CachedPcmSample | null> {
  if (typeof fetch !== "function" || typeof ctx.decodeAudioData !== "function") return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const arr = await res.arrayBuffer();
    if (arr.byteLength < 64) return null;
    const decoded = await ctx.decodeAudioData(arr.slice(0));
    return trimLeadingSilenceAndNormalize(decoded, targetPeak);
  } catch {
    return null;
  }
}

/** Preloads the bundled 80 KB CC0/Public-Domain studio drum pack once per session. */
export function preloadDrumSamples(ctx: DecodeAudioContextLike): Promise<boolean> {
  if (drumCache.size >= DRUM_KINDS.length) return Promise.resolve(false);
  if (drumLoadPromise) return drumLoadPromise;
  if (!isBrowserRuntime()) {
    return Promise.resolve(false);
  }

  drumLoadPromise = (async () => {
    let loadedAny = false;
    await Promise.all(
      DRUM_KINDS.map(async (kind) => {
        if (drumCache.has(kind)) return;
        const sample = await fetchAndDecodeSample(ctx, `/samples/drums/${kind}.mp3`, 0.94);
        if (sample && sample.data.length > 64) {
          drumCache.set(kind, sample);
          loadedAny = true;
        }
      }),
    );
    if (!loadedAny) drumLoadPromise = null;
    return loadedAny;
  })();

  return drumLoadPromise;
}

/** Lazily loads 8 sparse MP3 root notes (~160–220 KB) for an acoustic/electromechanical instrument. */
export function preloadInstrumentSamples(
  ctx: DecodeAudioContextLike,
  instrument: string,
): Promise<boolean> {
  const slug = INSTRUMENT_FLUID_SLUGS[instrument];
  if (!slug) return Promise.resolve(false);
  if ((instrumentCache.get(instrument)?.length ?? 0) >= 4) return Promise.resolve(false);
  const inflight = instrumentLoadPromises.get(instrument);
  if (inflight) return inflight;
  if (!isBrowserRuntime()) {
    return Promise.resolve(false);
  }

  const p = (async () => {
    const results: CachedPitchSample[] = [];
    await Promise.all(
      SPARSE_ROOT_NOTES.map(async (root) => {
        const url = `${FLUID_CDN_BASE}/${slug}-mp3/${root.name}.mp3`;
        const pcm = await fetchAndDecodeSample(ctx, url, 0.9);
        if (pcm && pcm.data.length > 256) {
          results.push({ ...pcm, midi: root.midi, freq: root.freq });
        }
      }),
    );
    if (results.length >= 4) {
      results.sort((a, b) => a.midi - b.midi);
      instrumentCache.set(instrument, results);
      return true;
    }
    instrumentLoadPromises.delete(instrument);
    return false;
  })();

  instrumentLoadPromises.set(instrument, p);
  return p;
}

/** Preloads both drums (if used) and melodic acoustic samples (if applicable) in parallel. */
export async function preloadGrooveSamples(
  ctx: DecodeAudioContextLike,
  instrument: string,
  drumStyle: string,
): Promise<boolean> {
  const [drumsLoaded, instLoaded] = await Promise.all([
    drumStyle !== "none" && drumStyle !== "chiptune"
      ? preloadDrumSamples(ctx)
      : Promise.resolve(false),
    preloadInstrumentSamples(ctx, instrument),
  ]);
  return drumsLoaded || instLoaded;
}

/** Synchronous cache lookup used inside grooveSynth's render loop (null => seamless procedural fallback). */
export function getDrumSample(kind: DrumSampleKind): CachedPcmSample | null {
  return drumCache.get(kind) ?? null;
}

/** Synchronous nearest-root multi-sample lookup with exact pitch-ratio playbackRate. */
export function getNearestInstrumentSample(
  instrument: string,
  targetFreq: number,
  targetSampleRate: number,
): { sample: CachedPitchSample; rate: number } | null {
  const bank = instrumentCache.get(instrument);
  if (!bank || bank.length === 0) return null;
  let best = bank[0];
  let bestDist = Infinity;
  for (const entry of bank) {
    const dist = Math.abs(Math.log2(targetFreq / entry.freq));
    if (dist < bestDist) {
      bestDist = dist;
      best = entry;
    }
  }
  if (!best) return null;
  const rate = (targetFreq / best.freq) * (best.sampleRate / targetSampleRate);
  // Safety guard: keep playbackRate within sane pitch-shift bounds (0.4x..2.5x)
  if (!Number.isFinite(rate) || rate < 0.4 || rate > 2.5) return null;
  return { sample: best, rate };
}

/** Returns true if a real studio sample bank is currently active for the given instrument. */
export function hasInstrumentSamples(instrument: string): boolean {
  return (instrumentCache.get(instrument)?.length ?? 0) >= 4;
}

/** Returns how many drum samples are currently decoded in memory. */
export function getLoadedDrumSampleCount(): number {
  return drumCache.size;
}
