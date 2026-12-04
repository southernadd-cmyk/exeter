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

test("junction controls attach to the traffic graph and lights alternate", async () => {
  const { Junctions } = await import("../src/game/junctions.js");
  const drive = new Network(world.roads.filter((f) => canDrive(f.tags)));
  const data = JSON.parse(read("../public/data/junctions.json"));
  const j = new Junctions({ drive }, data);
  const kinds = {};
  for (const s of j.stops) kinds[s.kind] = (kinds[s.kind] || 0) + 1;
  assert.ok(kinds.signal > 150 && kinds.zebra > 40 && kinds.give > 10 && kinds.rail > 0, JSON.stringify(kinds));
  // Directional signals only stop traffic travelling the tagged way.
  for (const s of j.stops) {
    const dir = s.node.tags["traffic_signals:direction"];
    if (dir === "forward") assert.ok(s.edge.forward);
    if (dir === "backward") assert.ok(!s.edge.forward);
    assert.ok(s.s >= 0 && s.s <= s.edge.length);
  }
  // At a two-phase junction the crossing approaches are never green together.
  const c = j.controllers.find((c) => c.phases.size === 2 && c.cycle.length === 6);
  const a = c.stops.find((s) => s.phase === 0),
    b = c.stops.find((s) => s.phase === 1);
  let sawGreen = [false, false];
  for (let t = 0; t < 60; t += 0.5) {
    j.update(0.5);
    const la = j.light(a),
      lb = j.light(b);
    assert.ok(!(la !== "red" && lb !== "red"), `both open at ${t}s`);
    if (la === "green") sawGreen[0] = true;
    if (lb === "green") sawGreen[1] = true;
  }
  assert.deepEqual(sawGreen, [true, true]);
});

test("buses run only on mapped bus routes, which form connected corridors", async () => {
  const { VEHICLE_TYPES, vehicleGeometry, paintFor } = await import("../src/game/models.js");
  for (const type of Object.keys(VEHICLE_TYPES)) {
    const g = vehicleGeometry(type, paintFor(type));
    assert.ok(g.attributes.position.count > 0, type);
  }
  const drive = new Network(world.features.filter((f) => f.kind === "road" && canDrive(f.tags)), { oneways: true });
  const busEdges = drive.edges.filter((e) => e.tags.bus_routes);
  assert.ok(busEdges.length > 300, `bus route edges: ${busEdges.length}`);
  // Most bus-route edges lead on to another edge of the same route.
  let continues = 0;
  for (const e of busEdges) {
    const refs = e.tags.bus_routes.split(";");
    if (e.to.out.some((n) => n !== e.twin && refs.some((r) => (n.tags.bus_routes || "").split(";").includes(r)))) continues++;
  }
  assert.ok(continues / busEdges.length > 0.85, `continuing: ${continues}/${busEdges.length}`);
  // Each route direction carries on along an edge of the same direction.
  const rels = (e) =>
    (e.tags.bus_rels || "").split(";").filter((r) => r && r.endsWith(e.forward ? "+" : "-")).map((r) => parseInt(r, 10));
  const directed = drive.edges.filter((e) => rels(e).length);
  let follows = 0;
  for (const e of directed)
    if (e.to.out.some((n) => n !== e.twin && rels(n).some((r) => rels(e).includes(r)))) follows++;
  assert.ok(directed.length > 300, `directed bus edges: ${directed.length}`);
  assert.ok(follows / directed.length > 0.8, `route directions continuing: ${follows}/${directed.length}`);
  const routes = JSON.parse(read("../public/data/road-tags.json")).busRoutes;
  assert.ok(routes.some((r) => r.ref === "4A" && r.to === "Exeter Airport"));
  assert.ok(!routes.some((r) => r.ref === "UK045"), "long-distance coaches are not city buses");
});
