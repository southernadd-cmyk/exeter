import { canvas, pattern } from "../art.js";
import { transportLayers } from "../transport.js";
import { isBridge, isTunnel } from "../elevation.js";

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
  ctx.fillStyle = pattern(ctx, "grass");
  ctx.fillRect(tx * size, tz * size, size, size);
  ctx.fillStyle = "#7d806c55";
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
        ctx.strokeStyle = "#8a8f7a";
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
      if (kind === "parking") {
        ctx.strokeStyle = "#cfcab088";
        ctx.lineWidth = 0.15;
        ctx.stroke();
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
  const casing = (f) => {
    line(ctx, f.points);
    const sidewalk = !["no", "none", "separate"].includes(f.tags.sidewalk);
    ctx.strokeStyle = "#3f423f";
    ctx.lineWidth = f.width + (sidewalk ? 4.2 : 0.7);
    ctx.stroke();
    if (sidewalk) {
      ctx.strokeStyle = pattern(ctx, "paving");
      ctx.lineWidth = f.width + 3.6;
      ctx.stroke();
      ctx.strokeStyle = "#c9c4b4";
      ctx.lineWidth = f.width + 0.5;
      ctx.stroke();
    }
  };
  const road = (f) => {
    line(ctx, f.points);
    ctx.strokeStyle = pattern(
      ctx,
      foot(f) ? (f.tags.surface === "asphalt" ? "asphalt" : "paving") : "asphalt",
    );
    ctx.lineWidth = f.width;
    ctx.stroke();
    if (f.tags.highway === "steps") {
      ctx.strokeStyle = "#625f56";
      ctx.setLineDash([0.11, 0.48]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  };
  const markings = (f) => {
    if (foot(f) || f.tags.lane_markings === "no") return;
    line(ctx, f.points);
    const oneway = ["yes", "-1"].includes(f.tags.oneway) || f.tags.junction === "roundabout";
    if (f.width >= 5.5 && !oneway) {
      ctx.strokeStyle = "#e8e4d0d0";
      ctx.lineWidth = 0.15;
      ctx.setLineDash([3, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // Double yellow lines along city-centre streets.
    if (["primary", "secondary", "tertiary"].includes(f.tags.highway)) {
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.strokeStyle = "#d9b33a";
        ctx.lineWidth = 0.1;
        offsetLine(ctx, f.points, side * (f.width / 2 - 0.35));
        ctx.stroke();
        ctx.restore();
      }
    }
  };
  for (const { roads, rails } of transportLayers(visible)) {
    for (const f of roads.filter((f) => !foot(f))) casing(f);
    for (const f of roads.filter(foot)) road(f);
    for (const f of roads.filter((f) => !foot(f))) road(f);
    for (const f of roads) markings(f);
    for (const f of rails) drawRail(ctx, f);
  }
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
    ctx.fillStyle = "#323e35";
    ctx.fillRect(f.points[0] - 0.9, f.points[1] - 0.4, 1.8, 0.8);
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
