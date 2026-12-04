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
  "lanes:forward",
  "lanes:backward",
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

// Bus route relations: which streets real buses use, and their route refs.
const busCache = path.join(root, ".cache/bus-routes-overpass.json");
if (!fs.existsSync(busCache)) {
  const query = `[out:json][timeout:90];relation["route"="bus"](${s},${w},${n},${e});out body;`;
  const res = await fetch("https://overpass-api.de/api/interpreter", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "exeter-map-game/1.0" },
    body: "data=" + encodeURIComponent(query),
  });
  if (!res.ok) throw new Error(`Overpass HTTP ${res.status}`);
  fs.writeFileSync(busCache, await res.text());
}
const busWays = new Map();
for (const rel of JSON.parse(fs.readFileSync(busCache, "utf8")).elements) {
  const ref = rel.tags?.ref;
  if (!ref) continue;
  for (const m of rel.members || []) {
    if (m.type !== "way" || !["", "forward", "backward"].includes(m.role || "")) continue;
    if (!busWays.has(m.ref)) busWays.set(m.ref, new Set());
    busWays.get(m.ref).add(ref);
  }
}
const inBox = new Set(raw.elements.map((el) => el.id));
for (const [id, refs] of busWays) {
  if (!inBox.has(id)) continue;
  const key = `way/${id}`;
  out[key] = { ...(out[key] || {}), bus_routes: [...refs].sort().join(";") };
}
console.log(`bus routes on ${busWays.size} ways`);
fs.writeFileSync(
  path.join(root, "public/data/road-tags.json"),
  JSON.stringify({
    source: "OpenStreetMap contributors, ODbL 1.0 (Overpass API, tags only)",
    retrievedAt: new Date().toISOString(),
    features: out,
  }),
);
console.log(`road/rail tags for ${Object.keys(out).length} ways`);
