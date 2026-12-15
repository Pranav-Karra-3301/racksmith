// Smoke-test the generated report without opening reference sites.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

async function verify() {
  const dir = path.resolve(process.argv[2] || "output");
  const url = pathToFileURL(path.join(dir, "verification.html")).href;
  const browser = await chromium.launch({ headless: true });
  const data = JSON.parse(fs.readFileSync(path.join(dir, "racksmith-verification.json"), "utf8"));
  const errors = [];
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" });
    page.setDefaultTimeout(7000);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", (route) => {
      const u = route.request().url();
      if (
        u === url ||
        u.startsWith("blob:") ||
        u.startsWith(pathToFileURL(path.join(dir, "songbook.html")).href)
      )
        return route.continue();
      errors.push(u);
      return route.abort();
    });
    await page.goto(url);
    const rows = page.locator("#results li");
    if (process.argv.includes("--compare")) assert.ok(data.comparison, "Missing audit replay");
    if (data.comparison) {
      const block = page.locator("#comparison");
      await block.locator("summary").click();
      const cells = await block
        .locator("tbody tr")
        .evaluateAll((all) => all.map((tr) => [...tr.cells].map((c) => c.innerText)));
      assert.deepEqual(cells, data.comparison.rows);
      assert.equal(data.comparison.replay.length, 36);
      assert.ok(data.comparison.replay.every((r) => r.title === r.expected));
      assert.ok(await block.locator("table").isVisible());
    }

    for (const width of [1366, 1050, 885, 768, 642, 500, 390, 320]) {
      await page.setViewportSize({ width, height: width < 500 ? 760 : 900 });
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        "Overflow at " + width,
      );
      if (process.env.RACKSMITH_CAPTURE_DIR && [1366, 768, 320].includes(width)) {
        await page.screenshot({
          path: path.join(process.env.RACKSMITH_CAPTURE_DIR, "report-" + width + ".png"),
        });
        if (data.comparison) {
          await page.locator("#comparison").screenshot({
            path: path.join(process.env.RACKSMITH_CAPTURE_DIR, "compare-" + width + ".png"),
          });
          await page.evaluate(() => window.scrollTo(0, 0));
        }
      }
    }
    for (const mode of ["sampled", "synth"]) {
      await page.locator("#" + mode).click();
      assert.equal(await rows.count(), data.routes.titles);
      const cases = data.renderers[mode].alignment.cases;
      const checkOrder = async (key) => {
        const ids = await rows.evaluateAll((all) => all.map((row) => row.dataset.id));
        assert.deepEqual([...ids].sort(), cases.map((c) => c.id).sort());
        const ranks = ids.map((id) => cases.find((c) => c.id === id)[key].rank);
        assert.deepEqual(
          ranks,
          [...ranks].sort((a, b) => b - a),
        );
      };
      for (const key of ["full", "opening"]) {
        await page.locator("#sort").selectOption(key);
        await checkOrder(key);
      }
      await page.locator("#sort").selectOption("mix");
      const byMix = data.renderers[mode].hooks.cases;
      const top = await rows.first().getAttribute("data-id");
      assert.equal(
        byMix.find((c) => c.id === top).mixUnresolved.length,
        Math.max(...byMix.map((c) => c.mixUnresolved.length)),
      );
      await page.locator("#weak").click();
      assert.equal(await rows.count(), cases.filter((c) => c.opening.rank > 5).length);
      await page.locator("#weak").click();
      assert.equal(await rows.count(), cases.length);
    }
    await page.locator("#search").fill("zzzzzz");
    assert.ok(await page.locator("#empty").isVisible());
    await page.locator("#search").fill("dr. dre");
    assert.equal(await rows.count(), 1);
    assert.equal(
      await rows.locator(".listen").getAttribute("href"),
      "songbook.html#track=dre&engine=synth",
    );
    await rows.locator(".listen").click({ timeout: 60000 });
    await page.waitForFunction(() => document.querySelector("audio")?.readyState >= 2, null, {
      timeout: 60000,
    });
    assert.equal(await page.locator("h1").innerText(), "Still D.R.E.");
    assert.equal(await page.locator("#synth").getAttribute("aria-pressed"), "true");
    assert.ok(await page.locator("audio").evaluate((e) => e.paused));
    assert.deepEqual(errors, []);
    console.log("Report passed 8 widths, both engines, rank order, filtering and listening link.");
  } finally {
    await browser.close();
  }
}
verify().catch((e) => {
  console.error(e.stack?.slice(0, 1200));
  process.exitCode = 1;
});
