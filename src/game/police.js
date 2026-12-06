import { Vehicle, wrap } from "./vehicles.js";

// Shortest path on the road graph (Dijkstra; the graph is a few thousand edges).
function route(net, fromNode, toNode) {
  const dist = new Map([[fromNode, 0]]),
    prev = new Map(),
    open = [[0, fromNode]];
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i;
    const [d, node] = open.splice(bi, 1)[0];
    if (node === toNode) break;
    if (d > (dist.get(node) ?? Infinity)) continue;
    for (const e of node.out) {
      const nd = d + e.length;
      if (nd < (dist.get(e.to) ?? Infinity)) {
        dist.set(e.to, nd);
        prev.set(e.to, e);
        open.push([nd, e.to]);
      }
    }
    if (open.length > 6000) break;
  }
  if (!prev.has(toNode)) return null;
  const path = [];
  for (let n = toNode; n !== fromNode; ) {
    const e = prev.get(n);
    path.unshift(e);
    n = e.from;
  }
  return path;
}

export class Police {
  constructor(game, network) {
    this.game = game;
    this.net = network;
    // Police may drive against one-way streets in pursuit.
    this.cars = [];
    this.heat = 0;
    this.calm = 0;
    this.spawnTimer = 0;
  }
  get stars() {
    return Math.min(4, Math.floor(this.heat));
  }
  crime(amount) {
    this.heat = Math.min(4.99, this.heat + amount);
    this.calm = 0;
  }
  clear() {
    this.heat = 0;
    for (const c of this.cars) {
      c.driver = null;
      c.chase = null;
    }
    this.cars = [];
  }
  update(dt) {
    const game = this.game,
      [px, , pz] = game.player.position;
    this.cars = this.cars.filter((c) => !c.wrecked && !c.sinking && c.driver === "police");
    const seen = this.cars.some((c) => Math.hypot(c.x - px, c.z - pz) < 90);
    if (this.heat > 0) {
      this.calm += dt;
      if (!seen && this.calm > 8) this.heat = Math.max(0, this.heat - dt / 20);
    }
    const want = this.stars === 0 ? 0 : Math.min(5, this.stars + 1);
    this.spawnTimer -= dt;
    if (this.cars.length < want && this.spawnTimer <= 0) {
      this.spawnTimer = 3;
      const a = Math.random() * Math.PI * 2;
      const hit = this.net.closest(px + Math.cos(a) * 170, pz + Math.sin(a) * 170, 80, (e) => e.length > 10);
      if (hit) {
        const v = new Vehicle(game, "police");
        const p = this.net.at(hit.edge, hit.s);
        v.place(p.x, p.z, Math.atan2(p.dx, -p.dz));
        v.driver = "police";
        v.chase = { path: null, timer: 0, stuck: 0, reverse: 0 };
        game.vehicles.push(v);
        this.cars.push(v);
      }
    }
    if (this.stars === 0)
      for (const c of this.cars) {
        c.driver = null;
        c.chase = null;
      }
    for (const c of this.cars) if(!c.interaction && c.chase) this.drive(c, dt, px, pz);
    // Remove far-away police that have given up.
    for (const c of [...this.cars])
      if (Math.hypot(c.x - px, c.z - pz) > 500) {
        c.dispose();
        this.cars.splice(this.cars.indexOf(c), 1);
        game.vehicles.splice(game.vehicles.indexOf(c), 1);
      }
  }
  drive(car, dt, px, pz) {
    const ch = car.chase;
    ch.timer -= dt;
    const d = Math.hypot(px - car.x, pz - car.z);
    let tx = px,
      tz = pz;
    if (d > 35) {
      if (ch.timer <= 0) {
        ch.timer = 1.5;
        let from = this.net.closest(car.x, car.z, 40);
        const to = this.net.closest(px, pz, 300);
        if (from) {
          // Route onwards in the direction the car is already facing.
          const q = this.net.at(from.edge, from.s),
            [fx, fz] = car.forward;
          if (q.dx * fx + q.dz * fz < 0 && from.edge.twin) from = { edge: from.edge.twin, s: from.edge.length - from.s };
        }
        const path = from && to ? route(this.net, from.edge.to, to.edge.from) : null;
        ch.line = null;
        if (path) {
          // One polyline from the car's position along the route.
          const line = [[car.x, car.z]];
          const first = from.edge;
          for (let i = 1; i < first.points.length; i++) if (first.cum[i] > from.s) line.push(first.points[i]);
          for (const e of path) line.push(...e.points.slice(1));
          line.push([px, pz]);
          ch.line = line;
          ch.idx = 0;
        }
      }
      if (ch.line) {
        const L = ch.line;
        // Advance to the nearest vertex, then aim ~14 m further along.
        let best = ch.idx,
          bestD = Infinity;
        for (let i = ch.idx; i < Math.min(L.length, ch.idx + 25); i++) {
          const dd = Math.hypot(L[i][0] - car.x, L[i][1] - car.z);
          if (dd < bestD) {
            bestD = dd;
            best = i;
          }
        }
        ch.idx = best;
        let i = best,
          left = 14;
        [tx, tz] = L[i];
        while (i < L.length - 1 && left > 0) {
          const seg = Math.hypot(L[i + 1][0] - L[i][0], L[i + 1][1] - L[i][1]);
          if (seg >= left) {
            const t = left / seg;
            tx = L[i][0] + (L[i + 1][0] - L[i][0]) * t;
            tz = L[i][1] + (L[i + 1][1] - L[i][1]) * t;
            break;
          }
          left -= seg;
          i++;
          [tx, tz] = L[i];
        }
      }
    }
    const want = Math.atan2(tx - car.x, -(tz - car.z)),
      diff = wrap(want - car.heading);
    let input = {
      steer: Math.max(-1, Math.min(1, diff * 2.2)),
      throttle: 1,
      handbrake: false,
    };
    // Corner speed: slow right down for sharp turns, flat out on straights.
    const a = Math.abs(diff),
      desired = d < 8 ? 3 : a > 0.9 ? 6 : a > 0.45 ? 10 : a > 0.2 ? 16 : 26;
    if (car.speed > desired + 1) input.throttle = car.speed > desired + 5 ? -1 : 0;
    if (Math.abs(car.speed) < 1.2 && d > 8) ch.stuck += dt;
    else ch.stuck = 0;
    if (ch.stuck > 1.5) {
      ch.reverse = 1.2;
      ch.stuck = 0;
    }
    if (ch.reverse > 0) {
      ch.reverse -= dt;
      input = { steer: -input.steer, throttle: -1, handbrake: false };
    }
    car.drive(input, dt);
  }
}
