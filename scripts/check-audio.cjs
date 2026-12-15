// node scripts/check-audio.cjs /tmp/racksmith-audio.json
// Needs Playwright's bundled Chromium. PLAYWRIGHT_MODULE may point at an external install.
// Omit the path to write JSON to stdout. Failed probes leave the report and set exit code 1.
const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const esbuild = createRequire(require.resolve("vite"))("esbuild");

// Bundle the current source in memory. No dev server, browser navigation or network.
async function bundleAudio() {
  const result = await esbuild.build({
    bundle: true,
    format: "iife",
    platform: "browser",
    write: false,
    define: { "import.meta.url": '"about:blank"' },
    stdin: {
      resolveDir: path.resolve(__dirname, ".."),
      sourcefile: "check-audio.ts",
      loader: "ts",
      contents: `
        import { createParser, mergeStatements } from "@openuidev/lang-core";
        import { DspEngine } from "./src/audio/dspEngine";
        import { compileRackGraph, evaluateStageTransferCurveDb } from "./src/audio/graphCompiler";
        import { DEMO_CLIPS } from "./src/audio/demoCatalog";
        import { analyzeAudioBufferFaults } from "./src/audio/faultAnalyzer";
        import { getRackLibrarySpec } from "./src/lib/rack-schema";
        import { buildFaultPinPatch, CLEAN_SCRATCH_PROGRAM, resolveDemoOpenUIResponse } from "./src/lib/rack-presets";
        globalThis.audioCheck = {
          parser: createParser(getRackLibrarySpec().schema, "Rack"),
          mergeStatements, DspEngine, compileRackGraph, evaluateStageTransferCurveDb,
          DEMO_CLIPS, analyzeAudioBufferFaults, buildFaultPinPatch, CLEAN_SCRATCH_PROGRAM,
          resolveDemoOpenUIResponse
        };
      `,
    },
  });
  return result.outputFiles[0].text;
}

async function checkRate(sampleRate) {
  const {
    DspEngine,
    evaluateStageTransferCurveDb,
    parser,
    compileRackGraph,
    mergeStatements,
    DEMO_CLIPS,
    analyzeAudioBufferFaults,
    buildFaultPinPatch,
    CLEAN_SCRATCH_PROGRAM: clean,
    resolveDemoOpenUIResponse,
  } = globalThis.audioCheck;
  const round = (x) => Number(x.toFixed(4));
  const db = (ratio) => 20 * Math.log10(Math.max(1e-8, ratio));
  const stage = (stageType, params, bypassed = false) => ({
    id: stageType,
    stageType,
    params,
    bypassed,
    unsupported: false,
  });
  const rack = (...stages) => ({
    stages,
    topologySignature: stages.map((s) => s.id).join(">"),
    source: null,
    eqHandles: [],
  });
  function tone(hz, peak, channels = 2, seconds = 1) {
    const buffer = new AudioBuffer({
      numberOfChannels: channels,
      length: sampleRate * seconds,
      sampleRate,
    });
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++)
      samples[i] = peak * Math.sin((2 * Math.PI * hz * i) / sampleRate);
    if (channels === 2) buffer.copyToChannel(samples, 1);
    return buffer;
  }
  async function render(graph, input) {
    const context = new OfflineAudioContext(2, input.length, sampleRate);
    const engine = new DspEngine(() => context);
    engine.syncGraph(graph);
    // Tap the actual graph before the output limiter and monitor volume.
    const chain = engine.activeChain;
    chain.output.disconnect();
    chain.output.connect(context.destination);
    const src = context.createBufferSource();
    src.buffer = input;
    src.connect(chain.input);
    src.start();
    try {
      return await context.startRendering();
    } finally {
      chain.dispose();
    }
  }
  function rms(samples) {
    let power = 0;
    for (let i = samples.length / 2; i < samples.length; i++) power += samples[i] ** 2;
    return Math.sqrt((2 * power) / samples.length);
  }
  const pan = { stereo: 100, depth: 80, rate: 4, mix: 100 };
  const stages = [];
  for (const [stageType, params, freq, ch] of [
    ["highpass", { freq: 145 }, 145, 2],
    ["highpass", { freq: 145 }, 60, 2],
    ["lowpass", { freq: 8000 }, 8000, 2],
    ["saturator", { drive: 100, tone: 1800, mix: 0 }, 8000, 2],
    ["lofi", { drive: 100, tone: 1800, mix: 0, crackle: 0 }, 8000, 2],
    ["gain", { gain: -10 }, 440, 2],
    ["tremolo", pan, 440, 1],
    ["tremolo", pan, 440, 2],
  ]) {
    const spec = stage(stageType, params);
    const visual = evaluateStageTransferCurveDb(freq, spec, sampleRate);
    const input = tone(freq, 0.05, ch);
    const output = await render(rack(spec), input);
    const ref = rms(input.getChannelData(0));
    const measured = [0, 1].map((c) => db(rms(output.getChannelData(c)) / ref));
    const maxErrorDb = Math.max(...measured.map((x) => Math.abs(visual - x)));
    const ok =
      maxErrorDb < 0.01 &&
      (stageType !== "tremolo" || measured.every((x) => Math.abs(x + 3.171) < 0.01));
    stages.push({
      stageType,
      params,
      freq,
      ch,
      visual: round(visual),
      measured: measured.map(round),
      maxErrorDb: round(maxErrorDb),
      ok,
    });
  }

  function compile(program) {
    const parsed = parser.parse(program);
    const { incomplete, errors, unresolved } = parsed.meta;
    if (!parsed.root || incomplete || errors.length || unresolved.length) {
      throw Error("Invalid probe rack " + JSON.stringify(parsed.meta));
    }
    return compileRackGraph(parsed, parsed.stateDeclarations);
  }
  const cleanGraph = compile(clean);
  const targets = DEMO_CLIPS.flatMap((clip) =>
    analyzeAudioBufferFaults(null, clip).map((pin) => {
      const response = resolveDemoOpenUIResponse({
        currentProgram: clean,
        prompt: pin.patchPrompt,
        mode: "edit",
      });
      const text = response.code
        ? compile(response.isEdit ? mergeStatements(clean, response.code) : response.code)
        : cleanGraph;
      const direct = compile(mergeStatements(clean, buildFaultPinPatch(clean, pin)));
      return { clip: clip.id, hz: pin.hz, target: pin.fixDeltaDb, text, direct };
    }),
  );
  // The final second contains an integer number of cycles. Project onto the
  // input frequency to exclude added overtones and suppress startup effects.
  async function fundamental(graph, input, hz) {
    const output = await render(graph, input);
    const samples = output.getChannelData(0);
    const omega = (2 * Math.PI * hz) / sampleRate;
    let re = 0,
      im = 0;
    for (let i = 0; i < sampleRate; i++) {
      re += samples[sampleRate + i] * Math.cos(omega * i);
      im += samples[sampleRate + i] * Math.sin(omega * i);
    }
    return (2 * Math.hypot(re, im)) / sampleRate;
  }
  const repairs = [];
  for (const amp of [0.02, 0.2]) {
    const rows = [];
    for (const { clip, hz, target, text, direct } of targets) {
      const input = tone(hz, amp, 2, 2);
      const ref = await fundamental(cleanGraph, input, hz);
      const textDb = db((await fundamental(text, input, hz)) / ref);
      const directDb = db((await fundamental(direct, input, hz)) / ref);
      const reached = (level) => (target < 0 ? level <= target : level >= target);
      rows.push({
        clip,
        hz,
        target,
        text: round(textDb),
        direct: round(directDb),
        directMarginDb: Number((Math.sign(target) * (directDb - target)).toFixed(8)),
        textOK: reached(textDb),
        directOK: reached(directDb),
        textStages: text.stages.map((s) => s.stageType),
        directStages: direct.stages.map((s) => s.stageType),
      });
    }
    repairs.push({
      amp,
      manual: rows.filter((r) => r.textOK).length,
      structured: rows.filter((r) => r.directOK).length,
      rows,
    });
  }
  // Use the public export and comparison paths. The live monitor is muted
  // downstream of the meters so these probes never play sound at the device.
  const live = new AudioContext({ sampleRate });
  const engine = new DspEngine(() => live);
  async function wav(includeTail = false) {
    const blob = await engine.exportProcessedWav({ includeTail });
    const view = new DataView(await blob.arrayBuffer());
    const channels = view.getUint16(22, true);
    const frames = view.getUint32(40, true) / (channels * 2);
    if (
      view.getUint32(0) !== 0x52494646 ||
      view.getUint32(8) !== 0x57415645 ||
      view.getUint16(20, true) !== 1 ||
      view.getUint16(34, true) !== 16 ||
      view.getUint32(24, true) !== sampleRate ||
      frames * channels * 2 + 44 !== view.byteLength
    )
      throw Error("Invalid PCM16 WAV");
    return { channels, frames, pcm: new Int16Array(view.buffer, 44) };
  }
  function tailLevels({ channels, frames, pcm }) {
    const peaks = Array(channels).fill(0);
    for (let i = sampleRate * channels; i < pcm.length; i++) {
      peaks[i % channels] = Math.max(peaks[i % channels], Math.abs(pcm[i]));
    }
    return { channels, frames, peaks };
  }
  async function rawMatches(buffer) {
    engine.setBypass(true);
    const { channels, frames, pcm } = await wav(true);
    engine.setBypass(false);
    if (channels !== buffer.numberOfChannels || frames !== buffer.length) return false;
    const input = Array.from({ length: channels }, (_, c) => buffer.getChannelData(c));
    return pcm.every((v, i) => {
      const x = input[i % channels][Math.floor(i / channels)];
      return Math.abs(v / 32768 - x) < 2 / 32768;
    });
  }
  async function checkExports() {
    const mono = tone(0, 0, 1);
    mono.getChannelData(0)[Math.round(sampleRate * 0.9)] = 0.5;
    const delay = stage("delay", { time: 250, feedback: 0, mix: 100, damp: 12000 });
    engine.syncGraph(rack(delay, stage("tremolo", pan)));
    engine.shell.masterGain.gain.value = 0;
    engine.restoreAudioBuffer(mono);
    const trimmed = await wav();
    const tail = tailLevels(await wav(true));
    const rawMono = await rawMatches(mono);
    engine.syncGraph(rack({ ...delay, bypassed: true }));
    const bypass = await wav(true);
    const stereo = tone(0, 0, 2);
    stereo.getChannelData(0)[Math.round(sampleRate * 0.91)] = 0.5;
    stereo.getChannelData(1)[Math.round(sampleRate * 0.94)] = -0.4;
    engine.restoreAudioBuffer(stereo);
    engine.syncGraph(rack(stage("reverb", { decay: 0.8, predelay: 75, mix: 75 })));
    const reverb = tailLevels(await wav(true));
    const rawStereo = await rawMatches(stereo);
    const audible = (x) => x.channels === 2 && x.peaks.every((peak) => peak > 2);
    const ok =
      rawMono &&
      rawStereo &&
      trimmed.frames === sampleRate &&
      trimmed.channels === 2 &&
      bypass.frames === sampleRate &&
      bypass.channels === 1 &&
      audible(tail) &&
      tail.frames >= 1.25 * sampleRate &&
      tail.peaks[0] !== tail.peaks[1] &&
      audible(reverb) &&
      reverb.frames > 1.8 * sampleRate;
    return {
      rawMono,
      rawStereo,
      trimmed: { frames: trimmed.frames, channels: trimmed.channels },
      bypass: { frames: bypass.frames, channels: bypass.channels },
      monoDelayPan: tail,
      stereoReverb: reverb,
      ok,
    };
  }

  async function waitFor(predicate) {
    const start = performance.now();
    while (!predicate()) {
      if (performance.now() - start > 4000) throw Error("Timed out waiting for playback");
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }
  async function delta() {
    const until = live.currentTime + 0.35;
    await waitFor(() => live.currentTime >= until);
    const reading = engine.getPinLevels(440);
    if (!reading) throw Error("No 440 Hz signal at the input meter");
    return round(reading.afterDb - reading.beforeDb);
  }
  async function checkComparison() {
    const input = tone(440, 0.05);
    // Opposite polarities expose an accidental mono sum in the meters or match.
    const right = input.getChannelData(1);
    for (let i = 0; i < right.length; i++) right[i] *= -1;
    engine.syncGraph(rack(stage("gain", { gain: -6 })));
    engine.restoreAudioBuffer(input);
    const before = await wav();
    const idleNull = engine.getPinLevels(440) === null;
    await engine.play();
    const wetDb = await delta();
    const otherFrequencyNull = engine.getPinLevels(1600) === null;
    await engine.compareWithout("gain");
    const comparison = engine.getComparison();
    const trimDb = comparison?.trimDb == null ? null : round(comparison.trimDb);
    const matchedDb = await delta();
    const during = await wav();
    const exportUnchanged =
      before.pcm.length === during.pcm.length && before.pcm.every((v, i) => v === during.pcm[i]);
    engine.setBypass(true);
    const rawDb = await delta();
    const cleared = engine.getComparison() === null;
    engine.setLooping(false);
    engine.seek(0.94);
    await waitFor(() => !engine.getIsPlaying());
    const ended = engine.getCurrentTime() === 1 && engine.getPinLevels(440) === null;
    await engine.play();
    const replayed = engine.getIsPlaying() && engine.getCurrentTime() < 0.1;
    engine.pause();
    const ok =
      idleNull &&
      otherFrequencyNull &&
      !comparison?.measuring &&
      trimDb !== null &&
      [wetDb, matchedDb, trimDb].every((d) => Math.abs(d + 6) < 0.1) &&
      Math.abs(rawDb) < 0.1 &&
      cleared &&
      exportUnchanged &&
      ended &&
      replayed;
    return {
      idleNull,
      otherFrequencyNull,
      wetDb,
      trimDb,
      matchedDb,
      rawDb,
      cleared,
      exportUnchanged,
      ended,
      replayed,
      ok,
    };
  }
  try {
    const exports = await checkExports();
    const comparison = await checkComparison();
    return { sampleRate, stages, repairs, exports, comparison };
  } finally {
    engine.dispose();
  }
}

async function main() {
  const code = await bundleAudio();
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ offline: true, serviceWorkers: "block" });
    await context.route("**/*", (route) => route.abort());
    const page = await context.newPage();
    await page.addScriptTag({ content: code });
    const rates = [];
    for (const rate of [44100, 48000]) {
      const result = await Promise.race([
        page.evaluate(checkRate, rate),
        new Promise((_, reject) => {
          setTimeout(
            () => reject(Error("Audio checks timed out at " + rate + " Hz")),
            90000,
          ).unref();
        }),
      ]);
      result.ok =
        result.exports.ok &&
        result.comparison.ok &&
        result.stages.every((s) => s.ok) &&
        result.repairs.every((a) => a.rows.length === 23 && a.structured === 23 && a.manual === 23);
      rates.push(result);
      console.error(
        rate,
        "stage errors (dB)",
        result.stages.map((s) => s.maxErrorDb),
        "repairs",
        result.repairs.map(({ amp, manual, structured }) => ({ amp, manual, structured })),
        "export",
        result.exports.ok,
        "A/B",
        result.comparison.ok,
      );
    }
    const report = {
      ok: rates.every((r) => r.ok),
      chromium: browser.version(),
      stageMethod:
        "Peak 0.05 sine, 1 s. Last 0.5 s per-channel RMS vs input, before the limiter. Units are dB. Tremolo checks both channels at full pan over complete LFO cycles.",
      repairMethod:
        "2 s stereo sine. Final-second left fundamental relative to clean rack. Manual text fallback and direct pin calls. Reaching or exceeding the signed target counts, including excessive cuts. A positive directMarginDb indicates extra gain or attenuation in the requested direction. Pass/fail uses unrounded measurements.",
      exportMethod:
        "One-second impulses through delay and autopan (mono) or reverb (stereo). Peaks are absolute 16-bit sample values after the first second. Raw checks every channel and frame within two PCM units.",
      comparisonMethod:
        "Opposite-phase 440 Hz stereo input through a -6 dB gain. Compare the live meters before, during and after a matched bypass and check for identical WAV exports during preview.",
      rates,
    };
    const json = JSON.stringify(report, null, 2) + "\n";
    if (process.argv[2]) fs.writeFileSync(process.argv[2], json);
    else process.stdout.write(json);
    if (!report.ok) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
