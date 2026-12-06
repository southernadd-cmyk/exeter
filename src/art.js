import * as THREE from "three";
import { hash } from "./geo.js";
import { transportLayers } from "./transport.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export function canvas(size = 64, height = size) {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = height;
  return c;
}
function random(seed) {
  let n = seed >>> 0;
  return () => (n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296;
}
function surface(kind) {
  const c = canvas(),
    ctx = c.getContext("2d"),
    r = random(hash(kind));
  const palettes = {
    asphalt: ["#454752", "#50525e", "#373945", "#626471"],
    grass: ["#5a7546", "#708953", "#455f39", "#89975e"],
    lawn: ["#627b49", "#748b55", "#526b40", "#83945e"],
    meadow: ["#69774b", "#87905a", "#53633d", "#96996a"],
    verge: ["#536b40", "#657b48", "#455c35", "#808951"],
    soil: ["#77654b", "#8a7758", "#65553e", "#968161"],
    turf: ["#4c8055", "#609365", "#41734b", "#70996a"],
    concrete: ["#a19e91", "#b3afa2", "#8c8b82", "#c0bbae"],
    clay: ["#a27659", "#b28a69", "#8d634a", "#bc9575"],
    paving: ["#a9a59a", "#c3b9a7", "#8b8a82", "#b6afa0"],
    cobble: ["#a5a18c", "#bdb8a1", "#898674", "#ccc5ad"],
    water: ["#284e63", "#346076", "#457487", "#56838e"],
    wood: ["#3b5139", "#43593a", "#516545", "#2d4432"],
    dirt: ["#807e6a", "#8c8973", "#727561", "#96917d"],
  };
  const p = palettes[kind];
  ctx.fillStyle = p[0];
  ctx.fillRect(0, 0, 64, 64);
  if (kind === "paving" || kind === "cobble") {
    const h = kind === "cobble" ? 8 : 8,
      w = kind === "cobble" ? 16 : 8;
    ctx.fillStyle = "#66665e";
    ctx.fillRect(0, 0, 64, 64);
    for (let y = -h; y < 64; y += h)
      for (let x = -w; x < 64; x += w) {
        ctx.fillStyle = p[Math.floor(r() * p.length)];
        const sx = x + (kind === "cobble" ? ((Math.round(y / h) % 2) * w) / 2 : 0);
        ctx.fillRect(sx + 1, y + 1, w - 1, h - 1);
        ctx.fillStyle = "#f4edbd66";
        ctx.fillRect(sx + 1, y + 1, w - 2, 1);
        ctx.fillRect(sx + 1, y + 1, 1, h - 2);
        ctx.fillStyle = "#55543b66";
        ctx.fillRect(sx + 1, y + h - 1, w - 1, 1);
        ctx.fillRect(sx + w - 1, y + 1, 1, h - 1);
        ctx.fillStyle = "#625f4826";
        ctx.fillRect(sx + 2 + Math.floor(r()*(w-3)), y + 2, 1, 2);
      }
  }
  for (let i = 0; i < 850; i++) {
    ctx.globalAlpha = kind === "water" ? 0.2 : kind === "paving" || kind === "cobble" ? 0.13 : 0.35;
    ctx.fillStyle = p[Math.floor(r() * p.length)];
    ctx.fillRect(
      Math.floor(r() * 64),
      Math.floor(r() * 64),
      kind === "water" ? 2 + Math.floor(r() * 5) : 1,
      1,
    );
  }
  ctx.globalAlpha = 1;
  if (["grass", "lawn", "meadow", "verge"].includes(kind)) {
    // Tileable, sparse tufts rather than identical high-contrast green noise.
    const count = kind === "meadow" ? 100 : kind === "lawn" ? 22 : 52;
    for (let i = 0; i < count; i++) {
      const x = Math.floor(r()*64), y = Math.floor(r()*64);
      ctx.fillStyle = p[2] + "55";
      ctx.fillRect(x,y,2,1);
      ctx.fillStyle = p[1] + "88";
      ctx.fillRect(x,(y+63)%64,1,1);
      if (kind === "meadow") ctx.fillRect((x+1)%64,(y+62)%64,1,2);
    }
  }
  if (kind === "wood") {
    // Canopy texture stays inside surveyed woodland areas; it adds no tree points.
    for (let i = 0; i < 5; i++) {
      const x = Math.floor(r() * 64),
        y = Math.floor(r() * 64),
        radius = 15 + Math.floor(r() * 12);
      for (const dx of [-64, 0, 64])
        for (const dy of [-64, 0, 64]) {
          ctx.fillStyle = ["#304c32", "#405a35", "#50683b"][i % 3];
          ctx.beginPath();
          ctx.arc(x + dx, y + dy, radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#7d8b4944";
          ctx.beginPath();
          ctx.arc(
            x + dx - radius * 0.25,
            y + dy - radius * 0.25,
            radius * 0.63,
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }
    }
  }
  return c;
}
const surfaces = new Map();
export function pattern(ctx, kind) {
  if (!surfaces.has(kind)) surfaces.set(kind, surface(kind));
  const p = ctx.createPattern(surfaces.get(kind), "repeat");
  p.setTransform(new DOMMatrix().scale(kind === "water" ? 0.19 : kind==="paving"||kind==="cobble"?0.075:0.13));
  return p;
}
export function textureFrom(c, repeat = false) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestMipmapLinearFilter;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
// Native-resolution, original pixel artwork. Roof UV repeats every four
// metres; facades repeat every 9.6 metres, close to vehicle sprite density.
export function roofTexture(kind,variation=0){
  const size=64,c=canvas(size),ctx=c.getContext("2d"),r=random(hash(kind)+variation*77);
  const palettes={
    slate:["#424c5b","#505c6a","#5b6773","#66717a"],
    red:["#78483d","#925947","#a76a50","#b77d5c"],
    flat:["#626965","#747a73","#858a80","#96988a"],
    lead:["#496667","#597778","#6b8985","#829c92"]
  },p=palettes[kind];
  const fill=(color,x,y,w,h)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h);};
  fill(p[1+variation%2],0,0,size,size);
  if(kind==="slate"||kind==="red"){
    const tileW=kind==="slate"?8:8,tileH=kind==="slate"?4:8;
    for(let y=0;y<size;y+=tileH)for(let x=-tileW;x<size;x+=tileW){
      const xx=x+(y/tileH%2)*tileW/2;
      fill(p[1+Math.floor(r()*3)],xx,y,tileW,tileH-1);
      fill(p[0],xx,y+tileH-1,tileW,1);
      fill(p[3],xx+1,y,tileW-2,1);
      fill(p[0],xx+tileW-1,y+1,1,tileH-2);
    }
  }else if(kind==="lead"){
    for(let y=0;y<size;y+=16)for(let x=0;x<size;x+=8){
      fill(p[1+Math.floor(r()*3)],x,y,7,15);fill(p[0],x+7,y,1,16);fill(p[3],x,y,1,15);
    }
  }else{
    for(let y=0;y<size;y+=16){fill(p[0],0,y,size,1);fill(p[3],0,y+1,size,1);}
    for(let x=0;x<size;x+=32)fill(p[0],x,0,1,size);
    for(let i=0;i<5;i++){const x=Math.floor(r()*58),y=Math.floor(r()*58);fill(p[0],x,y,4,3);fill(p[2],x,y,3,2);}
  }
  for(let i=0;i<105;i++)fill(r()>.5?"#161d2425":"#e6d6b020",Math.floor(r()*size),Math.floor(r()*size),1,1);
  return textureFrom(c,true);
}
export function facadeTextures(kind,variation=0){
  const size=96,c=canvas(size),glow=canvas(size),ctx=c.getContext("2d"),light=glow.getContext("2d"),r=random(hash(kind)+variation*137);
  const palette={brick:["#633d35","#925c49","#b2785a","#d3ab80"],stone:["#716958","#a49a7d","#bcb098","#d9c9a9"],pale:["#827c6d","#b3afa0","#d2cbb4","#e7ddc4"]}[kind];
  const fill=(color,x,y,w,h)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h);};
  fill(palette[1+variation%2],0,0,size,size);
  light.fillStyle="#000";light.fillRect(0,0,size,size);
  const course=kind==="brick"?3:kind==="stone"?6:12,width=kind==="brick"?8:kind==="stone"?16:32;
  for(let y=0;y<size;y+=course)for(let x=-width;x<size;x+=width){
    const xx=x+(y/course%2)*width/2;
    fill(r()>.5?palette[1]:palette[2],xx,y,width-1,course-1);
    if(kind!=="pale")fill(palette[0],xx,y+course-1,width,1);
  }
  // Coarse, readable sash windows and masonry bands; individual buildings
  // vary by seeded facade material without adding extra draw calls per building.
  for(let y=0;y<size;y+=32){
    fill(palette[0],0,y+3,size,2);fill(palette[3],0,y+2,size,1);
  }
  for(let row=0;row<3;row++)for(let col=0;col<3;col++){
    const x=col*32+(variation===1?8:11),y=row*32+9,w=variation===1?15:11,h=variation===2?17:14;
    fill(palette[0],x-2,y-2,w+4,h+4);fill(palette[3],x-1,y-1,w+2,h+2);
    fill(["#243447","#344b61","#4f6473"][Math.floor(r()*3)],x,y,w,h);
    fill("#83a0af",x+1,y+1,Math.max(2,w/3|0),Math.max(2,h/3|0));
    fill(palette[3],x+(w/2|0),y,1,h);fill(palette[3],x,y+(h/2|0),w,1);
    fill(palette[0],x-2,y+h+2,w+4,1);fill(palette[3],x-2,y+h+1,w+4,1);
    if(r()>.57){
      light.fillStyle=r()>.7?"#d0d9e7":"#ffe0a0";light.fillRect(x,y,w,h);
      light.fillStyle="#000";light.fillRect(x+(w/2|0),y,1,h);light.fillRect(x,y+(h/2|0),w,1);
    }
  }
  return {map:textureFrom(c,true),emissiveMap:textureFrom(glow,true)};
}
export function canopyGeometry(variant = 0) {
  const r = random(330 + variant * 91),
    parts = [];
  const clumps =
    variant === 3
      ? [
          [0, -0.1, 0, 0.85],
          [0, 0.28, 0, 0.65],
          [0, 0.62, 0, 0.42],
        ]
      : [
          [0, 0.06, 0, 0.72],
          [-0.45, -0.02, 0.12, 0.55],
          [0.4, 0.05, 0.18, 0.6],
          [0.08, 0.12, -0.4, 0.58],
          [-0.1, -0.1, 0.42, 0.58],
        ];
  for (const [x, y, z, size] of clumps) {
    const g =
      variant === 3
        ? new THREE.ConeGeometry(1, 1.8, 7).toNonIndexed()
        : new THREE.IcosahedronGeometry(1, 0);
    g.scale(size, size * 0.8, size);
    g.rotateY(r() * 6.28);
    g.translate(x, y, z);
    const colors = new Float32Array(g.attributes.position.count * 3),
      palette = ["#29472e", "#41663a", "#587947", "#7c9256"];
    for (let i = 0; i < g.attributes.position.count; i += 3) {
      const normal=g.attributes.normal,shade=Math.max(0,Math.min(3,Math.floor((normal.getY(i)+1)*1.5+r()*.65)));
      const color = new THREE.Color(palette[shade]);
      for (let j = 0; j < 3; j++) color.toArray(colors, (i + j) * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    parts.push(g);
  }
  const merged = mergeGeometries(parts);
  for (const g of parts) g.dispose();
  return merged;
}
export function boatWoodTexture() {
  const c = canvas(128),
    ctx = c.getContext("2d"),
    r = random(771);
  ctx.fillStyle = "#c59a68";
  ctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 16) {
    ctx.fillStyle = "#704c2a";
    ctx.fillRect(0, y, 128, 1);
    ctx.fillStyle = "#eed1a2";
    ctx.fillRect(0, y + 1, 128, 1);
    for (let i = 0; i < 30; i++) {
      ctx.fillStyle = r() > 0.5 ? "#553c211b" : "#fbe7bf33";
      ctx.fillRect(
        Math.floor(r() * 128),
        y + 3 + Math.floor(r() * 11),
        8 + Math.floor(r() * 15),
        1,
      );
    }
  }
  return textureFrom(c, true);
}
export function cathedralTexture(kind) {
  const c = canvas(128),
    ctx = c.getContext("2d"),
    r = random(1205);
  if (kind === "stone") {
    ctx.fillStyle = "#b6b09b";
    ctx.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 8)
      for (let x = -24; x < 128; x += 24) {
        ctx.fillStyle = ["#ded6bc", "#c8c1a9", "#d4cbb2", "#c0b9a4"][
          Math.floor(r() * 4)
        ];
        ctx.fillRect(x + (y % 16 ? 12 : 0) + 1, y + 1, 23, 7);
      }
  } else {
    ctx.fillStyle = "#566d6c";
    ctx.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 32)
      for (let x = 0; x < 128; x += 16) {
        ctx.fillStyle = ["#849c94", "#77918b", "#91a39a", "#6f8982"][
          Math.floor(r() * 4)
        ];
        ctx.fillRect(x + 1, y + 1, 15, 31);
        ctx.fillStyle = "#b0bb9e";
        ctx.fillRect(x + 1, y + 1, 1, 30);
      }
    for (let i = 0; i < 700; i++) {
      ctx.fillStyle = r() > 0.5 ? "#e3dfb412" : "#173a3618";
      ctx.fillRect(Math.floor(r() * 128), Math.floor(r() * 128), 1, 1);
    }
  }
  return textureFrom(c, true);
}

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
export function groundTile(world, tx, tz, size = 128) {
  const ppm = 4,
    c = canvas(size * ppm),
    ctx = c.getContext("2d");
  ctx.setTransform(ppm, 0, 0, ppm, -tx * size * ppm, -tz * size * ppm);
  ctx.fillStyle = pattern(ctx, "dirt");
  ctx.fillRect(tx * size, tz * size, size, size);
  const features = world.index.query([
    tx * size - 25,
    tz * size - 25,
    (tx + 1) * size + 25,
    (tz + 1) * size + 25,
  ]);
  const fills = {
    green: "grass",
    wood: "wood",
    parking: "asphalt",
    paving: "cobble",
    water: "water",
  };
  for (const kind of ["green", "wood", "parking", "paving", "water"])
    for (const f of features.filter((f) => f.kind === kind)) {
      path(ctx, f.points);
      ctx.fillStyle = pattern(ctx, fills[kind]);
      ctx.fill("evenodd");
      if (kind === "water") {
        ctx.strokeStyle = "#7f938066";
        ctx.lineWidth = 0.65;
        ctx.stroke();
      }
    }
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const foot = (f) =>
    ["footway", "path", "steps", "cycleway", "pedestrian"].includes(
      f.tags.highway,
    );
  for (const f of features.filter((f) => f.kind === "stream")) {
    line(ctx, f.points);
    ctx.strokeStyle = pattern(ctx, "water");
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }
  const drawRoadCasing = (f) => {
    line(ctx, f.points);
    const sidewalk = !["no", "none", "separate"].includes(f.tags.sidewalk);
    ctx.strokeStyle = "#454d46";
    ctx.lineWidth = f.width + (sidewalk ? 3.8 : 0.6);
    ctx.stroke();
    if (sidewalk) {
      ctx.strokeStyle = pattern(ctx, "paving");
      ctx.lineWidth = f.width + 3.2;
      ctx.stroke();
    }
  };
  const drawRoad = (f) => {
    line(ctx, f.points);
    if (f.tags.bridge && f.tags.bridge !== "no") {
      ctx.strokeStyle = "#1b3438";
      ctx.lineWidth = f.width + 1.3;
      ctx.stroke();
    }
    ctx.strokeStyle = pattern(
      ctx,
      foot(f)
        ? f.tags.surface === "asphalt"
          ? "asphalt"
          : "paving"
        : "asphalt",
    );
    ctx.lineWidth = f.width;
    ctx.stroke();
    if (!foot(f) && f.width >= 6.2 && f.tags.lane_markings !== "no") {
      ctx.strokeStyle = "#d7d2b48c";
      ctx.lineWidth = 0.12;
      ctx.setLineDash([2.8, 4.2]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (f.tags.highway === "steps") {
      ctx.strokeStyle = "#625f56";
      ctx.lineWidth = f.width;
      ctx.setLineDash([0.11, 0.48]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  };
  const drawRail = (f) => {
    line(ctx, f.points);
    ctx.strokeStyle = "#716c5c";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.strokeStyle = "#47483e";
    ctx.lineWidth = 2.6;
    ctx.setLineDash([0.3, 0.8]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = "#bab7a0";
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.strokeStyle = "#50534a";
    ctx.lineWidth = 1.2;
    ctx.stroke();
  };
  for (const { roads, rails } of transportLayers(features)) {
    // Complete the road casings together so junctions at one level stay open.
    for (const road of roads.filter((f) => !foot(f))) drawRoadCasing(road);
    for (const road of roads) drawRoad(road);
    for (const rail of rails) drawRail(rail);
  }
  for (const f of features.filter((f) => f.kind === "building")) {
    ctx.save();
    ctx.translate(2.4, 3.2);
    path(ctx, f.points);
    ctx.fillStyle = "#17232255";
    ctx.fill("evenodd");
    ctx.restore();
    path(ctx, f.points);
    ctx.lineWidth = 0.6;
    ctx.strokeStyle = "#454a3c";
    ctx.stroke();
  }
  for (const f of features.filter(
    (f) => f.kind === "barrier" || f.kind === "treeRow",
  )) {
    if (f.kind === "barrier") {
      ctx.beginPath();
      const gates = world.gates.query(f.bounds);
      for (let i = 1; i < f.points.length; i++) {
        const a = f.points[i - 1],
          b = f.points[i],
          dx = b[0] - a[0],
          dz = b[1] - a[1],
          length = Math.hypot(dx, dz);
        if (!length) continue;
        const cuts = [];
        for (const gate of gates) {
          const t =
            ((gate.points[0] - a[0]) * dx + (gate.points[1] - a[1]) * dz) /
            (length * length);
          const px = a[0] + t * dx,
            pz = a[1] + t * dz;
          if (
            t >= 0 &&
            t <= 1 &&
            Math.hypot(px - gate.points[0], pz - gate.points[1]) < 1
          )
            cuts.push([
              Math.max(0, t - 1.6 / length),
              Math.min(1, t + 1.6 / length),
            ]);
        }
        cuts.sort((a, b) => a[0] - b[0]);
        let from = 0;
        for (const [start, end] of [...cuts, [1, 1]]) {
          if (start > from) {
            ctx.moveTo(a[0] + from * dx, a[1] + from * dz);
            ctx.lineTo(a[0] + start * dx, a[1] + start * dz);
          }
          from = Math.max(from, end);
        }
      }
    } else line(ctx, f.points);
    ctx.strokeStyle =
      f.kind === "treeRow" || f.tags.barrier === "hedge"
        ? "#344d30"
        : "#a49a7f";
    ctx.lineWidth =
      f.kind === "treeRow" ? 3 : f.tags.barrier === "hedge" ? 1.2 : 0.5;
    ctx.stroke();
    if (f.kind === "barrier") {
      ctx.strokeStyle = "#3b4439";
      ctx.lineWidth = 0.6;
      ctx.setLineDash([0.25, 2.2]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  for (const f of features.filter((f) => f.kind === "tree")) {
    const r = Math.min(
      6,
      Math.max(2, Number.parseFloat(f.tags.diameter_crown) / 2 || 3),
    );
    ctx.beginPath();
    ctx.ellipse(
      f.points[0] + 1.5,
      f.points[1] + 2,
      r * 0.95,
      r * 0.8,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fillStyle = "#1d302c55";
    ctx.fill();
  }
  for (const f of features.filter((f) => f.kind === "furniture")) {
    ctx.fillStyle = "#323e35";
    ctx.fillRect(f.points[0] - 0.9, f.points[1] - 0.4, 1.8, 0.8);
    ctx.fillStyle = "#a5926b";
    ctx.fillRect(f.points[0] - 0.9, f.points[1] - 0.4, 1.8, 0.22);
  }
  for (const f of features.filter((f) => f.kind === "lamp")) {
    ctx.strokeStyle = "#24342966";
    ctx.lineWidth = 0.18;
    ctx.beginPath();
    ctx.moveTo(...f.points);
    ctx.lineTo(f.points[0] + 2.4, f.points[1] + 3);
    ctx.stroke();
    ctx.fillStyle = "#ddcf9e";
    ctx.fillRect(f.points[0] - 0.18, f.points[1] - 0.18, 0.36, 0.36);
  }
  // Mask the visible map boundary; collision uses exactly the same rectangle.
  const b = world.bounds;
  ctx.fillStyle = "#273a35";
  const left = tx * size,
    top = tz * size;
  if (left < b[0]) ctx.fillRect(left, top, b[0] - left, size);
  if (top < b[1]) ctx.fillRect(left, top, size, b[1] - top);
  if (left + size > b[2]) ctx.fillRect(b[2], top, left + size - b[2], size);
  if (top + size > b[3]) ctx.fillRect(left, b[3], size, top + size - b[3]);
  return c;
}
