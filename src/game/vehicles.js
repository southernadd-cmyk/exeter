import * as THREE from "three";
import { edgeLanes, laneOffset, lanesFor, turnKind, turnLanes } from "../lanes.js";
import { VEHICLE_TYPES, vehicleMesh, paintFor, pickWeighted } from "./models.js";
import { pushOut, inWater } from "./collide.js";
import { surfaceHeight } from "../elevation.js";

const G = 9.81;
// Bus route directions (indices into busRoutes) that run along this edge its way.
const busRels = (edge) =>
  (edge.tags.bus_rels || "")
    .split(";")
    .filter((r) => r && r.endsWith(edge.forward ? "+" : "-"))
    .map((r) => parseInt(r, 10));
// Share of each type in ordinary traffic (cars by body style, then vans and taxis).
const MIX = [
  ["supermini", 24], ["hatch", 20], ["crossover", 17], ["suv", 9], ["estate", 7], ["saloon", 6],
  ["mpv", 3], ["sports", 1.5], ["pickup", 1], ["smallvan", 4], ["van", 8], ["taxi", 1.6], ["taximpv", 0.5], ["hackney", 0.4],
];
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class Vehicle {
  constructor(game, type, paint = paintFor(type)) {
    this.game = game;
    this.type = type;
    this.spec = VEHICLE_TYPES[type];
    this.mesh = vehicleMesh(type, paint);
    this.mesh.rotation.order = "YXZ";
    game.view.scene.add(this.mesh);
    this.x = this.z = this.y = 0;
    this.heading = 0;
    this.vx = this.vz = 0;
    this.speed = 0; // signed forward speed
    this.maxHealth = this.spec.health || 100;
    this.health = this.maxHealth;
    this.driver = "ai";
    this.ai = null;
    this.wrecked = false;
    this.sinking = 0;
    this.stunned = 0;
    this.pitch = 0;
    this.radius = this.spec.width / 2;
    this.interaction = false;
  }
  get forward() {
    return [Math.sin(this.heading), -Math.cos(this.heading)];
  }
  circles() {
    const [fx, fz] = this.forward,
      half = this.spec.length / 2 - this.radius;
    const n = Math.max(2, Math.ceil((half * 2) / (this.radius * 1.4)) + 1),
      out = [];
    for (let i = 0; i < n; i++) {
      const t = -half + (2 * half * i) / (n - 1);
      out.push([this.x + fx * t, this.z + fz * t]);
    }
    return out;
  }
  place(x, z, heading) {
    this.x = x;
    this.z = z;
    this.heading = heading;
    this.y = surfaceHeight(this.game.world, x, z);
    this.sync(0);
  }
  // Player physics: arcade grip, gravity on hills, collisions that bounce.
  drive(input, dt) {
    const world = this.game.world,
      spec = this.spec;
    let [fx, fz] = this.forward;
    const rx = -fz,
      rz = fx;
    let vf = this.vx * fx + this.vz * fz,
      vr = this.vx * rx + this.vz * rz;
    const top = spec.speed * (this.health < 30 ? 0.6 : 1);
    if (this.wrecked || this.sinking) input = { throttle: 0, steer: 0, handbrake: true };
    if (input.throttle > 0) {
      if (vf < -0.5) vf += 16 * dt;
      else vf += spec.accel * (1 - Math.max(0, vf) / top) * dt * input.throttle;
    } else if (input.throttle < 0) {
      if (vf > 0.5) vf -= 18 * dt;
      else vf = Math.max(-9, vf - spec.accel * 0.6 * dt);
    } else vf -= Math.sign(vf) * Math.min(Math.abs(vf), (0.6 + Math.abs(vf) * 0.12) * dt);
    if (input.handbrake) vf -= Math.sign(vf) * Math.min(Math.abs(vf), 6 * dt);
    // Exeter is hilly: gravity along the slope.
    const slope = world.terrain.slope(this.x, this.z, fx, fz);
    vf -= G * Math.max(-0.3, Math.min(0.3, slope)) * dt * 0.8;
    const grip = input.handbrake ? 1.2 : 9;
    vr *= Math.exp(-grip * dt);
    const steerRate = 2.4 * Math.min(1, Math.abs(vf) / 5) * (1 - Math.min(0.55, Math.abs(vf) / 90));
    this.heading = wrap(this.heading + input.steer * steerRate * Math.sign(vf || 1) * dt);
    [fx, fz] = this.forward;
    const nrx = -fz,
      nrz = fx;
    this.vx = fx * vf + nrx * vr;
    this.vz = fz * vf + nrz * vr;
    this.integrate(dt);
  }
  integrate(dt) {
    const world = this.game.world;
    const steps = Math.max(1, Math.ceil((Math.hypot(this.vx, this.vz) * dt) / 0.5));
    let impact = 0;
    for (let s = 0; s < steps; s++) {
      this.x += (this.vx * dt) / steps;
      this.z += (this.vz * dt) / steps;
      let px = 0,
        pz = 0;
      for (const [cx, cz] of this.circles()) {
        const r = pushOut(world, cx, cz, this.radius, { y: this.y });
        if (r.hit) {
          px += r.px;
          pz += r.pz;
        }
      }
      if (px || pz) {
        this.x += px;
        this.z += pz;
        const l = Math.hypot(px, pz),
          nx = px / l,
          nz = pz / l,
          vn = this.vx * nx + this.vz * nz;
        if (vn < 0) {
          impact = Math.max(impact, -vn);
          this.vx -= nx * vn * 1.35;
          this.vz -= nz * vn * 1.35;
          this.vx *= 0.8;
          this.vz *= 0.8;
        }
      }
      if (!this.sinking) this.y = surfaceHeight(world, this.x, this.z, this.y);
    }
    if (impact > 4) {
      this.damage(impact * (impact > 12 ? 3 : 1.4));
      this.game.events.emit("crash", { vehicle: this, impact });
    }
    const ground = surfaceHeight(world, this.x, this.z, this.y);
    if (!this.sinking && ground < world.terrain.heightAt(this.x, this.z) + 0.3 && inWater(world, this.x, this.z)) {
      this.sinking = 0.01;
      this.game.events.emit("splash", { vehicle: this });
    }
    if (this.sinking) {
      this.sinking += dt;
      this.vx *= Math.exp(-2 * dt);
      this.vz *= Math.exp(-2 * dt);
      this.y = ground - Math.min(3.5, this.sinking * 0.9);
    } else this.y = ground;
    const [fx, fz] = this.forward;
    this.speed = this.vx * fx + this.vz * fz;
    this.sync(dt);
  }
  damage(amount) {
    if (this.wrecked) return;
    this.health -= amount;
    if (this.health <= 0) this.explode();
  }
  explode() {
    this.wrecked = true;
    this.health = 0;
    this.mesh.material.color.set(0x222222);
    this.game.events.emit("explode", { vehicle: this });
  }
  sync(dt) {
    const [fx, fz] = this.forward,
      half = this.spec.length / 2;
    const world = this.game.world;
    if (!this.sinking) {
      const front = surfaceHeight(world, this.x + fx * half, this.z + fz * half, this.y),
        back = surfaceHeight(world, this.x - fx * half, this.z - fz * half, this.y);
      const target = Math.atan2(front - back, this.spec.length);
      this.pitch += (target - this.pitch) * Math.min(1, dt * 10 || 1);
    }
    this.mesh.position.set(this.x, this.y, this.z);
    this.mesh.rotation.set(this.pitch, -this.heading, 0);
  }
  setDoor(amount) {
    const d=this.mesh.userData.accessDoor;
    if(!d)return;
    d.pivot.visible=amount>0.005;d.pivot.rotation.y=d.side*amount*1.15;
  }
  dispose() {
    this.game.view.scene.remove(this.mesh);
    this.mesh.material.dispose();
    const d=this.mesh.userData.accessDoor;
    if(d){d.door.geometry.dispose();d.door.material.map.dispose();d.door.material.dispose();}
  }
}

// Traffic follows the mapped road graph on the left (UK), obeys one-way
// streets and roundabout direction, and brakes for anything ahead.
export class Traffic {
  constructor(game, network) {
    this.game = game;
    this.net = network;
    this.cars = [];
    this.target = 76;
    this.timer = 0;
    this.lanes = new Map();
  }
  // Lateral offset of a car's lane (left of travel). Multi-lane roads use
  // their mapped lanes; cars drift across smoothly when changing lane.
  pose(car) {
    const { edge, s } = car.ai;
    const p = this.net.at(edge, s),
      off = car.ai.off ?? laneOffset(edge, car.ai.lane || 0);
    // Left of travel direction: (dz, -dx).
    return { x: p.x + p.dz * off, z: p.z - p.dx * off, y: p.y, heading: Math.atan2(p.dx, -p.dz) };
  }
  // Today's mix: buses only on mapped bus routes; otherwise roughly the UK
  // fleet (DfT licensing statistics: about 1 in 8 vehicles is a van).
  typeFor(edge) {
    const tags = edge.tags,
      r = Math.random();
    if (busRels(edge).length && r < 0.07) return Math.random() < 0.2 ? "decker" : "bus";
    if (tags.highway === "residential" && r < 0.015) return "refuse";
    if (r < 0.004) return "ambulance";
    return pickWeighted(MIX);
  }
  joinRoute(car, index) {
    const route = this.game.busRoutes?.[index];
    car.ai.rel = index;
    car.ai.route = route?.ref;
    car.route = route;
  }
  // Buses follow their route relation in its direction of travel; others
  // pick a street at random.
  nextEdge(car, edge) {
    const rel = car.ai?.rel;
    if (rel !== undefined) {
      const out = edge.to.out.filter((e) => e !== edge.twin);
      const on = out.filter((e) => busRels(e).includes(rel) && this.net.allowed(edge, e, true));
      if (on.length) return on[Math.floor(Math.random() * on.length)];
      // Off the mapped route (it ends or leaves the map): drive on as normal.
      car.ai.rel = undefined;
    }
    return this.net.next(edge, Math.random, 0, car.type === "bus" || car.type === "decker");
  }
  spawn(edge, s, type = this.typeFor(edge)) {
    const car = new Vehicle(this.game, type);
    car.ai = { edge, s, next: null, wait: 0, cruise: 0.85 + Math.random() * 0.25, id: (this.serial = (this.serial || 0) + 1) };
    car.ai.lane = Math.floor(Math.random() * edgeLanes(edge).n);
    car.ai.off = laneOffset(edge, car.ai.lane);
    if (type === "bus" || type === "decker") {
      // Join one of the mapped routes that runs this way along the street.
      const here = busRels(edge);
      if (here.length) this.joinRoute(car, here[Math.floor(Math.random() * here.length)]);
    }
    car.speed = 0;
    const p = this.pose(car);
    car.place(p.x, p.z, p.heading);
    car.y = p.y;
    car.sync(0);
    this.cars.push(car);
    this.game.vehicles.push(car);
    return car;
  }
  remove(car) {
    car.dispose();
    this.cars.splice(this.cars.indexOf(car), 1);
    const i = this.game.vehicles.indexOf(car);
    if (i >= 0) this.game.vehicles.splice(i, 1);
  }
  update(dt, focus) {
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 0.4;
      for (const car of [...this.cars])
        if (!car.interaction && car.driver !== "player" && Math.hypot(car.x - focus[0], car.z - focus[1]) > 340) this.remove(car);
      let attempts = 14;
      while (this.cars.filter((c) => c.driver === "ai").length < this.target && attempts-- > 0) {
        const a = Math.random() * Math.PI * 2,
          d = 80 + Math.random() * 200;
        const hit = this.net.closest(focus[0] + Math.cos(a) * d, focus[1] + Math.sin(a) * d, 60, (e) => e.length > 12 && !e.busOnly);
        if (!hit) continue;
        const pos = this.net.at(hit.edge, hit.s);
        if (Math.hypot(pos.x - focus[0], pos.z - focus[1]) < 65) continue;
        if (this.game.vehicles.some((c) => Math.abs(c.y - pos.y) < 2 && Math.hypot(c.x - pos.x, c.z - pos.z) < 12)) continue;
        this.spawn(hit.edge, hit.s);
      }
    }
    for (const car of this.cars) if (!car.interaction && car.driver === "ai" && !car.wrecked) this.drive(car, dt);
  }
  // Get in lane for the next turn: left lane to turn left, right lane to
  // turn right (not on roundabouts); otherwise now and then move over, when
  // the lane beside is clear.
  chooseLane(car, dt) {
    const ai = car.ai,
      { n } = edgeLanes(ai.edge);
    if (n < 2) return;
    let want = ai.lane;
    const remaining = ai.edge.length - ai.s,
      arrows = turnLanes(ai.edge);
    const kind = () =>
      turnKind(this.net.at(ai.edge, ai.edge.length), this.net.at(ai.next, Math.min(8, ai.next.length)));
    // Mapped lane arrows: the nearest lane marked for our turn (an unmarked
    // lane goes straight on). Arrows on a short piece just ahead count too:
    // choose the exit after it now and get in lane early.
    const ahead = ai.next && remaining < 60 && (!arrows || ai.next.length < 10) ? ai.next : null,
      aheadArrows = ahead && ahead.length < 40 && turnLanes(ahead);
    if (aheadArrows && !ai.after) ai.after = this.nextEdge(car, ahead);
    const nearest = (lanes) => lanes.reduce((x, y) => (Math.abs(y - ai.lane) < Math.abs(x - ai.lane) ? y : x));
    // A piece's arrows only decide where the road actually splits at its end;
    // otherwise they repeat the arrows of the junction just beyond.
    const splits = ai.edge.to.out.filter((e) => e !== ai.edge.twin).length > 1;
    const own = ai.next && arrows && splits ? lanesFor(arrows, this.net.at(ai.edge, ai.edge.length), this.net.at(ai.next, Math.min(8, ai.next.length))) : [];
    if (aheadArrows && ai.after) {
      const m = aheadArrows.length,
        ok = lanesFor(aheadArrows, this.net.at(ahead, ahead.length), this.net.at(ai.after, Math.min(8, ai.after.length)));
      // Map the lanes ahead onto ours, from the nearer kerb; where this
      // piece has arrows too, keep to lanes that suit both.
      const mapped = ok.map((i) => Math.max(0, Math.min(n - 1, i > (m - 1) / 2 ? n - (m - i) : i)));
      const both = own.length ? mapped.filter((i) => own.includes(i)) : mapped;
      const pick = both.length ? both : own.length ? own : mapped;
      if (pick.length) want = nearest(pick);
    } else if (own.length) {
      want = nearest(own);
    } else if (ai.next && remaining < 80 && ai.edge.tags.junction !== "roundabout") {
      const k = kind();
      if (k !== "through") want = k === "left" ? 0 : n - 1;
      else if (edgeLanes(ai.next).n < n) want = Math.min(want, edgeLanes(ai.next).n - 1);
    } else if (Math.random() < dt * 0.04) want = Math.floor(Math.random() * n);
    if (want === ai.lane) return;
    const next = ai.lane + Math.sign(want - ai.lane);
    // Wait for a gap in the lane alongside.
    const busy = this.cars.some(
      (c) => c !== car && c.ai?.edge === ai.edge && c.ai.lane === next && Math.abs(c.ai.s - ai.s) < 9,
    );
    if (!busy) ai.lane = next;
  }
  drive(car, dt) {
    const ai = car.ai;
    if (car.stunned > 0) {
      car.stunned -= dt;
      car.speed = 0;
      return;
    }
    if (!ai.next) ai.next = this.nextEdge(car, ai.edge);
    const limit = Math.min(ai.edge.speed * ai.cruise, car.spec.speed * 0.5);
    let target = limit;
    // Slow for the corner at the end of this edge.
    const remaining = ai.edge.length - ai.s;
    if (ai.next && remaining < 25) {
      const a = this.net.at(ai.edge, ai.edge.length),
        b = this.net.at(ai.next, Math.min(4, ai.next.length));
      const dot = a.dx * b.dx + a.dz * b.dz;
      const corner = dot > 0.9 ? limit : dot > 0.3 ? 7 : dot > -0.5 ? 4.5 : 3;
      target = Math.min(target, corner + remaining * 0.35);
    }
    // Junction controls: lights, give-way, zebra crossings, level crossings.
    const junctions = this.game.junctions;
    const stopFor = (distance) => {
      // Ease to a halt ~1 m before the line.
      target = Math.min(target, Math.sqrt(2 * 4 * Math.max(0, distance - 1)));
    };
    const control = junctions?.ahead(ai.edge, ai.s, ai.next);
    if (control) {
      const { stop, distance } = control;
      if (stop.kind === "give") target = Math.min(target, 3.5 + distance * 0.4);
      if (stop.kind === "zebra") target = Math.min(target, 6 + distance * 0.5);
      if (junctions.mustStop(stop, distance, car.speed, car)) {
        ai.held = (ai.held || 0) + (car.speed < 0.5 ? dt : 0);
        // A give-way never waits forever: edge out after a while.
        if (!(stop.kind === "give" && ai.held > 7)) stopFor(distance);
      } else ai.held = 0;
    } else if (junctions && ai.next && remaining < 14) {
      // Unmarked junction: give way when joining a bigger road or a roundabout.
      const { rank } = junctions;
      const joiningBigger = rank(ai.next.tags) > rank(ai.edge.tags) + 1;
      const enteringRoundabout = ai.next.tags.junction === "roundabout" && ai.edge.tags.junction !== "roundabout";
      const out = ai.edge.to.out.length + ai.edge.to.in.length;
      if ((joiningBigger || enteringRoundabout) && out > 2) {
        target = Math.min(target, 3 + remaining * 0.4);
        const [nx, nz] = ai.edge.points.at(-1);
        if (remaining < 5 && junctions.traffic(nx, nz, car, 22)) {
          ai.held = (ai.held || 0) + (car.speed < 0.5 ? dt : 0);
          if (ai.held < 7) stopFor(remaining - 1.5);
        } else ai.held = 0;
      }
    }
    // Brake for anything ahead in our path.
    const [fx, fz] = car.forward,
      rx = -fz,
      rz = fx;
    const look = 5 + car.spec.length / 2 + Math.max(0, car.speed) * 1.1;
    let blocked = Infinity,
      blocker = null;
    const check = (x, z, w, who = null) => {
      const dx = x - car.x,
        dz = z - car.z,
        along = dx * fx + dz * fz,
        side = Math.abs(dx * rx + dz * rz);
      if (along > 0.5 && along < look && side < 1.4 + w && along < blocked) (blocked = along), (blocker = who);
    };
    if (ai.through && (ai.throughT -= dt) <= 0) ai.through = null;
    for (const other of this.game.vehicles)
      if (other !== car && other !== ai.through && Math.abs(other.x - car.x) < 30 && Math.abs(other.z - car.z) < 30)
        // Oncoming traffic in the other lane is not in our way.
        check(other.x, other.z, Math.cos(other.heading - car.heading) < -0.5 ? other.spec.width / 2 - 1.3 : other.spec.width / 2, other);
    ai.blocker = blocker;
    // Standoff: cars waiting on each other in a ring (two meeting head-on on a
    // narrow street, or at a junction mouth). One side goes first: the car on
    // the bigger road, then the one that has waited longer; the others hold.
    if (blocker?.ai && ai.wait > 2.5) {
      const ring = [car];
      for (let c = blocker; c?.ai && c.ai.wait > 1 && ring.length < 5 && !ring.includes(c); c = c.ai.blocker) ring.push(c);
      if (ring.at(-1).ai?.blocker === car && ring.length > 1) {
        const rank = (c) => this.game.junctions?.rank(c.ai.edge.tags) || 0;
        const first = ring.reduce((a, b) =>
          rank(b) > rank(a) || (rank(b) === rank(a) && (b.ai.wait > a.ai.wait + 0.5 || (Math.abs(b.ai.wait - a.ai.wait) <= 0.5 && b.ai.id < a.ai.id)))
            ? b
            : a,
        );
        if (first === car) {
          ai.through = blocker;
          ai.throughT = 5;
          ai.wait = 0;
        }
      }
    }
    const player = this.game.player;
    if (!player.vehicle) check(player.x, player.z, 0.3);
    for (const ped of this.game.peds.near(car.x, car.z, 20)) check(ped.x, ped.z, 0.3);
    if (blocked < Infinity) {
      const gap = blocked - car.spec.length / 2 - 2.5;
      target = Math.min(target, Math.max(0, gap * 0.8));
      ai.wait += target < 0.5 ? dt : 0;
      if (ai.wait > 6 && Math.random() < dt) car.mesh.userData.honk = true;
    } else ai.wait = 0;
    const rate = target > car.speed ? car.spec.accel * 0.5 : 9;
    car.speed += Math.sign(target - car.speed) * Math.min(Math.abs(target - car.speed), rate * dt);
    ai.s += car.speed * dt;
    while (ai.s > ai.edge.length) {
      ai.s -= ai.edge.length;
      const was = edgeLanes(ai.edge).n,
        lane = ai.lane || 0;
      ai.edge = ai.next || ai.edge.twin || ai.edge;
      // The exit already chosen while getting in lane, if any.
      ai.next = ai.after?.from === ai.edge.to ? ai.after : this.nextEdge(car, ai.edge);
      ai.after = null;
      // Lanes line up from the kerb on the side the car is on: a car in the
      // right-hand lanes stays right where lanes are added or dropped.
      const now = edgeLanes(ai.edge).n;
      ai.lane = Math.max(0, Math.min(now - 1, lane > (was - 1) / 2 ? now - (was - lane) : lane));
    }
    this.chooseLane(car, dt);
    const want = laneOffset(ai.edge, ai.lane);
    ai.off += Math.sign(want - ai.off) * Math.min(Math.abs(want - ai.off), (car.speed > 1 ? 1.4 : 0.3) * dt);
    const p = this.pose(car);
    const dh = wrap(p.heading - car.heading);
    car.heading = wrap(car.heading + dh * Math.min(1, dt * 8));
    car.x += (p.x - car.x) * Math.min(1, dt * 10);
    car.z += (p.z - car.z) * Math.min(1, dt * 10);
    car.y = p.y;
    car.vx = fx * car.speed;
    car.vz = fz * car.speed;
    car.sync(dt);
  }
}
export { wrap };
