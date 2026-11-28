import * as THREE from "three";
import {
  project,
  boundsOf,
  pointInPolygon,
  lineDistanceSq,
  segmentDistanceSq,
  SpatialIndex,
} from "./geo.js";
export const CATEGORY_LABELS = {
  education: "Education",
  nightlife: "Pubs, bars & clubs",
  parks: "Parks & gardens",
  landmarks: "Landmarks & statues",
};
export function attachPlaces(world, data) {
  world.locations = data.features.map((f) => {
    const polygon = f.geometry.type.includes("Polygon");
    const rings = polygon
      ? (f.geometry.type === "Polygon"
          ? f.geometry.coordinates
          : f.geometry.coordinates[0]
        ).map((r) => r.map(project))
      : null;
    const point = project(f.properties.point),
      b = rings ? boundsOf(rings.flat()) : [...point, ...point];
    return {
      id: f.id,
      tags: f.properties,
      name: f.properties.name,
      category: f.properties.category,
      point,
      rings,
      polygon,
      bounds: b,
    };
  });
  world.locationIndex = new SpatialIndex(96);
  for (const place of world.locations) {
    const b = place.bounds,
      clipped = [
        Math.max(b[0], world.bounds[0]),
        Math.max(b[1], world.bounds[1]),
        Math.min(b[2], world.bounds[2]),
        Math.min(b[3], world.bounds[3]),
      ];
    world.locationIndex.add(place, clipped);
    if (place.tags.model) {
      const radius =
        place.tags.model === "war_memorial"
          ? 2.2
          : place.tags.model === "equestrian"
            ? 1.2
            : 0.8;
      const prop = {
        id: `${place.id}:sculpture`,
        osmId: place.id,
        kind: "statue",
        tags: place.tags,
        points: place.point,
        radius,
        bounds: [
          place.point[0] - radius,
          place.point[1] - radius,
          place.point[0] + radius,
          place.point[1] + radius,
        ],
      };
      world.features.push(prop);
      world.index.add(prop);
      world.solid.add(prop);
    }
  }
  for (const gate of world.features.filter(
    (f) =>
      f.kind === "gate" &&
      ["gate", "lift_gate", "swing_gate", "kissing_gate"].includes(
        f.tags.barrier,
      ),
  )) {
    let axis = null,
      best = Infinity;
    for (const f of world
      .nearby(...gate.points, 8)
      .filter((f) => f.kind === "barrier"))
      for (let i = 1; i < f.points.length; i++) {
        const a = f.points[i - 1],
          b = f.points[i],
          distance = segmentDistanceSq(...gate.points, a, b),
          length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (length && distance < best) {
          best = distance;
          axis = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
        }
      }
    if (!axis || best > 16) {
      for (const road of world
        .nearby(...gate.points, 8)
        .filter((f) => f.kind === "road"))
        for (let i = 1; i < road.points.length; i++) {
          const a = road.points[i - 1],
            b = road.points[i],
            d = segmentDistanceSq(...gate.points, a, b),
            length = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (length && d < best) {
            best = d;
            axis = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
          }
        }
    }
    gate.axis = axis || [1, 0];
    gate.parkGate = ["node/34920973", "node/34920980"].includes(gate.osmId);
    gate.arch = gate.osmId === "node/34920980";
    for (const side of [-1, 1]) {
      const p = gate.points.map((v, i) => v + gate.axis[i] * side * 1.9),
        radius = gate.parkGate ? 0.32 : 0.18;
      const post = {
        id: `${gate.id}:post:${side}`,
        kind: "post",
        points: p,
        radius,
        bounds: [p[0] - radius, p[1] - radius, p[0] + radius, p[1] + radius],
      };
      world.solid.add(post);
    }
  }
  for (const place of world.places)
    if (world.blocked(...place.position, 0.6))
      place.position = place.pavement
        ? world.findPavementSpawn(place.position, place.street)
        : world.findSpawn(place.position, place.street);
}
export function nearbyPlace(world, x, z) {
  let found = null,
    best = 42 * 42;
  for (const p of world.locationIndex.query([x - 42, z - 42, x + 42, z + 42])) {
    const d = p.rings
      ? pointInPolygon(x, z, p.rings)
        ? 0
        : Math.min(...p.rings.map((r) => lineDistanceSq(x, z, r)))
      : (p.point[0] - x) ** 2 + (p.point[1] - z) ** 2;
    const score =
      d +
      Math.min(
        10,
        (p.bounds[2] - p.bounds[0]) * (p.bounds[3] - p.bounds[1]) * 0.0001,
      );
    if (score < best) {
      best = score;
      found = p;
    }
  }
  return found;
}
function meshPart(geometry, position, material, rotation = 0) {
  geometry.rotateY(rotation);
  geometry.translate(...position);
  return { geometry, material };
}
const box = (w, h, d, p, m, r = 0) =>
  meshPart(new THREE.BoxGeometry(w, h, d).toNonIndexed(), p, m, r);
const cylinder = (r, h, p, m) =>
  meshPart(new THREE.CylinderGeometry(r, r, h, 8).toNonIndexed(), p, m);
function person(
  x,
  y,
  z,
  result,
  { seated = false, bronze = true, scale = 1 } = {},
) {
  const m = bronze ? "bronze" : "cathedralStone";
  result.push(cylinder(0.18 * scale, 0.8 * scale, [x, y + 0.85 * scale, z], m));
  result.push(
    meshPart(
      new THREE.IcosahedronGeometry(0.22 * scale, 0),
      [x, y + 1.5 * scale, z],
      m,
    ),
  );
  for (const side of [-1, 1]) {
    result.push(
      cylinder(
        0.075 * scale,
        0.75 * scale,
        [x + side * 0.12 * scale, y + 0.37 * scale, z + (seated ? 0.23 : 0)],
        m,
      ),
    );
    result.push(
      box(
        0.12 * scale,
        0.72 * scale,
        0.12 * scale,
        [x + side * 0.27 * scale, y + 0.85 * scale, z],
        m,
      ),
    );
  }
}
export function propGeometries(f) {
  const [x, z] = f.points,
    result = [];
  if (f.kind === "gate") {
    if (!f.axis) return result;
    const a = f.axis,
      b = [-a[1], a[0]],
      rotation = Math.atan2(-a[1], a[0]);
    const position = (along, height, front = 0) => [
      x + a[0] * along + b[0] * front,
      height,
      z + a[1] * along + b[1] * front,
    ];
    for (const side of [-1, 1]) {
      const h = f.parkGate ? 2.2 : 1.5,
        w = f.parkGate ? 0.6 : 0.2;
      result.push(
        box(
          w,
          h,
          w,
          position(side * 1.9, h / 2),
          f.parkGate ? "cathedralStone" : "iron",
          rotation,
        ),
      );
      if (f.parkGate)
        result.push(
          box(
            0.85,
            0.16,
            0.85,
            position(side * 1.9, h + 0.08),
            "cathedralStone",
            rotation,
          ),
        );
      // Open leaves follow the path, leaving the mapped gateway traversable.
      for (let n = 0; n < 5; n++)
        result.push(
          box(0.055, 1.35, 0.055, position(side * 1.9, 0.8, n * 0.25), "iron"),
        );
      for (const y of [0.3, 1.3])
        result.push(
          box(
            0.055,
            0.055,
            1.1,
            position(side * 1.9, y, 0.55),
            "iron",
            rotation,
          ),
        );
    }
    if (f.arch) {
      const points = Array.from({ length: 25 }, (_, i) => {
        const t = i / 24;
        return new THREE.Vector3(
          ...position((t - 0.5) * 3.8, 2.4 + Math.sin(t * Math.PI) * 1.6),
        );
      });
      result.push({
        geometry: new THREE.TubeGeometry(
          new THREE.CatmullRomCurve3(points),
          24,
          0.04,
          4,
          false,
        ).toNonIndexed(),
        material: "iron",
      });
      result.push(box(0.28, 0.42, 0.28, position(0, 4.2), "iron"));
    }
    return result;
  }
  const profile = f.tags.model;
  result.push(cylinder(f.radius || 0.8, 0.65, [x, 0.325, z], "cathedralStone"));
  if (profile === "war_memorial") {
    result.push(box(1.6, 5.2, 1.6, [x, 3.1, z], "cathedralStone"));
    person(x, 5.7, z, result, { scale: 0.85 });
    for (const side of [-1, 1])
      result.push(
        box(0.15, 1.3, 1.1, [x + side * 0.6, 6.7, z], "bronze", side * 0.45),
      );
    for (const offset of [
      [-1, 0],
      [1, 0],
      [0, 1],
    ])
      person(x + offset[0] * 1.5, 0.65, z + offset[1] * 1.5, result, {
        scale: 0.75,
      });
  } else if (profile === "equestrian") {
    result.push(box(0.65, 0.65, 1.5, [x, 1.7, z], "bronze"));
    result.push(box(0.3, 0.75, 0.35, [x, 2.1, z - 0.65], "bronze"));
    result.push(box(0.3, 0.25, 0.5, [x, 2.4, z - 0.8], "bronze"));
    for (const side of [-1, 1])
      for (const front of [-1, 1])
        result.push(
          cylinder(
            0.075,
            0.9,
            [x + side * 0.22, 1.05, z + front * 0.5],
            "bronze",
          ),
        );
    person(x, 1.9, z, result, { seated: true, scale: 0.75 });
  } else if (profile === "seated") {
    result.push(box(0.55, 0.55, 0.6, [x, 1, z], "cathedralStone"));
    person(x, 0.8, z, result, { seated: true, bronze: false });
  } else {
    person(x, 0.65, z, result, { scale: profile === "deerstalker" ? 0.9 : 1 });
    if (profile === "deerstalker") {
      result.push(box(0.35, 0.35, 0.6, [x + 0.5, 0.9, z], "bronze"));
      result.push(cylinder(0.04, 1.4, [x - 0.4, 1.4, z], "bronze"));
    }
  }
  return result;
}
