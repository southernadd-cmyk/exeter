import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { gunzipSync } from "node:zlib";
import { World } from "../src/world.js";
import { Terrain } from "../src/terrain.js";
import { applyElevation, surfaceHeight, isBridge } from "../src/elevation.js";
import { Network, canDrive, canWalk } from "../src/game/network.js";
import { project } from "../src/geo.js";

const read = (p) => fs.readFileSync(new URL(p, import.meta.url));
const world = new World(JSON.parse(read("../public/data/exeter.geojson")));
const roadTags = JSON.parse(read("../public/data/road-tags.json")).features;
for (const f of world.features)
  if ((f.kind === "road" || f.kind === "rail") && roadTags[f.osmId]) Object.assign(f.tags, roadTags[f.osmId]);
const bytes = gunzipSync(read("../public/data/terrain.bin.gz"));
const terrain = new Terrain(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
applyElevation(world, terrain, JSON.parse(read("../public/data/elevation.json")));

test("terrain follows Exeter's real hills: the river is low, the city ridge high", () => {
  const river = project([-3.5313, 50.7183]); // the Exe at the Quay
  const ridge = project([-3.5297, 50.7225]); // Cathedral Close
  const stokeHill = project([-3.5235, 50.7375]); // north towards Stoke Hill
  assert.ok(terrain.heightAt(...river) < 10, "river below 10 m");
  assert.ok(terrain.heightAt(...ridge) > 30, "cathedral above 30 m");
  assert.ok(terrain.heightAt(...stokeHill) > terrain.heightAt(...ridge), "Stoke Hill rises above the centre");
});

test("most buildings carry LIDAR-measured heights; walls start at the lowest ground", () => {
  const buildings = world.features.filter((f) => f.kind === "building");
  assert.ok(world.surveyedBuildings / buildings.length > 0.95);
  for (const f of buildings.slice(0, 500)) {
    for (const [x, z] of f.points[0]) assert.ok(f.base <= terrain.heightAt(x, z) + 0.5);
    assert.ok(f.top > f.base + 2);
  }
});

test("bridge decks stay above the ground they cross", () => {
  assert.ok(world.bridges.length > 50);
  for (const f of world.bridges) {
    assert.ok(isBridge(f.tags));
    f.points.forEach(([x, z], i) => assert.ok(f.heights[i] >= terrain.heightAt(x, z) - 0.01));
  }
  const deck = world.bridges.find((f) => f.kind === "road" && f.heights.some((h, i) => h - terrain.heightAt(...f.points[i]) > 3));
  assert.ok(deck, "at least one road bridge clears a valley");
  const [x, z] = deck.points[Math.floor(deck.points.length / 2)];
  const top = deck.heights[Math.floor(deck.points.length / 2)];
  assert.ok(Math.abs(surfaceHeight(world, x, z, top) - top) < 1, "a car on the deck stays on it");
  assert.ok(surfaceHeight(world, x, z, terrain.heightAt(x, z)) < top - 2, "a car below passes underneath");
});

test("traffic graph respects one-way streets and is mostly connected", () => {
  const net = new Network(world.roads.filter((f) => canDrive(f.tags)));
  const oneway = net.edges.find((e) => e.tags.oneway === "yes");
  assert.ok(oneway && !oneway.twin, "one-way edge has no reverse");
  const twoWay = net.edges.find((e) => !e.oneway);
  assert.ok(twoWay.twin && twoWay.twin.twin === twoWay);
  const start = net.edges.find((e) => e.tags.highway === "primary").from;
  const seen = new Set([start]),
    stack = [start];
  while (stack.length) for (const e of stack.pop().out) if (!seen.has(e.to)) seen.add(e.to), stack.push(e.to);
  assert.ok(seen.size / net.nodes.size > 0.8, `${seen.size}/${net.nodes.size} reachable`);
  const walk = new Network(world.roads.filter((f) => canWalk(f.tags)), { oneways: false });
  assert.ok(walk.edges.length > net.edges.length);
});
