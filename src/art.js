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
    asphalt: ["#46475f", "#55576e", "#37394e", "#66687e"],
    grass: ["#647739", "#819247", "#465f2d", "#9ca45a"],
    paving: ["#bdbb92", "#d1cba6", "#a6a584", "#c4c19b"],
    cobble: ["#a5a18c", "#bdb8a1", "#898674", "#ccc5ad"],
    water: ["#345b60", "#3a6266", "#426e71", "#527c7a"],
    wood: ["#3b5139", "#43593a", "#516545", "#2d4432"],
    dirt: ["#807e6a", "#8c8973", "#727561", "#96917d"],
  };
  const p = palettes[kind];
  ctx.fillStyle = p[0];
  ctx.fillRect(0, 0, 64, 64);
  if (kind === "paving" || kind === "cobble") {
    const h = kind === "cobble" ? 8 : 8,
      w = kind === "cobble" ? 16 : 8;
    ctx.fillStyle = "#777862";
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
  p.setTransform(new DOMMatrix().scale(kind === "water" ? 0.11 : 0.085));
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
export function roofTexture(kind, variation = 0) {
  const c = canvas(256),
    ctx = c.getContext("2d"),
    r = random(hash(kind) + variation * 77);
  const palettes = {
      slate: ["#627077", "#6b777b", "#5e6b71", "#768185"],
      red: ["#a26d50", "#ad7958", "#956047", "#b4815f"],
      flat: ["#747e7b", "#7e8881", "#6d7773", "#879087"],
      lead: ["#6d8988", "#789591", "#667f80", "#88a29b"],
    },
    p = palettes[kind];
  ctx.fillStyle = p[0];
  ctx.fillRect(0, 0, 256, 256);
  if (kind === "slate" || kind === "red")
    for (let y = 0; y < 256; y += 10)
      for (let x = -10; x < 256; x += 20) {
        ctx.fillStyle = p[Math.floor(r() * p.length)];
        ctx.fillRect(x + (y % 20 ? 10 : 0), y, 19, 9);
        ctx.fillStyle = "#17252b55";
        ctx.fillRect(x + (y % 20 ? 10 : 0), y + 9, 20, 1);
        ctx.fillStyle = "#e5d6b723";
        ctx.fillRect(x + (y % 20 ? 10 : 0) + 1, y + 1, 18, 1);
      }
  else if (kind === "lead")
    for (let y = 0; y < 256; y += 64)
      for (let x = 0; x < 256; x += 32) {
        ctx.fillStyle = p[Math.floor(r() * p.length)];
        ctx.fillRect(x, y, 31, 63);
        ctx.fillStyle = "#b7c2b3";
        ctx.fillRect(x, y, 1, 64);
        ctx.fillStyle = "#304d52";
        ctx.fillRect(x + 1, y, 1, 64);
      }
  else {
    for (let y = 0; y < 256; y += 64) {
      ctx.fillStyle = "#34423e66";
      ctx.fillRect(0, y, 256, 2);
    }
    for (let n = 0; n < 9; n++) {
      ctx.fillStyle = "#334c4430";
      ctx.fillRect(
        Math.floor(r() * 220),
        Math.floor(r() * 230),
        15 + r() * 25,
        5 + r() * 15,
      );
    }
  }
  for (let n = 0; n < 1800; n++) {
    ctx.fillStyle = r() > 0.5 ? "#061e2918" : "#f4e7c415";
    ctx.fillRect(Math.floor(r() * 256), Math.floor(r() * 256), 1, 1);
  }
  return textureFrom(c, true);
}
export function facadeTextures(kind) {
  const c = canvas(256),
    glow = canvas(256),
    ctx = c.getContext("2d"),
    light = glow.getContext("2d"),
    r = random(hash(kind));
  const base = { brick: "#9d6040", stone: "#b8ab89", pale: "#d0cbb0" }[kind];
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);
  light.fillStyle = "#000";
  light.fillRect(0, 0, 256, 256);
  const course = kind === "brick" ? 4 : kind === "stone" ? 8 : 16,
    width = kind === "brick" ? 12 : kind === "stone" ? 24 : 64;
  for (let y = 0; y < 256; y += course)
    for (let x = -width; x < 256; x += width) {
      ctx.fillStyle = r() > 0.5 ? "#44271842" : "#ffda9540";
      ctx.fillRect(
        x + (((y / course) % 2) * width) / 2,
        y,
        width - 1,
        course - 1,
      );
    }
  // Pronounced stone string courses, lintels and sash frames read at game scale.
  for (let y = 0; y < 256; y += 85) {
    ctx.fillStyle = "#493c2b88"; ctx.fillRect(0,y+5,256,3);
    ctx.fillStyle = "#dec79a"; ctx.fillRect(0,y+2,256,3);
    ctx.fillStyle = "#f2dcb144"; ctx.fillRect(0,y+1,256,1);
  }
  for (let row = 0; row < 3; row++)
    for (let column = 0; column < 3; column++) {
      const x = 28 + column * 85,
        y = 24 + row * 85,
        lit = r() > 0.62;
      ctx.fillStyle = "#363b38";
      ctx.fillRect(x - 3, y - 3, 31, 43);
      ctx.fillStyle = kind === "pale" ? "#d9d6bd" : "#bdbaa6";
      ctx.fillRect(x - 2, y - 2, 29, 41);
      ctx.fillStyle = ["#304e69", "#45647c", "#273a50"][Math.floor(r() * 3)];
      ctx.fillRect(x, y, 25, 37);
      ctx.fillStyle = "#a9d5ee88";
      ctx.fillRect(x + 2, y + 2, 9, 15);
      ctx.fillStyle = "#c9c5ac";
      ctx.fillRect(x + 11, y, 2, 37);
      ctx.fillRect(x, y + 17, 25, 2);
      ctx.fillRect(x - 4, y + 39, 33, 3);
      ctx.fillStyle = "#46372999"; ctx.fillRect(x-4,y+42,33,2);
      ctx.fillStyle = kind === "brick" ? "#d6ba89" : "#e1d1a9"; ctx.fillRect(x-4,y-5,33,3);
      if (lit) {
        light.fillStyle = ["#ffe2a4", "#d7ba86", "#c6d7cf"][
          Math.floor(r() * 3)
        ];
        light.fillRect(x, y, 25, 37);
        light.fillStyle = "#070706";
        light.fillRect(x + 11, y, 2, 37);
        light.fillRect(x, y + 17, 25, 2);
        if (r() > 0.6) light.fillRect(x, y, 25, 9);
      }
    }
  return { map: textureFrom(c, true), emissiveMap: textureFrom(glow, true) };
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
        : new THREE.IcosahedronGeometry(1, 1);
    g.scale(size, size * 0.8, size);
    g.rotateY(r() * 6.28);
    g.translate(x, y, z);
    const colors = new Float32Array(g.attributes.position.count * 3),
      palette = ["#385e21", "#658b2b", "#497629", "#9eaf3e"];
    for (let i = 0; i < g.attributes.position.count; i += 3) {
      const color = new THREE.Color(palette[Math.floor(r() * palette.length)]);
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
