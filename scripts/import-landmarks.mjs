import fs from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { pointInPolygon } from "../src/geo.js";

const rawPath = new URL("../.cache/exeter-osm.json", import.meta.url);
const raw = JSON.parse(fs.readFileSync(rawPath));
const source = JSON.parse(
  fs.readFileSync(new URL("../public/data/exeter.geojson", import.meta.url)),
);
const elements = new Map(raw.elements.map((e) => [`${e.type}/${e.id}`, e]));
const outline = 28230540;
const relation = raw.elements.find(
  (e) =>
    e.type === "relation" &&
    e.tags?.type === "building" &&
    e.members.some(
      (m) => m.type === "way" && m.ref === outline && m.role === "outline",
    ),
);
assert.ok(
  relation,
  "The Cathedral building relation is missing from the source snapshot.",
);
const keys = [
  "height",
  "min_height",
  "building:levels",
  "building:colour",
  "building:material",
  "roof:shape",
  "roof:height",
  "roof:material",
  "roof:colour",
  "roof:direction",
  "roof:orientation",
];
const memberIds = new Set(
  relation.members.filter((m) => m.role === "part").map((m) => m.ref),
);
const outlineWay = elements.get(`way/${outline}`);
const outlineRing = outlineWay.nodes.map((id) => {
  const n = elements.get(`node/${id}`);
  return [n.lon, n.lat];
});
const partWays = raw.elements.filter((part) => {
  if (part.type !== "way" || !part.tags?.["building:part"]) return false;
  if (memberIds.has(part.id)) return true;
  const ps = part.nodes.slice(0, -1).map((id) => elements.get(`node/${id}`));
  if (!ps.length || ps.some((p) => !p)) return false;
  return pointInPolygon(
    ps.reduce((s, p) => s + p.lon, 0) / ps.length,
    ps.reduce((s, p) => s + p.lat, 0) / ps.length,
    [outlineRing],
  );
});
const features = partWays.map((part) => {
  const coordinates = part.nodes.map((id) => {
    const n = elements.get(`node/${id}`);
    assert.ok(n, `Missing node ${id}`);
    return [n.lon, n.lat];
  });
  assert.deepEqual(coordinates[0], coordinates.at(-1));
  assert.ok(
    Number.parseFloat(part.tags.height) > 0,
    `Missing height for ${part.id}`,
  );
  return {
    type: "Feature",
    id: `way/${part.id}`,
    properties: {
      outline: `way/${outline}`,
      landmark: "exeter-cathedral",
      association: memberIds.has(part.id)
        ? "building_relation"
        : "inside_outline",
      sourceVersion: part.version,
      ...Object.fromEntries(
        keys
          .filter((k) => part.tags[k] !== undefined)
          .map((k) => [k, part.tags[k]]),
      ),
    },
    geometry: { type: "Polygon", coordinates: [coordinates] },
  };
});
const result = {
  type: "FeatureCollection",
  name: "Exeter landmark building parts",
  metadata: {
    source: "OpenStreetMap contributors",
    sourceUrl: "https://www.openstreetmap.org/copyright",
    license: "ODbL-1.0",
    parentSnapshot: source.metadata.retrievedAt,
    parentSha256: createHash("sha256")
      .update(
        fs.readFileSync(
          new URL("../public/data/exeter.geojson", import.meta.url),
        ),
      )
      .digest("hex"),
    relation: `relation/${relation.id}`,
    relationVersion: relation.version,
    notes:
      "Mapped building-part coordinates, heights and roof shapes are retained. Roof planes are generated from those shapes; surface artwork is original. This detail layer does not replace the ground collision footprint.",
  },
  features,
};
fs.writeFileSync(
  new URL("../public/data/landmarks.geojson", import.meta.url),
  JSON.stringify(result),
);
console.log(
  `Saved ${features.length} mapped Cathedral components from relation/${relation.id}.`,
);
