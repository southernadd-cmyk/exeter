import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { World } from "../src/world.js";
import { attachPlaces } from "../src/details.js";
import { FloodNavigation, FLOOD_DEPTH, buildingHeight } from "../src/flood.js";
import { pointInPolygon } from "../src/geo.js";

const read = (name) =>
  JSON.parse(
    fs.readFileSync(new URL(`../public/data/${name}.geojson`, import.meta.url)),
  );
const world = new World(read("exeter"));
attachPlaces(world, read("places"));
const navigation = new FloodNavigation(world);

test("the boat crosses mapped water and submerged fences", () => {
  let river = false,
    fence = false;
  for (const f of world.features) {
    if (!river && f.kind === "water") {
      const b = f.bounds;
      for (let x = b[0] + 8; x < b[2] && !river; x += 12)
        for (let z = b[1] + 8; z < b[3] && !river; z += 12) {
          if (
            pointInPolygon(x, z, f.points) &&
            world.blocked(x, z) &&
            !navigation.blocked(x, z)
          ) {
            assert.equal(navigation.blocked(x, z), false);
            river = true;
          }
        }
    }
    if (
      !fence &&
      f.kind === "barrier" &&
      !(Number.parseFloat(f.tags.height) > FLOOD_DEPTH - 0.28)
    )
      for (let i = 1; i < f.points.length && !fence; i++) {
        const a = f.points[i - 1],
          b = f.points[i],
          length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (length < 8) continue;
        const p = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
          n = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length],
          heading = Math.atan2(n[0], -n[1]);
        const start = p.map((v, j) => v - n[j] * 4),
          end = p.map((v, j) => v + n[j] * 4);
        if (
          !world.blocked(...p) ||
          navigation.blocked(...start, heading) ||
          navigation.blocked(...end, heading)
        )
          continue;
        const result = navigation.move(start, n[0] * 8, n[1] * 8, heading);
        if (
          Math.hypot(result.position[0] - end[0], result.position[1] - end[1]) <
          0.001
        )
          fence = true;
      }
    if (river && fence) break;
  }
  assert.ok(river, "No mapped open-water route was checked.");
  assert.ok(fence, "No submerged mapped fence was crossed.");
});

test("the whole hull stops at real buildings even during a long movement step", () => {
  let tested = false;
  for (const f of world.features.filter(
    (f) => f.kind === "building" && buildingHeight(f) > FLOOD_DEPTH,
  )) {
    const ring = f.points[0];
    for (let i = 1; i < ring.length && !tested; i++) {
      const a = ring[i - 1],
        b = ring[i],
        length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length < 10) continue;
      const p = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
        n = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
      for (const sign of [-1, 1]) {
        const direction = n.map((v) => v * sign),
          start = p.map((v, j) => v - direction[j] * 5),
          heading = Math.atan2(direction[0], -direction[1]);
        if (
          navigation.blocked(...start, heading) ||
          !navigation.blocked(...p, heading)
        )
          continue;
        const result = navigation.move(
          start,
          direction[0] * 10,
          direction[1] * 10,
          heading,
        );
        assert.ok(
          (result.position[0] - p[0]) * direction[0] +
            (result.position[1] - p[1]) * direction[1] <
            -1.2,
          f.osmId,
        );
        assert.equal(navigation.blocked(...result.position, heading), false);
        tested = true;
        break;
      }
    }
    if (tested) break;
  }
  assert.ok(tested, "No real building boundary was checked.");
});

test("all nine launch districts have room for the boat at a twelve-foot water depth", () => {
  assert.ok(Math.abs(FLOOD_DEPTH - 3.6576) < 1e-10);
  for (const place of world.places) {
    const p = navigation.findSpawn(place.position);
    assert.equal(navigation.blocked(...p), false, place.name);
    assert.ok(
      Math.hypot(p[0] - place.position[0], p[1] - place.position[1]) < 25,
      place.name,
    );
  }
});
