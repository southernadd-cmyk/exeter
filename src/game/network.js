import { SpatialIndex, segmentDistanceSq } from "../geo.js";

const key = ([x, z]) => `${Math.round(x * 20)},${Math.round(z * 20)}`;

export const DRIVABLE = new Set([
  "motorway",
  "motorway_link",
  "trunk",
  "trunk_link",
  "primary",
  "primary_link",
  "secondary",
  "secondary_link",
  "tertiary",
  "tertiary_link",
  "unclassified",
  "residential",
  "living_street",
  "service",
]);
const FOOT = new Set([
  "footway",
  "path",
  "pedestrian",
  "steps",
  "cycleway",
  "living_street",
  "residential",
  "unclassified",
  "tertiary",
  "secondary",
  "primary",
  "service",
]);

export function canDrive(tags) {
  if (!DRIVABLE.has(tags.highway)) return false;
  if (["parking_aisle", "driveway", "drive-through", "emergency_access"].includes(tags.service))
    return false;
  for (const k of ["access", "vehicle", "motor_vehicle", "motorcar"])
    if (["no", "private", "agricultural", "delivery"].includes(tags[k])) return false;
  if (tags.tunnel === "building_passage") return false;
  return true;
}
// Streets closed to general traffic but open to buses (High Street,
// Sidwell Street, Queen Street, Fore Street...).
const YES = ["yes", "designated", "permissive"];
export function canBus(tags) {
  if (canDrive(tags)) return true;
  if (!DRIVABLE.has(tags.highway) && tags.highway !== "busway") return false;
  if (["private"].includes(tags.access)) return false;
  return YES.includes(tags.bus) || YES.includes(tags.psv) || tags.highway === "busway";
}
export function canWalk(tags) {
  if (!FOOT.has(tags.highway)) return false;
  if (["no", "private"].includes(tags.access) || tags.foot === "no") return false;
  return true;
}
function oneway(tags) {
  if (["yes", "true", "1"].includes(tags.oneway)) return 1;
  if (tags.oneway === "-1" || tags.oneway === "reverse") return -1;
  if (tags.oneway === "no") return 0;
  if (tags.junction === "roundabout" || tags.junction === "circular") return 1;
  if (["motorway", "motorway_link"].includes(tags.highway)) return 1;
  return 0;
}
export function speedLimit(tags) {
  const m = /^(\d+)\s*mph/.exec(tags.maxspeed || "");
  const mph = m
    ? Number(m[1])
    : { motorway: 70, trunk: 50, primary: 30, secondary: 30, tertiary: 30, service: 10, living_street: 10 }[
        tags.highway
      ] || 25;
  return mph * 0.44704;
}

// A directed graph built from mapped ways that share coordinates. Each edge
// keeps its source polyline, per-vertex heights and tags.
export class Network {
  // `buses`: the road graph shared by buses and cars, where streets closed
  // to general traffic are marked bus-only. Paths, railways and the chase
  // graph have no such streets.
  constructor(features, { oneways = true, restrictions = [], project = null, buses = false } = {}) {
    this.nodes = new Map();
    this.edges = [];
    this.index = new SpatialIndex(64);
    const count = new Map();
    for (const f of features)
      f.points.forEach((p, i) => {
        const k = key(p);
        count.set(k, (count.get(k) || 0) + (i === 0 || i === f.points.length - 1 ? 2 : 1));
      });
    const node = (p) => {
      const k = key(p);
      if (!this.nodes.has(k)) this.nodes.set(k, { id: k, p, out: [], in: [] });
      return this.nodes.get(k);
    };
    for (const f of features) {
      const dir = oneways ? oneway(f.tags) : 0;
      let start = 0;
      for (let i = 1; i < f.points.length; i++) {
        if (i < f.points.length - 1 && count.get(key(f.points[i])) < 2) continue;
        const points = f.points.slice(start, i + 1),
          heights = f.heights?.slice(start, i + 1) || points.map(() => 0);
        start = i;
        if (points.length < 2) continue;
        let length = 0;
        const cum = [0];
        for (let j = 1; j < points.length; j++) {
          length += Math.hypot(points[j][0] - points[j - 1][0], points[j][1] - points[j - 1][1]);
          cum.push(length);
        }
        if (length < 0.5) continue;
        const a = node(points[0]),
          b = node(points.at(-1));
        const make = (from, to, pts, hs, c, forward) => {
          const e = {
            id: this.edges.length,
            from,
            to,
            points: pts,
            heights: hs,
            cum: c,
            length,
            feature: f,
            tags: f.tags,
            width: f.width,
            oneway: dir !== 0,
            forward, // runs the same way as the mapped way
            speed: speedLimit(f.tags),
            busOnly: buses && !canDrive(f.tags),
          };
          e.bounds = [Infinity, Infinity, -Infinity, -Infinity];
          for (const [x, z] of pts) {
            e.bounds[0] = Math.min(e.bounds[0], x);
            e.bounds[1] = Math.min(e.bounds[1], z);
            e.bounds[2] = Math.max(e.bounds[2], x);
            e.bounds[3] = Math.max(e.bounds[3], z);
          }
          this.edges.push(e);
          from.out.push(e);
          to.in.push(e);
          this.index.add(e);
          return e;
        };
        const rev = (arr) => [...arr].reverse();
        const rc = cum.map((v) => length - v).reverse();
        let fwd = null,
          back = null;
        if (dir >= 0) fwd = make(a, b, points, heights, cum, true);
        if (dir <= 0) back = make(b, a, rev(points), rev(heights), rc, false);
        if (fwd && back) {
          fwd.twin = back;
          back.twin = fwd;
        }
      }
    }
  }
  // Position, height and unit direction at distance s along an edge.
  at(edge, s) {
    const c = edge.cum,
      pts = edge.points;
    s = Math.max(0, Math.min(edge.length, s));
    let i = 1;
    while (i < c.length - 1 && c[i] < s) i++;
    const t = (s - c[i - 1]) / (c[i] - c[i - 1] || 1);
    const a = pts[i - 1],
      b = pts[i],
      len = c[i] - c[i - 1] || 1;
    return {
      x: a[0] + (b[0] - a[0]) * t,
      z: a[1] + (b[1] - a[1]) * t,
      y: edge.heights[i - 1] + (edge.heights[i] - edge.heights[i - 1]) * t,
      dx: (b[0] - a[0]) / len,
      dz: (b[1] - a[1]) / len,
    };
  }
  // Turn restrictions at junction nodes, keyed by the via node.
  addRestrictions(list, project) {
    this.turns = new Map();
    let used = 0;
    for (const r of list) {
      const k = key(project(r.via));
      if (!this.nodes.has(k)) continue;
      if (!this.turns.has(k)) this.turns.set(k, []);
      this.turns.get(k).push({ ...r, from: `way/${r.from}`, to: `way/${r.to}`, except: (r.except || "").split(";") });
      used++;
    }
    return used;
  }
  // May a vehicle turn from `edge` onto `next`? Buses use bus-only streets
  // and ignore restrictions that except buses.
  allowed(edge, next, bus = false) {
    if (next.busOnly && !bus) return false;
    const rules = this.turns?.get(edge.to.id);
    if (!rules) return true;
    for (const r of rules) {
      if (r.from !== edge.feature.osmId) continue;
      if (bus && (r.except.includes("psv") || r.except.includes("bus"))) continue;
      const onto = next.feature.osmId === r.to;
      if (r.type.startsWith("only_") ? !onto : onto) return false;
    }
    return true;
  }
  near(x, z, radius) {
    return this.index.query([x - radius, z - radius, x + radius, z + radius]);
  }
  closest(x, z, radius = 30, filter = () => true) {
    let best = null,
      bestD = radius * radius;
    for (const e of this.near(x, z, radius)) {
      if (!filter(e)) continue;
      for (let i = 1; i < e.points.length; i++) {
        const d = segmentDistanceSq(x, z, e.points[i - 1], e.points[i]);
        if (d < bestD) {
          bestD = d;
          best = { edge: e, segment: i };
        }
      }
    }
    if (!best) return null;
    const { edge, segment } = best,
      a = edge.points[segment - 1],
      b = edge.points[segment],
      dx = b[0] - a[0],
      dz = b[1] - a[1],
      t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    return { edge, s: edge.cum[segment - 1] + (edge.cum[segment] - edge.cum[segment - 1]) * t, distance: Math.sqrt(bestD) };
  }
  // Choose the next edge at the end of `edge`. Prefers not to U-turn.
  next(edge, random = Math.random, straightness = 0, bus = false) {
    let out = edge.to.out.filter((e) => e !== edge.twin && this.allowed(edge, e, bus));
    // Nothing allowed (a mapping gap): any street a vehicle may use.
    if (!out.length) out = edge.to.out.filter((e) => e !== edge.twin && (bus || !e.busOnly));
    if (!out.length) return edge.twin || null;
    if (straightness > 0) {
      const last = this.at(edge, edge.length);
      const scored = out.map((e) => {
        const d = this.at(e, 0);
        return { e, dot: d.dx * last.dx + d.dz * last.dz };
      });
      scored.sort((a, b) => b.dot - a.dot);
      if (random() < straightness) return scored[0].e;
    }
    return out[Math.floor(random() * out.length)];
  }
}
