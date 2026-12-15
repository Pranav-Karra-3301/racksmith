"""Rank independent reference excerpts against rendered audio using pitch classes.

Provide one local excerpt under <id>.wav, .mp3, .flac or .m4a for every
arrangement. Use the IDs in references.json. Only the first 30 seconds are
read. For development, <id>.npz may instead contain the equivalent "m" array
from peaks() at a 220-sample hop. No network access or reference audio output.
Usage: python3 scripts/check-alignment.py references/ sampled/ synth/
"""

import argparse
import hashlib
import json
from pathlib import Path
import subprocess

import numpy as np

RATE = 11025
HOP = 880
WINDOW = 4096
FRAMES = round(7 * RATE / HOP)
SEARCH_SECONDS = 30


def read_audio(path, rate=None):
    fmt = ["-f", "f32le", "-ar", str(rate), "-ac", "1"] if rate else []
    duration = [] if rate else ["-t", str(SEARCH_SECONDS)]
    raw = subprocess.check_output([
        "ffmpeg", "-nostdin", "-v", "error", "-protocol_whitelist", "file,pipe",
        *fmt, "-i", path, *duration, "-ac", "1", "-ar", str(RATE), "-f", "f32le", "pipe:1"
    ])
    return np.frombuffer(raw, np.float32)


def peaks(samples, hop=HOP):
    # Largest local maximum in each semitone (A0 through F7).
    nfft = 32768
    frequencies = np.arange(nfft // 2 + 1) * (RATE / nfft)
    bounds = np.searchsorted(frequencies, 440 * 2 ** ((np.arange(21, 103) - 69.5) / 12))
    windows = np.lib.stride_tricks.sliding_window_view(
        np.pad(samples, WINDOW // 2), WINDOW)[::hop]
    taper = np.hanning(WINDOW)
    rows = []
    for i in range(0, len(windows), 64):
        fft = np.abs(np.fft.rfft(windows[i:i+64] * taper, n=nfft))
        maxima = fft * ((fft > np.roll(fft, 1, axis=1)) & (fft > np.roll(fft, -1, axis=1)))
        rows.append(np.stack([maxima[:, a:b].max(axis=1)
                              for a, b in zip(bounds, bounds[1:])], axis=1))
    return np.concatenate(rows).astype(np.float32)


def chroma(spectrum):
    if spectrum.ndim != 2 or spectrum.shape[1] != 81 or len(spectrum) < FRAMES:
        raise ValueError("Each reference and query must include at least seven seconds")
    if not np.isfinite(spectrum).all() or not spectrum.max() > 0:
        raise ValueError("Invalid or silent audio")
    parts = []
    for lo, hi, weight in [(21, 49, .30), (49, 86, .40), (21, 96, .30)]:
        pitches = np.stack([
            spectrum[:, [m-21 for m in range(lo, hi) if m % 12 == pc]].max(axis=1)
            for pc in range(12)], axis=1)
        floor = np.percentile(pitches.max(axis=1), 70) * .035
        x = np.sqrt(np.maximum(0, pitches - floor))
        x -= x.mean(axis=1, keepdims=True)
        norm = np.linalg.norm(x, axis=1, keepdims=True)
        parts.append((weight ** .5) * x / np.maximum(norm, 1e-6))
    return np.concatenate(parts, axis=1).astype(np.float32)


def read_reference(directory, key):
    for ext in (".wav", ".mp3", ".m4a", ".flac"):
        path = directory / (key + ext)
        if path.is_file():
            return chroma(peaks(read_audio(path)))
    with np.load(directory / (key + ".npz"), allow_pickle=False) as data:
        return chroma(data["m"][:1 + SEARCH_SECONDS * RATE // 220:HOP // 220])


def windows(x, step):
    # (start positions, frames, 36 pitch-class features)
    return np.lib.stride_tricks.sliding_window_view(x, FRAMES, axis=0)[::step].swapaxes(1, 2)


def retrieve(queries, references):
    # Output is indexed only by audio array order. No key, BPM, title or artist enters the ranking.
    scores, offsets = [], []
    packed = np.ascontiguousarray(queries).reshape(len(queries), -1)
    for ref in references:
        candidates = np.ascontiguousarray(windows(ref, 1)).reshape(len(ref) - FRAMES + 1, -1)
        dots = (packed @ candidates.T) / FRAMES
        scores.append(dots.max(axis=1))
        offsets.append(dots.argmax(axis=1))
    return np.stack(scores, axis=1), np.stack(offsets, axis=1)


def check(folder, ids, references):
    info = json.loads((folder / "results.json").read_text())
    rows = []
    for song in info["cases"]:
        index = ids.index(song["id"])
        audio = folder / (song["id"] + ".f32")
        with audio.open("rb") as f:
            if hashlib.sha256(f.read(4 * 4 * info["sampleRate"])).hexdigest() != song["hash"]:
                raise ValueError(f"Stale render for {song['id']}")
        x = chroma(peaks(read_audio(audio, info["sampleRate"])))
        queries = windows(x, FRAMES // 2)
        scores, offsets = retrieve(queries, references)
        def report(v):
            order = np.argsort(-v)
            return {"rank": int(np.nonzero(order == index)[0][0]) + 1, "top": ids[order[0]]}
        best = int(scores[:, index].argmax())
        rows.append({"id": song["id"], "opening": report(scores[0]),
                     "full": report(scores.mean(axis=0)),
                     "bestWindowSec": round(best * (FRAMES // 2) * HOP / RATE, 2),
                     "referenceOffsetSec": round(int(offsets[best, index]) * HOP / RATE, 2)})
    summary = {}
    for kind in ["opening", "full"]:
        ranks = np.array([r[kind]["rank"] for r in rows])
        summary[kind] = {"first": int((ranks == 1).sum()), "topFive": int((ranks <= 5).sum()),
                         "medianRank": float(np.median(ranks))}
    output = {"renderer": info["voices"], "candidates": len(ids),
              "method": "Nearest reference by centered, normalized pitch-class similarity. "
                        "Seven-second windows, 80 ms hops in each preview, 50% overlap in renders. "
                        "Opening uses one window. Full averages each window's best matching position. "
                        "No duration, key, tempo metadata or transposition. A preview may cover another section. "
                        "A rank measures retrieval on this set, not human recognition.",
              "summary": summary, "cases": rows}
    (folder / "alignment.json").write_text(json.dumps(output, indent=2) + "\n")
    print(info["voices"], summary, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("references", type=Path)
    parser.add_argument("folders", type=Path, nargs="+")
    args = parser.parse_args()
    ids = sorted(json.loads(Path(__file__).with_name("references.json").read_text()))
    references = [read_reference(args.references, key) for key in ids]
    # A wrong axis or a misaligned window should fail before reporting results.
    control, _ = retrieve(np.stack([x[:FRAMES] for x in references]), references)
    if not np.array_equal(control.argmax(axis=1), np.arange(len(ids))):
        raise ValueError("Reference self-retrieval failed, check for duplicate or silent previews.")
    for directory in args.folders:
        check(directory, ids, references)
