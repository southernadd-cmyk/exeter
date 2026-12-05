import * as THREE from "three";
import { carriageGeometry, LIVERIES } from "./models.js";
import { project } from "../geo.js";

const CAR = 20; // carriage pitch, metres
const MAX_SPEED = 24; // ~54 mph through the city
const ACCEL = 0.7,
  BRAKE = 0.9;

// Platform stops, approximately at the middle of each mapped station.
export const STATIONS = [
  { name: "Exeter St Davids", at: project([-3.54345, 50.72925]) },
  { name: "Exeter Central", at: project([-3.53335, 50.72645]) },
  { name: "St James Park", at: project([-3.52135, 50.73095]) },
  { name: "Exeter St Thomas", at: project([-3.53935, 50.71745]) },
];

// Trains run on the mapped track: through St David's and Blackboy tunnels
// (the track grade is interpolated between portals, so trains pass below
// the hill), over the viaducts, and reverse at the edge of the map.
export class Train {
  constructor(game, network, edge, cars, livery) {
    this.game = game;
    this.net = network;
    this.route = [edge];
    this.head = Math.min(edge.length, CAR * cars + 5);
    this.cars = cars;
    this.speed = 0;
    this.wait = 0;
    this.deadEnd = false;
    this.lastStation = null;
    this.meshes = [];
    for (let i = 0; i < cars; i++) {
      const front = i === 0 || i === cars - 1;
      const mesh = new THREE.Mesh(carriageGeometry(front, livery), new THREE.MeshLambertMaterial({ vertexColors: true }));
      mesh.castShadow = true;
      mesh.rotation.order = "YXZ";
      if (i === cars - 1) mesh.userData.flip = true;
      game.view.scene.add(mesh);
      this.meshes.push(mesh);
    }
    this.length = cars * CAR;
    // Make sure there is track behind the train.
    this.extend();
  }
  total() {
    return this.route.reduce((s, e) => s + e.length, 0);
  }
  // Where the line ends for this train: the end of the track, or where it
  // leaves the playable area (the railway runs on beyond the map).
  end() {
    return this.endAt ?? this.total();
  }
  // The first point ahead where the track leaves the playable area (+120 m)
  // after being inside it; a train that starts outside still runs in.
  findEnd() {
    if (this.endAt != null) return;
    const b = this.game.world.bounds,
      M = 120;
    const isOut = (x, z) => x < b[0] - M || x > b[2] + M || z < b[1] - M || z > b[3] + M;
    const here = this.at(this.head);
    let start = 0,
      inside = !isOut(here.x, here.z);
    for (const e of this.route) {
      for (let i = 0; i < e.points.length; i++) {
        if (start + e.cum[i] <= this.head) continue;
        const [x, z] = e.points[i];
        const out = isOut(x, z);
        if (!out) inside = true;
        else if (inside) {
          this.endAt = start + e.cum[i];
          this.deadEnd = true;
          return;
        }
      }
      start += e.length;
    }
  }
  extend() {
    this.findEnd();
    while (!this.deadEnd && this.total() - this.head < 600) {
      const last = this.route.at(-1);
      const next = this.net.next(last, Math.random, 0.92);
      if (!next || next === last.twin) {
        this.deadEnd = true;
        break;
      }
      this.route.push(next);
      this.findEnd();
    }
    while (this.route.length > 1 && this.route[0].length < this.head - this.length - 60) {
      this.head -= this.route[0].length;
      if (this.endAt != null) this.endAt -= this.route[0].length;
      this.route.shift();
    }
  }
  at(d) {
    let i = 0;
    d = Math.max(0, d);
    while (i < this.route.length - 1 && d > this.route[i].length) {
      d -= this.route[i].length;
      i++;
    }
    return this.net.at(this.route[i], Math.min(d, this.route[i].length));
  }
  reverse() {
    const total = this.total();
    this.route = this.route.map((e) => e.twin).reverse();
    this.head = total - (this.head - this.length);
    this.deadEnd = false;
    this.endAt = null;
    // Running back the other way, it calls at the stations again.
    this.lastStation = null;
    this.meshes.reverse();
    for (const m of this.meshes) m.userData.flip = !m.userData.flip;
    this.extend();
  }
  stopDistance() {
    let best = Infinity;
    if (this.deadEnd) best = this.end() - this.head - 2;
    // Stop with the middle of the train at the middle of the platforms: find
    // the point of the track nearest each station, from the middle of the
    // train onwards, and how far the head still has to go to bring the
    // middle there.
    const half = this.length / 2;
    for (const st of STATIONS) {
      if (st === this.lastStation) continue;
      let near = null;
      for (let d = -half; d < 260; d += 2) {
        const p = this.at(this.head + d),
          dist = Math.hypot(p.x - st.at[0], p.z - st.at[1]);
        if (dist < 22 && (!near || dist < near.dist)) near = { d, dist };
        else if (near && dist > near.dist + 4) break;
      }
      if (near) best = Math.min(best, Math.max(0, near.d + half));
    }
    return best;
  }
  update(dt) {
    if (this.wait > 0) {
      this.wait -= dt;
      if (this.wait <= 0 && this.deadEnd && this.end() - this.head < 6) this.reverse();
    } else {
      this.extend();
      const stop = this.stopDistance();
      const target = Math.min(MAX_SPEED, Math.sqrt(Math.max(0, 2 * BRAKE * stop)));
      if (target > this.speed) this.speed = Math.min(target, this.speed + ACCEL * dt);
      else this.speed = Math.max(target, this.speed - BRAKE * 2.5 * dt);
      this.head += this.speed * dt;
      if (stop < 1.5 && this.speed < 0.3) {
        this.speed = 0;
        this.wait = this.deadEnd && this.end() - this.head < 6 ? 12 : 20;
        const mid = this.at(this.head - this.length / 2);
        this.lastStation = STATIONS.reduce(
          (best, st) => {
            const d = Math.hypot(mid.x - st.at[0], mid.z - st.at[1]);
            return d < best.d ? { st, d } : best;
          },
          { st: null, d: 80 },
        ).st;
        if (this.lastStation) this.game.events.emit("trainStop", { train: this, station: this.lastStation });
      }
    }
    this.pose();
  }
  pose() {
    this.boxes = [];
    this.meshes.forEach((mesh, i) => {
      const front = this.at(this.head - i * CAR - 0.5),
        back = this.at(this.head - i * CAR - CAR + 0.5);
      const x = (front.x + back.x) / 2,
        z = (front.z + back.z) / 2,
        y = (front.y + back.y) / 2;
      const heading = Math.atan2(front.x - back.x, -(front.z - back.z));
      const len = Math.hypot(front.x - back.x, front.z - back.z) || 1;
      mesh.position.set(x, y + 0.1, z);
      mesh.rotation.set(Math.atan2(front.y - back.y, len), -heading + (mesh.userData.flip ? Math.PI : 0), 0);
      if (mesh.userData.flip) mesh.rotation.x = -mesh.rotation.x;
      this.boxes.push({ x, z, y, heading, half: CAR / 2 - 0.3, width: 1.5 });
    });
  }
  // Does a circle at (x, z, level y) overlap any carriage?
  hits(x, z, r, y) {
    for (const b of this.boxes || []) {
      if (y !== undefined && Math.abs(y - b.y) > 4) continue;
      const fx = Math.sin(b.heading),
        fz = -Math.cos(b.heading),
        dx = x - b.x,
        dz = z - b.z,
        along = dx * fx + dz * fz,
        side = dx * -fz + dz * fx;
      if (Math.abs(along) < b.half + r && Math.abs(side) < b.width + r) return { box: b, side, fx, fz };
    }
    return null;
  }
}

export class Railway {
  constructor(game, network) {
    this.game = game;
    this.net = network;
    this.trains = [];
    const main = network.edges.filter((e) => /Main Line|Bristol to Exeter|West of England|Exeter Railway/.test(e.tags.name || "") && e.length > 60);
    const pick = (filter) => {
      const list = main.filter(filter);
      return list[Math.floor(Math.random() * list.length)] || main[0];
    };
    if (!main.length) return;
    this.trains.push(new Train(game, network, pick((e) => /Great Western|Bristol/.test(e.tags.name)), 5, LIVERIES[0]));
    this.trains.push(new Train(game, network, pick((e) => /West of England/.test(e.tags.name)), 3, LIVERIES[2]));
    this.trains.push(new Train(game, network, pick((e) => /South Devon/.test(e.tags.name)), 4, LIVERIES[1]));
  }
  update(dt) {
    for (const t of this.trains) t.update(dt);
  }
  hit(x, z, r, y) {
    for (const t of this.trains) {
      const h = t.hits(x, z, r, y);
      if (h) return { train: t, ...h };
    }
    return null;
  }
}
