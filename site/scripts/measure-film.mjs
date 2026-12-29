import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { withBrowser } from "./preview.mjs";

const files = await readdir("dist/_astro");
const bundle = files.find((file) => /^scene\..+\.js$/.test(file));
const data = JSON.parse(await readFile("src/data/film.json"));
await withBrowser(async (origin, browser) => {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  await page.route("**/frame-check", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<main id="film"><canvas width="960" height="540"></canvas></main>',
    }),
  );
  await page.goto(origin + "/frame-check");
  const result = await page.evaluate(
    async ({ bundle, data }) => {
      const { createScene } = await import("/_astro/" + bundle);
      const canvas = document.querySelector("canvas");
      const film = createScene(canvas, data);
      await film.ready;
      film.setQuality({ detail: "low", pixelRatio: 0.7 });
      film.resize(960, 540);
      const gl = canvas.getContext("webgl2");
      const pixel = new Uint8Array(4);
      const draw = (time) => {
        const begin = performance.now();
        film.seek(time);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        return performance.now() - begin;
      };
      const times = Array.from({ length: 50 }, (_, i) => i + 0.5).map(
        (t) => t / 2,
      );
      times.forEach(draw);
      const ms = times.map(draw).sort((a, b) => a - b);
      film.dispose();
      return {
        samples: ms.length,
        median: ms[25],
        p95: ms[47],
        max: ms.at(-1),
      };
    },
    { bundle, data },
  );
  console.log(
    "960 × 540 CSS pixels, low detail, synchronous GPU readback (ms)",
    result,
  );
  assert(result.max < 60, "A measured frame exceeded 60 ms");
});
