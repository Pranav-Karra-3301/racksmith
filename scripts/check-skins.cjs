/**
 * Run after vite build. Only the local build and optional fixture files are served.
 * RACKSMITH_MUSEUM_DIR=/path/to/archives node scripts/check-skins.cjs /tmp/skinChecks.json
 * Optional PLAYWRIGHT_MODULE, PLAYWRIGHT_BROWSERS_PATH and RACKSMITH_DIST.
 * Add --gallery to build and verify output/skin-checks.html from the tested fixtures.
 * Append --update-previews to refresh the twelve 480×270 picker assets after a clean run.
 */
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");

const dist = path.resolve(process.env.RACKSMITH_DIST || "dist");
const out = path.resolve(
  process.argv[2]?.startsWith("--") ? "skinChecks.json" : process.argv[2] || "skinChecks.json",
);
const update = process.argv.includes("--update-previews");
const base = "http://127.0.0.1:41173";
const sizes = [
  [320, 693],
  [390, 844],
  [600, 836],
  [620, 850],
  [768, 1024],
  [1024, 660],
  [1024, 768],
  [1120, 810],
  [1280, 720],
  [1366, 768],
  [1440, 900],
];
const themes = ["studio", "burn-the-chat", "winamp", "te-silver", "vintage"];
const bundled = {
  "super-mario-gb": 54,
  "microchip-2": 22,
  "bvamp-se": 21,
  "winamp-base-291": 14,
  "pip-boy-2000": 24,
  "deus-ex-amp": 18,
  "zelda-amp-3": 54,
};
const museum = [
  { id: "fuuh", name: "Fuuh - Ubuntu", md5: "f1dbdeec6110d8021c8b8ec47c00c3cb", height: 54 },
  { id: "ubuntu-green", name: "Ubuntu green", md5: "2b1adc679f78a9c7749df7062d14552c", height: 59 },
];
const extras = process.env.RACKSMITH_MUSEUM_DIR;
const heights = { ...bundled },
  selections = {},
  downloads = new Map();
const report = {
  layouts: [],
  extraLayouts: [],
  interactions: [],
  screenshots: [],
  skipped: [],
  failures: [],
};
const thumbnails = new Map();
const md5 = (file) => createHash("md5").update(fs.readFileSync(file)).digest("hex");
const skinFile = (id) => path.join(dist, "skins", `${id}.wsz`);

function fixtures() {
  assert(
    fs.existsSync(path.join(dist, "index.html")),
    "Build the app first or set RACKSMITH_DIST.",
  );
  for (const id of themes) selections[id] = { kind: "builtin", id };
  for (const id of Object.keys(bundled))
    selections[id] = { kind: "curated", id, md5: md5(skinFile(id)) };
  for (const skin of museum) {
    if (!extras) {
      report.skipped.push(`${skin.id} (set RACKSMITH_MUSEUM_DIR)`);
      continue;
    }
    const file = path.join(extras, `${skin.md5}.wsz`);
    assert.equal(md5(file), skin.md5, skin.name);
    downloads.set(`${skin.md5}.wsz`, file);
    selections[skin.id] = { kind: "museum", md5: skin.md5, name: skin.name };
    heights[skin.id] = skin.height;
  }
}

// Reuse the app's four-module starter. The longer fixture intentionally exercises
// legacy shared racks and stacked knobs with faders, even if demo presets change.
const extended = `root = Rack("Parcels Disco-Funk · Live Patch", "Mid-loop splice: add a 50 Hz notch", "48kHz · PATCHED", [modNotch50, modPhaser, modTremolo, modTape, modReverb, modChorus, modOut], [notePhaser, noteTremolo, noteTape, noteReverb, noteChorus, noteNotch50], groove)
groove = Groove("Berlin Night Disco", 118, "guitar", "disco", "D5,.,B4,G4,A4,.,B4,D5,E5,.,D5,B4,A4,G4,F#4,A4", "G2,G3,.,G2,E2,E3,.,E2,C2,C3,.,C2,D2,D3,F#2,A2", "Gmaj9,Em9,Cmaj9,D9", 0.12)
$bypassPhaser = false
$phaserRate = 0.4
$phaserDepth = 76
$phaserFb = 44
$phaserMix = 34
modPhaser = Module("phaser", "DISCO PHASE", "violet", "phaser", $bypassPhaser, [kPhaserRate, kPhaserDepth, kPhaserFb, kPhaserMix])
kPhaserRate = Knob("rate", "SWEEP RATE", "Hz", 0.08, 4.5, 0.05, $phaserRate)
kPhaserDepth = Knob("depth", "SWEEP DEPTH", "%", 0, 100, 1, $phaserDepth)
kPhaserFb = Knob("feedback", "COLOR RES", "%", 0, 80, 1, $phaserFb)
kPhaserMix = Fader("mix", "PHASE MIX", "%", 0, 100, 1, $phaserMix)
notePhaser = Note("PHASER 0.4Hz", "4-stage cascading allpass analog swirl")
$bypassTremolo = false
$tremRate = 1.97
$tremDepth = 36
$tremStereo = 12
$tremMix = 74
modTremolo = Module("tremolo", "FRENCH PUMP", "cyan", "tremolo", $bypassTremolo, [kTremRate, kTremDepth, kTremStereo, kTremMix])
kTremRate = Knob("rate", "PULSE HZ", "Hz", 0.3, 10, 0.05, $tremRate)
kTremDepth = Knob("depth", "DEPTH", "%", 0, 100, 1, $tremDepth)
kTremStereo = Knob("stereo", "STEREO PAN", "%", 0, 100, 1, $tremStereo)
kTremMix = Fader("mix", "PULSE MIX", "%", 0, 100, 1, $tremMix)
noteTremolo = Note("PUMP 1.97Hz", "French-touch rhythmic sidechain breath")
$bypassTape = false
$tapeDrive = 32
$tapeTone = 8200
modTape = Module("tape", "TAPE-88", "vermilion", "saturator", $bypassTape, [kTapeDrive, kTapeTone])
kTapeDrive = Knob("drive", "TAPE DRIVE", "%", 0, 100, 1, $tapeDrive)
kTapeTone = Knob("tone", "HEAD SILK", "Hz", 2000, 16000, 100, $tapeTone)
noteTape = Note("TAPE 32%", "Warm asymmetric tape harmonics")
$bypassReverb = false
$revDecay = 2.6
$revPredelay = 22
$revDamp = 6400
$revMix = 36
modReverb = Module("reverb", "LEX HALL", "violet", "reverb", $bypassReverb, [kRevDecay, kRevPre, kRevDamp, kRevMix])
kRevDecay = Knob("decay", "DECAY", "s", 0.4, 6, 0.2, $revDecay)
kRevPre = Knob("predelay", "PRE-DELAY", "ms", 0, 140, 2, $revPredelay)
kRevDamp = Knob("damp", "DAMPING", "Hz", 1500, 14000, 100, $revDamp)
kRevMix = Fader("mix", "WET MIX", "%", 0, 100, 1, $revMix)
noteReverb = Note("HALL 2.6s", "Stereo ConvolverNode hall reverb")
$bypassOut = false
$outputGain = 1.5
modOut = Module("output", "MASTER OUT", "amber", "gain", $bypassOut, [fOut, mIn, mOut])
fOut = Fader("gain", "MASTER", "dB", -12, 12, 0.5, $outputGain)
mIn = Meter("INPUT", "input")
mOut = Meter("OUTPUT", "output")
$bypassChorus = false
$chorusRate = 1.2
$chorusDepth = 60
$chorusTone = 9600
$chorusMix = 48
modChorus = Module("chorus", "BBD CHORUS", "cyan", "chorus", $bypassChorus, [kChorusRate, kChorusDepth, kChorusTone, kChorusMix])
kChorusRate = Knob("rate", "LFO RATE", "Hz", 0.1, 5.5, 0.1, $chorusRate)
kChorusDepth = Knob("depth", "DEPTH", "%", 0, 100, 1, $chorusDepth)
kChorusTone = Knob("tone", "BBD TONE", "Hz", 1800, 15000, 100, $chorusTone)
kChorusMix = Fader("mix", "CHORUS MIX", "%", 0, 100, 1, $chorusMix)
noteChorus = Note("CHORUS 1.2Hz", "Quadrature stereo BBD modulation")
$bypassNotch50 = false
$notch50Freq = 50
$notch50Q = 9.5
modNotch50 = Module("notch50", "NOTCH 50Hz", "vermilion", "notch", $bypassNotch50, [kNotch50Freq, kNotch50Q, mNotch50Hum])
kNotch50Freq = Knob("freq", "NOTCH HZ", "Hz", 40, 240, 0.5, $notch50Freq)
kNotch50Q = Knob("q", "SHARPNESS", "Q", 2, 18, 0.5, $notch50Q)
mNotch50Hum = Meter("60Hz ATTEN", "hum")
noteNotch50 = Note("NOTCH 50Hz", "Surgical Q=9.5 mains hum notch")`;
function hash(modules, skin) {
  const program = extended.replace(
    /\[(mod[^\]]+)\]/,
    (_, names) => `[${names.split(", ").slice(-modules).join(", ")}]`,
  );
  return `#rack=${Buffer.from(JSON.stringify({ p: program, s: {}, k: skin })).toString("base64url")}`;
}

async function environment(browser, options = {}) {
  const context = await browser.newContext({
    serviceWorkers: "block",
    reducedMotion: "reduce",
    viewport: { width: 1366, height: 768 },
    ...options,
  });
  context.on("page", (page) =>
    page.on("pageerror", (error) => report.failures.push({ error: error.message })),
  );
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === "r2.webampskins.org") {
      const file = downloads.get(path.basename(url.pathname));
      if (file)
        return route.fulfill({ path: file, headers: { "access-control-allow-origin": "*" } });
    }
    if (url.origin !== base) return route.abort();
    if (url.pathname === "/api/rack/status") return route.fulfill({ json: { mode: "demo" } });
    // Validate the newly generated images in the picker before replacing files.
    if (update && url.pathname.startsWith("/skins/previews/")) {
      const body = thumbnails.get(path.basename(url.pathname, ".jpg"));
      if (body) return route.fulfill({ body, contentType: "image/jpeg" });
    }
    const file = path.join(dist, url.pathname === "/" ? "index.html" : url.pathname);
    if (!file.startsWith(dist + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile())
      return route.abort();
    return route.fulfill({ path: file });
  });
  await context.addInitScript(
    ({ base, selections }) => {
      if (location.origin !== base) return;
      localStorage.setItem("racksmith-earbuds-sheet-v5", "1");
      const pick = selections[new URL(location.href).searchParams.get("theme")];
      if (pick) localStorage.setItem("racksmith:active-skin-v2", JSON.stringify(pick));
    },
    { base, selections },
  );
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  return page;
}

async function open(page, id, modules = 4) {
  const url = `${base}/?theme=${id}&modules=${modules}${modules === 4 ? "" : hash(modules)}`;
  await page.goto(url);
  await page.waitForFunction(
    ({ theme, modules }) =>
      document.documentElement.dataset.skin === theme &&
      document.querySelectorAll("[data-rack-module]").length === modules &&
      document.querySelector('[aria-label="Share"]:enabled') &&
      (theme !== "wsz" || document.querySelector(".wsz-title-art")?.naturalWidth),
    { theme: heights[id] ? "wsz" : id, modules },
  );
  await page.evaluate(() => document.fonts.ready.then(() => true));
}

async function layout(page, id, n, width, height, extra) {
  await page.setViewportSize({ width, height });
  const metrics = await page.evaluate(async () => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
    await frame();
    await frame();
    const box = (node) => node.getBoundingClientRect();
    const modules = [...document.querySelectorAll("[data-rack-module]")];
    const overflow = [],
      truncated = [],
      mismatch = [];
    let bottomMarginPx = Infinity;
    for (const panel of modules) {
      const area = box(panel);
      for (const label of panel.querySelectorAll(".hw-control-readout,.hw-control-label")) {
        const r = box(label);
        if (!r.width) continue;
        bottomMarginPx = Math.min(bottomMarginPx, area.bottom - r.bottom);
        if (
          r.top < area.top - 1 ||
          r.bottom > area.bottom + 0.5 ||
          r.left < area.left - 1 ||
          r.right > area.right + 1
        )
          overflow.push(label.textContent);
        if (label.clientWidth > 0 && label.scrollWidth > label.clientWidth + 1)
          truncated.push(label.textContent);
      }
      const toggle = panel.querySelector('[data-effect-controls] [role="switch"]');
      const on = panel.dataset.bypassed === "false";
      if (
        !toggle ||
        toggle.textContent.trim() !== (on ? "ON" : "OFF") ||
        toggle.getAttribute("aria-checked") !== String(on) ||
        toggle.querySelector("img")
      )
        mismatch.push(panel.dataset.rackModule);
    }
    const wave = document.querySelector(
      '[aria-label="Audio playhead scrubber"] > div:nth-child(2)',
    );
    const legend = document.querySelector(
      '[data-tour="spectrum"] > .rack-screen > div:first-child',
    );
    const strip = document.querySelector(".rack-module-strip");
    const clips = document.querySelector('[data-tour="transport"] .rack-well');
    const title = document.querySelector(".wsz-title-art");
    const result = {
      bottomMarginPx,
      overflow,
      truncated,
      mismatch,
      firstEffectTop: box(modules[0]).top,
      moduleWidth: box(modules[0]).width,
      waveformWidth: box(wave).width,
      bars: wave.children.length,
      firstBarPx: wave.firstElementChild ? box(wave.firstElementChild).width : 0,
      bar: wave.children.length ? Math.min(...[...wave.children].map((el) => box(el).width)) : 0,
      scroll: document.documentElement.scrollWidth - innerWidth,
      headers: document.querySelectorAll(".wsz-title-art").length,
      artwork: [title?.naturalWidth, title?.naturalHeight],
      legendOverlap:
        box(legend.firstElementChild.firstElementChild).right - box(legend.lastElementChild).left,
    };
    strip.scrollLeft = strip.scrollWidth;
    clips.scrollTop = clips.scrollHeight;
    await frame();
    result.lastMasked = box(modules.at(-1)).right - box(strip).right;
    result.hiddenLastClip = box(clips.lastElementChild).bottom - box(clips).bottom;
    strip.scrollLeft = clips.scrollTop = 0;
    await frame();
    return result;
  });
  const row = {
    skin: id,
    n,
    fixture: n === 4 ? "four" : n === 7 ? "extended" : String(n),
    width,
    height,
    extra,
    ...metrics,
  };
  const checks = {
    overflow:
      Number.isFinite(row.bottomMarginPx) && row.bottomMarginPx >= -0.5 && !row.overflow.length,
    truncated: !row.truncated.length,
    state: !row.mismatch.length,
    firstVisible: extra === "zoom" || row.firstEffectTop < height,
    waveform: row.bar > 0,
    scroll: row.scroll <= 0,
    legend: row.legendOverlap <= 1,
    lastEffect: row.lastMasked <= 1,
    lastClip: row.hiddenLastClip <= 1,
    header: row.headers === 1 && row.artwork[0] === 275 && row.artwork[1] === heights[id],
  };
  const failed = Object.keys(checks).filter((key) => !checks[key]);
  if (failed.length) report.failures.push({ skin: id, n, width, height, extra, failed });
  (extra ? report.extraLayouts : report.layouts).push(row);
}

async function preview(page, id) {
  if (update && (id in bundled || themes.includes(id))) {
    const png = await page.screenshot({ animations: "disabled" });
    const thumb = await page.evaluate(async (data) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = 480;
      canvas.height = 270;
      const ctx = canvas.getContext("2d");
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(image, 0, 0, 480, 270);
      return canvas.toDataURL("image/jpeg", 0.92).split(",")[1];
    }, png.toString("base64"));
    thumbnails.set(id, Buffer.from(thumb, "base64"));
  }
  if (heights[id]) {
    const name = `preview-${id}.jpg`;
    await page.screenshot({
      path: path.join(path.dirname(out), name),
      type: "jpeg",
      quality: 94,
      animations: "disabled",
    });
    report.screenshots.push(name);
  }
}

async function matrix(browser) {
  const page = await environment(browser);
  for (const id of Object.keys(heights)) {
    for (const n of [4, 7]) {
      await open(page, id, n);
      for (const [w, h] of sizes) {
        await layout(page, id, n, w, h);
        if (n === 4 && w === 1366) await preview(page, id);
      }
    }
    console.log(id, report.layouts.length, "layouts,", report.failures.length, "findings");
  }
  if (update)
    for (const id of themes) {
      await page.setViewportSize({ width: 1366, height: 768 });
      await open(page, id);
      await page.evaluate(
        () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
      );
      await preview(page, id);
    }
  for (const id of ["bvamp-se", "microchip-2", "pip-boy-2000"]) {
    for (const n of [1, 2, 6]) {
      await open(page, id, n);
      for (const [w, h] of [
        [320, 693],
        [1366, 768],
      ])
        await layout(page, id, n, w, h, "modules");
    }
  }
  await page.context().close();
}

async function devices(browser) {
  // Pair a narrower CSS viewport with higher pixel density, matching desktop
  // reflow at 125% and 200% on a 1536×1080 display (not browser UI zoom).
  for (const scale of [1.25, 2]) {
    const width = Math.round(1536 / scale),
      height = Math.round(1080 / scale);
    const page = await environment(browser, {
      deviceScaleFactor: scale,
      viewport: { width, height },
    });
    for (const n of [4, 7]) {
      await open(page, "microchip-2", n);
      await layout(page, "microchip-2", n, width, height, "zoom");
      report.extraLayouts.at(-1).scale = scale;
      await page.locator("[data-rack-module]").last().getByRole("switch").click();
      await page.locator('[data-rack-module][data-bypassed="true"]').waitFor();
    }
    report.interactions.push(`Last stage accessible at ${scale * 100}% equivalent reflow`);
    await page.context().close();
  }
  for (const [width, height] of sizes.slice(0, 2)) {
    const page = await environment(browser, {
      hasTouch: true,
      isMobile: true,
      viewport: { width, height },
      deviceScaleFactor: 2,
    });
    await open(page, "pip-boy-2000", 7);
    await layout(page, "pip-boy-2000", 7, width, height, "touch");
    const modules = page.locator("[data-rack-module]");
    const toggle = modules.first().getByRole("switch");
    for (const text of ["OFF", "ON"]) {
      await toggle.tap();
      await modules
        .first()
        .getByRole("switch", { checked: text === "ON" })
        .waitFor();
      assert.equal((await toggle.textContent()).trim(), text);
    }
    // Start on the scope, away from the vertical-drag controls.
    await modules.first().evaluate((el) => el.scrollIntoView({ block: "center", inline: "start" }));
    const y = (await modules.first().boundingBox()).y + 64;
    const session = await page.context().newCDPSession(page);
    const touch = (type, x) =>
      session.send("Input.dispatchTouchEvent", { type, touchPoints: x ? [{ x, y }] : [] });
    await touch("touchStart", width * 0.83);
    for (let i = 1; i <= 6; i++) await touch("touchMove", width * (0.83 - 0.11 * i));
    await touch("touchEnd");
    await page.waitForFunction(
      () => document.querySelector(".rack-module-strip").scrollLeft > innerWidth / 2,
    );
    await session.detach();
    report.interactions.push(`Touch toggles and horizontal swipe at ${width}`);
    await page.context().close();
  }
}

async function switching(browser) {
  const page = await environment(browser);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const picker = () => button("Themes").click();
  const custom = () => page.getByRole("tab", { name: "Import" }).click();
  const modal = page.locator(".skin-browser-modal");
  const upload = modal.locator('input[type="file"]');
  const active = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem("racksmith:active-skin-v2")));
  const choose = async (id) => {
    await modal.locator(`.skin-choice:has(img[src="/skins/previews/${id}.jpg"])`).click();
    await modal.waitFor({ state: "hidden" });
    await page.locator(`html[data-skin="${heights[id] ? "wsz" : id}"]`).waitFor();
  };
  await page.goto(base);
  await picker();
  await page.waitForFunction(() => {
    const tiles = [...document.querySelectorAll(".skin-sample img")];
    return (
      tiles.length === 12 &&
      tiles.every((img) => img.naturalWidth === 480 && img.naturalHeight === 270)
    );
  });
  await choose("bvamp-se");
  await picker();
  await page.keyboard.press("Escape");
  await modal.waitFor({ state: "hidden" });
  assert(await button("Themes").evaluate((node) => document.activeElement === node));
  await picker();
  await choose("te-silver");
  assert.equal(await page.locator(".wsz-title-art").count(), 0);
  assert.equal(
    await page.evaluate(() => document.documentElement.style.getPropertyValue("--wsz-accent")),
    "",
  );
  report.interactions.push("All 12 thumbnails, skin switching, Escape and focus return");

  const shared = `${base}/?shared${hash(6, `wsz:${selections["pip-boy-2000"].md5}`)}`;
  await page.goto(shared);
  await page.locator(".wsz-title-art").waitFor();
  assert.equal((await active()).id, "te-silver");
  await picker();
  await button("Skin details").click();
  const player = page.getByAltText("Original Winamp player artwork");
  await player.evaluate((image) => image.decode());
  assert(
    await player.evaluate((image) => {
      const canvas = document.createElement("canvas");
      canvas.width = 275;
      canvas.height = 14;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 0, 0);
      const original = canvas.toDataURL();
      ctx.clearRect(0, 0, 275, 14);
      ctx.drawImage(document.querySelector(".wsz-title-art"), 0, 0);
      return (
        image.naturalWidth === 275 && image.naturalHeight === 116 && canvas.toDataURL() === original
      );
    }),
  );
  await button("Save theme").click();
  await button("Save theme").waitFor({ state: "hidden" });
  await page.goto(base);
  await page.waitForFunction(() => document.querySelector(".wsz-title-art")?.naturalHeight === 24);
  report.interactions.push("Temporary shared skin, original player title and explicit save");

  await picker();
  await custom();
  await upload.setInputFiles({
    name: "broken.wsz",
    mimeType: "application/zip",
    buffer: Buffer.from("broken"),
  });
  await modal.getByRole("alert").waitFor();
  assert.equal(await modal.locator('button[aria-label^="Delete "]').count(), 0);
  const buffer = fs.readFileSync(skinFile("microchip-2"));
  for (const name of ["circuit.wsz", "renamed.zip"]) {
    await upload.setInputFiles({ name, mimeType: "application/zip", buffer });
    await page.waitForFunction(
      (name) => JSON.parse(localStorage.getItem("racksmith:active-skin-v2"))?.name === name,
      name.split(".")[0],
    );
    await modal.locator('button[aria-label^="Delete "]').first().waitFor();
  }
  await page.reload();
  await page.waitForFunction(() => document.querySelector(".wsz-title-art")?.naturalHeight === 22);
  await picker();
  await custom();
  const remove = modal.locator('button[aria-label^="Delete "]');
  await remove.waitFor();
  assert.equal(await remove.count(), 1);
  await remove.click();
  await remove.waitFor({ state: "hidden" });
  await page.locator("html[data-skin=studio]").waitFor();
  report.interactions.push("Invalid import, renamed content deduplication, reload and delete");
  await page.context().close();
}

async function main() {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fixtures();
  const browser = await chromium.launch({ headless: true });
  try {
    if (process.argv.includes("--songbook")) {
      report.songbook = await require("./check-songbook.cjs")(browser, {
        environment,
        open,
        selections,
      });
      return;
    }
    await matrix(browser);
    await devices(browser);
    await switching(browser);
    assert.equal(report.layouts.length, Object.keys(heights).length * sizes.length * 2);
    if (report.failures.length) throw Error(JSON.stringify(report.failures.slice(0, 4)));
    if (process.argv.includes("--gallery")) {
      await require("./skin-gallery.cjs")(browser, {
        environment,
        open,
        heights,
        selections,
        report,
        sizes,
      });
    }
    if (update) {
      assert.equal(thumbnails.size, 12);
      const dir = path.join(__dirname, "..", "public", "skins", "previews");
      fs.mkdirSync(dir, { recursive: true });
      for (const [id, bytes] of thumbnails) fs.writeFileSync(path.join(dir, `${id}.jpg`), bytes);
      report.updatedThumbnails = [...thumbnails.keys()];
    }
  } finally {
    await browser.close();
  }
}
main()
  .catch((error) => {
    report.error = error.message;
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    report.summary = {
      skins: report.songbook?.length ?? Object.keys(heights).length,
      songbook: report.songbook?.reduce((count, item) => count + item.layouts, 0),
      core: report.layouts.length,
      extra: report.extraLayouts.length,
      interactions: report.interactions.length,
      failures: report.failures.length,
      passed: !report.error && !report.failures.length,
    };
    fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
    if (report.error) return;
    if (report.songbook) {
      console.log(report.summary.skins, "themes,", report.summary.songbook, "Songbook layouts");
    } else
      console.log(
        report.layouts.length,
        "core layouts,",
        report.extraLayouts.length,
        "extras,",
        report.interactions.length,
        "interactions,",
        report.failures.length,
        "findings",
      );
    for (const item of report.skipped) console.log("Skipped", item);
  });
