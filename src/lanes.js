// Lanes per direction from OpenStreetMap tags, shared by road widths,
// traffic and road markings. "Forward" is the direction the way is drawn in.
// UK: each direction keeps left, so forward lanes lie left of the way's
// direction and backward lanes right of it.

export function isOneway(tags) {
  if (["yes", "true", "1", "-1", "reverse"].includes(tags.oneway)) return true;
  if (tags.oneway === "no") return false;
  return tags.junction === "roundabout" || tags.junction === "circular" || /motorway/.test(tags.highway || "");
}

const count = (v) => {
  const n = Number.parseInt(v, 10);
  return n > 0 && n < 10 ? n : null;
};

export function laneCounts(tags) {
  const lanes = count(tags.lanes);
  if (isOneway(tags)) {
    const n = lanes || 1;
    return ["-1", "reverse"].includes(tags.oneway) ? { forward: 0, backward: n } : { forward: n, backward: 0 };
  }
  let forward = count(tags["lanes:forward"]),
    backward = count(tags["lanes:backward"]);
  if (forward && !backward) backward = lanes && lanes > forward ? lanes - forward : 1;
  if (backward && !forward) forward = lanes && lanes > backward ? lanes - backward : 1;
  if (!forward) {
    // Untagged split: an even count halves; an odd one usually has a centre
    // turning lane, so each direction gets the lanes either side of it.
    forward = backward = Math.max(1, Math.floor((lanes || 2) / 2));
  }
  return { forward, backward };
}

// Carriageway width: an explicit width wins; otherwise the type's usual
// width, widened to fit the tagged lanes (UK lanes are about 3–3.65 m).
const BASE = {
  motorway: 12, trunk: 10, primary: 8, secondary: 7, tertiary: 6.5, residential: 5.5,
  unclassified: 5, service: 3.5, living_street: 4, pedestrian: 5, footway: 1.8, path: 1.5,
  cycleway: 2.5, steps: 2, track: 3,
};
export function carriagewayWidth(tags) {
  const explicit = Number.parseFloat(tags.width || tags["width:carriageway"]);
  if (explicit > 0 && explicit < 80) return explicit;
  const base = BASE[tags.highway] || 3;
  const lanes = count(tags.lanes);
  if (!lanes || lanes < 2 || !/^(motorway|trunk|primary|secondary|tertiary|unclassified|residential)/.test(tags.highway || ""))
    return base;
  const per = /^(motorway|trunk|primary|secondary)/.test(tags.highway) ? 3.3 : 3.0;
  return Math.max(base, Math.round(lanes * per * 10) / 10);
}

// Painted lines across a carriageway, as offsets left of the way's
// direction: the centre line between directions and lane lines between
// lanes going the same way.
export function laneLines(f) {
  const oneway = isOneway(f.tags);
  const { forward, backward } = laneCounts(f.tags);
  const slots = Math.max(forward + backward, oneway ? 0 : count(f.tags.lanes) || 0);
  const w = f.width / slots,
    out = [];
  for (let j = 1; j < slots; j++) {
    const centre = !oneway && j >= forward && j <= slots - backward;
    if (centre && f.width < 5.5) continue;
    out.push({ offset: f.width / 2 - j * w, centre, dash: centre ? [3, 6] : [1, 5], width: centre ? 0.15 : 0.1 });
  }
  return out;
}

// Merge the extra OSM road tags (lanes, bus routes...) and widen roads to
// fit their tagged lanes. Run before building the road networks.
export function mergeRoadTags(world, byId) {
  for (const f of world.features) {
    if ((f.kind !== "road" && f.kind !== "rail") || !byId[f.osmId]) continue;
    Object.assign(f.tags, byId[f.osmId]);
    if (f.kind === "road") f.width = carriagewayWidth(f.tags);
  }
}

// Lanes for travel along a directed edge: own lanes `n`, opposing lanes `m`,
// lane width `w`. Lane 0 is nearest the left kerb.
export function edgeLanes(edge) {
  if (edge.lanes) return edge.lanes;
  const { forward, backward } = laneCounts(edge.tags);
  let n = edge.forward ? forward : backward,
    m = edge.forward ? backward : forward;
  if (!n) [n, m] = [m || 1, 0];
  const total = n + m;
  // An odd untagged two-way total keeps its centre lane out of both directions.
  const lanes = count(edge.tags.lanes);
  const slots = lanes && lanes > total && !isOneway(edge.tags) ? lanes : total;
  return (edge.lanes = { n, m, w: edge.width / slots, slots });
}

// Offset (left of travel, metres) of the centre of lane `k`.
export function laneOffset(edge, k) {
  const { n, w } = edgeLanes(edge);
  return edge.width / 2 - (Math.min(k, n - 1) + 0.5) * w;
}

// Mapped lane arrows (`turn:lanes`, `turn:lanes:forward/backward`) for travel
// along a directed edge: one set of turns per lane, lane 0 on the left, or
// null where none are mapped or they don't match the lane count.
export function turnLanes(edge) {
  if (edge.turns !== undefined) return edge.turns;
  const t = edge.tags,
    reverse = ["-1", "reverse"].includes(t.oneway);
  const raw = edge.forward
    ? t["turn:lanes:forward"] || (isOneway(t) && !reverse ? t["turn:lanes"] : undefined)
    : t["turn:lanes:backward"] || (reverse ? t["turn:lanes"] : undefined);
  const lanes = raw?.split("|").map((l) => new Set(l.split(";").map((k) => k.replace(/^(slight|sharp)_/, "")).filter((k) => k && k !== "none")));
  return (edge.turns = lanes && lanes.length === edgeLanes(edge).n ? lanes : null);
}

// Which way a car turns from edge direction a onto b (unit vectors {dx, dz};
// x east, z south, so a negative cross product turns left).
export function turnKind(a, b) {
  const cross = a.dx * b.dz - a.dz * b.dx,
    dot = a.dx * b.dx + a.dz * b.dz;
  if (dot > 0.8) return "through";
  return cross < 0 ? "left" : "right";
}

// Painted lane arrows for a mapped way, as filled polygons in world x/z:
// one UK-style arrow (about 5 m long) per lane, 6 m before the end of the
// way in each direction with arrows, and again 26 m back on longer
// approaches. Each entry gives the arrow's centre too.
export function arrowShapes(f) {
  const t = f.tags;
  if (!t["turn:lanes"] && !t["turn:lanes:forward"] && !t["turn:lanes:backward"]) return [];
  const out = [];
  for (const forward of [true, false]) {
    const edge = { tags: t, width: f.width, forward };
    const turns = turnLanes(edge);
    if (!turns) continue;
    const pts = forward ? f.points : [...f.points].reverse();
    const seg = (i) => Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    let length = 0;
    for (let i = 1; i < pts.length; i++) length += seg(i);
    for (const back of length > 34 ? [6, 26] : [Math.min(6, length / 2)]) {
      // Walk back from the end to the arrow's position.
      let left = back,
        i = pts.length - 1;
      while (i > 1 && seg(i) < left) left -= seg(i--);
      const [ax, az] = pts[i - 1],
        [bx, bz] = pts[i],
        l = seg(i) || 1,
        dx = (bx - ax) / l,
        dz = (bz - az) / l,
        u = Math.max(0, 1 - left / l);
      turns.forEach((kinds, k) => {
        const off = laneOffset(edge, k),
          x = ax + (bx - ax) * u + dz * off,
          z = az + (bz - az) * u - dx * off;
        out.push({ x, z, polys: arrowPolys(x, z, dx, dz, kinds.size ? kinds : new Set(["through"])) });
      });
    }
  }
  return out;
}

function arrowPolys(x, z, dx, dz, kinds) {
  const lx = dz,
    lz = -dx; // left of travel
  // (a, l): metres along travel and to its left.
  const P = (a, l) => [x + dx * a + lx * l, z + dz * a + lz * l];
  const bar = (a0, l0, a1, l1, w = 0.1) => {
    const n = Math.hypot(a1 - a0, l1 - l0) || 1,
      pa = (-(l1 - l0) / n) * w,
      pl = ((a1 - a0) / n) * w;
    return [P(a0 + pa, l0 + pl), P(a1 + pa, l1 + pl), P(a1 - pa, l1 - pl), P(a0 - pa, l0 - pl)];
  };
  const head = (ba, bl, ua, ul) => [P(ba + ua * 1.4, bl + ul * 1.4), P(ba - ul * 0.45, bl + ua * 0.45), P(ba + ul * 0.45, bl - ua * 0.45)];
  const through = kinds.has("through");
  const polys = [bar(-3, 0, through ? 1 : -0.4, 0)];
  if (through) polys.push(head(1, 0, 1, 0));
  const r = Math.SQRT1_2;
  for (const [kind, s] of [
    ["left", 1],
    ["right", -1],
  ]) {
    if (!kinds.has(kind)) continue;
    polys.push(bar(-0.6, 0, 0.3, 0.7 * s), head(0.3, 0.7 * s, r, r * s));
  }
  return polys;
}

// Lanes (indices) whose arrows fit a move from direction a onto b. Where no
// arrow matches exactly (a fork marked only left|right, or a turn the
// arrows don't show), take the arrows on the side the road bends to, then
// straight on.
export function lanesFor(arrows, a, b) {
  const kind = turnKind(a, b),
    side = a.dx * b.dz - a.dz * b.dx < 0 ? "left" : "right";
  const has = (k) => arrows.map((s, i) => (s.has(k) || (!s.size && k === "through") ? i : -1)).filter((i) => i >= 0);
  for (const k of [kind, kind === "through" ? side : "through", side]) {
    const lanes = has(k);
    if (lanes.length) return lanes;
  }
  return [];
}
