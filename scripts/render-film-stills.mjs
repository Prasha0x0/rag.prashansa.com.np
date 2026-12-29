/** Render fallback art through the same site, camera and exporter as playback. */
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { withBrowser, site } from "../site/scripts/preview.mjs";
import { chapters } from "../site/src/scene/timeline.ts";
const film = JSON.parse(await readFile(join(site, "src/data/film.json")));
const positions = {};
const out = join(site, "public/film-stills");
await withBrowser(async (origin, browser) => {
  const page = await browser.newPage({
    colorScheme: "dark",
    deviceScaleFactor: 1,
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (e) => {
    if (e.type() === "error") errors.push(e.text());
  });
  // A first render has no chapter photographs yet. Only the WebGL canvas
  // supplies art in this export. Skip the poster image until it exists.
  await page.route("**/film-stills/**", route => route.fulfill({status:204}));
  await page.goto(origin + "/?film=0");
  await page.waitForFunction(() => window.__film);
  await page.evaluate(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(
      ".mast,.transport,.film-copy,.film-path,.relief-notes,.film-poster,.film-stills{visibility:hidden!important}",
    );
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  });
  async function frame(t) {
    await page.evaluate((t) => window.__film.seek(t), t);
    assert.equal(
      await page.locator("#film").getAttribute("data-tier"),
      "scene",
    );
  }
  for (const theme of ["dark", "light"]) {
    if (theme === "light")
      await page.locator("#theme-toggle").evaluate((button) => button.click());
    for (const [name, width, height] of [
      ["desktop", 1200, 675],
      ["phone", 390, 844],
    ]) {
      await page.setViewportSize({ width, height });
      for (const q of film.questions) {
        await page.locator("#take").evaluate((el, id) => {
          el.value = id;
          el.dispatchEvent(new Event("change"));
        }, q.id);
        const dir = join(out, q.id);
        await mkdir(dir, { recursive: true });
        for (const [i, c] of chapters.entries()) {
          await frame(c.still);
          if (i === 2 && theme === "dark") {
            positions[q.id] ??= {};
            const pins = await page.locator(".relief-notes:not(.still-notes) .relief-tick")
              .evaluateAll(nodes => nodes.map(n => ({x:Number(n.dataset.lampX), y:Number(n.dataset.lampY)})));
            assert.equal(pins.length,3);
            assert.ok(pins.every(p => p.x>0 && p.x<1 && p.y>0 && p.y<1));
            const query = await page.locator(".relief-notes:not(.still-notes) .relief-ranks")
              .evaluate(el => ({x:Number(el.dataset.queryX),y:Number(el.dataset.queryY)}));
            positions[q.id][name] = {pins,query};
          }
          await page.screenshot({
            type: "jpeg",
            quality: 88,
            path: join(
              dir,
              name + (theme === "light" ? "-day" : "") + "-" + (i + 1) + ".jpg",
            ),
          });
        }
      }
    }
  }
  await page.locator("#theme-toggle").evaluate((button) => button.click());
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.locator("#take").evaluate((el, id) => {
    el.value = id;
    el.dispatchEvent(new Event("change"));
  }, film.questions[0].id);
  await page.evaluate(() => {
    const sharing = new CSSStyleSheet();
    sharing.replaceSync(`
      #film .film-copy {visibility:visible!important}
      #film .film-copy :is(.take,select) {display:none!important}
    `);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sharing];
  });
  await frame(0);
  await page.evaluate(() => document.fonts.ready);
  const social = await page.screenshot({ type: "png" });
  await writeFile(join(out, "positions.json"), JSON.stringify(positions));
  await writeFile(join(site, "public/og.png"), social);
  await writeFile(join(site, "../figures/social.png"), social);
  assert.deepEqual(errors, []);
  console.log(
    "Rendered " +
      chapters.length * 4 * film.questions.length +
      " chapter stills and the social figure.",
  );
});
