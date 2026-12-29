import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { chapters } from "../src/scene/timeline.ts";

test("each film take has current chapter art, separated lamps and a visible red question", async () => {
  const film = JSON.parse(await readFile("src/data/film.json"));
  const positions = JSON.parse(
    await readFile("public/film-stills/positions.json"),
  );
  assert.deepEqual(
    Object.keys(positions).sort(),
    film.questions.map((q) => q.id).sort(),
  );
  for (const { id } of film.questions) {
    for (const [shape, width, height] of [
      ["desktop", 1200, 675],
      ["phone", 390, 844],
    ]) {
      const { pins, query } = positions[id][shape];
      const xs = pins.map((p) => p.x);
      assert(Math.max(...xs) - Math.min(...xs) > 0.45, id + " lamp spread");
      for (const theme of ["", "-day"]) {
        const photos = chapters.map((_, i) =>
          sharp(`public/film-stills/${id}/${shape}${theme}-${i + 1}.jpg`),
        );
        for (const photo of photos) {
          const metadata = await photo.metadata();
          assert.equal(metadata.width, width);
          assert.equal(metadata.height, height);
        }
        const left = Math.round(query.x * width) - 20,
          top = Math.round(query.y * height) - 20;
        const pixels = await photos[2]
          .extract({ left, top, width: 40, height: 40 })
          .removeAlpha()
          .raw()
          .toBuffer();
        let red = 0;
        for (let k = 0; k < pixels.length; k += 3) {
          if (
            pixels[k] > 170 &&
            pixels[k] > 1.95 * pixels[k + 1] &&
            pixels[k + 1] < 110 &&
            pixels[k + 2] < 105
          )
            red++;
        }
        assert(red > 40, id + " red question in " + shape + theme);
      }
    }
  }
});
