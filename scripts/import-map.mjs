import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import osmtogeojson from "osmtogeojson";
import { gzipSync } from "node:zlib";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const raw = JSON.parse(
  fs.readFileSync(path.join(root, ".cache/exeter-osm.json"), "utf8"),
);
const sources = JSON.parse(
  fs.readFileSync(path.join(root, ".cache/sources.json"), "utf8"),
);
// Route/boundary relations can span the whole country; they are not geometry
// for this game. Member ways and nodes remain available to local polygons.
raw.elements = raw.elements.filter(
  (e) =>
    e.type !== "relation" ||
    ["multipolygon", "building"].includes(e.tags?.type),
);
const converted = osmtogeojson(raw, { flatProperties: false });
const bbox = [-3.56, 50.707, -3.51, 50.738];
const keys = [
  "name",
  "highway",
  "building",
  "building:part",
  "height",
  "building:levels",
  "roof:shape",
  "roof:colour",
  "roof:material",
  "roof:height",
  "surface",
  "width",
  "width:carriageway",
  "lanes",
  "lane_markings",
  "sidewalk",
  "sidewalk:both",
  "bridge",
  "tunnel",
  "covered",
  "layer",
  "access",
  "foot",
  "natural",
  "water",
  "waterway",
  "landuse",
  "leisure",
  "amenity",
  "shop",
  "office",
  "tourism",
  "religion",
  "building:use",
  "barrier",
  "railway",
  "leaf_type",
  "circumference",
  "diameter_crown",
  "historic",
  "area",
  "crossing",
];
function kind(tags, type) {
  const poly = type === "Polygon" || type === "MultiPolygon";
  if (
    poly &&
    tags.building &&
    !["no", "construction", "ruins"].includes(tags.building)
  )
    return "building";
  if (
    poly &&
    (tags.natural === "water" ||
      tags.waterway === "riverbank" ||
      tags.landuse === "reservoir")
  )
    return "water";
  if (poly && (tags.natural === "wood" || tags.landuse === "forest"))
    return "wood";
  if (
    poly &&
    ([
      "grass",
      "meadow",
      "recreation_ground",
      "village_green",
      "allotments",
      "cemetery",
    ].includes(tags.landuse) ||
      ["park", "garden", "pitch", "playground"].includes(tags.leisure) ||
      tags.natural === "grassland")
  )
    return "green";
  if (poly && tags.amenity === "parking") return "parking";
  if (
    poly &&
    (tags.highway === "pedestrian" ||
      tags["area:highway"] ||
      (tags.area === "yes" && tags.highway))
  )
    return "paving";
  if (
    type === "LineString" &&
    tags.highway &&
    !["proposed", "construction", "abandoned", "platform", "raceway"].includes(
      tags.highway,
    )
  )
    return "road";
  if (
    type === "LineString" &&
    tags.barrier &&
    !["kerb", "retaining_wall"].includes(tags.barrier)
  )
    return "barrier";
  if (type === "LineString" && tags.railway === "rail") return "rail";
  if (
    type === "LineString" &&
    ["stream", "river", "canal", "drain"].includes(tags.waterway)
  )
    return "stream";
  if (type === "LineString" && tags.natural === "tree_row") return "treeRow";
  if (type === "Point" && tags.natural === "tree") return "tree";
  if (
    type === "Point" &&
    [
      "gate",
      "lift_gate",
      "swing_gate",
      "kissing_gate",
      "cycle_barrier",
      "bollard",
      "entrance",
    ].includes(tags.barrier)
  )
    return "gate";
  if (type === "Point" && ["bench", "bicycle_parking"].includes(tags.amenity))
    return "furniture";
  if (type === "Point" && tags.highway === "street_lamp") return "lamp";
  return null;
}
const features = [];
let incomplete = 0;
for (const f of converted.features) {
  const tags = f.properties.tags || {};
  const k = kind(tags, f.geometry.type);
  if (!k) continue;
  // A missing relation member must be fetched from OSM, never guessed.
  if (f.properties.tainted && f.geometry.type.includes("Polygon"))
    throw new Error(
      `Incomplete source polygon: ${f.id}. Run npm run map:fetch to retrieve its complete relation.`,
    );
  const all = f.geometry.coordinates.flat(
    f.geometry.type === "MultiPolygon"
      ? 3
      : f.geometry.type === "Polygon"
        ? 2
        : f.geometry.type === "Point"
          ? 0
          : 1,
  );
  if (!all.every(Number.isFinite))
    throw new Error(`Non-finite geometry in ${f.id}`);
  const pairs =
    f.geometry.type === "Point"
      ? [f.geometry.coordinates]
      : f.geometry.type === "LineString"
        ? f.geometry.coordinates
        : f.geometry.coordinates.flat(
            f.geometry.type === "MultiPolygon" ? 2 : 1,
          );
  const minX = Math.min(...pairs.map((p) => p[0])),
    maxX = Math.max(...pairs.map((p) => p[0]));
  const minY = Math.min(...pairs.map((p) => p[1])),
    maxY = Math.max(...pairs.map((p) => p[1]));
  if (maxX < bbox[0] || minX > bbox[2] || maxY < bbox[1] || minY > bbox[3])
    continue;
  const selected = Object.fromEntries(
    keys
      .filter((key) => tags[key] !== undefined)
      .map((key) => [key, tags[key]]),
  );
  const round = (coords) =>
    typeof coords[0] === "number"
      ? coords.map((v) => Number(v.toFixed(7)))
      : coords.map(round);
  features.push({
    type: "Feature",
    id: f.id,
    properties: { kind: k, ...selected },
    geometry: {
      type: f.geometry.type,
      coordinates: round(f.geometry.coordinates),
    },
  });
}
const counts = {};
for (const f of features)
  counts[f.properties.kind] = (counts[f.properties.kind] || 0) + 1;
const result = {
  type: "FeatureCollection",
  name: "Exeter v0.1",
  bbox,
  metadata: {
    source: "OpenStreetMap contributors",
    sourceUrl: "https://www.openstreetmap.org/copyright",
    license: "ODbL-1.0",
    retrievedAt: sources.retrievedAt,
    counts,
    incompleteBuildingsSkipped: incomplete,
    accuracy:
      "Geographic coordinates come from OpenStreetMap. Coverage and positional accuracy vary. Untagged widths, heights, materials, surface details and tree crown sizes are visual estimates. Vegetation follows mapped points, areas and tree rows. No unrelated trees or barriers are added.",
    ...sources,
  },
  features,
};
fs.mkdirSync(path.join(root, "public/data"), { recursive: true });
const json = JSON.stringify(result);
fs.writeFileSync(path.join(root, "public/data/exeter.geojson"), json);
const compressed = gzipSync(json, { level: 9 });
fs.writeFileSync(path.join(root, "public/data/exeter.geojson.gz"), compressed);
console.log(
  JSON.stringify(
    {
      counts,
      incompleteBuildingsSkipped: incomplete,
      bytes: Buffer.byteLength(json),
      compressedBytes: compressed.length,
    },
    null,
    2,
  ),
);
