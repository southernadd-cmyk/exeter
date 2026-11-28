import * as THREE from "three";
import { angleDifference } from "./motion.js";
import { FLOOD_DEPTH } from "./flood.js";
import { boatWoodTexture } from "./art.js";

export class RowingBoat {
  constructor(navigation, position) {
    this.navigation = navigation;
    this.reset(position);
  }
  reset(position, heading = 0) {
    this.position = [...position];
    this.heading = heading;
    this.velocity = [0, 0];
    this.phase = 0;
    this.effort = 0;
    this.reversing = false;
    this.impact = 0;
  }
  halt() {
    this.velocity = [0, 0];
    this.effort = 0;
  }
  get speed() {
    return Math.hypot(...this.velocity);
  }
  step(input, dt, strong = false, brake = false) {
    this.impact = 0;
    const length = Math.hypot(input.x, input.z),
      power = length > 0.08 && !brake ? Math.min(1, length) : 0;
    this.effort = power * (strong ? 1.35 : 1);
    if (power) {
      let target = Math.atan2(input.x, -input.z);
      this.reversing =
        Math.abs(angleDifference(target, this.heading)) > Math.PI * 0.72;
      if (this.reversing) target += Math.PI;
      const turn = Math.max(
          -2.8 * dt,
          Math.min(2.8 * dt, angleDifference(target, this.heading)),
        ),
        heading = this.heading + turn;
      if (!this.navigation.blocked(...this.position, heading))
        this.heading = heading;
      this.phase = (this.phase + dt * (strong ? 1.5 : 1.05) * power) % 1;
    }
    const pulse = 0.9 + 0.16 * Math.sin(this.phase * Math.PI * 2),
      speed = power * (strong ? 7.4 : 5.2) * pulse * (this.reversing ? -1 : 1);
    const target = [
        Math.sin(this.heading) * speed,
        -Math.cos(this.heading) * speed,
      ],
      blend = 1 - Math.exp(-dt * (brake ? 6 : power ? 2.1 : 0.95));
    for (let i = 0; i < 2; i++)
      this.velocity[i] += (target[i] - this.velocity[i]) * blend;
    if (!power && this.speed < 0.025) this.velocity = [0, 0];
    const move = this.navigation.move(
      this.position,
      this.velocity[0] * dt,
      this.velocity[1] * dt,
      this.heading,
    );
    if (move.hitX || move.hitZ) this.impact = this.speed;
    this.position = move.position;
    if (move.hitX) this.velocity[0] = 0;
    if (move.hitZ) this.velocity[1] = 0;
  }
}

export function createBoat() {
  const group = new THREE.Group();
  const wood = boatWoodTexture();
  const materials = {
    hull: new THREE.MeshStandardMaterial({
      map: wood,
      color: 0xc19171,
      roughness: 0.48,
    }),
    wood: new THREE.MeshStandardMaterial({
      map: wood,
      color: 0xf1d4a3,
      roughness: 0.64,
    }),
    inside: new THREE.MeshStandardMaterial({
      map: wood,
      color: 0xcaa675,
      roughness: 0.7,
    }),
    coat: new THREE.MeshStandardMaterial({ color: 0xd8ad4b }),
    trousers: new THREE.MeshStandardMaterial({ color: 0x273f4d }),
    skin: new THREE.MeshStandardMaterial({ color: 0xd3ad83 }),
    hair: new THREE.MeshStandardMaterial({ color: 0x493c2e }),
  };
  materials.metal = new THREE.MeshStandardMaterial({
    color: 0x8d8b6d,
    metalness: 0.65,
    roughness: 0.45,
  });
  materials.reflective = new THREE.MeshStandardMaterial({
    color: 0xced4bb,
    roughness: 0.6,
  });
  materials.lamp = new THREE.MeshStandardMaterial({
    color: 0xbaa076,
    emissive: 0xffbf70,
    emissiveIntensity: 0.05,
  });
  materials.lamp.userData.lamp = true;
  const mesh = (geometry, material, position, parent = group) => {
    const m = new THREE.Mesh(geometry, materials[material]);
    m.position.set(...position);
    parent.add(m);
    return m;
  };
  const box = (w, h, d, p, m, parent = group) =>
    mesh(new THREE.BoxGeometry(w, h, d), m, p, parent);
  const outline = [
    [0, -2.12],
    [0.57, -1.65],
    [0.82, -0.5],
    [0.8, 1.35],
    [0.48, 1.9],
    [-0.48, 1.9],
    [-0.8, 1.35],
    [-0.82, -0.5],
    [-0.57, -1.65],
  ];
  const vertices = [],
    hullUvs = [];
  let perimeter = 0;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i],
      b = outline[(i + 1) % outline.length],
      lowA = [a[0] * 0.65, 0.02, a[1] * 0.88],
      lowB = [b[0] * 0.65, 0.02, b[1] * 0.88],
      highA = [a[0], 0.5, a[1]],
      highB = [b[0], 0.5, b[1]];
    vertices.push(...lowA, ...highB, ...lowB, ...lowA, ...highA, ...highB);
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    hullUvs.push(
      perimeter / 3,
      0,
      (perimeter + length) / 3,
      0.5,
      (perimeter + length) / 3,
      0,
      perimeter / 3,
      0,
      perimeter / 3,
      0.5,
      (perimeter + length) / 3,
      0.5,
    );
    perimeter += length;
  }
  const hull = new THREE.BufferGeometry();
  hull.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  hull.setAttribute("uv", new THREE.Float32BufferAttribute(hullUvs, 2));
  hull.computeVertexNormals();
  materials.hull.side = THREE.DoubleSide;
  mesh(hull, "hull", [0, 0, 0]);
  const floor = new THREE.ShapeGeometry(
    new THREE.Shape(
      outline.map(([x, z]) => new THREE.Vector2(x * 0.78, -z * 0.88)),
    ),
  );
  floor.rotateX(-Math.PI / 2);
  mesh(floor, "inside", [0, 0.12, 0]);
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i],
      b = outline[(i + 1) % outline.length],
      beam = box(
        0.1,
        0.1,
        Math.hypot(b[0] - a[0], b[1] - a[1]),
        [(a[0] + b[0]) / 2, 0.52, (a[1] + b[1]) / 2],
        "wood",
      );
    beam.rotation.y = Math.atan2(b[0] - a[0], b[1] - a[1]);
  }
  for (const z of [-1, 0.35, 1.25]) box(1.4, 0.12, 0.24, [0, 0.38, z], "wood");
  for (const side of [-1, 1])
    box(0.08, 0.12, 2.7, [side * 0.43, 0.18, 0.1], "wood");
  const rower = new THREE.Group();
  group.add(rower);
  rower.position.set(0, 0.45, 0.35);
  box(0.52, 0.56, 0.35, [0, 0.48, 0], "coat", rower);
  box(0.44, 0.16, 0.45, [0, 0.12, 0.14], "trousers", rower);
  for (const side of [-1, 1]) {
    box(0.17, 0.16, 0.65, [side * 0.17, 0.04, 0.45], "trousers", rower);
    box(0.2, 0.16, 0.2, [side * 0.17, 0.04, 0.77], "hair", rower);
  }
  mesh(new THREE.IcosahedronGeometry(0.22, 1), "skin", [0, 0.98, 0], rower);
  mesh(
    new THREE.SphereGeometry(0.23, 6, 4, 0, Math.PI * 2, 0, Math.PI * 0.6),
    "hair",
    [0, 1.04, 0],
    rower,
  );
  const arms = [];
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(side * 0.29, 0.62, 0);
    rower.add(arm);
    box(0.14, 0.14, 0.62, [0, -0.05, 0.28], "coat", arm);
    mesh(new THREE.IcosahedronGeometry(0.1, 0), "skin", [0, -0.05, 0.59], arm);
    arms.push(arm);
  }
  for (const side of [-1, 1]) {
    box(0.075, 0.43, 0.035, [side * 0.17, 0.5, 0.19], "reflective", rower);
    mesh(new THREE.TorusGeometry(0.13, 0.025, 4, 8), "metal", [
      side * 0.76,
      0.5,
      0.8,
    ]);
  }
  mesh(new THREE.IcosahedronGeometry(0.065, 0), "skin", [0, 0.98, 0.2], rower);
  box(0.23, 0.08, 0.23, [0, 0.61, -1.4], "metal");
  const lantern = mesh(
    new THREE.CylinderGeometry(0.1, 0.13, 0.26, 6),
    "lamp",
    [0, 0.79, -1.4],
  );
  box(0.28, 0.06, 0.28, [0, 0.95, -1.4], "metal");
  mesh(
    new THREE.TorusGeometry(0.14, 0.02, 4, 9, Math.PI),
    "metal",
    [0, 1.05, -1.4],
  );
  const oars = [];
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.75, 0.46, 0.8);
    group.add(pivot);
    box(2.35, 0.075, 0.075, [side * 0.55, 0, 0], "wood", pivot);
    box(0.75, 0.06, 0.24, [side * 1.72, -0.06, 0], "wood", pivot);
    oars.push({ pivot, side });
  }
  return {
    group,
    rower,
    lantern,
    arms,
    oars,
    dispose() {
      group.traverse((o) => o.geometry?.dispose());
      Object.values(materials).forEach((m) => m.dispose());
      wood.dispose();
    },
  };
}

export function poseBoat(
  model,
  position,
  heading,
  phase,
  effort,
  speed,
  time,
  reducedMotion = false,
) {
  const bob = reducedMotion ? 0 : Math.sin(time * 1.8) * 0.045;
  model.group.position.set(position[0], FLOOD_DEPTH + 0.04 + bob, position[1]);
  model.group.rotation.y = -heading;
  model.group.rotation.z = reducedMotion
    ? 0
    : Math.sin(time * 1.25) * 0.009 +
      Math.sin(phase * Math.PI * 2) * effort * 0.014;
  const stroke = Math.sin(phase * Math.PI * 2),
    swing = effort ? stroke * 0.5 : 0.12;
  for (const { pivot, side } of model.oars) {
    pivot.rotation.y = side * swing;
    pivot.rotation.z =
      side * (effort ? Math.cos(phase * Math.PI * 2) * 0.07 : 0.045);
  }
  model.rower.rotation.x = effort ? stroke * 0.12 : 0;
  for (const arm of model.arms) arm.rotation.x = effort ? stroke * 0.25 : 0;
}
