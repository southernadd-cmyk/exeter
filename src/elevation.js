import { hash, lineDistanceSq, segmentDistanceSq, SpatialIndex, pointInPolygon, circleTouchesPolygon } from "./geo.js";
import { fillGaps, isWall } from "./walls.js";
import { platformAt, stationStairAt, STATION_STAIRS } from "./platforms.js";
import { attachRailClearance } from "./railClearance.js";
import { prepareRailFences } from "./railCorridor.js";
import { correctRailDecks, auditRailDeck } from "./railDecks.js";

// Fallback when a building was not measurable in the LIDAR survey.
export function estimatedHeight(feature) {
  const t = feature.tags;
  return Math.min(
    120,
    Math.max(
      2.5,
      Number.parseFloat(t.height) ||
        Number.parseFloat(t["building:levels"]) * 3 + 1 ||
        (t.building === "cathedral"
          ? 23
          : ["garage", "garages", "shed"].includes(t.building)
            ? 3.2
            : t.building === "house" || t.building === "semidetached_house"
              ? 7.5
              : 7.5 + (hash(feature.id) % 5)),
    ),
  );
}

const isBridge = (t) => Boolean(t.bridge && t.bridge !== "no");
const isTunnel = (t) =>
  Boolean((t.tunnel && t.tunnel !== "no") || t.covered === "yes");

function cumulative(points) {
  const d = [0];
  for (let i = 1; i < points.length; i++)
    d.push(
      d[i - 1] +
        Math.hypot(
          points[i][0] - points[i - 1][0],
          points[i][1] - points[i - 1][1],
        ),
    );
  return d;
}

// Attach measured heights. Every feature gets a `base` (metres AOD); buildings
// get a measured `height` tag where the survey shows one; roads and rails get
// per-vertex `heights`, with bridges and tunnels graded between their ends
// because the bare-earth model removes decks and follows the hill above tunnels.
export function applyElevation(world, terrain, elevation) {
  const measured = elevation?.buildings || {},
    trees = elevation?.trees || {},
    decks = elevation?.bridges || {};
  let surveyed = 0;
  const walls = elevation?.walls || {};
  for (const f of world.features) if (isWall(f)) f.wallTops = fillGaps(walls[f.osmId]);
  for (const f of world.features) {
    if (f.kind === "building") {
      const m = measured[f.osmId];
      let ground, lowest, top;
      if (m) {
        [ground, lowest] = m;
        top = m[2];
      } else {
        const ring = f.points[0];
        const hs = ring.map(([x, z]) => terrain.heightAt(x, z)).sort((a, b) => a - b);
        lowest = hs[0];
        ground = hs[Math.floor(hs.length * 0.1)];
      }
      // Walls start at the lowest point of the outline so a building on a
      // slope never floats; the roof keeps its measured absolute level.
      f.base = lowest - 0.15;
      const above = top ?? estimatedHeight(f);
      f.measured = top != null;
      if (f.measured) surveyed++;
      f.tags.height = String(Math.max(2.5, ground + above - f.base));
      f.top = f.base + Number(f.tags.height);
      if (top != null && m[3] != null && !f.tags["roof:height"]) {
        const rise = top - m[3];
        if (rise > 0.8 && rise < top * 0.7 && f.tags["roof:shape"] !== "flat")
          f.tags["roof:height"] = String(rise);
        else if (rise <= 0.6 && !f.tags["roof:shape"])
          f.tags["roof:shape"] = "flat";
      }
    } else if (f.kind === "road" || f.kind === "rail" || f.kind === "stream") {
      const ground = f.points.map(([x, z]) => terrain.heightAt(x, z));
      if (isBridge(f.tags) || isTunnel(f.tags)) {
        const d = cumulative(f.points),
          total = d.at(-1) || 1,
          a = ground[0],
          b = ground.at(-1);
        f.heights = d.map((s) => a + ((b - a) * s) / total);
        // Bridge decks: measured from the LIDAR surface model where it shows
        // them; otherwise graded between the ends and kept clear of the ground.
        const deck = isBridge(f.tags) && decks[f.osmId];
        if (deck && deck.length === f.points.length) {
          f.heights = f.heights.map((h, i) => (deck[i] != null ? Math.max(deck[i], ground[i] + 0.2) : Math.max(h, ground[i] + 1.5)));
          f.deckMeasured = true;
        } else if (isBridge(f.tags)) f.heights = f.heights.map((h, i) => Math.max(h, ground[i] + 1.5));
        f.cumulative = d;
      } else f.heights = ground;
      f.base = Math.min(...f.heights);
    } else if (f.polygon) {
      f.base = terrain.heightAt(f.points[0][0][0], f.points[0][0][1]);
    } else if (Array.isArray(f.points[0])) {
      f.base = terrain.heightAt(f.points[0][0], f.points[0][1]);
    } else {
      f.base = terrain.heightAt(f.points[0], f.points[1]);
      if (f.kind === "tree" && trees[f.osmId] && !f.tags.height)
        f.tags.height = String(trees[f.osmId]);
    }
  }
  const rails = world.features.filter((f) => f.kind === "rail" && f.heights);
  world.railSupportRails = rails;
  fixPortals(rails);
  levelParallelDecks(rails.filter((f) => isBridge(f.tags)));
  gradeRails(rails);
  world.railPortals = railwayPortals(rails);
  carveCuttings(rails, terrain);
  carvePortalThroats(world.railPortals,terrain);
  attachRailClearance(world);
  const roads = world.features.filter((f) => f.kind === "road" && f.heights);
  correctStationRoofReturn(roads,world.features,terrain,decks);
  world.railDeckAudit = correctRailDecks(roads, rails, roadDeckHalfWidth, roadDeckEdge);
  gradeRoadApproaches(roads, terrain);
  // Recheck after shared approach nodes have been reconciled.
  for(const report of world.railDeckAudit){
    const road=roads.find(f=>f.osmId===report.road);
    report.after=auditRailDeck(road,rails,roadDeckHalfWidth,roadDeckEdge).minClearance;
  }
  gradeGuildhallRamp(roads, terrain, decks);
  world.carParkRoads = gradeGuildhallAccess(roads, terrain);
  const parkingBuilding=world.features.find(f=>f.osmId==="way/522644781");
  const parkingObstacles=parkingBuilding ? world.solid.query(parkingBuilding.bounds) : [];
  world.carParkBayRows = parkingBayRows(world.carParkRoads,parkingBuilding,parkingObstacles);
  world.carParkRoads.push(...world.carParkBayRows);
  world.terrain = terrain;
  world.railFences = prepareRailFences(world,terrain);
  world.surveyedBuildings = surveyed;
  world.bridges = world.features.filter(
    (f) => (f.kind === "road" || f.kind === "rail") && isBridge(f.tags),
  );
  const index = new SpatialIndex(48);
  world.roadApproaches = world.features.filter((f) => f.raisedApproach);
  for (const f of [...world.bridges, ...world.roadApproaches]) index.add(f);
  world.bridgesNear = (x, z) => index.query([x - 1, z - 1, x + 1, z + 1]);
  const parapets = new SpatialIndex(48);
  world.roadParapets = [];
  for (const f of [...world.bridges, ...world.roadApproaches]) {
    if (f.kind !== "road" || f.carParkInternal) continue;
    for (const segment of roadParapets(f, terrain)) {
      world.roadParapets.push(segment);
      parapets.add(segment);
    }
  }
  for(const segment of [...parkingGuardrails(world.carParkRoads),...parkingBayEndGuards(world.carParkBayRows)]) {
    world.roadParapets.push(segment);
    parapets.add(segment);
  }
  world.parapetsNear = (x, z, r) => parapets.query([x-r, z-r, x+r, z+r]);
}

// St Davids south footbridge terminates in the covered station staircase.
 // The final DSM return is from the station roof rather than the deck.
 // Identify this exact anomalous sample before the normal rail headroom solve.
export function correctStationRoofReturn(roads,features,terrain,decks){
  const f=roads.find(f=>f.osmId==="way/215482627");
  const station=features.find(f=>f.osmId==="way/28602973");
  const measured=decks["way/215482627"];
  if(!f||!station||f.points.length!==3||measured?.length!==3||!measured.every(Number.isFinite))return;
  const [a,b,c]=measured;
  if(Math.abs(b-a)>2||c-b<3||Math.abs(c-station.top)>1.5)return;
  const d0=Math.hypot(f.points[1][0]-f.points[0][0],f.points[1][1]-f.points[0][1]);
  const d1=Math.hypot(f.points[2][0]-f.points[1][0],f.points[2][1]-f.points[1][1]);
  if(d0<1||d1<1)return;
  const slope=Math.max(-.03,Math.min(.03,(b-a)/d0));
  const y=Math.max(b+slope*d1,terrain.heightAt(...f.points[2])+.2);
  if(y>=f.heights[2]-1)return;
  f.stationRoofReturn={raw:c,corrected:y};
  f.heights[2]=y;
  f.base=Math.min(...f.heights);
}

// Join the surveyed bridge ends to the actual connected roads. Propagate
// the required elevation along shared road nodes, never across an unrelated
// road below a crossing. Sample long approach segments so the ramp runs
// back into the terrain instead of extending as a floating slab.
export function gradeRoadApproaches(roads, terrain) {
  const grade = 0.12;
  const nodes = new Map();
  const node = (p) => {
    const k = `${Math.round(p[0] * 20)},${Math.round(p[1] * 20)}`;
    if (!nodes.has(k)) nodes.set(k, { h: terrain.heightAt(...p), links: [] });
    return nodes.get(k);
  };
  const approaches = roads.filter((f) => !isBridge(f.tags) && !isTunnel(f.tags) && !GUILDHALL_ACCESS_IDS.has(f.osmId) && !STATION_STAIRS.has(f.osmId));
  // Do not propagate an elevated car-park deck onto the public street network.
  const bridges = roads.filter((f) => isBridge(f.tags) && !isGuildhallRamp(f));
  for (const f of approaches)
    for (let i = 1; i < f.points.length; i++) {
      const a = node(f.points[i - 1]), b = node(f.points[i]);
      const d = Math.hypot(f.points[i][0] - f.points[i - 1][0], f.points[i][1] - f.points[i - 1][1]);
      a.links.push([b, d]); b.links.push([a, d]);
    }
  const seeds = new Set();
  for (const f of bridges)
    for (const i of [0, f.points.length - 1]) {
      const n = node(f.points[i]);
      n.h = Math.max(n.h, f.heights[i]);
      seeds.add(n);
    }
  const heap = new MaxHeap([...seeds].map((n) => [n.h, n]));
  while (heap.size) {
    const [h, n] = heap.pop();
    if (h < n.h || n.done) continue;
    n.done = true;
    for (const [m, d] of n.links) {
      const floor = h - grade * d;
      if (floor > m.h && !m.done) {
        m.h = floor;
        heap.push([floor, m]);
      }
    }
  }
  for (const f of bridges) {
    for (const i of [0, f.points.length - 1]) f.heights[i] = node(f.points[i]).h;
    f.base = Math.min(...f.heights);
  }
  for (const f of approaches) {
    const lifted = f.points.map((p, i) => node(p).h > f.heights[i] + 0.01);
    if (!lifted.some(Boolean)) continue;
    const points = [f.points[0]], heights = [Math.max(f.heights[0], node(f.points[0]).h)];
    for (let i = 1; i < f.points.length; i++) {
      const a = f.points[i - 1], b = f.points[i];
      const ha = Math.max(f.heights[i - 1], node(a).h), hb = Math.max(f.heights[i], node(b).h);
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const steps = lifted[i - 1] || lifted[i] ? Math.max(1, Math.ceil(d / 2)) : 1;
      for (let k = 1; k < steps; k++) {
        const t = k / steps, p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        points.push(p);
        heights.push(Math.max(terrain.heightAt(...p), ha - grade * d * t, hb - grade * d * (1 - t)));
      }
      points.push(b); heights.push(hb);
    }
    f.points = points;
    f.heights = heights;
    f.base = Math.min(...heights);
    f.raisedApproach = true;
  }
}

// Exact mapped service ways at the Guildhall car park, Paul Street.
// DSM samples at either end appear to include adjacent building roofs.
// Retain the interior surveyed ramp samples and extrapolate the final
// short section from the observed slope rather than the roof return.
const GUILDHALL_RAMP_IDS = new Set(["way/191449774", "way/1303736885"]);
export const isGuildhallRamp = f => GUILDHALL_RAMP_IDS.has(f.osmId);
export function gradeGuildhallRamp(roads, terrain, decks) {
  const a = roads.find(f => f.osmId === "way/191449774");
  const b = roads.find(f => f.osmId === "way/1303736885");
  if (!a || !b) return;
  const A = decks[a.osmId], B = decks[b.osmId];
  if (A?.length !== a.points.length || B?.length !== b.points.length ||
      A.length < 3 || B.length !== 3 || ![...A,...B].every(Number.isFinite)) return;
  const da = cumulative(a.points), db = cumulative(b.points);
  const joint = (A.at(-1) + B[0]) / 2;
  const slope = Math.max(0, Math.min(.12, (B[1] - joint) / (db[1] || 1)));
  // Meet the low covered approach at the ramp mouth. If the terrain
  // sample is itself above the interior survey, use the observed slope.
  const entry = Math.min(terrain.heightAt(...a.points[0]), A[1]);
  const ah = [entry, ...A.slice(1,-1), joint];
  for (let i=1; i<ah.length; i++) ah[i] = Math.max(ah[i-1], ah[i]);
  const bh = [ah.at(-1), Math.max(ah.at(-1), B[1]), Math.max(ah.at(-1), B[1]) + slope * (db.at(-1)-db[1])];
  for (const [f,heights,d] of [[a,ah,da],[b,bh,db]]) {
    f.heights = heights;
    f.base = Math.min(...heights);
    f.cumulative = d;
    f.deckMeasured = true;
    f.carParkRamp = true;
  }
}

// The bundled OSM snapshot explicitly connects three parking loops by
// short service roads. Their internal elevations are estimates, not DSM
// roof heights. Keep all endpoints identical at the shared mapped nodes.
const GUILDHALL_LEVELS = ["way/191449761", "way/1303736883", "way/1303736881"];
const GUILDHALL_LINKS = ["way/1303736884", "way/1303736882", "way/1303736880"];
const GUILDHALL_ENTRY = "way/64880057";
const GUILDHALL_ACCESS_IDS = new Set([...GUILDHALL_LEVELS,...GUILDHALL_LINKS,GUILDHALL_ENTRY,"way/1303736878"]);
const GUILDHALL_BUILDINGS = new Set(["way/7972912","way/522644781","way/1303738410"]);
export function gradeGuildhallAccess(roads, terrain) {
  const byId = new Map(roads.map(f => [f.osmId,f]));
  const a = byId.get("way/191449774"), b = byId.get("way/1303736885");
  if (!a?.carParkRamp || !b?.carParkRamp ||
      ![...GUILDHALL_LEVELS,...GUILDHALL_LINKS,GUILDHALL_ENTRY].every(id => byId.has(id))) return [];
  const first = b.heights.at(-1), levels = [first,first+2.6,first+5.2];
  const result = [a,b];
  const set = (id,start,end,internal=true) => {
    const f = byId.get(id);
    if (!f) return;
    const d = cumulative(f.points), total = d.at(-1) || 1;
    f.heights = d.map(s => start+(end-start)*s/total);
    f.base = Math.min(...f.heights);
    f.cumulative = d;
    f.carParkInternal = internal;
    f.carParkAccess = true;
    f.raisedApproach = true;
    result.push(f);
  };
  const entry = byId.get(GUILDHALL_ENTRY);
  set(GUILDHALL_ENTRY,terrain.heightAt(...entry.points[0]),a.heights[0],false);
  // Link 6884 runs into level 1; 6882 climbs from 1 to 2; 6880 from 2 to 3.
  set(GUILDHALL_LINKS[0],first,first);
  set(GUILDHALL_LINKS[1],levels[0],levels[1]);
  set(GUILDHALL_LINKS[2],levels[1],levels[2]);
  GUILDHALL_LEVELS.forEach((id,i)=>set(id,levels[i],levels[i]));
  set("way/1303736878",levels[2],levels[2]);
  return result;
}

// Select the nearest reachable parking surface, rather than the highest
// overlapping deck. A street underneath cannot snap up to a parking floor.
export function carParkSurfaceAt(world,x,z,y=null,margin=0) {
  let best=null, score=Infinity;
  for (const f of world.carParkRoads || []) {
    const half=roadDeckHalfWidth(f)+margin;
    for(let i=1;i<f.points.length;i++){
      const a=f.points[i-1],b=f.points[i],dx=b[0]-a[0],dz=b[1]-a[1],l2=dx*dx+dz*dz;
      if(!l2)continue;
      const raw=((x-a[0])*dx+(z-a[1])*dz)/l2;
      if((i===1&&raw<-.01/Math.sqrt(l2))||(i===f.points.length-1&&raw>1+.01/Math.sqrt(l2)))continue;
      const t=Math.max(0,Math.min(1,raw)),d=Math.hypot(x-a[0]-dx*t,z-a[1]-dz*t);
      if(d>half)continue;
      const h=f.heights[i-1]+(f.heights[i]-f.heights[i-1])*t;
      if(y!==null&&Math.abs(h-y)>1.25)continue;
      const s=y===null?d:Math.abs(h-y)*4+d;
      if(s<score){score=s;best=h;}
    }
  }
  return best;
}
export function carParkPassage(world,building,x,z,y,r=0){
  return GUILDHALL_BUILDINGS.has(building.osmId)&&y!==null&&
    carParkSurfaceAt(world,x,z,y,Math.min(r,.5))!==null;
}

// Approximate marked parking rows beside the mapped level loops. No bay
// survey is bundled: only add rectangular rows which fit the real building
// footprint and stay clear of other lanes on the same level.
export function parkingBayRows(roads,building,obstacles=[]){
  if(!building?.points?.length)return [];
  const rows=[], bayWidth=2.5,depth=5.0,overlap=.8;
  for(const [level,id] of GUILDHALL_LEVELS.entries()){
    const f=roads.find(g=>g.osmId===id);
    if(!f)continue;
    let best=null;
    const y=f.heights[0],half=roadDeckHalfWidth(f),inner=half-overlap,outer=half+depth;
    for(let i=1;i<f.points.length;i++){
      const a=f.points[i-1],b=f.points[i],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
      if(len<15)continue;
      for(const side of [-1,1]){
        const ux=dx/len,uz=dz/len,nx=side*uz,nz=-side*ux;
        const at=(t,o)=>[a[0]+ux*t+nx*o,a[1]+uz*t+nz*o];
        let start=null,count=0;
        const clear=(t,o)=>{
          const p=at(t,o);
          if(!pointInPolygon(...p,building.points))return false;
          // The car park overlaps smaller, independently mapped structures.
          // Do not disable their collisions: leave a vehicle-sized clearance.
          if(obstacles.some(g=>{
            if(g.kind==="building"){
              if(GUILDHALL_BUILDINGS.has(g.osmId)||["roof","bridge"].includes(g.tags.building)||
                 Number.parseFloat(g.tags.layer)<0||(g.top!==undefined&&y>g.top))return false;
              return circleTouchesPolygon(...p,1.25,g.points);
            }
            if(g.kind==="tree"||g.kind==="statue")return Math.hypot(p[0]-g.points[0],p[1]-g.points[1])<1.7;
            if(g.kind==="barrier")return lineDistanceSq(...p,g.points)<1.7**2;
            return false;
          }))return false;
          return !roads.some(g=>g.points.slice(1).some((q,k)=>{
            if(g===f&&k===i-1)return false;
            const u=g.points[k],vx=q[0]-u[0],vz=q[1]-u[1],l2=vx*vx+vz*vz;
            if(!l2)return false;
            const s=Math.max(0,Math.min(1,((p[0]-u[0])*vx+(p[1]-u[1])*vz)/l2));
            const h=g.heights[k]+(g.heights[k+1]-g.heights[k])*s;
            return Math.abs(h-y)<1.25&&segmentDistanceSq(...p,u,q)<(roadDeckHalfWidth(g)+.8)**2;
          }));
        };
        for(let t=6;t+bayWidth<=len-6;t+=bayWidth){
          const ok=Array.from({length:6},(_,k)=>t+bayWidth*k/5).every(s=>Array.from({length:13},(_,k)=>inner+(outer-inner)*k/12).every(o=>clear(s,o)));
          if(!ok){start=null;count=0;continue;}
          if(start===null)start=t;
          count++;
          if(count>=3&&(!best||count>best.count)){
            const end=t+bayWidth,mid=(inner+outer)/2;
            const points=[at(start,mid),at(end,mid)];
            best={kind:"road",osmId:"parking-bays-"+(level+1),tags:{highway:"service"},points,heights:[y,y],
              width:outer-inner-.5,carParkInternal:true,carParkAccess:true,carParkBayRow:true,
              count,level:level+1,inner:[at(start,inner),at(end,inner)],outer:[at(start,outer),at(end,outer)]};
          }
          if(count>=12){start=null;count=0;}
        }
      }
    }
    if(best)rows.push(best);
  }
  return rows;
}
export function parkingBayEndGuards(rows){
  return rows.flatMap(f=>[0,1].map(i=>{
    const b=f.outer[i],q=f.inner[i],d=Math.hypot(b[0]-q[0],b[1]-q[1]);
    const a=[q[0]+(b[0]-q[0])*1.2/d,q[1]+(b[1]-q[1])*1.2/d],y=f.heights[0];
    return {kind:"bridgeParapet",a,b,ha:y,hb:y,center:[(f.points[0][0]+f.points[1][0])/2,(f.points[0][1]+f.points[1][1])/2],style:"parkingGuard",
      bounds:[Math.min(a[0],b[0])-.25,Math.min(a[1],b[1])-.25,Math.max(a[0],b[0])+.25,Math.max(a[1],b[1])+.25]};
  }));
}

// Short internal guard segments follow the actual lane edge. Leave openings
// where another reachable lane meets it; an overlapping floor is NOT a junction.
export function parkingGuardrails(roads) {
  const out=[];
  const lerp=(a,b,t)=>a+(b-a)*t;
  const segments=roads.flatMap(f=>f.points.slice(1).map((b,k)=>({
    f,k,a:f.points[k],b,ha:f.heights[k],hb:f.heights[k+1]
  })));
  for(const f of roads.filter(f=>f.carParkInternal)){
    const P=f.points,H=f.heights,half=Math.max(.25,roadDeckHalfWidth(f)-.22);
    for(const side of [-1,1]){
      const edge=roadDeckEdge(P,side,half);
      for(let k=0;k<P.length-1;k++){
        const a=edge[k],b=edge[k+1],len=Math.hypot(b[0]-a[0],b[1]-a[1]);
        if(len<.01)continue;
        const n=Math.ceil(len/.65);
        const at=t=>[lerp(a[0],b[0],t),lerp(a[1],b[1],t)];
        for(let i=0;i<n;i++){
          const t0=i/n,t1=(i+1)/n,t=(t0+t1)/2,[x,z]=at(t),h=lerp(H[k],H[k+1],t);
          const open=segments.some(g=>{
            if(g.f===f&&Math.abs(g.k-k)<=1)return false;
            const dx=g.b[0]-g.a[0],dz=g.b[1]-g.a[1],l2=dx*dx+dz*dz;
            if(!l2)return false;
            const u=Math.max(0,Math.min(1,((x-g.a[0])*dx+(z-g.a[1])*dz)/l2));
            return Math.abs(lerp(g.ha,g.hb,u)-h)<.8&&
              Math.hypot(x-g.a[0]-dx*u,z-g.a[1]-dz*u)<roadDeckHalfWidth(g.f)+.75;
          });
          if(open)continue;
          const q=at(t0),r=at(t1);
          out.push({kind:"bridgeParapet",a:q,b:r,ha:lerp(H[k],H[k+1],t0),hb:lerp(H[k],H[k+1],t1),
            center:[lerp(P[k][0],P[k+1][0],t),lerp(P[k][1],P[k+1][1],t)],style:"parkingGuard",
            bounds:[Math.min(q[0],r[0])-.25,Math.min(q[1],r[1])-.25,Math.max(q[0],r[0])+.25,Math.max(q[1],r[1])+.25]});
        }
      }
    }
  }
  return out;
}

// Illustrative floor identifiers on the mapped lanes, not invented parking
// bays. A long straight segment provides room and avoids the junction mouths.
export function parkingSigns(roads){
  const out=[];
  const labels=[[GUILDHALL_ENTRY,"P  GUILDHALL"],...GUILDHALL_LEVELS.map((id,i)=>[id,"LEVEL "+(i+1)])];
  for(const [id,label] of labels){
    const f=roads.find(g=>g.osmId===id);
    if(!f)continue;
    let best=null;
    for(let i=1;i<f.points.length;i++){
      const a=f.points[i-1],b=f.points[i],dx=b[0]-a[0],dz=b[1]-a[1],l=Math.hypot(dx,dz);
      if(l<8||best&&best.length>=l)continue;
      best={label,x:(a[0]+b[0])/2,z:(a[1]+b[1])/2,y:(f.heights[i-1]+f.heights[i])/2,
        ux:dx/l,uz:dz/l,slope:(f.heights[i]-f.heights[i-1])/l,length:l,width:Math.min(f.width-.5,4.2),entry:id===GUILDHALL_ENTRY};
    }
    if(best&&best.width>1)out.push(best);
  }
  return out;
}

// Keep the collision surface as wide as the visible road deck, including pavements.
export function roadDeckHalfWidth(f) {
  if (isGuildhallRamp(f) || f.carParkAccess) return f.width / 2 + 0.25; // no invented pavement
  return f.width / 2 + (f.tags.highway?.match(/foot|path|cycle|steps/) ? 0.3 : 1.6);
}

// Shared physical and rendered parapet centre lines. Miter adjacent
// segments at bends, bounded to avoid spikes at tight corners.
// Named OSM records select original, reference-inspired details.
export function bridgeParapetStyle(tags) {
  const name = (tags.name || "").toLowerCase();
  if (name === "iron bridge") return "iron";
  if (name === "exe bridges") return "concrete";
  if (name.includes("miller") && name.includes("crossing")) return "modern";
  if (name.includes("trew") && name.includes("suspension")) return "suspension";
  if (name === "new north road" || name === "queen street") return "masonry";
  return "stone";
}
// Shared cross sections for road deck edges and inset parapets.
export function roadDeckEdge(P,side,half){
  return P.map((p,i)=>{
    const normal=(a,b)=>{
      const dx=b[0]-a[0],dz=b[1]-a[1],l=Math.hypot(dx,dz);
      return l>1e-8?[dz/l,-dx/l]:null;
    };
    let a=null,b=null;
    for(let j=i-1;j>=0&&!a;j--)a=normal(P[j],p);
    for(let j=i+1;j<P.length&&!b;j++)b=normal(p,P[j]);
    const n=a||b||[0,0],m=b||n;
    const x=n[0]+m[0],z=n[1]+m[1],l=Math.hypot(x,z);
    const u=l>.01?[x/l,z/l]:n;
    const scale=half/Math.max(.65,u[0]*n[0]+u[1]*n[1]);
    return [p[0]+side*u[0]*scale,p[1]+side*u[1]*scale];
  });
}
export function roadParapets(f, terrain) {
  const P = f.points, H = f.heights;
  if (!H || P.length < 2) return [];
  const half = Math.max(0.25, roadDeckHalfWidth(f) - 0.22);
  const out=[];
  for(const side of [-1,1]){
    const edge=roadDeckEdge(P,side,half);
    for(let i=1;i<P.length;i++){
      if(Math.hypot(P[i][0]-P[i-1][0],P[i][1]-P[i-1][1])<1e-8)continue;
      const a=edge[i-1],b=edge[i];
      if(!isBridge(f.tags) && Math.max(H[i-1]-terrain.heightAt(...a),H[i]-terrain.heightAt(...b))<0.65)continue;
      const center=[(P[i-1][0]+P[i][0])/2,(P[i-1][1]+P[i][1])/2];
      out.push({kind:"bridgeParapet",roadId:f.osmId,a,b,ha:H[i-1],hb:H[i],center, style: isGuildhallRamp(f) ? "carPark" : bridgeParapetStyle(f.tags),
        bounds:[Math.min(a[0],b[0])-.25,Math.min(a[1],b[1])-.25,Math.max(a[0],b[0])+.25,Math.max(a[1],b[1])+.25]});
    }
  }
  return out;
}

// Railways climb gently (Exeter's steepest, St Davids to Central, is about
// 1 in 37). Around railway bridges the ground model often dips under the
// track (the gap a short bridge spans, a deck that read the road below), so
// within 40 m of a mapped railway bridge the track is lifted until it never
// falls faster than 3% from its neighbours. Heights are only ever raised;
// track elsewhere keeps the measured ground.
const RAIL_GRADE = 0.03,
  DECK_GRADE = 0.01; // along a bridge deck itself

// At a tunnel mouth the bare-earth model reads the hillside above the portal,
// not the track going in (Blackboy Tunnel's east portal read 6 m high). Where
// the ground at a portal stands more than 1 m above the approach track 15 m or
// more outside, the portal takes the approach level and the tunnel is graded
// again between its corrected ends.
function fixPortals(rails) {
  const k = (p) => `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;
  const at = new Map();
  for (const f of rails)
    f.points.forEach((p, i) => {
      if (!at.has(k(p))) at.set(k(p), []);
      at.get(k(p)).push([f, i]);
    });
  let fixed = 0;
  for (const f of rails) {
    if (!isTunnel(f.tags)) continue;
    let changed = false;
    for (const end of [0, f.points.length - 1]) {
      for (const [g, i] of at.get(k(f.points[end])) || []) {
        if (g === f || isTunnel(g.tags) || isBridge(g.tags)) continue;
        const step = i === 0 ? 1 : -1;
        let d = 0,
          j = i;
        while (j + step >= 0 && j + step < g.points.length && d < 15) {
          j += step;
          d += Math.hypot(g.points[j][0] - g.points[j - step][0], g.points[j][1] - g.points[j - step][1]);
        }
        if (d < 15) continue;
        const approach = g.heights[j];
        if (f.heights[end] - approach <= 1) continue;
        // Portal and the outside track up to the approach point.
        for (let m = i; m !== j; m += step) g.heights[m] = Math.min(g.heights[m], approach);
        f.heights[end] = approach;
        changed = true;
        fixed++;
      }
    }
    if (changed) {
      const d = f.cumulative,
        total = d.at(-1) || 1,
        a = f.heights[0],
        b = f.heights.at(-1);
      f.heights = d.map((s) => a + ((b - a) * s) / total);
    }
  }
  for (const f of rails) f.base = Math.min(...f.heights);
  return fixed;
}

// Track running below the ground grid (approaching a tunnel, or a cutting
// narrower than the 4 m grid can hold) gets its cutting carved into the
// terrain: flat 2.5 m either side of the track, then 1:1 side slopes.
function carveCuttings(rails, terrain) {
  const { data, width, height, x0, z0, step } = terrain;
  if (!data || width < 3) return 0;
  let carved = 0;
  for (const f of rails) {
    if (isTunnel(f.tags) || isBridge(f.tags)) continue;
    for (let i = 1; i < f.points.length; i++) {
      const a = f.points[i - 1],
        b = f.points[i],
        ha = f.heights[i - 1],
        hb = f.heights[i];
      const deep = Math.max(terrain.heightAt(...a) - ha, terrain.heightAt(...b) - hb);
      if (deep < 0.5) continue;
      const reach = 2.5 + deep + step;
      const gx0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - reach - x0) / step)),
        gx1 = Math.min(width - 1, Math.ceil((Math.max(a[0], b[0]) + reach - x0) / step)),
        gz0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - reach - z0) / step)),
        gz1 = Math.min(height - 1, Math.ceil((Math.max(a[1], b[1]) + reach - z0) / step));
      const dx = b[0] - a[0],
        dz = b[1] - a[1],
        len2 = dx * dx + dz * dz || 1;
      for (let gz = gz0; gz <= gz1; gz++)
        for (let gx = gx0; gx <= gx1; gx++) {
          const x = x0 + gx * step,
            z = z0 + gz * step,
            t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / len2)),
            d = Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t),
            target = ha + (hb - ha) * t - 0.1 + Math.max(0, d - 2.5);
          const k = gz * width + gx;
          if (target < data[k]) {
            data[k] = target;
            carved++;
          }
        }
    }
  }
  return carved;
}

// Named, mapped hill tunnels only. Covered station tracks and building
// passages are not hillside tunnel portals. Pair parallel mouths facing the
// same direction, keeping each track's exact mouth and grade.
export function railwayPortals(rails){
  const ends=[];
  for(const f of rails){
    if(!isTunnel(f.tags)||!["St David's Tunnel","Blackboy Tunnel"].includes(f.tags.name))continue;
    for(const [i,j] of [[0,1],[f.points.length-1,f.points.length-2]]){
      const [x,z]=f.points[i],dx=x-f.points[j][0],dz=z-f.points[j][1],l=Math.hypot(dx,dz);
      if(l<.01)continue;
      const end={name:f.tags.name,x,z,y:f.heights[i],dx:dx/l,dz:dz/l,grade:(f.heights[j]-f.heights[i])/l};
      // Match the exposed continuation at the actual mouth, not a straight
      // extrapolation of the buried grade.
      let best=-Infinity;
      for(const g of rails){
        if(g===f||isTunnel(g.tags)||isBridge(g.tags)||!g.heights)continue;
        for(const [a,b] of [[0,1],[g.points.length-1,g.points.length-2]]){
          if(Math.hypot(g.points[a][0]-x,g.points[a][1]-z)>.2)continue;
          const vx=g.points[b][0]-x,vz=g.points[b][1]-z,n=Math.hypot(vx,vz);
          if(n<.01)continue;
          const dot=(vx*end.dx+vz*end.dz)/n;
          if(dot<.5||dot<=best)continue;
          best=dot;end.approachGrade=(g.heights[b]-g.heights[a])/n;
        }
      }
      ends.push(end);
    }
  }
  const used=new Set(),out=[];
  for(const e of ends){
    if(used.has(e))continue;
    const tracks=ends.filter(o=>!used.has(o)&&o.name===e.name&&Math.hypot(o.x-e.x,o.z-e.z)<7&&o.dx*e.dx+o.dz*e.dz>.9);
    tracks.forEach(o=>used.add(o));
    const mean=k=>tracks.reduce((s,o)=>s+o[k],0)/tracks.length;
    const x=mean("x"),z=mean("z"),dx=mean("dx"),dz=mean("dz"),l=Math.hypot(dx,dz)||1;
    const ux=dz/l,uz=-dx/l;
    const half=Math.max(...tracks.map(o=>Math.abs((o.x-x)*ux+(o.z-z)*uz)))+2.5;
    out.push({name:e.name,x,z,y:mean("y"),dx:dx/l,dz:dz/l,ux,uz,half,depth:7,tracks});
  }
  return out;
}
// Only exposed, level-compatible segments within the mapped mouth corridor
// receive explicit approach ballast. Keep unrelated tracks and bridges out.
export function portalApproachSegment(portals,a,b,ha,hb){
  const vx=b[0]-a[0],vz=b[1]-a[1],l=Math.hypot(vx,vz);
  if(l<.01)return false;
  return (portals||[]).some(p=>(p.tracks?.length?p.tracks:[p]).some(t=>{
    if(Math.abs(vx*t.dx+vz*t.dz)/l<.7)return false;
    return [[a,ha],[b,hb]].some(([q,h])=>{
      const dx=q[0]-t.x,dz=q[1]-t.z,d=dx*t.dx+dz*t.dz,side=Math.abs(dx*t.dz-dz*t.dx);
      return d>=-.2&&d<=14&&side<2.5&&Math.abs(h-(t.y+(t.approachGrade??-(t.grade??0))*d))<1.2;
    });
  }));
}

// The 4 m DTM cannot represent a vertical portal face. Excavate a short
// approach/throat only, keeping the tunnel's buried interior untouched.
// The renderer closes the far end with a recessed dark bore.
export function carvePortalThroats(portals,terrain){
  const {data,width,height,x0,z0,step}=terrain;
  if(!data||width<3)return;
  for(const p of portals){
    const reach=p.half+20;
    const gx0=Math.max(0,Math.floor((p.x-reach-x0)/step)),gx1=Math.min(width-1,Math.ceil((p.x+reach-x0)/step));
    const gz0=Math.max(0,Math.floor((p.z-reach-z0)/step)),gz1=Math.min(height-1,Math.ceil((p.z+reach-z0)/step));
    for(let iz=gz0;iz<=gz1;iz++)for(let ix=gx0;ix<=gx1;ix++){
      const x=x0+ix*step,z=z0+iz*step,dx=x-p.x,dz=z-p.z;
      const along=dx*p.dx+dz*p.dz,side=Math.abs(dx*p.ux+dz*p.uz);
      if(along>14+step||along<-p.depth-step*Math.SQRT2||side>p.half+step*Math.SQRT2+6)continue;
      // Grid interpolation can pull high bank vertices across the opening.
      // Keep one cell of margin around the bore and use the lowest nearby
      // track grade, including a conservative allowance for interpolation.
      const halo=step*Math.SQRT2;
      const floor=Math.min(...(p.tracks?.length?p.tracks:[p]).map(t=>{
        const d=(x-t.x)*t.dx+(z-t.z)*t.dz;
        const inward=Math.max(0,Math.min(p.depth,d<0?-d:0));
        const outward=Math.max(0,Math.min(14,d));
        const grade=t.grade??0,g=t.approachGrade??-grade;
        return t.y+grade*inward+g*outward-halo*Math.max(Math.abs(grade),Math.abs(g));
      }));
      const target=floor-.24+Math.max(0,side-p.half-halo)*1.4+
        Math.max(0,along-10-halo)*.8+Math.max(0,-along-p.depth-halo)*1.8;
      const k=iz*width+ix;
      data[k]=Math.min(data[k],target);
    }
  }
}

// Tracks side by side on one bridge share a deck: level each vertex with the
// higher of itself and the neighbouring track beside it (within 6 m).
function levelParallelDecks(decks) {
  for (let pass = 0; pass < 2; pass++)
    for (const f of decks)
      f.points.forEach(([x, z], i) => {
        for (const g of decks) {
          if (g === f) continue;
          for (let k = 1; k < g.points.length; k++) {
            const a = g.points[k - 1],
              b = g.points[k];
            if (segmentDistanceSq(x, z, a, b) > 36) continue;
            const dx = b[0] - a[0],
              dz = b[1] - a[1],
              t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))),
              h = g.heights[k - 1] + (g.heights[k] - g.heights[k - 1]) * t;
            if (Math.abs(h - f.heights[i]) < 3) f.heights[i] = Math.max(f.heights[i], h);
          }
        }
      });
}
function gradeRails(rails) {
  const nodes = new Map();
  const node = ([x, z]) => {
    const k = `${Math.round(x * 10)},${Math.round(z * 10)}`;
    if (!nodes.has(k)) nodes.set(k, { h: -Infinity, links: [], refs: [] });
    return nodes.get(k);
  };
  const near = rails.filter((f) => isBridge(f.tags)).flatMap((f) => f.points);
  const nearBridge = ([x, z]) => near.some((q) => Math.abs(q[0] - x) < 40 && Math.abs(q[1] - z) < 40 && Math.hypot(q[0] - x, q[1] - z) < 40);
  for (const f of rails)
    f.points.forEach((p, i) => {
      const n = node(p);
      n.free ||= nearBridge(p);
      n.h = Math.max(n.h, f.heights[i]);
      n.refs.push([f, i]);
      if (i) {
        const m = node(f.points[i - 1]),
          d = Math.hypot(p[0] - f.points[i - 1][0], p[1] - f.points[i - 1][1]);
        const grade = isBridge(f.tags) ? DECK_GRADE : RAIL_GRADE;
        n.links.push([m, d, grade]);
        m.links.push([n, d, grade]);
      }
    });
  // Highest first: each node lifts its neighbours to within the grade.
  // Entries are [height, node] snapshots: a node's height may rise while an
  // older entry for it is still queued.
  const heap = new MaxHeap([...nodes.values()].map((n) => [n.h, n]));
  while (heap.size) {
    const [h, n] = heap.pop();
    if (n.done || h < n.h) continue;
    n.done = true;
    for (const [m, d, grade] of n.links) {
      const floor = n.h - grade * d;
      if (!m.done && m.free && floor > m.h) {
        m.h = floor;
        heap.push([floor, m]);
      }
    }
  }
  let lifted = 0;
  for (const n of nodes.values())
    for (const [f, i] of n.refs)
      if (n.h > f.heights[i] + 1e-4) {
        f.heights[i] = n.h;
        lifted++;
      }
  for (const f of rails) f.base = Math.min(...f.heights);
  return lifted;
}
class MaxHeap {
  constructor(items) {
    this.a = [];
    for (const x of items) this.push(x);
  }
  get size() {
    return this.a.length;
  }
  push(x) {
    const a = this.a;
    a.push(x);
    for (let i = a.length - 1; i > 0; ) {
      const p = (i - 1) >> 1;
      if (a[p][0] >= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.a,
      top = a[0],
      last = a.pop();
    if (a.length) {
      a[0] = last;
      for (let i = 0; ; ) {
        const l = 2 * i + 1,
          r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] > a[m][0]) m = l;
        if (r < a.length && a[r][0] > a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

// Height of the drivable surface at (x, z) for something currently at level y:
// a bridge deck if one is underneath and within reach, otherwise the ground.
export function surfaceHeight(world, x, z, y = null, pedestrian = false) {
  if(pedestrian){const stair=stationStairAt(world,x,z,y);if(stair!==null)return stair;}
  const ground = world.terrain.heightAt(x, z);
  const parking = carParkSurfaceAt(world,x,z,y);
  if (parking !== null && (y !== null || parking > ground)) return parking;
  let best = ground;
  for (const f of world.bridgesNear?.(x, z) || []) {
    if (world.carParkRoads?.includes(f)) continue;
    const half = f.kind === "rail" ? 2.8 : roadDeckHalfWidth(f);
    let nearest = Infinity, level = null;
    for (let i = 1; i < f.points.length; i++) {
      const a = f.points[i - 1], b = f.points[i];
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (!len) continue;
      const raw = ((x - a[0]) * dx + (z - a[1]) * dz) / (len * len);
      // Do not extend a deck beyond its terminal cross-section: that would
      // let a car climb onto it before the ramp actually reaches the end.
      if (f.kind === "road" && ((i === 1 && raw < -0.01 / len) || (i === f.points.length - 1 && raw > 1 + 0.01 / len))) continue;
      const t = Math.max(0, Math.min(1, raw));
      const d = (x - a[0] - dx * t) ** 2 + (z - a[1] - dz * t) ** 2;
      if (d > half * half || d >= nearest) continue;
      nearest = d;
      level = f.heights[i - 1] + (f.heights[i] - f.heights[i - 1]) * t;
    }
    if (level !== null && level > ground && (y === null || Math.abs(level - y) < 2.5)) best = Math.max(best, level);
  }
  // Railway platforms: up the 0.9 m step from the track bed or the ground.
  const platform = platformAt(world, x, z, y);
  if (platform != null && (y === null || Math.abs(platform - y) < 1.5)) best = Math.max(best, platform);
  return best;
}

export function onBridge(world, x, z, y) {
  return surfaceHeight(world, x, z, y) > world.terrain.heightAt(x, z) + 0.5;
}
export { isBridge, isTunnel, lineDistanceSq };
