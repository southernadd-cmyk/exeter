import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { gunzipSync } from "node:zlib";
import { World } from "../src/world.js";
import { mergeRoadTags, edgeLanes, turnLanes, turnKind } from "../src/lanes.js";
import { isWall, wallProfile } from "../src/walls.js";
import { buildPlatforms, stationStops, nearestRail, PLATFORM_HEIGHT, platformTriangleHeight, stationStairAt } from "../src/platforms.js";
import { Terrain } from "../src/terrain.js";
import { clearanceContains, subtractRailClearance, railSupportConflict } from "../src/railClearance.js";
import { NEW_NORTH_BRIDGE, masonryCell, newNorthMasonry, railCuttingPanels } from "../src/railMasonry.js";
import { roadDeckEdge, roadDeckHalfWidth } from "../src/elevation.js";
import { auditRailDeck, correctRailDecks } from "../src/railDecks.js";
import { fenceSections, railFenceContact, railTreeCrown, FENCE_HALF, FENCE_HEIGHT } from "../src/railCorridor.js";
import { applyElevation, surfaceHeight, isBridge, carvePortalThroats } from "../src/elevation.js";
import { Network, canDrive, canWalk } from "../src/game/network.js";
import { project, pointInPolygon } from "../src/geo.js";
import { pushOut } from "../src/game/collide.js";

const read = (p) => fs.readFileSync(new URL(p, import.meta.url));
const mapData = JSON.parse(read("../public/data/exeter.geojson"));
mapData.features.push(...JSON.parse(read("../public/data/walls.geojson")).features);
const world = new World(mapData);
const roadTags = JSON.parse(read("../public/data/road-tags.json")).features;
mergeRoadTags(world, roadTags);
const bytes = gunzipSync(read("../public/data/terrain.bin.gz"));
const terrain = new Terrain(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
applyElevation(world, terrain, JSON.parse(read("../public/data/elevation.json")));
const platformData = JSON.parse(read("../public/data/platforms.geojson"));
buildPlatforms(world, platformData);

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

test("turn restrictions and bus-only streets shape where traffic can go", async () => {
  const { canBus } = await import("../src/game/network.js");
  const { restrictions } = JSON.parse(read("../public/data/restrictions.json"));
  const drive = new Network(world.features.filter((f) => f.kind === "road" && canBus(f.tags)), { buses: true });
  const used = drive.addRestrictions(restrictions, project);
  assert.ok(used / restrictions.length > 0.85, `restrictions at graph nodes: ${used}/${restrictions.length}`);
  // Every "no_" turn is refused for a car, every "only_" turn leaves just one way on.
  let checked = 0;
  for (const rules of drive.turns.values())
    for (const r of rules) {
      const into = drive.edges.filter((e) => e.feature.osmId === r.from && drive.turns.get(e.to.id)?.includes(r));
      for (const e of into) {
        const allowed = e.to.out.filter((n) => n !== e.twin && drive.allowed(e, n));
        if (r.type.startsWith("no_")) assert.ok(!allowed.some((n) => n.feature.osmId === r.to), r.id);
        else assert.ok(allowed.every((n) => n.feature.osmId === r.to), r.id);
        checked++;
      }
    }
  assert.ok(checked > 40, `checked ${checked}`);
  // High Street is bus-only: in the graph, but closed to cars.
  const high = drive.edges.filter((e) => e.tags.name === "High Street" && e.busOnly);
  assert.ok(high.length > 3);
  const into = drive.edges.find((e) => !e.busOnly && e.to.out.some((n) => high.includes(n)));
  const toHigh = into.to.out.find((n) => high.includes(n));
  assert.equal(drive.allowed(into, toHigh, false), false);
  assert.equal(drive.allowed(into, toHigh, true), true);
});

test("railway bridge decks are measured and tracks keep to railway gradients", () => {
  const rails = world.features.filter((f) => f.kind === "rail" && f.heights);
  const bridges = rails.filter((f) => f.tags.bridge && f.tags.bridge !== "no");
  assert.ok(bridges.length >= 10);
  assert.ok(bridges.every((f) => f.deckMeasured), "every rail bridge deck measured from LIDAR");
  // Around bridges, no step steeper than a railway can climb.
  const ends = bridges.flatMap((f) => f.points);
  const nearBridge = ([x, z]) => ends.some((q) => Math.hypot(q[0] - x, q[1] - z) < 30);
  let worst = 0;
  for (const f of rails)
    for (let i = 1; i < f.points.length; i++) {
      if (!nearBridge(f.points[i]) || !nearBridge(f.points[i - 1])) continue;
      const d = Math.hypot(f.points[i][0] - f.points[i - 1][0], f.points[i][1] - f.points[i - 1][1]);
      if (d > 2) worst = Math.max(worst, Math.abs(f.heights[i] - f.heights[i - 1]) / d);
    }
  assert.ok(worst <= 0.031, `steepest rail grade near bridges ${worst.toFixed(3)}`);
  // St Thomas viaduct: the deck stands well above the streets it crosses.
  const viaduct = world.features.find((f) => f.osmId === "way/37953076");
  const clear = viaduct.heights.map((h, i) => h - world.terrain.heightAt(...viaduct.points[i]));
  assert.ok(Math.max(...clear) > 4.5, `viaduct clearance ${Math.max(...clear).toFixed(1)} m`);
});

test("tunnel portals sit at track level, not on the hillside above", () => {
  const rails = world.features.filter((f) => f.kind === "rail" && f.heights);
  const tunnels = rails.filter((f) => f.tags.tunnel && f.tags.tunnel !== "no");
  const key = (p) => `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;
  for (const f of tunnels)
    for (const end of [0, f.points.length - 1])
      for (const g of rails) {
        if (g === f || (g.tags.tunnel && g.tags.tunnel !== "no")) continue;
        const i = g.points.findIndex((q) => key(q) === key(f.points[end]));
        if (i < 0) continue;
        // Steepness across the portal into the open track stays railway-like.
        const j = i === 0 ? Math.min(2, g.points.length - 1) : Math.max(0, i - 2);
        const d = Math.hypot(g.points[j][0] - g.points[i][0], g.points[j][1] - g.points[i][1]);
        const grade = Math.abs(g.heights[j] - f.heights[end]) / d;
        assert.ok(grade < 0.04, `${f.tags.name || f.osmId} portal grade ${grade.toFixed(3)}`);
      }
  const blackboy = tunnels.filter((f) => f.tags.name === "Blackboy Tunnel");
  assert.equal(blackboy.length, 2);
  for (const f of blackboy) assert.ok(Math.max(...f.heights) < 44, `Blackboy Tunnel tops out at ${Math.max(...f.heights).toFixed(1)} m`);
});

test("multi-lane roads give traffic their mapped lanes", () => {
  const net = new Network(world.roads.filter((f) => canDrive(f.tags)));
  const western = net.edges.filter((e) => e.tags.name === "Western Way" && e.tags.lanes === "4");
  assert.ok(western.length > 0, "Western Way dual two-lane section");
  for (const e of western) {
    const l = edgeLanes(e);
    assert.equal(l.n, 2);
    assert.equal(l.m, 2);
    assert.ok(e.width >= 13, `width ${e.width}`);
  }
  const bridges = net.edges.filter((e) => e.tags.name === "Exe Bridges" && e.tags.lanes === "4");
  assert.ok(bridges.length > 0 && bridges.every((e) => edgeLanes(e).n === 4 && edgeLanes(e).m === 0));
  // Topsham Road: two lanes one way, one the other.
  const topsham = net.edges.filter((e) => e.tags.name === "Topsham Road" && e.tags["lanes:forward"] === "2");
  assert.ok(topsham.some((e) => edgeLanes(e).n === 2) && topsham.some((e) => edgeLanes(e).n === 1));
});

test("mapped lane arrows give each lane its turns", () => {
  const net = new Network(world.roads.filter((f) => canDrive(f.tags)));
  const marked = net.edges.filter((e) => turnLanes(e));
  assert.ok(marked.length > 30, `edges with lane arrows: ${marked.length}`);
  // Exe Bridges: left | through | through | right.
  const exe = marked.find((e) => e.tags.name === "Exe Bridges" && e.tags["turn:lanes"] === "left|through|through|right");
  assert.ok(exe, "Exe Bridges arrows");
  assert.deepEqual(turnLanes(exe).map((s) => [...s].join(";")), ["left", "through", "through", "right"]);
  assert.equal(turnKind({ dx: 0, dz: -1 }, { dx: -1, dz: 0 }), "left", "north then west is a left turn");
  assert.equal(turnKind({ dx: 0, dz: -1 }, { dx: 1, dz: 0 }), "right");
});

test("walls stand at their LIDAR-measured heights; the city wall is a real wall", () => {
  const walls = world.features.filter(isWall);
  const city = walls.filter((f) => f.tags.barrier === "city_wall");
  assert.ok(city.length >= 15, `city wall pieces: ${city.length}`);
  assert.ok(city.every((f) => f.wallTops), "every city wall piece measured");
  assert.ok(walls.some((f) => f.tags.barrier === "retaining_wall"), "retaining walls added");
  const above = [];
  for (const f of city) for (const p of wallProfile(f, terrain).points) above.push(p.top - p.ground);
  above.sort((a, b) => a - b);
  const median = above[Math.floor(above.length / 2)];
  // Exeter's city wall: mostly 2-6 m above the ground beside it, more on the outer face.
  assert.ok(median > 2 && median < 6, `city wall median height ${median.toFixed(1)} m`);
  assert.ok(above.at(-1) < 14, `tallest ${above.at(-1).toFixed(1)} m`);
  const measured = walls.filter((f) => f.wallTops).length;
  // Garden walls under trees or against houses can't be read; they get a typical height.
  assert.ok(measured / walls.length > 0.55, `walls measured: ${measured}/${walls.length}`);
});

test("platforms stand 915 mm above the rail at the real stations", () => {
  const platforms = world.platforms;
  assert.ok(platforms.length >= 12, `platforms in the map: ${platforms.length}`);
  for (const p of platforms)
    p.ring.forEach(([x, z], k) => {
      const r = nearestRail(world, x, z, 20);
      if (r) assert.ok(Math.abs(p.tops[k] - r.y - PLATFORM_HEIGHT) < 0.01);
    });
  // Platform edges keep clear of the trains: nothing inside 1.4 m of a track.
  for (const p of platforms)
    for (const [x, z] of p.ring) assert.ok((nearestRail(world, x, z, 3)?.d ?? 9) > 1.35, `${p.id} corner too near a track`);
  const stops = stationStops(platformData, platforms).map((s) => s.name).sort();
  assert.deepEqual(stops, ["Exeter Central", "Exeter St Davids", "Exeter St Thomas", "St James' Park"]);
  const davids = ["way/33901823", "way/33901824", "way/33901825", "way/33901826", "way/33901827", "way/33901828"];
  assert.deepEqual(platforms.filter((p) => davids.includes(p.id)).map((p) => p.ref).sort(), ["1", "2", "3", "4", "5", "6"], "St Davids platforms 1-6");
});

test("trains and pedestrians carry on where one mapped way meets the next", () => {
  const rail = new Network(world.features.filter((f) => f.kind === "rail"), { oneways: false });
  const walk = new Network(world.roads.filter((f) => canWalk(f.tags)), { oneways: false });
  for (const [name, net] of [
    ["rail", rail],
    ["walk", walk],
  ]) {
    // At nodes joining exactly two ways, the way on must be taken, not a U-turn.
    const through = net.edges.filter((e) => e.to.out.filter((o) => o !== e.twin).length === 1);
    assert.ok(through.length > 50, `${name}: through nodes ${through.length}`);
    const turned = through.filter((e) => net.next(e, Math.random) === e.twin).length;
    assert.equal(turned, 0, `${name}: ${turned} edges turn back where the way continues`);
  }
  // A train from St Davids reaches St Thomas over the viaduct.
  const near = (e, [x, z], r) => e.points.some((p) => Math.hypot(p[0] - x, p[1] - z) < r);
  let e = rail.edges.find((x) => near(x, [-850, 342], 6) && near(x, [-745, 480], 6));
  assert.ok(e, "track towards the viaduct");
  let reached = false;
  for (let i = 0; i < 20 && !reached; i++) {
    e = rail.next(e, () => 0, 1);
    reached = near(e, [-650, 590], 60);
  }
  assert.ok(reached, "train runs on from the viaduct to St Thomas");
});

test("road bridge endpoints share a continuous ramp with connected roads, not roads underneath", async () => {
  const { gradeRoadApproaches } = await import("../src/elevation.js");
  const terrain = { heightAt: () => 0 };
  const feature = (points, heights, bridge = false) => ({ kind: "road", points, heights, width: 8, tags: bridge ? { bridge: "yes" } : {} });
  const a = feature([[-80,0],[0,0]], [0,0]);
  const b = feature([[0,0],[20,0]], [5,5], true);
  const c = feature([[20,0],[100,0]], [0,0]);
  const under = feature([[10,-20],[10,20]], [0,0]);
  gradeRoadApproaches([a,b,c,under], terrain);
  assert.equal(a.heights.at(-1), b.heights[0]);
  assert.equal(c.heights[0], b.heights.at(-1));
  assert.equal(a.heights[0], 0);
  assert.equal(c.heights.at(-1), 0);
  assert.equal(under.raisedApproach, undefined);
  const w = { terrain, bridgesNear: () => [a,b,c] };
  let y = 0;
  for (let x = -80; x <= 100; x += 0.5) {
    const h = surfaceHeight(w, x, 0, y);
    assert.ok(Math.abs(h - y) < 0.25, `height step at ${x}: ${y} -> ${h}`);
    y = h;
    if (x === 10) assert.equal(y, 5);
  }
  assert.equal(surfaceHeight(w, 10, 0, 0), 0);
});

test("walking collision resolves parked and moving vehicle bodies, including exact centre, but not other levels", async () => {
  const { pushOutVehicles } = await import("../src/game/collide.js");
  const car = { x: 0, z: 0, y: 0, heading: 0, spec: { width: 2, length: 4 } };
  assert.ok(Math.abs(pushOutVehicles([car], 0.8, 0, 0, 0.35).x - 1.35) < 1e-8);
  assert.ok(Math.abs(pushOutVehicles([car], 0, 0, 0, 0.35).x - 1.35) < 1e-8);
  assert.deepEqual(pushOutVehicles([car], 0, 0, 5, 0.35), { x: 0, z: 0 });
  car.heading = Math.PI / 2;
  assert.ok(Math.abs(pushOutVehicles([car], 1.9, 0, 0, 0.35).x - 2.35) < 1e-8);
});

test("mission routes follow street bends, partial edges and one-way restrictions", async () => {
  const { missionRoute } = await import("../src/game/navigation.js");
  const f = (points, tags={}) => ({points,width:6,tags:{highway:"residential",...tags},heights:points.map(()=>0)});
  const net = new Network([f([[0,0],[0,30],[30,30]],{oneway:"yes"}),f([[30,30],[60,30],[60,0]]),f([[60,0],[0,0]],{oneway:"yes"})]);
  const route = missionRoute(net,[0,0,10],[60,10]);
  assert.deepEqual(route,[[0,10],[0,30],[30,30],[60,30],[60,10]]);
  const reverse = missionRoute(net,[0,0,20],[0,10]);
  assert.ok(reverse.some(p=>p[0]===60));
  const disconnected = new Network([f([[0,0],[0,30]]),f([[200,0],[200,30]])]);
  assert.deepEqual(missionRoute(disconnected,[0,0,10],[200,10]),[]);
});

test("mission routing respects a forbidden turn", async () => {
  const { missionRoute } = await import("../src/game/navigation.js");
  const f = (id,points) => ({osmId:id,points,width:6,tags:{highway:"residential",oneway:"yes"},heights:points.map(()=>0)});
  const net = new Network([f("a",[[0,0],[10,0]]),f("b",[[10,0],[20,0]]),f("c",[[10,0],[10,20],[20,20],[20,0]]),f("d",[[20,0],[30,0]])]);
  net.turns=new Map([[net.edges[0].to.id,[{from:"a",to:"b",type:"no_straight_on",except:[]}]]]);
  const route=missionRoute(net,[5,0,0],[25,0]);
  assert.ok(route.some(p=>p[1]===20));
});

test("camera remains closer on foot and at speed", async () => {
  const { cameraHeight } = await import("../src/game/navigation.js");
  assert.equal(cameraHeight(false),34);
  assert.equal(cameraHeight(true,0),44);
  assert.ok(cameraHeight(true,20)>44);
  assert.equal(cameraHeight(true,100),92);
  assert.ok(cameraHeight(false,0,.5)>34);
});

test("day/night simulation wraps midnight, pauses at zero dt, and starts facing the car", async () => {
  const { advanceClock, daylight, clockLabel, headingTowards, DAY_SECONDS } = await import("../src/game/daylight.js");
  assert.equal(advanceClock(9,0),9);
  assert.ok(Math.abs(advanceClock(9,DAY_SECONDS)-9)<1e-8);
  assert.equal(clockLabel(24),"00:00");
  assert.equal(clockLabel(9.5),"09:30");
  assert.equal(daylight(12).day,1);
  assert.equal(daylight(0).night,1);
  assert.ok(daylight(6.5).day>0 && daylight(6.5).day<1);
  assert.ok(daylight(19).day>0 && daylight(19).day<1);
  for(const [x,z] of [[0,-3],[3,0],[-3,0],[0,3],[2,2]]){
    const h=headingTowards(0,0,x,z), l=Math.hypot(x,z);
    assert.ok(Math.abs(Math.sin(h)-x/l)<1e-8);
    assert.ok(Math.abs(-Math.cos(h)-z/l)<1e-8);
  }
});

test("map zoom keeps the cursor anchored and clamps zoom",async()=>{
  const {zoomAt}=await import("../src/game/citymap.js");
  const v={zoom:1,x:10,y:20};zoomAt(v,2,100,100);
  assert.deepEqual(v,{zoom:2,x:-80,y:-60});zoomAt(v,0.5,100,100);
  assert.deepEqual(v,{zoom:1,x:10,y:20});
  zoomAt(v,100,100,100);assert.equal(v.zoom,12);
});
test("mission contacts spawn at clear mapped meeting points and cannot assign jobs remotely",async()=>{
  const {contactPositions,nearContact}=await import("../src/game/contacts.js");
  const {Missions}=await import("../src/game/missions.js");
  const walk=new Network(world.roads.filter(f=>canWalk(f.tags)),{oneways:false});
  const contacts=contactPositions(world,walk);
  assert.equal(contacts.length,5);
  for(const c of contacts)assert.equal(world.blocked(...c.point,0.8),false);
  const c=contacts[0],player={position:[c.point[0],c.y,c.point[1]],vehicle:null};
  assert.equal(nearContact(contacts,player),c);
  player.vehicle={};assert.equal(nearContact(contacts,player),null);
  const game={player,effects:{marker(){}},events:{emit(){}}};const missions=new Missions(game);
  missions.contacts=contacts;missions.select(c);missions.update(1000);
  assert.equal(missions.target,null);assert.equal(missions.accept(),false);assert.equal(missions.brief(c),null);
  player.vehicle=null;player.position=[c.point[0]+100,c.y,c.point[1]];
  assert.equal(missions.brief(c),null);assert.deepEqual(missions.navigationTarget,c.point);
});

test("retro framebuffer keeps aspect ratio and never upscales small viewports",async()=>{
  const {retroSize,spriteSize,drawMotor}=await import("../src/game/retro.js");
  const {VEHICLE_TYPES}=await import("../src/game/models.js");
  assert.deepEqual(retroSize(1920,1080),{width:640,height:360});
  assert.deepEqual(retroSize(1080,1920),{width:270,height:480});
  assert.deepEqual(retroSize(320,200),{width:320,height:200});
  for(const [type,spec] of Object.entries(VEHICLE_TYPES)){
    const size=spriteSize(spec);let drawn=0;
    const ctx={clearRect(){},fillRect(x,y,w,h){assert.ok([x,y,w,h].every(Number.isInteger),type);assert.ok(w>=0&&h>=0,type);drawn++;}};
    assert.deepEqual(drawMotor(ctx,type,spec,0xc52d27),size);
    assert.ok(drawn>25,type);
    assert.ok(Math.abs(size.width/spec.width-12)<1,type);
  }
});

test("pedestrian sprite cycles reflect movement and reverse safely",async()=>{
  const {gaitFrame,gaitState,drawPed,PED_LOOKS,PED_FRAMES,PLAYER_LOOK,CONTACT_LOOKS}=await import("../src/game/pedSprites.js");
  assert.equal(gaitState(0,.02),"idle");assert.equal(gaitState(.04,.02),"walk");assert.equal(gaitState(.12,.02),"run");
  assert.equal(gaitFrame(123,"idle"),0);
  for(const [state,len,first] of [["walk",1.25,1],["run",2.15,5]]){
    assert.deepEqual(Array.from({length:4},(_,i)=>gaitFrame(len*(i+.1)/4,state)),[first,first+1,first+2,first+3]);
    assert.equal(gaitFrame(-len/8,state),first+3);
    assert.equal(gaitFrame(len,state),first);
  }
  for(const look of [...PED_LOOKS,PLAYER_LOOK,...Object.values(CONTACT_LOOKS)]){
    const poses=new Set();
    for(let frame=0;frame<PED_FRAMES;frame++){
      const pixels=new Array(16*20).fill("");
      const ctx={clearRect(){},fillRect(x,y,w,h){assert.ok([x,y,w,h].every(Number.isInteger));for(let j=Math.max(0,y);j<Math.min(20,y+h);j++)for(let i=Math.max(0,x);i<Math.min(16,x+w);i++)pixels[j*16+i]=this.fillStyle;}};
      assert.deepEqual(drawPed(ctx,look,frame),{width:16,height:20});
      assert.ok(pixels.filter(Boolean).length>60);
      poses.add(pixels.join("|"));
    }
    assert.ok(poses.size>=5,"distinct walking and running silhouettes");
  }
});

test("vehicle access uses right-hand drive, buses board left, approach avoids body",async()=>{
  const {accessPoint,approachPath,localPoint,bodyDistance,accessTimeline,doorInfo}=await import("../src/game/vehicleAccess.js");
  const {VEHICLE_TYPES}=await import("../src/game/models.js");
  for(const heading of [0,Math.PI/2,Math.PI,-Math.PI/2]){
    const v={type:"hatch",spec:VEHICLE_TYPES.hatch,x:10,z:20,heading};
    const p=accessPoint(v);assert.ok(localPoint(v,...p)[0]>v.spec.width/2);
    const left=[10-Math.cos(heading)*2,20-Math.sin(heading)*2];
    const path=approachPath(v,...left);assert.ok(path&&path.length>=3);
    let prev=left;
    for(const q of path){for(let i=0;i<=20;i++){const t=i/20;assert.ok(bodyDistance(v,prev[0]+(q[0]-prev[0])*t,prev[1]+(q[1]-prev[1])*t)>=.29);}prev=q;}
    assert.equal(approachPath(v,...left,()=>false),null);
  }
  assert.equal(doorInfo("bus",VEHICLE_TYPES.bus).side,-1);
  for(const kind of ["enter","jack","exit"]){
    assert.equal(accessTimeline(kind,0).door,0);assert.equal(accessTimeline(kind,3).door,0);
    assert.ok(accessTimeline(kind,.3).door>.9);assert.equal(accessTimeline(kind,3).done,true);
    assert.equal(accessTimeline(kind,3).slide,kind==="exit"?0:1);
  }
  assert.equal(accessTimeline("jack",.2).eject,false);assert.equal(accessTimeline("jack",.5).eject,true);
});

test("arcade handling keeps momentum during turns, with handbrake slip and mass-specific steering",async()=>{
  const {driveMotion}=await import("../src/game/driving.js");
  const {VEHICLE_TYPES}=await import("../src/game/models.js");
  const car=type=>({type,spec:VEHICLE_TYPES[type],health:100,heading:0,vx:0,vz:-18,yaw:0});
  const normal=car("hatch"),slide=car("hatch"),bus=car("bus");
  for(let i=0;i<25;i++){driveMotion(normal,{throttle:1,steer:1},.02);driveMotion(slide,{throttle:1,steer:1,handbrake:true},.02);driveMotion(bus,{throttle:1,steer:1},.02);}
  assert.ok(slide.slip>normal.slip);assert.ok(normal.heading>bus.heading);
  assert.ok(Math.abs(slide.heading-Math.atan2(slide.vx,-slide.vz))>.15);
  const still=car("hatch");still.vz=0;
  driveMotion(still,{steer:1,throttle:0},.02);assert.equal(still.heading,0);
});
test("vehicle contacts separate bodies, conserve planar momentum and impart off-centre yaw",async()=>{
  const {vehicleContact,resolveContact,wallImpulse}=await import("../src/game/driving.js");
  const spec={width:2,length:4,mass:1};
  const a={x:0,y:0,z:0,heading:0,vx:12,vz:0,yaw:0,spec,type:"hatch"};
  const b={x:1.7,y:0,z:1.1,heading:0,vx:0,vz:0,yaw:0,spec:{...spec,mass:3},type:"van"};
  const c=vehicleContact(a,b);assert.ok(c&&c.depth>0);
  assert.ok(resolveContact(a,b,c)>0);
  assert.ok(Math.abs(a.vx+3*b.vx-12)<1e-8);
  assert.ok(b.vx>0&&a.vx<12&&Math.abs(a.yaw)>0);
  assert.ok(vehicleContact(a,b).depth<c.depth);
  b.y=5;assert.equal(vehicleContact(a,b),null);
  const v={x:0,z:0,y:0,heading:0,vx:8,vz:0,yaw:0,spec,type:"hatch"};
  assert.ok(wallImpulse(v,-1,0,1,1)>0);assert.ok(Math.abs(v.yaw)>0&&v.vx<8);
});

test("GTA05 queued exits and recovery gaps respect height",async()=>{
  const {sameLevel,laneGap,exitBlocked}=await import("../src/game/trafficIntelligence.js");
  const edge={},spec={length:4,width:2},car={x:0,z:0,y:0,spec};
  const queued={x:2,z:0,y:0,spec,ai:{edge,s:2},speed:0};
  assert.equal(exitBlocked(car,edge,[queued]),true);
  assert.equal(laneGap(car,[queued],0,0,0),false);
  queued.y=6;
  assert.equal(sameLevel(car,queued),false);
  assert.equal(exitBlocked(car,edge,[queued]),false);
  assert.equal(laneGap(car,[queued],0,0,0),true);
});
test("GTA05 pedestrian crossing waits for road clearance and red time",async()=>{
  const {crossingAllowed}=await import("../src/game/trafficIntelligence.js");
  const stop={kind:"signal",controller:{left:12},node:{p:[0,0]},y:0,dx:1,dz:0,width:8};
  const j={light:()=>"red"};
  assert.equal(crossingAllowed(stop,j,6,[]),true);
  const moving={x:-8,z:0,y:0,vx:8,vz:0,spec:{length:4,width:2}};
  assert.equal(crossingAllowed(stop,j,6,[moving]),false);
  moving.y=6;
  assert.equal(crossingAllowed(stop,j,6,[moving]),true);
  stop.controller.left=4;
  assert.equal(crossingAllowed(stop,j,6,[]),false);
});

test("GTA06 arrests require sustained contact, low movement and the same level",async()=>{
  const {arrestPressure,canObserve,heatStep}=await import("../src/game/policeLogic.js");
  const unit={x:0,y:0,z:0,vx:0,vz:0,driver:"police"};
  const target={x:2,y:0,z:0,speed:0,inCar:false};
  assert.equal(arrestPressure(0,1,target,[unit]),1);
  assert.equal(arrestPressure(1,1,target,[unit]),2);
  assert.equal(arrestPressure(1,1,{...target,speed:7},[unit]),0);
  assert.equal(arrestPressure(1,1,{...target,y:8},[unit]),0);
  assert.equal(arrestPressure(1,1,target,[unit],()=>true),0);
  assert.equal(canObserve(unit,target),true);
  assert.equal(canObserve(unit,{...target,y:8}),false);
  assert.equal(canObserve(unit,target,()=>true),false);
  assert.equal(heatStep(3,5,1),3);
  assert.ok(heatStep(3,12,1)<3);
});
test("GTA06 roadblocks use forward clear roads, not another bridge level",async()=>{
  const {roadblockCandidate}=await import("../src/game/policeLogic.js");
  const pos={x:0,y:0,z:0,fx:1,fz:0};
  const q={x:145,y:0,z:0,dx:1,dz:0};
  assert.equal(roadblockCandidate(pos,q,7,[]),true);
  assert.equal(roadblockCandidate(pos,{...q,x:-145},7,[]),false);
  assert.equal(roadblockCandidate(pos,{...q,y:8},7,[]),false);
  assert.equal(roadblockCandidate(pos,q,3,[]),false);
  assert.equal(roadblockCandidate(pos,q,7,[q]),false);
});

test("GTA07 scripts contain distinct stages and an escape with no map target",async()=>{
 const {MISSION_SCRIPTS,stagesFor,stageStatus}=await import("../src/game/missionStages.js");
 const legs=[{target:[1,2],y:0},{target:[3,4],y:0},{target:[5,6],y:0}];
 assert.equal(Object.keys(MISSION_SCRIPTS).length,5);
 const stages=stagesFor(MISSION_SCRIPTS.len,legs);
 assert.equal(stages[1].target,null);
 assert.equal(stageStatus(stages[1],{}, {},{stars:2}),"Lose the police before proceeding");
 assert.equal(stageStatus(stages[1],{}, {},{stars:0}),"done");
 assert.equal(stagesFor(MISSION_SCRIPTS.ron,legs).length,3);
});
test("GTA07 mission completion pays once and requires original roadworthy car",async()=>{
 const {Missions}=await import("../src/game/missions.js");
 const c={point:[0,0],y:0};
 const player={position:[0,0,0],vehicle:null};
 let paid=0;
 const game={player,vehicles:[],police:{stars:0,heat:0,crime(){}},effects:{marker(){}},events:{emit(){}},addCash(n){paid+=n;}};
 const m=new Missions(game);m.contacts=[c];m.selected=c;
 m.offer={contact:c,time:60,reward:100,stages:[{kind:"inspect",label:"Collect",target:[10,0],y:0,radius:5},{kind:"deliverCar",label:"Deliver",target:[20,0],y:0,radius:5}]};
 assert.equal(m.accept(),true);
 player.position=[10,0,0];m.update(1);assert.equal(m.stageIndex,0);
 const v={health:100,maxHealth:100,vx:0,vz:0,type:"hatch"};
 game.vehicles.push(v);player.vehicle=v;m.update(1);assert.equal(m.stageIndex,1);assert.equal(paid,0);
 player.position=[20,0,0];player.vehicle={...v};m.update(1);assert.equal(paid,0);
 player.vehicle=v;m.update(1);assert.equal(paid,100);assert.equal(m.active,false);m.update(1);assert.equal(paid,100);
});

test("GTA08 melee is directional, single-target, and level-aware",async()=>{
 const {MELEE,meleeTarget}=await import("../src/game/melee.js");
 const actor={x:0,y:0,z:0,heading:0},front={x:0,y:0,z:-1},behind={x:0,y:0,z:1},above={x:0,y:5,z:-.5},far={x:0,y:0,z:-1.8};
 assert.equal(meleeTarget(actor,[behind,above,front],MELEE[0]),front);
 assert.equal(meleeTarget(actor,[far],MELEE[0]),null);
 assert.equal(meleeTarget(actor,[far],MELEE[1]),far);
 assert.equal(meleeTarget(actor,[front],MELEE[0],()=>true),null);
});
test("GTA08 weapon swings hit once and cannot be switched mid-swing",async()=>{
 const {MeleeState}=await import("../src/game/melee.js");
 const state=new MeleeState();let hits=0;
 state.update(.06,true,()=>hits++);assert.equal(state.cycle(1),false);
 for(let i=0;i<20;i++)state.update(.04,false,()=>hits++);
 assert.equal(hits,1);assert.equal(state.swing,null);
 assert.equal(state.cycle(1),true);assert.equal(state.weapon.id,"bat");
 state.update(.1,true,()=>hits++);state.cancel();state.update(.5,false,()=>hits++);
 assert.equal(hits,1);
});

test("GTA09 civilians have different retaliation thresholds and a bounded fight count",async()=>{
 const {temperament,retaliation,disengage,startFight,stopFight}=await import("../src/game/npcCombat.js");
 assert.equal(temperament(()=>.1),"timid");assert.equal(temperament(()=>.8),"defensive");assert.equal(temperament(()=>.99),"tough");
 const p={temperament:"defensive",health:80,x:0,y:0,z:0};
 assert.equal(retaliation(p,false,0),true);assert.equal(retaliation(p,true,0),false);
 assert.equal(retaliation(p,false,3),false);assert.equal(retaliation({...p,health:10},false,0),false);
 assert.equal(retaliation({...p,temperament:"tough"},true,0),true);
 const player={x:1,y:0,z:0,health:100};
 assert.equal(disengage(p,player),false);assert.equal(disengage(p,{...player,y:5}),true);
 assert.equal(disengage(p,{...player,vehicle:{}}),true);
 startFight(p);assert.equal(p.fight.life,14);stopFight(p);assert.equal(p.fight,null);assert.equal(p.panic,5);
});

test("GTA10 police exit only for nearby visible suspects on foot",async()=>{
 const {shouldExit,footArrest}=await import("../src/game/policeLogic.js");
 const car={x:0,y:0,z:0,vx:0,vz:0,driver:"police"};
 const target={x:5,y:0,z:0,speed:0,inCar:false};
 assert.equal(shouldExit(car,target,true),true);
 assert.equal(shouldExit(car,{...target,inCar:true},true),false);
 assert.equal(shouldExit(car,{...target,y:8},true),false);
 assert.equal(shouldExit({...car,vx:5},target,true),false);
 assert.equal(shouldExit(car,target,false),false);
 const officer={...car,onFoot:true,x:4};
 assert.equal(footArrest(0,1,target,[officer]),1);
 assert.equal(footArrest(0,1,target,[car]),0);
 assert.equal(footArrest(1,1,{...target,speed:7},[officer]),0);
 assert.equal(footArrest(1,1,target,[{...officer,knocked:2}]),0);
});

test("GTA11 inventory only cycles owned weapons and purchases cannot duplicate or overspend",async()=>{
 const {MeleeState}=await import("../src/game/melee.js");
 const {purchase,loadOwned}=await import("../src/game/equipment.js");
 const inv=new MeleeState([]);
 inv.cycle(1);assert.equal(inv.weapon.id,"fists");
 assert.equal(purchase(inv,149,"bat"),0);
 assert.equal(purchase(inv,150,"bat"),150);
 assert.equal(inv.weapon.id,"bat");assert.equal(purchase(inv,500,"bat"),0);
 inv.cycle(1);assert.equal(inv.weapon.id,"fists");
 assert.equal(purchase(inv,250,"crowbar"),250);
 assert.equal(loadOwned({getItem:()=>"{bad"}).length,0);
 assert.deepEqual([...new MeleeState(["bat","unknown"]).owned],["fists","bat"]);
});

test("ENG01 fixed simulation has equal elapsed time at 30, 60 and 144 Hz",async()=>{
 const {FrameClock}=await import("../src/game/frameClock.js");
 for(const hz of [30,60,144]){
   const c=new FrameClock();let time=0;
   for(let i=0;i<hz*3;i++)c.advance(1/hz,dt=>{time+=dt;});
   assert.equal(c.ticks,180);assert.ok(Math.abs(time-3)<1e-9);
 }
});
test("ENG01 catch-up is bounded and pause clears residual time",async()=>{
 const {FrameClock,FIXED_DT}=await import("../src/game/frameClock.js");
 const c=new FrameClock();assert.equal(c.advance(3,()=>{}).steps,6);
 assert.ok(c.dropped>2.8);
 c.advance(FIXED_DT/2,()=>{});c.reset();
 assert.equal(c.advance(FIXED_DT/2,()=>{}).steps,0);
 assert.equal(c.advance(.1,()=>false).steps,1);assert.equal(c.accumulator,0);
});
test("ENG01 key edges survive render-only frames, repeats and releases",async()=>{
 const {InputBuffer}=await import("../src/game/frameClock.js");
 const input=new InputBuffer();input.press("KeyF");input.press("KeyF");input.release("KeyF");
 assert.equal(input.held.has("KeyF"),false);assert.equal(input.consume("KeyF"),true);assert.equal(input.consume("KeyF"),false);
 input.press("Space");input.clear();assert.equal(input.held.size+input.pressed.size,0);
});
test("ENG01 render interpolation takes shortest turn and restores physics transforms",async()=>{
 const {RenderInterpolation,lerpAngle}=await import("../src/game/renderInterpolation.js");
 assert.ok(Math.abs(lerpAngle(3.1,-3.1,.5)-Math.PI)<.001);
 const vec=(x,y,z)=>({x,y,z,set(x,y,z){Object.assign(this,{x,y,z});}});
 const mesh={visible:true,position:vec(0,0,0),rotation:vec(0,3.1,0)};
 const i=new RenderInterpolation();i.capture([mesh]);
 mesh.position.set(2,0,0);mesh.rotation.set(0,-3.1,0);
 const restore=i.apply([mesh],.5);assert.equal(mesh.position.x,1);restore();
 assert.equal(mesh.position.x,2);assert.equal(mesh.rotation.y,-3.1);
});

test("ENG02 camera lead follows momentum but remains bounded in narrow viewports",async()=>{
 const {cameraStep,cameraLead}=await import("../src/game/cameraRig.js");
 assert.deepEqual(cameraLead(0,0),[0,0]);
 assert.equal(Math.hypot(...cameraLead(100,0)),10);
 let state=cameraStep(null,[0,0,0],0,{aspect:.5});
 for(let i=0;i<120;i++)state=cameraStep(state,[i*.5,0,0],1/60,{driving:true,speed:30,vx:30,vz:0,aspect:.5});
 assert.ok(Math.abs(state.x-59.5)<=state.height*.384*.5*.48+1e-8);
 const reset=cameraStep(state,[1000,5,2000],1/60);
 assert.equal(reset.x,1000);assert.equal(reset.z,2000);assert.equal(reset.height,34);
});
test("ENG02 occlusion corridor follows the actual camera ray and only hides overhead geometry",async()=>{
 const {occlusionDistance,occlusionRadius}=await import("../src/game/cameraRig.js");
 assert.equal(occlusionDistance([5,10,0],[0,0,0],[10,20,0]),0);
 assert.equal(occlusionDistance([8,10,0],[0,0,0],[10,20,0]),3);
 assert.equal(occlusionDistance([0,-1,0],[0,0,0],[10,20,0]),Infinity);
 assert.equal(occlusionRadius(10,0,20,4),2);
 assert.equal(occlusionRadius(0,0,20,4),0);
});

test("ENG03 locomotion has responsive acceleration, braking, and analog dead zone",async()=>{
 const {locomotion,WALK_SPEED,RUN_SPEED}=await import("../src/game/locomotion.js");
 let p={heading:0,moveSpeed:0};
 for(let i=0;i<12;i++)p=locomotion(p,{turn:0,move:1},1/60);
 assert.equal(p.moveSpeed,WALK_SPEED);
 for(let i=0;i<15;i++)p=locomotion(p,{turn:0,move:1,run:true},1/60);
 assert.equal(p.moveSpeed,RUN_SPEED);
 for(let i=0;i<10;i++)p=locomotion(p,{turn:0,move:0},1/60);
 assert.equal(p.moveSpeed,0);
 const dead=locomotion(p,{x:.03,z:.04},1/60);
 assert.equal(dead.moveSpeed,0);
 const turn=locomotion(p,{turn:1,move:0},1/60);
 assert.ok(turn.heading>0);assert.equal(turn.moveSpeed,0);
 const back=locomotion(p,{turn:0,move:-1,run:true},1/60);
 assert.ok(back.moveSpeed<0&&back.back);
});
test("ENG03 gait retains phase across walk/run and has separate turning poses",async()=>{
 const {advanceGait,playerGaitFrame,acceptedSpeed}=await import("../src/game/locomotion.js");
 let g=advanceGait({gait:"walk",phase:.25},.1,1/60);
 assert.equal(g.gait,"run");assert.ok(g.phase>.25&&g.phase<.31);
 assert.ok(playerGaitFrame(g)>=30&&playerGaitFrame(g)<38);
 g=advanceGait(g,0,1/60,{turning:true});assert.equal(g.gait,"turn");assert.ok(playerGaitFrame(g)>=38);
 g=advanceGait(g,0,1/60);assert.equal(playerGaitFrame(g),0);
 assert.equal(acceptedSpeed(7,0,1/60),0);
});

test("ENG04 vehicle classes differ in acceleration, turn rate, top speed and reversing",async()=>{
 const {driveMotion,handling}=await import("../src/game/driving.js");
 const {VEHICLE_TYPES}=await import("../src/game/models.js");
 const make=type=>({type,spec:VEHICLE_TYPES[type],health:100,maxHealth:100,heading:0,vx:0,vz:0,yaw:0});
 const hatch=make("hatch"),sport=make("sports"),bus=make("bus");
 for(let i=0;i<180;i++)for(const v of [hatch,sport,bus])driveMotion(v,{throttle:1},1/60);
 assert.ok(sport.speed>hatch.speed&&hatch.speed>bus.speed);
 assert.ok(handling(sport.spec,sport.type).top>handling(bus.spec,bus.type).top);
 const reverse=make("hatch");
 for(let i=0;i<600;i++)driveMotion(reverse,{throttle:-1},1/60);
 assert.ok(reverse.speed<0&&reverse.speed>=-7.50001);
});
test("ENG04 handbrake overrides acceleration, drift recovers, braking precedes reverse",async()=>{
 const {driveMotion}=await import("../src/game/driving.js");
 const {VEHICLE_TYPES}=await import("../src/game/models.js");
 const v={type:"hatch",spec:VEHICLE_TYPES.hatch,health:100,maxHealth:100,heading:0,vx:0,vz:-18,yaw:0};
 for(let i=0;i<30;i++)driveMotion(v,{throttle:1,steer:1,handbrake:true},1/60);
 const slip=v.slip;assert.ok(slip>2);assert.ok(Math.hypot(v.vx,v.vz)<18);
 for(let i=0;i<40;i++)driveMotion(v,{throttle:1,steer:0},1/60);
 assert.ok(v.slip<slip*.3);
 const b={...v,heading:0,vx:0,vz:-10,yaw:0};
 for(let i=0;i<20;i++)driveMotion(b,{throttle:-1},1/60);
 assert.ok(b.speed>0&&b.speed<10);
 for(let i=0;i<90;i++)driveMotion(b,{throttle:-1},1/60);
 assert.ok(b.speed<0);
});

test("ENG05 broad phase includes ordinary traffic, deduplicates long vehicles and respects levels",async()=>{
 const {candidatePairs,solveVehicles}=await import("../src/game/collisionSolver.js");
 const spec={width:2,length:4,mass:1};
 const a={x:11,y:0,z:0,heading:0,vx:8,vz:0,yaw:0,spec,type:"hatch",driver:"ai"};
 const b={...a,x:12.7,vx:0};
 const upper={...a,y:6};
 const distant={...a,x:100};
 assert.equal(candidatePairs([a,b,upper,distant]).length,3);
 let events=0;
 solveVehicles([a,b,upper,distant],{onImpact:()=>events++});
 assert.equal(events,1);assert.ok(b.vx>0);assert.equal(upper.x,11);
});
test("ENG05 damage scales with severity and vehicle mass",async()=>{
 const {impactDamage,wallDamage}=await import("../src/game/collisionSolver.js");
 assert.equal(impactDamage(3,2,1),0);
 assert.ok(impactDamage(15,6,1)>impactDamage(15,1,6));
 assert.ok(wallDamage(20)>wallDamage(8));
 assert.ok(wallDamage(100)<=85);
});

test("ENG06 lane progress follows real position and service brake never selects reverse",async()=>{
 const {laneProgress,trafficControls}=await import("../src/game/trafficMotion.js");
 const {driveMotion}=await import("../src/game/driving.js");
 const {VEHICLE_TYPES}=await import("../src/game/models.js");
 const edge={points:[[0,0],[0,-30]],cum:[0,30],length:30};
 const q=laneProgress(null,edge,-1.5,-12,1.5,10);
 assert.equal(q.s,12);assert.ok(q.distance<1e-8);
 const car={type:"hatch",spec:VEHICLE_TYPES.hatch,health:100,heading:0,x:0,z:0,vx:0,vz:-8,speed:8,yaw:0};
 for(let i=0;i<180;i++)driveMotion(car,trafficControls(car,{x:0,z:-10},0),1/60);
 assert.ok(car.speed>=0&&car.speed<.1);
});
test("ENG06 steering follows lane goals and stops for zero target",async()=>{
 const {trafficControls,stoppingSpeed,recoveryControls}=await import("../src/game/trafficMotion.js");
 const car={heading:0,x:0,z:0,speed:5,spec:{mass:1}};
 assert.ok(trafficControls(car,{x:5,z:-4},8).steer>0);
 assert.ok(trafficControls(car,{x:0,z:-4},0).serviceBrake>0);
 assert.equal(stoppingSpeed(-1),0);
 assert.ok(recoveryControls(car,{x:0,z:4},true).throttle<0);
});

test("ENG07 moving vehicles threaten only pedestrians in same-level predicted path",async()=>{
 const {vehicleThreat,fleeDirection}=await import("../src/game/pedestrianMotion.js");
 const car={x:0,y:0,z:0,vx:0,vz:-10,spec:{width:2,length:4}};
 const p={x:.5,y:0,z:-7,heading:0,side:1};
 const threat=vehicleThreat(p,car);assert.ok(threat);
 assert.deepEqual(fleeDirection(p,threat),[1,0]);
 assert.equal(vehicleThreat({...p,y:5},car),null);
 assert.equal(vehicleThreat({...p,z:8},car),null);
 assert.equal(vehicleThreat({...p,x:7},car),null);
});
test("ENG07 crowd steers around same-level neighbors and interpolates shortest turn",async()=>{
 const {crowdSteer,pedestrianRenderPose}=await import("../src/game/pedestrianMotion.js");
 const p={id:1,x:0,y:0,z:0,heading:0};
 const q={id:2,x:0,y:0,z:-.6};
 const [x,z]=crowdSteer(p,{x:0,z:-5},[p,q],1.5);
 assert.ok(Math.abs(x)>.1&&z<0);
 assert.deepEqual(crowdSteer(p,{x:0,z:-5},[{...q,y:5}],1.5),[0,-1.5]);
 const pose=pedestrianRenderPose({...p,x:2,heading:-3.1,previous:{x:0,y:0,z:0,heading:3.1}},.5);
 assert.equal(pose.x,1);assert.ok(Math.abs(Math.abs(pose.heading)-Math.PI)<1e-8);
});

test("ENG08 access animation sequences preserve occupant ordering",async()=>{
 const {accessTimeline,victimPose,doorInfo,doorPose,shortestTurn,ACCESS_POSES}=await import("../src/game/vehicleAccess.js");
 const {VEHICLE_TYPES}=await import("../src/game/models.js");
 const v={type:"hatch",spec:VEHICLE_TYPES.hatch,x:0,z:0,heading:0};
 assert.equal(accessTimeline("jack",.2).victimProgress,0);
 assert.ok(accessTimeline("jack",.5).victimProgress>0);
 assert.equal(accessTimeline("jack",.7).slide,0);
 assert.equal(accessTimeline("jack",.7).victimProgress,1);
 assert.ok(accessTimeline("jack",.9).slide>0);
 assert.ok(victimPose(v,1)[0]>victimPose(v,0)[0]);
 assert.equal(accessTimeline("exit",0).slide,1);
 assert.equal(accessTimeline("exit",1).slide,0);
 assert.equal(accessTimeline("enter",.1).pose,ACCESS_POSES.reach);
 const bus=doorInfo("bus",VEHICLE_TYPES.bus);
 assert.equal(doorPose(bus,1).angle,0);assert.ok(doorPose(bus,1).slide>0);
 assert.ok(doorPose(doorInfo("hatch",v.spec),1).angle>0);
 assert.ok(shortestTurn(3.1,-3.1,.05)>3.1);
});

test("ENG09 melee poses and contact freeze do not repeat damage",async()=>{
 const {MeleeState,SWING_START,REACTION,reactionFrame,beginReaction}=await import("../src/game/melee.js");
 const state=new MeleeState();let hits=0;
 state.update(.02,true,()=>{hits++;return true;});
 assert.equal(state.frame,SWING_START);
 for(let i=0;i<90;i++)state.update(1/60,false,()=>{hits++;return true;});
 assert.equal(hits,1);assert.equal(state.frame,null);
 const actor={x:0,z:0,heading:0};
 beginReaction(actor,{x:0,z:1},{id:"bat"},.35);
 assert.equal(reactionFrame(actor),REACTION.flinch);
 assert.equal(reactionFrame({knocked:7,knockedInitial:7}),REACTION.fall);
 assert.equal(reactionFrame({knocked:.1,knockedInitial:7}),REACTION.rise);
});

test("ENG10 search goals depend on last sighting, never hidden position, and use same level",async()=>{
 const {searchGoals,policeGoal,advanceLine,footArrest}=await import("../src/game/policeLogic.js");
 const last={x:0,y:0,z:0},edge={length:40};
 const net={near:()=>[edge],at:(_,s)=>({x:s,y:0,z:0})};
 const goals=searchGoals(net,last,[{},{}]);
 assert.equal(goals[0],last);assert.ok(goals[1].x>12);
 assert.equal(policeGoal({searchGoal:goals[1]},last,false),goals[1]);
 assert.equal(policeGoal({searchGoal:goals[1]},last,true),last);
 const q=advanceLine([[0,0],[0,-20],[20,-20]],0,-10,0,5);
 assert.equal(q.x,0);assert.equal(q.z,-15);
 assert.equal(footArrest(1,.1,{access:true},[]),.7);
});

test("ENG11 lighting keeps streets readable and lamps only active after dark",async()=>{
 const {daylight,cityLighting}=await import("../src/game/daylight.js");
 const day=cityLighting(daylight(12)),night=cityLighting(daylight(0));
 assert.equal(day.street,0);assert.equal(day.windows,0);
 assert.ok(night.street>0&&night.windows>0&&night.hemi>0.5);
 assert.ok(day.sun>night.sun);
});

test("ENG12 audio is distance limited, distinct by vehicle and responds to motion",async()=>{
 const {audioDistance,motorSound,tyreLevel,sirenPitch,audibleVehicles}=await import("../src/game/cityAudio.js");
 const pos={x:0,y:0,z:0};
 assert.equal(audioDistance(pos,pos),1);
 assert.equal(audioDistance({x:100,y:0,z:0},pos),0);
 assert.ok(audioDistance({x:0,y:8,z:0},pos)<1);
 const car={...pos,type:"sports",spec:{mass:1},driver:"player",vx:0,vz:0};
 const bus={...car,type:"bus",spec:{mass:6}};
 assert.ok(motorSound(car).pitch>motorSound(bus).pitch);
 assert.ok(motorSound({...car,vz:15,audioThrottle:1}).pitch>motorSound(car).pitch);
 assert.equal(tyreLevel(car),0);assert.ok(tyreLevel({...car,vz:15,slip:4})>0);
 assert.ok(sirenPitch(.3)>sirenPitch(0));
 assert.equal(audibleVehicles([car,{...bus,wrecked:true}],pos,car).length,1);
});

test("ENG13 adaptive render quality uses hysteresis without modifying fixed simulation",async()=>{
 const {AdaptiveQuality,stickVector,inRenderBounds,renderBounds}=await import("../src/game/performance.js");
 const q=new AdaptiveQuality(false);
 for(let i=0;i<85;i++)q.sample(1/25);
 assert.ok(q.level>=1);
 q.setMode("high");for(let i=0;i<150;i++)q.sample(1/20);assert.equal(q.level,0);
 const a=stickVector(100,0,35);assert.equal(a.x,1);assert.equal(a.dx,35);
 assert.ok(inRenderBounds({x:0,z:0},renderBounds(0,0,40,1)));
 assert.equal(inRenderBounds({x:300,z:0},renderBounds(0,0,40,1)),false);
});

test("ENG14 approach from bonnet or boot, and dispatch after changing vehicles",async()=>{
 const {approachPath}=await import("../src/game/vehicleAccess.js");
 const {dispatchNeeded}=await import("../src/game/policeLogic.js");
 const v={type:"hatch",spec:{width:1.8,length:4.3,cabin:[1.3,.2]},x:0,z:0,heading:0};
 assert.ok(approachPath(v,0,-3));assert.ok(approachPath(v,0,3));
 assert.equal(dispatchNeeded([],Array(4).fill({}),3,false),false);
 assert.equal(dispatchNeeded([],Array(4).fill({}),3,true),true);
 assert.equal(dispatchNeeded([{},{}],Array(4).fill({}),3,true),false);
});

test("named railway tunnels have four grouped, aligned portals with continuous track",()=>{
  assert.equal(world.railPortals.length,4);
  for(const name of ["St David's Tunnel","Blackboy Tunnel"]){
    const portals=world.railPortals.filter(p=>p.name===name);
    assert.equal(portals.length,2);
    for(const p of portals){
      assert.equal(p.tracks.length,2);
      assert.ok(p.half>3&&p.half<6);
      assert.ok(Math.abs(Math.hypot(p.dx,p.dz)-1)<1e-6);
      assert.ok(terrain.heightAt(p.x,p.z)<=p.y+.6,"portal mouth must not be buried");
      for(const t of p.tracks){
        assert.ok(Math.abs(t.grade)<.1);
        assert.ok(terrain.heightAt(t.x,t.z)<=t.y+1,"track mouth must be clear");
      }
    }
  }
});
test("portal excavation is local and preserves terrain above the buried tunnel",()=>{
  const t={width:41,height:41,x0:-80,z0:-80,step:4,data:new Float32Array(41*41).fill(20)};
  const p={x:0,z:0,y:10,dx:1,dz:0,ux:0,uz:-1,half:4.5,depth:7};
  carvePortalThroats([p],t);
  const at=(x,z)=>t.data[((z+80)/4)*41+(x+80)/4];
  assert.ok(at(0,0)<10);
  assert.ok(at(-4,0)<10);
  assert.equal(at(-24,0),20);
  assert.equal(at(0,24),20);
  assert.equal(at(24,0),20);
});

test("Guildhall parking rows fit the actual building footprint and retain their floor",()=>{
  const building=world.features.find(f=>f.osmId==="way/522644781");
  const rows=world.carParkBayRows;
  assert.deepEqual(rows.map(r=>r.level),[1,2,3]);
  for(const f of rows){
    assert.ok(f.count>=3&&f.count<=12);
    const y=f.heights[0];
    assert.ok(!world.roads.includes(f),"parking bays must not become through traffic routes");
    for(const p of [...f.inner,...f.outer])assert.ok(pointInPolygon(...p,building.points));
    for(let i=0;i<f.count;i++){
      const t=(i+.5)/f.count;
      for(const u of [.15,.5,.8]){
        const p=f.inner[0].map((v,j)=>v+(f.inner[1][j]-v)*t+(f.outer[0][j]-v)*u);
        assert.ok(Math.abs(surfaceHeight(world,...p,y)-y)<.01,"bay floor height");
        const resolved=pushOut(world,p[0],p[1],.34,{y});
        assert.ok(Math.hypot(resolved.x-p[0],resolved.z-p[1])<.05,`level ${f.level}, bay ${i+1}, depth ${u}: ${resolved.hit?.osmId||resolved.hit?.kind||resolved.hit||"clear"}`);
      }
    }
    const x=(f.points[0][0]+f.points[1][0])/2,z=(f.points[0][1]+f.points[1][1])/2;
    const p=pushOut(world,x,z,.34,{y});
    assert.ok(Math.hypot(p.x-x,p.z-z)<.05,`level ${f.level} bay centre should not be blocked: ${p.hit?.osmId||p.hit?.kind||p.hit||"clear"}`);
  }
});
test("Guildhall mapped access routes hold the selected floor throughout each segment",()=>{
  for(const f of world.carParkRoads.filter(f=>!f.carParkBayRow)){
    for(let i=1;i<f.points.length;i++){
      const a=f.points[i-1],b=f.points[i],length=Math.hypot(b[0]-a[0],b[1]-a[1]);
      const n=Math.max(1,Math.ceil(length/1));
      for(let k=0;k<=n;k++){
        const t=k/n,x=a[0]+(b[0]-a[0])*t,z=a[1]+(b[1]-a[1])*t,y=f.heights[i-1]+(f.heights[i]-f.heights[i-1])*t;
        assert.ok(Math.abs(surfaceHeight(world,x,z,y)-y)<.05,f.osmId+" at "+i+"/"+k);
      }
    }
  }
});

test("RL02: mapped railway/building overlaps are classified rather than deleting buildings",()=>{
  const hits=world.railBuildingHits;
  assert.ok(hits.length>=8);
  assert.deepEqual(hits.filter(h=>h.type==="unexpected"),[]);
  assert.equal(hits.filter(h=>h.type==="station-overpass").length,2);
  assert.ok(hits.filter(h=>h.type==="rail-facility").length>=3);
  assert.ok(hits.filter(h=>h.type==="buried").length>=3);
  const station=world.features.find(f=>f.osmId==="way/28602910");
  assert.ok(station.railClearance.length>=2);
  for(const c of station.railClearance){
    assert.ok(clearanceContains(c,(c.a[0]+c.b[0])/2,(c.ha+c.hb)/2+2,(c.a[1]+c.b[1])/2));
  }
  assert.ok(!world.features.find(f=>f.osmId==="way/165996323").railClearance);
});
test("RL02: clearance cuts lower walls but preserves the upper facade and roof",()=>{
  const c={a:[0,0],b:[10,0],ha:0,hb:0,ux:1,uz:0,length:10,half:2.1,height:4.8};
  const wall=[[[5,0,-5],[5,0,5],[5,8,5]],[[5,0,-5],[5,8,5],[5,8,-5]]];
  const out=subtractRailClearance(wall,[c],0);
  assert.ok(out.length>0);
  for(const t of out){
    const m=t[0].map((_,i)=>(t[0][i]+t[1][i]+t[2][i])/3);
    assert.ok(!clearanceContains(c,...m),"no wall triangle inside the train envelope");
  }
  const roof=[[[0,8,-4],[10,8,-4],[10,8,4]]];
  assert.deepEqual(subtractRailClearance(roof,[c],0),roof);
});


test("RL03: road bridge supports avoid railway envelopes at the correct level",()=>{
  const rail={kind:"rail",points:[[0,0],[20,0]],heights:[2,4],tags:{}};
  // The full rail list must still be checked when the general map index is clipped.
  const w={railSupportRails:[rail],index:{query:()=>[]}};
  assert.ok(railSupportConflict(w,10,0,0,9));
  assert.ok(railSupportConflict(w,10,3,0,9));
  assert.ok(!railSupportConflict(w,10,4,0,9));
  assert.ok(!railSupportConflict(w,10,0,9,12));
  assert.ok(!railSupportConflict(w,10,0,-5,0));
  assert.ok(!railSupportConflict(w,30,0,0,9));
});
test("RL03: mapped exposed railway envelopes reject intersecting pier supports",()=>{
  const rails=world.features.filter(f=>f.kind==="rail"&&!f.polygon&&f.heights&&f.tags.tunnel!=="yes");
  assert.ok(rails.length>20);
  for(const f of rails){
    const a=f.points[0],b=f.points[1],h=(f.heights[0]+f.heights[1])/2;
    if(Math.hypot(b[0]-a[0],b[1]-a[1])<.01)continue;
    assert.ok(railSupportConflict(world,(a[0]+b[0])/2,(a[1]+b[1])/2,h-1,h+5),f.osmId);
  }
});


test("RL04: segmental masonry cells preserve the railway clearance",()=>{
  const rail={kind:"rail",points:[[-20,0],[20,0]],heights:[0,0],tags:{}};
  const w={railSupportRails:[rail]};
  const box=z=>[[-.3,z-.3],[.3,z-.3],[.3,z+.3],[-.3,z+.3]];
  const crown=masonryCell(w,box(0),9,-1);
  assert.ok(crown&&crown.bottom>5.5&&crown.arched);
  assert.equal(masonryCell(w,box(0),4.5,-1),null);
  const pier=masonryCell(w,box(8),9,-1);
  assert.equal(pier.bottom,-1);
  assert.ok(!pier.arched);
});
test("RL04: New North Road masonry follows the actual curved deck and leaves train clearance",()=>{
  const f=world.features.find(f=>f.osmId===NEW_NORTH_BRIDGE);
  assert.ok(f&&isBridge(f.tags));
  const half=roadDeckHalfWidth(f);
  const geometry=newNorthMasonry(world,f,roadDeckEdge(f.points,1,half),roadDeckEdge(f.points,-1,half),terrain);
  assert.ok(geometry.stone.length>0&&geometry.brick.length>0);
  for(const a of Object.values(geometry)){
    assert.equal(a.length%9,0);
    assert.ok(a.every(Number.isFinite));
    for(let i=0;i<a.length;i+=9){
      const x=(a[i]+a[i+3]+a[i+6])/3,y=(a[i+1]+a[i+4]+a[i+7])/3,z=(a[i+2]+a[i+5]+a[i+8])/3;
      assert.ok(!railSupportConflict(world,x,z,y,y,0),"masonry crosses the railway envelope");
    }
  }
  const panels=railCuttingPanels(world,terrain);
  for(const p of panels){
    assert.ok(p.top0>p.bottom0&&p.top1>p.bottom1);
    assert.ok(!railSupportConflict(world,(p.p[0]+p.q[0])/2,(p.p[1]+p.q[1])/2,Math.min(p.bottom0,p.bottom1),Math.max(p.top0,p.top1),(Math.hypot(p.q[0]-p.p[0],p.q[1]-p.p[1])/2+.32)/Math.SQRT2));
  }
});


test("RL05: deck correction covers the full skew crossing and preserves plan alignment",()=>{
  const road={osmId:"bridge",kind:"road",tags:{bridge:"yes"},width:6,points:[[-15,0],[0,0],[15,0]],heights:[5,5,5]};
  const rail={osmId:"rail",kind:"rail",tags:{},points:[[-8,-15],[8,15]],heights:[1,2]};
  const tunnel={...rail,osmId:"buried",tags:{tunnel:"yes"},heights:[50,50]};
  const ordinary={...road,osmId:"level",tags:{},heights:[0,0,0]};
  const points=JSON.stringify(road.points);
  const result=correctRailDecks([road,ordinary],[rail,tunnel],roadDeckHalfWidth,roadDeckEdge);
  assert.equal(result.length,1);
  assert.deepEqual(result[0].rails,["rail"]);
  assert.ok(result[0].minClearance<4.8&&result[0].after>=4.95-1e-6);
  assert.ok(result[0].maxLift>0);
  assert.equal(JSON.stringify(road.points),points);
  assert.deepEqual(ordinary.heights,[0,0,0]);
  assert.deepEqual(rail.heights,[1,2]);
  assert.equal(auditRailDeck(road,[tunnel],roadDeckHalfWidth,roadDeckEdge),null);
});
test("RL05: mapped road and footbridges maintain train clearance after approach grading",()=>{
  const reports=world.railDeckAudit;
  assert.ok(reports.length>=9);
  for(const report of reports){
    assert.ok(report.after>=4.95-1e-6,report.road+" clearance "+report.after);
    assert.ok(report.after+1e-6>=report.minClearance);
  }
  for(const id of ["way/26626694","way/29203797","way/32485833","way/40734532","way/50759509"]){
    assert.ok(reports.some(r=>r.road===id),id);
  }
  const footbridge=reports.find(r=>r.road==="way/32485833");
  assert.ok(footbridge.maxLift>0,"low footbridge receives a correction");
});


test("RL06: fences preserve parallel boundaries, open gate gaps and avoid rail bores",()=>{
  const rail={kind:"rail",tags:{},points:[[-20,0],[20,0]],heights:[0,0]};
  const w={bounds:[-25,-25,25,25],railSupportRails:[rail],gates:{query:()=>[{points:[0,2.3]}]}};
  const terrain={heightAt:()=>0};
  const f={points:[[-10,2.3],[10,2.3]]};
  f.railFenceSections=fenceSections(w,f,terrain);
  assert.ok(f.railFenceSections.length>60);
  assert.equal(railFenceContact(f,0,2.3,0,.34).point,null);
  assert.ok(railFenceContact(f,5,2.4,0,.34).point);
  assert.equal(railFenceContact(f,5,2.4,5,.34).point,null);
  const cross=fenceSections({...w,gates:{query:()=>[]}},{points:[[5,-5],[5,5]]},terrain);
  assert.ok(cross.length>0);
  assert.ok(cross.every(s=>!railSupportConflict(w,(s.a[0]+s.b[0])/2,(s.a[1]+s.b[1])/2,-.1,FENCE_HEIGHT,(Math.hypot(s.b[0]-s.a[0],s.b[1]-s.a[1])/2+FENCE_HALF)/Math.SQRT2)));
});
test("RL06: trim only crowns which reach the rail clearance envelope",()=>{
  const rail={kind:"rail",tags:{},points:[[-20,0],[20,0]],heights:[0,0]};
  const w={railSupportRails:[rail]};
  assert.ok(railTreeCrown(w,{points:[0,3.5],base:0},7,3,0)<2);
  assert.equal(railTreeCrown(w,{points:[0,20],base:0},7,3,0),3);
  assert.equal(railTreeCrown(w,{points:[0,3.5],base:20},7,3,0),3);
});
test("RL06: actual Exeter railway fences preserve safe mapped sections",()=>{
  assert.ok(world.railFences.length>=3);
  assert.ok(world.railFences.some(f=>f.osmId==="way/318348343"&&f.railFenceSections.length>0));
  for(const f of world.railFences)for(const s of f.railFenceSections){
    const radius=Math.hypot(s.b[0]-s.a[0],s.b[1]-s.a[1])/2+FENCE_HALF;
    assert.ok(!railSupportConflict(world,(s.a[0]+s.b[0])/2,(s.a[1]+s.b[1])/2,Math.min(s.ha,s.hb)-.1,Math.max(s.ha,s.hb)+FENCE_HEIGHT,radius/Math.SQRT2),f.osmId);
  }
});

test("RL08: real station platform meshes and stair treads expose consistent walking surfaces",()=>{
  let triangles=0;
  for(const p of world.platforms)for(const ids of p.triangles){
    const x=ids.reduce((s,i)=>s+p.ring[i][0]/3,0),z=ids.reduce((s,i)=>s+p.ring[i][1]/3,0);
    const y=ids.reduce((s,i)=>s+p.tops[i]/3,0);
    assert.ok(Number.isFinite(y));
    assert.ok(Math.abs(platformTriangleHeight(p,x,z)-y)<.001,p.id);
    triangles++;
  }
  assert.ok(triangles>20);
  assert.ok(world.stationStairs.length>0,"No actual station stair accepted");
  for(const s of world.stationStairs){
    const f=world.roads.find(f=>f.osmId===s.id);
    assert.ok(f&&!f.raisedApproach,s.id);
    assert.ok(s.treads.length>1);
    assert.ok(Math.abs(s.treads.at(-1).y-s.deck)<1e-6);
    for(const t of s.treads){
      const x=(t.a[0]+t.b[0])/2,z=(t.a[1]+t.b[1])/2;
      assert.ok(Math.abs(stationStairAt(world,x,z,t.y)-t.y)<.001,s.id);
      assert.ok(t.y-t.below<=.18+1e-8,s.id);
    }
  }
  console.log("RL08 mapped stairs:",world.stationStairs.map(s=>s.id).join(", "));
});

test("RL09: mapped canopies have rail-clear supports and collision at platform level",()=>{
  assert.ok(world.stationCanopies.length>=2,"No mapped station roofs were upgraded");
  for(const canopy of world.stationCanopies){
    assert.ok(canopy.top.length>0&&canopy.top.every(Number.isFinite));
    assert.ok(canopy.columns.length>=2);
    for(const p of canopy.columns){
      assert.ok(!railSupportConflict(world,...p.points,p.base,p.top,.15),p.id);
      assert.ok(world.solid.query(p.bounds).includes(p),p.id);
      assert.ok(Math.abs(p.base-world.platforms.map(q=>platformTriangleHeight(q,...p.points)).filter(y=>y!==null).sort((a,b)=>Math.abs(a-p.base)-Math.abs(b-p.base))[0])<.001,p.id);
    }
  }
  assert.ok(world.roadParapets.some(p=>p.style==="stationRail"));
});

test("RL09: Central station facade opens only around the mapped passenger staircase",async()=>{
  const {stationPassageAllows}=await import("../src/platforms.js");
  const f=world.features.find(f=>f.osmId==="way/28602910");
  const s=world.stationStairs.find(s=>s.id==="way/49401194");
  assert.ok(f.stationPassage&&s);
  const t=s.treads[Math.floor(s.treads.length*.65)];
  const x=(t.a[0]+t.b[0])/2,z=(t.a[1]+t.b[1])/2;
  assert.ok(stationPassageAllows(f,x,z,t.y,.35));
  assert.ok(!stationPassageAllows(f,x,z,t.y+4,.35));
  assert.ok(!stationPassageAllows(f,x+15,z,t.y,.35));
  assert.ok(!stationPassageAllows({},x,z,t.y,.35));
  assert.ok(f.railClearance.includes(f.stationPassage));
  const hit=pushOut(world,x,z,.35,{y:t.y});
  assert.ok(Math.hypot(hit.x-x,hit.z-z)<.2,"Central stair facade still blocks the mapped route");
});

test("RL11: four mapped station bridges retain decks and exact passenger openings",async()=>{
  const {stationBridgeDetails,STATION_BRIDGE_STYLES}=await import("../src/stationBridges.js");
  const before=JSON.stringify(world.bridges.map(f=>[f.osmId,f.points,f.heights]));
  const details=stationBridgeDetails(world);
  assert.equal(details.length,4);
  for(const d of details){
    assert.equal(d.style,STATION_BRIDGE_STYLES[d.id]);
    assert.ok(d.panels.length>0&&d.beams.length>0,d.id);
    assert.deepEqual(d.sections,world.roadParapets.filter(p=>p.roadId===d.id));
    for(const key of ["panels","roof","trim","glazing"])assert.ok(d[key].every(Number.isFinite)&&d[key].length%9===0,d.id);
    if(d.style==="east")assert.equal(d.roof.length,0);
    else assert.ok(d.roof.length>0,d.id);
    if(d.style==="lattice")assert.ok(d.glazing.length>0,d.id);
    for(const p of d.sections){
      for(const t of [0,.5,1]){
        const x=p.a[0]+(p.b[0]-p.a[0])*t,z=p.a[1]+(p.b[1]-p.a[1])*t,y=p.ha+(p.hb-p.ha)*t;
        assert.ok(!railSupportConflict(world,x,z,y+.12,y+3.2,.045),d.id+" side encroaches on railway");
      }
    }
  }
  assert.equal(JSON.stringify(world.bridges.map(f=>[f.osmId,f.points,f.heights])),before);
});

test("RL12: covered St Davids switchback has two graded flights and a level landing",async()=>{
  const {stationPassageAllows,COVERED_STATION_STAIR}=await import("../src/platforms.js");
  const s=world.stationStairs.find(s=>s.id===COVERED_STATION_STAIR);
  const f=world.features.find(f=>f.osmId==="way/28602973");
  assert.ok(s,"mapped covered passenger entrance was not built");
  assert.equal(s.bridgeId,"way/215482627");
  assert.equal(f.stationPassages.length,3);
  for(const leg of [0,1,2]){
    const ts=s.treads.filter(t=>t.leg===leg);
    assert.ok(ts.length>1);
    assert.ok(ts.every(t=>leg===1?Math.abs(t.y-t.below)<1e-8:t.y>t.below));
    for(const t of ts){
      const x=(t.a[0]+t.b[0])/2,z=(t.a[1]+t.b[1])/2;
      assert.ok(stationPassageAllows(f,x,z,t.y,.35),leg);
      assert.ok(!stationPassageAllows(f,x,z,t.y+5,.35),leg);
    }
  }
});
test("RL12: canopy trimming preserves outside geometry and clears a crossing",async()=>{
  const {clipStationCanopy}=await import("../src/platforms.js");
  const v={a:[0,0],b:[10,0],ha:2,hb:2,ux:1,uz:0,length:10,half:1,height:3};
  const outside=[0,3,4,10,3,4,5,3,7],inside=[2,3,0,3,3,0,3,3,.5];
  assert.deepEqual(clipStationCanopy(outside,[v]),outside);
  assert.equal(clipStationCanopy(inside,[v]).length,0);
  assert.ok(world.stationCanopyPassages.length>=4);
});

test("RL12: St Davids south bridge rejects the roof return before clearance grading",()=>{
  const f=world.roads.find(f=>f.osmId==="way/215482627");
  assert.ok(f.stationRoofReturn,"expected mapped roof-return correction");
  assert.equal(f.stationRoofReturn.raw,23.64);
  assert.ok(f.stationRoofReturn.corrected<20);
  const report=world.railDeckAudit.find(r=>r.road===f.osmId);
  assert.ok(report&&report.after>=4.95-1e-6,"corrected footbridge still clears the railway");
  const s=world.stationStairs.find(s=>s.id==="way/215482630");
  assert.ok(s&&Math.abs(s.deck-f.heights.at(-1))<1e-8);
  console.log("RL12 corrected bridge and stair",JSON.stringify({roofReturn:f.stationRoofReturn,deck:f.heights,landing:s.landing}));
});
