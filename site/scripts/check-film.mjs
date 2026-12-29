import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { withBrowser } from "./preview.mjs";
const film = JSON.parse(await readFile("src/data/film.json"));
const seek = (page, t) => page.evaluate((t) => window.__film.seek(t), t);
await withBrowser(async (origin, browser) => {
  const errors = [];
  const page = await browser.newPage({
    viewport: { width: 320, height: 568 },
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
  });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(origin + "/?film=0");
  await page.waitForFunction(() => window.__film);
  const opening = page.locator(".film-ask:visible");
  assert.equal(await opening.locator("[lang=ne]").textContent(), film.questions[0].question);
  assert.equal(await opening.locator(".question-gloss").textContent(), "How high is Thorong La pass?");
  assert.ok(await page.getByRole("combobox", { name: "Film question" }).isVisible());
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
    { width: 1024, height: 768 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    for (const question of film.questions) {
      await page.selectOption("#take", question.id);
      await seek(page, 13.4);
      assert.equal(
        await page.locator("#film").getAttribute("data-tier"),
        "scene",
      );
      const ticks = page.locator(
        ".relief-notes:not(.still-notes) .relief-tick:visible",
      );
      assert.deepEqual(
        await ticks.locator("small").allTextContents(),
        question.hits.map((h) => "Distance " + h.distance.toFixed(3)),
      );
      const boxes = await ticks.evaluateAll((nodes) =>
        nodes.map((n) => n.getBoundingClientRect().toJSON()),
      );
      const obstacles = await page
        .locator(".film-copy,.mast,.transport")
        .evaluateAll((nodes) =>
          nodes.map((n) => n.getBoundingClientRect().toJSON()),
        );
      boxes.forEach((a, i) => {
        assert.ok(
          a.left >= 0 &&
            a.right <= viewport.width &&
            a.top >= 0 &&
            a.bottom <= viewport.height,
        );
        for (const b of [...boxes.slice(0, i), ...obstacles])
          assert.ok(
            a.right <= b.left ||
              a.left >= b.right ||
              a.top >= b.bottom ||
              a.bottom <= b.top,
            question.id + " label collision at " + viewport.width,
          );
      });
      await seek(page, 19.3);
      const source = page.locator(".relief-answer:visible a");
      const best = film.facts.find((f) => f.id === question.hits[0].id);
      assert.equal(await source.getAttribute("href"), best.sources[0].url);
      assert.ok(
        await source.evaluate((a) => {
          const r = a.getBoundingClientRect();
          return (
            document
              .elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
              ?.closest("a") === a
          );
        }),
        question.id + " source occluded",
      );
      await source.focus();
      assert.ok(await source.evaluate((a) => a === document.activeElement));
      await seek(page, 23.6);
      assert.equal(await page.locator(".relief-answer:visible").count(), 0);
    }
  }
  await page.close();
  const direct = await browser.newPage({
    viewport: { width: 960, height: 540 },
  });
  await direct.addInitScript(() => {
    delete globalThis.OffscreenCanvas;
    delete globalThis.createImageBitmap;
    delete HTMLCanvasElement.prototype.transferControlToOffscreen;
  });
  await direct.goto(origin + "/?film=13.4");
  await direct.waitForSelector('#film[data-tier="scene"] .relief-tick:visible');
  await direct.close();
  for (const webgl of [true, false]) {
    const p = await browser.newPage({
      colorScheme: webgl ? "dark" : "light",
      reducedMotion: "reduce",
      viewport: { width: 390, height: 844 },
    });
    if (!webgl)
      await p.addInitScript(() => {
        delete globalThis.OffscreenCanvas;
        delete HTMLCanvasElement.prototype.transferControlToOffscreen;
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...args) {
          return type.includes("webgl") ? null : get.call(this, type, ...args);
        };
      });
    await p.goto(origin);
    await p.waitForSelector('#film[data-tier="stills"]');
    await p.waitForFunction(
      () => document.querySelector("#film-time").valueAsNumber > 0.2,
    );
    await p.locator("[data-play]").focus();
    await p.keyboard.press("Enter");
    await p.getByRole("button", { name: "Play film", exact: true }).waitFor();
    for (const q of film.questions) {
      await p.selectOption("#take", q.id);
      await p.locator("#film-time").evaluate(el => {
        el.value = 13.4;
        el.dispatchEvent(new Event("input"));
      });
      const labels = p.locator(".still-notes.located:not([hidden]) .relief-tick");
      await labels.first().waitFor();
      assert.deepEqual(await labels.locator("small").allTextContents(),
        q.hits.map(h => "Distance " + h.distance.toFixed(3)));
      for (const [width, height] of [[320, 568], [1440, 900], [390, 844]]) {
        await p.setViewportSize({ width, height });
        const poster = p.locator(`.film-stills img[src*="/${q.id}/${width > height ? 'desktop' : 'phone'}"][data-chapter="2"]`);
        await poster.waitFor();
        assert.deepEqual(await poster.evaluate(img => {
          const bounds = img.getBoundingClientRect();
          return [bounds.width, bounds.height, getComputedStyle(img).objectFit];
        }), [width, height, "cover"]);
        await p.waitForFunction(() => {
          const ticks = [...document.querySelectorAll(".still-notes.located:not([hidden]) .relief-tick")];
          const copy = document.querySelector(".film-copy").getBoundingClientRect();
          const controls = document.querySelector(".transport").getBoundingClientRect();
          const boxes = ticks.map(tick => tick.getBoundingClientRect());
          return boxes.length === 3 && boxes.every((b, i) =>
            b.left >= 0 && b.right <= innerWidth && b.top >= copy.bottom && b.bottom <= controls.top &&
            boxes.slice(0, i).every(a =>
              a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom),
          );
        });
      }
      await p.locator("#film-time").evaluate((el) => {
        el.value = 19.3;
        el.dispatchEvent(new Event("input"));
      });
      await p.waitForFunction(
        ({ id, file }) =>
          [...document.querySelectorAll(".film-stills img")].some(
            (img) =>
              img.currentSrc.includes(id + "/" + file) &&
              img.naturalWidth &&
              img.style.opacity === "1",
          ),
        { id: q.id, file: webgl ? "phone-4.jpg" : "phone-day-4.jpg" },
      );
      assert.equal(
        await p
          .locator(".still-notes .relief-answer:visible a")
          .getAttribute("href"),
        film.facts.find((f) => f.id === q.hits[0].id).sources[0].url,
      );
    }
    await p.close();
  }
  assert.deepEqual(errors, []);
  console.log(
    "Live seeks, 3 ranked labels and source links across 4 sizes. Reduced-motion autoplay, keyboard pause, software and missing WebGL fallbacks passed.",
  );
});
