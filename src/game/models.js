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
// Eight-sided bevelled profile with a tapered shoulder, rather than a box.
// Each face has its own normal, preserving the crisp retro low-poly shading.
function body(w,h,d,x,y,z,color,taper=0.91) {
  const ring = (ww,dd,yy) => {
    const a=ww/2,b=dd/2,k=Math.min(0.18,ww*0.12,dd*0.12);
    return [[-a+k,yy,-b],[a-k,yy,-b],[a,yy,-b+k],[a,yy,b-k],[a-k,yy,b],[-a+k,yy,b],[-a,yy,b-k],[-a,yy,-b+k]];
  };
  const rings=[ring(w*0.96,d*0.98,-h/2),ring(w,d,h*0.13),ring(w*taper,d*0.95,h/2)];
  const pos=[];
  const tri=(a,b,c)=>pos.push(...a,...b,...c);
  for(let j=1;j<rings.length;j++) for(let i=0;i<8;i++){
    const k=(i+1)%8,a=rings[j-1][i],b=rings[j-1][k],c=rings[j][k],e=rings[j][i];
    tri(a,e,c);tri(a,c,b);
  }
  for(let i=1;i<7;i++){tri(rings[0][0],rings[0][i],rings[0][i+1]);tri(rings[2][0],rings[2][i+1],rings[2][i]);}
  const g=new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));g.computeVertexNormals();g.translate(x,y,z);
  const colours=new Float32Array(pos.length),c=new THREE.Color(color);
  for(let i=0;i<pos.length;i+=3)c.toArray(colours,i);
  g.setAttribute("color",new THREE.BufferAttribute(colours,3));
  return g;
}
function merge(parts) {
  const g = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  g.computeBoundingSphere();
  return g;
}
const GLASS = 0x345064,
  TYRE = 0x151515,
  LIGHT = 0xfff3c4,
  TAIL = 0xb0201c,
  TRIM = 0x2a2a2a;

// Today's traffic in Exeter: original, unbranded vehicle types, sized like
// typical modern UK vehicles. Dimensions are metres; the front faces -z.
// `cabin` is the glasshouse, as insets from the front and back bumpers.
export const VEHICLE_TYPES = {
  supermini: { name: "small hatchback", length: 4.05, width: 1.78, height: 1.45, mass: 1.0, accel: 7, speed: 46, cabin: [1.2, 0.25] },
  hatch: { name: "hatchback", length: 4.3, width: 1.8, height: 1.46, mass: 1.1, accel: 8, speed: 50, cabin: [1.3, 0.22] },
  crossover: { name: "small SUV", length: 4.25, width: 1.8, height: 1.58, mass: 1.25, accel: 7.5, speed: 48, cabin: [1.25, 0.25], raised: true },
  suv: { name: "SUV", length: 4.7, width: 1.9, height: 1.72, mass: 1.5, accel: 8.5, speed: 52, cabin: [1.35, 0.2], raised: true },
  estate: { name: "estate", length: 4.75, width: 1.83, height: 1.48, mass: 1.3, accel: 8.5, speed: 54, cabin: [1.4, 0.18] },
  saloon: { name: "saloon", length: 4.75, width: 1.83, height: 1.45, mass: 1.3, accel: 9, speed: 56, cabin: [1.45, 0.95] },
  mpv: { name: "people carrier", length: 4.6, width: 1.85, height: 1.75, mass: 1.4, accel: 7, speed: 46, cabin: [0.95, 0.15] },
  sports: { name: "coupé", length: 4.4, width: 1.86, height: 1.3, mass: 1.15, accel: 12, speed: 66, cabin: [1.7, 0.75] },
  pickup: { name: "pickup", length: 5.35, width: 1.87, height: 1.82, mass: 1.8, accel: 7, speed: 46, cabin: [1.55, 2.35], raised: true },
  smallvan: { name: "small van", length: 4.45, width: 1.82, height: 1.85, mass: 1.4, accel: 6.5, speed: 44, cabin: [1.15, 2.6], box: true },
  van: { name: "panel van", length: 5.5, width: 2.05, height: 2.55, mass: 2.0, accel: 6, speed: 40, cabin: [0.95, 3.95], box: true },
  // Most Exeter taxis are private hire: ordinary cars, often white, with
  // the firm's sign on the doors and no roof light. Hackney cabs have one.
  taxi: { name: "private hire taxi", length: 4.85, width: 1.86, height: 1.48, mass: 1.3, accel: 8, speed: 52, cabin: [1.45, 0.95], sign: "door" },
  taximpv: { name: "private hire people carrier", length: 4.6, width: 1.85, height: 1.75, mass: 1.4, accel: 7, speed: 46, cabin: [0.95, 0.15], sign: "door" },
  hackney: { name: "hackney cab", length: 4.75, width: 1.83, height: 1.47, mass: 1.3, accel: 8, speed: 50, cabin: [1.4, 0.18], sign: "roof" },
  police: { name: "police car", length: 4.9, width: 1.86, height: 1.5, mass: 1.4, accel: 11, speed: 62, cabin: [1.4, 0.18] },
  ambulance: { name: "ambulance", length: 6.9, width: 2.3, height: 2.95, mass: 3.2, accel: 5.5, speed: 44, health: 220 },
  bus: { name: "single-decker bus", length: 11.8, width: 2.55, height: 3.1, mass: 6, accel: 3.6, speed: 26, health: 300 },
  decker: { name: "double-decker bus", length: 10.9, width: 2.55, height: 4.35, mass: 7, accel: 3.2, speed: 24, health: 320 },
  refuse: { name: "bin lorry", length: 10, width: 2.5, height: 3.4, mass: 7, accel: 3, speed: 22, health: 300 },
};

const PAINT = 0xffffff; // replaced by the vehicle's paint colour
const BLUE_LAMP = 0x2f6bff;
const BUS_UPPER = 0xeeeee8;

// UK retroreflective "Battenburg" chequers along both sides, two rows.
function chequers(parts, W, y, h, a, b, from, to) {
  const n = Math.max(1, Math.round((to - from) / 0.6)),
    step = (to - from) / n;
  for (let row = 0; row < 2; row++)
    for (let i = 0; i < n; i++) {
      const z = from + (i + 0.5) * step,
        c = (i + row) % 2 ? a : b;
      for (const s of [-1, 1]) parts.push(box(0.03, h / 2, step, s * (W / 2 + 0.01), y + (row - 0.5) * (h / 2), z, c));
    }
}
function wheels(parts, W, r, axles) {
  for (const z of axles) for (const s of [-1, 1]) parts.push(box(0.26, r * 2, r * 2, s * (W / 2 - 0.12), r, z, TYRE));
}
function lamps(parts, L, W, y, rear = y + 0.05) {
  for (const s of [-1, 1]) {
    parts.push(box(0.36, 0.14, 0.05, s * (W / 2 - 0.3), y, -L / 2 - 0.01, LIGHT));
    parts.push(box(0.3, 0.16, 0.05, s * (W / 2 - 0.25), rear, L / 2 + 0.01, TAIL));
    // Visible from above, with inset lamp surrounds.
    parts.push(box(0.35,0.035,0.16,s*(W/2-0.28),y+0.15,-L/2+0.13,LIGHT));
    parts.push(box(0.30,0.035,0.13,s*(W/2-0.25),rear+0.10,L/2-0.12,TAIL));
  }
}
const lightbar = (parts, y, z, w = 1.1) => parts.push(box(w, 0.12, 0.26, 0, y + 0.06, z, BLUE_LAMP));

function carGeometry(type) {
  const t = VEHICLE_TYPES[type],
    L = t.length,
    W = t.width,
    H = t.height,
    parts = [];
  if (type === "bus" || type === "decker") {
    const decks = type === "decker" ? 2 : 1;
    // Two-tone: coloured skirt, pale upper body and roof (original liveries).
    parts.push(box(W, 1.05, L, 0, 0.35 + 0.525, 0, PAINT));
    parts.push(box(W, H - 1.4, L, 0, 1.4 + (H - 1.4) / 2, 0, BUS_UPPER));
    parts.push(box(W + 0.02, 0.18, L - 2.5, 0, 1.42, 0.6, PAINT));
    for (let d = 0; d < decks; d++) parts.push(box(W + 0.02, 0.95, L - 1.4, 0, 1.95 + d * 1.95, 0.35, GLASS));
    parts.push(box(W - 0.2, decks === 2 ? 3.2 : 1.6, 0.05, 0, decks === 2 ? 2.6 : 1.85, -L / 2 - 0.01, GLASS));
    parts.push(box(1.6, 0.25, 0.05, 0, H - 0.3, -L / 2 - 0.02, 0xffa02a)); // destination display
    parts.push(box(W + 0.03, 0.35, L, 0, 0.5, 0, TRIM));
    parts.push(box(W - 0.4, 0.3, 2.5, 0, H + 0.15, L / 2 - 1.6, 0x9a9da0)); // roof pod
    wheels(parts, W, 0.5, [-L / 2 + 2.6, L / 2 - 3.2]);
    lamps(parts, L, W, 0.75);
    return merge(parts);
  }
  if (type === "refuse") {
    parts.push(box(W, 1.9, 2.0, 0, 1.45, -L / 2 + 1.0, PAINT)); // cab
    parts.push(box(W + 0.02, 0.8, 1.6, 0, 1.95, -L / 2 + 0.95, GLASS));
    parts.push(box(W, 2.75, L - 2.3, 0, 0.6 + 2.75 / 2, 1.15, 0xc9ccd0)); // compactor body
    parts.push(box(W - 0.2, 2.0, 0.5, 0, 1.6, L / 2 - 0.1, 0x6b6e72)); // tailgate
    parts.push(box(W + 0.03, 0.25, L - 2.3, 0, 1.0, 1.15, 0x3c8a3c));
    parts.push(box(0.6, 0.12, 0.3, 0, 2.46, -L / 2 + 1.4, 0xffa000)); // amber beacons
    wheels(parts, W, 0.52, [-L / 2 + 1.5, L / 2 - 3.2, L / 2 - 1.9]);
    lamps(parts, L, W, 0.8);
    return merge(parts);
  }
  if (type === "ambulance") {
    parts.push(box(W - 0.15, 1.3, 1.8, 0, 1.0, -L / 2 + 0.9, PAINT)); // van front
    parts.push(box(W - 0.2, 0.55, 0.9, 0, 1.6, -L / 2 + 1.55, GLASS));
    parts.push(box(W, H - 0.45, L - 1.7, 0, 0.45 + (H - 0.45) / 2, 0.85, PAINT)); // box body
    chequers(parts, W, 1.15, 0.7, 0x2f9a3c, 0xf6e600, -L / 2 + 1.8, L / 2 - 0.1);
    lightbar(parts, H, -L / 2 + 1.85, W - 0.3);
    lightbar(parts, H, L / 2 - 0.2, W - 0.3);
    wheels(parts, W, 0.4, [-L / 2 + 1.0, L / 2 - 1.7]);
    lamps(parts, L, W, 0.8);
    return merge(parts);
  }
  const clear = t.raised ? 0.24 : 0.17,
    wheel = t.raised ? 0.38 : t.box ? 0.35 : 0.32,
    belt = t.box ? 1.15 : t.raised ? 1.05 : type === "sports" ? 0.82 : 0.92,
    [cf, cb] = t.cabin,
    cabinLen = L - cf - cb,
    cabinZ = (cf - cb) / 2;
  parts.push(body(W, belt - clear, L, 0, (clear + belt) / 2, 0, PAINT));
  if (t.box) {
    // Cab and cargo box under one roof.
    parts.push(box(W, H - belt, L - cf + 0.15, 0, belt + (H - belt) / 2, (cf - 0.15) / 2, PAINT));
    parts.push(box(W + 0.02, Math.min(0.55, H - belt - 0.2), 0.8, 0, belt + 0.32, -L / 2 + cf + 0.25, GLASS));
    parts.push(box(W - 0.16, 0.5, 0.06, 0, belt + 0.3, -L / 2 + cf - 0.13, GLASS));
  } else {
    parts.push(body(W - 0.14, H - belt - 0.05, cabinLen, 0, belt + (H - belt - 0.05) / 2, cabinZ, GLASS, 0.83));
    // Roof, set back so the windscreen and rear window show from above.
    parts.push(body(W - 0.42, 0.08, Math.max(0.6, cabinLen - 1.25), 0, H - 0.02, cabinZ + 0.12, PAINT));
    parts.push(box(W*0.55,0.025,0.07,0,belt+0.015,-L/2+0.42,TRIM));
    for (const s of [-1, 1]) parts.push(box(0.16, 0.1, 0.12, s * (W / 2 + 0.06), belt + 0.08, -L / 2 + cf + 0.15, PAINT)); // mirrors
  }
  if (type === "pickup") parts.push(box(W - 0.25, 0.08, cb - 0.25, 0, belt - 0.05, L / 2 - cb / 2, TRIM)); // load bed
  if (t.sign === "roof") parts.push(box(0.55, 0.16, 0.24, 0, H + 0.08, cabinZ - 0.2, 0xffe25a));
  if (t.sign === "door")
    for (const s of [-1, 1]) parts.push(box(0.03, 0.26, 1.3, s * (W / 2 + 0.01), (clear + belt) / 2 + 0.06, cabinZ - 0.05, 0xf2b81c));
  if (type === "police") {
    chequers(parts, W, (clear + belt) / 2 + 0.05, belt - clear - 0.1, 0x1c3fc4, 0xf6e600, -L / 2 + 0.5, L / 2 - 0.4);
    lightbar(parts, H, cabinZ - 0.3);
  }
  parts.push(box(W + 0.02, 0.14, 0.1, 0, clear + 0.12, -L / 2 - 0.02, TRIM)); // bumpers
  parts.push(box(W + 0.02, 0.14, 0.1, 0, clear + 0.12, L / 2 + 0.02, TRIM));
  wheels(parts, W, wheel, [-L / 2 + Math.min(0.9, cf * 0.68), L / 2 - (type === "van" ? 1.1 : 0.85)]);
  lamps(parts, L, W, belt - 0.15, type === "saloon" || type === "sports" ? belt - 0.1 : belt + 0.05);
  return merge(parts);
}

// One geometry per type and paint, with the paint baked into the vertex
// colours so liveries keep their own colours (signs, chequers, lamps).
const geometryCache = new Map();
export function vehicleGeometry(type, paint = PAINT) {
  const base = `${type}:${PAINT}`,
    key = `${type}:${paint}`;
  if (!geometryCache.has(base)) geometryCache.set(base, carGeometry(type));
  if (!geometryCache.has(key)) {
    const g = geometryCache.get(base).clone(),
      col = g.attributes.color,
      c = new THREE.Color(paint);
    for (let i = 0; i < col.count; i++)
      if (col.getX(i) === 1 && col.getY(i) === 1 && col.getZ(i) === 1) col.setXYZ(i, c.r, c.g, c.b);
    geometryCache.set(key, g);
  }
  return geometryCache.get(key);
}

// UK fleet neutrals with an intentionally more colourful retro-game mix.
const CAR_COLOURS = [
  [0x858b94, 10], [0x4a4f55, 7], [0x171a22, 10], [0xf1f1ee, 13], [0x214c9c, 9], [0x4f8dc8, 7],
  [0xb8bcc0, 9], [0xc52d27, 11], [0x31814b, 6], [0xe58a25, 5], [0x8a6947, 2], [0xdcc84b, 5], [0x8a487e, 4], [0x228c90, 4],
];
const VAN_COLOURS = [[0xf3f3f0, 78], [0xb8bcc0, 8], [0x1f3f7a, 6], [0x111214, 5], [0xa8201c, 3]];
const PRIVATE_HIRE_COLOURS = [[0xf1f1ee, 80], [0xb8bcc0, 10], [0x111214, 6], [0x4a4f55, 4]];
const HACKNEY_COLOURS = [[0x111214, 40], [0x4a4f55, 25], [0xb8bcc0, 20], [0xf1f1ee, 15]];
// Original bus liveries, not any real operator's.
const BUS_COLOURS = [[0x1f6f78, 1], [0x2a4f9c, 1], [0x7a2244, 1]];
export function pickWeighted(list, random = Math.random) {
  let r = random() * list.reduce((s, c) => s + c[1], 0);
  for (const [c, w] of list) if ((r -= w) < 0) return c;
  return list[0][0];
}
export function paintFor(type, random = Math.random) {
  if (type === "police" || type === "ambulance") return PAINT;
  if (type === "refuse") return 0xf1f1ee;
  if (type === "van" || type === "smallvan") return pickWeighted(VAN_COLOURS, random);
  if (type === "taxi" || type === "taximpv") return pickWeighted(PRIVATE_HIRE_COLOURS, random);
  if (type === "hackney") return pickWeighted(HACKNEY_COLOURS, random);
  if (type === "bus" || type === "decker") return pickWeighted(BUS_COLOURS, random);
  return pickWeighted(CAR_COLOURS, random);
}
export function vehicleMesh(type, paint = paintFor(type)) {
  const material = new THREE.MeshPhongMaterial({ vertexColors: true, color: 0xffffff, shininess: 36, specular: 0x777777 });
  const mesh = new THREE.Mesh(vehicleGeometry(type, paint), material);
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
