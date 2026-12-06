import {test} from "node:test";
import assert from "node:assert/strict";
import {ShapeUtils,Vector2} from "three";
import {SpatialIndex} from "../src/geo.js";
import {platformTriangleHeight,platformAt,buildStationAccess,stationStairAt,openStationStairParapets} from "../src/platforms.js";
import {surfaceHeight,gradeRoadApproaches} from "../src/elevation.js";
test("RL07: player samples the rendered platform triangles and respects stacked levels",()=>{
  const ring=[[0,0],[10,0],[10,10],[0,10]];
  const p={ring,tops:[1,3,3,1],triangles:ShapeUtils.triangulateShape(ring.map(q=>new Vector2(...q)),[]),bounds:[0,0,10,10]};
  const index=new SpatialIndex(16);index.add(p);index.add({...p,tops:p.tops.map(y=>y+8)});
  const world={platformIndex:index,terrain:{heightAt:()=>0}};
  assert.ok(Math.abs(platformTriangleHeight(p,5,5)-2)<1e-8);
  assert.equal(platformTriangleHeight(p,11,5),null);
  assert.equal(platformAt(world,5,5,2),2);
  assert.equal(platformAt(world,5,5,10),10);
});
test("RL07: mapped stairs share deck and platform levels without snapping from below",()=>{
  const bridge={tags:{highway:"footway",bridge:"yes"},points:[[0,10],[10,10]],heights:[6,6]};
  const steps={osmId:"way/215482621",tags:{highway:"steps"},points:[[0,0],[0,10]],width:2};
  const restricted={...steps,osmId:"way/215482632",tags:{highway:"steps",access:"no"}};
  const unrelated={...steps,osmId:"other"};
  const world={roads:[bridge,steps,restricted,unrelated],terrain:{heightAt:()=>1}};
  const stairs=buildStationAccess(world);
  assert.equal(stairs.length,1);
  const s=stairs[0];assert.equal(s.landing,1);assert.equal(s.deck,6);
  assert.equal(s.treads.at(-1).y,6);
  assert.ok(s.treads.every(t=>t.y-t.below<=.18+1e-8));
  for(const t of s.treads){
    const x=(t.a[0]+t.b[0])/2,z=(t.a[1]+t.b[1])/2;
    assert.equal(stationStairAt(world,x,z,t.below),t.y);
    assert.equal(surfaceHeight(world,x,z,t.below,true),t.y);
    assert.equal(stationStairAt(world,x+3,z,t.below),null);
  }
  assert.equal(stationStairAt(world,0,9,1),null);
  assert.equal(surfaceHeight(world,0,9,1,false),1);
});

test("RL08: station stairs do not propagate ordinary road approach grades",()=>{
  const bridge={osmId:"bridge",tags:{highway:"footway",bridge:"yes"},points:[[0,10],[10,10]],heights:[6,6]};
  const stairs={osmId:"way/215482621",tags:{highway:"steps"},points:[[0,0],[0,10]],heights:[1,1]};
  const terrain={heightAt:()=>1};
  gradeRoadApproaches([bridge,stairs],terrain);
  assert.deepEqual(stairs.heights,[1,1]);
  assert.equal(stairs.raisedApproach,undefined);
});
test("RL08: shared parapet geometry opens the stair junction only on its connected deck",()=>{
  const make=(roadId,h)=>({roadId,a:[-10,9],b:[10,9],ha:h,hb:h,center:[0,10],bounds:[-11,8,11,10]});
  const other=make("other",6),lower=make("bridge",0);
  const world={roadParapets:[make("bridge",6),other,lower],
    stationStairs:[{bridgeId:"bridge",half:1,deck:6,treads:[{a:[0,8],b:[0,10],y:5.8}]}]};
  openStationStairParapets(world);
  const upper=world.roadParapets.filter(p=>p.roadId==="bridge"&&p.ha===6);
  assert.equal(upper.length,2);
  assert.ok(upper[0].b[0]<-1&&upper[1].a[0]>1);
  assert.ok(upper[0].a[0]===-10&&upper[1].b[0]===10);
  assert.ok(world.roadParapets.includes(other)&&world.roadParapets.includes(lower));
  assert.equal(world.parapetsNear(0,9,.35).filter(p=>p.roadId==="bridge"&&p.ha===6).length,0);
});

test("RL13: stair handrails terminate before crossing the connected bridge walking lane",()=>{
  const bridge={osmId:"bridge",width:2,points:[[-5,0],[5,0]],heights:[6,6]};
  const treads=Array.from({length:20},(_,i)=>({a:[0,5-i*.25],b:[0,5-(i+1)*.25],below:3+i*.15,y:3+(i+1)*.15}));
  const w={bridges:[bridge],roadParapets:[],stationStairs:[{id:"steps",bridgeId:"bridge",half:1,deck:6,treads}]};
  openStationStairParapets(w);
  assert.ok(w.roadParapets.length>0);
  for(const r of w.roadParapets)assert.ok(Math.abs((r.a[1]+r.b[1])/2)>=1.2||6-(r.ha+r.hb)/2>=1.3);
});
