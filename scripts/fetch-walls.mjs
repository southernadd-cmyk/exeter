// Retaining walls from OpenStreetMap (`barrier=retaining_wall`), which the
// base map leaves out. Their heights are measured from LIDAR by
// fetch-elevation.mjs, along with the walls already in the base map.
// Data preparation only.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cacheFile = path.join(root, ".cache/walls-geom-overpass.json");
const [w, s, e, n] = [-3.56, 50.707, -3.51, 50.738];
if (!fs.existsSync(cacheFile)) {
  fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
  const query = `[out:json][timeout:90];way["barrier"="retaining_wall"](${s},${w},${n},${e});out geom;`;
  // The main Overpass server first, then public mirrors.
  let text = null;
  for (const url of [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  ]) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "exeter-map-game/1.0" },
      body: "data=" + encodeURIComponent(query),
    }).catch((err) => ({ ok: false, status: err.message }));
    if (res.ok) {
      text = await res.text();
      break;
    }
    console.warn(`${url}: HTTP ${res.status}`);
  }
  if (!text) throw new Error("no Overpass server answered");
  fs.writeFileSync(cacheFile, text);
}
const raw = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
const KEEP = ["barrier", "height", "name", "material", "wall", "historic", "layer"];
const features = [];
for (const el of raw.elements) {
  if (el.type !== "way" || !el.geometry?.length) continue;
  const properties = { kind: "barrier" };
  for (const k of KEEP) if (el.tags?.[k] !== undefined) properties[k] = el.tags[k];
  features.push({
    type: "Feature",
    id: `way/${el.id}`,
    properties,
    geometry: { type: "LineString", coordinates: el.geometry.map((p) => [+p.lon.toFixed(7), +p.lat.toFixed(7)]) },
  });
}
features.sort((a, b) => a.id.localeCompare(b.id));
fs.writeFileSync(
  path.join(root, "public/data/walls.geojson"),
  JSON.stringify({
    type: "FeatureCollection",
    source: "OpenStreetMap contributors, ODbL 1.0 (Overpass API)",
    retrievedAt: new Date().toISOString(),
    features,
  }),
);
console.log(`retaining walls: ${features.length}`);
