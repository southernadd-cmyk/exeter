import fs from "node:fs";
import { createHash } from "node:crypto";
const baseBytes = fs.readFileSync(
  new URL("../public/data/exeter.geojson", import.meta.url),
);
const base = JSON.parse(baseBytes),
  raw = JSON.parse(
    fs.readFileSync(new URL("../.cache/exeter-osm.json", import.meta.url)),
  );
const ids = new Set(
  base.features
    .filter((f) => f.properties.kind === "building")
    .map((f) => f.id),
);
const keys = [
    "building:material",
    "building:colour",
    "building:use",
    "shop",
    "office",
    "tourism",
    "religion",
    "denomination",
    "roof:direction",
    "roof:orientation",
  ],
  features = {};
for (const e of raw.elements) {
  const id = `${e.type}/${e.id}`;
  if (!ids.has(id)) continue;
  const tags = Object.fromEntries(
    keys.filter((k) => e.tags?.[k] !== undefined).map((k) => [k, e.tags[k]]),
  );
  if (Object.keys(tags).length) features[id] = tags;
}
const data = {
  metadata: {
    source: "OpenStreetMap contributors",
    license: "ODbL-1.0",
    sourceUrl: "https://www.openstreetmap.org/copyright",
    snapshot: base.metadata.retrievedAt,
    parentSha256: createHash("sha256").update(baseBytes).digest("hex"),
    notes:
      "Additional recorded appearance tags for existing building IDs. No geometry is added or moved.",
  },
  features,
};
fs.writeFileSync(
  new URL("../public/data/building-tags.json", import.meta.url),
  JSON.stringify(data),
);
console.log(
  `Saved source appearance tags for ${Object.keys(features).length} existing buildings.`,
);
