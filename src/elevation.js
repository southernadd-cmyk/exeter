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
    trees = elevation?.trees || {},
    decks = elevation?.bridges || {};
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
        // Bridge decks: measured from the LIDAR surface model where it shows
        // them; otherwise graded between the ends and kept clear of the ground.
        const deck = isBridge(f.tags) && decks[f.osmId];
        if (deck && deck.length === f.points.length) {
          f.heights = f.heights.map((h, i) => (deck[i] != null ? Math.max(deck[i], ground[i] + 0.2) : Math.max(h, ground[i] + 1.5)));
          f.deckMeasured = true;
        } else if (isBridge(f.tags)) f.heights = f.heights.map((h, i) => Math.max(h, ground[i] + 1.5));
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
  const rails = world.features.filter((f) => f.kind === "rail" && f.heights);
  levelParallelDecks(rails.filter((f) => isBridge(f.tags)));
  gradeRails(rails);
  world.terrain = terrain;
  world.surveyedBuildings = surveyed;
  world.bridges = world.features.filter(
    (f) => (f.kind === "road" || f.kind === "rail") && isBridge(f.tags),
  );
  const index = new SpatialIndex(48);
  for (const f of world.bridges) index.add(f);
  world.bridgesNear = (x, z) => index.query([x - 1, z - 1, x + 1, z + 1]);
}

// Railways climb gently (Exeter's steepest, St Davids to Central, is about
// 1 in 37). Around railway bridges the ground model often dips under the
// track (the gap a short bridge spans, a deck that read the road below), so
// within 40 m of a mapped railway bridge the track is lifted until it never
// falls faster than 3% from its neighbours. Heights are only ever raised;
// track elsewhere keeps the measured ground.
const RAIL_GRADE = 0.03,
  DECK_GRADE = 0.01; // along a bridge deck itself

// Tracks side by side on one bridge share a deck: level each vertex with the
// higher of itself and the neighbouring track beside it (within 6 m).
function levelParallelDecks(decks) {
  for (let pass = 0; pass < 2; pass++)
    for (const f of decks)
      f.points.forEach(([x, z], i) => {
        for (const g of decks) {
          if (g === f) continue;
          for (let k = 1; k < g.points.length; k++) {
            const a = g.points[k - 1],
              b = g.points[k];
            if (segmentDistanceSq(x, z, a, b) > 36) continue;
            const dx = b[0] - a[0],
              dz = b[1] - a[1],
              t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))),
              h = g.heights[k - 1] + (g.heights[k] - g.heights[k - 1]) * t;
            if (Math.abs(h - f.heights[i]) < 3) f.heights[i] = Math.max(f.heights[i], h);
          }
        }
      });
}
function gradeRails(rails) {
  const nodes = new Map();
  const node = ([x, z]) => {
    const k = `${Math.round(x * 10)},${Math.round(z * 10)}`;
    if (!nodes.has(k)) nodes.set(k, { h: -Infinity, links: [], refs: [] });
    return nodes.get(k);
  };
  const near = rails.filter((f) => isBridge(f.tags)).flatMap((f) => f.points);
  const nearBridge = ([x, z]) => near.some((q) => Math.abs(q[0] - x) < 40 && Math.abs(q[1] - z) < 40 && Math.hypot(q[0] - x, q[1] - z) < 40);
  for (const f of rails)
    f.points.forEach((p, i) => {
      const n = node(p);
      n.free ||= nearBridge(p);
      n.h = Math.max(n.h, f.heights[i]);
      n.refs.push([f, i]);
      if (i) {
        const m = node(f.points[i - 1]),
          d = Math.hypot(p[0] - f.points[i - 1][0], p[1] - f.points[i - 1][1]);
        const grade = isBridge(f.tags) ? DECK_GRADE : RAIL_GRADE;
        n.links.push([m, d, grade]);
        m.links.push([n, d, grade]);
      }
    });
  // Highest first: each node lifts its neighbours to within the grade.
  // Entries are [height, node] snapshots: a node's height may rise while an
  // older entry for it is still queued.
  const heap = new MaxHeap([...nodes.values()].map((n) => [n.h, n]));
  while (heap.size) {
    const [h, n] = heap.pop();
    if (n.done || h < n.h) continue;
    n.done = true;
    for (const [m, d, grade] of n.links) {
      const floor = n.h - grade * d;
      if (!m.done && m.free && floor > m.h) {
        m.h = floor;
        heap.push([floor, m]);
      }
    }
  }
  let lifted = 0;
  for (const n of nodes.values())
    for (const [f, i] of n.refs)
      if (n.h > f.heights[i] + 1e-4) {
        f.heights[i] = n.h;
        lifted++;
      }
  for (const f of rails) f.base = Math.min(...f.heights);
  return lifted;
}
class MaxHeap {
  constructor(items) {
    this.a = [];
    for (const x of items) this.push(x);
  }
  get size() {
    return this.a.length;
  }
  push(x) {
    const a = this.a;
    a.push(x);
    for (let i = a.length - 1; i > 0; ) {
      const p = (i - 1) >> 1;
      if (a[p][0] >= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.a,
      top = a[0],
      last = a.pop();
    if (a.length) {
      a[0] = last;
      for (let i = 0; ; ) {
        const l = 2 * i + 1,
          r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] > a[m][0]) m = l;
        if (r < a.length && a[r][0] > a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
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
