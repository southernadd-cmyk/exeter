// Junction controls from OpenStreetMap: traffic signals, pedestrian
// crossings, give-way and stop signs, mini-roundabouts. Data preparation only.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cacheFile = path.join(root, ".cache/junctions-overpass.json");
const [w, s, e, n] = [-3.565, 50.704, -3.505, 50.741];
const KEEP = ["highway", "crossing", "crossing:markings", "crossing_ref", "traffic_signals", "traffic_signals:direction", "direction", "button_operated", "railway", "name"];
if (!fs.existsSync(cacheFile)) {
  fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
  const bbox = `${s},${w},${n},${e}`;
  const query = `[out:json][timeout:90];(
    node["highway"~"^(traffic_signals|crossing|give_way|stop|mini_roundabout)$"](${bbox});
    node["railway"="level_crossing"](${bbox});
  );out;`;
  const res = await fetch("https://overpass-api.de/api/interpreter", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "exeter-map-game/1.0" },
    body: "data=" + encodeURIComponent(query),
  });
  if (!res.ok) throw new Error(`Overpass HTTP ${res.status}`);
  fs.writeFileSync(cacheFile, await res.text());
}
const raw = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
const nodes = raw.elements.map((el) => {
  const tags = {};
  for (const k of KEEP) if (el.tags?.[k] !== undefined) tags[k] = el.tags[k];
  return { id: `node/${el.id}`, lon: +el.lon.toFixed(7), lat: +el.lat.toFixed(7), tags };
});
nodes.sort((a, b) => a.id.localeCompare(b.id));
const counts = {};
for (const n of nodes) {
  const k = n.tags.railway === "level_crossing" ? "level_crossing" : n.tags.highway === "crossing" ? `crossing:${n.tags.crossing || "unknown"}` : n.tags.highway;
  counts[k] = (counts[k] || 0) + 1;
}
fs.writeFileSync(
  path.join(root, "public/data/junctions.json"),
  JSON.stringify({
    source: "OpenStreetMap contributors, ODbL 1.0 (Overpass API)",
    retrievedAt: new Date().toISOString(),
    counts,
    nodes,
  }),
);
console.log(counts);
