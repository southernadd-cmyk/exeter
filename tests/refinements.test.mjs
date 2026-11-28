import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { MovementClock } from "../src/motion.js";
import { RowingBoat } from "../src/boat.js";
import { World } from "../src/world.js";
import { lineDistanceSq } from "../src/geo.js";
import { landmarkParts, partGeometries } from "../src/landmarks.js";
import { attachPlaces, propGeometries } from "../src/details.js";
const read = (name) =>
  JSON.parse(
    fs.readFileSync(new URL(`../public/data/${name}.geojson`, import.meta.url)),
  );

const openWater = {
  blocked: () => false,
  move: (position, dx, dz) => ({
    position: [position[0] + dx, position[1] + dz],
    hitX: false,
    hitZ: false,
  }),
};
test("rowing covers the same route at 30, 60 and 144 Hz, including a 90 ms frame", () => {
  const cover = (frames) => {
    const clock = new MovementClock(),
      boat = new RowingBoat(openWater, [0, 0]);
    for (const dt of frames)
      clock.advance(dt, (step) => boat.step({ x: 1, z: 0 }, step));
    return boat.position;
  };
  const expected = cover(Array(120).fill(1 / 60));
  for (const fps of [30, 60, 144])
    assert.ok(
      Math.hypot(
        ...cover(Array(fps * 2).fill(1 / fps)).map((v, i) => v - expected[i]),
      ) < 1e-8,
    );
  const stutter = cover([0.09, ...Array(114).fill(1 / 60), 0.01]);
  assert.ok(Math.hypot(...stutter.map((v, i) => v - expected[i])) < 1e-8);
});
test("the boat turns smoothly, coasts after release, and brakes with backwater", () => {
  const boat = new RowingBoat(openWater, [0, 0]);
  for (let i = 0; i < 120; i++) boat.step({ x: 0, z: -1 }, 1 / 60);
  assert.ok(boat.speed > 3);
  const speed = boat.speed,
    phase = boat.phase,
    z = boat.position[1];
  for (let i = 0; i < 30; i++) boat.step({ x: 0, z: 0 }, 1 / 60);
  assert.ok(boat.speed > 0 && boat.speed < speed);
  assert.ok(boat.position[1] < z);
  assert.equal(boat.phase, phase);
  for (let i = 0; i < 60; i++) boat.step({ x: 0, z: 0 }, 1 / 60, false, true);
  assert.ok(boat.speed < 0.05);
  boat.step({ x: 1, z: 0 }, 1 / 60);
  assert.ok(boat.heading > 0 && boat.heading < Math.PI / 2);
  boat.halt();
  assert.equal(boat.speed, 0);
});
test("Cathedral roof parts retain their mapped heights and produce finite, upward roof faces", () => {
  const parts = landmarkParts(read("landmarks")).get("way/28230540");
  assert.ok(parts.length >= 37);
  assert.equal(parts.filter((p) => Number(p.tags.height) === 38).length, 2);
  assert.equal(parts.filter((p) => Number(p.tags.height) === 43).length, 8);
  for (const part of parts) {
    const geometries = partGeometries(part),
      height = Number(part.tags.height),
      min = Number(part.tags.min_height) || 0;
    let top = -Infinity;
    for (const { geometry, roof } of geometries) {
      for (const key of ["position", "normal", "uv"])
        assert.ok(
          [...geometry.getAttribute(key).array].every(Number.isFinite),
          `${part.id}/${key}`,
        );
      const pos = geometry.getAttribute("position");
      for (let i = 0; i < pos.count; i++) {
        assert.ok(
          pos.getY(i) >= min - 0.001 && pos.getY(i) <= height + 0.001,
          part.id,
        );
        top = Math.max(top, pos.getY(i));
      }
      if (roof) {
        const normal = geometry.getAttribute("normal");
        for (let i = 0; i < normal.count; i++)
          assert.ok(normal.getY(i) > 0, `Inverted roof: ${part.id}`);
      }
      geometry.dispose();
    }
    assert.ok(Math.abs(top - height) < 0.01, `Roof ridge missing: ${part.id}`);
  }
});
const world = new World(read("exeter"));
attachPlaces(world, read("places"));
test("the new start is on a mapped Hele Road pavement outside the college", () => {
  const start = world.places[0];
  assert.equal(start.name, "Exeter College");
  assert.equal(world.blocked(...start.position, 0.6), false);
  assert.equal(world.streetAt(...start.position), "Hele Road");
  assert.ok(
    world.roads.some(
      (r) =>
        r.tags.highway === "footway" &&
        lineDistanceSq(...start.position, r.points) < 1e-6,
    ),
  );
  const building = world.features.find((f) => f.tags.name === "Hele Building");
  assert.ok(
    Math.sqrt(lineDistanceSq(...start.position, building.points[0])) < 30,
  );
});
test("named education and nightlife locations are present; statues are solid and park entrances stay clear", () => {
  for (const name of [
    "Hele Building",
    "Tower Building",
    "The Forum",
    "Timepiece",
    "The Old Firehouse",
  ])
    assert.ok(
      world.locations.some((p) => p.name === name),
      name,
    );
  for (const f of world.features.filter((f) => f.kind === "statue")) {
    assert.equal(world.blocked(...f.points), true, f.tags.name);
    for (const { geometry } of propGeometries(f)) {
      for (const k of ["position", "normal", "uv"])
        assert.ok([...geometry.getAttribute(k).array].every(Number.isFinite));
      geometry.dispose();
    }
  }
  for (const id of ["node/34920973", "node/34920980"]) {
    const gate = world.features.find((f) => f.osmId === id);
    assert.equal(world.blocked(...gate.points), false, id);
  }
});
