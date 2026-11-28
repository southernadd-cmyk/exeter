import { test } from "node:test";
import assert from "node:assert/strict";
import { Climate, DAY_SECONDS } from "../src/climate.js";
import { buildingGeometries } from "../src/buildings.js";
import { roofProfile } from "../src/landmarks.js";
import { pointInPolygon } from "../src/geo.js";

test("game time wraps through a day, fixed scenes hold, and pausing freezes weather", () => {
  const climate = new Climate();
  climate.update(DAY_SECONDS);
  assert.equal(climate.state.time, "13:00");
  climate.setTimeMode("dawn");
  assert.ok(climate.state.sunDirection[0] > 0, "Morning light comes from the east");
  climate.setTimeMode("sunset");
  assert.ok(climate.state.sunDirection[0] < 0, "Evening light comes from the west");
  climate.setTimeMode("night");
  assert.equal(climate.state.daylight, 0);
  climate.update(30);
  assert.equal(climate.state.time, "23:00");
  climate.setTimeMode("day");
  assert.equal(climate.state.daylight, 1);
  climate.setTimeMode("sunset");
  assert.ok(climate.state.golden > 0.8);
  climate.setTimeMode("cycle");
  climate.update(60);
  assert.equal(climate.state.time, "18:30");
  const paused = climate.state;
  climate.update(0);
  assert.deepEqual(climate.state, paused);
});

test("automatic weather blends into rain and manual clear removes it", () => {
  const climate = new Climate();
  climate.update(149);
  assert.equal(climate.state.rain, 0);
  climate.update(1);
  assert.equal(climate.state.label, "Rain");
  assert.ok(climate.state.rain > 0 && climate.state.rain < 0.1);
  climate.update(60);
  assert.ok(climate.state.rain > 0.54 && climate.state.rain <= 0.55);
  climate.setWeatherMode("clear");
  assert.equal(climate.state.rain, 0);
  climate.update(300);
  assert.equal(climate.state.label, "Clear");
  climate.setWeatherMode("storm");
  assert.equal(climate.state.rain, 1);
  for (let i = 0; i < 200; i++) {
    const state = climate.update(10);
    for (const key of ["rain", "cloud", "wind", "mist", "daylight"])
      assert.ok(state[key] >= 0 && state[key] <= 1, key);
  }
});

const boundary = [
  [0, 0],
  [24, 0],
  [24, 10],
  [14, 10],
  [14, 22],
  [0, 22],
  [0, 0],
];
const courtyard = [
  [3, 3],
  [3, 7],
  [7, 7],
  [7, 3],
  [3, 3],
];
test("all roof shapes cover a concave footprint exactly and leave the courtyard open", () => {
  for (const shape of ["flat", "gabled", "hipped", "pyramidal", "skillion"]) {
    const feature = {
      id: "way/1",
      tags: {
        height: "12",
        "roof:height": "3",
        "roof:shape": shape,
        "roof:direction": "135",
      },
      points: [boundary, courtyard],
    };
    const generated = buildingGeometries(feature);
    const roof = generated.parts[1].geometry;
    const positions = roof.getAttribute("position"),
      normals = roof.getAttribute("normal");
    let area = 0;
    for (let i = 0; i < positions.count; i += 3) {
      const points = [0, 1, 2].map((n) => [
        positions.getX(i + n),
        positions.getZ(i + n),
      ]);
      area +=
        Math.abs(
          (points[1][0] - points[0][0]) * (points[2][1] - points[0][1]) -
            (points[2][0] - points[0][0]) * (points[1][1] - points[0][1]),
        ) / 2;
      const centre = [0, 1].map(
        (n) => points.reduce((sum, p) => sum + p[n], 0) / 3,
      );
      assert.equal(
        pointInPolygon(...centre, [boundary, courtyard]),
        true,
        shape,
      );
    }
    assert.ok(
      Math.abs(area - (24 * 10 + 14 * 12 - 16)) < 0.001,
      `${shape}: ${area}`,
    );
    for (const { geometry } of generated.parts) {
      for (const key of ["position", "normal", "uv"])
        assert.ok(
          [...geometry.getAttribute(key).array].every(Number.isFinite),
          shape,
        );
      geometry.dispose();
    }
    for (let i = 0; i < normals.count; i++)
      assert.ok(normals.getY(i) > 0, shape);
  }
});

test("compass and numeric roof directions slope down towards the mapped bearing", () => {
  for (const [value, dx, dz] of [
    ["N", 0, -1],
    ["90", 1, 0],
    ["S", 0, 1],
    ["W", -1, 0],
    ["NW", -1, -1],
  ]) {
    const profile = roofProfile({
      points: [boundary],
      tags: {
        height: "12",
        "roof:shape": "skillion",
        "roof:height": "3",
        "roof:direction": value,
      },
    });
    assert.ok(
      profile.heightAt([10 + dx, 8 + dz]) < profile.heightAt([10 - dx, 8 - dz]),
      value,
    );
  }
});
