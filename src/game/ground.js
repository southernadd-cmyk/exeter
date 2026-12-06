import { canvas, pattern } from "../art.js";
import { transportLayers } from "../transport.js";
import { isBridge, isTunnel, portalApproachSegment } from "../elevation.js";
import { arrowShapes, edgeLanes, laneLines } from "../lanes.js";

function path(ctx, rings) {
  ctx.beginPath();
  for (const ring of rings) {
    ring.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
    ctx.closePath();
  }
}
function line(ctx, points) {
  ctx.beginPath();
  points.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
}
const FOOT = ["footway", "path", "steps", "cycleway", "pedestrian", "track", "corridor"];
const foot = (f) => FOOT.includes(f.tags.highway);

// The ground texture of one chunk, drawn from the mapped surfaces. It is
// draped over the LIDAR terrain mesh. Bridges are left out here; they are
// built as raised decks so the river or road beneath stays visible.
export function groundTile(world, tx, tz, size = 128, ppm = 4) {
  const c = canvas(size * ppm),
    ctx = c.getContext("2d");
  ctx.setTransform(ppm, 0, 0, ppm, -tx * size * ppm, -tz * size * ppm);
  // Unclassified ground is deliberately subdued; surveyed green spaces
  // carry their own richer colours instead of looking like a single lawn.
  ctx.fillStyle = pattern(ctx, "verge");
  ctx.fillRect(tx * size, tz * size, size, size);
  ctx.fillStyle = "#8a89652e";
  ctx.fillRect(tx * size, tz * size, size, size);
  const features = world.index.query([
    tx * size - 25,
    tz * size - 25,
    (tx + 1) * size + 25,
    (tz + 1) * size + 25,
  ]);
  // In the absence of mapped land-use polygons, infer a modest amount of
  // hardstanding from actual building footprints, not rectangular districts
  // or a blanket city-centre radius. Detached homes retain garden ground;
  // dense commercial blocks receive a wider shared paved apron.
  // Draw this BELOW every surveyed green, water and paving polygon.
  const buildings=features.filter(f=>f.kind==="building"&&f.polygon&&
    !["roof","bridge"].includes(f.tags.building)&&!(Number.parseFloat(f.tags.layer)<0));
  const commercial=f=>["retail","commercial","office","industrial","warehouse","supermarket","train_station","school","university","college","hospital","public","civic","parking"].includes(f.tags.building)||
    !!f.tags.shop||["marketplace","school","college","university","hospital"].includes(f.tags.amenity);
  const residential=f=>["house","detached","semidetached_house","terrace","residential","apartments","bungalow","garage","garages","shed"].includes(f.tags.building);
  // Use exact footprint distance rather than padded spatial-index bounds.
  // Union the aprons by material so neighboring buildings share a surface.
  const hard=new Path2D(),mixed=new Path2D();
  for(const f of buildings){
    if(residential(f)&&!commercial(f))continue;
    const ring=f.points[0];
    if(!ring||ring.length<3)continue;
    const target=commercial(f)?hard:mixed;
    ring.forEach((p,i)=>i?target.lineTo(...p):target.moveTo(...p));
    target.closePath();
  }
  ctx.lineJoin="round";ctx.lineCap="round";
  ctx.strokeStyle=pattern(ctx,"dirt");ctx.lineWidth=3.2;ctx.stroke(mixed);
  ctx.strokeStyle=pattern(ctx,"concrete");ctx.lineWidth=9;ctx.stroke(hard);
  const greenSurface = (f) => {
    const t=f.tags;
    if(t.surface==="asphalt")return "asphalt";
    if(t.surface==="concrete")return "concrete";
    if(t.surface==="artificial_turf")return "turf";
    if(["clay","tartan"].includes(t.surface))return "clay";
    if(t.landuse==="allotments")return "soil";
    if(t.landuse==="meadow"||t.natural==="grassland")return "meadow";
    if(["park","garden","pitch","playground"].includes(t.leisure)||t.landuse==="recreation_ground")return "lawn";
    return "grass";
  };
  const paintArea=(f,kind)=>{
    path(ctx,f.points);
    ctx.fillStyle=pattern(ctx,kind);
    ctx.fill("evenodd");
  };
  const greens=features.filter(f=>f.kind==="green");
  // Draw broad areas before smaller contained uses (e.g. hard courts
  // within parks). Preserve mapped holes and leave water as the top layer.
  const area=f=>Math.abs(f.points.reduce((sum,ring,j)=>{
    let n=0;
    for(let i=0;i<ring.length;i++){
      const p=ring[i],q=ring[(i+1)%ring.length];
      n+=p[0]*q[1]-q[0]*p[1];
    }
    return sum+(j===0?1:-1)*Math.abs(n/2);
  },0));
  greens.sort((a,b)=>area(b)-area(a));
  for(const f of greens)paintArea(f,greenSurface(f));
  for(const f of features.filter(f=>f.kind==="wood"))paintArea(f,"wood");
  // Paved spaces must cover green polygons where the map records both.
  for(const f of greens.filter(f=>["asphalt","concrete","clay","turf"].includes(greenSurface(f))))
    paintArea(f,greenSurface(f));
  for(const kind of ["parking","paving","water"])
    for(const f of features.filter(f=>f.kind===kind)){
      const t=f.tags;
      const fill=kind==="water"?"water":t.surface==="concrete"?"concrete":
        kind==="parking"||t.surface==="asphalt"?"asphalt":
        t.surface==="paving_stones"?"paving":"cobble";
      paintArea(f,fill);
      if(kind==="water"){
        ctx.strokeStyle="#8a8f7a";ctx.lineWidth=.8;ctx.stroke();
      }
      if(kind==="parking"){
        ctx.strokeStyle="#cfcab088";ctx.lineWidth=.15;ctx.stroke();
      }
    }
  // Narrow foundation edge above the mapped ground layers.
  ctx.lineJoin = "round";
  for (const f of features.filter((f) => f.kind === "building")) {
    path(ctx, f.points);
    ctx.strokeStyle = "#8d8a7e";
    ctx.lineWidth = 0.6;
    ctx.stroke();
    ctx.fillStyle = "#5d5b52";
    ctx.fill("evenodd");
  }
  ctx.lineCap = "round";
  for (const f of features.filter((f) => f.kind === "stream" && !isTunnel(f.tags))) {
    line(ctx, f.points);
    ctx.strokeStyle = pattern(ctx, "water");
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }
  const visible = features.filter(
    (f) =>
      !isBridge(f.tags) && !f.carParkInternal &&
      !(f.kind === "road" && isTunnel(f.tags) && Number.parseFloat(f.tags.layer) < 0),
  );
  // Union each pavement layer across the entire road group before painting
  // the next one. This avoids dark outlines across adjoining pavements.
  // OSM left/right are relative to the direction of the mapped way.
  // Reference audit: Hele Road (way/8025647) is explicitly left-only,
  // as are sections of Howell Road and Southernhay East. Do not infer
  // a second pavement there merely to make the street symmetrical.
  const sidewalks = f => {
    const t=f.tags, tag=t.sidewalk;
    const absent=v=>["no","none","separate"].includes(v);
    const fallback=!absent(tag) && (!!tag || !/^(motorway|trunk|service|track)/.test(t.highway||""));
    return [-1,1].flatMap(side=>{
      const key=side===1?"left":"right";
      const explicit=t["sidewalk:"+key]??t["sidewalk:both"];
      const on=explicit!==undefined ? !absent(explicit) :
        fallback && (tag!=="left"&&tag!=="right"||tag===key);
      if(!on)return [];
      const w=Number.parseFloat(t["sidewalk:"+key+":width"]??t["sidewalk:both:width"]??t["sidewalk:width"]);
      return [{side,w:w>0&&w<=8?w:1.8}];
    });
  };
  // Offset with the intersection of adjacent segment normals, not the
  // chord across the bend. Keep the requested width on ordinary bends;
  // bevel very acute turns rather than producing a long miter spike.
  const casing=roads=>{
    const edge=new Path2D(),paving=new Path2D(),kerb=new Path2D(),shadow=new Path2D();
    for(const f of roads)for(const {side,w} of sidewalks(f)){
      const half=f.width/2;
      const centre=offsetPoints(f.points,side*(half+w/2));
      addCapsules(edge,{points:centre,width:w+.6});
      addCapsules(paving,{points:centre,width:w});
      const boundary=offsetPoints(f.points,side*(half+.12));
      addCapsules(kerb,{points:boundary,width:.55});
      addCapsules(shadow,{points:offsetPoints(f.points,side*(half+.30)),width:.12});
    }
    // Paint each layer as one union. The subsequent carriageway union
    // removes all pavement and kerb material from junction mouths.
    for(const [shape,style] of [[edge,"#646358"],[paving,pattern(ctx,"paving")],
      [kerb,"#c7c2b1"],[shadow,"#827e72"]]){
      ctx.fillStyle=style;
      ctx.fill(shape,"nonzero");
    }
  };
  // Surface tags apply to vehicular ways too: e.g. Brunel Close and
  // Mildmay Close near St David's are mapped as paving stones.
  const materials=new Map(Object.entries({
    asphalt:"asphalt",concrete:"concrete",grass:"grass",ground:"soil",
    dirt:"soil",gravel:"dirt",compacted:"dirt",paving_stones:"paving",
    sett:"cobble",cobblestone:"cobble",unhewn_cobblestone:"cobble"
  }));
  const road = (f) => {
    line(ctx, f.points);
    ctx.strokeStyle = pattern(ctx,materials.get(f.tags.surface) || (foot(f)?"paving":"asphalt"));
    ctx.lineWidth = f.width;
    ctx.stroke();
    if (f.tags.highway === "steps") {
      ctx.strokeStyle = "#625f56";
      ctx.setLineDash([0.11, 0.48]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  };
  // One nonzero-winding compound path per material: every segment
  // capsule contributes to the union, so same-material junctions are
  // filled once rather than repeatedly antialiased at overlapping edges.
  // Round endcaps and turns are bounded by the mapped half-width.
  const addCapsules=(target,f,inset=0)=>{
    const r=f.width/2-inset;
    if(r<=0)return;
    for(let i=1;i<f.points.length;i++){
      const a=f.points[i-1],b=f.points[i];
      const dx=b[0]-a[0],dz=b[1]-a[1];
      if(Math.hypot(dx,dz)<1e-6)continue;
      const angle=Math.atan2(dz,dx);
      target.moveTo(a[0]+Math.cos(angle+Math.PI/2)*r,a[1]+Math.sin(angle+Math.PI/2)*r);
      target.arc(a[0],a[1],r,angle+Math.PI/2,angle+Math.PI*1.5);
      target.arc(b[0],b[1],r,angle-Math.PI/2,angle+Math.PI/2);
      target.closePath();
    }
  };
  const paintCarriageways=roads=>{
    const groups=new Map(),outer=new Path2D(),inner=new Path2D();
    for(const f of roads){
      const key=materials.get(f.tags.surface)||"asphalt";
      if(!groups.has(key))groups.set(key,new Path2D());
      addCapsules(groups.get(key),f);
      addCapsules(outer,f);
      addCapsules(inner,f,.24);
    }
    for(const [key,shape] of groups){
      ctx.fillStyle=pattern(ctx,key);
      ctx.fill(shape,"nonzero");
    }
    // Interior of the union, rather than individual road-edge strokes.
    // A thin dark band remains on the exposed perimeter only. Using a
    // separate mask avoids cutting overlapping roads out with evenodd.
    const mask=canvas(c.width,c.height),m=mask.getContext("2d");
    m.setTransform(ppm,0,0,ppm,-tx*size*ppm,-tz*size*ppm);
    m.fillStyle="#24253688";m.fill(outer,"nonzero");
    m.globalCompositeOperation="destination-out";
    m.fill(inner,"nonzero");
    ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.drawImage(mask,0,0);ctx.restore();
  };
  // Identify actual shared mapped vertices at each transport level.
  // Two arms are an ordinary continuation; three or more are a junction.
  // Deduplicate coincident arms and never infer a junction from a mere
  // geometric crossing of unrelated ways.
  const junctionClearance=roads=>{
    const nodes=new Map();
    for(const f of roads)for(let i=0;i<f.points.length;i++){
      const p=f.points[i],key=p.map(v=>Math.round(v*100)).join(",");
      if(!nodes.has(key))nodes.set(key,{p,arms:[],radius:0,ways:new Set()});
      const n=nodes.get(key);
      n.ways.add(f);
      n.radius=Math.max(n.radius,f.width/2+.6);
      for(const q of [f.points[i-1],f.points[i+1]]){
        if(!q)continue;
        const dx=q[0]-p[0],dz=q[1]-p[1],l=Math.hypot(dx,dz);
        if(l<1e-6)continue;
        const u=[dx/l,dz/l];
        if(!n.arms.some(a=>a[0]*u[0]+a[1]*u[1]>.985))n.arms.push(u);
      }
    }
    const clear=new Path2D();
    for(const n of nodes.values())if(n.arms.length>=3&&n.ways.size>=2){
      clear.moveTo(n.p[0]+n.radius,n.p[1]);
      clear.arc(n.p[0],n.p[1],n.radius,0,Math.PI*2);
      clear.closePath();
    }
    return clear;
  };
  // Paint lane lines in a separate tile layer. Erase only junction
  // interiors, not the underlying carriageway or pedestrian markings.
  const markings=(roads)=>{
    if(!roads.length)return;
    const layer=canvas(c.width,c.height),m=layer.getContext("2d");
    m.setTransform(ppm,0,0,ppm,-tx*size*ppm,-tz*size*ppm);
    m.strokeStyle="#eae7d7";m.lineCap="butt";m.lineJoin="round";
    for(const f of roads){
      if(f.tags.lane_markings==="no")continue;
      for(const mark of laneLines(f)){
        offsetLine(m,f.points,mark.offset);
        m.lineWidth=mark.width;m.setLineDash(mark.dash);m.stroke();
      }
    }
    m.setLineDash([]);
    m.globalCompositeOperation="destination-out";
    m.fill(junctionClearance(roads),"nonzero");
    m.globalCompositeOperation="source-over";
    // Explicit mapped turn arrows retain priority over the inferred gap.
    for(const f of roads)if(f.tags.lane_markings!=="no")laneArrows(m,f);
    ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.drawImage(layer,0,0);ctx.restore();
  };
  for (const { roads, rails } of transportLayers(visible)) {
    const carriageways = roads.filter((f) => !foot(f));
    casing(carriageways);
    for (const f of roads.filter(foot)) road(f);
    paintCarriageways(carriageways);
    markings(carriageways);
    for (const f of rails) for (const points of onGround(world, f)) drawRail(ctx, { ...f, points });
  }
  junctionMarkings(ctx, world, tx * size - 10, tz * size - 10, (tx + 1) * size + 10, (tz + 1) * size + 10);
  for (const f of features.filter((f) => f.kind === "barrier" || f.kind === "treeRow")) {
    if(f.railFenceSections)continue; // represented by narrow 3D sections, not thick paint
    line(ctx, f.points);
    ctx.strokeStyle =
      f.kind === "treeRow" || f.tags.barrier === "hedge"
        ? "#344d30"
        : ["wall", "city_wall", "retaining_wall"].includes(f.tags.barrier)
          ? "#8a7a62"
          : "#5b5a4c";
    ctx.lineWidth =
      f.kind === "treeRow"
        ? 3
        : f.tags.barrier === "hedge"
          ? 1.4
          : f.tags.barrier === "city_wall"
            ? 2.2
            : 0.5;
    ctx.stroke();
  }
  for (const f of features.filter((f) => f.kind === "furniture")) {
    const [x,z]=f.points;
    const kind=f.tags.amenity||f.tags.man_made||f.tags.barrier;
    ctx.fillStyle="#303a36";
    if(kind==="waste_basket"||kind==="bollard"){
      ctx.fillRect(x-.3,z-.3,.6,.6);ctx.fillStyle="#a3a89b";ctx.fillRect(x-.18,z-.18,.36,.18);
    }else{
      ctx.fillRect(x-.95,z-.45,1.9,.9);ctx.fillStyle="#986e47";ctx.fillRect(x-.75,z-.32,1.5,.22);ctx.fillRect(x-.75,z+.04,1.5,.22);ctx.fillStyle="#c7a47a";ctx.fillRect(x-.75,z-.32,1.5,.12);
    }
  }
  const b = world.bounds;
  ctx.fillStyle = "#1c2622";
  const left = tx * size,
    top = tz * size;
  if (left < b[0]) ctx.fillRect(left, top, b[0] - left, size);
  if (top < b[1]) ctx.fillRect(left, top, size, b[1] - top);
  if (left + size > b[2]) ctx.fillRect(b[2], top, left + size - b[2], size);
  if (top + size > b[3]) ctx.fillRect(left, b[3], size, top + size - b[3]);
  return c;
}
// Runs of track that lie on the ground. Track in a tunnel, or raised above
// a dip next to a bridge, is drawn elsewhere (or not at all), not painted
// over the hillside or the hollow.
function onGround(world, f) {
  // Buried railway is never painted on the hillside. RL01 draws its short portal throat.
  if(f.tags.tunnel==="yes" || (Number(f.tags.layer)<0&&isTunnel(f.tags)))return [];
  const t = world.terrain;
  if (!f.heights || !t) return [f.points];
  const ok = f.points.map((p, i) => Math.abs(f.heights[i] - t.heightAt(p[0], p[1])) < 1.5);
  const runs = [];
  let run = [];
  for (let i = 1; i < f.points.length; i++) {
    const explicit=!isBridge(f.tags)&&!isTunnel(f.tags)&&portalApproachSegment(world.railPortals,f.points[i-1],f.points[i],f.heights[i-1],f.heights[i]);
    if (ok[i-1]&&ok[i]&&!explicit) {
      if(!run.length)run.push(f.points[i-1]);
      run.push(f.points[i]);
    } else {
      if (run.length > 1) runs.push(run);
      run = [];
    }
  }
  if (run.length > 1) runs.push(run);
  return runs;
}
export function drawRail(ctx, f) {
  line(ctx, f.points);
  // Ballast shoulder surrounds sleepers instead of leaving grass against the rails.
  ctx.strokeStyle = "#8c887d";
  ctx.lineWidth = 4.8;
  ctx.stroke();
  ctx.strokeStyle = "#7a7464";
  ctx.lineWidth = 3.4;
  ctx.stroke();
  ctx.strokeStyle = "#4a3c2e";
  ctx.lineWidth = 2.6;
  ctx.setLineDash([0.25, 0.45]);
  ctx.stroke();
  ctx.setLineDash([]);
  for (const side of [-0.72, 0.72]) {
    ctx.save();
    ctx.strokeStyle = "#b9b8b0";
    ctx.lineWidth = 0.12;
    offsetLine(ctx, f.points, side);
    ctx.stroke();
    ctx.restore();
  }
}
// Mapped lane arrows, filled from the shapes worked out in lanes.js.
function laneArrows(ctx, f) {
  ctx.fillStyle = "#ece8d6d8";
  for (const { polys } of arrowShapes(f))
    for (const poly of polys) {
      path(ctx, [poly]);
      ctx.fill();
    }
}
// Shared bounded offset for pavement centre lines and road markings.
export function offsetPoints(points,d){
  const clean=points.filter((p,i)=>i===0||Math.hypot(p[0]-points[i-1][0],p[1]-points[i-1][1])>1e-6);
  if(clean.length<2)return clean;
  const normals=[];
  for(let i=1;i<clean.length;i++){
    const dx=clean[i][0]-clean[i-1][0],dz=clean[i][1]-clean[i-1][1],l=Math.hypot(dx,dz);
    normals.push([dz/l,-dx/l]);
  }
  const out=[];
  const put=(p,n,k=1)=>out.push([p[0]+n[0]*d*k,p[1]+n[1]*d*k]);
  put(clean[0],normals[0]);
  for(let i=1;i<clean.length-1;i++){
    const a=normals[i-1],b=normals[i],dot=a[0]*b[0]+a[1]*b[1];
    if(dot<-.5){
      put(clean[i],a);put(clean[i],b);
    }else{
      put(clean[i],[a[0]+b[0],a[1]+b[1]],1/(1+dot));
    }
  }
  put(clean.at(-1),normals.at(-1));
  return out;
}
function offsetLine(ctx, points, d) {
  line(ctx,offsetPoints(points,d));
}

// Stop lines, give-way lines and crossings at the mapped junction controls.
function junctionMarkings(ctx, world, x0, z0, x1, z1) {
  const drawn = new Set();
  for (const s of world.junctionStops || []) {
    if (s.x < x0 || s.x > x1 || s.z < z0 || s.z > z1) continue;
    const half = s.width / 2,
      lx = s.dz,
      lz = -s.dx; // left of travel
    const across = (cx, cz, from, to) => {
      ctx.beginPath();
      ctx.moveTo(cx + lx * from, cz + lz * from);
      ctx.lineTo(cx + lx * to, cz + lz * to);
    };
    // The line spans our own lanes only.
    const { n, w } = edgeLanes(s.edge);
    const far = half - n * w;
    ctx.lineCap = "butt";
    if (s.kind === "signal" || (s.kind === "give" && s.node.tags.highway === "stop")) {
      across(s.x, s.z, far, half);
      ctx.strokeStyle = "#f2f0e6";
      ctx.lineWidth = 0.3;
      ctx.stroke();
      if(s.node.tags.highway==="stop"){
        ctx.save();
        const cx=s.x-s.dx*3+lx*(far+half)/2,cz=s.z-s.dz*3+lz*(far+half)/2;
        ctx.translate(cx,cz);
        ctx.rotate(Math.atan2(s.dx,-s.dz));
        ctx.font="bold 1px Arial";
        ctx.textAlign="center";ctx.textBaseline="middle";
        ctx.fillStyle="#f2f0e6";
        ctx.scale(Math.min(1.2,(half-far)/2.8),2.1);
        ctx.fillText("STOP",0,0);
        ctx.restore();
      }
    } else if (s.kind === "give") {
      for (const back of [0, 0.6]) {
        across(s.x - s.dx * back, s.z - s.dz * back, far, half);
        ctx.strokeStyle = "#f2f0e6";
        ctx.lineWidth = 0.2;
        ctx.setLineDash([0.6, 0.3]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // The give-way triangle, except at mini-roundabouts.
      if(s.node.tags.highway!=="mini_roundabout") {
      const cx = s.x - s.dx * 4 + lx * half * 0.5,
        cz = s.z - s.dz * 4 + lz * half * 0.5;
      ctx.beginPath();
      ctx.moveTo(cx + s.dx * 1.2, cz + s.dz * 1.2);
      ctx.lineTo(cx - s.dx * 1.2 + lx * 0.6, cz - s.dz * 1.2 + lz * 0.6);
      ctx.lineTo(cx - s.dx * 1.2 - lx * 0.6, cz - s.dz * 1.2 - lz * 0.6);
      ctx.closePath();
      ctx.lineWidth = 0.15;
      ctx.stroke();
      }
    }
    const node=s.node;
    if(node.tags.highway==="mini_roundabout" && !drawn.has(node)){
      drawn.add(node);
      const [x,z]=node.p;
      const radius=Math.min(1.5,s.width*.22);
      ctx.beginPath();ctx.arc(x,z,radius,0,Math.PI*2);
      ctx.fillStyle="#e6e3d5";ctx.fill();
      ctx.beginPath();ctx.arc(x,z,radius+.38,0,Math.PI*2);
      ctx.strokeStyle="#f2f0e6";ctx.lineWidth=.13;
      ctx.setLineDash([.42,.32]);ctx.stroke();ctx.setLineDash([]);
    }
    if(s.kind==="rail"){
      across(s.x,s.z,far,half);
      ctx.strokeStyle="#eeeade";ctx.lineWidth=.3;ctx.stroke();
    }
    // The crossing itself, drawn once across the full width at the node.
    if (drawn.has(node) || !(s.kind === "zebra" || (s.kind === "signal" && node.tags.highway === "crossing") || node.tags.crossing === "traffic_signals"))
      continue;
    drawn.add(node);
    const [nx, nz] = node.p;
    if (s.kind === "zebra" && node.tags.crossing === "zebra") {
      // Black-and-white stripes running with the traffic.
      for (let o = -half + 0.25; o < half; o += 1) {
        ctx.beginPath();
        ctx.moveTo(nx + lx * o - s.dx * 1.5, nz + lz * o - s.dz * 1.5);
        ctx.lineTo(nx + lx * o + s.dx * 1.5, nz + lz * o + s.dz * 1.5);
        ctx.strokeStyle = "#f4f2ea";
        ctx.lineWidth = 0.5;
        ctx.stroke();
      }
    } else {
      // Signalled or plain marked crossing: two lines of studs.
      for (const d of [-1.3, 1.3]) {
        across(nx + s.dx * d, nz + s.dz * d, -half, half);
        ctx.strokeStyle = "#e8e6dc";
        ctx.lineWidth = 0.18;
        ctx.setLineDash([0.25, 0.35]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }
  ctx.lineCap = "round";
}
