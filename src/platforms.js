// Railway platforms from OpenStreetMap, at their real level: UK platforms
// stand 915 mm above the rail (Network Rail standard), with the edge about
// 1.45 m from the track centre. Platforms mapped as areas keep their outline;
// platforms mapped as a line along the edge become a strip from that edge
// away from the track.
import { ShapeUtils, Vector2 } from "three";
import { railSupportConflict, subtractRailClearance } from "./railClearance.js";
import { project, segmentDistanceSq, pointInPolygon, SpatialIndex, boundsOf } from "./geo.js";

export const PLATFORM_HEIGHT = 0.915;
export const EDGE = 1.45;
const WIDTH = 4;

// Nearest point on a mapped track within `range` m: position, track level and
// distance; null if none.
export function nearestRail(world, x, z, range = 14) {
  let best = null;
  for (const f of world.index.query([x - range, z - range, x + range, z + range])) {
    if (f.kind !== "rail" || !f.heights) continue;
    for (let i = 1; i < f.points.length; i++) {
      const a = f.points[i - 1],
        b = f.points[i];
      const d2 = segmentDistanceSq(x, z, a, b);
      if (d2 > range * range || (best && d2 >= best.d * best.d)) continue;
      const dx = b[0] - a[0],
        dz = b[1] - a[1],
        t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
      best = { x: a[0] + dx * t, z: a[1] + dz * t, y: f.heights[i - 1] + (f.heights[i] - f.heights[i - 1]) * t, d: Math.sqrt(d2) };
    }
  }
  return best;
}

// A platform mapped as its edge line: a strip from 1.45 m off the track to
// the mapped width (or 4 m) beyond, on the line's side of the track.
function strip(world, pts, width, facing) {
  const inner = [],
    outer = [];
  let side = null;
  pts.forEach(([x, z], k) => {
    const r = nearestRail(world, x, z);
    if (!r) return;
    let nx = x - r.x,
      nz = z - r.z,
      l = Math.hypot(nx, nz);
    if (l < 0.3) {
      // On the track line itself: take the side of the line's neighbours.
      if (!side) return;
      [nx, nz, l] = [side[0], side[1], 1];
    }
    side = [nx / l, nz / l];
    // An island platform: another platform's edge line faces the next track
    // across, so the strip runs over to meet it.
    let w = width;
    for (let d = EDGE + 2; d <= EDGE + 14; d += 0.5) {
      const o = nearestRail(world, r.x + side[0] * d, r.z + side[1] * d, 1);
      if (!o) continue;
      if (facing(o.x, o.z)) w = Math.max(1.5, Math.hypot(o.x - r.x, o.z - r.z) - EDGE * 2);
      break;
    }
    // Narrower where the next track comes closer than the full width allows.
    while (w > 1.5) {
      const o = nearestRail(world, r.x + side[0] * (EDGE + w), r.z + side[1] * (EDGE + w), EDGE + 0.2);
      if (!o || o.d >= EDGE - 0.05) break;
      w -= 0.5;
    }
    inner.push([r.x + side[0] * EDGE, r.z + side[1] * EDGE]);
    outer.push([r.x + side[0] * (EDGE + w), r.z + side[1] * (EDGE + w)]);
  });
  return inner.length >= 2 ? [...inner, ...outer.reverse()] : null;
}

export function buildPlatforms(world, data) {
  const platforms = [];
  // Edge lines of platforms mapped as lines: a track with one within 2.5 m
  // has a platform along it.
  const edges = (data?.features || []).filter((f) => f.geometry.type === "LineString").map((f) => f.geometry.coordinates.map(project));
  const facing = (x, z) => edges.some((line) => line.some((p, i) => i > 0 && segmentDistanceSq(x, z, line[i - 1], p) < 2.5 * 2.5));
  for (const f of data?.features || []) {
    const g = f.geometry,
      width = Number.parseFloat(f.properties.width) > 0 ? Number.parseFloat(f.properties.width) : WIDTH;
    let rings = [];
    // Mapped outlines: any corner closer to a track than the platform edge
    // stands is moved back to the edge, so trains never clip it.
    const clear = (ring) =>
      ring.map(([x, z]) => {
        const r = nearestRail(world, x, z, EDGE);
        if (!r || r.d < 0.05) return [x, z];
        return [r.x + ((x - r.x) / r.d) * EDGE, r.z + ((z - r.z) / r.d) * EDGE];
      });
    if (g.type === "Polygon") rings = [clear(g.coordinates[0].map(project))];
    else if (g.type === "MultiPolygon") rings = g.coordinates.map((p) => clear(p[0].map(project)));
    else if (g.type === "LineString") {
      const s = strip(world, g.coordinates.map(project), width, facing);
      if (s) rings = [s];
    }
    for (const ring of rings) {
      // Drop a closing duplicate point.
      const r = ring.length > 2 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1] ? ring.slice(0, -1) : ring;
      const b = boundsOf(r);
      if (b[2] < world.bounds[0] || b[0] > world.bounds[2] || b[3] < world.bounds[1] || b[1] > world.bounds[3]) continue;
      // Level at each corner: the nearest track plus 915 mm.
      const tops = r.map(([x, z]) => nearestRail(world, x, z, 20)?.y);
      if (tops.every((t) => t == null)) continue;
      const known = tops.filter((t) => t != null);
      const mean = known.reduce((a, c) => a + c, 0) / known.length;
      platforms.push({
        id: f.id,
        ref: f.properties.ref || f.properties.name || "",
        ring: r,
        bounds: b,
        tops: tops.map((t) => (t ?? mean) + PLATFORM_HEIGHT),
        triangles: ShapeUtils.triangulateShape(r.map(([x,z]) => new Vector2(x,z)), []),
        // Corners on the track side, for the white coping and yellow line.
        edge: r.map(([x, z]) => (nearestRail(world, x, z, 3)?.d ?? 99) < EDGE + 0.8),
      });
    }
  }
  const index = new SpatialIndex(32);
  for (const p of platforms) index.add(p, p.bounds);
  world.platforms = platforms;
  world.platformIndex = index;
  buildStationAccess(world);
  openStationStairParapets(world);
  prepareStationArchitecture(world);
  prepareStationPassages(world);
  return platforms;
}

// Interpolate exactly the triangles drawn by the renderer, not a fresh
// nearest-track lookup that can jump between parallel railway elevations.
export function platformTriangleHeight(p,x,z) {
  for(const [i,j,k] of p.triangles || []) {
    const a=p.ring[i],b=p.ring[j],c=p.ring[k];
    const det=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1]);
    if(Math.abs(det)<1e-9)continue;
    const u=((b[1]-c[1])*(x-c[0])+(c[0]-b[0])*(z-c[1]))/det;
    const v=((c[1]-a[1])*(x-c[0])+(a[0]-c[0])*(z-c[1]))/det;
    const w=1-u-v;
    if(Math.min(u,v,w)>=-1e-7)return u*p.tops[i]+v*p.tops[j]+w*p.tops[k];
  }
  return null;
}
export function platformAt(world,x,z,y=null) {
  let best=null;
  for(const p of world.platformIndex?.query([x,z,x,z]) || []) {
    const h=platformTriangleHeight(p,x,z);
    if(h===null)continue;
    if(best===null || (y===null?h>best:Math.abs(h-y)<Math.abs(best-y)))best=h;
  }
  return best;
}

// Exact mapped passenger stairways at Exeter Central and St Davids.
// Never infer a staircase just because two features cross in plan.
export const COVERED_STATION_STAIR="way/215482630";
export const STATION_STAIRS = new Set(["way/49401194","way/49401195","way/215482621","way/215482632","way/546542388","way/546542389",COVERED_STATION_STAIR]);
export function buildStationAccess(world) {
  const stairs=[];
  const roads=world.roads || [];
  const bridges=roads.filter(f=>f.heights && f.tags.bridge && f.tags.bridge!=="no" && f.tags.highway==="footway");
  for(const f of roads) {
    if(!STATION_STAIRS.has(f.osmId)||f.tags.highway!=="steps"||["no","private"].includes(f.tags.access)||["no","private"].includes(f.tags.foot))continue;
    const P=f.points;
    if(P.length<2)continue;
    const ends=[P[0],P.at(-1)];
    const joints=ends.map(p=>{
      for(const b of bridges)for(let i=0;i<b.points.length;i++)
        if(Math.hypot(b.points[i][0]-p[0],b.points[i][1]-p[1])<.05)return {height:b.heights[i],id:b.osmId};
      return null;
    });
    if((joints[0]===null)===(joints[1]===null))continue;
    const low=joints[0]===null?0:1,high=1-low;
    // Use the platform surface if the mapped endpoint lies on it; otherwise
    // the mapped terrain landing, without extending the route across tracks.
    const q=ends[low];
    const landing=platformAt(world,...q)??world.terrain?.heightAt(...q);
    const deck=joints[high].height;
    if(!Number.isFinite(landing)||deck-landing<.3||deck-landing>12)continue;
    const points=low===0?P:[...P].reverse();
    const distances=[0];
    for(let i=1;i<points.length;i++)distances.push(distances.at(-1)+Math.hypot(points[i][0]-points[i-1][0],points[i][1]-points[i-1][1]));
    const length=distances.at(-1),rise=deck-landing;
    if(length<1||rise/length>1.5)continue;
    const count=Math.max(2,Math.ceil(rise/.18),Math.ceil(length/.35));
    const pointAt=t=>{
      const d=t*length;
      let i=1;while(i<distances.length-1&&distances[i]<d)i++;
      const u=(d-distances[i-1])/(distances[i]-distances[i-1]||1);
      return points[i-1].map((v,k)=>v+(points[i][k]-v)*u);
    };
    const half=Math.max(.65,Math.min(1.4,(f.width||2)/2));
    const treads=[];
    if(f.osmId===COVERED_STATION_STAIR&&points.length===4){
      // Preserve both original bends: a level half-landing between the
      // two flights, with all vertical rise allocated to the outer legs.
      const lengths=distances.slice(1).map((d,i)=>d-distances[i]);
      const active=lengths[0]+lengths[2];
      if(active<1||rise/active>1.5)continue;
      let y=landing;
      for(let leg=0;leg<3;leg++){
        const a=points[leg],b=points[leg+1],h=leg===1?0:rise*lengths[leg]/active;
        const n=Math.max(1,Math.ceil(lengths[leg]/.35),Math.ceil(h/.18));
        const at=t=>a.map((v,k)=>v+(b[k]-v)*t);
        for(let k=0;k<n;k++)treads.push({a:at(k/n),b:at((k+1)/n),below:y+h*k/n,y:y+h*(k+1)/n,leg});
        y+=h;
      }
    }else for(let i=0;i<count;i++){
      const a=pointAt(i/count),b=pointAt((i+1)/count);
      if(Math.hypot(b[0]-a[0],b[1]-a[1])<1e-6)continue;
      treads.push({a,b,y:landing+rise*(i+1)/count,below:landing+rise*i/count});
    }
    const b=boundsOf(points);
    stairs.push({id:f.osmId,bridgeId:joints[high].id,treads,half,landing,deck,bounds:[b[0]-half,b[1]-half,b[2]+half,b[3]+half]});
  }
  const index=new SpatialIndex(16);
  for(const s of stairs)index.add(s);
  world.stationStairs=stairs;world.stationStairIndex=index;
  return stairs;
}
// Open only the section of the connected bridge's railing that crosses a
// stair flight near deck level. Rendering and collision share the result.
export function openStationStairParapets(world) {
  if(!world.roadParapets)return;
  const stairs=world.stationStairs||[];
  const out=[];
  for(const p of world.roadParapets){
    const candidates=stairs.filter(s=>s.bridgeId&&s.bridgeId===p.roadId);
    const len=Math.hypot(p.b[0]-p.a[0],p.b[1]-p.a[1]);
    if(!candidates.length||len<.001){out.push(p);continue;}
    const at=t=>p.a.map((v,k)=>v+(p.b[k]-v)*t);
    const height=t=>p.ha+(p.hb-p.ha)*t;
    const n=Math.ceil(len/.2);
    const blocked=t=>{
      const [x,z]=at(t),y=height(t);
      return candidates.some(s=>s.treads.some(q=>
        Math.abs(q.y-y)<1.6&&Math.abs(s.deck-y)<.8&&
        segmentDistanceSq(x,z,q.a,q.b)<(s.half+.45)**2));
    };
    const cuts=[];
    for(let i=0;i<n;i++)if(blocked((i+.5)/n))cuts.push(i);
    if(!cuts.length){out.push(p);continue;}
    const omit=new Set(cuts);
    let start=null;
    const emit=(a,b)=>{
      if(b<=a)return;
      const A=at(a/n),B=at(b/n);
      out.push({...p,a:A,b:B,ha:height(a/n),hb:height(b/n),
        bounds:[Math.min(A[0],B[0])-.25,Math.min(A[1],B[1])-.25,Math.max(A[0],B[0])+.25,Math.max(A[1],B[1])+.25]});
    };
    for(let i=0;i<=n;i++){
      if(i<n&&!omit.has(i)){if(start===null)start=i;}
      else if(start!==null){emit(start,i);start=null;}
    }
  }
  // A stair side rail must terminate at a connected walkable junction,
  // rather than continuing across the perpendicular bridge walking lane.
  const bridgeById=new Map((world.bridges||world.roads||[]).map(f=>[f.osmId,f]));
  const touchesBridge=(s,x,z,y)=>{
    const f=bridgeById.get(s.bridgeId);
    if(!f?.heights)return false;
    for(let i=1;i<f.points.length;i++){
      const a=f.points[i-1],b=f.points[i],dx=b[0]-a[0],dz=b[1]-a[1],l2=dx*dx+dz*dz;
      if(l2<1e-8)continue;
      const raw=((x-a[0])*dx+(z-a[1])*dz)/l2;
      if(raw<-.15/Math.sqrt(l2)||raw>1+.15/Math.sqrt(l2))continue;
      const t=Math.max(0,Math.min(1,raw)),h=f.heights[i-1]+(f.heights[i]-f.heights[i-1])*t;
      if(Math.abs(y-h)<1.3&&segmentDistanceSq(x,z,a,b)<((f.width||2)/2+.2)**2)return true;
    }
    return false;
  };
  // Keep the stair-side handrails on the actual tread profile, not the
  // approach-grade ramp. Leave both ends open.
  for(const s of stairs)for(let k=0;k<s.treads.length;k++){
    const t=s.treads[k];
    // One continuous rail on either side, split at tread boundaries.
    const dx=t.b[0]-t.a[0],dz=t.b[1]-t.a[1],l=Math.hypot(dx,dz);
    if(l<.001||!Number.isFinite(t.below))continue;
    // The covered route already has a building enclosure; avoid short
    // overlapping handrail caps at its tight switchback corners.
    if(s.id===COVERED_STATION_STAIR&&(s.treads[k-1]?.leg!==t.leg||s.treads[k+1]?.leg!==t.leg))continue;
    for(const side of [-1,1]){
      const half=s.half+.13,nx=-dz/l*half*side,nz=dx/l*half*side;
      const a=[t.a[0]+nx,t.a[1]+nz],b=[t.b[0]+nx,t.b[1]+nz];
      const center=[(t.a[0]+t.b[0])/2,(t.a[1]+t.b[1])/2];
      const x=(a[0]+b[0])/2,z=(a[1]+b[1])/2,y=(t.y+t.below)/2;
      if(touchesBridge(s,x,z,y))continue;
      // Rails alongside a switchback leg may project across the next
      // leg's turning area. End them before the adjacent walking lane.
      if(s.treads.some(q=>q.leg!==t.leg&&Math.abs(q.y-y)<1.3&&segmentDistanceSq(x,z,q.a,q.b)<(s.half+.15)**2))continue;
      if(world.railSupportRails&&railSupportConflict(world,(a[0]+b[0])/2,(a[1]+b[1])/2,t.below,t.y+1.2,(l/2+.13)/Math.SQRT2))continue;
      out.push({kind:"bridgeParapet",roadId:s.id,style:"stationRail",a,b,ha:t.below,hb:t.y,center,
        bounds:[Math.min(a[0],b[0])-.25,Math.min(a[1],b[1])-.25,Math.max(a[0],b[0])+.25,Math.max(a[1],b[1])+.25]});
    }
  }
  const index=new SpatialIndex(48);
  for(const p of out)index.add(p);
  world.roadParapets=out;
  world.parapetsNear=(x,z,r)=>index.query([x-r,z-r,x+r,z+r]);
}

export function stationStairAt(world,x,z,y) {
  if(y===null||!Number.isFinite(y))return null;
  let best=null,bestDistance=Infinity;
  for(const s of world.stationStairIndex?.query([x,z,x,z])||[])for(const t of s.treads){
    const dx=t.b[0]-t.a[0],dz=t.b[1]-t.a[1],l2=dx*dx+dz*dz;
    if(l2<1e-9)continue;
    const u=((x-t.a[0])*dx+(z-t.a[1])*dz)/l2;
    if(u< -1e-7||u>1+1e-7)continue;
    const distance=Math.abs((x-t.a[0])*dz-(z-t.a[1])*dx)/Math.sqrt(l2);
    if(distance>s.half||Math.abs(t.y-y)>.8)continue;
    // Adjacent legs overlap at switchback corners. Follow the closest
    // physical tread centreline rather than sticking to the old landing.
    // Keep the vertical reach guard so an unrelated stacked level cannot snap.
    if(distance<bestDistance-1e-6||(Math.abs(distance-bestDistance)<=1e-6&&(best===null||Math.abs(t.y-y)<Math.abs(best-y)))){
      best=t.y;bestDistance=distance;
    }
  }
  return best;
}

// Central's mapped passenger stair crosses the station facade. The
// pedestrian opening is limited to that building, flight and height.
function passageVolume(a,b,ha,hb,half,height=2.7){
  const dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz);
  if(length<.01)return null;
  return {a,b,ha,hb,ux:dx/length,uz:dz/length,length,half,height};
}
export function prepareStationPassages(world){
  for(const [buildingId,stairIds,includeBridge] of [
    ["way/28602910",["way/49401194","way/49401195"],true],
    ["way/28602973",[COVERED_STATION_STAIR],false]
  ]){
    const building=world.features?.find(f=>f.osmId===buildingId&&f.kind==="building");
    if(!building)continue;
    const volumes=[],bridgeIds=new Set();
    for(const stairId of stairIds){
      const stair=world.stationStairs?.find(s=>s.id===stairId);
      if(!stair?.treads.length)continue;
      const groups=stairId===COVERED_STATION_STAIR?[0,1,2].map(leg=>stair.treads.filter(t=>t.leg===leg)):[stair.treads];
      volumes.push(...groups.filter(g=>g.length).map(g=>passageVolume(g[0].a,g.at(-1).b,g[0].below,g.at(-1).y,stair.half+.45)).filter(Boolean));
      if(includeBridge)bridgeIds.add(stair.bridgeId);
    }
    // Central's mapped connecting footbridge also enters the station
    // footprint. Open its actual deck corridor, not the entire building.
    for(const bridge of world.bridges||world.roads||[]){
      if(!bridgeIds.has(bridge.osmId)||!bridge.heights)continue;
      for(let i=1;i<bridge.points.length;i++){
        const v=passageVolume(bridge.points[i-1],bridge.points[i],bridge.heights[i-1],bridge.heights[i],(bridge.width||2)/2+.45);
        if(v)volumes.push(v);
      }
    }
    if(!volumes.length)continue;
    building.stationPassage=volumes[0]; // existing Central compatibility
    building.stationPassages=volumes;
    building.railClearance=[...(building.railClearance||[]),...volumes];
  }
}
export function stationPassageAllows(f,x,z,y,r=0){
  if(!Number.isFinite(y))return false;
  return (f.stationPassages||(f.stationPassage?[f.stationPassage]:[])).some(c=>{
    const dx=x-c.a[0],dz=z-c.a[1],s=dx*c.ux+dz*c.uz,v=dx*c.uz-dz*c.ux;
    if(s<-.4||s>c.length+.4||Math.abs(v)+r>c.half)return false;
    const h=c.ha+(c.hb-c.ha)*Math.max(0,Math.min(1,s/c.length));
    return Math.abs(y-h)<.65;
  });
}

// Remove only canopy material entering the pedestrian/bridge envelope.
// The rest of the mapped roof footprint is retained, including roof areas
// below an elevated crossing. Do not place new supports in those volumes.
export function stationCanopyClearances(world){
  const ids=new Set(["way/215482624","way/215482627"]);
  const volumes=[];
  for(const f of world.bridges||[]){
    if(!ids.has(f.osmId)||!f.heights)continue;
    for(let i=1;i<f.points.length;i++){
      const v=passageVolume(f.points[i-1],f.points[i],f.heights[i-1]-.85,f.heights[i]-.85,(f.width||2)/2+.75,4.1);
      if(v)volumes.push(v);
    }
  }
  for(const s of world.stationStairs||[]){
    if(!ids.has(s.bridgeId))continue;
    const groups=s.id===COVERED_STATION_STAIR?[0,1,2].map(leg=>s.treads.filter(t=>t.leg===leg)):[s.treads];
    for(const g of groups){
      if(!g.length)continue;
      const v=passageVolume(g[0].a,g.at(-1).b,g[0].below-.1,g.at(-1).y-.1,s.half+.35,2.8);
      if(v)volumes.push(v);
    }
  }
  return volumes;
}
export function clipStationCanopy(positions,volumes){
  const tris=[];
  for(let i=0;i<positions.length;i+=9)tris.push([positions.slice(i,i+3),positions.slice(i+3,i+6),positions.slice(i+6,i+9)]);
  return subtractRailClearance(tris,volumes,0).flat(2);
}
// Three mapped roof footprints at Exeter St Davids. Use a shallow pitched
// sheet and cast-iron-style supports only where a platform really exists.
export const STATION_CANOPIES=new Set(["way/495757084","way/495757085","way/495757086"]);
export function prepareStationArchitecture(world){
  const canopies=[],columns=[];
  const passages=stationCanopyClearances(world);
  world.stationCanopyPassages=passages;
  for(const f of world.features||[]){
    if(!STATION_CANOPIES.has(f.osmId)||f.tags.building!=="roof"||!f.polygon)continue;
    const ring=f.points[0].slice();
    if(ring.length>2&&Math.hypot(ring[0][0]-ring.at(-1)[0],ring[0][1]-ring.at(-1)[1])<1e-6)ring.pop();
    const b=boundsOf(ring),cx=(b[0]+b[2])/2,half=(b[2]-b[0])/2;
    if(half<.1)continue;
    const candidates=[];
    for(let z=b[1]+3;z<b[3]-2;z+=7.5){
      let best=null;
      for(let x=b[0]+.5;x<b[2]-.4;x+=.5){
        if(!pointInPolygon(x,z,[ring]))continue;
        const y=platformAt(world,x,z);
        if(y===null)continue;
        const rail=nearestRail(world,x,z,8);
        if(rail&&rail.d<2.65)continue;
        if((world.stationStairs||[]).some(s=>s.treads.some(t=>segmentDistanceSq(x,z,t.a,t.b)<(s.half+.8)**2)))continue;
        if((world.roads||[]).some(r=>r.tags.highway==="steps"&&r.points.some((p,i)=>i>0&&segmentDistanceSq(x,z,r.points[i-1],p)<2.5)))continue;
        const solids=world.solid?.query([x-.35,z-.35,x+.35,z+.35])||[];
        if(solids.some(g=>g!==f&&g.kind==="building"&&g.tags.building!=="roof"&&pointInPolygon(x,z,g.points)))continue;
        const score=Math.abs(x-cx);
        if(!best||score<best.score)best={x,z,y,score};
      }
      if(best)candidates.push(best);
    }
    if(candidates.length<2)continue;
    // Entire roof sits above the highest nearby railway clearance envelope,
    // including the short overhang on the track-facing side.
    let eave=Math.max(...candidates.map(p=>p.y+3.15));
    for(const r of world.railSupportRails||[]){
      if(r.tags.tunnel==="yes"||!r.heights)continue;
      for(let i=1;i<r.points.length;i++){
        const a=r.points[i-1],q=r.points[i];
        if(Math.max(a[0],q[0])<b[0]-2.3||Math.min(a[0],q[0])>b[2]+2.3||Math.max(a[1],q[1])<b[1]-2.3||Math.min(a[1],q[1])>b[3]+2.3)continue;
        eave=Math.max(eave,r.heights[i-1]+5.1,r.heights[i]+5.1);
      }
    }
    const roofY=x=>eave+.55*Math.max(0,1-Math.abs(x-cx)/half);
    const own=[];
    for(const p of candidates){
      const top=roofY(p.x);
      if(railSupportConflict(world,p.x,p.z,p.y,top,.15))continue;
      if(passages.some(v=>{
        const dx=p.x-v.a[0],dz=p.z-v.a[1],s=dx*v.ux+dz*v.uz,w=dx*v.uz-dz*v.ux;
        if(s<-.4||s>v.length+.4||Math.abs(w)>v.half+.25)return false;
        const y=v.ha+(v.hb-v.ha)*Math.max(0,Math.min(1,s/v.length));
        return top>=y-.35&&p.y<=y+v.height;
      }))continue;
      const col={kind:"stationColumn",id:f.osmId+":"+own.length,points:[p.x,p.z],base:p.y,top,radius:.14,
        bounds:[p.x-.2,p.z-.2,p.x+.2,p.z+.2]};
      own.push(col);
    }
    if(own.length<2)continue;
    // Split at the ridge so the rendered roof really is pitched.
    const top=[];
    // Triangulate the original footprint first; clip each triangle to the ridge.
    // Avoid joining disconnected concave pieces during clipping.
    const tris=ShapeUtils.triangulateShape(ring.map(p=>new Vector2(...p)),[]);
    for(const ids of tris)for(const side of [-1,1]){
      const tri=ids.map(i=>ring[i]),poly=[];
      for(let i=0;i<3;i++){
        const a=tri[i],q=tri[(i+1)%3],da=(a[0]-cx)*side,dq=(q[0]-cx)*side;
        if(da>=0)poly.push(a);
        if((da>=0)!==(dq>=0)){const t=da/(da-dq);poly.push([cx,a[1]+(q[1]-a[1])*t]);}
      }
      for(let i=1;i<poly.length-1;i++)for(const p of [poly[0],poly[i],poly[i+1]])top.push(p[0],roofY(p[0]),p[1]);
    }
    const fascia=[];
    for(let i=0;i<ring.length;i++){
      const a=ring[i],q=ring[(i+1)%ring.length],A=[a[0],roofY(a[0]),a[1]],B=[q[0],roofY(q[0]),q[1]],C=[q[0],roofY(q[0])-.18,q[1]],D=[a[0],roofY(a[0])-.18,a[1]];
      fascia.push(...A,...B,...C,...A,...C,...D);
    }
    const clippedTop=clipStationCanopy(top,passages),clippedFascia=clipStationCanopy(fascia,passages);
    if(!clippedTop.length)continue;
    f.stationCanopy=true;canopies.push({id:f.osmId,top:clippedTop,fascia:clippedFascia,eave,columns:own});
    for(const p of own){columns.push(p);world.solid?.add(p);}
  }
  world.stationCanopies=canopies;world.stationColumns=columns;
  return canopies;
}

// Where trains stop: the middle of each station's platforms (the station
// nodes name them; a platform belongs to the nearest within 250 m).
export function stationStops(data, platforms) {
  const stations = (data?.stations || []).map((s) => ({ name: s.name, at: project(s.at), pts: [] }));
  for (const p of platforms) {
    const c = p.ring.reduce((a, q) => [a[0] + q[0] / p.ring.length, a[1] + q[1] / p.ring.length], [0, 0]);
    let best = null;
    for (const s of stations) {
      const d = Math.hypot(s.at[0] - c[0], s.at[1] - c[1]);
      if (d < 250 && (!best || d < best.d)) best = { s, d };
    }
    if (best) best.s.pts.push(...p.ring);
  }
  return stations
    .filter((s) => s.pts.length)
    .map((s) => ({ name: s.name, at: s.pts.reduce((a, q) => [a[0] + q[0] / s.pts.length, a[1] + q[1] / s.pts.length], [0, 0]) }));
}
