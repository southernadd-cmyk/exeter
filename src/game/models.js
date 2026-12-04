import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// Original low-poly vehicles and people. Each model is one merged geometry
// with vertex colours, so a car is a single draw call. White vertices take
// the material colour (the paint); dark parts stay dark.
function box(w, h, d, x, y, z, color) {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  g.translate(x, y, z);
  const c = new THREE.Color(color),
    n = g.attributes.position.count,
    colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  g.deleteAttribute("uv");
  return g;
}
function merge(parts) {
  const g = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  g.computeBoundingSphere();
  return g;
}
const GLASS = 0x1d2a33,
  TYRE = 0x151515,
  LIGHT = 0xfff3c4,
  TAIL = 0xb0201c,
  TRIM = 0x2a2a2a;

// Dimensions are metres; front of the vehicle faces -z.
export const VEHICLE_TYPES = {
  hatch: { length: 4.0, width: 1.75, mass: 1.0, top: 0.95, accel: 7.5, speed: 44 },
  saloon: { length: 4.6, width: 1.8, mass: 1.2, top: 0.95, accel: 8.5, speed: 52 },
  sports: { length: 4.3, width: 1.85, mass: 1.1, top: 0.72, accel: 12, speed: 64 },
  van: { length: 5.2, width: 2.0, mass: 1.8, top: 1.55, accel: 6, speed: 38 },
  taxi: { length: 4.6, width: 1.8, mass: 1.2, top: 0.95, accel: 8, speed: 48 },
  police: { length: 4.7, width: 1.85, mass: 1.25, top: 0.95, accel: 11, speed: 60 },
  bus: { length: 11.5, width: 2.5, mass: 5, top: 1.9, accel: 3.6, speed: 26 },
};

function carGeometry(type) {
  const t = VEHICLE_TYPES[type],
    L = t.length,
    W = t.width,
    parts = [];
  const wheel = (x, z) => parts.push(box(0.32, 0.62, 0.66, x, 0.31, z, TYRE));
  if (type === "bus") {
    parts.push(box(W, 2.6, L, 0, 1.65, 0, 0xffffff));
    parts.push(box(W + 0.02, 0.9, L - 1.2, 0, 2.15, 0.2, GLASS));
    parts.push(box(W - 0.2, 1.2, 0.05, 0, 2.0, -L / 2 - 0.01, GLASS));
    parts.push(box(W - 0.3, 0.05, L - 0.8, 0, 2.97, 0, 0xdedede));
    parts.push(box(W + 0.03, 0.3, L, 0, 0.55, 0, TRIM));
    for (const z of [-L / 2 + 1.8, L / 2 - 2.4]) {
      wheel(-W / 2 + 0.1, z);
      wheel(W / 2 - 0.1, z);
    }
  } else {
    const bodyH = type === "van" ? 1.7 : type === "sports" ? 0.55 : 0.68;
    parts.push(box(W, bodyH, L, 0, 0.3 + bodyH / 2, 0, 0xffffff));
    if (type === "van") {
      parts.push(box(W - 0.06, 0.6, 1.0, 0, 1.6, -L / 2 + 0.85, GLASS));
    } else {
      const cabin = type === "sports" ? 1.6 : type === "hatch" ? 2.1 : 2.2,
        cz = type === "hatch" ? 0.35 : 0.15,
        ch = type === "sports" ? 0.42 : 0.52;
      parts.push(box(W - 0.2, ch, cabin, 0, 0.3 + bodyH + ch / 2, cz, GLASS));
      parts.push(box(W - 0.3, 0.06, cabin - 0.5, 0, 0.3 + bodyH + ch + 0.03, cz + 0.1, 0xffffff));
    }
    if (type === "taxi") parts.push(box(0.6, 0.2, 0.3, 0, 1.75, 0.2, 0xfff07a));
    if (type === "police") {
      parts.push(box(0.5, 0.18, 0.3, -0.28, 1.6, 0.1, 0x2050ff));
      parts.push(box(0.5, 0.18, 0.3, 0.28, 1.6, 0.1, 0xff2020));
      parts.push(box(W + 0.02, 0.18, L * 0.7, 0, 0.75, 0, 0x2c4fd6));
    }
    for (const z of [-L / 2 + 0.75, L / 2 - 0.75]) {
      wheel(-W / 2 + 0.08, z);
      wheel(W / 2 - 0.08, z);
    }
  }
  parts.push(box(0.35, 0.16, 0.05, -W / 2 + 0.3, 0.75, -L / 2 - 0.01, LIGHT));
  parts.push(box(0.35, 0.16, 0.05, W / 2 - 0.3, 0.75, -L / 2 - 0.01, LIGHT));
  parts.push(box(0.35, 0.16, 0.05, -W / 2 + 0.3, 0.8, L / 2 + 0.01, TAIL));
  parts.push(box(0.35, 0.16, 0.05, W / 2 - 0.3, 0.8, L / 2 + 0.01, TAIL));
  return merge(parts);
}

const geometryCache = new Map();
export function vehicleGeometry(type) {
  if (!geometryCache.has(type)) geometryCache.set(type, carGeometry(type));
  return geometryCache.get(type);
}

export const PAINTS = [
  0xb3261e, 0x2b5aa8, 0xe8e6df, 0x1d1d1f, 0x7b8a8f, 0x2f6b3d, 0xd8a02a, 0x6b2f6b,
  0x9fb7c9, 0x8c4a2a, 0xc9c3b0, 0x3a3f8f,
];
export function vehicleMesh(type, paint) {
  const color =
    type === "taxi" ? 0x1b1b1b : type === "police" ? 0xf2f2f2 : type === "bus" ? 0xd8392b : paint;
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, color });
  const mesh = new THREE.Mesh(vehicleGeometry(type), material);
  mesh.castShadow = true;
  return mesh;
}

export function personGeometry() {
  const parts = [
    box(0.22, 0.8, 0.22, -0.13, 0.4, 0, 0x2b3446),
    box(0.22, 0.8, 0.22, 0.13, 0.4, 0, 0x2b3446),
    box(0.56, 0.68, 0.32, 0, 1.15, 0, 0xffffff),
    box(0.15, 0.6, 0.18, -0.36, 1.12, 0, 0xffffff),
    box(0.15, 0.6, 0.18, 0.36, 1.12, 0, 0xffffff),
    box(0.3, 0.3, 0.3, 0, 1.68, 0, 0xd9a888),
    box(0.32, 0.12, 0.32, 0, 1.86, 0.02, 0x3a2a1e),
  ];
  return merge(parts);
}

// A railway carriage, 20 m long. `front` adds a cab at the -z end.
export function carriageGeometry(front, livery) {
  const L = 19.5,
    W = 2.75,
    parts = [];
  parts.push(box(W, 2.7, L, 0, 2.15, 0, livery.body));
  parts.push(box(W + 0.02, 0.6, L - 1.5, 0, 2.55, 0, GLASS));
  parts.push(box(W - 0.4, 0.15, L - 0.6, 0, 3.55, 0, livery.roof));
  parts.push(box(W + 0.03, 0.25, L, 0, 1.2, 0, livery.stripe));
  parts.push(box(W - 0.4, 0.5, L - 3, 0, 0.6, 0, TRIM));
  if (front) {
    parts.push(box(W - 0.2, 0.9, 0.08, 0, 2.7, -L / 2 - 0.02, GLASS));
    parts.push(box(W, 1.0, 0.1, 0, 1.6, -L / 2 - 0.04, livery.nose));
    parts.push(box(0.4, 0.2, 0.06, -0.8, 1.4, -L / 2 - 0.1, LIGHT));
    parts.push(box(0.4, 0.2, 0.06, 0.8, 1.4, -L / 2 - 0.1, LIGHT));
  }
  const g = merge(parts);
  return g;
}
export const LIVERIES = [
  { body: 0x1f4d3a, roof: 0x9a9a92, stripe: 0xd9c27a, nose: 0xf0c419 },
  { body: 0x2a3d7a, roof: 0x8f949c, stripe: 0xffffff, nose: 0xf0c419 },
  { body: 0x9fa3a8, roof: 0x6c6f74, stripe: 0x6a2d8f, nose: 0xf0c419 },
];
