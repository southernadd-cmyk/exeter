// Build the terrain grid and measured building heights from Environment
// Agency LIDAR composites (1 m, Open Government Licence v3).
//   DTM  = bare-earth terrain (bridges and buildings removed)
//   DSM  = last-return surface model (roofs, bridges, ground)
// DSM − DTM inside each OSM footprint gives the measured roof height.
// Downloads are cached in .cache/lidar; gameplay never contacts the service.
import fs from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import proj4 from "proj4";
import { fromArrayBuffer } from "geotiff";
import { project, unproject, pointInPolygon, boundsOf } from "../src/geo.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cache = path.join(root, ".cache/lidar");
fs.mkdirSync(cache, { recursive: true });
const BNG =
  "+proj=tmerc +lat_0=49 +lon_0=-2 +k=0.9996012717 +x_0=400000 +y_0=-100000 +ellps=airy +towgs84=446.448,-125.157,542.06,0.15,0.247,0.842,-20.489 +units=m +no_defs";
const toBNG = proj4("EPSG:4326", BNG);
const SERVICES = {
  dtm: [
    "lidar-composite-digital-terrain-model-dtm-1m",
    "13787b9a-26a4-4775-8523-806d13af58fc__Lidar_Composite_Elevation_DTM_1m",
  ],
  dsm: [
    "lidar-composite-digital-surface-model-last-return-dsm-1m",
    "9ba4d5ac-d596-445a-9056-dae3ddec0178__Lidar_Composite_Elevation_LZ_DSM_1m",
  ],
};
const TILE = 1000;
const data = JSON.parse(
  fs.readFileSync(path.join(root, "public/data/exeter.geojson"), "utf8"),
);
const [w, s, e, n] = data.bbox;
const MARGIN = 0.002;
const corners = [
  [w - MARGIN, s - MARGIN],
  [w - MARGIN, n + MARGIN],
  [e + MARGIN, s - MARGIN],
  [e + MARGIN, n + MARGIN],
].map((c) => toBNG.forward(c));
const E0 = Math.floor(Math.min(...corners.map((c) => c[0])) / 100) * 100;
const N0 = Math.floor(Math.min(...corners.map((c) => c[1])) / 100) * 100;
const E1 = Math.ceil(Math.max(...corners.map((c) => c[0])) / 100) * 100;
const N1 = Math.ceil(Math.max(...corners.map((c) => c[1])) / 100) * 100;
const W = E1 - E0,
  H = N1 - N0;
console.log(`BNG extent E ${E0}–${E1}, N ${N0}–${N1} (${W}×${H} m)`);

async function tile(type, e0, n0) {
  const file = path.join(cache, `${type}_${e0}_${n0}.tif`);
  if (!fs.existsSync(file)) {
    const [service, id] = SERVICES[type];
    const url =
      `https://environment.data.gov.uk/spatialdata/${service}/wcs?service=WCS&version=2.0.1` +
      `&request=GetCoverage&CoverageId=${id}&format=image/tiff` +
      `&subset=E(${e0},${e0 + TILE})&subset=N(${n0},${n0 + TILE})`;
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(url);
      const buf = Buffer.from(await res.arrayBuffer());
      if (res.ok && buf.length > 10000) {
        fs.writeFileSync(file, buf);
        break;
      }
      if (attempt >= 4)
        throw new Error(`${type} ${e0},${n0}: HTTP ${res.status}`);
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
    console.log(`fetched ${type} ${e0},${n0}`);
  }
  const buf = fs.readFileSync(file);
  const tiff = await fromArrayBuffer(
    buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length),
  );
  const image = await tiff.getImage();
  const [ox, oy] = image.getOrigin();
  const [rx, ry] = image.getResolution();
  const [raster] = await image.readRasters();
  return {
    raster,
    width: image.getWidth(),
    height: image.getHeight(),
    ox,
    oy,
    rx,
    ry,
    nodata: image.getGDALNoData(),
  };
}

// Mosaic each model into one Float32 grid, 1 m cells, row 0 = north edge.
async function mosaic(type) {
  const grid = new Float32Array(W * H).fill(NaN);
  for (let e0 = Math.floor(E0 / TILE) * TILE; e0 < E1; e0 += TILE)
    for (let n0 = Math.floor(N0 / TILE) * TILE; n0 < N1; n0 += TILE) {
      const t = await tile(type, e0, n0);
      for (let r = 0; r < t.height; r++) {
        const northing = t.oy - (r + 0.5) * Math.abs(t.ry);
        const gy = Math.floor(N1 - northing);
        if (gy < 0 || gy >= H) continue;
        for (let c = 0; c < t.width; c++) {
          const easting = t.ox + (c + 0.5) * Math.abs(t.rx);
          const gx = Math.floor(easting - E0);
          if (gx < 0 || gx >= W) continue;
          const v = t.raster[r * t.width + c];
          if (v !== t.nodata && v > -100 && v < 2000) grid[gy * W + gx] = v;
        }
      }
    }
  let missing = 0;
  for (const v of grid) if (Number.isNaN(v)) missing++;
  console.log(`${type}: ${((missing / grid.length) * 100).toFixed(2)}% empty`);
  return grid;
}
const dtm = await mosaic("dtm");
const dsm = await mosaic("dsm");

// Fill DTM gaps (open water is often void) by repeated neighbour averaging.
for (let pass = 0; pass < 200; pass++) {
  let filled = 0;
  const copy = dtm.slice();
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (!Number.isNaN(copy[i])) continue;
      let sum = 0,
        count = 0;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = x + dx,
          ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const v = copy[ny * W + nx];
        if (!Number.isNaN(v)) {
          sum += v;
          count++;
        }
      }
      if (count) {
        dtm[i] = sum / count;
        filled++;
      }
    }
  if (!filled) break;
}

// Local game metres → BNG is very nearly affine over 3.5 km; fit it once.
const samples = [];
for (let i = 0; i <= 10; i++)
  for (let j = 0; j <= 10; j++) {
    const lon = w + ((e - w) * i) / 10,
      lat = s + ((n - s) * j) / 10;
    samples.push([project([lon, lat]), toBNG.forward([lon, lat])]);
  }
function fit(component) {
  // Least squares: v = a*x + b*z + c
  const m = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ],
    r = [0, 0, 0];
  for (const [[x, z], out] of samples) {
    const row = [x, z, 1];
    for (let a = 0; a < 3; a++) {
      r[a] += row[a] * out[component];
      for (let b = 0; b < 3; b++) m[a][b] += row[a] * row[b];
    }
  }
  // Gaussian elimination
  for (let i = 0; i < 3; i++) {
    for (let k = i + 1; k < 3; k++) {
      const f = m[k][i] / m[i][i];
      for (let j = i; j < 3; j++) m[k][j] -= f * m[i][j];
      r[k] -= f * r[i];
    }
  }
  const out = [0, 0, 0];
  for (let i = 2; i >= 0; i--) {
    let v = r[i];
    for (let j = i + 1; j < 3; j++) v -= m[i][j] * out[j];
    out[i] = v / m[i][i];
  }
  return out;
}
const fe = fit(0),
  fn = fit(1);
let maxError = 0;
for (const [[x, z], [be, bn]] of samples)
  maxError = Math.max(
    maxError,
    Math.hypot(fe[0] * x + fe[1] * z + fe[2] - be, fn[0] * x + fn[1] * z + fn[2] - bn),
  );
console.log(`affine game→BNG max error ${maxError.toFixed(3)} m`);
const pixel = (x, z) => [
  fe[0] * x + fe[1] * z + fe[2] - E0,
  N1 - (fn[0] * x + fn[1] * z + fn[2]),
];
function sample(grid, x, z) {
  const [px, py] = pixel(x, z);
  const gx = Math.min(W - 2, Math.max(0, px - 0.5)),
    gy = Math.min(H - 2, Math.max(0, py - 0.5));
  const x0 = Math.floor(gx),
    y0 = Math.floor(gy),
    tx = gx - x0,
    ty = gy - y0;
  const a = grid[y0 * W + x0],
    b = grid[y0 * W + x0 + 1],
    c = grid[(y0 + 1) * W + x0],
    d = grid[(y0 + 1) * W + x0 + 1];
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}

// Terrain grid in game coordinates: 4 m cells, centimetres, Uint16.
const gameBounds = [
  ...project([w, n]),
  ...project([e, s]),
];
const STEP = 4;
const gw = Math.ceil((gameBounds[2] - gameBounds[0]) / STEP) + 1,
  gh = Math.ceil((gameBounds[3] - gameBounds[1]) / STEP) + 1;
const heights = new Uint16Array(gw * gh);
let lo = Infinity,
  hi = -Infinity;
for (let j = 0; j < gh; j++)
  for (let i = 0; i < gw; i++) {
    const x = gameBounds[0] + i * STEP,
      z = gameBounds[1] + j * STEP;
    // Average a 4×4 block of 1 m cells so the mesh is not aliased.
    let sum = 0;
    for (let a = -1.5; a <= 1.5; a++)
      for (let b = -1.5; b <= 1.5; b++) sum += sample(dtm, x + a, z + b);
    const v = sum / 16;
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
    heights[j * gw + i] = Math.round(Math.max(0, v) * 100);
  }
console.log(`terrain ${gw}×${gh} @ ${STEP} m, ${lo.toFixed(1)}–${hi.toFixed(1)} m AOD`);
const header = Buffer.alloc(32);
header.write("EXTR", 0);
header.writeUInt32LE(gw, 4);
header.writeUInt32LE(gh, 8);
header.writeFloatLE(gameBounds[0], 12);
header.writeFloatLE(gameBounds[1], 16);
header.writeFloatLE(STEP, 20);
const terrainBin = Buffer.concat([header, Buffer.from(heights.buffer)]);
fs.writeFileSync(path.join(root, "public/data/terrain.bin.gz"), gzipSync(terrainBin, { level: 9 }));

// Measured building heights.
const pct = (sorted, p) =>
  sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)))];
const buildings = {};
let measured = 0,
  total = 0;
for (const f of data.features) {
  if (f.properties.kind !== "building") continue;
  total++;
  const polys =
    f.geometry.type === "MultiPolygon" ? f.geometry.coordinates : [f.geometry.coordinates];
  const surface = [],
    ground = [];
  for (const poly of polys) {
    const rings = poly.map((r) => r.map(project));
    const b = boundsOf(rings[0]);
    // Ground: DTM sampled around the outline.
    for (const ring of rings.slice(0, 1))
      for (let i = 1; i < ring.length; i++) {
        const [ax, az] = ring[i - 1],
          [bx, bz] = ring[i],
          len = Math.hypot(bx - ax, bz - az);
        for (let t = 0; t < len; t += 1.5)
          ground.push(sample(dtm, ax + ((bx - ax) * t) / len, az + ((bz - az) * t) / len));
      }
    // Roof: DSM at 0.7 m spacing, keeping 0.6 m clear of the walls.
    for (let x = b[0] + 0.35; x < b[2]; x += 0.7)
      for (let z = b[1] + 0.35; z < b[3]; z += 0.7) {
        if (!pointInPolygon(x, z, rings)) continue;
        let edge = false;
        for (const [dx, dz] of [
          [0.6, 0],
          [-0.6, 0],
          [0, 0.6],
          [0, -0.6],
        ])
          if (!pointInPolygon(x + dx, z + dz, rings)) edge = true;
        if (edge) continue;
        const v = sample(dsm, x, z);
        if (Number.isFinite(v)) surface.push(v);
      }
  }
  if (!ground.length) continue;
  ground.sort((a, b) => a - b);
  const base = pct(ground, 0.1);
  const record = { g: +base.toFixed(2), gmin: +ground[0].toFixed(2) };
  if (surface.length >= 3) {
    surface.sort((a, b) => a - b);
    const top = pct(surface, 0.95) - base,
      eaves = pct(surface, 0.12) - base;
    // Below 2 m usually means the building was not there when flown.
    if (top >= 2.2 && top < 120) {
      record.h = +top.toFixed(2);
      record.e = +Math.max(1.8, Math.min(top, eaves)).toFixed(2);
      measured++;
    }
  }
  buildings[f.id] = [record.g, record.gmin, record.h ?? null, record.e ?? null];
}
console.log(`building heights measured for ${measured}/${total}`);

// Tree heights from the surface model, for mapped trees.
const trees = {};
for (const f of data.features) {
  if (f.properties.kind !== "tree") continue;
  const [x, z] = project(f.geometry.coordinates);
  let top = -Infinity;
  for (let a = -2; a <= 2; a++)
    for (let b = -2; b <= 2; b++) top = Math.max(top, sample(dsm, x + a, z + b));
  const h = top - sample(dtm, x, z);
  if (h > 2 && h < 45) trees[f.id] = +h.toFixed(1);
}
console.log(`tree heights measured for ${Object.keys(trees).length}`);

// Bridge decks: the bare-earth model removes them, the surface model keeps
// them. At each vertex of a mapped road or rail bridge, take a low percentile
// of the surface along ±4 m of the line and ±1 m across it, which reads the
// deck rather than trains, vehicles or overhanging trees. Where the survey
// shows nothing sensible (a newer bridge, a gap), keep the graded value (null).
const bridges = {};
let deckVertices = 0,
  deckMeasured = 0;
for (const f of data.features) {
  const k = f.properties.kind;
  if ((k !== "road" && k !== "rail") || !f.properties.bridge || f.properties.bridge === "no") continue;
  if (f.geometry.type !== "LineString") continue;
  const pts = f.geometry.coordinates.map(project);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const at = (s) => {
    s = Math.max(0, Math.min(cum.at(-1), s));
    let i = 1;
    while (i < pts.length - 1 && cum[i] < s) i++;
    const t = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1),
      [ax, az] = pts[i - 1],
      [bx, bz] = pts[i],
      l = Math.hypot(bx - ax, bz - az) || 1;
    return [ax + (bx - ax) * t, az + (bz - az) * t, (bz - az) / l, -(bx - ax) / l];
  };
  const levels = pts.map((_, i) => {
    deckVertices++;
    const vals = [];
    for (let d = -4; d <= 4; d += 0.5)
      for (const c of [-1, 0, 1]) {
        const [x, z, nx, nz] = at(cum[i] + d);
        const v = sample(dsm, x + nx * c, z + nz * c);
        if (Number.isFinite(v) && v > -10 && v < 400) vals.push(v);
      }
    if (vals.length < 10) return null;
    vals.sort((a, b) => a - b);
    const deck = pct(vals, 0.3),
      ground = sample(dtm, ...pts[i]);
    // A deck below the ground under it, or towering over it, is not a deck.
    if (!Number.isFinite(ground) || deck < ground - 0.5 || deck - ground > 40) return null;
    deckMeasured++;
    return +deck.toFixed(2);
  });
  if (levels.some((v) => v != null)) bridges[f.id] = levels;
}
console.log(`bridge deck levels measured at ${deckMeasured}/${deckVertices} vertices`);

// Walls: the crest level every 2 m along each mapped wall, city wall and
// retaining wall. Across the line, take the highest of the along-line
// medians (the crest is narrower than a 1 m pixel); compare with the
// bare-earth ground 2.5 m either side. Null where the survey shows no wall
// (a garden wall too thin to resolve, a wall newer than the flight).
const WALLS = ["wall", "city_wall", "retaining_wall"];
const wallsFile = path.join(root, "public/data/walls.geojson");
const extraWalls = fs.existsSync(wallsFile) ? JSON.parse(fs.readFileSync(wallsFile, "utf8")).features : [];
// Houses are often built against a wall: surface samples on a mapped roof
// (or within 0.7 m of one, the pixel blur) are not the wall.
const roofs = new Map(),
  BUCKET = 20;
for (const f of data.features) {
  if (f.properties.kind !== "building") continue;
  const polys = f.geometry.type === "MultiPolygon" ? f.geometry.coordinates : [f.geometry.coordinates];
  for (const poly of polys) {
    const rings = poly.map((r) => r.map(project)),
      b = boundsOf(rings[0]);
    const entry = { rings, b: [b[0] - 0.7, b[1] - 0.7, b[2] + 0.7, b[3] + 0.7] };
    for (let i = Math.floor(entry.b[0] / BUCKET); i <= Math.floor(entry.b[2] / BUCKET); i++)
      for (let j = Math.floor(entry.b[1] / BUCKET); j <= Math.floor(entry.b[3] / BUCKET); j++) {
        const k = `${i},${j}`;
        if (!roofs.has(k)) roofs.set(k, []);
        roofs.get(k).push(entry);
      }
  }
}
const onRoof = (x, z) =>
  (roofs.get(`${Math.floor(x / BUCKET)},${Math.floor(z / BUCKET)}`) || []).some(
    ({ rings, b }) =>
      x >= b[0] &&
      x <= b[2] &&
      z >= b[1] &&
      z <= b[3] &&
      [[0, 0], [0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]].some(([a, c]) => pointInPolygon(x + a, z + c, rings)),
  );
const walls = {};
let wallSamples = 0,
  wallMeasured = 0;
for (const f of [...data.features, ...extraWalls]) {
  if (f.properties.kind !== "barrier" || !WALLS.includes(f.properties.barrier)) continue;
  if (f.geometry.type !== "LineString") continue;
  const pts = f.geometry.coordinates.map(project);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const at = (s) => {
    s = Math.max(0, Math.min(cum.at(-1), s));
    let i = 1;
    while (i < pts.length - 1 && cum[i] < s) i++;
    const t = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1),
      [ax, az] = pts[i - 1],
      [bx, bz] = pts[i],
      l = Math.hypot(bx - ax, bz - az) || 1;
    return [ax + (bx - ax) * t, az + (bz - az) * t, (bz - az) / l, -(bx - ax) / l];
  };
  const count = Math.max(2, Math.ceil(cum.at(-1) / 2) + 1);
  const tops = [];
  for (let k = 0; k < count; k++) {
    wallSamples++;
    const s0 = (cum.at(-1) * k) / (count - 1);
    const [x, z, nx, nz] = at(s0);
    let crest = -Infinity;
    for (const c of [-0.5, 0, 0.5]) {
      const vals = [];
      for (let d = -1; d <= 1; d += 0.5) {
        const [px, pz] = at(s0 + d);
        if (onRoof(px + nx * c, pz + nz * c)) continue;
        const v = sample(dsm, px + nx * c, pz + nz * c);
        if (Number.isFinite(v) && v > -10 && v < 400) vals.push(v);
      }
      if (vals.length >= 3) crest = Math.max(crest, pct(vals.sort((a, b) => a - b), 0.5));
    }
    const sides = [sample(dtm, x + nx * 2.5, z + nz * 2.5), sample(dtm, x - nx * 2.5, z - nz * 2.5)];
    const low = Math.min(...sides);
    // A wall is narrow: beside it, at least one side is open ground. Where
    // the surface stands high on both sides too, it is tree canopy (or a
    // roof) over the wall, not the wall.
    const open = [1, -1].some((sgn, i) => {
      const vals = [-1, 0, 1].map((d) => {
        const [px, pz] = at(s0 + d);
        return sample(dsm, px + nx * 2.5 * sgn, pz + nz * 2.5 * sgn);
      });
      return pct(vals.sort((a, b) => a - b), 0.5) - sides[i] < 1;
    });
    const ok = open && Number.isFinite(crest) && Number.isFinite(low) && crest - low > 0.4;
    tops.push(ok ? [crest, low] : null);
  }
  // A median over five samples drops single spikes (a branch, a lamp post);
  // anything still far taller than such a wall can be is a tree or building
  // beside it, not the wall.
  const cap = { city_wall: 12, retaining_wall: 12, wall: 5 }[f.properties.barrier];
  const out = tops.map((v, k) => {
    if (!v) return null;
    const near = tops.slice(Math.max(0, k - 2), k + 3).filter(Boolean).map((t) => t[0]).sort((a, b) => a - b);
    // An isolated reading among rejected ones is canopy that slipped through.
    if (near.length < Math.min(3, tops.length)) return null;
    const crest = near[Math.floor(near.length / 2)];
    if (crest - v[1] > cap || crest - v[1] < 0.4) return null;
    // A wall's height changes gradually: a sudden block 3 m above the rest
    // of the wall over 30 m is a tree or an unmapped building against it.
    const wide = tops.slice(Math.max(0, k - 7), k + 8).filter(Boolean).map((t) => t[0] - t[1]).sort((a, b) => a - b);
    if (wide.length >= 7 && crest - v[1] > wide[Math.floor(wide.length / 2)] + 3) return null;
    wallMeasured++;
    return +crest.toFixed(2);
  });
  if (out.some((v) => v != null)) walls[f.id] = out;
}
console.log(`wall crests measured at ${wallMeasured}/${wallSamples} points (every 2 m)`);

fs.writeFileSync(
  path.join(root, "public/data/elevation.json"),
  JSON.stringify({
    source:
      "Environment Agency LIDAR Composite DTM 1m and Last Return DSM 1m (2022), Open Government Licence v3.0",
    note: "Building values: [ground AOD (10th pct of outline), lowest outline AOD, roof top above ground (95th pct DSM), eaves above ground (12th pct DSM)]. Null height: not measurable in the survey. Bridges: deck level AOD per vertex (30th pct of DSM along the line), null where not measurable. Walls: crest level AOD every 2 m along each mapped wall (evenly spaced from start to end), null where not measurable.",
    terrain: { file: "terrain.bin.gz", step: STEP, width: gw, height: gh, origin: gameBounds.slice(0, 2), min: lo, max: hi },
    buildings,
    trees,
    bridges,
    walls,
  }),
);
console.log("wrote public/data/terrain.bin.gz and public/data/elevation.json");
