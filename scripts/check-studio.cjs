// Build the app first. Run with node scripts/check-studio.cjs [result.json].
// Bundled Playwright Chromium only. The API, permission and recorder failures are local fixtures.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { inflateRawSync } = require("node:zlib");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = path.resolve(process.env.RACKSMITH_DIST || "dist"),
  origin = "http://127.0.0.1:41173";
const passed = [],
  failures = [];
const catalogFile = process.env.RACKSMITH_CATALOG_JSON;
const soundfonts = process.env.RACKSMITH_FLUID_DIR;
const requestedSamples = new Set();
const apiCalls = [];
function done(name) {
  passed.push(name);
  console.log("PASS", name);
}
function readShare(url) {
  const [prefix, length, , data] = new URL(url).hash.split(".");
  assert.equal(prefix, "#rack=v2");
  const bytes = inflateRawSync(Buffer.from(data, "base64url"));
  assert.equal(bytes.length, Number(length));
  const { p, s, t, k } = JSON.parse(bytes);
  const args = /Groove\((.+)\)/.exec(p)?.[1];
  const [
    title,
    bpm,
    instrument,
    drums,
    melody,
    bass,
    chords,
    swing,
    meter,
    harmony,
    bassStyle,
    pattern,
    performance,
    variation,
    leadSteps,
    bassSteps,
    bassVoice,
    leadDb,
    bassDb,
    harmonyDb,
    drumsDb,
  ] = args ? JSON.parse("[" + args + "]") : [];
  return {
    url,
    p,
    s,
    t,
    k,
    title,
    bpm,
    instrument,
    drums,
    melody,
    bass,
    chords,
    swing,
    meter,
    harmony,
    bassStyle,
    pattern,
    performance,
    variation,
    leadSteps,
    bassSteps,
    bassVoice,
    leadDb,
    bassDb,
    harmonyDb,
    drumsDb,
  };
}
function sine(seconds = 1, hz = 220) {
  const rate = 16000,
    size = Math.round(rate * seconds);
  const b = Buffer.alloc(44 + size * 2);
  b.write("RIFF");
  b.writeUInt32LE(b.length - 8, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(size * 2, 40);
  for (let i = 0; i < size; i++) {
    const phase = (i / rate) % 0.5;
    b.writeInt16LE(
      Math.round(
        8800 *
          Math.sin((2 * Math.PI * hz * i) / rate) *
          Math.min(1, phase * 80, Math.max(0, (0.44 - phase) * 35)),
      ),
      44 + i * 2,
    );
  }
  return b;
}
const midi = Buffer.from([
  77, 84, 104, 100, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, 77, 84, 114, 107, 0, 0, 0, 12, 0, 144, 60, 85,
  96, 128, 60, 0, 0, 255, 47, 0,
]);
const songbook = "Songbook and reference importer";
async function test(page) {
  const btn = (name) => page.getByRole("button", { name, exact: typeof name === "string" });
  const prompt = page.getByLabel("Describe a song, sound or edit");
  const loop = page.getByRole("checkbox", { name: "Loop", exact: true });
  const tails = page.getByRole("checkbox", { name: "WAV tails" });
  const text = (pattern) => page.getByText(pattern, { exact: typeof pattern === "string" }).first();
  const file = page.locator("input[type=file]").first();
  const wav = btn(/^WAV$/i),
    play = btn(/^Play( demo)?$/i),
    pause = btn(/^Pause$/i),
    share = btn("Share");
  const settled = async () => {
    await page.waitForFunction(
      () =>
        document.querySelector('[aria-label="Share"]:enabled') &&
        !!document.querySelector("[data-rack-module]"),
    );
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
  };
  const select = async (name) => {
    await btn(name).first().click();
    await settled();
  };
  const ask = async (str) => {
    await prompt.fill(str);
    await prompt.press("Enter");
    await settled();
  };
  const snapshot = async () => {
    await settled();
    await share.click();
    await page.waitForFunction(() => location.hash.startsWith("#rack=v2."));
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    return readShare(page.url());
  };
  const visit = async (url = origin) => {
    await page.goto("about:blank");
    await page.goto(url);
    await page.locator("[data-rack-module]").first().waitFor();
    await settled();
  };
  const stop = async () => {
    if (await pause.isVisible()) await pause.click();
  };
  const undo = async () => select("Undo last rack change");
  const getWav = async () => {
    const downloading = page.waitForEvent("download");
    await wav.click();
    const dl = await downloading;
    const bytes = fs.readFileSync(await dl.path());
    assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
    assert.equal(bytes.readUInt32LE(40) + 44, bytes.length);
    const channels = bytes.readUInt16LE(22),
      rate = bytes.readUInt32LE(24);
    return {
      name: dl.suggestedFilename(),
      channels,
      rate,
      seconds: (bytes.length - 44) / (channels * rate * 2),
    };
  };
  page.setDefaultTimeout(12500);
  if (catalogFile) {
    const { cases } = JSON.parse(fs.readFileSync(catalogFile, "utf8"));
    const songs = [];
    await visit();
    for (const { id, title, bpm, seconds, sections, barSec, meter } of cases) {
      const performances = [];
      for (const [mode, request] of [
        ["written", title],
        ["piano87", title + " played on piano at 87 BPM"],
        ["hook", "Play the most recognizable parts of " + title],
        ["solo", title + " solo piano"],
      ]) {
        const piano = mode === "piano87";
        await page.evaluate(() => {
          window.testStarts = [];
        });
        await ask(request);
        await pause.waitFor();
        const take = await snapshot();
        assert.equal(take.title, title, request);
        assert.equal(take.bpm, piano ? 87 : bpm, request);
        if (piano || mode === "solo") {
          assert.equal(take.instrument, "piano", request);
          assert.equal(take.bassVoice, "piano", request);
          assert.equal(take.harmony, "piano", request);
        }
        if (mode === "solo") {
          assert.equal(take.drums, "none", request);
        }
        assert.equal(take.t.loop, false, request);
        const scrub = page.getByRole("slider", { name: "Audio playhead scrubber" });
        const duration = Number(await scrub.getAttribute("aria-valuemax"));
        const beats = meter === "6/8" ? 2 : meter === "3/4" ? 3 : 4;
        const pianoBars = Math.min(
          Math.floor(87 / beats),
          sections.reduce((n, p) => n + p.bars, 0),
        );
        const expected = piano
          ? (pianoBars * beats * 60) / 87
          : mode === "hook"
            ? sections[0].bars * barSec
            : seconds;
        assert.ok(
          Math.abs(duration - expected) < 0.015,
          request + " expected " + expected + " got " + duration,
        );
        const played = await page.evaluate(() => window.testStarts);
        const current = played.find(
          (r) => r.offset === 0 && Math.abs(r.duration - duration) < 0.015,
        );
        assert.ok(
          current && current.stereo && current.initialDb > -55,
          request + " missing or silent " + JSON.stringify(played),
        );
        assert.ok(
          played.filter((r) => r.offset === 0).length === 1,
          request + " restarted " + JSON.stringify(played),
        );
        performances.push({
          mode,
          request,
          drums: take.drums,
          tempo: take.bpm,
          instrument: take.instrument,
          seconds: duration,
          openingDb: current.initialDb,
        });
      }
      songs.push({ id, performances });
      done(title + " written, 87 BPM piano, hook and solo piano");
    }
    await stop();
    assert.deepEqual(apiCalls, []);
    if (soundfonts) assert.ok(requestedSamples.size > 0);
    return {
      songs,
      requests: songs.reduce((n, x) => n + x.performances.length, 0),
      modelRequests: apiCalls.length,
      sampleFiles: requestedSamples.size,
    };
  }
  await visit();
  await play.click();
  await pause.waitFor();
  await select(/^Billie Jean/i);
  assert.equal((await snapshot()).t.raw, false);
  await btn(/^Hotel California/i)
    .first()
    .click();
  await settled();
  await page.keyboard.press("Meta+z");
  await settled();
  assert.equal((await snapshot()).title, "Billie Jean");
  await undo();
  assert.equal((await snapshot()).t.raw, false);
  done("Switching during demo clears temporary raw playback and keyboard undo works on a button");
  await visit();
  await play.click();
  await pause.waitFor();
  assert.ok(await btn(/^Raw/i).first().isVisible());
  await pause.click();
  await btn(/^Raw/i).first().click();
  done("First play starts raw and can return to the rack");
  await btn(songbook).click();
  await page.getByRole("dialog").waitFor();
  await page.getByRole("tab", { name: "Catalog" }).focus();
  await page.keyboard.press("Space");
  assert.ok(await play.isVisible());
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
    songbook,
  );
  done("Songbook takes Space and returns focus");
  await select(/^Billie Jean/i);
  const billie = await snapshot();
  assert.equal(billie.title, "Billie Jean");
  assert.equal(billie.t.clip, "billie-jean");
  assert.equal(billie.bpm, 117);
  assert.ok(!billie.p.includes('"highpass"'));
  assert.equal(billie.t.loop, false);
  await visit(billie.url);
  assert.ok(await play.isVisible());
  assert.equal(await page.locator('[title^="Click to splice"]').count(), 0);
  assert.deepEqual((await snapshot()).t, billie.t);
  done("Billie Jean demo reopens paused with the bass intact and no podcast warnings");
  await select(/^Hotel California/i);
  assert.match((await snapshot()).p, /Rack\("Hotel California"/);
  await undo();
  assert.equal((await snapshot()).title, "Billie Jean");
  done("Demo changes and undo restore title and score");
  await select(/^Podcast Mic/i);
  assert.match((await snapshot()).p, /"highpass"/);
  await select(/^Hotel California/i);
  assert.match((await snapshot()).p, /Rack\("Hotel California"/);
  await ask("Billie Jean");
  await stop();
  assert.equal(await btn(/^Billie Jean/i).count(), 1);
  await page.setViewportSize({ width: 320, height: 693 });
  const list = page.getByLabel("Audio sources");
  await list.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await ask("Take On Me played on piano at 87 BPM");
  assert.ok(
    await list.evaluate((el) => {
      const row = el.querySelector('[aria-current="true"]')?.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      return row && row.top >= box.top && row.bottom <= box.bottom;
    }),
  );
  await page.setViewportSize({ width: 1366, height: 768 });
  done("Pristine source presets restore and mobile shows the current take without duplicates");
  const piano = await snapshot();
  assert.equal(piano.title, "Take On Me");
  assert.equal(piano.bpm, 87);
  assert.equal(piano.instrument, "piano");
  assert.ok(await pause.isVisible());
  await stop();
  await loop.check();
  await tails.check();
  const toggle = page.getByRole("switch").first();
  await toggle.click();
  await page.locator('[role="switch"][aria-checked=false]').first().waitFor({ timeout: 1800 });
  assert.equal(await toggle.getAttribute("aria-checked"), "false");
  const u = await snapshot();
  assert.notDeepEqual(u.s, piano.s);
  await visit(u.url);
  assert.ok((await loop.isChecked()) && (await tails.isChecked()) && (await play.isVisible()));
  assert.equal(await toggle.getAttribute("aria-checked"), "false");
  await ask("speed it up");
  const quicker = await snapshot();
  assert.ok(quicker.bpm > 87);
  assert.equal(quicker.melody, piano.melody);
  assert.equal(await toggle.getAttribute("aria-checked"), "false");
  await undo();
  assert.equal((await snapshot()).bpm, 87);
  done("Piano at 87 BPM, bypass, looping, tail choice and tempo undo survive a share");
  await btn(songbook).click();
  await page.getByRole("tab", { name: "Mix" }).click();
  await page.getByLabel("Bass level").press("Home");
  await btn("Apply mix").click();
  await settled();
  const mixed = await snapshot();
  assert.equal(mixed.bassDb, -60);
  assert.equal(mixed.bass, piano.bass);
  assert.ok(await play.isVisible());
  await undo();
  assert.notEqual((await snapshot()).bassDb, -60);
  done("Bass mute, pause state and undo in the stem mixer");
  await btn(songbook).click();
  await page.getByLabel("Search by title or artist").fill("Michael Jackson");
  await page.getByText("Bass hook", { exact: true }).click();
  await page.getByRole("dialog").getByText("Loop", { exact: true }).click();
  await btn("Play loop").click();
  await settled();
  const section = await snapshot();
  assert.equal(section.title, "Billie Jean");
  assert.equal(section.performance, "loop");
  assert.equal(section.chords.split(",").length, 4);
  assert.ok(await loop.isChecked());
  await stop();
  done("Pick, loop and play a four-bar bass hook");
  await btn(songbook).click();
  await page.getByLabel("Search by title or artist").fill("Billie Jean");
  const dialog = page.getByRole("dialog");
  await dialog.locator('[title="Most recognizable part"]').click();
  await dialog.getByLabel("Melody, bass & chords").selectOption("piano");
  await dialog.getByLabel("Tempo (BPM)").fill("87");
  await dialog.getByLabel("No drums").check();
  for (const width of [1366, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width < 480 ? 693 : 768 });
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    assert.ok(
      await dialog
        .locator(".sb-editor:visible")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
    if (process.env.RACKSMITH_CAPTURE_DIR)
      await page.screenshot({
        path: path.join(process.env.RACKSMITH_CAPTURE_DIR, "studio-book-" + width + ".png"),
      });
  }
  await btn("Play take").click();
  await settled();
  const hookPiano = await snapshot();
  assert.equal(hookPiano.title, "Billie Jean");
  assert.equal(hookPiano.bpm, 87);
  assert.equal(hookPiano.bass, section.bass);
  assert.equal(hookPiano.bassVoice, "piano");
  assert.equal(hookPiano.harmony, "piano");
  assert.equal(hookPiano.drums, "none");
  await stop();
  await page.setViewportSize({ width: 1366, height: 768 });
  done("The picker can render a bass hook on solo piano at 87 BPM from mobile");
  await ask("bring the drums back");
  const restored = await snapshot();
  assert.equal(restored.pattern, section.pattern);
  assert.equal(restored.drums, "funk");
  assert.equal(restored.bassVoice, "piano");
  assert.equal(restored.bpm, 87);
  assert.equal(restored.bass, hookPiano.bass);
  done("Restore the selected passage's drum pattern after solo piano");
  await ask("Hotel California");
  await stop();
  const guitar = await snapshot();
  assert.equal(guitar.instrument, "twelve");
  assert.equal(guitar.harmony, "pluck");
  await ask("switch to solo acoustic guitar");
  const steel = await snapshot();
  assert.equal(steel.instrument, "pluck");
  assert.equal(steel.melody, guitar.melody);
  await ask("solo 12-string guitar");
  const paired = await snapshot();
  assert.equal(paired.instrument, "twelve");
  assert.equal(paired.melody, guitar.melody);
  assert.equal(paired.bassVoice, "twelve");
  done("Switch between 12-string and steel-string guitar without changing the picked notes");
  await ask("Bad Romance chorus");
  await stop();
  const vocal = await snapshot();
  assert.equal(vocal.chords, "F,G,Am,C,F,G,E,Am");
  await ask("play the post-chorus");
  const post = await snapshot();
  assert.equal(post.title, "Bad Romance");
  assert.equal(post.chords, "F,G,Am,C");
  assert.notEqual(post.melody, vocal.melody);
  await stop();
  done("Switch directly from the chorus to the distinct post-chorus");
  await ask("Take On Me");
  await stop();
  await ask("loop the chorus");
  const chorus = await snapshot();
  assert.equal(chorus.chords, "A,E/G#,F#m,D,A,E/G#,F#m,D");
  assert.equal(chorus.t.loop, true);
  assert.ok(!chorus.p.includes('"chorus"'));
  await ask("don't loop");
  const through = await snapshot();
  assert.deepEqual(through.melody, chorus.melody);
  assert.equal(through.t.loop, false);
  await undo();
  assert.equal((await snapshot()).t.loop, true);
  await loop.uncheck();
  await ask("speed it up 10 bpm");
  const sped = await snapshot();
  assert.equal(sped.bpm, 179);
  assert.deepEqual(sped.melody, chorus.melody);
  assert.equal(sped.t.loop, false);
  await ask("loop it");
  assert.equal((await snapshot()).t.loop, true);
  await ask("play the post-chorus");
  await text(/passage isn’t available/i).waitFor();
  assert.equal((await snapshot()).p, sped.p);
  done(
    "Loop the written chorus, play once, undo, change tempo, and keep the take for a missing passage",
  );
  await stop();
  await ask("play the synth riff");
  await pause.waitFor();
  const riff = await snapshot();
  assert.equal(riff.chords, "Bm,E,A,D");
  assert.equal(riff.bpm, 179);
  await stop();
  await visit(riff.url);
  await ask("loop the chorus");
  await pause.waitFor();
  assert.equal((await snapshot()).chords, chorus.chords);
  await stop();
  await ask("play the chorus");
  await pause.waitFor();
  assert.equal((await snapshot()).chords, chorus.chords);
  await stop();
  await ask("play the whole song");
  await pause.waitFor();
  assert.equal((await snapshot()).chords.split(",").length, 24);
  done("Paused requests play the right section after a previous excerpt, sharing and reselecting");
  await ask("Parcels disco funk");
  await stop();
  const parcels = await snapshot();
  assert.ok(parcels.title);
  const same = ["title", "melody", "bass", "bpm", "chords", "drums", "variation"];
  for (const [edit, changes] of [
    ["less repetitive", ["bass", "variation"]],
    ["add a chorus after the verse", ["melody", "bass", "chords"]],
    ["keep the hook but vary the drums", ["variation"]],
    ["change the bassline", ["bass"]],
    ["speed it up", ["bpm"]],
    ["remove reverb", []],
  ]) {
    await ask(edit);
    const changed = await snapshot();
    for (const name of same)
      if (changes.includes(name))
        assert.notEqual(changed[name], parcels[name], edit + " should change " + name);
      else assert.equal(changed[name], parcels[name], edit + " should preserve " + name);
    if (!changes.length) assert.notDeepEqual(changed.s, parcels.s);
    await undo();
    assert.equal((await snapshot()).p, parcels.p);
    done(edit + " + undo");
  }
  await ask("recreate Missing Orchard by Aster Test");
  await text(/No local score/i).waitFor();
  assert.equal((await snapshot()).p, parcels.p);
  await ask("recreate Truncated Fixture");
  await text(/complete OpenUI|incomplete|invalid/i).waitFor();
  assert.equal((await snapshot()).p, parcels.p);
  await prompt.fill("recreate Slow Fixture");
  await prompt.press("Enter");
  await btn(/^Cancel$/i).click();
  await settled();
  assert.equal((await snapshot()).p, parcels.p);
  done("Unknown, incomplete and canceled generations leave the last valid take untouched");
  await file.setInputFiles({ name: "source.mid", mimeType: "audio/midi", buffer: midi });
  await page.getByRole("dialog").waitFor();
  await btn("Play take").click();
  await settled();
  const notes = await snapshot();
  assert.ok(notes.melody.includes("C4"));
  await stop();
  await btn(songbook).click();
  await page.getByRole("tab", { name: "Reference" }).click();
  await page
    .locator("dialog input[type=file]")
    .setInputFiles({ name: "test-guide.wav", mimeType: "audio/wav", buffer: sine(6, 440) });
  await btn("Play take").click();
  await settled();
  await stop();
  const guide = await snapshot();
  assert.match(guide.melody, /A4/);
  done("Local MIDI and WAV guide imports produce the recorded test pitches");
  const load = async (name, n = 1) =>
    file.setInputFiles({ name, mimeType: "audio/wav", buffer: sine(n) });
  await load("private-mic.wav");
  await text("private-mic.wav").waitFor();
  await settled();
  await loop.uncheck();
  await play.click();
  await pause.waitFor();
  await play.waitFor();
  await loop.check();
  await play.click();
  await page.waitForTimeout(1200);
  assert.ok(await pause.isVisible());
  await stop();
  done("Non-looping playback ends and the same file can repeat");
  await btn(/^Processed/i).click();
  const raw = await getWav();
  assert.equal(raw.channels, 1);
  assert.ok(Math.abs(raw.seconds - 1) < 0.005);
  assert.ok(raw.name.endsWith("-raw.wav"));
  await btn(/^Raw/i).first().click();
  await ask("add canyon echo");
  await tails.check();
  const wet = await getWav();
  assert.equal(wet.channels, 2);
  assert.ok(wet.seconds > 1.05);
  assert.ok(wet.name.endsWith("-processed.wav"));
  done("Actual downloaded WAVs preserve raw mono and processed stereo tails");
  await loop.uncheck();
  const link = await snapshot();
  assert.equal(link.t.clip, "custom");
  assert.ok(!JSON.stringify(link).includes("private-mic"));
  assert.equal(link.title, undefined);
  await visit(link.url);
  await text(/Attach your audio to play/i).waitFor();
  assert.ok((await wav.isDisabled()) && (await btn(/^Load audio$/i).isDisabled()));
  assert.ok(
    await btn(/^Compare without/i)
      .first()
      .isDisabled(),
  );
  done("Private links omit the recording and cannot play, compare or export the previous buffer");
  await load("private-mic.wav");
  await text("private-mic.wav").waitFor();
  await settled();
  assert.equal(await loop.isChecked(), false);
  assert.equal(await tails.isChecked(), true);
  await undo();
  await text(/Attach your audio to play/i).waitFor();
  await page.evaluate(() => {
    const original = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = async function () {
      if (this.name === "slow.wav")
        await new Promise((resolve) => {
          window.finishAudio = resolve;
        });
      return original.call(this);
    };
  });
  await load("slow.wav", 2);
  await page.waitForFunction(() => typeof window.finishAudio === "function");
  await loop.check();
  await page.evaluate(() => window.finishAudio());
  await settled();
  assert.equal(await loop.isChecked(), true);
  await page.evaluate(() => {
    window.finishAudio = null;
  });
  done("A private link keeps its loop setting on reattach and honors changes during loading");
  await load("slow.wav", 2);
  await page.waitForFunction(() => typeof window.finishAudio === "function");
  assert.ok(await wav.isDisabled());
  await select(/^Copacabana/i);
  await page.evaluate(() => window.finishAudio());
  await page.waitForTimeout(240);
  assert.equal((await snapshot()).title, "Copacabana");
  done("A delayed local file cannot replace a newer demo or export while pending");
  await btn("Record microphone").click();
  assert.ok(
    await btn(/^Podcast Mic/i)
      .first()
      .isDisabled(),
  );
  await btn("Cancel microphone request").click();
  await page.evaluate(() => window.grantTestMic());
  await page.waitForFunction(() => window.tracksStopped === 1);
  await btn("Record microphone").click();
  await page.evaluate(() => window.grantTestMic());
  await text(/could not start the audio recorder/i).waitFor();
  assert.equal(await page.evaluate(() => window.tracksStopped), 2);
  done("Cancel permission and fail recorder startup without leaking a synthetic track");
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, ...rest) {
      if (message.type === "synth-demo" && !window.releaseWorker)
        window.releaseWorker = () => send.call(this, message, ...rest);
      else send.call(this, message, ...rest);
    };
  });
  await page.goto(origin);
  await page.waitForFunction(() => !!window.releaseWorker);
  assert.ok((await btn("Start blank rack").isDisabled()) && (await wav.isDisabled()));
  await page.evaluate(() => window.releaseWorker());
  await settled();
  assert.ok((await play.isEnabled()) && (await wav.isEnabled()));
  done("Blank cannot interrupt the first source load or export an empty buffer");
  return { raw, wet };
}
async function run() {
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  const page = await ctx.newPage();
  page.on("pageerror", (err) => failures.push(err.message));
  let finish;
  try {
    await page.addInitScript(() => {
      if (location.protocol !== "http:") return;
      localStorage.setItem("racksmith-earbuds-sheet-v5", "1");
      window.tracksStopped = 0;
      Object.defineProperty(navigator, "mediaDevices", {
        value: {
          getUserMedia: () =>
            new Promise((resolve) => {
              window.grantTestMic = () =>
                resolve({ getTracks: () => [{ stop: () => window.tracksStopped++ }] });
            }),
        },
      });
      window.MediaRecorder = class {
        start() {
          throw Error("Fixture failure");
        }
      };
    });
    if (catalogFile)
      await page.addInitScript(() => {
        // Inspect the actual playback buffers before they enter the effects chain.
        window.testStarts = [];
        const start = AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start = function (...args) {
          const b = this.buffer;
          if (b?.duration >= 5) {
            const data = b.getChannelData(0);
            let power = 0;
            const frames = Math.floor(b.sampleRate * 0.75);
            for (let i = 0; i < frames; i++) power += data[i] * data[i];
            window.testStarts.push({
              offset: args[1] ?? 0,
              duration: b.duration,
              stereo: b.numberOfChannels === 2,
              initialDb: +(10 * Math.log10(power / frames)).toFixed(2),
            });
          }
          return start.apply(this, args);
        };
      });
    await page.route("**/*", async (route) => {
      const u = new URL(route.request().url());
      if (
        soundfonts &&
        ["cdn.jsdelivr.net", "raw.githubusercontent.com"].includes(u.hostname) &&
        u.pathname.includes("/FluidR3_GM/")
      ) {
        const parts = u.pathname.split("/").slice(-2);
        if (!parts.every((p) => /^[a-zA-Z0-9_-]+(?:\.mp3)?$/.test(p))) return route.abort();
        const file = path.join(soundfonts, ...parts);
        if (!fs.existsSync(file)) {
          failures.push("Missing sample " + parts.join("/"));
          return route.abort();
        }
        requestedSamples.add(parts.join("/"));
        return route.fulfill({ path: file, headers: { "access-control-allow-origin": "*" } });
      }
      if (u.origin !== origin) return route.abort();
      if (u.pathname === "/api/rack/status") return route.fulfill({ json: { mode: "demo" } });
      if (u.pathname === "/api/rack") {
        const { prompt } = route.request().postDataJSON();
        apiCalls.push(prompt);
        if (prompt.includes("Truncated Fixture"))
          return route.fulfill({ body: 'root = Rack("Partial", "Edit", "X", [bad]' });
        if (prompt.includes("Slow Fixture"))
          await new Promise((resolve) => {
            finish = resolve;
          });
        return route.abort();
      }
      const file = path.join(
        root,
        ["/", "/share"].includes(u.pathname) ? "index.html" : u.pathname,
      );
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile())
        return route.abort();
      return route.fulfill({ path: file });
    });
    const downloads = await test(page);
    assert.deepEqual(failures, []);
    if (process.argv[2])
      fs.writeFileSync(
        process.argv[2],
        JSON.stringify(catalogFile ? downloads : { passed, downloads }, null, 2),
      );
  } catch (error) {
    console.error(
      "Failed after",
      passed.length,
      failures,
      await page.evaluate(() => document.body.innerText.slice(-560)).catch(() => ""),
    );
    throw error;
  } finally {
    finish?.();
    await ctx.close();
    await browser.close();
  }
}
run().catch((error) => {
  console.error(error.stack?.slice(0, 1100));
  process.exitCode = 1;
});
