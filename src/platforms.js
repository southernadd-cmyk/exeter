// Railway platforms from OpenStreetMap, at their real level: UK platforms
// stand 915 mm above the rail (Network Rail standard), with the edge about
// 1.45 m from the track centre. Platforms mapped as areas keep their outline;
// platforms mapped as a line along the edge become a strip from that edge
// away from the track.
import { ShapeUtils, Vector2 } from "three";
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
export const STATION_STAIRS = new Set(["way/49401194","way/49401195","way/215482621","way/215482632","way/546542388","way/546542389"]);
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
    for(let i=0;i<count;i++){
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
  const index=new SpatialIndex(48);
  for(const p of out)index.add(p);
  world.roadParapets=out;
  world.parapetsNear=(x,z,r)=>index.query([x-r,z-r,x+r,z+r]);
}

export function stationStairAt(world,x,z,y) {
  if(y===null||!Number.isFinite(y))return null;
  let best=null;
  for(const s of world.stationStairIndex?.query([x,z,x,z])||[])for(const t of s.treads){
    const dx=t.b[0]-t.a[0],dz=t.b[1]-t.a[1],l2=dx*dx+dz*dz;
    const u=((x-t.a[0])*dx+(z-t.a[1])*dz)/l2;
    if(u< -1e-7||u>1+1e-7)continue;
    if(Math.abs((x-t.a[0])*dz-(z-t.a[1])*dx)>s.half*Math.sqrt(l2))continue;
    if(Math.abs(t.y-y)>.8)continue;
    if(best===null||Math.abs(t.y-y)<Math.abs(best-y))best=t.y;
  }
  return best;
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
