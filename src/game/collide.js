import { pointInPolygon, lineDistanceSq } from "../geo.js";
import { isTunnel } from "../elevation.js";

const BLOCKING_BARRIERS = new Set(["wall", "city_wall", "retaining_wall", "fence", "hedge", "guard_rail", "cable_barrier"]);

function closestOnSegment(x, z, a, b) {
  const dx = b[0] - a[0],
    dz = b[1] - a[1],
    t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return [a[0] + dx * t, a[1] + dz * t];
}
function closestOnRings(x, z, rings, closed) {
  let best = null,
    bestD = Infinity;
  for (const ring of rings)
    for (let i = 1; i < ring.length + (closed ? 0 : 0); i++) {
      const p = closestOnSegment(x, z, ring[i - 1], ring[i]),
        d = (p[0] - x) ** 2 + (p[1] - z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
  return { point: best, distance: Math.sqrt(bestD) };
}

// Is (x, z) on a mapped passage that runs through a building (arcade, tunnel)?
function inPassage(world, x, z) {
  for (const f of world.nearby(x, z, 14))
    if (
      f.kind === "road" &&
      isTunnel(f.tags) &&
      lineDistanceSq(x, z, f.points) < Math.max(1, f.width / 2) ** 2
    )
      return true;
  return false;
}

// Push a circle out of everything solid. Returns the corrected centre and
// the summed push direction (unnormalised) so callers can bounce.
export function pushOut(world, x, z, r, { water = false, y = null } = {}) {
  let px = 0,
    pz = 0,
    hit = null,
    passage;
  for (const f of world.solid.query([x - r - 1, z - r - 1, x + r + 1, z + r + 1])) {
    if (f.kind === "building") {
      if (f.tags.building === "roof" || f.tags.building === "bridge") continue;
      if (Number.parseFloat(f.tags.layer) < 0) continue;
      // On a bridge deck above a low building: pass over it.
      if (y !== null && f.top !== undefined && y > f.top) continue;
      const inside = pointInPolygon(x, z, f.points);
      const { point, distance } = closestOnRings(x, z, f.points);
      if (!point || (!inside && distance >= r)) continue;
      passage ??= inPassage(world, x, z);
      if (passage) continue;
      let nx = x - point[0],
        nz = z - point[1];
      const l = Math.hypot(nx, nz) || 1;
      nx /= l;
      nz /= l;
      if (inside) {
        nx = -nx;
        nz = -nz;
      }
      const depth = inside ? distance + r : r - distance;
      x += nx * depth;
      z += nz * depth;
      px += nx * depth;
      pz += nz * depth;
      hit = f;
    } else if (f.kind === "barrier" && BLOCKING_BARRIERS.has(f.tags.barrier)) {
      const { point, distance } = closestOnRings(x, z, [f.points]);
      const rr = r + (f.tags.barrier === "city_wall" ? 0.9 : 0.25);
      if (!point || distance >= rr) continue;
      // Gates in the barrier stay open.
      if (world.gates.query([x - 2, z - 2, x + 2, z + 2]).some((g) => (x - g.points[0]) ** 2 + (z - g.points[1]) ** 2 < 2.2 ** 2))
        continue;
      const nx = (x - point[0]) / (distance || 1),
        nz = (z - point[1]) / (distance || 1);
      x += nx * (rr - distance);
      z += nz * (rr - distance);
      px += nx * (rr - distance);
      pz += nz * (rr - distance);
      hit = f;
    } else if (f.kind === "tree" || f.kind === "statue") {
      const rr = r + (f.kind === "tree" ? 0.35 : f.radius || 0.9),
        dx = x - f.points[0],
        dz = z - f.points[1],
        d = Math.hypot(dx, dz);
      if (d >= rr || d === 0) continue;
      x += (dx / d) * (rr - d);
      z += (dz / d) * (rr - d);
      px += (dx / d) * (rr - d);
      pz += (dz / d) * (rr - d);
      hit = f;
    } else if (water && f.kind === "water") {
      if (y !== null && world.terrain && y > world.terrain.heightAt(x, z) + 1) continue;
      const inside = pointInPolygon(x, z, f.points);
      const { point, distance } = closestOnRings(x, z, f.points);
      if (!point || (!inside && distance >= r)) continue;
      let nx = x - point[0],
        nz = z - point[1];
      const l = Math.hypot(nx, nz) || 1;
      nx /= l;
      nz /= l;
      if (inside) {
        nx = -nx;
        nz = -nz;
      }
      const depth = inside ? distance + r : r - distance;
      x += nx * depth;
      z += nz * depth;
      px += nx * depth;
      pz += nz * depth;
      hit = f;
    }
  }
  const b = world.bounds;
  if (x < b[0] + r) (px += b[0] + r - x), (x = b[0] + r), (hit ||= "edge");
  if (z < b[1] + r) (pz += b[1] + r - z), (z = b[1] + r), (hit ||= "edge");
  if (x > b[2] - r) (px += b[2] - r - x), (x = b[2] - r), (hit ||= "edge");
  if (z > b[3] - r) (pz += b[3] - r - z), (z = b[3] - r), (hit ||= "edge");
  return { x, z, px, pz, hit };
}

export function inWater(world, x, z) {
  for (const f of world.solid.query([x - 0.5, z - 0.5, x + 0.5, z + 0.5]))
    if (f.kind === "water" && pointInPolygon(x, z, f.points)) return true;
  return false;
}
