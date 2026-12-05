// Railway platforms from OpenStreetMap, at their real level: UK platforms
// stand 915 mm above the rail (Network Rail standard), with the edge about
// 1.45 m from the track centre. Platforms mapped as areas keep their outline;
// platforms mapped as a line along the edge become a strip from that edge
// away from the track.
import { project, segmentDistanceSq, pointInPolygon, SpatialIndex, boundsOf } from "./geo.js";

export const PLATFORM_HEIGHT = 0.915;
export const EDGE = 1.45;
const WIDTH = 4;

// Nearest point on a mapped track within `range` m: position, track level and
// distance; null if none.
export function nearestRail(world, x, z, range = 14) {
  let best = null;
  for (const f of world.index.query([x - range, z - range, x + range, z + range])) {
    if (f.kind !== "rail" || !f.heights) continue;
    for (let i = 1; i < f.points.length; i++) {
      const a = f.points[i - 1],
        b = f.points[i];
      const d2 = segmentDistanceSq(x, z, a, b);
      if (d2 > range * range || (best && d2 >= best.d * best.d)) continue;
      const dx = b[0] - a[0],
        dz = b[1] - a[1],
        t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
      best = { x: a[0] + dx * t, z: a[1] + dz * t, y: f.heights[i - 1] + (f.heights[i] - f.heights[i - 1]) * t, d: Math.sqrt(d2) };
    }
  }
  return best;
}

// A platform mapped as its edge line: a strip from 1.45 m off the track to
// the mapped width (or 4 m) beyond, on the line's side of the track.
function strip(world, pts, width, facing) {
  const inner = [],
    outer = [];
  let side = null;
  pts.forEach(([x, z], k) => {
    const r = nearestRail(world, x, z);
    if (!r) return;
    let nx = x - r.x,
      nz = z - r.z,
      l = Math.hypot(nx, nz);
    if (l < 0.3) {
      // On the track line itself: take the side of the line's neighbours.
      if (!side) return;
      [nx, nz, l] = [side[0], side[1], 1];
    }
    side = [nx / l, nz / l];
    // An island platform: another platform's edge line faces the next track
    // across, so the strip runs over to meet it.
    let w = width;
    for (let d = EDGE + 2; d <= EDGE + 14; d += 0.5) {
      const o = nearestRail(world, r.x + side[0] * d, r.z + side[1] * d, 1);
      if (!o) continue;
      if (facing(o.x, o.z)) w = Math.max(1.5, Math.hypot(o.x - r.x, o.z - r.z) - EDGE * 2);
      break;
    }
    // Narrower where the next track comes closer than the full width allows.
    while (w > 1.5) {
      const o = nearestRail(world, r.x + side[0] * (EDGE + w), r.z + side[1] * (EDGE + w), EDGE + 0.2);
      if (!o || o.d >= EDGE - 0.05) break;
      w -= 0.5;
    }
    inner.push([r.x + side[0] * EDGE, r.z + side[1] * EDGE]);
    outer.push([r.x + side[0] * (EDGE + w), r.z + side[1] * (EDGE + w)]);
  });
  return inner.length >= 2 ? [...inner, ...outer.reverse()] : null;
}

export function buildPlatforms(world, data) {
  const platforms = [];
  // Edge lines of platforms mapped as lines: a track with one within 2.5 m
  // has a platform along it.
  const edges = (data?.features || []).filter((f) => f.geometry.type === "LineString").map((f) => f.geometry.coordinates.map(project));
  const facing = (x, z) => edges.some((line) => line.some((p, i) => i > 0 && segmentDistanceSq(x, z, line[i - 1], p) < 2.5 * 2.5));
  for (const f of data?.features || []) {
    const g = f.geometry,
      width = Number.parseFloat(f.properties.width) > 0 ? Number.parseFloat(f.properties.width) : WIDTH;
    let rings = [];
    // Mapped outlines: any corner closer to a track than the platform edge
    // stands is moved back to the edge, so trains never clip it.
    const clear = (ring) =>
      ring.map(([x, z]) => {
        const r = nearestRail(world, x, z, EDGE);
        if (!r || r.d < 0.05) return [x, z];
        return [r.x + ((x - r.x) / r.d) * EDGE, r.z + ((z - r.z) / r.d) * EDGE];
      });
    if (g.type === "Polygon") rings = [clear(g.coordinates[0].map(project))];
    else if (g.type === "MultiPolygon") rings = g.coordinates.map((p) => clear(p[0].map(project)));
    else if (g.type === "LineString") {
      const s = strip(world, g.coordinates.map(project), width, facing);
      if (s) rings = [s];
    }
    for (const ring of rings) {
      // Drop a closing duplicate point.
      const r = ring.length > 2 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1] ? ring.slice(0, -1) : ring;
      const b = boundsOf(r);
      if (b[2] < world.bounds[0] || b[0] > world.bounds[2] || b[3] < world.bounds[1] || b[1] > world.bounds[3]) continue;
      // Level at each corner: the nearest track plus 915 mm.
      const tops = r.map(([x, z]) => nearestRail(world, x, z, 20)?.y);
      if (tops.every((t) => t == null)) continue;
      const known = tops.filter((t) => t != null);
      const mean = known.reduce((a, c) => a + c, 0) / known.length;
      platforms.push({
        id: f.id,
        ref: f.properties.ref || f.properties.name || "",
        ring: r,
        bounds: b,
        tops: tops.map((t) => (t ?? mean) + PLATFORM_HEIGHT),
        // Corners on the track side, for the white coping and yellow line.
        edge: r.map(([x, z]) => (nearestRail(world, x, z, 3)?.d ?? 99) < EDGE + 0.8),
      });
    }
  }
  const index = new SpatialIndex(32);
  for (const p of platforms) index.add(p, p.bounds);
  world.platforms = platforms;
  world.platformIndex = index;
  return platforms;
}

// Platform level under (x, z), or null.
export function platformAt(world, x, z) {
  if (!world.platformIndex) return null;
  for (const p of world.platformIndex.query([x, z, x, z])) {
    if (!pointInPolygon(x, z, [p.ring])) continue;
    const r = nearestRail(world, x, z, 20);
    return (r ? r.y : p.tops.reduce((a, c) => a + c, 0) / p.tops.length - PLATFORM_HEIGHT) + PLATFORM_HEIGHT;
  }
  return null;
}

// Where trains stop: the middle of each station's platforms (the station
// nodes name them; a platform belongs to the nearest within 250 m).
export function stationStops(data, platforms) {
  const stations = (data?.stations || []).map((s) => ({ name: s.name, at: project(s.at), pts: [] }));
  for (const p of platforms) {
    const c = p.ring.reduce((a, q) => [a[0] + q[0] / p.ring.length, a[1] + q[1] / p.ring.length], [0, 0]);
    let best = null;
    for (const s of stations) {
      const d = Math.hypot(s.at[0] - c[0], s.at[1] - c[1]);
      if (d < 250 && (!best || d < best.d)) best = { s, d };
    }
    if (best) best.s.pts.push(...p.ring);
  }
  return stations
    .filter((s) => s.pts.length)
    .map((s) => ({ name: s.name, at: s.pts.reduce((a, q) => [a[0] + q[0] / s.pts.length, a[1] + q[1] / s.pts.length], [0, 0]) }));
}
