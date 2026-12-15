// Run after building the listening room. Access to external pages is blocked.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
async function verify() {
  const url = pathToFileURL(path.resolve("output/songbook.html")).href;
  const browser = await chromium.launch({ headless: true });
  const errors = [],
    external = [];
  const report = {};
  try {
    const page = await browser.newPage({
      viewport: { width: 1366, height: 768 },
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(12000);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", (route) => {
      const u = route.request().url();
      if (u === url || u.startsWith("blob:")) return route.continue();
      external.push(u);
      return route.abort();
    });
    const ready = () => page.waitForFunction(() => document.querySelector("audio").readyState >= 2);
    const click = (id) => page.locator("#" + id).click();
    const snap = async (name) => {
      if (process.env.RACKSMITH_CAPTURE_DIR)
        await page.screenshot({
          path: path.join(process.env.RACKSMITH_CAPTURE_DIR, "listen-" + name + ".png"),
        });
    };
    await page.goto(url, { timeout: 60000 });
    await ready();
    assert.equal(await page.locator(".track").count(), 50);
    await snap("desktop");
    await page.locator("#search").fill("the weeknd");
    assert.equal(await page.locator(".track").count(), 2);
    await page.locator(".track").filter({ hasText: "Starboy" }).click();
    await page.waitForFunction(() => document.querySelector("audio").currentTime > 0.1);
    assert.equal(await page.locator("h1").textContent(), "Starboy");
    await page.locator("#passages button").nth(1).click();
    await page.waitForFunction(() => document.querySelector("audio").currentTime > 9);
    const t = await page.locator("audio").evaluate((e) => e.currentTime);
    await click("synth");
    await ready();
    const switched = await page
      .locator("audio")
      .evaluate((e) => ({ sec: e.currentTime, playing: !e.paused }));
    assert.ok(switched.playing && Math.abs(switched.sec - t) < 1);
    report.engineSwap = true;
    await click("loop");
    await page.evaluate(() => {
      document.querySelector("audio").currentTime = (240 * 8) / 93 - 0.08;
    });
    await page.waitForFunction(() => document.querySelector("audio").currentTime < 12);
    assert.ok(
      (await page.locator("audio").evaluate((e) => e.currentTime)) > 10,
      "Unexpectedly returned to the opening",
    );
    assert.equal(await page.locator("#at").textContent(), "Verse");
    await click("loop");
    await click("play");
    report.passageLoop = true;
    await page.locator("#search").fill("");
    for (const width of [320, 390, 576, 768, 842, 1024, 1440]) {
      await page.setViewportSize({ width, height: width < 480 ? 740 : 806 });
      const bad = await page.evaluate(() => {
        const over = () => document.documentElement.scrollWidth > innerWidth;
        const failed = [];
        for (const row of document.querySelectorAll(".track")) {
          document.querySelector("h1").textContent = row.querySelector("strong").textContent;
          if (over()) failed.push(row.textContent);
        }
        document.querySelector("h1").textContent = document.querySelector(
          ".track[aria-current=true] strong",
        ).textContent;
        return failed;
      });
      assert.deepEqual(bad, [], "overflow at " + width);
      if (width === 320 || width === 390) await snap(width);
    }
    report.layoutWidths = 7;
    await click("blind");
    await ready();
    assert.equal(await page.locator("#library").isVisible(), false);
    assert.equal(await page.locator("#details").isVisible(), false);
    assert.ok(await page.locator("#reveal").isDisabled());
    await click("play");
    await page.waitForFunction(() => document.querySelector("audio").currentTime > 0.12);
    await snap("test");
    await page.waitForFunction(() => {
      let a = document.querySelector("audio");
      return a.paused && a.currentTime >= 6.98;
    });
    const end = await page.locator("audio").evaluate((a) => a.currentTime);
    assert.ok(end <= 7.05);
    report.hiddenOpeningSeconds = end;
    await page.locator("#guess").fill("sample guess");
    await click("reveal");
    assert.ok(await page.locator("#rating").isVisible());
    assert.ok(await page.locator("#details").isVisible());
    assert.ok(await page.locator("#sampled").isDisabled());
    const title = await page.locator("h1").textContent();
    await page.setViewportSize({ width: 320, height: 740 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.locator('input[name="recognized"][value="Unsure"]').check();
    await page.locator('input[name="fidelity"][value="3"]').check();
    await click("play");
    await page.waitForFunction(() => document.querySelector("audio").currentTime > 0.3);
    await click("mark");
    await click("save");
    await ready();
    await click("browse");
    const waiting = page.waitForEvent("download");
    await click("export");
    const download = await waiting;
    const scored = JSON.parse(fs.readFileSync(await download.path(), "utf8")).ratings;
    assert.equal(scored.length, 1);
    assert.equal(scored[0].recognized, "Unsure");
    assert.equal(scored[0].title, title);
    assert.equal(scored[0].fidelity, 3);
    assert.ok(scored[0].firstUnwantedRepeat > 0.2);
    report.ratingExport = true;
    await page.setViewportSize({ width: 1366, height: 768 });
    const count = await page.evaluate(async () => {
      let ok = 0;
      for (const row of document.querySelectorAll(".track")) {
        row.click();
        for (const engine of ["synth", "sampled"]) {
          document.getElementById(engine).click();
          const a = document.querySelector("audio");
          a.pause();
          if (a.readyState < 2)
            await new Promise((res, rej) => {
              a.onloadeddata = res;
              a.onerror = () => rej(Error("Could not decode " + row.textContent + " " + engine));
            });
          if (
            !Number.isFinite(a.duration) ||
            Math.abs(a.duration - Number(document.querySelector("#scrub").max)) > 0.12
          )
            throw Error(row.innerText + " " + a.duration);
          ok++;
        }
      }
      return ok;
    });
    assert.equal(count, 100);
    report.decodedPreviews = count;
    await page.goto("about:blank");
    await page.goto(url + "#track=dre&engine=synth", { timeout: 60000 });
    await ready();
    assert.equal(await page.locator("h1").textContent(), "Still D.R.E.");
    assert.ok(await page.locator("audio").evaluate((e) => e.paused));
    assert.match(await page.locator("#facts").textContent(), /50¢/);
    assert.equal(await page.locator("#synth").getAttribute("aria-pressed"), "true");
    report.openById = true;
    report.openByEngine = true;
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    report.externalRequests = external.length;
    console.log(report);
    if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(report, null, 2));
  } finally {
    await browser.close();
  }
}
verify().catch((e) => {
  console.error(e.stack?.slice(0, 1300));
  process.exitCode = 1;
});
