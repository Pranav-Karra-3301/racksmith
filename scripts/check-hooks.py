"""Inspect the mono mixes and solo stems from RACKSMITH_SAVE_PCM=1 bun scripts/check-songs.ts.

Run with Python 3 and NumPy. Each input directory receives hooks.json and one
<song>.hook.json per arrangement. No song recordings or network access needed.
"""

import argparse
import hashlib
import json
import math
from pathlib import Path
import re

import numpy as np


LANDMARKS = Path(__file__).with_name("hook-checks.json")
REFERENCE = json.loads(Path(__file__).with_name("references.json").read_text())
PITCH_TOLERANCE_CENTS = 50
MIN_PEAK_DB = -20  # Relative to the RMS within that slot.
MIN_SIGNAL_DBFS = -60
CONTROL_SHIFT = 6
PARTIAL_TOLERANCE_CENTS = 30


def db(amplitude):
    return 20 * math.log10(max(1e-8, amplitude))


def hz(note):
    match = re.fullmatch(r"([A-G])([#b]?)(-?\d+)", note)
    if not match:
        raise ValueError(f"Invalid landmark pitch {note!r}")
    letter, accidental, octave = match.groups()
    semitone = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}[letter]
    midi = 12 * (int(octave) + 1) + semitone + {"#": 1, "b": -1, "": 0}[accidental]
    return 440 * 2 ** ((midi - 69) / 12)


def peaks(samples, rate):
    """Find all substantial local maxima without using the expected notes."""
    taper = np.hanning(len(samples))
    weight = taper.sum()
    centered = samples - (samples * taper).sum() / weight
    rms = math.sqrt((taper * centered**2).sum() / weight)
    if db(rms) < MIN_SIGNAL_DBFS:
        return db(rms), []
    # Zero padding aids peak interpolation. Frequency resolution is still
    # limited by the slot length, especially for fast low bass notes.
    fft_size = 1 << (len(samples) * 8 - 1).bit_length()
    amps = np.abs(np.fft.rfft(centered * taper, fft_size))
    amps *= math.sqrt(2) / (weight * rms)
    bins = np.flatnonzero(
        (amps[1:-1] > amps[:-2])
        & (amps[1:-1] >= amps[2:])
        & (amps[1:-1] >= 10 ** (-36 / 20))  # Retain faint peaks for diagnostics only.
    ) + 1
    found = []
    for k in bins:
        a, b, c = np.log(np.maximum(amps[k - 1 : k + 2], 1e-12))
        offset = 0.5 * (a - c) / (a - 2 * b + c)
        found.append(((k + offset) * rate / fft_size, db(amps[k])))
    return db(rms), found


def overtones(freq, spectrum, others):
    """A single strong octave cannot disambiguate an absent fundamental."""
    partials = []
    for n in range(2, 7):
        for peak, _ in spectrum:
            if abs(1200 * math.log2(peak / (freq * n))) > PARTIAL_TOLERANCE_CENTS:
                continue
            # Don't borrow an overlapping partial from another written chord tone.
            if any(
                abs(1200 * math.log2(peak / (other * k))) <= PARTIAL_TOLERANCE_CENTS
                for other in others for k in range(1, 13)
            ):
                continue
            partials.append(n)
            break
    return partials


def evidence(freq, spectrum, others):
    nearest = min(spectrum, key=lambda p: abs(math.log2(p[0] / freq)), default=None)
    cents = 1200 * math.log2(nearest[0] / freq) if nearest else None
    direct = cents is not None and abs(cents) <= PITCH_TOLERANCE_CENTS
    partials = [] if direct else overtones(freq, spectrum, others)
    stack = any(math.gcd(a, b) == 1 for a in partials for b in partials)
    return direct, direct or stack, partials, nearest, cents


def measure(note, names, found, tuning):
    freq = hz(note) * tuning
    control = freq * 2 ** (CONTROL_SHIFT / 12)
    spectrum = [p for p in found if p[1] >= MIN_PEAK_DB]
    others = [hz(n) * tuning for n in names if n != note]
    direct, supported, partials, nearest, cents = evidence(freq, spectrum, others)
    shifted, shifted_supported, *_ = evidence(control, spectrum, others)
    # Keep the strict criterion even for naturally weak acoustic fundamentals.
    faint = max((level for peak, level in found
                 if abs(1200 * math.log2(peak / freq)) <= PITCH_TOLERANCE_CENTS),
                default=None)
    return {
        "note": note,
        "hz": round(freq, 3),
        "nearestPeakHz": round(nearest[0], 3) if nearest else None,
        "nearestPeakDb": round(nearest[1], 2) if nearest else None,
        "cents": round(cents, 2) if cents is not None else None,
        "hit": direct,
        "controlHit": shifted,
        "supported": supported,
        "controlSupported": shifted_supported,
        "partialsWhenMissing": partials,
        "weakFundamentalDb": round(faint, 2) if not direct and faint is not None else None,
    }


def first_attack(pcm, rate, reference_db):
    # Only time the start of the solo. Release tails make successive
    # threshold crossings unreliable as note-on markers.
    block = round(rate * 0.005)
    blocks = pcm[: len(pcm) // block * block].reshape(-1, block)
    threshold = max(MIN_SIGNAL_DBFS, reference_db - 24)
    active = np.mean(blocks**2, axis=1) >= 10 ** (threshold / 10)
    indices = np.flatnonzero(active[1:] & active[:-1])
    return float(indices[0]) * block / rate if len(indices) else None


def inspect(folder, rate, song, landmarks):
    song_id = song["id"]
    part, written = landmarks[song_id]
    score = json.loads((folder / f"{song_id}.json").read_text())
    expected = REFERENCE[song_id].get("tuningCents", 0)
    if score.get("tuningCents", 0) != expected:
        raise ValueError(f"Unexpected pitch reference for {song_id}")
    tuning = 2 ** (expected / 1200)
    # Only tempo, meter, grid width and swing come from the saved score.
    # The expected notes come solely from the independent landmark file.
    steps = score[{"melody": "leadSteps", "bass": "bassSteps"}[part]]
    beats = {"4/4": 4, "3/4": 3, "6/8": 2}[score["meter"]]
    beat_sec = 60 / score["bpm"]
    slot_sec = beats * beat_sec / steps

    def boundary(index):
        offbeat = (index % steps * 2 * beats / steps) % 2 == 1
        if score["meter"] != "6/8" and offbeat:
            return index * slot_sec + 0.21 * beat_sec * score["swing"]
        return index * slot_sec

    pcm = np.memmap(folder / f"{song_id}.hook.f32", dtype="<f4", mode="r")
    if abs(len(pcm) - song["seconds"] * rate) > 1 or not np.isfinite(pcm).all():
        raise ValueError(f"{song_id}: invalid solo PCM or duration")
    mix = np.memmap(folder / f"{song_id}.f32", dtype="<f4", mode="r")
    if (len(mix) != len(pcm) or not np.isfinite(mix).all() or
            hashlib.sha256(mix[:4*rate]).hexdigest() != song["hash"]):
        raise ValueError(f"{song_id}: invalid mix PCM, duration or opening checksum")
    events = []
    for token in written.split():
        number, label = token.split(":")
        index = int(number)
        start, end = boundary(index), boundary(index + 1)
        if not (0 <= start < end <= song["seconds"] + 1 / rate):
            raise ValueError(f"{song_id}: out-of-range marker {token}")
        span = slice(round(start * rate), round(end * rate))
        frame = pcm[span].astype(np.float64)
        level, spectrum = peaks(frame, rate)
        event = {
            "index": index, "written": label, "startSec": round(start, 6),
            "endSec": round(end, 6), "rmsDbfs": round(level, 2),
        }
        if label not in (".", "~"):
            # X>Y starts on X. A separate ~Y marker checks the landing without
            # counting the held slot as a second attack.
            names = label.lstrip(">~").rstrip("!?").split(">")[0].split("+")
            event["pitches"] = [measure(name, names, spectrum, tuning) for name in names]
            _, mixed = peaks(mix[span].astype(np.float64), rate)
            event["mix"] = [measure(name, names, mixed, tuning) for name in names]
            event["complete"] = all(p["hit"] for p in event["pitches"])
            event["supported"] = all(p["supported"] for p in event["pitches"])
        events.append(event)

    measured = [e for e in events if "pitches" in e]
    attacks = [e for e in measured if not e["written"].startswith("~")]
    ref_db = float(np.median([e["rmsDbfs"] for e in attacks]))
    for event in events:
        if event["written"] in (".", "~"):
            event["relativeToNotesDb"] = round(event["rmsDbfs"] - ref_db, 2)
    wanted = attacks[0]["startSec"]
    onset = first_attack(pcm[: round((wanted + 0.4) * rate)], rate, ref_db)
    pitches = [p for event in measured for p in event["pitches"]]
    mix_pitches = [p for event in measured for p in event["mix"]]
    rests = [e for e in events if e["written"] == "."]
    summary = {
        "id": song_id, "title": song["title"], "part": part,
        "instrument": score["instrument"] if part == "melody" else score["bassInstrument"],
        "pitchChecks": len(pitches), "pitchHits": sum(p["hit"] for p in pitches),
        "controlHits": sum(p["controlHit"] for p in pitches),
        "supportedPitches": sum(p["supported"] for p in pitches),
        "supportedControlHits": sum(p["controlSupported"] for p in pitches),
        "mixPitchHits": sum(p["hit"] for p in mix_pitches),
        "mixSupportedPitches": sum(p["supported"] for p in mix_pitches),
        "mixSupportedControlHits": sum(p["controlSupported"] for p in mix_pitches),
        "mixUnresolved": [
            f'{e["index"]}:{p["note"]}' for e in measured for p in e["mix"] if not p["supported"]
        ],
        "attacks": len(attacks), "completeAttacks": sum(e["complete"] for e in attacks),
        "supportedAttacks": sum(e["supported"] for e in attacks),
        "restSlots": len(rests), "quietRestSlots": sum(e["relativeToNotesDb"] <= -12 for e in rests),
        "tieSlots": sum(e["written"].startswith("~") for e in events),
        "firstExpectedSec": wanted,
        "firstAttackOffsetMs": round(1000 * (onset - wanted), 2) if onset is not None else None,
        "misses": [f'{e["index"]}:{p["note"]}' for e in measured for p in e["pitches"] if not p["hit"]],
        "unresolved": [
            f'{e["index"]}:{p["note"]}' for e in measured for p in e["pitches"]
            if not p["supported"]
        ],
    }
    save(folder / f"{song_id}.hook.json", {**summary, "sampleRate": rate, "events": events})
    return summary


def save(path, data):
    path.write_text(json.dumps(data, indent=2, allow_nan=False, ensure_ascii=False) + "\n")


def check(folder):
    batch = json.loads((folder / "results.json").read_text())
    landmarks = json.loads(LANDMARKS.read_text())
    if sorted(s["id"] for s in batch["cases"]) != sorted(landmarks):
        raise ValueError("The rendered catalog and landmark IDs differ. Regenerate the PCM.")
    cases = [inspect(folder, batch["sampleRate"], s, landmarks) for s in batch["cases"]]
    keys = ("pitchChecks", "pitchHits", "controlHits", "supportedPitches", "supportedControlHits",
            "mixPitchHits", "mixSupportedPitches", "mixSupportedControlHits",
            "attacks", "completeAttacks", "supportedAttacks", "restSlots", "quietRestSlots", "tieSlots")
    totals = {k: sum(s[k] for s in cases) for k in keys}
    offsets = [abs(s["firstAttackOffsetMs"]) for s in cases if s["firstAttackOffsetMs"] is not None]
    report = {
        "sampleRate": batch["sampleRate"], "voices": batch["voices"], "songs": len(cases),
        "allPitchesFound": sum(not s["misses"] for s in cases),
        "allPitchesSupported": sum(not s["unresolved"] for s in cases),
        "onsetsMeasured": len(offsets),
        "medianAbsoluteOnsetMs": float(np.median(offsets)) if offsets else None,
        "maxAbsoluteOnsetMs": max(offsets, default=None),
        **totals,
        "method": [
            "Independently peak-pick each marked time slot in the solo stem and full mix with a Hann window and interpolated FFT.",
            f"A hit requires a peak within {PITCH_TOLERANCE_CENTS} cents at least {MIN_PEAK_DB} dB relative to slot RMS and signal above {MIN_SIGNAL_DBFS} dBFS.",
            f"Test each pitch independently, then shift it {CONTROL_SHIFT} semitones up for the same test while keeping other chord tones fixed.",
            f"Report harmonic support separately. In addition to direct hits, accept two coprime harmonics among 2–6 within {PARTIAL_TOLERANCE_CENTS} cents of their expected frequencies. Exclude shared partials of written chord mates through harmonic 12.",
            "First attack uses two consecutive 5 ms RMS blocks within 24 dB of the median marked note level. Quiet rests are at least 12 dB below that median. Release tails can still ring over a written rest.",
        ],
        "limitations": [
            "In the mix, energy from other parts can cover a target or imitate it. Results indicate spectral evidence, not perceptual audibility, recognition or the timing between markers.",
            "Harmonics and sustained notes can account for peaks. Short bass slots, sample transients, weak fundamentals and bends can cause misses. Faint peaks down to -36 dB are diagnostic only.",
        ],
        "cases": cases,
    }
    save(folder / "hooks.json", report)
    print(folder, {k: v for k, v in report.items() if not isinstance(v, list)})
    for case in cases:
        if case["misses"]:
            print(case["id"], "direct misses", ", ".join(case["misses"]),
                  "unresolved", ", ".join(case["unresolved"]) or "none")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directories", type=Path, nargs="+")
    for directory in parser.parse_args().directories:
        check(directory)
