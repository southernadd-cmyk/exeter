import { canvas, pattern } from "../art.js";
import { transportLayers } from "../transport.js";
import { isBridge, isTunnel } from "../elevation.js";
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
  // Building plots: a paved apron around each footprint reads as "city".
  ctx.lineJoin = "round";
  for (const f of features.filter((f) => f.kind === "building")) {
    path(ctx, f.points);
    ctx.strokeStyle = "#8d8a7e";
    ctx.lineWidth = 2.2;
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
      !isBridge(f.tags) &&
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
  // An offset stroke with a round join, bounded at each mapped way end.
  // All paved bands are painted before the asphalt union so adjoining
  // carriageways open the junction mouths.
  const pavementStroke=(f,part,style)=>{
    for(const {side,w} of sidewalks(f)){
      const kerb=part==="kerb"||part==="shadow";
      const width=kerb?(part==="kerb"?.75:.32):w+(part==="edge"?.6:0);
      const offset=side*(f.width/2+(kerb?0:w/2));
      offsetLine(ctx,f.points,offset);
      ctx.strokeStyle=style;ctx.lineWidth=width;ctx.stroke();
    }
  };
  const casing=roads=>{
    for(const f of roads)pavementStroke(f,"edge","#646358");
    for(const f of roads)pavementStroke(f,"paving",pattern(ctx,"paving"));
    for(const f of roads)pavementStroke(f,"kerb","#c7c2b1");
    for(const f of roads)pavementStroke(f,"shadow","#827e72");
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
  // Paint the union of carriageways before any per-way detail. Clip edge
  // shading to the exterior of other roads so a side street never draws
  // a false kerb or gutter across the main carriageway.
  const edgeDetail = (f, roads) => {
    if (f.width <= 2) return;
    ctx.save();
    const xs = f.points.map(p => p[0]), zs = f.points.map(p => p[1]);
    const bounds = [Math.min(...xs) - f.width / 2, Math.min(...zs) - f.width / 2,
      Math.max(...xs) + f.width / 2, Math.max(...zs) + f.width / 2];
    for (const other of roads) {
      if (other === f) continue;
      const radius = other.width / 2;
      // Exclude each segment capsule independently (intersection of clips
      // gives the complement of their union, including overlapping segments).
      for (let i = 1; i < other.points.length; i++) {
        const a = other.points[i - 1], b = other.points[i];
        const dx = b[0] - a[0], dz = b[1] - a[1];
        const length = Math.hypot(dx, dz);
        if (!length) continue;
        const minX = Math.min(a[0], b[0]) - radius;
        const maxX = Math.max(a[0], b[0]) + radius;
        const minZ = Math.min(a[1], b[1]) - radius;
        const maxZ = Math.max(a[1], b[1]) + radius;
        if (maxX < bounds[0] || minX > bounds[2] || maxZ < bounds[1] || minZ > bounds[3]) continue;
        if (maxX < tx * size || minX > (tx + 1) * size ||
            maxZ < tz * size || minZ > (tz + 1) * size) continue;
        const angle = Math.atan2(dz, dx);
        ctx.beginPath();
        ctx.rect(tx * size - 1, tz * size - 1, size + 2, size + 2);
        ctx.moveTo(a[0] + Math.cos(angle + Math.PI / 2) * radius,
          a[1] + Math.sin(angle + Math.PI / 2) * radius);
        ctx.arc(a[0], a[1], radius, angle + Math.PI / 2, angle + Math.PI * 1.5);
        ctx.arc(b[0], b[1], radius, angle - Math.PI / 2, angle + Math.PI / 2);
        ctx.closePath();
        ctx.clip("evenodd");
      }
    }
    for (const side of [-1, 1]) {
      offsetLine(ctx, f.points, side * (f.width / 2 - 0.22));
      ctx.strokeStyle = "#242536aa";
      ctx.lineWidth = 0.32;
      ctx.stroke();
      offsetLine(ctx, f.points, side * f.width * 0.28);
      ctx.strokeStyle = "#989aa82b";
      ctx.lineWidth = Math.min(1.1, f.width * 0.14);
      ctx.stroke();
    }
    ctx.restore();
  };
  // Centre line between the directions; shorter lane lines between lanes
  // going the same way (mapped `lanes`, `lanes:forward/backward`).
  const markings = (f) => {
    if (foot(f) || f.tags.lane_markings === "no") return;
    ctx.strokeStyle = "#eae7d7";
    ctx.lineCap = "butt";
    for (const m of laneLines(f)) {
      offsetLine(ctx, f.points, m.offset);
      ctx.lineWidth = m.width;
      ctx.setLineDash(m.dash);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    laneArrows(ctx, f);
    ctx.lineCap = "round";
  };
  for (const { roads, rails } of transportLayers(visible)) {
    const carriageways = roads.filter((f) => !foot(f));
    casing(carriageways);
    for (const f of roads.filter(foot)) road(f);
    for (const f of carriageways) road(f);
    for (const f of carriageways) edgeDetail(f, carriageways);
    for (const f of roads) markings(f);
    for (const f of rails) for (const points of onGround(world, f)) drawRail(ctx, { ...f, points });
  }
  junctionMarkings(ctx, world, tx * size - 10, tz * size - 10, (tx + 1) * size + 10, (tz + 1) * size + 10);
  for (const f of features.filter((f) => f.kind === "barrier" || f.kind === "treeRow")) {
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
  const t = world.terrain;
  if (!f.heights || !t) return [f.points];
  const ok = f.points.map((p, i) => Math.abs(f.heights[i] - t.heightAt(p[0], p[1])) < 1.5);
  const runs = [];
  let run = [];
  for (let i = 0; i < f.points.length; i++) {
    if (ok[i]) run.push(f.points[i]);
    else {
      if (run.length > 1) runs.push(run);
      run = [];
    }
  }
  if (run.length > 1) runs.push(run);
  return runs;
}
export function drawRail(ctx, f) {
  line(ctx, f.points);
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
function offsetLine(ctx, points, d) {
  ctx.beginPath();
  for (let i = 0; i < points.length; i++) {
    const a = points[Math.max(0, i - 1)],
      b = points[Math.min(points.length - 1, i + 1)],
      dx = b[0] - a[0],
      dz = b[1] - a[1],
      l = Math.hypot(dx, dz) || 1,
      x = points[i][0] + (dz / l) * d,
      z = points[i][1] - (dx / l) * d;
    i ? ctx.lineTo(x, z) : ctx.moveTo(x, z);
  }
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
