import {
  project,
  boundsOf,
  SpatialIndex,
  inBounds,
  pointInPolygon,
  circleTouchesPolygon,
  lineDistanceSq,
  roadWidth,
} from "./geo.js";

export const PLACES = [
  {
    name: "Exeter College",
    subtitle: "Hele Road · outside the college",
    coordinate: [-3.53842, 50.72811],
    landmark: "Hele Building",
    street: "Hele Road",
    pavement: true,
  },
  {
    name: "Cathedral Close",
    subtitle: "The heart of the city",
    coordinate: [-3.53075, 50.72295],
    area: "Cathedral Close",
  },
  {
    name: "High Street",
    subtitle: "Guildhall & the historic centre",
    coordinate: [-3.5314, 50.72365],
    street: "High Street",
  },
  {
    name: "Northernhay Gardens",
    subtitle: "Gardens beside the city wall",
    coordinate: [-3.53181, 50.72709],
    landmark: "Northernhay Gardens",
  },
  {
    name: "St David’s",
    subtitle: "The station & surrounding streets",
    coordinate: [-3.54315, 50.7291],
    landmark: "Exeter St Davids Railway Station",
  },
  {
    name: "St Sidwell’s",
    subtitle: "Sidwell Street & the east end",
    coordinate: [-3.52433, 50.72787],
    street: "Sidwell Street",
  },
  {
    name: "The Quayside",
    subtitle: "The river & the Custom House",
    coordinate: [-3.53102, 50.71717],
    landmark: "The Custom House",
  },
  {
    name: "St Thomas",
    subtitle: "Across the Exe",
    coordinate: [-3.5463, 50.7171],
    street: "Cowick Street",
  },
  {
    name: "St Leonard’s",
    subtitle: "Magdalen Road & surrounding streets",
    coordinate: [-3.5196, 50.7211],
    street: "Magdalen Road",
  },
];

function toPoints(coords) {
  return coords.map(project);
}
export class World {
  constructor(data) {
    this.metadata = data.metadata;
    this.bounds = [
      ...project([data.bbox[0], data.bbox[3]]),
      ...project([data.bbox[2], data.bbox[1]]),
    ];
    this.features = [];
    this.roads = [];
    this.index = new SpatialIndex(96);
    this.solid = new SpatialIndex(48);
    this.gates = new SpatialIndex(48);
    for (const f of data.features) {
      const { kind, ...tags } = f.properties;
      let parts = [f.geometry.coordinates];
      if (f.geometry.type === "MultiPolygon") parts = f.geometry.coordinates;
      for (let i = 0; i < parts.length; i++) {
        const polygon = f.geometry.type.includes("Polygon");
        const points = polygon
          ? parts[i].map(toPoints)
          : f.geometry.type === "Point"
            ? project(parts[i])
            : toPoints(parts[i]);
        const flat = polygon
          ? points.flat()
          : f.geometry.type === "Point"
            ? [points]
            : points;
        const b = boundsOf(flat);
        const feature = {
          id: `${f.id}:${i}`,
          osmId: f.id,
          kind,
          tags,
          points,
          polygon,
          bounds: b,
          width: kind === "road" ? roadWidth(tags) : 0,
        };
        const pad = ["road", "tree", "treeRow", "stream"].includes(kind)
          ? Math.max(feature.width, 12)
          : 6;
        feature.bounds = [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad];
        const indexBounds = [
          Math.max(feature.bounds[0], this.bounds[0] - 256),
          Math.max(feature.bounds[1], this.bounds[1] - 256),
          Math.min(feature.bounds[2], this.bounds[2] + 256),
          Math.min(feature.bounds[3], this.bounds[3] + 256),
        ];
        if (indexBounds[0] > indexBounds[2] || indexBounds[1] > indexBounds[3])
          continue;
        this.features.push(feature);
        this.index.add(feature, indexBounds);
        if (kind === "road") this.roads.push(feature);
        if (["building", "water", "barrier", "tree", "stream"].includes(kind))
          this.solid.add(feature, indexBounds);
        if (kind === "gate") this.gates.add(feature, indexBounds);
      }
    }
    this.places = PLACES.map((p) => {
      const landmark =
        p.landmark && this.features.find((f) => f.tags.name === p.landmark);
      const target = landmark
        ? [
            (landmark.bounds[0] + landmark.bounds[2]) / 2,
            (landmark.bounds[1] + landmark.bounds[3]) / 2,
          ]
        : project(p.coordinate);
      if (
        p.area &&
        this.features.some(
          (f) =>
            f.kind === "paving" &&
            f.tags.name === p.area &&
            pointInPolygon(...target, f.points),
        ) &&
        !this.blocked(...target, 0.6)
      )
        return { ...p, position: target };
      return {
        ...p,
        position: p.pavement
          ? this.findPavementSpawn(target, p.street)
          : this.findSpawn(target, p.street),
      };
    });
  }
  nearby(x, z, radius = 64) {
    return this.index.query([x - radius, z - radius, x + radius, z + radius]);
  }
  blocked(x, z, radius = 0.34) {
    if (!inBounds(x, z, this.bounds, -radius)) return true;
    const nearby = this.solid.query([
      x - radius - 1,
      z - radius - 1,
      x + radius + 1,
      z + radius + 1,
    ]);
    let roads;
    const passage = (type) => {
      roads ||= this.nearby(x, z, 18).filter((f) => f.kind === "road");
      return roads.some(
        (f) =>
          (type === "bridge"
            ? f.tags.bridge && f.tags.bridge !== "no"
            : (f.tags.tunnel && f.tags.tunnel !== "no") ||
              f.tags.covered === "yes") &&
          lineDistanceSq(x, z, f.points) <
            Math.max(0.5, f.width / 2 - radius) ** 2,
      );
    };
    for (const f of nearby) {
      if (
        ["statue", "post"].includes(f.kind) &&
        (x - f.points[0]) ** 2 + (z - f.points[1]) ** 2 <
          ((f.radius || 0.8) + radius) ** 2
      )
        return true;
      if (
        f.kind === "building" &&
        circleTouchesPolygon(x, z, radius, f.points) &&
        !passage("tunnel")
      )
        return true;
      if (
        f.kind === "water" &&
        circleTouchesPolygon(x, z, radius, f.points) &&
        !passage("bridge")
      )
        return true;
      if (
        f.kind === "stream" &&
        lineDistanceSq(x, z, f.points) < (1.2 + radius) ** 2 &&
        !passage("bridge")
      )
        return true;
      if (
        f.kind === "tree" &&
        (x - f.points[0]) ** 2 + (z - f.points[1]) ** 2 < (0.26 + radius) ** 2
      )
        return true;
      if (
        f.kind === "barrier" &&
        lineDistanceSq(x, z, f.points) < (radius + 0.15) ** 2
      ) {
        const gate = this.gates
          .query([x - 3, z - 3, x + 3, z + 3])
          .some(
            (g) => (x - g.points[0]) ** 2 + (z - g.points[1]) ** 2 < 1.8 ** 2,
          );
        if (!gate) return true;
      }
    }
    return false;
  }
  move(position, dx, dz) {
    // Small substeps prevent tunnelling through thin fences on a slow frame.
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.18));
    const result = [...position];
    for (let i = 0; i < steps; i++) {
      if (!this.blocked(result[0] + dx / steps, result[1]))
        result[0] += dx / steps;
      if (!this.blocked(result[0], result[1] + dz / steps))
        result[1] += dz / steps;
    }
    return result;
  }
  findSpawn(target, preferredStreet) {
    const candidates = [];
    for (const road of this.roads) {
      if (preferredStreet && road.tags.name !== preferredStreet) continue;
      if (
        ["motorway", "motorway_link", "trunk", "trunk_link"].includes(
          road.tags.highway,
        ) ||
        road.tags.foot === "no" ||
        ["private", "no"].includes(road.tags.access)
      )
        continue;
      for (let i = 1; i < road.points.length; i++) {
        const a = road.points[i - 1],
          b = road.points[i];
        const dx = b[0] - a[0],
          dz = b[1] - a[1];
        const t = Math.max(
          0,
          Math.min(
            1,
            ((target[0] - a[0]) * dx + (target[1] - a[1]) * dz) /
              (dx * dx + dz * dz || 1),
          ),
        );
        const p = [a[0] + t * dx, a[1] + t * dz];
        if (inBounds(...p, this.bounds, -2))
          candidates.push({
            p,
            distance: (p[0] - target[0]) ** 2 + (p[1] - target[1]) ** 2,
          });
      }
    }
    candidates.sort((a, b) => a.distance - b.distance);
    for (const { p } of candidates) if (!this.blocked(...p, 0.6)) return p;
    throw new Error(
      "No clear, mapped walking route found for this starting point.",
    );
  }
  findPavementSpawn(target, street) {
    const road = this.findSpawn(target, street),
      towards = [target[0] - road[0], target[1] - road[1]],
      candidates = [];
    for (const f of this.nearby(...road, 18).filter(
      (f) =>
        f.kind === "road" &&
        ["footway", "path", "pedestrian"].includes(f.tags.highway) &&
        !["no", "private"].includes(f.tags.access),
    )) {
      for (let i = 1; i < f.points.length; i++) {
        const a = f.points[i - 1],
          b = f.points[i],
          dx = b[0] - a[0],
          dz = b[1] - a[1];
        const t = Math.max(
          0,
          Math.min(
            1,
            ((road[0] - a[0]) * dx + (road[1] - a[1]) * dz) /
              (dx * dx + dz * dz || 1),
          ),
        );
        const p = [a[0] + t * dx, a[1] + t * dz],
          d = Math.hypot(p[0] - road[0], p[1] - road[1]);
        if (
          d < 12 &&
          (p[0] - road[0]) * towards[0] + (p[1] - road[1]) * towards[1] > 0 &&
          !this.blocked(...p, 0.6)
        )
          candidates.push({ p, d });
      }
    }
    candidates.sort((a, b) => a.d - b.d);
    if (candidates.length) return candidates[0].p;
    throw new Error(`No mapped, clear pavement found outside ${street}.`);
  }
  streetAt(x, z) {
    const nearby = this.nearby(x, z, 70);
    const area = nearby.find(
      (f) =>
        f.tags.name &&
        ["paving", "green"].includes(f.kind) &&
        pointInPolygon(x, z, f.points),
    );
    if (area) return area.tags.name;
    let best = null,
      dist = Infinity;
    for (const f of nearby) {
      if (
        f.tags.name &&
        (f.kind === "road" || f.kind === "paving" || f.kind === "green")
      ) {
        const d =
          f.polygon && pointInPolygon(x, z, f.points)
            ? 0
            : f.polygon
              ? Infinity
              : lineDistanceSq(x, z, f.points);
        if (d < dist) {
          dist = d;
          best = f;
        }
      }
    }
    return best?.tags.name || "Exeter";
  }
}
