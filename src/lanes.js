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
