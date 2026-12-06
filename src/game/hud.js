// Minimap and full map, pre-rendered once from the mapped city at 1 px / 2 m,
// with hill shading from the LIDAR terrain.
export class MapImage {
  constructor(world, scale = 0.5) {
    const b = world.bounds;
    this.world = world;
    this.scale = scale;
    this.x0 = b[0];
    this.z0 = b[1];
    const w = Math.ceil((b[2] - b[0]) * scale),
      h = Math.ceil((b[3] - b[1]) * scale);
    const c = (this.canvas = document.createElement("canvas"));
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    // Hill shade + elevation tint.
    const img = ctx.createImageData(w, h),
      t = world.terrain;
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const x = b[0] + i / scale,
          z = b[1] + j / scale,
          e = t.heightAt(x, z),
          sx = t.heightAt(x + 3, z) - t.heightAt(x - 3, z),
          sz = t.heightAt(x, z + 3) - t.heightAt(x, z - 3),
          shade = Math.max(0.55, Math.min(1.25, 1 - (sx - sz) * 0.09)),
          k = Math.min(1, e / 90),
          o = (j * w + i) * 4;
        img.data[o] = (64 + 70 * k) * shade;
        img.data[o + 1] = (88 + 40 * k) * shade;
        img.data[o + 2] = (62 + 20 * k) * shade;
        img.data[o + 3] = 255;
      }
    ctx.putImageData(img, 0, 0);
    ctx.setTransform(scale, 0, 0, scale, -b[0] * scale, -b[1] * scale);
    const poly = (f) => {
      ctx.beginPath();
      for (const ring of f.points) ring.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
    };
    const line = (f) => {
      ctx.beginPath();
      f.points.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
    };
    for (const f of world.features) {
      if (f.kind === "green" || f.kind === "wood") {
        poly(f);
        ctx.fillStyle = f.kind === "wood" ? "#2f5530aa" : "#5d8a4688";
        ctx.fill("evenodd");
      }
    }
    for (const f of world.features)
      if (f.kind === "water") {
        poly(f);
        ctx.fillStyle = "#3b7ea1";
        ctx.fill("evenodd");
      }
    ctx.lineCap = ctx.lineJoin = "round";
    for (const f of world.features)
      if (f.kind === "building") {
        poly(f);
        ctx.fillStyle = "#3a3836";
        ctx.fill("evenodd");
      }
    const roads = world.features.filter((f) => f.kind === "road");
    const foot = (f) => /footway|path|steps|cycleway|track|corridor/.test(f.tags.highway);
    for (const f of roads.filter((f) => !foot(f))) {
      line(f);
      ctx.strokeStyle = "#1d1d1d";
      ctx.lineWidth = f.width + 4;
      ctx.stroke();
    }
    for (const f of roads.filter((f) => !foot(f))) {
      line(f);
      // Reserve yellow exclusively for the active mission route and marker.
      ctx.strokeStyle = ["primary", "trunk", "secondary"].includes(f.tags.highway) ? "#c5c7ca" : "#d8d9db";
      ctx.lineWidth = f.width + 2;
      ctx.stroke();
    }
    for (const f of world.features)
      if (f.kind === "rail" && !(f.tags.tunnel && f.tags.tunnel !== "no")) {
        line(f);
        ctx.strokeStyle = "#7a4b8f";
        ctx.lineWidth = 3;
        ctx.stroke();
      }
  }
}

export function drawRoute(ctx, route, toScreen) {
  if (!route || route.length < 2) return;
  ctx.save();
  ctx.beginPath();
  route.forEach(([x,z],i) => {
    const p=toScreen(x,z);
    if(i) ctx.lineTo(...p); else ctx.moveTo(...p);
  });
  ctx.lineJoin = ctx.lineCap = "round";
  ctx.strokeStyle = "#4b3900";
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.strokeStyle = "#ffdf24";
  ctx.lineWidth = 3.5;
  ctx.stroke();
  ctx.restore();
}

export function drawMinimap(ctx, map, player, size, { target = null, contactTarget = false, contacts = [], route = [], heading = 0, vehicles = [], trains = [], police = [], equipment = [] } = {}) {
  const [px, , pz] = player;
  const zoom = 1.1; // canvas px per map px
  ctx.save();
  ctx.clearRect(0, 0, size, size);
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = "#1c2622";
  ctx.fillRect(0, 0, size, size);
  const mx = (px - map.x0) * map.scale,
    mz = (pz - map.z0) * map.scale;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(map.canvas, mx - size / 2 / zoom, mz - size / 2 / zoom, size / zoom, size / zoom, 0, 0, size, size);
  const toScreen = (x, z) => [size / 2 + (x - px) * map.scale * zoom, size / 2 + (z - pz) * map.scale * zoom];
  drawRoute(ctx, route, toScreen);
  for (const t of trains)
    for (const b of t.boxes || []) {
      const [sx, sz] = toScreen(b.x, b.z);
      ctx.fillStyle = "#c58bff";
      ctx.fillRect(sx - 2, sz - 2, 4, 4);
    }
  for (const v of police) {
    const [sx, sz] = toScreen(v.x, v.z);
    ctx.fillStyle = Math.floor(performance.now() / 250) % 2 ? "#3b6bff" : "#ff3b3b";
    if(v.onFoot){ctx.fillRect(sx-2,sz-2,4,4);}
    else if(v.roadblock){
      ctx.fillRect(sx-5,sz-3,10,6);
      ctx.strokeStyle="#fff";ctx.lineWidth=1;ctx.strokeRect(sx-5,sz-3,10,6);
    }else{
      ctx.beginPath();ctx.arc(sx,sz,3.5,0,Math.PI*2);ctx.fill();
    }
  }
  for(const c of contacts){
    const [x,y]=toScreen(...c.point);
    ctx.fillStyle="#ff71cf";ctx.strokeStyle="#111";ctx.lineWidth=1.5;
    ctx.beginPath();ctx.moveTo(x,y-5);ctx.lineTo(x+5,y);ctx.lineTo(x,y+5);ctx.lineTo(x-5,y);ctx.closePath();ctx.fill();ctx.stroke();
  }
  for(const s of equipment){const [x,z]=toScreen(...s.point);ctx.fillStyle="#72edb0";ctx.fillRect(x-3,z-3,6,6);}
  if (target) {
    let [sx, sz] = toScreen(target[0], target[1]);
    const dx = sx - size / 2,
      dz = sz - size / 2,
      d = Math.hypot(dx, dz),
      max = size / 2 - 10;
    if (d > max) {
      sx = size / 2 + (dx / d) * max;
      sz = size / 2 + (dz / d) * max;
    }
    ctx.fillStyle = contactTarget ? "#ff71cf" : "#ffdd33";
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 2;
    ctx.beginPath();
    if(contactTarget){ctx.moveTo(sx,sz-7);ctx.lineTo(sx+7,sz);ctx.lineTo(sx,sz+7);ctx.lineTo(sx-7,sz);ctx.closePath();}
    else ctx.arc(sx, sz, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.translate(size / 2, size / 2);
  ctx.rotate(heading);
  ctx.fillStyle = "#fff";
  ctx.strokeStyle = "#000";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, -8);
  ctx.lineTo(5.5, 6);
  ctx.lineTo(0, 3);
  ctx.lineTo(-5.5, 6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = "#0008";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "#fff";
  ctx.font = "bold 12px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("N", size / 2, 14);
}
