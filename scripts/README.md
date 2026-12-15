# Verifying Racksmith

Run from the repository root. Use a fresh output directory for each batch. Nothing below calls a model or connects to a live microphone. The browser checks use Playwright's bundled Chromium and intercept the requests locally.

## Core checks

```sh
mkdir -p output/checks
pnpm lint
pnpm typecheck
pnpm exec vitest run --maxWorkers=2 --minWorkers=1 > output/checks/tests.log
pnpm build
bun scripts/update-readme.ts --check
bun scripts/check-routes.ts output/checks/routes.json
```

The route check submits eight prompts per song. It tries the title alone, a recreation, a cover, piano at 87 BPM, the most recognizable part, fewer repeats, solo piano and a combined request for the most recognizable parts by title and artist on piano at 87 BPM with no percussion. It runs the handler without keys and again with stub keys. Any outbound call fails. It checks the title, tempo, voices, drums and score against the local catalog, then compares every named passage with its picker result.

The repeat detector compares adjacent four-bar windows of written lead, bass, harmony and explicit drum patterns. It ignores generated percussion. A repeating bass figure can be the point of a song. A clean result does not guarantee that the longer arrangement will feel varied.

To compare this checkout with the original review, pass `output/racksmith-baseline.json` as the second argument to the route script. It replays the original 36 prompts through the local classifier and fallback from the starter rack. For this comparison, include both Museum fixtures in the skin check. The report verifies the baseline file hash and matches layouts by skin, rack and viewport, and repair checks by clip, input level, frequency and target. Use `node scripts/check-verification.cjs output --compare` to require the comparison table.

## Playback and visuals

The optional checks use an existing Playwright installation. Set `PLAYWRIGHT_MODULE` to the absolute path of the Playwright package if it is installed elsewhere. Set `PLAYWRIGHT_BROWSERS_PATH` if using an isolated Chromium install. The default build location is `dist`. To test another build set `RACKSMITH_DIST`.

```sh
node scripts/check-studio.cjs output/checks/studio.json
node scripts/check-audio.cjs output/checks/audio.json
node scripts/check-skins.cjs output/checks/skins.json --gallery
node scripts/check-skins.cjs output/checks/songbook.json --songbook
```

- The studio check exercises source changes, prompt edits, the songbook, mixer, references, loop and undo, local shares, private recordings, cancellation, recorder failure and WAV downloads.
- The audio check compares analytical curves and measured Web Audio levels at 44.1 and 48 kHz. It exercises fault repairs at two input levels, temporary effect comparisons, input channel handling, tails and raw export.
- The `--songbook` check exercises Processed and Raw Input, verifies each skin’s colors and action contrast, switches from a full arrangement to the hook and checks all three tabs at desktop, tablet and phone sizes.
- The skin check uses the seven bundled files. To include the two additional Museum fixtures, set `RACKSMITH_MUSEUM_DIR` to a folder containing [Fuuh](https://r2.webampskins.org/skins/f1dbdeec6110d8021c8b8ec47c00c3cb.wsz) and [Ubuntu green](https://r2.webampskins.org/skins/2b1adc679f78a9c7749df7062d14552c.wsz) saved as their respective IDs with the `.wsz` extension. Missing optional coverage is reported as skipped. The `--gallery` flag builds and tests an offline comparison in `output/skin-checks.html`. Adding `--update-previews` writes the twelve picker images after a successful check.

## Render every song

Bun renders the two channels, validates the prompts, checks opening energy and unique hashes, and optionally saves mono PCM and an isolated hook. The following commands need about 1.3 GB of scratch space for both engines. The pitch test uses Python 3 and NumPy. The sampled pass and listening room use FFmpeg with MP3 support.

```sh
RACKSMITH_SAVE_PCM=1 bun scripts/check-songs.ts output/checks/synth 48000
python3 scripts/check-hooks.py output/checks/synth
```

For a sampled pass, set `RACKSMITH_FLUID_DIR` to a local FluidR3_GM folder with the MP3 roots used by [sampleBank](../src/audio/sampleBank.ts), for example `acoustic_grand_piano-mp3/C2.mp3`. The 14 drum one-shots are in `public/samples/drums`. The script checks each required instrument before running and never fetches samples over the network.

```sh
RACKSMITH_SAVE_PCM=1 bun scripts/check-songs.ts output/checks/sampled 44100 "$RACKSMITH_FLUID_DIR"
python3 scripts/check-hooks.py output/checks/sampled
RACKSMITH_CATALOG_JSON=output/checks/sampled/results.json node scripts/check-studio.cjs output/checks/catalog.json
python3 scripts/build-listening.py output/checks/sampled output/checks/synth output/songbook.html
node scripts/check-listening.cjs output/checks/listening.json
```

Export `RACKSMITH_FLUID_DIR` for the browser pass too if you want Chromium to load those local sample fixtures. This pass plays four takes of every title in Chromium. It tries the written arrangement, piano at 87 BPM, the recognizable passage and solo piano. It inspects the playback buffers for a single start at zero, stereo channels and opening energy, and checks the selected song, passage, tempo, instruments and percussion. The renderer can upgrade a voice mid-take.

## Interpret the measurements

1. **Written hook.** [hook-checks.json](hook-checks.json) records expected pitches, articulations, rests and slot numbers separately from the score strings. A chord can contribute multiple pitches at one attack. A bend like `F#6>Eb6` starts on F-sharp. The separate marker `~Eb6` measures the E-flat landing during the hold. The TypeScript tests compare these events with both original and 87 BPM piano scores.
2. **Rendered hook.** [check-hooks.py](check-hooks.py) searches both the isolated part and the complete mix for each written pitch, adjusted for the tuning in [references.json](references.json). It reports direct peaks separately from pitches supported by at least two coprime harmonics. The shifted control checks a frequency six semitones away. Other voices can mask a pitch or hit the control frequency. Short muted strokes and ringing samples are difficult to measure. Use these results to investigate timing, balance and synthesis errors against the written music.
3. **Reference comparison.** With your own local reference excerpts named by catalog ID, run `python3 scripts/check-alignment.py path/to/excerpts output/checks/sampled output/checks/synth`. The script compares seven-second windows by pitch classes in three frequency ranges, using no title, key or tempo metadata. It reports where the matching recording ranks among all the supplied candidates. Opening and full-arrangement ranks answer different questions. Rankings depend on the selected excerpt. A recording preview can contain an entirely different section from the chosen opening. The same reference pool guided some edits, so these are development diagnostics.
4. **Listening.** Open [the listening room](../output/songbook.html) locally. Try the blind test before looking at the catalog. Enter a guess from the seven-second opening, reveal the title, then score resemblance and the first unwanted repeat separately. The reference links are optional and need an internet connection. The player exports a local JSON file of self-reported ratings. Automated checks use a disposable test response.

The player contains level-matched mono MP3 previews of Racksmith's own arrangements before any rack effects. Test stereo output and the actual effects in the app. The source recordings, extracted feature arrays and sample library are excluded from the listening room.

## Review the results

The individual checks and listening room work without comparison audio. To generate the full report, supply a local excerpt for **every** catalog ID in [references.json](references.json). Use filenames like `billie-jean.m4a` with the matching ID and a supported extension (`.wav`, `.mp3`, `.flac` or `.m4a`). The comparison reads up to 30 seconds of each file locally. No reference recordings are bundled.

```sh
python3 scripts/check-alignment.py path/to/excerpts output/checks/sampled output/checks/synth
python3 scripts/build-verification.py output/checks output
node scripts/check-verification.cjs output
```

Open `output/verification.html` to sort by match rank or missed pitches, inspect a song and jump to either rendering. `output/racksmith-verification.json` contains the full measurements. The test log and optional pulse diagnostics are included when present. Keep `output/checks` local. Its PCM files and intermediate measurements are only needed to reproduce the checks.
