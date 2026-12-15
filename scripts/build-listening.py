"""Assemble a local blind listening room from the two check-songs render folders.

python3 scripts/build-listening.py sampled-dir synth-dir output/songbook.html
Requires ffmpeg with libmp3lame. No third-party Python packages, downloads, or server.
"""
import argparse
import array
import base64
import hashlib
import json
import math
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent


def load(path):
    return json.loads(path.read_text())


def ffmpeg(args):
    return subprocess.run(
        ["ffmpeg", "-nostdin", "-hide_banner", "-nostats", *map(str, args)],
        check=True, stderr=subprocess.PIPE, stdout=subprocess.DEVNULL, text=True
    ).stderr


def measure(args):
    log = ffmpeg([*args, "-af", "ebur128=peak=true:framelog=verbose", "-f", "null", "-"])
    integrated = re.findall(r"\bI:\s+(-?[\d.]+) LUFS", log)
    peaks = re.findall(r"Peak:\s+(-?[\d.]+) dBFS", log)
    if not integrated or not peaks:
        raise ValueError(log[-480:])
    return float(integrated[-1]), float(peaks[-1])


def prepare(item):
    folder, rate, row = item
    pcm = folder / (row["id"] + ".f32")
    raw = pcm.read_bytes()
    if hashlib.sha256(raw[:rate * 4 * 4]).hexdigest() != row["hash"]:
        raise ValueError(f"Out of date audio for {pcm}")
    samples = array.array("f")
    samples.frombytes(raw)
    if sys.byteorder == "big":
        samples.byteswap()
    size = len(samples) / 210
    wave = []
    for step in range(210):
        frame = samples[round(step * size):round((step + 1) * size)]
        wave.append(max(max(frame), -min(frame)))
    peak = max(wave)
    if peak <= 0 or abs(len(samples) / rate - row["seconds"]) > .005:
        raise ValueError(f"Invalid PCM for {pcm}")
    audio = ["-f", "f32le", "-ar", rate, "-ac", 1, "-i", pcm]
    lu, tp = measure(audio)
    destination = folder / (row["id"] + ".mp3")
    return audio, destination, lu, tp, [round(99 * (x/peak)**.7) for x in wave]


def assemble(folders, destination):
    info = [load(f / "results.json") for f in folders]
    if [r["voices"] for r in info] != ["sampled", "procedural"]:
        raise ValueError("Use the sampled directory, then the procedural directory")
    rows = info[0]["cases"]
    for field in ("id", "sections", "bpm", "seconds", "meter"):
        if [s[field] for s in rows] != [s[field] for s in info[1]["cases"]]:
            raise ValueError("Mismatched renders for " + field)
    tasks = [(folder, batch["sampleRate"], row) for folder, batch in zip(folders, info)
             for row in batch["cases"]]
    with ThreadPoolExecutor(max_workers=2) as pool:
        inputs = list(pool.map(prepare, tasks))
    # Use fixed gain for each whole take. Leave true-peak headroom across both renderers.
    target = min(-20, math.floor(min(lu-tp for _, _, lu, tp, _ in inputs)-2.2))

    def encode(value):
        source, path, original, _, wave = value
        gain = target-original
        for _ in range(3):
            ffmpeg(["-loglevel", "error", "-y", *source, "-af", f"volume={gain:.2f}dB",
                    "-map_metadata", "-1", "-ac", 1, "-ar", 44100,
                    "-c:a", "libmp3lame", "-b:a", "80k", path])
            matched, peak = measure(["-i", path])
            if abs(matched - target) <= .25:
                break
            gain += target - matched
        if peak >= -.5 or abs(matched - target) > .3:
            raise ValueError(f"Level check failed {path} {matched} LUFS / {peak} dBTP")
        return {"integratedLUFS": matched, "peakDbTP": peak,
                "gainDb": round(gain, 2), "wave": wave, "file": path}

    print(f"Encoding {len(tasks)} mono previews at {target} LUFS", flush=True)
    with ThreadPoolExecutor(max_workers=2) as pool:
        clips = list(pool.map(encode, inputs))
    ref_file = HERE / "references.json"
    refs = load(ref_file) if ref_file.exists() else {}
    library = []
    audio_tags = []
    for i, row in enumerate(rows):
        data = {k:row[k] for k in ("id", "title", "artist", "hook", "bpm", "meter", "key", "barSec", "seconds", "sections")}
        data["refs"] = refs.get(row["id"], {})
        data["clips"] = []
        for engine in range(2):
            clip = clips[i + engine*len(rows)]
            path = clip.pop("file")
            encoded = base64.b64encode(path.read_bytes()).decode("ascii")
            audio_tags.append(f'<script type="application/octet-stream" id="clip-{i}-{engine}">{encoded}</script>')
            data["clips"].append(clip)
        library.append(data)
    levels = [{"id":s["id"], "clips":[{k:v for k,v in c.items() if k!="wave"} for c in s["clips"]]} for s in library]
    (folders[0]/"loudness.json").write_text(json.dumps({"target":target, "cases":levels}, indent=2))
    print("Measured", min(c["integratedLUFS"] for c in clips), "to", max(c["integratedLUFS"] for c in clips),
          "LUFS. Peak", max(c["peakDbTP"] for c in clips), "dBTP.", flush=True)
    source = (HERE/"listening-room.html").read_text()
    source = source.replace("__TRACKS__", json.dumps(library, separators=(",",":")).replace("</", "<\\/"))
    source = source.replace("__TARGET__",str(target)).replace("<!-- EMBED -->", "\n".join(audio_tags))
    destination.parent.mkdir(exist_ok=True, parents=True)
    destination.write_text(source)
    print(destination, round(destination.stat().st_size / 2**20, 1), "MiB")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sampled", type=Path)
    parser.add_argument("procedural", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    assemble([args.sampled, args.procedural], args.output)
