import assert from "node:assert/strict";
import sharp from "sharp";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { withBrowser } from "./preview.mjs";
import { chapters } from "../src/scene/timeline.ts";
const out = process.argv[2] || "reports";
await mkdir(out, { recursive: true });
const sheet = [],
  row = [];
await withBrowser(async (origin, browser) => {
  for (const [index, viewport] of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ].entries()) {
    const page = await browser.newPage({
      viewport,
      colorScheme: "dark",
      deviceScaleFactor: 1,
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(origin + "/");
    await page.evaluate(() => document.fonts.ready);
    const opening = await page.screenshot();
    if (!index) row.push(opening);
    await page.goto(origin + "/?film=0");
    await page.waitForFunction(() => window.__film);
    for (const [i, c] of chapters.entries()) {
      await page.evaluate((t) => window.__film.seek(t), c.still);
      assert.equal(
        await page.locator("#film").getAttribute("data-tier"),
        "scene",
      );
      const image = await page.screenshot();
      sheet.push({ image, label: c.name });
      if (!index && i < 4) row.push(image);
    }
    for (const route of ["/lab/", "/facts/", "/paper/", "/about/", "/404"]) {
      await page.goto(origin + route);
      await page.evaluate(() => document.fonts.ready);
      if (route === "/lab/") {
        await page.locator("#space").click();
        await page.locator("#lab-stage .relief-tick:visible").first().waitFor();
      }
      sheet.push({ image: await page.screenshot(), label: route });
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
});
const tiles = [];
for (const [i, { image, label }] of sheet.entries()) {
  const left = (i % 5) * 300,
    top = Math.floor(i / 5) * 220;
  tiles.push({
    input: await sharp(image)
      .resize(300, 196, { fit: "contain", background: "#182033" })
      .png()
      .toBuffer(),
    left,
    top,
  });
  const caption = Buffer.from(
    '<svg width="300" height="24"><text x="10" y="16" fill="#f5e5ca" font-size="13" font-family="sans-serif">' +
      label +
      "</text></svg>",
  );
  tiles.push({ input: caption, left, top: top + 196 });
}
await sharp({
  create: { width: 1500, height: 880, channels: 3, background: "#182033" },
})
  .composite(tiles)
  .jpeg({ quality: 84 })
  .toFile(join(out, "sheet.jpg"));
const strip = await Promise.all(
  row.map(async (image, i) => ({
    input: await sharp(image).resize(320, 200).png().toBuffer(),
    left: 320 * i,
    top: 0,
  })),
);
assert.equal(strip.length, 5);
await sharp({
  create: { width: 1600, height: 200, channels: 3, background: "#182033" },
})
  .composite(strip)
  .jpeg({ quality: 88 })
  .toFile(join(out, "row.jpg"));
console.log(
  "Captured 20 film and page views, and five equal first-screen tiles.",
);
