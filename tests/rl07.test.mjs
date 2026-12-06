import {test} from "node:test";
import assert from "node:assert/strict";
import {ShapeUtils,Vector2} from "three";
import {SpatialIndex} from "../src/geo.js";
import {platformTriangleHeight,platformAt,buildStationAccess,stationStairAt} from "../src/platforms.js";
import {surfaceHeight} from "../src/elevation.js";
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
