import * as THREE from "three";
import { FLOOD_DEPTH } from "./flood.js";

// Fictional salvage and player-built objects sit on the mapped water surface.
// They are kept separate from the source city geometry.
export class SurvivalView {
  constructor(city, camp) {
    this.city = city;
    this.camp = camp;
    this.group = new THREE.Group();
    city.scene.add(this.group);
    this.siteObjects = [];
    this.equipmentKey = null;
    this.time = 0;
    this.materials = {
      wood: new THREE.MeshStandardMaterial({
        color: 0xaa8a62,
        roughness: 0.85,
      }),
      dark: new THREE.MeshStandardMaterial({ color: 0x3a4239, roughness: 0.8 }),
      metal: new THREE.MeshStandardMaterial({
        color: 0x839b9d,
        metalness: 0.4,
        roughness: 0.55,
      }),
      cloth: new THREE.MeshStandardMaterial({
        color: 0xe1c994,
        roughness: 1,
        side: THREE.DoubleSide,
      }),
      water: new THREE.MeshStandardMaterial({
        color: 0x6d9d99,
        roughness: 0.4,
      }),
      fish: new THREE.MeshBasicMaterial({
        color: 0xceded3,
        transparent: true,
        opacity: 0.55,
      }),
      gold: new THREE.MeshStandardMaterial({
        color: 0xe5c779,
        emissive: 0xbd8a36,
        emissiveIntensity: 0.45,
      }),
      red: new THREE.MeshStandardMaterial({ color: 0xbf694b }),
    };
    this.dock = new THREE.Group();
    this.dock.position.set(camp[0], FLOOD_DEPTH, camp[1]);
    this.group.add(this.dock);
    for (let i = 0; i < 7; i++)
      this.box(this.dock, 2.8, 0.15, 0.49, [0, 0.12, -1.5 + i * 0.5], "wood");
    for (const x of [-1.12, 1.12])
      this.box(this.dock, 0.33, 0.48, 3.7, [x, -0.12, 0], "dark");
    this.box(this.dock, 0.12, 3.5, 0.12, [-1.3, 1.75, -1.7], "wood");
    this.box(this.dock, 0.9, 0.5, 0.035, [-0.9, 3.15, -1.7], "cloth");
    this.box(this.dock, 0.85, 0.65, 0.7, [0.65, 0.5, 1], "wood");
    this.campExtras = new THREE.Group();
    this.dock.add(this.campExtras);
    this.gear = new THREE.Group();
    city.boat.group.add(this.gear);
    this.line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(),
        new THREE.Vector3(),
      ]),
      new THREE.LineBasicMaterial({
        color: 0xe9e6c3,
        transparent: true,
        opacity: 0.8,
      }),
    );
    this.line.frustumCulled = false;
    this.line.renderOrder = 5;
    this.group.add(this.line);
    this.bobber = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 6, 4),
      this.materials.red,
    );
    this.group.add(this.bobber);
    this.target = new THREE.Mesh(
      new THREE.RingGeometry(2.1, 2.2, 28),
      new THREE.MeshBasicMaterial({
        color: 0xe7d08a,
        transparent: true,
        opacity: 0.6,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.target.rotation.x = -Math.PI / 2;
    this.target.renderOrder = 5;
    this.group.add(this.target);
    this.waypoint = new THREE.Mesh(
      new THREE.RingGeometry(3, 3.25, 4),
      new THREE.MeshBasicMaterial({
        color: 0xf2d994,
        transparent: true,
        opacity: 0.8,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.waypoint.rotation.x = -Math.PI / 2;
    this.waypoint.renderOrder = 5;
    this.group.add(this.waypoint);
    city.atmosphere.register(this.dock);
    city.atmosphere.register(this.gear);
  }
  box(parent, w, h, d, p, key) {
    const o = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      this.materials[key],
    );
    o.position.set(...p);
    parent.add(o);
    return o;
  }
  clear(group) {
    group.traverse((o) => o.geometry?.dispose());
    group.clear();
  }
  sites(sites) {
    for (const o of this.siteObjects) {
      this.group.remove(o.group);
      this.clear(o.group);
    }
    this.siteObjects = [];
    for (const site of sites) {
      const group = new THREE.Group();
      group.position.set(site.point[0], FLOOD_DEPTH, site.point[1]);
      if (site.kind === "salvage") {
        this.box(group, 1.1, 0.5, 0.75, [0, 0.12, 0], "wood");
        this.box(group, 1.16, 0.08, 0.12, [0, 0.4, 0], "cloth");
        this.box(group, 0.35, 0.24, 0.5, [1, 0.1, -0.7], "water");
        this.box(group, 1.1, 0.1, 0.24, [-1, 0.04, 0.6], "wood");
      } else
        for (let i = 0; i < 3; i++) {
          const fish = this.box(
            group,
            0.23,
            0.04,
            0.72,
            [(i - 1) * 1.05, -0.06, (i % 2) * 0.8],
            "fish",
          );
          fish.rotation.y = 0.5;
          const tail = this.box(
            group,
            0.45,
            0.04,
            0.16,
            [(i - 1) * 1.05 - 0.15, -0.06, (i % 2) * 0.8 + 0.35],
            "fish",
          );
          tail.rotation.y = 0.5;
        }
      this.group.add(group);
      this.city.atmosphere.register(group);
      this.siteObjects.push({ site, group });
    }
  }
  equipment(upgrades) {
    const key = Object.keys(upgrades)
      .filter((k) => upgrades[k])
      .sort()
      .join();
    if (key === this.equipmentKey) return;
    this.equipmentKey = key;
    this.clear(this.gear);
    this.clear(this.campExtras);
    this.box(
      this.gear,
      0.035,
      0.035,
      2.1,
      [-0.5, 0.68, -0.4],
      "wood",
    ).rotation.y = -0.12;
    if (upgrades.bench) {
      this.box(this.campExtras, 1.2, 0.14, 0.65, [-0.45, 0.95, -0.7], "wood");
      for (const x of [-0.9, 0])
        this.box(this.campExtras, 0.09, 0.8, 0.55, [x, 0.55, -0.7], "dark");
      this.box(this.campExtras, 0.35, 0.15, 0.22, [-0.4, 1.1, -0.7], "metal");
    }
    if (upgrades.filter) {
      this.box(this.campExtras, 0.55, 0.8, 0.55, [0.9, 0.6, -0.9], "water");
      this.box(this.gear, 0.38, 0.46, 0.42, [0.4, 0.56, -0.85], "water");
    }
    if (upgrades.stove) {
      this.box(this.campExtras, 0.55, 0.45, 0.5, [-0.75, 0.42, 0.65], "metal");
      this.box(this.campExtras, 0.16, 0.8, 0.16, [-0.92, 0.85, 0.8], "dark");
      this.box(this.gear, 0.3, 0.2, 0.28, [-0.35, 0.5, -0.8], "metal");
    }
    if (upgrades.crate) {
      for (const side of [-1, 1])
        this.box(this.gear, 0.45, 0.4, 0.55, [side * 0.43, 0.56, 1.15], "wood");
    }
    if (upgrades.hull)
      for (const side of [-1, 1])
        this.box(this.gear, 0.08, 0.15, 2.2, [side * 0.78, 0.27, 0], "metal");
    if (upgrades.hook)
      this.box(
        this.gear,
        0.035,
        0.035,
        2.4,
        [-0.48, 0.63, -0.35],
        "wood",
      ).rotation.y = 0.12;
    if (upgrades.net) {
      const net = new THREE.Mesh(
        new THREE.RingGeometry(0.28, 0.34, 8),
        this.materials.cloth,
      );
      net.rotation.x = -Math.PI / 2;
      net.position.set(0.55, 0.63, -0.4);
      this.gear.add(net);
    }
    if (upgrades.magnet)
      this.box(this.gear, 0.28, 0.2, 0.25, [0, 0.6, -1.05], "red");
    if (upgrades.shelter) {
      for (const x of [-1.25, 1.25])
        for (const z of [-1.7, 1.7])
          this.box(this.campExtras, 0.09, 2.3, 0.09, [x, 1.25, z], "wood");
      this.box(this.campExtras, 2.8, 0.08, 3.8, [0, 2.45, 0], "cloth");
    }
    this.city.atmosphere.register(this.gear);
    this.city.atmosphere.register(this.campExtras);
  }
  update(dt, model, position, target, waypoint) {
    if (!this.city.reducedMotion) this.time += dt;
    this.equipment(model.profile.upgrades);
    for (let i = 0; i < this.siteObjects.length; i++) {
      const o = this.siteObjects[i];
      o.group.visible =
        (model.run?.sites[o.site.id] || 0) < 3 &&
        Math.abs(o.site.point[0] - position[0]) < 260 &&
        Math.abs(o.site.point[1] - position[1]) < 260;
      if (o.group.visible) {
        o.group.position.y =
          FLOOD_DEPTH + Math.sin(this.time * 1.1 + i) * 0.045;
        o.group.rotation.y = Math.sin(this.time * 0.2 + i) * 0.12;
      }
    }
    const c = model.cast;
    this.line.visible = this.bobber.visible = Boolean(c);
    if (c) {
      const end = new THREE.Vector3(
        c.site.point[0],
        FLOOD_DEPTH + 0.16 + Math.sin(this.time * 8) * 0.045,
        c.site.point[1],
      );
      this.bobber.position.copy(end);
      const p = this.line.geometry.attributes.position;
      p.setXYZ(0, position[0] - 0.5, FLOOD_DEPTH + 1.2, position[1]);
      p.setXYZ(1, end.x, end.y, end.z);
      p.needsUpdate = true;
    }
    this.target.visible = Boolean(target) && !c;
    if (target)
      this.target.position.set(
        target.point[0],
        FLOOD_DEPTH + 0.09,
        target.point[1],
      );
    this.waypoint.visible = Boolean(waypoint);
    if (waypoint)
      this.waypoint.position.set(
        waypoint.point[0],
        FLOOD_DEPTH + 0.1,
        waypoint.point[1],
      );
  }
  dispose() {
    this.clear(this.group);
    this.clear(this.gear);
    this.line.material.dispose();
    this.target.material.dispose();
    this.waypoint.material.dispose();
    for (const m of Object.values(this.materials)) m.dispose();
    this.city.scene.remove(this.group);
    this.city.boat.group.remove(this.gear);
  }
}
