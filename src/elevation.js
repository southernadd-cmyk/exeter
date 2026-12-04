import { hash, lineDistanceSq, segmentDistanceSq, SpatialIndex } from "./geo.js";

// Fallback when a building was not measurable in the LIDAR survey.
export function estimatedHeight(feature) {
  const t = feature.tags;
  return Math.min(
    120,
    Math.max(
      2.5,
      Number.parseFloat(t.height) ||
        Number.parseFloat(t["building:levels"]) * 3 + 1 ||
        (t.building === "cathedral"
          ? 23
          : ["garage", "garages", "shed"].includes(t.building)
            ? 3.2
            : t.building === "house" || t.building === "semidetached_house"
              ? 7.5
              : 7.5 + (hash(feature.id) % 5)),
    ),
  );
}

const isBridge = (t) => Boolean(t.bridge && t.bridge !== "no");
const isTunnel = (t) =>
  Boolean((t.tunnel && t.tunnel !== "no") || t.covered === "yes");

function cumulative(points) {
  const d = [0];
  for (let i = 1; i < points.length; i++)
    d.push(
      d[i - 1] +
        Math.hypot(
          points[i][0] - points[i - 1][0],
          points[i][1] - points[i - 1][1],
        ),
    );
  return d;
}

// Attach measured heights. Every feature gets a `base` (metres AOD); buildings
// get a measured `height` tag where the survey shows one; roads and rails get
// per-vertex `heights`, with bridges and tunnels graded between their ends
// because the bare-earth model removes decks and follows the hill above tunnels.
export function applyElevation(world, terrain, elevation) {
  const measured = elevation?.buildings || {},
    trees = elevation?.trees || {};
  let surveyed = 0;
  for (const f of world.features) {
    if (f.kind === "building") {
      const m = measured[f.osmId];
      let ground, lowest, top;
      if (m) {
        [ground, lowest] = m;
        top = m[2];
      } else {
        const ring = f.points[0];
        const hs = ring.map(([x, z]) => terrain.heightAt(x, z)).sort((a, b) => a - b);
        lowest = hs[0];
        ground = hs[Math.floor(hs.length * 0.1)];
      }
      // Walls start at the lowest point of the outline so a building on a
      // slope never floats; the roof keeps its measured absolute level.
      f.base = lowest - 0.15;
      const above = top ?? estimatedHeight(f);
      f.measured = top != null;
      if (f.measured) surveyed++;
      f.tags.height = String(Math.max(2.5, ground + above - f.base));
      f.top = f.base + Number(f.tags.height);
      if (top != null && m[3] != null && !f.tags["roof:height"]) {
        const rise = top - m[3];
        if (rise > 0.8 && rise < top * 0.7 && f.tags["roof:shape"] !== "flat")
          f.tags["roof:height"] = String(rise);
        else if (rise <= 0.6 && !f.tags["roof:shape"])
          f.tags["roof:shape"] = "flat";
      }
    } else if (f.kind === "road" || f.kind === "rail" || f.kind === "stream") {
      const ground = f.points.map(([x, z]) => terrain.heightAt(x, z));
      if (isBridge(f.tags) || isTunnel(f.tags)) {
        const d = cumulative(f.points),
          total = d.at(-1) || 1,
          a = ground[0],
          b = ground.at(-1);
        f.heights = d.map((s) => a + ((b - a) * s) / total);
        // A bridge deck clears whatever it crosses; keep it above the ground.
        if (isBridge(f.tags))
          f.heights = f.heights.map((h, i) => Math.max(h, ground[i] + 1.5));
        f.cumulative = d;
      } else f.heights = ground;
      f.base = Math.min(...f.heights);
    } else if (f.polygon) {
      f.base = terrain.heightAt(f.points[0][0][0], f.points[0][0][1]);
    } else if (Array.isArray(f.points[0])) {
      f.base = terrain.heightAt(f.points[0][0], f.points[0][1]);
    } else {
      f.base = terrain.heightAt(f.points[0], f.points[1]);
      if (f.kind === "tree" && trees[f.osmId] && !f.tags.height)
        f.tags.height = String(trees[f.osmId]);
    }
  }
  world.terrain = terrain;
  world.surveyedBuildings = surveyed;
  world.bridges = world.features.filter(
    (f) => (f.kind === "road" || f.kind === "rail") && isBridge(f.tags),
  );
  const index = new SpatialIndex(48);
  for (const f of world.bridges) index.add(f);
  world.bridgesNear = (x, z) => index.query([x - 1, z - 1, x + 1, z + 1]);
}

// Height of the drivable surface at (x, z) for something currently at level y:
// a bridge deck if one is underneath and within reach, otherwise the ground.
export function surfaceHeight(world, x, z, y = null) {
  const ground = world.terrain.heightAt(x, z);
  let best = ground;
  for (const f of world.bridgesNear(x, z)) {
    const half = (f.kind === "rail" ? 2.2 : f.width / 2) + 0.6;
    for (let i = 1; i < f.points.length; i++) {
      const a = f.points[i - 1],
        b = f.points[i];
      if (segmentDistanceSq(x, z, a, b) > half * half) continue;
      const dx = b[0] - a[0],
        dz = b[1] - a[1],
        t = Math.max(
          0,
          Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)),
        );
      const h = f.heights[i - 1] + (f.heights[i] - f.heights[i - 1]) * t;
      // Only step onto a deck when arriving at (roughly) its level.
      if (h > ground + 0.5 && (y === null || Math.abs(h - y) < 2.5))
        best = Math.max(best, h);
    }
  }
  return best;
}

export function onBridge(world, x, z, y) {
  return surfaceHeight(world, x, z, y) > world.terrain.heightAt(x, z) + 0.5;
}
export { isBridge, isTunnel, lineDistanceSq };
