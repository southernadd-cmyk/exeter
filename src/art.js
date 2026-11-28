import * as THREE from "three";
import { hash } from "./geo.js";
import { PLAYER } from "./motion.js";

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
    asphalt: ["#484a49", "#565752", "#3b403e", "#686963"],
    grass: ["#65744b", "#788350", "#536844", "#8b925c"],
    paving: ["#aaa496", "#b3ad9e", "#8d8d82", "#9f9c91"],
    cobble: ["#99988a", "#aaa697", "#83877e", "#b6b1a0"],
    water: ["#345b60", "#3a6266", "#426e71", "#527c7a"],
    wood: ["#3b5139", "#43593a", "#516545", "#2d4432"],
    dirt: ["#807e6a", "#8c8973", "#727561", "#96917d"],
  };
  const p = palettes[kind];
  ctx.fillStyle = p[0];
  ctx.fillRect(0, 0, 64, 64);
  if (kind === "paving" || kind === "cobble") {
    const h = kind === "cobble" ? 7 : 12,
      w = kind === "cobble" ? 9 : 20;
    ctx.fillStyle = "#757b70";
    ctx.fillRect(0, 0, 64, 64);
    for (let y = -h; y < 64; y += h)
      for (let x = -w; x < 64; x += w) {
        ctx.fillStyle = p[Math.floor(r() * p.length)];
        ctx.fillRect(
          x + ((Math.round(y / h) % 2) * w) / 2 + 1,
          y + 1,
          w - 1,
          h - 1,
        );
      }
  }
  for (let i = 0; i < 850; i++) {
    ctx.globalAlpha = kind === "water" ? 0.2 : 0.35;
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
  t.minFilter = THREE.LinearMipmapLinearFilter;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
export function roofTexture(kind, variation = 0) {
  const c = canvas(256),
    ctx = c.getContext("2d"),
    r = random(hash(kind) + variation * 77);
  const palettes = {
    slate: ["#707d7e", "#819092", "#5e6e73", "#8a9695"],
    red: ["#a87558", "#bc8764", "#855c47", "#c5906b"],
    flat: ["#92968c", "#9ca093", "#7c857b", "#a6a69a"],
    lead: ["#7b9796", "#90a8a4", "#687e80", "#9badaa"],
  };
  const p = palettes[kind];
  ctx.fillStyle = p[0];
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 6)
    for (let x = -8; x < 256; x += 12) {
      ctx.fillStyle = p[Math.floor(r() * p.length)];
      ctx.fillRect(x + (y % 12 ? 6 : 0), y, 11, 5);
      ctx.fillStyle = "#1e302733";
      ctx.fillRect(x + (y % 12 ? 6 : 0), y + 5, 12, 1);
    }
  if (kind !== "flat") {
    ctx.fillStyle = "#091a2b36";
    ctx.fillRect(0, 0, 256, 127);
    ctx.fillStyle = "#ffffd013";
    ctx.fillRect(0, 129, 256, 127);
    ctx.fillStyle = "#364541";
    ctx.fillRect(0, 125, 256, 5);
    ctx.fillStyle = "#b5b8a4";
    ctx.fillRect(0, 128, 256, 2);
    ctx.fillStyle = "#18282533";
    ctx.fillRect(0, 1, 256, 4);
    ctx.fillRect(0, 251, 256, 5);
  } else {
    for (let i = 0; i < 5; i++) {
      const x = 20 + Math.floor(r() * 200),
        y = 20 + Math.floor(r() * 200);
      ctx.fillStyle = "#454d47";
      ctx.fillRect(x + 2, y + 3, 22, 15);
      ctx.fillStyle = "#b1b5aa";
      ctx.fillRect(x, y, 22, 13);
      ctx.fillStyle = "#6a7972";
      ctx.fillRect(x + 3, y + 3, 16, 7);
    }
    ctx.strokeStyle = "#c4c2ac";
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, 252, 252);
  }
  // Small, original roof details: chimney stacks, flashing and weathering.
  if (kind !== "lead" && kind !== "flat")
    for (let i = 0; i < 2 + (variation % 2); i++) {
      const x = 25 + Math.floor(r() * 190),
        y = 50 + Math.floor(r() * 150);
      ctx.fillStyle = "#24322d88";
      ctx.fillRect(x + 3, y + 4, 13, 12);
      ctx.fillStyle = "#9b927d";
      ctx.fillRect(x, y, 10, 10);
      ctx.fillStyle = "#3e4841";
      ctx.fillRect(x + 2, y + 1, 6, 4);
    }
  return textureFrom(c);
}
export function wallTexture() {
  const c = canvas(),
    ctx = c.getContext("2d");
  ctx.fillStyle = "#8e8470";
  ctx.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 8)
    for (let x = -16; x < 64; x += 16) {
      ctx.fillStyle = "#665f51";
      ctx.fillRect(x + (y % 16 ? 8 : 0), y, 15, 7);
      ctx.fillStyle = "#a3987b";
      ctx.fillRect(x + (y % 16 ? 8 : 0), y, 15, 1);
    }
  return textureFrom(c, true);
}
export function treeTexture(variant = 0) {
  const c = canvas(64),
    ctx = c.getContext("2d"),
    r = random(539 + variant * 91);
  const colors = [
    "#213d2a",
    "#304c2e",
    "#415b32",
    "#536b38",
    "#698047",
    "#7d8e52",
  ];
  for (let i = 0; i < 115; i++) {
    const a = r() * Math.PI * 2,
      d = Math.sqrt(r()) * 22,
      x = Math.round(31 + Math.cos(a) * d),
      y = Math.round(31 + Math.sin(a) * d),
      radius = 4 + Math.floor(r() * 7);
    ctx.fillStyle =
      colors[
        Math.min(5, Math.max(0, Math.floor((45 - x - y) / 18 + 3 + r() * 2)))
      ];
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#b2b56a33";
    ctx.fillRect(x - 2, y - 3, 3, 1);
  }
  return textureFrom(c);
}
export function playerAtlas() {
  const c = canvas(
    PLAYER.width * PLAYER.columns,
    PLAYER.height * PLAYER.directions,
  );
  const ctx = c.getContext("2d");
  for (let direction = 0; direction < PLAYER.directions; direction++) {
    const angle = (direction * Math.PI * 2) / PLAYER.directions;
    const forward = [Math.sin(angle), -Math.cos(angle)],
      right = [Math.cos(angle), Math.sin(angle)];
    for (let frame = 0; frame < PLAYER.columns; frame++) {
      ctx.save();
      ctx.translate(frame * PLAYER.width, direction * PLAYER.height);
      ctx.beginPath();
      ctx.rect(0, 0, PLAYER.width, PLAYER.height);
      ctx.clip();
      const phase = ((frame - 1) / PLAYER.frames) * Math.PI * 2;
      const stride = frame ? Math.sin(phase) : 0;
      const bob = frame ? Math.cos(phase * 2) * 0.025 : 0;
      const P = (side, front, height) => [
        Math.round(16 + (right[0] * side + forward[0] * front) * 24),
        Math.round(
          30 + (right[1] * side + forward[1] * front) * 14 - height * 14,
        ),
      ];
      const line = (a, b, color, width) => {
        ctx.beginPath();
        ctx.moveTo(...a);
        ctx.lineTo(...b);
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.lineCap = "round";
        ctx.stroke();
      };
      const polygon = (points, color) => {
        ctx.beginPath();
        points.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.fill();
      };
      const limbs = [-1, 1].map((side) => {
        const swing = stride * side;
        return {
          side,
          hip: P(side * 0.17, 0, 0.76 + bob),
          knee: P(side * 0.18, swing * 0.15, 0.39),
          foot: P(side * 0.18, swing * 0.34, 0.04 + Math.max(0, -swing) * 0.08),
          shoulder: P(side * 0.34, 0, 1.25 + bob),
          elbow: P(side * 0.42, -swing * 0.12, 1.02 + bob),
          hand: P(side * 0.45, -swing * 0.27, 0.8 + bob),
        };
      });
      // Screen-depth ordering changes with facing, rather than rotating a front view.
      limbs.sort((a, b) => a.foot[1] - b.foot[1]);
      for (const l of limbs) {
        line(l.hip, l.knee, "#14242d", 5);
        line(l.knee, l.foot, "#14242d", 5);
        line(l.hip, l.knee, "#3e5362", 3);
        line(l.knee, l.foot, "#354c5c", 3);
        line(
          [l.foot[0] - 1, l.foot[1]],
          [l.foot[0] + 1, l.foot[1]],
          "#c7c8b8",
          4,
        );
      }
      const arm = (l) => {
        line(l.shoulder, l.elbow, "#1d3740", 5);
        line(l.elbow, l.hand, "#446f79", 4);
        ctx.fillStyle = "#d6b58b";
        ctx.fillRect(l.hand[0] - 1, l.hand[1] - 1, 3, 3);
      };
      const frontArms = limbs.filter((l) => l.hand[1] > P(0, 0, 0.98)[1]);
      for (const l of limbs.filter((l) => !frontArms.includes(l))) arm(l);
      // Give the jacket depth so side-on views retain a proper body silhouette.
      const front = forward[1] > 0 ? 0.16 : -0.16;
      const side = right[1] > 0 ? 1 : -1;
      polygon(
        [
          P(-0.34, front, 1.3 + bob),
          P(0.34, front, 1.3 + bob),
          P(0.24, front, 0.74 + bob),
          P(-0.24, front, 0.74 + bob),
        ],
        forward[1] > 0 ? "#58838c" : "#416d79",
      );
      polygon(
        [
          P(side * 0.34, -0.16, 1.3 + bob),
          P(side * 0.34, 0.16, 1.3 + bob),
          P(side * 0.24, 0.16, 0.74 + bob),
          P(side * 0.24, -0.16, 0.74 + bob),
        ],
        "#355b68",
      );
      polygon(
        [
          P(-0.34, -0.16, 1.3 + bob),
          P(0.34, -0.16, 1.3 + bob),
          P(0.34, 0.16, 1.3 + bob),
          P(-0.34, 0.16, 1.3 + bob),
        ],
        "#72949b",
      );
      line(P(-0.3, 0, 1.25 + bob), P(-0.23, 0, 0.82 + bob), "#80a0a2", 2);
      if (forward[1] > 0.2)
        line(P(0, 0.02, 1.25 + bob), P(0, 0.02, 0.78 + bob), "#a7b5a8", 1);
      else line(P(-0.28, 0, 1.13 + bob), P(0.28, 0, 1.13 + bob), "#294f5c", 1);
      for (const l of frontArms) arm(l);
      const head = P(0, 0.015, 1.65 + bob);
      ctx.fillStyle = "#342d27";
      ctx.beginPath();
      ctx.arc(head[0], head[1], 5, 0, Math.PI * 2);
      ctx.fill();
      const visibleFace = (forward[1] + 1) / 2;
      const face = [head[0] + forward[0] * 2.7, head[1] + forward[1] * 2.7];
      if (visibleFace > 0.14) {
        ctx.fillStyle = "#ddbc90";
        ctx.beginPath();
        ctx.ellipse(
          Math.round(face[0]),
          Math.round(face[1]),
          visibleFace > 0.7 ? 3.5 : 2,
          visibleFace > 0.7 ? 2.5 : 3,
          0,
          0,
          Math.PI * 2,
        );
        ctx.fill();
        ctx.fillStyle = "#3a342b";
        const eye = [Math.round(face[0] + forward[0]), Math.round(face[1] - 1)];
        ctx.fillRect(eye[0], eye[1], 1, 1);
        if (visibleFace > 0.7) ctx.fillRect(eye[0] - 3, eye[1], 1, 1);
      }
      ctx.fillStyle = "#8c7454";
      ctx.fillRect(head[0] - 3, head[1] - 3, 4, 2);
      ctx.restore();
    }
  }
  const pixels = ctx.getImageData(0, 0, c.width, c.height);
  for (let i = 3; i < pixels.data.length; i += 4)
    pixels.data[i] = pixels.data[i] > 100 ? 255 : 0;
  ctx.putImageData(pixels, 0, 0);
  const t = textureFrom(c);
  t.repeat.set(1 / PLAYER.columns, 1 / PLAYER.directions);
  t.generateMipmaps = false;
  t.minFilter = THREE.NearestFilter;
  return t;
}

export function cathedralTexture(kind) {
  const c = canvas(128),
    ctx = c.getContext("2d"),
    r = random(1205);
  if (kind === "stone") {
    ctx.fillStyle = "#b6b09b";
    ctx.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 16)
      for (let x = -32; x < 128; x += 32) {
        ctx.fillStyle = ["#ded6bc", "#c8c1a9", "#d4cbb2", "#c0b9a4"][
          Math.floor(r() * 4)
        ];
        ctx.fillRect(x + (y % 32 ? 16 : 0) + 1, y + 1, 31, 15);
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
  const roads = features
    .filter((f) => f.kind === "road")
    .sort((a, b) => (Number(a.tags.layer) || 0) - (Number(b.tags.layer) || 0));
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
  for (const f of roads.filter((f) => !foot(f))) {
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
  }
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
  for (const f of roads.filter((f) => !f.tags.bridge || f.tags.bridge === "no"))
    drawRoad(f);
  for (const f of roads.filter((f) => f.tags.bridge && f.tags.bridge !== "no"))
    drawRoad(f);
  for (const f of features.filter((f) => f.kind === "rail")) {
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
