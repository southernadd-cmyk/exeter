// Turn restrictions from OpenStreetMap `type=restriction` relations
// (from way, via node, to way). Data preparation only.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cacheFile = path.join(root, ".cache/restrictions-geom-overpass.json");
const [w, s, e, n] = [-3.565, 50.704, -3.505, 50.741];
if (!fs.existsSync(cacheFile)) {
  fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
  const query = `[out:json][timeout:90];relation["type"="restriction"](${s},${w},${n},${e});out geom;`;
  const res = await fetch("https://overpass-api.de/api/interpreter", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "exeter-map-game/1.0" },
    body: "data=" + encodeURIComponent(query),
  });
  if (!res.ok) throw new Error(`Overpass HTTP ${res.status}`);
  fs.writeFileSync(cacheFile, await res.text());
}
const raw = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
const restrictions = [];
const skipped = {};
for (const rel of raw.elements) {
  const type = rel.tags?.restriction || rel.tags?.["restriction:motorcar"];
  const from = rel.members.find((m) => m.role === "from" && m.type === "way");
  const to = rel.members.find((m) => m.role === "to" && m.type === "way");
  const via = rel.members.filter((m) => m.role === "via");
  let why = !type ? "no motor-vehicle restriction" : !from || !to ? "missing from/to way" : null;
  if (!why && (via.length !== 1 || via[0].type !== "node")) why = "via a way (not modelled)";
  if (why) {
    skipped[why] = (skipped[why] || 0) + 1;
    continue;
  }
  restrictions.push({
    id: `relation/${rel.id}`,
    type,
    from: from.ref,
    to: to.ref,
    via: [+via[0].lon.toFixed(7), +via[0].lat.toFixed(7)],
    except: rel.tags.except || undefined,
  });
}
restrictions.sort((a, b) => a.id.localeCompare(b.id));
const counts = {};
for (const r of restrictions) counts[r.type] = (counts[r.type] || 0) + 1;
fs.writeFileSync(
  path.join(root, "public/data/restrictions.json"),
  JSON.stringify({
    source: "OpenStreetMap contributors, ODbL 1.0 (Overpass API)",
    retrievedAt: new Date().toISOString(),
    counts,
    skipped,
    restrictions,
  }),
);
console.log(counts, "skipped:", skipped);
