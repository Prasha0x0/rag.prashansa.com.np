import * as THREE from "three";

/** Choose one orthographic view of the four measured PCA points. Every
 * candidate uses a rigid rotation, one common scale and a translation. */
export function arrangeLift(
  points: readonly (readonly number[])[],
  feet: number[],
  labelWidths: number[],
  width: number,
  height: number,
  top = 0,
  bottom = 0,
) {
  const freeHeight = Math.max(80, height - top - bottom);
  const centreY = top + freeHeight * 0.26;
  const portrait = width / height < 0.89;
  const vectors = points.map((p) => new THREE.Vector3().fromArray(p));
  const vertical = new THREE.Vector3(0, 1, 0);
  let best: THREE.Vector2[] = [],
    lowest = Infinity;
  // Sample viewing directions on a sphere. Try aligning each pair of lamps
  // with the horizontal so both short and long geographic threads can read.
  for (let i = 0; i < 48; i++) {
    const y = (2 * (i + 0.5)) / 48 - 1,
      radius = Math.sqrt(1 - y * y),
      angle = i * 2.399963;
    const normal = new THREE.Vector3(
      radius * Math.cos(angle),
      y,
      radius * Math.sin(angle),
    );
    const right = new THREE.Vector3()
      .crossVectors(vertical, normal)
      .normalize();
    const up = new THREE.Vector3().crossVectors(normal, right);
    const view = vectors.map((p) => new THREE.Vector2(p.dot(right), p.dot(up)));
    for (const [a, b] of [
      [1, 2],
      [1, 3],
      [2, 3],
    ]) {
      const axis = view[b].clone().sub(view[a]);
      if (feet[b - 1] < feet[a - 1]) axis.negate();
      for (const tilt of [-0.14, 0, 0.14]) {
        const roll = tilt - axis.angle(),
          cos = Math.cos(roll),
          sin = Math.sin(roll);
        const rotated = view.map(
          (p) =>
            new THREE.Vector2(p.x * cos - p.y * sin, p.x * sin + p.y * cos),
        );
        const box = new THREE.Box2().setFromPoints(rotated);
        const centre = box.getCenter(new THREE.Vector2()),
          span = box.getSize(new THREE.Vector2());
        const scale = Math.min(
          ((portrait ? 0.72 : 0.76) * width) / Math.max(1e-8, span.x),
          Math.min(0.3 * height, 0.43 * freeHeight) / Math.max(1e-8, span.y),
        );
        const screen = rotated.map(
          (p) =>
            new THREE.Vector2(
              width * 0.51 + (p.x - centre.x) * scale,
              centreY - (p.y - centre.y) * scale,
            ),
        );
        const xs = screen.slice(1).map((p) => p.x);
        let cost =
          5 * Math.max(0, width * 0.7 - Math.max(...xs) + Math.min(...xs));
        for (let j = 1; j < 4; j++) {
          cost += Math.abs(screen[j].x - feet[j - 1]) * 0.1;
          for (let k = 0; k < j; k++) {
            const dx = screen[j].x - screen[k].x,
              dy = screen[j].y - screen[k].y;
            const separation =
              k === 0
                ? portrait
                  ? 49
                  : 75
                : (labelWidths[j - 1] + labelWidths[k - 1]) / 2 + 12;
            cost +=
              width *
              4 *
              Math.max(
                0,
                1 - Math.hypot(dx / separation, dy / (portrait ? 55 : 65)),
              );
            if (k > 0 && dx * (feet[j - 1] - feet[k - 1]) < 0)
              cost += width * 0.16;
          }
        }
        if (cost < lowest) {
          lowest = cost;
          best = screen;
        }
      }
    }
  }
  return best;
}
