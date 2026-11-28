import fs from "node:fs";
import osmtogeojson from "osmtogeojson";
import { project } from "../src/geo.js";
const raw = JSON.parse(
  fs.readFileSync(new URL("../.cache/exeter-osm.json", import.meta.url)),
);
const base = JSON.parse(
  fs.readFileSync(new URL("../public/data/exeter.geojson", import.meta.url)),
);
raw.elements = raw.elements.filter(
  (e) =>
    e.type !== "relation" ||
    ["multipolygon", "building"].includes(e.tags?.type),
);
const data = osmtogeojson(raw, { flatProperties: false });
const academic = new Set([
  "Reed Hall",
  "Cornwall House",
  "The Forum",
  "Northcote House",
  "Queens",
  "Washington Singer",
  "Amory",
  "Hatherly Laboratories",
  "Geoffrey Pope",
  "Great Hall",
  "Lafrowda",
  "Devonshire House",
  "Streatham Court",
]);
const landmarks = new Set([
  "Exeter Cathedral",
  "The Custom House",
  "Exeter Guildhall",
  "Guildhall",
  "The Clock Tower",
  "Royal Albert Memorial Museum",
  "Exeter Castle",
]);
const profiles = {
  "Redvers Buller": "equestrian",
  "John Dinham": "seated",
  "The Deerstalker": "deerstalker",
  "Stafford Northcote": "standing",
  "Sir Thomas Dyke Acland": "standing",
  "11th Earl of Devon": "standing",
  "Exeter War Memorial": "war_memorial",
};
const keys = [
  "name",
  "amenity",
  "building",
  "historic",
  "memorial",
  "tourism",
  "artwork_type",
  "wikidata",
  "direction",
  "height",
  "leisure",
];
function category(t) {
  if (
    ["school", "college", "university"].includes(t.amenity) ||
    ["school", "college", "university"].includes(t.building) ||
    academic.has(t.name)
  )
    return "education";
  if (["pub", "bar", "nightclub"].includes(t.amenity)) return "nightlife";
  if (["park", "garden"].includes(t.leisure)) return "parks";
  if (
    ["memorial", "monument", "castle", "city_gate", "ruins"].includes(
      t.historic,
    ) ||
    t.tourism === "artwork" ||
    landmarks.has(t.name)
  )
    return "landmarks";
}
const features = [];
for (const f of data.features) {
  const t = f.properties.tags || {},
    c = category(t);
  if (!t.name || !c || f.properties.tainted) continue;
  const geometry = f.geometry;
  let point;
  if (geometry.type === "Point") point = geometry.coordinates;
  else if (geometry.type === "Polygon" || geometry.type === "MultiPolygon") {
    const ring =
      geometry.type === "Polygon"
        ? geometry.coordinates[0]
        : geometry.coordinates[0][0];
    point = [
      ring.reduce((s, p) => s + p[0], 0) / ring.length,
      ring.reduce((s, p) => s + p[1], 0) / ring.length,
    ];
  } else continue;
  if (
    point[0] < base.bbox[0] ||
    point[0] > base.bbox[2] ||
    point[1] < base.bbox[1] ||
    point[1] > base.bbox[3]
  )
    continue;
  const properties = {
    category: c,
    point,
    ...Object.fromEntries(
      keys.filter((k) => t[k] !== undefined).map((k) => [k, t[k]]),
    ),
  };
  if (profiles[t.name] && geometry.type === "Point")
    properties.model = profiles[t.name];
  features.push({ type: "Feature", id: f.id, properties, geometry });
}
features.sort(
  (a, b) =>
    Number(Boolean(b.properties.building)) -
    Number(Boolean(a.properties.building)),
);
const unique = [];
for (const f of features) {
  const p = project(f.properties.point);
  if (
    unique.some(
      (g) =>
        g.properties.name === f.properties.name &&
        Math.hypot(...project(g.properties.point).map((v, i) => v - p[i])) < 30,
    )
  )
    continue;
  unique.push(f);
}
const counts = {};
for (const f of unique)
  counts[f.properties.category] = (counts[f.properties.category] || 0) + 1;
const result = {
  type: "FeatureCollection",
  name: "Exeter named places",
  metadata: {
    source: "OpenStreetMap contributors",
    sourceUrl: "https://www.openstreetmap.org/copyright",
    license: "ODbL-1.0",
    snapshot: base.metadata.retrievedAt,
    counts,
    notes:
      "Names and locations are from the map snapshot, not a live business directory. Park-gate and statue geometry is stylised; mapped positions are retained. University building classification also uses the official campus building list.",
  },
  features: unique,
};
fs.writeFileSync(
  new URL("../public/data/places.geojson", import.meta.url),
  JSON.stringify(result),
);
console.log(
  JSON.stringify(
    {
      places: unique.length,
      counts,
      statueModels: unique
        .filter((f) => f.properties.model)
        .map((f) => ({
          id: f.id,
          name: f.properties.name,
          model: f.properties.model,
        })),
    },
    null,
    2,
  ),
);
