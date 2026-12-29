/** Compact cartographic names. The answer and transcript keep the full names. */
const shortNames: Record<string, string> = {
  "Upper Tamakoshi Hydroelectric Project": "Upper Tamakoshi",
  "Gorkha earthquake epicentre": "Gorkha epicentre",
  "Annapurna Conservation Area": "Annapurna",
  "Sagarmatha National Park": "Sagarmatha",
  "Koshi Tappu Wildlife Reserve": "Koshi Tappu",
  "Gautam Buddha International Airport": "Gautam Buddha airport",
  "Tribhuvan International Airport": "Tribhuvan airport",
};
export function lampName(fact: {
  place?: { name: string } | null;
  topic: string;
}) {
  const name = fact.place?.name ?? fact.topic;
  return shortNames[name] ?? name;
}

type Box = { x: number; y: number; w: number; h: number };
function intersects(a: Box, b: Box) {
  return (
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  );
}
export function placeLabels(
  pins: { x: number; y: number }[],
  sizes: { w: number; h: number }[],
  width: number,
  top: number,
  bottom: number,
  question?: { x: number; y: number },
) {
  const occupied: Box[] = pins.map(({ x, y }) => ({
    x: x - 10,
    y: y - 10,
    w: 20,
    h: 20,
  }));
  if (question)
    occupied.push({ x: question.x - 22, y: question.y - 22, w: 44, h: 44 });
  return pins.map(({ x, y }, i) => {
    const { w, h } = sizes[i];
    let best: Box | undefined,
      lowest = Infinity;
    // Try beside, above and below the flame. Keep names in frame even when
    // two nearby PCA points project to the same column on a narrow phone.
    for (const yOffset of [
      16,
      -h - 16,
      -h / 2,
      h + 22,
      -2 * h - 22,
      2 * h + 28,
    ]) {
      for (const xOffset of [-w / 2, 15, -w - 15]) {
        const box = {
          x: Math.max(3, Math.min(width - w - 3, x + xOffset)),
          y: Math.max(top, Math.min(bottom - h, y + yOffset)),
          w,
          h,
        };
        const collisions = occupied.filter((other) =>
          intersects(box, other),
        ).length;
        const cost =
          collisions * 10000 + Math.hypot(box.x + w / 2 - x, box.y + h / 2 - y);
        if (cost < lowest) {
          best = box;
          lowest = cost;
        }
      }
    }
    occupied.push(best!);
    return best!;
  });
}
