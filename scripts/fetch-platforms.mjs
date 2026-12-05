// Railway platforms and stations from OpenStreetMap. Platforms are areas
// (closed ways) or lines along the platform edge; stations name them.
// Data preparation only.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cacheFile = path.join(root, ".cache/platforms-geom-overpass.json");
const [w, s, e, n] = [-3.565, 50.704, -3.505, 50.741];
if (!fs.existsSync(cacheFile)) {
  fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
  const bbox = `${s},${w},${n},${e}`;
  const query = `[out:json][timeout:90];(way["railway"="platform"](${bbox});way["public_transport"="platform"]["train"="yes"](${bbox});relation["railway"="platform"](${bbox});node["railway"~"^(station|halt)$"](${bbox}););out geom;`;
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
const round = (p) => [+p.lon.toFixed(7), +p.lat.toFixed(7)];
const stations = raw.elements
  .filter((el) => el.type === "node" && el.tags?.name)
  .map((el) => ({ id: `node/${el.id}`, name: el.tags.name, at: round(el) }));
const features = [];
for (const el of raw.elements) {
  const t = el.tags || {};
  if (el.type === "node") continue;
  if (t.railway !== "platform" && !(t.public_transport === "platform" && t.train === "yes")) continue;
  const props = { kind: "platform" };
  for (const k of ["name", "ref", "local_ref", "width", "height", "covered", "area", "level", "layer"]) if (t[k] !== undefined) props[k] = t[k];
  let geometry;
  if (el.type === "way") {
    const pts = el.geometry.map(round);
    const closed = pts.length > 3 && pts[0][0] === pts.at(-1)[0] && pts[0][1] === pts.at(-1)[1];
    geometry = closed && t.area !== "no" ? { type: "Polygon", coordinates: [pts] } : { type: "LineString", coordinates: pts };
  } else {
    // Multipolygon platform: outer rings only (enough for these simple shapes).
    const outers = el.members.filter((m) => m.role === "outer" && m.geometry).map((m) => m.geometry.map(round));
    if (!outers.length) continue;
    geometry = { type: "MultiPolygon", coordinates: outers.map((r) => [r]) };
  }
  features.push({ type: "Feature", id: `${el.type}/${el.id}`, properties: props, geometry });
}
features.sort((a, b) => a.id.localeCompare(b.id));
fs.writeFileSync(
  path.join(root, "public/data/platforms.geojson"),
  JSON.stringify({
    type: "FeatureCollection",
    source: "OpenStreetMap contributors, ODbL 1.0 (Overpass API)",
    retrievedAt: new Date().toISOString(),
    stations,
    features,
  }),
);
console.log(`platforms: ${features.length}; stations: ${stations.map((s) => s.name).join(", ")}`);
