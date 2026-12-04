import fs from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { World } from "../src/world.js";
import { attachPlaces } from "../src/details.js";
import { applyBuildingTags } from "../src/buildings.js";
import { applyElevation } from "../src/elevation.js";
import { Terrain } from "../src/terrain.js";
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
const elevation = JSON.parse(
  fs.readFileSync(new URL("../public/data/elevation.json", import.meta.url)),
);
const terrainBytes = gunzipSync(
  fs.readFileSync(new URL("../public/data/terrain.bin.gz", import.meta.url)),
);
const terrain = new Terrain(
  terrainBytes.buffer.slice(
    terrainBytes.byteOffset,
    terrainBytes.byteOffset + terrainBytes.length,
  ),
);
applyElevation(world, terrain, elevation);
// Known levels (metres above sea level) as a sanity check on the survey join.
const checks = [
  ["Exeter Cathedral", 33, 40],
  ["Guildhall", 37, 45],
  ["Exeter St Davids Railway Station", 8, 15],
  ["The Custom House", 5, 11],
];
const landmarkLevels = checks.map(([name, lo, hi]) => {
  const f = world.features.find((f) => f.kind === "building" && f.tags.name === name);
  assert.ok(f, `Missing landmark ${name}`);
  const ground = elevation.buildings[f.osmId][0];
  assert.ok(ground >= lo && ground <= hi, `${name} ground ${ground} m outside ${lo}–${hi} m`);
  return { name, groundAOD: ground, roofAboveGround: elevation.buildings[f.osmId][2] };
});
assert.ok(terrain.min > -1 && terrain.max < 200, "Terrain range implausible");
assert.ok(world.surveyedBuildings / counts.building > 0.9, "Too few buildings measured");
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
  elevation: {
    source: elevation.source,
    terrainMetresAOD: [terrain.min, terrain.max].map((n) => Math.round(n * 10) / 10),
    gridMetres: terrain.step,
    buildingsMeasured: world.surveyedBuildings,
    treesMeasured: Object.keys(elevation.trees).length,
    landmarkLevels,
  },
  limits: [
    "Map completeness and positional accuracy have not been certified against a ground survey.",
    "Building heights are LIDAR roof levels (95th percentile of the surface model inside each footprint); buildings built after the survey, or too small to measure, use tag-based estimates.",
    "Roof forms, unrecorded widths, surface details and facades are estimates.",
    "The terrain grid is 4 m; bridge decks and tunnel grades are interpolated between their mapped ends.",
  ],
};
if (process.argv.includes("--write"))
  fs.writeFileSync(
    new URL("../docs/map-audit.json", import.meta.url),
    JSON.stringify(report, null, 2) + "\n",
  );
console.log(
  `Map audit passed: ${data.features.length.toLocaleString("en-GB")} features; ${counts.building.toLocaleString("en-GB")} building footprints; ${world.surveyedBuildings.toLocaleString("en-GB")} LIDAR-measured heights; terrain ${terrain.min.toFixed(0)}–${terrain.max.toFixed(0)} m AOD; ${report.extentMetres.join(" Ã— ")} m.`,
);
