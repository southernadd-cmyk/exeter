import {test} from "node:test";
import assert from "node:assert/strict";
import {carvePortalThroats,portalApproachSegment} from "../src/elevation.js";
import {Terrain} from "../src/terrain.js";

const track={x:0,z:0,y:10,dx:1,dz:0,grade:-.12,approachGrade:.04};
const portal={...track,ux:0,uz:-1,half:2.5,depth:7,tracks:[track]};
test("RL15: interpolated terrain stays below graded throat centreline",()=>{
  const t=Object.create(Terrain.prototype);
  Object.assign(t,{width:31,height:31,x0:-60,z0:-60,step:4,data:new Float32Array(961).fill(25)});
  carvePortalThroats([portal],t);
  for(let d=0;d<=7;d+=.25)assert.ok(t.heightAt(-d,0)<10-.12*d, "buried throat "+d);
  for(let d=0;d<=10;d+=.25)assert.ok(t.heightAt(d,0)<10+.04*d,"exposed approach "+d);
  assert.equal(t.heightAt(-40,0),25);
  assert.equal(t.heightAt(0,40),25);
});
test("RL15: match only nearby aligned and level-compatible approach segments",()=>{
  assert.equal(portalApproachSegment([portal],[0,0],[9,0],10,10.36),true);
  assert.equal(portalApproachSegment([portal],[0,0],[0,9],10,10),false);
  assert.equal(portalApproachSegment([portal],[0,0],[9,0],18,18),false);
  assert.equal(portalApproachSegment([portal],[30,0],[40,0],11,11),false);
});
