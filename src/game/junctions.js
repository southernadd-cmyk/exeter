import { project } from "../geo.js";
import { sameLevel } from "./trafficIntelligence.js";

// Junction controls from mapped OSM nodes, attached to the directed edges of
// the traffic graph as stop points:
//   signal  – traffic lights (junctions and signalled crossings), phased per junction
//   give    – give-way / stop signs, mini-roundabouts
//   zebra   – zebra and other marked crossings: stop for people on them
//   rail    – level crossings: barriers down while a train is near
// Unsignalled junctions also give way when joining a bigger road or a roundabout.

const RANK = {
  motorway: 9, trunk: 8, primary: 7, secondary: 6, tertiary: 5, unclassified: 3,
  residential: 3, living_street: 2, service: 1,
};
export const rank = (tags) => RANK[String(tags.highway).replace("_link", "")] ?? 2;

const CYCLE_2 = [
  [0, "green", 15],
  [0, "amber", 3],
  [-1, "red", 2],
  [1, "green", 13],
  [1, "amber", 3],
  [-1, "red", 2],
];
// Pedestrian crossing: cars green, amber, red while people cross.
const CYCLE_PED = [
  [0, "green", 22],
  [0, "amber", 3],
  [-1, "red", 9],
];
const total = (cycle) => cycle.reduce((s, c) => s + c[2], 0);

function kindOf(tags) {
  if (tags.railway === "level_crossing") return "rail";
  if (tags.highway === "traffic_signals" || /traffic_signals/.test(tags.crossing || "")) return "signal";
  if (["give_way", "stop", "mini_roundabout"].includes(tags.highway)) return "give";
  if (tags.highway === "crossing" && ["zebra", "marked", "uncontrolled"].includes(tags.crossing)) return "zebra";
  return null;
}

export class Junctions {
  constructor(game, data) {
    this.game = game;
    const net = game.drive;
    this.controllers = [];
    this.stops = []; // every stop point, for drawing and red-light checks
    this.byEdge = new Map();
    const nodes = data.nodes
      .map((n) => ({ ...n, kind: kindOf(n.tags), p: project([n.lon, n.lat]) }))
      .filter((n) => n.kind);
    // Group signals within 35 m into one junction controller.
    const signals = nodes.filter((n) => n.kind === "signal");
    const parent = new Map(signals.map((n) => [n, n]));
    const find = (n) => (parent.get(n) === n ? n : find(parent.get(n)));
    for (let i = 0; i < signals.length; i++)
      for (let j = i + 1; j < signals.length; j++)
        if (Math.hypot(signals[i].p[0] - signals[j].p[0], signals[i].p[1] - signals[j].p[1]) < 35)
          parent.set(find(signals[i]), find(signals[j]));
    const controllerOf = new Map();
    for (const n of signals) {
      const root = find(n);
      if (!controllerOf.has(root)) {
        const c = { stops: [], ref: null, phases: new Set(), offset: Math.random() * 40, pedOnly: true };
        controllerOf.set(root, c);
        this.controllers.push(c);
      }
      n.controller = controllerOf.get(root);
      if (n.tags.highway === "traffic_signals" && n.tags.crossing !== "traffic_signals" && n.tags.button_operated !== "yes")
        n.controller.pedOnly = false;
    }
    for (const n of nodes) {
      const [x, z] = n.p;
      const dir = n.tags["traffic_signals:direction"] || n.tags.direction;
      for (const edge of net.near(x, z, 2)) {
        for (let i = 0; i < edge.points.length; i++) {
          const q = edge.points[i];
          if (Math.abs(q[0] - x) > 0.3 || Math.abs(q[1] - z) > 0.3) continue;
          const s = edge.cum[i];
          if (s < 0.5) continue; // the edge starts here: incoming edges carry it
          if (dir === "forward" && !edge.forward) continue;
          if (dir === "backward" && edge.forward) continue;
          const at = Math.max(0, s - (n.kind === "zebra" ? 2.5 : n.kind === "rail" ? 6 : 2.5));
          const pos = net.at(edge, at);
          const stop = { node: n, kind: n.kind, edge, s: at, nodeS: s, y: net.at(edge,s).y, x: pos.x, z: pos.z, dx: pos.dx, dz: pos.dz, width: edge.width, oneway: edge.oneway };
          if (n.kind === "signal") {
            const c = n.controller;
            const heading = Math.atan2(pos.dx, -pos.dz);
            c.ref ??= heading;
            stop.phase = Math.abs(Math.cos(heading - c.ref)) > 0.6 ? 0 : 1;
            c.phases.add(stop.phase);
            stop.controller = c;
            c.stops.push(stop);
          }
          this.stops.push(stop);
          if (!this.byEdge.has(edge)) this.byEdge.set(edge, []);
          this.byEdge.get(edge).push(stop);
        }
      }
    }
    for (const list of this.byEdge.values()) list.sort((a, b) => a.s - b.s);
    for (const c of this.controllers) c.cycle = c.phases.size > 1 && !c.pedOnly ? CYCLE_2 : CYCLE_PED;
    this.time = 0;
    this.rank = rank;
  }
  update(dt) {
    this.time += dt;
    for (const c of this.controllers) {
      let t = (this.time + c.offset) % total(c.cycle);
      for (const [phase, colour, length] of c.cycle) {
        if (t < length) {
          c.phase = phase;
          c.colour = colour;
          c.left = length - t;
          break;
        }
        t -= length;
      }
    }
  }
  light(stop) {
    const c = stop.controller;
    if (!c) return "green";
    if (c.cycle === CYCLE_PED) {
      if(c.pedOnly&&this.game.peds?.list.some(p=>p.crossing?.active&&p.crossing.stop.controller===c))return "red";
      return c.colour;
    }
    return c.phase === stop.phase ? c.colour : "red";
  }
  // Must a vehicle stop at this point now? `distance` is how far away it is.
  mustStop(stop, distance, speed, car) {
    switch (stop.kind) {
      case "signal": {
        const light = this.light(stop);
        if (light === "red") return true;
        // Amber: stop if there is room to stop comfortably.
        return light === "amber" && distance > (speed * speed) / (2 * 4.5) + 1;
      }
      case "rail":
        return this.game.railway.trains.some((t) => t.boxes?.some((b) => Math.hypot(b.x - stop.x, b.z - stop.z) < 140));
      case "zebra":
        return this.game.peds.list.some(p=>p.crossing?.stop.node===stop.node) || this.playerOnFootNear(stop, 5);
      case "give":
        return distance < 4 ? this.traffic(stop.x + stop.dx * 3, stop.z + stop.dz * 3, car, 22) : false;
      default:
        return false;
    }
  }
  playerOnFootNear(stop, r) {
    const p = this.game.player;
    return !p.vehicle && sameLevel(p,stop) && Math.hypot(p.x - stop.x - stop.dx * 2.5, p.z - stop.z - stop.dz * 2.5) < r;
  }
  // Anything moving towards point (x, z) within `radius`, other than `car`?
  traffic(x, z, car, radius) {
    for (const v of this.game.vehicles) {
      if (v === car || v.wrecked || (car&&!sameLevel(v,car))) continue;
      const dx = x - v.x,
        dz = z - v.z,
        d = Math.hypot(dx, dz);
      if (d > radius || d < 1) continue;
      const toward = (v.vx * dx + v.vz * dz) / d;
      if (toward <= 1.5) continue;
      if (car) {
        // Ignore traffic queued behind us in the same direction.
        const [fx, fz] = car.forward,
          speed = Math.hypot(v.vx, v.vz) || 1;
        if ((v.vx * fx + v.vz * fz) / speed > 0.7 && (v.x - car.x) * fx + (v.z - car.z) * fz < 0) continue;
      }
      return true;
    }
    return false;
  }
  // The next stop point ahead of a car on `edge` at `s`, looking `range` metres.
  ahead(edge, s, next, range = 45) {
    for (const stop of this.byEdge.get(edge) || []) if (stop.s > s - 0.3 && stop.s-s <= range) return { stop, distance: stop.s - s };
    const rest = edge.length - s;
    if (next && rest < range)
      for (const stop of this.byEdge.get(next) || []) if (stop.s < range - rest) return { stop, distance: rest + stop.s };
    return null;
  }
}
