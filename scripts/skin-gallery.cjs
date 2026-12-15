// Optional offline evidence for the Winamp matrix. Reuse its isolated browser and fixtures.
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const assert = require("node:assert/strict");

const names = {
  "super-mario-gb": "Super Mario Land GB",
  "microchip-2": "Microchip 2",
  "bvamp-se": "BVAmp SE",
  "winamp-base-291": "Winamp 2.91 Classic",
  "pip-boy-2000": "Fallout Pip-Boy 2000",
  "deus-ex-amp": "Deus Ex Amp",
  "zelda-amp-3": "Zelda Amp 3",
};
async function capture(browser, skins, environment, open, phone) {
  const page = await environment(
    browser,
    phone
      ? {
          viewport: { width: 320, height: 693 },
          hasTouch: true,
          isMobile: true,
          deviceScaleFactor: 1,
        }
      : {},
  );
  try {
    for (const skin of skins) {
      const { id } = skin;
      await open(page, id);
      const title = page.locator(".wsz-title-art");
      assert.equal(await title.count(), 1);
      assert.equal(await title.evaluate((el) => el.naturalHeight), 14 + (skin.crop?.height || 0));
      const first = page.locator("[data-rack-module]").first(),
        toggle = first.getByRole("switch");
      const views = (skin[phone ? "phone" : "desktop"] = {});
      for (const state of ["on", "off"]) {
        if (state === "off") {
          if (phone) await toggle.tap();
          else await toggle.click();
          await first.getByRole("switch", { checked: false }).waitFor();
          await toggle.evaluate((el) => el.blur());
          await page.mouse.move(1, 1);
          await page.evaluate(() => {
            window.scrollTo(0, 0);
            document.querySelector(".rack-module-strip").scrollLeft = 0;
            document.querySelectorAll(".rack-well,main").forEach((el) => (el.scrollTop = 0));
          });
          await page.waitForTimeout(265);
        }
        assert.equal((await toggle.textContent()).trim(), state.toUpperCase());
        assert.equal(await toggle.getAttribute("aria-checked"), String(state === "on"));
        const shot = await page.screenshot({
          type: "png",
          animations: "disabled",
          fullPage: phone,
        });
        const shotWidth = shot.readUInt32BE(16),
          shotHeight = shot.readUInt32BE(20);
        assert.equal(shotWidth, phone ? 320 : 1366);
        const geom = await toggle.boundingBox();
        assert.ok(geom.y + geom.height < shotHeight && geom.y > 0, "Switch outside image");
        if (views.height) assert.equal(shotHeight, views.height);
        views.height = shotHeight;
        views[state] = await page.evaluate(async (data) => {
          const img = new Image();
          img.src = "data:image/png;base64," + data;
          await img.decode();
          const canvas = document.createElement("canvas");
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
          canvas.getContext("2d").drawImage(img, 0, 0);
          return canvas.toDataURL("image/webp", 0.975);
        }, shot.toString("base64"));
        if (!phone)
          skin[state] =
            "data:image/png;base64," +
            (await toggle.screenshot({ animations: "disabled" })).toString("base64");
      }
      if (!phone) {
        skin.header = await title.getAttribute("src");
        assert.ok(skin.header.startsWith("data:image/"));
        await page.getByRole("button", { name: "Themes", exact: true }).click();
        await page.getByRole("button", { name: "Skin details", exact: true }).click();
        const player = page.getByAltText("Original Winamp player artwork");
        await player.evaluate((el) => el.decode());
        skin.original = await player.getAttribute("src");
        assert.ok(skin.original.startsWith("data:image/"));
        const sameTitle = await player.evaluate((image) => {
          const canvas = document.createElement("canvas");
          canvas.width = 275;
          canvas.height = 14;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(image, 0, 0);
          const a = canvas.toDataURL();
          ctx.clearRect(0, 0, 275, 14);
          ctx.drawImage(document.querySelector(".wsz-title-art"), 0, 0);
          return (
            image.naturalWidth === 275 && image.naturalHeight === 116 && canvas.toDataURL() === a
          );
        });
        assert.ok(sameTitle, "Unmatched title " + id);
      }
    }
  } finally {
    await page.context().close();
  }
}
async function verify(browser, target, orig) {
  for (const width of [1366, 320, 390, 768, 1024, 1440]) {
    const phone = width < 768,
      height = { 320: 693, 390: 844, 768: 1024, 1024: 660, 1366: 768, 1440: 900 }[width];
    const ctx = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: 1,
      isMobile: phone,
      hasTouch: phone,
      serviceWorkers: "block",
      reducedMotion: "reduce",
    });
    const errors = [];
    await ctx.route("**/*", (r) => {
      const url = r.request().url();
      if (url === target) return r.continue();
      errors.push(url.slice(0, 100));
      return r.abort();
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(4500);
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text().slice(0, 100));
    });
    await page.goto(target);
    async function check(mode, power, i) {
      const out = await page.evaluate(async () => {
        await Promise.all(
          [...document.images]
            .filter((el) => el.getBoundingClientRect().width > 0)
            .map((img) => img.decode()),
        );
        const shot = document.querySelector("#shot");
        return {
          width: document.documentElement.scrollWidth,
          actual: innerWidth,
          checked: document.querySelector(".skin[aria-pressed=true] .name").textContent,
          source: shot.src.length,
          shotW: shot.naturalWidth,
          shotH: shot.naturalHeight,
          caption: document.querySelector("#caption").textContent,
        };
      });
      assert.equal(
        out.width,
        out.actual,
        "overflow " + [width, mode, power, i, out.width, out.actual],
      );
      assert.equal(out.checked, orig[i].name);
      if (mode !== "art") {
        assert.equal(out.shotW, mode === "desktop" ? 1366 : 320);
        assert.equal(out.shotH, orig[i][mode].height);
        assert.equal(out.source, orig[i][mode][power].length);
        assert.ok(out.caption.includes(power === "on" ? "enabled" : "bypassed"));
      }
    }
    const action = async (sel) => {
      const l = page.locator(sel);
      if (phone) await l.tap();
      else await l.click();
    };
    await check(phone ? "phone" : "desktop", "on", 0);
    if (phone) {
      await action("#jump");
      await action("[data-power=off]");
      const pos = await page.evaluate(() => {
        const r = document.querySelector("#shot").getBoundingClientRect();
        return [
          r.top + r.height * 0.66,
          document.querySelector(".tools").getBoundingClientRect().bottom,
        ];
      });
      assert.ok(pos[0] < height && pos[0] > pos[1], "first effect in viewport");
      await action("[data-power=on]");
      await page.evaluate(() => window.scrollTo(0, 0));
    }
    await action("#zoom");
    await page.locator("#large").evaluate((el) => el.decode());
    for (const s of ["4", "0", "2", "1"]) {
      await action('[data-size="' + s + '"]');
      const d = await page
        .locator("#large")
        .evaluate((el) => [
          el.clientWidth,
          el.naturalWidth,
          el.clientHeight,
          el.closest("#viewport").clientHeight,
        ]);
      if (s === "0") assert.ok(d[0] <= width && d[2] <= d[3]);
      else assert.equal(d[0], d[1] * +s);
    }
    await page.keyboard.press("Escape");
    await page.locator("#viewer").waitFor({ state: "hidden" });
    if (!phone) assert.equal(await page.evaluate(() => document.activeElement.id), "zoom");
    await action("#notes");
    await action("#results .close");
    await action("[data-view=art]");
    await check("art", "on", 0);
    await action('.enlarge[data-title="Winamp player"]');
    await page.locator("#large").evaluate((el) => el.decode());
    await action("#viewer .close");
    if ([1366, 320].includes(width)) {
      for (const [i, skin] of orig.entries()) {
        if (phone) await page.selectOption("#selector", String(i));
        else await page.locator(".skin").nth(i).click();
        await check("art", "on", i);
        for (const mode of ["phone", "desktop"]) {
          await action("[data-view=" + mode + "]");
          for (const power of ["on", "off"]) {
            await action("[data-power=" + power + "]");
            await check(mode, power, i);
          }
        }
        await action("[data-view=art]");
      }
      await action("#next");
      await check("art", "on", 0);
      await action("#prev");
      await check("art", "on", orig.length - 1);
      if (!phone) {
        await page.keyboard.press("ArrowRight");
        await check("art", "on", 0);
      }
    }
    assert.deepEqual(errors, []);
    console.log(
      width +
        "x" +
        height +
        " passed, " +
        ([1366, 320].includes(width) ? "all " + orig.length * 4 + " images, " : "") +
        "artwork, switch, zoom, close, offline",
    );
    await ctx.close();
  }
}

module.exports = async function gallery(
  browser,
  { environment, open, heights, selections, report, sizes },
) {
  const ids = Object.keys(heights).sort(
    (a, b) =>
      Number(selections[b].kind === "museum") - Number(selections[a].kind === "museum") ||
      Number(b === "ubuntu-green") - Number(a === "ubuntu-green"),
  );
  const skins = ids.map((id) => {
    const height = heights[id] - 14;
    const y = height === 45 ? 69 : height === 40 ? 76 : 14;
    const crop = height ? { x: 0, y, width: 275, height } : null;
    const name = names[id] || selections[id].name;
    assert.ok(name, id);
    return {
      id,
      name,
      crop,
      museum: selections[id].kind === "museum",
      checks: report.layouts.filter((row) => row.skin === id).length,
    };
  });
  for (const phone of [false, true]) await capture(browser, skins, environment, open, phone);
  assert.equal(report.failures.length, 0);
  const total = report.layouts.length + report.extraLayouts.length;
  const museums = skins.filter((s) => s.museum).length;
  const fields = {
    TOTAL: total,
    GROUPS: report.interactions.length,
    SIZES: sizes.map(([w, h]) => w + " × " + h).join(", "),
    TESTS: report.interactions.map((test) => "<li>" + test + "</li>").join(""),
    SKINS: JSON.stringify(skins).replaceAll("<", "\\u003c"),
    LOGO:
      "data:image/svg+xml;base64," + fs.readFileSync("public/art/racksmith.svg").toString("base64"),
    CORE: report.layouts.length,
    EXTRA: report.extraLayouts.length,
    COUNT: String(ids.length).padStart(2, "0"),
    NUMBER: ids.length,
    WIDTHS: sizes.length,
    DESCRIPTION:
      ids.length -
      museums +
      " bundled skins" +
      (museums ? " and " + museums + " local Museum files" : ""),
  };
  const html = fs
    .readFileSync(path.join(__dirname, "skin-gallery.html"), "utf8")
    .replace(/__([A-Z]+)__/g, (_, key) => {
      assert.ok(Object.hasOwn(fields, key), key);
      return fields[key];
    });
  const target = path.resolve("output/skin-checks.html");
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, html);
  await verify(browser, pathToFileURL(target).href, skins);
  report.gallery = { images: skins.length * 4, matchedTitleStrips: skins.length, widths: 6 };
};
