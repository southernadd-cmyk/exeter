import * as THREE from "three";
import { project } from "./geo.js";

export function landmarkParts(data) {
  const groups = new Map();
  for (const feature of data.features) {
    const part = {
      id: feature.id,
      tags: feature.properties,
      points: feature.geometry.coordinates.map((r) => r.map(project)),
    };
    const key = part.tags.outline;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(part);
  }
  return groups;
}
function area(ring) {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum / 2;
}
function contour(points) {
  return points.length > 1 &&
    points[0][0] === points.at(-1)[0] &&
    points[0][1] === points.at(-1)[1]
    ? points.slice(0, -1)
    : points;
}

const COMPASS = new Map(
  "N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW"
    .split(" ")
    .map((name, i) => [name, i * 22.5]),
);

export function roofProfile(part) {
  const ring = contour(part.points[0]),
    tags = part.tags;
  let axis = [1, 0],
    longest = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      dx = b[0] - a[0],
      dz = b[1] - a[1],
      length = Math.hypot(dx, dz);
    if (length > longest) {
      axis = [dx / length, dz / length];
      longest = length;
    }
  }
  const recordedDirection = String(tags["roof:direction"] || "")
    .trim()
    .toUpperCase();
  const direction = /^[+-]?\d+(\.\d+)?$/.test(recordedDirection)
    ? Number(recordedDirection)
    : COMPASS.get(recordedDirection);
  if (Number.isFinite(direction))
    axis = [
      Math.cos((direction * Math.PI) / 180),
      Math.sin((direction * Math.PI) / 180),
    ];
  else if (tags["roof:orientation"] === "across") axis = [-axis[1], axis[0]];
  const cross = [-axis[1], axis[0]];
  const uv = ([x, z]) => [
    x * axis[0] + z * axis[1],
    x * cross[0] + z * cross[1],
  ];
  const points = ring.map(uv),
    us = points.map((p) => p[0]),
    vs = points.map((p) => p[1]);
  const u0 = Math.min(...us),
    u1 = Math.max(...us),
    v0 = Math.min(...vs),
    v1 = Math.max(...vs);
  const halfU = Math.max(0.01, (u1 - u0) / 2),
    halfV = Math.max(0.01, (v1 - v0) / 2);
  const height = Number.parseFloat(tags.height),
    minimum = Number.parseFloat(tags.min_height) || 0;
  const type = tags["roof:shape"] || "flat";
  const rise =
    type === "flat"
      ? 0
      : Math.min(
          height - minimum,
          Number.parseFloat(tags["roof:height"]) || Math.min(3, height * 0.15),
        );
  let planes;
  if (type === "gabled")
    planes = [
      [0, 1 / halfV, -v0 / halfV],
      [0, -1 / halfV, v1 / halfV],
    ];
  else if (type === "hipped" || type === "pyramidal") {
    const hip = type === "hipped" ? Math.min(halfU, halfV) : halfU;
    planes = [
      [0, 1 / halfV, -v0 / halfV],
      [0, -1 / halfV, v1 / halfV],
      [1 / hip, 0, -u0 / hip],
      [-1 / hip, 0, u1 / hip],
      [0, 0, 1],
    ];
  } else if (type === "skillion") {
    // cross points opposite the compass downslope, so height rises along it.
    const sign = 1;
    planes = [
      [
        0,
        sign / (v1 - v0 || 1),
        sign > 0 ? -v0 / (v1 - v0 || 1) : v1 / (v1 - v0 || 1),
      ],
    ];
  } else planes = [[0, 0, 1]];
  const fraction = (point) => {
    const [u, v] = uv(point);
    return Math.max(
      0,
      Math.min(1, ...planes.map((p) => p[0] * u + p[1] * v + p[2])),
    );
  };
  return {
    ring,
    uv,
    planes,
    type,
    height,
    minimum,
    rise,
    base: height - rise,
    heightAt: (point) => height - rise + rise * fraction(point),
  };
}

// Split roof faces along their intersections. The original boundary is retained.
function clip(ring, inside) {
  const result = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      fa = inside(a),
      fb = inside(b),
      aIn = fa <= 1e-8,
      bIn = fb <= 1e-8;
    if (aIn) result.push(a);
    if (aIn !== bIn) {
      const t = fa / (fa - fb);
      result.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return result.filter(
    (p, i) =>
      !i || Math.hypot(p[0] - result[i - 1][0], p[1] - result[i - 1][1]) > 1e-7,
  );
}
function wallGeometry(profile) {
  const positions = [],
    uvs = [];
  const reverse = area(profile.ring) > 0;
  const triangle = (a, b, c, ua, ub, uc) => {
    positions.push(...a, ...(reverse ? c : b), ...(reverse ? b : c));
    uvs.push(...ua, ...(reverse ? uc : ub), ...(reverse ? ub : uc));
  };
  const planes = profile.planes;
  for (let i = 0; i < profile.ring.length; i++) {
    const a = profile.ring[i],
      b = profile.ring[(i + 1) % profile.ring.length],
      length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 1e-6) continue;
    const auv = profile.uv(a),
      buv = profile.uv(b),
      cuts = [0, 1];
    for (let j = 0; j < planes.length; j++)
      for (let k = j + 1; k < planes.length; k++) {
        const p = planes[j],
          q = planes[k],
          f = (uv) =>
            (p[0] - q[0]) * uv[0] + (p[1] - q[1]) * uv[1] + p[2] - q[2];
        const fa = f(auv),
          fb = f(buv),
          t = fa / (fa - fb);
        if (Number.isFinite(t) && t > 1e-7 && t < 1 - 1e-7) cuts.push(t);
      }
    cuts.sort((a, b) => a - b);
    for (let j = 1; j < cuts.length; j++) {
      const t0 = cuts[j - 1],
        t1 = cuts[j];
      if (t1 - t0 < 1e-7) continue;
      const p = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0],
        q = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1];
      const ph = profile.heightAt(p),
        qh = profile.heightAt(q),
        bottom = profile.minimum;
      const pa = [p[0], bottom, p[1]],
        pb = [q[0], bottom, q[1]],
        pc = [q[0], qh, q[1]],
        pd = [p[0], ph, p[1]];
      const ua = [(t0 * length) / 4, bottom / 4],
        ub = [(t1 * length) / 4, bottom / 4],
        uc = [(t1 * length) / 4, qh / 4],
        ud = [(t0 * length) / 4, ph / 4];
      triangle(pa, pb, pc, ua, ub, uc);
      triangle(pa, pc, pd, ua, uc, ud);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  return g;
}
export function partGeometries(part) {
  const profile = roofProfile(part),
    result = [
      {
        material: "cathedralStone",
        geometry: wallGeometry(profile),
        source: part.id,
      },
    ];
  for (let i = 0; i < profile.planes.length; i++) {
    const p = profile.planes[i];
    let face = profile.ring;
    for (let j = 0; j < profile.planes.length && face.length >= 3; j++) {
      if (i === j) continue;
      const q = profile.planes[j];
      face = clip(face, (point) => {
        const [u, v] = profile.uv(point);
        return (p[0] - q[0]) * u + (p[1] - q[1]) * v + p[2] - q[2];
      });
    }
    if (face.length < 3 || Math.abs(area(face)) < 1e-6) continue;
    const vertices = face.map(([x, z]) => new THREE.Vector2(x, z));
    const triangles = THREE.ShapeUtils.triangulateShape(vertices, []),
      positions = [],
      uvs = [];
    for (const indices of triangles) {
      const points = indices.map((n) => [
        Math.fround(vertices[n].x),
        Math.fround(vertices[n].y),
      ]);
      const [a, b, c] = points,
        cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      // Clipping can produce coincident/sliver vertices at a roof-plane junction.
      // Check the final float coordinates, then keep all visible faces upward.
      if (Math.abs(cross) < 1e-6) continue;
      if (cross > 0) [points[1], points[2]] = [points[2], points[1]];
      for (const point of points) {
        const local = profile.uv(point);
        positions.push(point[0], profile.heightAt(point), point[1]);
        uvs.push(local[0] / 4, local[1] / 4);
      }
    }
    if (!positions.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    g.computeVertexNormals();
    result.push({
      material:
        part.tags["roof:material"] === "stone"
          ? "cathedralStone"
          : "cathedralMetal",
      geometry: g,
      roof: true,
      source: part.id,
    });
  }
  return result;
}
export function cathedralGeometries(feature, parts) {
  // Low masonry retains unmapped buttress detail from the original outline.
  const foundation = {
    id: feature.osmId,
    tags: { height: "1", "roof:shape": "flat", "roof:material": "stone" },
    points: feature.points,
  };
  return [...partGeometries(foundation), ...parts.flatMap(partGeometries)];
}
