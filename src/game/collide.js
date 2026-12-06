import { pointInPolygon, lineDistanceSq } from "../geo.js";
import { stationPassageAllows, COVERED_STATION_STAIR } from "../platforms.js";
import { railFenceContact, FENCE_HALF } from "../railCorridor.js";
import { isTunnel, surfaceHeight, carParkPassage } from "../elevation.js";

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
      f.kind === "road" && f.osmId!==COVERED_STATION_STAIR &&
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
      if (carParkPassage(world,f,x,z,y,r)||stationPassageAllows(f,x,z,y,r)) continue;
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
      const { point, distance } = f.railFenceSections ? railFenceContact(f,x,z,y,r) : closestOnRings(x, z, [f.points]);
      const rr = r + (f.railFenceSections ? FENCE_HALF : f.tags.barrier === "city_wall" ? 0.9 : 0.25);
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
    } else if (f.kind === "stationColumn") {
      if(y!==null&&(y>f.top||y+1.7<f.base))continue;
      const dx=x-f.points[0],dz=z-f.points[1],d=Math.hypot(dx,dz),rr=r+f.radius;
      if(d>=rr)continue;
      const nx=d>1e-8?dx/d:1,nz=d>1e-8?dz/d:0;
      x+=nx*(rr-d);z+=nz*(rr-d);px+=nx*(rr-d);pz+=nz*(rr-d);hit=f;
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
      if (y !== null && world.terrain && surfaceHeight(world, x, z, y) > world.terrain.heightAt(x, z) + 0.3) continue;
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
  // Resolve bridge parapets only at deck height, never against traffic
  // passing underneath. Push towards the deck even on the far wall face.
  if (y !== null) for (const f of world.parapetsNear?.(x,z,r+.25) || []) {
    const dx=f.b[0]-f.a[0],dz=f.b[1]-f.a[1],l2=dx*dx+dz*dz;
    if(!l2)continue;
    const raw=((x-f.a[0])*dx+(z-f.a[1])*dz)/l2;
    const t=Math.max(0,Math.min(1,raw));
    const level=f.ha+(f.hb-f.ha)*t;
    if(Math.abs(y-level)>1.25)continue;
    const qx=f.a[0]+dx*t,qz=f.a[1]+dz*t;
    const l=Math.sqrt(l2);
    let nx=-dz/l,nz=dx/l;
    if((f.center[0]-qx)*nx+(f.center[1]-qz)*nz<0){nx=-nx;nz=-nz;}
    const d=(x-qx)*nx+(z-qz)*nz,rr=r+.22;
    // Include the round endpoint caps, eliminating gaps at adjoining
    // wall segments without extending an infinite wall past bridge ends.
    if(Math.hypot(x-qx,z-qz)>=rr)continue;
    const depth=rr-d;
    x+=nx*depth;z+=nz*depth;px+=nx*depth;pz+=nz*depth;hit=f;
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

// Circle against the oriented body of a car, including its corners.
// Separate on the nearest face when already inside, including exact centre.
export function pushOutVehicles(vehicles, x, z, y, radius, ignore = null) {
  for (let pass = 0; pass < 3; pass++)
    for (const v of vehicles) {
      if (v === ignore || v.sinking > 1 || Math.abs(v.y - y) > 1.8) continue;
      if (Math.hypot(x - v.x, z - v.z) > v.spec.length / 2 + v.spec.width / 2 + radius) continue;
      const fx = Math.sin(v.heading), fz = -Math.cos(v.heading), rx = -fz, rz = fx;
      const dx = x - v.x, dz = z - v.z;
      let u = dx * rx + dz * rz, w = dx * fx + dz * fz;
      const a = v.spec.width / 2, b = v.spec.length / 2;
      const cu = Math.max(-a, Math.min(a, u)), cw = Math.max(-b, Math.min(b, w));
      const du = u - cu, dw = w - cw, d = Math.hypot(du, dw);
      if (d >= radius) continue;
      if (d > 1e-8) {
        u = cu + du * radius / d; w = cw + dw * radius / d;
      } else if (a - Math.abs(u) < b - Math.abs(w)) u = (Math.sign(u) || 1) * (a + radius);
      else w = (Math.sign(w) || 1) * (b + radius);
      x = v.x + u * rx + w * fx; z = v.z + u * rz + w * fz;
    }
  return { x, z };
}
