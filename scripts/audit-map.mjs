import fs from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { World } from "../src/world.js";
import { attachPlaces } from "../src/details.js";
import { applyBuildingTags } from "../src/buildings.js";
import { FLOOD_DEPTH, FloodNavigation } from "../src/flood.js";
import { unproject, lineDistanceSq } from "../src/geo.js";

const bytes = fs.readFileSync(
  new URL("../public/data/exeter.geojson", import.meta.url),
);
const data = JSON.parse(bytes);
const counts = {},
  ids = new Set();
assert.equal(data.type, "FeatureCollection");
assert.equal(data.metadata.license, "ODbL-1.0");
assert.equal(
  data.metadata.sources.filter((s) => s.url.includes("map.json?bbox=")).length,
  9,
);
assert.deepEqual(
  gunzipSync(
    fs.readFileSync(
      new URL("../public/data/exeter.geojson.gz", import.meta.url),
    ),
  ),
  bytes,
);
for (const source of data.metadata.sources)
  assert.match(source.sha256, /^[a-f0-9]{64}$/);
function coordinates(c) {
  if (typeof c[0] === "number") {
    assert.equal(c.length, 2);
    assert.ok(c.every(Number.isFinite));
    assert.ok(c[0] > -4 && c[0] < -3 && c[1] > 50 && c[1] < 51);
  } else c.forEach(coordinates);
}
for (const feature of data.features) {
  assert.ok(!ids.has(feature.id), `Duplicate source feature: ${feature.id}`);
  ids.add(feature.id);
  assert.match(feature.id, /^(node|way|relation)\/[0-9]+$/);
  counts[feature.properties.kind] = (counts[feature.properties.kind] || 0) + 1;
  coordinates(feature.geometry.coordinates);
  if (feature.geometry.type.includes("Polygon")) {
    const polygons =
      feature.geometry.type === "Polygon"
        ? [feature.geometry.coordinates]
        : feature.geometry.coordinates;
    for (const polygon of polygons)
      for (const ring of polygon) {
        assert.ok(ring.length >= 4, feature.id);
        assert.deepEqual(ring[0], ring.at(-1), `Unclosed ring: ${feature.id}`);
      }
  }
}
assert.deepEqual(counts, data.metadata.counts);
assert.ok(
  counts.building > 10000 && counts.road > 4000,
  "The city snapshot is incomplete.",
);
const requiredNames = [
  "Exeter Cathedral",
  "High Street",
  "Sidwell Street",
  "Fore Street",
  "Magdalen Road",
  "Cowick Street",
  "Bonhay Road",
  "Northernhay Gardens",
  "The Custom House",
];
const namedFeatures = Object.fromEntries(
  requiredNames.map((name) => {
    const matches = data.features.filter((f) => f.properties.name === name);
    assert.ok(matches.length, `Missing landmark/street: ${name}`);
    return [name, matches.map((f) => f.id)];
  }),
);
const appearance = JSON.parse(
  fs.readFileSync(
    new URL("../public/data/building-tags.json", import.meta.url),
  ),
);
assert.equal(appearance.metadata.license, "ODbL-1.0");
assert.equal(
  appearance.metadata.parentSha256,
  createHash("sha256").update(bytes).digest("hex"),
);
for (const [id, tags] of Object.entries(appearance.features)) {
  assert.ok(ids.has(id), `Appearance tags without a mapped building: ${id}`);
  assert.equal(
    data.features.find((f) => f.id === id).properties.kind,
    "building",
  );
  assert.ok(
    Object.keys(tags).every((k) =>
      [
        "building:material",
        "building:colour",
        "roof:direction",
        "roof:orientation",
      ].includes(k),
    ),
  );
}
const world = new World(data);
applyBuildingTags(world, appearance);
const startingPoints = world.places.map((p) => {
  assert.ok(
    !world.blocked(...p.position, 0.6),
    `Blocked starting point: ${p.name}`,
  );
  if (p.street && !p.pavement)
    assert.ok(
      world.roads.some(
        (r) =>
          r.tags.name === p.street &&
          lineDistanceSq(...p.position, r.points) < 0.001,
      ),
      `Wrong street for ${p.name}`,
    );
  return {
    name: p.name,
    coordinate: unproject(p.position),
    locationLabel: world.streetAt(...p.position),
  };
});
attachPlaces(
  world,
  JSON.parse(
    fs.readFileSync(new URL("../public/data/places.geojson", import.meta.url)),
  ),
);
const navigation = new FloodNavigation(world);
const boatLaunchPoints = world.places.map((place) => {
  const position = navigation.findSpawn(place.position);
  assert.ok(
    !navigation.blocked(...position),
    `Blocked boat launch: ${place.name}`,
  );
  return {
    name: place.name,
    coordinate: unproject(position),
    locationLabel: world.streetAt(...position),
  };
});
const report = {
  snapshot: data.metadata.retrievedAt,
  bbox: data.bbox,
  extentMetres: [
    world.bounds[2] - world.bounds[0],
    world.bounds[3] - world.bounds[1],
  ].map((n) => Math.round(n)),
  sha256: createHash("sha256").update(bytes).digest("hex"),
  features: data.features.length,
  counts,
  incompleteBuildingsSkipped: data.metadata.incompleteBuildingsSkipped,
  namedFeatures,
  buildingsWithAdditionalAppearanceTags: Object.keys(appearance.features)
    .length,
  startingPoints,
  flood: {
    depthFeet: 12,
    depthMetres: FLOOD_DEPTH,
    terrain: "Uniform depth over the flat game terrain",
  },
  boatLaunchPoints,
  limits: [
    "Map completeness and positional accuracy have not been certified against a ground survey.",
    "Heights, roof designs, unrecorded widths, surface details and tree crown sizes are estimates.",
    "Terrain is flat. The uniform twelve-foot flood is a fictional game setting, not a hydrological model.",
  ],
};
if (process.argv.includes("--write"))
  fs.writeFileSync(
    new URL("../docs/map-audit.json", import.meta.url),
    JSON.stringify(report, null, 2) + "\n",
  );
console.log(
  `Map audit passed: ${data.features.length.toLocaleString("en-GB")} features; ${counts.building.toLocaleString("en-GB")} building footprints; ${boatLaunchPoints.length} clear boat launches; ${report.extentMetres.join(" × ")} m.`,
);
