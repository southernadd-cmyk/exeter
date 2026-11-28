import { randomValue } from "./survival.js";

export function campLocation(home, navigation) {
  for (const [dx, dz] of [
    [8, 5],
    [-8, 5],
    [8, -5],
    [-8, -5],
    [12, 0],
    [-12, 0],
    [0, 12],
    [0, -12],
  ]) {
    const p = [home[0] + dx, home[1] + dz];
    if (
      [0, Math.PI / 2].every((a) => !navigation.blocked(...p, a)) &&
      [-1.5, 1.5].every((x) =>
        [-2, 2].every(
          (z) => !navigation.circleBlocked(p[0] + x, p[1] + z, 0.4),
        ),
      )
    )
      return p;
  }
  return navigation.findSpawn([home[0] + 10, home[1] + 10]);
}
export function salvageSites(world, navigation, home, seed) {
  const sites = [];
  // The first drift follows the mapped road outside the college, so the
  // opening is learnable even when the wider expedition's salvage changes.
  for (const [i, item] of ["wood", "cloth", "metal"].entries()) {
    const point = navigation.findSpawn([
      home[0] + 9 + i * 25,
      home[1] + (i ? 5 : 0),
    ]);
    if (
      !sites.some(
        (s) => Math.hypot(s.point[0] - point[0], s.point[1] - point[1]) < 6,
      )
    )
      sites.push({
        id: `starter-${item}`,
        kind: "salvage",
        point,
        theme: "street",
        name: {
          wood: "Timber drift",
          cloth: "Tangled fabric",
          metal: "Workshop crate",
        }[item],
        guarantee: item,
      });
  }
  let n = 0;
  for (let x = Math.ceil(world.bounds[0] / 90); x < world.bounds[2] / 90; x++)
    for (
      let z = Math.ceil(world.bounds[1] / 90);
      z < world.bounds[3] / 90;
      z++
    ) {
      const index = ++n;
      if (randomValue(seed, index * 5) > 0.36) continue;
      const point = [
        x * 90 + (randomValue(seed, index * 5 + 1) - 0.5) * 42,
        z * 90 + (randomValue(seed, index * 5 + 2) - 0.5) * 42,
      ];
      if (
        navigation.blocked(...point) ||
        sites.some(
          (s) => Math.hypot(s.point[0] - point[0], s.point[1] - point[1]) < 25,
        )
      )
        continue;
      let place = null,
        nearest = 170;
      for (const p of world.locations) {
        const d = Math.hypot(p.point[0] - point[0], p.point[1] - point[1]);
        if (d < nearest) {
          nearest = d;
          place = p;
        }
      }
      const kind = randomValue(seed, index * 5 + 3) < 0.3 ? "fish" : "salvage",
        theme = place?.category || "street";
      sites.push({
        id: `${kind},${x},${z}`,
        kind,
        point,
        theme,
        name:
          kind === "fish"
            ? "Fish shoal"
            : theme === "education"
              ? "Workshop salvage"
              : theme === "parks"
                ? "Garden drift"
                : theme === "nightlife"
                  ? "Shopfront drift"
                  : "Street salvage",
        near: place?.name,
      });
    }
  return sites;
}
export function targetAt(sites, run, position, mode, navigation, heading = 0) {
  const available = sites
    .filter((s) => s.kind === mode && (run?.sites[s.id] || 0) < 3)
    .map((s) => ({
      site: s,
      d: Math.hypot(s.point[0] - position[0], s.point[1] - position[1]),
    }))
    .filter((s) => s.d <= 19)
    .sort((a, b) => a.d - b.d);
  if (available.length) return available[0].site;
  if (mode !== "fish") return null;
  for (const angle of [
    heading,
    heading + 0.9,
    heading - 0.9,
    heading + Math.PI,
  ]) {
    const point = [
      position[0] + Math.sin(angle) * 7,
      position[1] - Math.cos(angle) * 7,
    ];
    if (!navigation.circleBlocked(...point, 0.3))
      return {
        id: null,
        point,
        kind: "fish",
        theme: "street",
        name: "Open water",
      };
  }
  return null;
}
