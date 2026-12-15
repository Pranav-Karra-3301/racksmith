// Run via scripts/check-skins.cjs --songbook to use the same archives, routes and browser.
const assert = require("node:assert/strict");

module.exports = async function checkSongbook(browser, { environment, open, selections }) {
  const page = await environment(browser);
  const results = [];
  const button = (name) => page.getByRole("button", { name, exact: true });
  const songs = button("Songbook and reference importer");
  const dialog = page.getByRole("dialog");
  const search = dialog.getByLabel("Search by title or artist");
  const transport = page.locator('[data-tour="transport"]');
  const monitor = transport.getByTitle(/Raw vs Processed/);
  const sizes = [
    [1366, 768],
    [768, 800],
    [390, 844],
    [320, 693],
    [667, 375],
    [520, 375],
    [726, 700],
    [375, 667],
  ];
  try {
    for (const id of Object.keys(selections)) {
      await page.setViewportSize({ width: 1366, height: 768 });
      await open(page, id);
      // Keep both states accessible using either the keyboard or pointer.
      await page.keyboard.press("b");
      await button("Raw Input").waitFor();
      const raw = await monitor.evaluate((el) => {
        const style = getComputedStyle(el);
        return {
          background: style.backgroundColor,
          ink: style.color,
          pressed: el.getAttribute("aria-pressed"),
        };
      });
      assert.equal(raw.pressed, "false", id + " bypass");
      await monitor.click();
      await button("Processed").waitFor();
      const processed = await monitor.evaluate((el) => {
        const s = getComputedStyle(el);
        return {
          radius: s.borderRadius,
          background: s.backgroundColor,
          pressed: el.getAttribute("aria-pressed"),
        };
      });
      assert.equal(
        processed.radius,
        await transport
          .locator("button")
          .first()
          .evaluate((el) => getComputedStyle(el).borderRadius),
        id + " transport radius",
      );
      assert.equal(processed.pressed, "true", id + " processed");
      assert.notEqual(processed.background, raw.background, id + " raw state");
      // Clicking the monitor leaves it focused. B must still work without stealing
      // Space from either native button or switching modes while typing in Search.
      await monitor.press("b");
      await button("Raw Input").waitFor({ timeout: 2000 });
      await monitor.press("Space");
      await button("Processed").waitFor({ timeout: 2000 });
      await transport.locator("button").first().press("b");
      await button("Raw Input").waitFor({ timeout: 2000 });
      await monitor.click();
      await button("Processed").waitFor();
      await songs.click();
      await search.waitFor();
      assert.equal(await dialog.locator('input[name="song"]').count(), 50);
      const appearance = await dialog.evaluate((el) => {
        const s = getComputedStyle(el);
        const color = (token) => {
          const i = document.createElement("i");
          el.append(i);
          i.style.color = "var(" + token + ")";
          const value = getComputedStyle(i).color;
          i.remove();
          return value;
        };
        const c = (selector) => getComputedStyle(el.querySelector(selector));
        return {
          panel: s.backgroundColor,
          expectedPanel: color("--panel-mid"),
          ink: s.color,
          expectedInk: color("--ink-primary"),
          highlight: c(".sb-primary").backgroundColor,
          accent: color("--rack-accent"),
          actionInk: c(".sb-primary").color,
          scheme: s.colorScheme,
          input: c(".sb-search").backgroundColor,
          well: color("--well-bg"),
          lamp: getComputedStyle(
            document.querySelector('[data-tour="transport"] button[aria-keyshortcuts="B"]') || el,
            "::before",
          ).backgroundColor,
        };
      });
      assert.equal(appearance.panel, appearance.expectedPanel, id + " dialog surface");
      assert.equal(appearance.ink, appearance.expectedInk, id + " dialog text");
      assert.equal(appearance.highlight, appearance.accent, id + " action");
      assert.equal(appearance.input, appearance.well, id + " search");
      assert.equal(appearance.lamp, appearance.accent, id + " processed light");
      function luminance(str) {
        const channels = str
          .match(/[\d.]+/g)
          .map(Number)
          .map((x) => x / 255)
          .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
        return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
      }
      function contrast(a, b) {
        const [lo, hi] = [luminance(a), luminance(b)].sort((x, y) => x - y);
        return (hi + 0.05) / (lo + 0.05);
      }
      const ratio = contrast(appearance.highlight, appearance.actionInk);
      const rawRatio = contrast(raw.background, raw.ink);
      assert.ok(rawRatio >= 4.5, id + " raw input contrast " + rawRatio);
      assert.ok(ratio >= 4.5, id + " action contrast " + ratio);
      assert.equal(
        appearance.scheme,
        luminance(appearance.panel) > 0.25 ? "light" : "dark",
        id + " color scheme",
      );
      const notes = dialog.locator(".sb-score .sb-focus");
      const full = await notes.getAttribute("d");
      assert.ok(full, id + " note preview");
      await dialog.getByTitle("Most recognizable part").click();
      assert.notEqual(await notes.getAttribute("d"), full, id + " selected hook");
      await dialog.getByText("Full arrangement", { exact: true }).click();
      assert.equal(await notes.getAttribute("d"), full, id + " restored arrangement");
      await search.press("b");
      assert.equal(await search.inputValue(), "b", id + " type in search");
      assert.equal(
        await monitor.getAttribute("aria-pressed"),
        "true",
        id + " no bypass while typing",
      );
      await search.fill("No matching song here");
      await dialog.getByText("No matching songs").waitFor();
      await button("Clear song search").click();
      assert.equal(await search.inputValue(), "", id + " clear search");
      assert.ok(await search.evaluate((el) => el === document.activeElement), id + " search focus");
      await search.fill("Sweet Dreams");
      assert.equal(await dialog.locator('input[name="song"]').count(), 1);
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        for (const tab of ["Catalog", "Mix", "Reference"]) {
          await dialog.getByRole("tab", { name: tab }).click();
          const clipped = await dialog.evaluate((el) => {
            const area = el.getBoundingClientRect();
            const nodes = [
              el,
              ...el.querySelectorAll(
                ".sb-toolbar,.sb-tabs,.sb-panel,.sb-songs,.sb-editor,button,fieldset,.sb-action",
              ),
            ].filter((n) => n.clientWidth);
            const play = el.querySelector(".sb-catalog .sb-primary")?.getBoundingClientRect();
            const blocked =
              play?.width &&
              !document
                .elementFromPoint(play.x + play.width / 2, play.y + play.height / 2)
                ?.closest(".sb-primary");
            return [
              ...(play?.width && (blocked || play.top < area.top || play.bottom > area.bottom - 8)
                ? ["Play take"]
                : []),
              ...(area.left < 0 ||
              area.top < 0 ||
              area.right > innerWidth + 0.5 ||
              area.bottom > innerHeight + 0.5
                ? ["window"]
                : []),
              ...nodes
                .filter((n) => n.scrollWidth > n.clientWidth + 1)
                .map((n) => n.className || n.tagName),
            ];
          });
          assert.deepEqual(clipped, [], id + " " + width + " " + tab);
        }
      }
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      assert.ok(await songs.evaluate((el) => el === document.activeElement), id + " restore focus");
      results.push({
        id,
        scheme: appearance.scheme,
        accent: appearance.accent,
        contrast: ratio,
        rawContrast: rawRatio,
        layouts: sizes.length * 3,
      });
      console.log("PASS", id, appearance.scheme, appearance.accent);
    }
  } finally {
    await page.context().close();
  }
  return results;
};
