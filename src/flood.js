import {
  hash,
  SpatialIndex,
  inBounds,
  circleTouchesPolygon,
  lineDistanceSq,
} from "./geo.js";

export const FLOOD_DEPTH = 12 * 0.3048;
export const BOAT_DRAFT = 0.28;
export const HULL_RADIUS = 0.84;

export function buildingHeight(feature) {
  const t = feature.tags;
  return Math.min(
    48,
    Math.max(
      3,
      Number.parseFloat(t.height) ||
        Number.parseFloat(t["building:levels"]) * 3 + 1 ||
        (t.building === "cathedral"
          ? 23
          : ["garage", "garages", "shed"].includes(t.building)
            ? 3.2
            : 7.5 + (hash(feature.id) % 5)),
    ),
  );
}

// This is a fictional uniform-depth flood on the game's flat terrain.
// The navigation plane is the water surface, not the original street surface.
export class FloodNavigation {
  constructor(world) {
    this.world = world;
    this.index = new SpatialIndex(48);
    this.extraObstacles = [];
    this.obstacles = world.features.filter(
      (f) =>
        (f.kind === "building" &&
          buildingHeight(f) > FLOOD_DEPTH - BOAT_DRAFT) ||
        f.kind === "tree" ||
        (f.kind === "statue" && f.tags.model === "war_memorial") ||
        (f.kind === "gate" && f.arch) ||
        (f.kind === "barrier" &&
          Number.parseFloat(f.tags.height) > FLOOD_DEPTH - BOAT_DRAFT),
    );
    for (const f of this.obstacles) this.index.add(f);
  }
  circleBlocked(x, z, radius) {
    if (!inBounds(x, z, this.world.bounds, -radius)) return true;
    for (const rings of this.extraObstacles)
      if (circleTouchesPolygon(x, z, radius, rings)) return true;
    for (const f of this.index.query([
      x - radius - 3,
      z - radius - 3,
      x + radius + 3,
      z + radius + 3,
    ])) {
      if (f.kind === "building" && circleTouchesPolygon(x, z, radius, f.points))
        return true;
      if (
        ["tree", "statue"].includes(f.kind) &&
        (x - f.points[0]) ** 2 + (z - f.points[1]) ** 2 <
          (radius + (f.kind === "tree" ? 0.3 : 1.15)) ** 2
      )
        return true;
      if (
        f.kind === "barrier" &&
        lineDistanceSq(x, z, f.points) < (radius + 0.2) ** 2
      )
        return true;
      if (f.kind === "gate") {
        const a = f.points.map((v, i) => v - f.axis[i] * 1.9),
          b = f.points.map((v, i) => v + f.axis[i] * 1.9);
        if (lineDistanceSq(x, z, [a, b]) < (radius + 0.15) ** 2) return true;
      }
    }
    return false;
  }
  blocked(x, z, heading = 0) {
    const dx = Math.sin(heading),
      dz = -Math.cos(heading);
    return [-1.6, -0.8, 0, 0.8, 1.6].some((offset) =>
      this.circleBlocked(
        x + dx * offset,
        z + dz * offset,
        offset === 0 ? HULL_RADIUS : Math.abs(offset) > 0.9 ? 0.5 : 0.76,
      ),
    );
  }
  move(position, dx, dz, heading) {
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.18)),
      p = [...position];
    let hitX = false,
      hitZ = false;
    for (let i = 0; i < n; i++) {
      if (!this.blocked(p[0] + dx / n, p[1], heading)) p[0] += dx / n;
      else hitX = true;
      if (!this.blocked(p[0], p[1] + dz / n, heading)) p[1] += dz / n;
      else hitZ = true;
    }
    return { position: p, hitX, hitZ };
  }
  findSpawn(target, heading = 0) {
    if (!this.blocked(...target, heading)) return [...target];
    const road = this.world.findSpawn(target);
    for (const centre of [road, target]) {
      for (let radius = 0; radius <= 24; radius += 1.5) {
        const count = radius ? Math.max(12, Math.ceil(radius * 4)) : 1;
        for (let n = 0; n < count; n++) {
          const a = (n / count) * Math.PI * 2,
            p = [
              centre[0] + Math.cos(a) * radius,
              centre[1] + Math.sin(a) * radius,
            ];
          if (!this.blocked(...p, heading)) return p;
        }
      }
    }
    throw new Error("No clear water found near this location.");
  }
}
