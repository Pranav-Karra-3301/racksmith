"""Package the local test results for review. See scripts/README.md."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent


def load(path):
    return json.loads(path.read_text())


def index(rows):
    by_id = {r["id"]: r for r in rows}
    if len(by_id) != len(rows):
        raise ValueError("Duplicate catalog result")
    return by_id


def require(condition, message):
    if not condition:
        raise ValueError(message)


def compare_review(review, file, data):
    require(hashlib.sha256(file.read_bytes()).hexdigest() == review["sha256"],
            "Original measurements differ from those used for prompt replay")
    old = load(file)
    def layout_keys(cases):
        return sorted((r["fixture"], r["skin"], r["width"], r["height"]) for r in cases)

    earlier = old["winamp"]["cases"]
    current = data["skins"]["layouts"]
    require(layout_keys(earlier) == layout_keys(current), "The review needs the same Winamp fixtures")
    require(all(isinstance(r.get(k), (int, float)) for r in current
                for k in ["bottomMarginPx", "firstBarPx"]),
            "Run the current skin check before comparing label positions")
    before = old["audio"]["repairs"]
    after = next(r["repairs"] for r in data["audio"]["rates"] if r["sampleRate"] == 48000)
    def repair_keys(groups):
        return sorted((g["amp"], r["clip"], r["hz"], r["target"]) for g in groups for r in g["rows"])

    require(repair_keys(before) == repair_keys(after), "The 48 kHz repair checks differ")
    replay = review["replay"]
    piano = [r for r in replay if r["piano"]]
    require(len(replay) == 36 and len(piano) == 9 and len({r["expected"] for r in replay}) == 9
            and all(r["title"] == r["expected"] for r in replay), "Incomplete prompt replay")
    old_songs = len({r["before"]["title"] for r in replay})
    new_songs = len({r["title"] for r in replay})

    def piano_ok(r):
        return r["instrument"] == "piano" and r["bpm"] == 87

    def pair(label, a, b, total):
        return [label, f"{a}/{total}", f"{b}/{total}"]

    rows = [
        ["Distinct results for nine requested songs", str(old_songs), str(new_songs)],
        pair("Piano and 87 BPM both honored", sum(piano_ok(r["before"]) for r in piano),
             sum(piano_ok(r) for r in piano), len(piano)),
        pair("Layouts with labels or values below the panel",
             sum(bool(r["current"]["labelOverflow"]) for r in earlier),
             sum(r["bottomMarginPx"] < -0.5 for r in current), len(current)),
        pair("Layouts with a zero-width first waveform bar",
             sum(r["current"]["firstWaveformBarWidthPx"] == 0 for r in earlier),
             sum(r["firstBarPx"] == 0 for r in current), len(current)),
        pair("Typed repairs reaching the requested change", sum(r["manual"] for r in before),
             sum(r["manual"] for r in after), len(repair_keys(after))),
    ]
    return {**review, "rows": rows, "source": old["context"], "minimumMarginPx":
            min(r["bottomMarginPx"] for r in current)}


def assemble(path, output):
    data = {name: load(path / (name + ".json")) for name in
            ("routes", "studio", "catalog", "audio", "skins", "listening")}
    data["sources"] = load(ROOT / "references.json")
    ids = set(data["sources"])
    summary = data["routes"]
    if "review" in summary:
        data["comparison"] = compare_review(summary.pop("review"), output / "racksmith-baseline.json", data)
    require(ids == set(index(summary["report"])) == set(index(data["catalog"]["songs"])),
            "Different song lists in studio, routes and reference sources")
    require(not summary["outbound"] and not data["catalog"]["modelRequests"],
            "Unexpected model request in local runs")
    require(data["audio"]["ok"] and data["skins"]["summary"]["passed"],
            "Audio or skin checks have outstanding failures")
    require(data["listening"]["decodedPreviews"] == 2*len(ids)
            and data["listening"]["externalRequests"] == 0, "Offline player check failed")
    data["capturedUTC"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    data["scope"] = ("Local Racksmith development build. Bundled Chromium. Browser requests served "
                     "from fixtures. Stubbed model providers and simulated microphone. No deployment, "
                     "live provider run, physical microphone test, or listener study.")
    require(data["studio"]["passed"] and all(data["studio"]["passed"]),
            "Incomplete studio check")
    require(data["catalog"]["requests"] == 4*len(ids)
            and all([p["mode"] for p in x["performances"]] == ["written", "piano87", "hook", "solo"]
                    for x in data["catalog"]["songs"]),
            "Missing catalog playback")
    data["renderers"] = {}
    for mode in ("sampled", "synth"):
        folder = path / mode
        batch = {key: load(folder / (key + ".json")) for key in ("results", "hooks", "alignment")}
        for group in batch.values():
            require(set(index(group["cases"])) == ids, f"Missing {mode} cases")
        renders = batch["results"]
        require(len({s["hash"] for s in renders["cases"]}) == len(ids), "Repeated opening")
        require(renders["sampleRate"] == batch["hooks"]["sampleRate"], "Mismatched sample rates")
        require(renders["voices"] == batch["hooks"]["voices"] == batch["alignment"]["renderer"]
                == ("sampled" if mode == "sampled" else "procedural"),
                "Mismatched playback engines")
        require(len(ids) == batch["alignment"]["candidates"], "Incomplete reference comparison")
        data["renderers"][mode] = batch
    for mode in data["renderers"].values():
        rows = index(mode["results"]["cases"])
        for request in summary["report"]:
            ident = request["id"]
            require(request["bars"] == rows[ident]["bars"] and
                    request["passages"] == len(rows[ident]["sections"]),
                    f"Render and route checks differ for {ident}")
    data["listening"]["loudness"] = load(path / "sampled" / "loudness.json")
    require(set(index(data["listening"]["loudness"]["cases"])) == ids, "Missing level data")
    if (path / "pulse.json").exists():
        data["pulse"] = load(path / "pulse.json")
        require(set(index(data["pulse"]["cases"])) == ids, "Missing pulse cases")
    if (path / "tests.log").exists():
        log = re.sub(r"\x1b\[[0-9;]*m", "", (path / "tests.log").read_text())
        m = re.search(r"Test Files\s+(\d+) passed \(\1\)\s+Tests\s+(\d+) passed \(\2\)", log)
        require(m, "Expected a complete passing Vitest log")
        data["unitTests"] = {"suites": int(m[1]), "passed": int(m[2])}

    output.mkdir(parents=True, exist_ok=True)
    data["artifacts"] = {}
    for filename in ("songbook.html", "skin-checks.html"):
        file = output / filename
        if file.is_file():
            data["artifacts"][filename] = {"bytes": file.stat().st_size,
                                           "sha256": hashlib.sha256(file.read_bytes()).hexdigest()}
    reports = output / "racksmith-verification.json"

    compact = {
        "comparison": data.get("comparison", {}).get("rows"),
        "studio": len(data["studio"]["passed"]), "browser": data["catalog"]["requests"],
        "repairs": sum(x["manual"]+x["structured"] for r in data["audio"]["rates"]
                       for x in r["repairs"]),
        "rates": [r["sampleRate"] for r in data["audio"]["rates"]],
        "skins": data["skins"]["summary"], "units": data.get("unitTests"),
        "skipped": data["skins"]["skipped"],
        "level": data["listening"]["loudness"]["target"],
        "gallery": "skin-checks.html" in data["artifacts"],
        "routes": {k:v for k,v in summary.items() if k not in ["report", "method"]},
        "repeats": sum(len(r["consecutiveFourBarRepeatsAt"]) for r in summary["report"]),
        "voices": {}, "songs": [],
    }
    renders = index(data["renderers"]["sampled"]["results"]["cases"])
    rows = {}
    for mode, batch in data["renderers"].items():
        hooks = batch["hooks"]
        compact["voices"][mode] = {key:hooks[key] for key in
            ("pitchChecks", "pitchHits", "supportedPitches", "supportedControlHits",
             "mixPitchHits", "mixSupportedPitches", "mixSupportedControlHits",
             "restSlots", "quietRestSlots", "maxAbsoluteOnsetMs", "sampleRate")}
        compact["voices"][mode]["alignment"] = batch["alignment"]["summary"]
        by_id = index(hooks["cases"])
        for row in batch["alignment"]["cases"]:
            k = row["id"]
            h = by_id[k]
            rows.setdefault(k, {})[mode] = {
                "opening": row["opening"]["rank"], "full": row["full"]["rank"],
                "pitches": h["pitchChecks"], "direct": h["pitchHits"],
                "supported": h["supportedPitches"], "missing": h["unresolved"],
                "mix": h["mixSupportedPitches"], "mixMissing": h["mixUnresolved"],
            }
    for k, render in renders.items():
        compact["songs"].append({
            **{field:render[field] for field in ("title", "artist", "id", "hook", "bpm", "bars")},
            "sources": data["sources"][k], **rows[k],
        })
    template = (ROOT / "verification.html").read_text()
    html = template.replace("__DATA__", json.dumps(compact, ensure_ascii=False,
                                                   separators=(",", ":")).replace("</", "<\\/"))
    reports.write_text(json.dumps(data, indent=2, ensure_ascii=False, allow_nan=False) + "\n")
    (output / "verification.html").write_text(html)
    print(reports, len(ids), "songs", compact["repairs"], "repairs")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("checks", type=Path)
    cli.add_argument("output", type=Path)
    args = cli.parse_args()
    assemble(args.checks, args.output)
