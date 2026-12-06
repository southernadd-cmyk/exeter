import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { World } from "../src/world.js";
import { gradeGuildhallRamp, gradeRoadApproaches, roadDeckHalfWidth, roadParapets } from "../src/elevation.js";
import {
  project,
  unproject,
  circleTouchesPolygon,
  pointInPolygon,
  lineDistanceSq,
} from "../src/geo.js";

const world = new World(
  JSON.parse(
    fs.readFileSync(new URL("../public/data/exeter.geojson", import.meta.url)),
  ),
);

test("geographic conversion preserves Exeter coordinates and metre distances", () => {
  for (const p of [
    [-3.56, 50.707],
    [-3.51, 50.738],
    [-3.52976, 50.72251],
  ]) {
    const restored = unproject(project(p));
    assert.ok(
      Math.abs(restored[0] - p[0]) < 1e-10 &&
        Math.abs(restored[1] - p[1]) < 1e-10,
    );
  }
  const a = project([-3.53, 50.72]),
    b = project([-3.53, 50.721]);
  assert.ok(Math.abs(Math.hypot(b[0] - a[0], b[1] - a[1]) - 111.195) < 0.02);
});

test("building courtyards remain open while footprint edges stop a character", () => {
  const rings = [
    [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
      [0, 0],
    ],
    [
      [3, 3],
      [7, 3],
      [7, 7],
      [3, 7],
      [3, 3],
    ],
  ];
  assert.equal(circleTouchesPolygon(1, 1, 0.34, rings), true);
  assert.equal(circleTouchesPolygon(5, 5, 0.34, rings), false);
  assert.equal(circleTouchesPolygon(3.2, 5, 0.34, rings), true);
  assert.equal(circleTouchesPolygon(-0.2, 5, 0.34, rings), true);
});

test("all district starts are clear and their selected streets match the source data", () => {
  assert.equal(world.places.length, 9);
  for (const place of world.places) {
    assert.equal(world.blocked(...place.position, 0.6), false, place.name);
    if (place.street && !place.pavement)
      assert.ok(
        world.roads.some(
          (r) =>
            r.tags.name === place.street &&
            lineDistanceSq(...place.position, r.points) < 0.001,
        ),
        place.name,
      );
  }
});

test("real bridges across the Exe remain passable over collidable water", () => {
  const tested = new Set();
  for (const road of world.roads.filter(
    (f) => f.tags.bridge && f.tags.bridge !== "no",
  )) {
    for (let i = 1; i < road.points.length; i++) {
      const a = road.points[i - 1],
        b = road.points[i],
        p = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (
        world
          .nearby(...p, 1)
          .some((f) => f.kind === "water" && pointInPolygon(...p, f.points))
      ) {
        assert.equal(
          world.blocked(...p),
          false,
          `${road.osmId}: ${road.tags.name || "bridge"}`,
        );
        tested.add(road.osmId);
        break;
      }
    }
  }
  assert.ok(
    tested.size >= 10,
    `Only ${tested.size} actual water crossings were checked.`,
  );
});

test("open water and Exeter Cathedral stop movement", () => {
  for (const kind of ["water", "building"]) {
    const targets = world.features.filter(
      (f) =>
        f.kind === kind &&
        (kind === "water" || f.tags.name === "Exeter Cathedral"),
    );
    let found = false;
    for (const f of targets) {
      const b = f.bounds;
      for (let x = b[0] + 2; x < b[2] && !found; x += 5)
        for (let y = b[1] + 2; y < b[3] && !found; y += 5) {
          if (pointInPolygon(x, y, f.points) && world.blocked(x, y)) {
            assert.equal(world.blocked(x, y), true);
            found = true;
          }
        }
      if (found) break;
    }
    assert.ok(found, `No solid ${kind} interior was tested.`);
  }
});

test("a long movement step cannot tunnel through a real mapped fence or wall", () => {
  let tested = false;
  for (const fence of world.features.filter((f) => f.kind === "barrier")) {
    for (let i = 1; i < fence.points.length && !tested; i++) {
      const a = fence.points[i - 1],
        b = fence.points[i],
        length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length < 8) continue;
      const p = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
        n = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
      const start = [p[0] - n[0] * 2, p[1] - n[1] * 2],
        end = [p[0] + n[0] * 2, p[1] + n[1] * 2];
      if (
        !world.blocked(...start) &&
        !world.blocked(...end) &&
        world.blocked(...p)
      ) {
        const final = world.move(start, n[0] * 4, n[1] * 4);
        assert.ok(
          (final[0] - p[0]) * n[0] + (final[1] - p[1]) * n[1] < 0.1,
          fence.osmId,
        );
        tested = true;
      }
    }
    if (tested) break;
  }
  assert.ok(tested, "No suitable two-sided real barrier was checked.");
});

test("the playable boundary stops a long step", () => {
  const b = world.bounds,
    p = world.places[0].position;
  assert.equal(world.blocked(b[0] - 1, p[1]), true);
  assert.equal(world.blocked(b[2] + 1, p[1]), true);
  assert.equal(world.blocked(p[0], b[1] - 1), true);
  assert.equal(world.blocked(p[0], b[3] + 1), true);
});

test("mapped architecture distinguishes churches, retail, pubs and industrial buildings",async()=>{
 const {architecturalType,annotateArchitecture}=await import("../src/architecture.js");
 const {buildingGeometries}=await import("../src/buildings.js");
 assert.equal(architecturalType({building:"church"}),"church");
 assert.equal(architecturalType({building:"retail",amenity:"pub"}),"pub");
 assert.equal(architecturalType({building:"retail"}),"shop");
 assert.equal(architecturalType({building:"warehouse"}),"industrial");
 assert.equal(architecturalType({building:"yes"}),null);
 const f={kind:"building",id:"test",tags:{building:"retail",height:"8"},points:[[[0,0],[12,0],[12,8],[0,8],[0,0]]]};
 const g=buildingGeometries(f);
 assert.ok(g.parts.some(p=>p.material==="wall-front-shop"));
 assert.ok(g.parts.some(p=>p.material==="wall-type-shop"));
 for(const p of g.parts)p.geometry.dispose();
 assert.ok(annotateArchitecture(world)>0);
});

test("named Exeter landmarks resolve by OSM ID and have unique geometry",async()=>{
 const {LANDMARK_MODELS,namedLandmarkGeometries}=await import("../src/landmarkModels.js");
 for(const [id,model] of Object.entries(LANDMARK_MODELS)){
   const f=world.features.find(f=>f.osmId===id&&f.kind==="building");assert.ok(f,model.name);
   const result=namedLandmarkGeometries(f,world);assert.ok(result.parts.some(p=>p.material==="lm-wall-"+model.key));
   assert.ok(result.parts.some(p=>p.material==="lm-trim-"+model.key));
   for(const p of result.parts){assert.ok(p.geometry.getAttribute("position").array.every(Number.isFinite),model.name);p.geometry.dispose();}
 }
});

test("retail storefronts use exact mapped building names and reject unmatched POIs",async()=>{
 const {annotateRetail,retailGeometries,retailFrontages}=await import("../src/retail.js");
 const {buildingStyle}=await import("../src/buildings.js");
 const units=annotateRetail(world,{features:[{id:"node/not-mapped",properties:{name:"No invented shop",shop:"books"},geometry:{type:"Point",coordinates:[0,0]}}]});
 assert.ok(units.some(u=>u.name==="Marks & Spencer"));
 assert.ok(units.some(u=>u.name==="Tesco Express"));
 assert.ok(!units.some(u=>u.name==="No invented shop"));
 const f=world.features.find(f=>f.osmId==="way/287279886");
 const fronts=retailFrontages(f,world);assert.ok(fronts.length);
 const parts=retailGeometries(f,world,buildingStyle(f));assert.ok(parts.length>=2);
 for(const p of parts){assert.ok(p.geometry.getAttribute("position").array.every(Number.isFinite));assert.ok(p.geometry.getAttribute("uv").array.every(v=>v>=0&&v<=1));p.geometry.dispose();}
});

test("Guildhall ramp removes roof sample spikes and joins its two mapped ways", () => {
  const ids = ["way/191449774", "way/1303736885"];
  const ramps = ids.map(id => {
    const f = world.roads.find(r => r.osmId === id);
    assert.ok(f, id);
    return {...f, heights: f.points.map(() => 39)};
  });
  const survey = JSON.parse(fs.readFileSync(new URL("../public/data/elevation.json", import.meta.url))).bridges;
  const terrain = {heightAt: () => 39};
  const [a,b] = ramps;
  gradeGuildhallRamp(ramps, terrain, survey);
  assert.equal(a.heights[0], 39);
  assert.equal(a.heights.at(-1), b.heights[0]);
  assert.ok(b.heights.at(-1) < survey[b.osmId].at(-1));
  assert.ok(a.heights[0] < survey[a.osmId][0]);
  for (const f of ramps) {
    assert.ok(f.carParkRamp);
    assert.ok(f.heights.every((h,i) => i === 0 || h >= f.heights[i-1]));
    assert.equal(roadDeckHalfWidth(f), f.width/2 + .25);
    assert.ok(roadParapets(f,terrain).every(s => s.style === "carPark"));
  }
  const p = b.points.at(-1);
  const street = {kind:"road", osmId:"test", tags:{highway:"residential"}, points:[p,[p[0]+10,p[1]]], heights:[39,39]};
  gradeRoadApproaches([...ramps,street],terrain);
  assert.deepEqual(street.heights,[39,39]);
  assert.ok(!street.raisedApproach);
});
