import type { Fact, Query } from "../scene/renderer";
import { lampName, placeLabels } from "../scene/label";

export function labDiagram(facts: Fact[], query: Query, time: number) {
  const located = facts.flatMap((f) => (f.place ? [f.place] : []));
  const west = Math.min(...located.map((p) => p.lon));
  const east = Math.max(...located.map((p) => p.lon));
  const south = Math.min(...located.map((p) => p.lat));
  const north = Math.max(...located.map((p) => p.lat));
  const register = facts
    .filter((f) => !f.place)
    .sort((a, b) => a.topic.localeCompare(b.topic, "en") || a.id - b.id);
  const slots = new Map(register.map((f, i) => [f.id, i]));
  const points = [
    query.point,
    ...query.hits.map((h) => facts.find((f) => f.id === h.id)!.point),
  ];
  const extent = (k: number) => [
    Math.min(...points.map((p) => p[k])),
    Math.max(...points.map((p) => p[k])),
  ];
  const [xmin, xmax] = extent(0), [ymin, ymax] = extent(1);
  function project(p: readonly number[]) {
    return [
      160 + (280 * (p[0] - xmin)) / Math.max(0.0001, xmax - xmin),
      100 - (75 * (p[1] - ymin)) / Math.max(0.0001, ymax - ymin),
    ];
  }
  const lift = Math.max(0, Math.min(1, (time - 9) / 3));
  const coord = (value: number) => value.toFixed(2);
  const circle = (x: number, y: number, radius: number, color: string) =>
    `<circle cx="${coord(x)}" cy="${coord(y)}" r="${radius}" fill="${color}"/>`;
  const backdrop: string[] = [];
  const pins: { x: number; y: number }[] = [];
  const [qx, qy] = project(query.point);
  const approach = Math.max(0, Math.min(1, (time - 5.65) / 3.35));
  const question = { x: qx, y: 270 + approach * (qy - 270) };
  const marks = facts.flatMap((f) => {
    const slot = slots.get(f.id) ?? 0;
    const [homeX, homeY] = f.place
      ? [
          24 + (552 * (f.place.lon - west)) / (east - west),
          265 - (135 * (f.place.lat - south)) / (north - south),
        ]
      : [24 + (552 * (slot % 48)) / 47, 300 + 5 * Math.floor(slot / 48)];
    const rank = query.hits.findIndex((h) => h.id === f.id);
    if (rank < 0) {
      backdrop.push(`M${coord(homeX - 2)} ${coord(homeY)}a2 2 0 1 0 4 0a2 2 0 1 0-4 0Z`);
      return [];
    }
    const [px, py] = project(f.point);
    const move = rank === 0 && time > 16 ? Math.max(0, 1 - (time - 16) / 2.2) : lift;
    const x = homeX + move * (px - homeX), y = homeY + move * (py - homeY);
    pins[rank] = { x, y };
    return [
      `<line x1="${coord(homeX)}" y1="${coord(homeY)}" x2="${coord(x)}" y2="${coord(y)}" stroke="#e4b76a"/>`,
      ...(lift > 0 ? [`<line x1="${coord(question.x)}" y1="${coord(question.y)}" x2="${coord(x)}" y2="${coord(y)}" stroke="#e4b76a" stroke-opacity="${coord(move)}"/>`] : []),
      circle(x, y, rank === 0 ? 8 : 5, "#ffd588"),
    ];
  });
  if (approach > 0) marks.push(circle(question.x, question.y, 8, "#ee695a"));
  const labels = query.hits.map(({ id }, rank) =>
    (rank + 1) + " · " + lampName(facts.find(f => f.id === id)!));
  const sizes = labels.map((label) => ({ w: Math.min(510, 16 + 12 * label.length), h: 34 }));
  const ranks = placeLabels(pins, sizes, 600, 0, 340,
    approach > 0 ? question : undefined).map(({ x, y }, rank) => {
    const pin = pins[rank];
    const { w, h } = sizes[rank];
    const label = labels[rank].replaceAll("&", "&amp;").replaceAll("<", "&lt;");
    return `<g class="fallback-rank"><line x1="${coord(pin.x)}" y1="${coord(pin.y)}" x2="${coord(x + w / 2)}" y2="${coord(y + h / 2)}" stroke="#ffdfa1"/>` +
      `<rect x="${coord(x)}" y="${coord(y)}" width="${w}" height="${h}" fill="#121b2d"/>` +
      `<text x="${coord(x + 8)}" y="${coord(y + 24)}" fill="#fff4da" font-size="23">${label}</text></g>`;
  });
  const lamps = `<path fill="#efd39b" d="${backdrop.join("")}"/>`;
  return `<svg viewBox="0 0 600 340" role="img" aria-label="The three ranked passages, numbered as in the nearest passages list. The red light is the question.">${lamps}${marks.join("")}${ranks.join("")}</svg>`;
}
