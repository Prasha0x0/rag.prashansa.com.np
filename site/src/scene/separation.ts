import distances from "../data/place_distances.json";
const km: Record<string, number> = distances.km;
type Located = { id: number; place?: { name: string } | null };
export function separation(facts: Located[]) {
  let maximum = 0,
    description = "";
  for (const [i, a] of facts.entries()) {
    if (!a.place) continue;
    for (const b of facts.slice(i + 1)) {
      if (!b.place) continue;
      const distance = km[[a.id, b.id].sort((x, y) => x - y).join("-")];
      if (distance > maximum) {
        maximum = distance;
        description =
          "The recorded locations of " +
          a.place.name +
          " and " +
          b.place.name +
          " are about " +
          distance +
          " km apart.";
      }
    }
  }
  return description;
}
