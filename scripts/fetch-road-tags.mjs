// Recover driving tags the base map import dropped (one-way streets,
// roundabouts, speed limits, lanes, bus gates) and the rail service tags,
// joined to the existing geometry by OSM way ID. Data preparation only.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cacheFile = path.join(root, ".cache/road-tags-overpass.json");
const [w, s, e, n] = [-3.565, 50.704, -3.505, 50.741];
const KEEP = [
  "oneway",
  "junction",
  "maxspeed",
  "lanes",
  "lanes:bus",
  "lanes:psv",
  "bus:lanes",
  "busway",
  "lanes:forward",
  "lanes:backward",
  "turn:lanes",
  "turn:lanes:forward",
  "turn:lanes:backward",
  "motor_vehicle",
  "motorcar",
  "vehicle",
  "access",
  "bus",
  "psv",
  "service",
  "usage",
  "electrified",
  "gauge",
  "ref",
];
if (!fs.existsSync(cacheFile)) {
  fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
  const query = `[out:json][timeout:90];(way["highway"](${s},${w},${n},${e});way["railway"](${s},${w},${n},${e}););out tags;`;
  const res = await fetch("https://overpass-api.de/api/interpreter", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "exeter-map-game/1.0" },
    body: "data=" + encodeURIComponent(query),
  });
  if (!res.ok) throw new Error(`Overpass HTTP ${res.status}`);
  fs.writeFileSync(cacheFile, await res.text());
}
const raw = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
const out = {};
for (const el of raw.elements) {
  const tags = {};
  for (const k of KEEP) if (el.tags?.[k] !== undefined) tags[k] = el.tags[k];
  if (Object.keys(tags).length) out[`way/${el.id}`] = tags;
}

// Bus route relations (one per direction): which streets real buses use,
// in which direction, and where each is heading.
const busCache = path.join(root, ".cache/bus-routes-geom-overpass.json");
if (!fs.existsSync(busCache)) {
  const query = `[out:json][timeout:120];relation["route"="bus"](${s},${w},${n},${e});out geom;`;
  const res = await fetch("https://overpass-api.de/api/interpreter", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "exeter-map-game/1.0" },
    body: "data=" + encodeURIComponent(query),
  });
  if (!res.ok) throw new Error(`Overpass HTTP ${res.status}`);
  fs.writeFileSync(busCache, await res.text());
}
const inBox = new Set(raw.elements.map((el) => el.id));
const same = (p, q) => p && q && p.lat === q.lat && p.lon === q.lon;
const touches = (pt, way) => same(pt, way.geometry[0]) || same(pt, way.geometry.at(-1));
const busRoutes = [];
const busWays = new Map(); // way id -> { refs, rels: ["<route index><+|->"] }
for (const rel of JSON.parse(fs.readFileSync(busCache, "utf8")).elements) {
  const ref = rel.tags?.ref;
  // Long-distance coaches pass through but are not city buses.
  if (!ref || /National Express|FlixBus|Megabus/i.test(`${rel.tags.operator} ${rel.tags.network}`)) continue;
  const ways = (rel.members || []).filter(
    (m) => m.type === "way" && m.geometry?.length > 1 && ["", "forward", "backward"].includes(m.role || ""),
  );
  if (!ways.some((m) => inBox.has(m.ref))) continue;
  const name = rel.tags.name || "";
  // Destination: the "to" tag, else the last stop named in "A => B => C".
  const to = rel.tags.to || (name.includes("=>") ? name.split("=>").at(-1).trim() : "");
  const index = busRoutes.push({ ref, to, from: rel.tags.from || "", name }) - 1;
  ways.forEach((m, i) => {
    const prev = ways[i - 1],
      next = ways[i + 1],
      g = m.geometry;
    let dir = 0;
    if (next && touches(g.at(-1), next) && !touches(g[0], next)) dir = 1;
    else if (next && touches(g[0], next) && !touches(g.at(-1), next)) dir = -1;
    else if (prev && touches(g[0], prev) && !touches(g.at(-1), prev)) dir = 1;
    else if (prev && touches(g.at(-1), prev) && !touches(g[0], prev)) dir = -1;
    if (!inBox.has(m.ref)) return;
    if (!busWays.has(m.ref)) busWays.set(m.ref, { refs: new Set(), rels: new Set() });
    const entry = busWays.get(m.ref);
    entry.refs.add(ref);
    if (dir) entry.rels.add(`${index}${dir > 0 ? "+" : "-"}`);
  });
}
for (const [id, { refs, rels }] of busWays) {
  const key = `way/${id}`;
  out[key] = { ...(out[key] || {}), bus_routes: [...refs].sort().join(";") };
  if (rels.size) out[key].bus_rels = [...rels].join(";");
}
console.log(`${busRoutes.length} bus route directions on ${busWays.size} ways`);
fs.writeFileSync(
  path.join(root, "public/data/road-tags.json"),
  JSON.stringify({
    source: "OpenStreetMap contributors, ODbL 1.0 (Overpass API, tags and bus route relations)",
    retrievedAt: new Date().toISOString(),
    features: out,
    busRoutes,
  }),
);
console.log(`road/rail tags for ${Object.keys(out).length} ways`);
