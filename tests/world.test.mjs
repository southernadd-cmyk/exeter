import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { World } from "../src/world.js";
import { gradeGuildhallRamp, gradeGuildhallAccess, carParkSurfaceAt, carParkPassage, parkingGuardrails, parkingSigns, gradeRoadApproaches, roadDeckHalfWidth, roadParapets, surfaceHeight } from "../src/elevation.js";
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

test("Guildhall covered entrance, ramp and all mapped parking levels share exact endpoint heights", () => {
  const ids = ["way/64880057","way/191449774","way/1303736885","way/1303736884",
    "way/191449761","way/1303736882","way/1303736883","way/1303736880","way/1303736881","way/1303736878"];
  const roads=ids.map(id=>{
    const f=world.roads.find(r=>r.osmId===id);
    assert.ok(f,id);
    return {...f,heights:f.points.map(()=>39)};
  });
  const terrain={heightAt:()=>39};
  const survey=JSON.parse(fs.readFileSync(new URL("../public/data/elevation.json", import.meta.url))).bridges;
  gradeGuildhallRamp(roads,terrain,survey);
  const carParkRoads=gradeGuildhallAccess(roads,terrain);
  assert.equal(carParkRoads.length,ids.length);
  const nodes=new Map();
  for(const f of roads)for(let i=0;i<f.points.length;i++){
    const key=f.points[i].join(",");
    if(nodes.has(key))assert.ok(Math.abs(nodes.get(key)-f.heights[i])<1e-6,f.osmId+" "+key);
    nodes.set(key,f.heights[i]);
  }
  const [entry,a,b,link,first,up,second,up2,third]=roads;
  assert.equal(entry.heights.at(-1),a.heights[0]);
  assert.equal(b.heights.at(-1),link.heights[0]);
  assert.equal(first.heights[0],up.heights[0]);
  assert.equal(up.heights.at(-1),second.heights[0]);
  assert.ok(Math.abs(third.heights[0]-first.heights[0]-5.2)<1e-6);
  const parkingWorld={terrain,carParkRoads,bridgesNear:()=>carParkRoads};
  for(const f of [first,second,third]){
    const [x,z]=f.points[0],y=f.heights[0];
    assert.ok(Math.abs(surfaceHeight(parkingWorld,x,z,y)-y)<.01);
    assert.equal(carParkPassage(parkingWorld,{osmId:"way/522644781"},x,z,y),true);
    assert.equal(carParkPassage(parkingWorld,{osmId:"unrelated"},x,z,y),false);
  }
});
test("overlapping parking lanes preserve current floor and do not lift street traffic",()=>{
  const make=y=>({points:[[0,0],[20,0]],width:5,heights:[y,y],tags:{highway:"service"},carParkAccess:true});
  const roads=[make(42),make(44.6),make(47.2)];
  const w={terrain:{heightAt:()=>38},carParkRoads:roads,bridgesNear:()=>roads};
  for(const y of [42,44.6,47.2])assert.equal(surfaceHeight(w,10,0,y),y);
  assert.equal(carParkSurfaceAt(w,10,0,38),null);
  assert.equal(surfaceHeight(w,10,0,38),38);
  assert.equal(carParkPassage(w,{osmId:"way/522644781"},10,0,38),false);
  assert.equal(carParkPassage(w,{osmId:"way/522644781"},10,10,42),false);
  assert.equal(carParkPassage(w,{osmId:"way/522644781"},25,0,42),false);
});

test("parking guards preserve same-level junction mouths, not stacked crossings",()=>{
  const lane=(points,y)=>({points,width:5,heights:points.map(()=>y),tags:{highway:"service"},carParkInternal:true,carParkAccess:true});
  const main=lane([[0,0],[20,0]],42);
  const branch=lane([[10,0],[10,15]],42);
  const upper=lane([[10,0],[10,15]],44.6);
  const own=parkingGuardrails([main,branch]).filter(g=>Math.abs(g.center[1])<.01);
  const stacked=parkingGuardrails([main,upper]).filter(g=>Math.abs(g.center[1])<.01&&g.ha===42);
  const across=g=>g.a[1]>0&&Math.min(g.a[0],g.b[0])<=10&&Math.max(g.a[0],g.b[0])>=10;
  assert.ok(own.length>0);
  assert.ok(!own.some(across));
  assert.ok(stacked.some(across));
  assert.ok(own.every(g=>g.style==="parkingGuard"&&g.ha===42));
});
test("parking signs anchor to the mapped entrance and three level lanes",()=>{
  const ids=["way/64880057","way/191449774","way/1303736885","way/1303736884",
    "way/191449761","way/1303736882","way/1303736883","way/1303736880","way/1303736881","way/1303736878"];
  const roads=ids.map(id=>{
    const f=world.roads.find(r=>r.osmId===id);
    return {...f,heights:f.points.map(()=>39)};
  });
  const terrain={heightAt:()=>39};
  const survey=JSON.parse(fs.readFileSync(new URL("../public/data/elevation.json",import.meta.url))).bridges;
  gradeGuildhallRamp(roads,terrain,survey);
  const parking=gradeGuildhallAccess(roads,terrain), signs=parkingSigns(parking);
  assert.deepEqual(signs.map(s=>s.label),["P  GUILDHALL","LEVEL 1","LEVEL 2","LEVEL 3"]);
  for(const s of signs){
    assert.ok(s.width>1&&s.length>=8);
    assert.ok(Math.abs(carParkSurfaceAt({carParkRoads:parking},s.x,s.z,s.y)-s.y)<.01);
  }
});
