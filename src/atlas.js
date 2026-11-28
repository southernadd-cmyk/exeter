import { canvas } from "./art.js";
import { unproject } from "./geo.js";
import { transportLayers } from "./transport.js";
import { buildingHeight, FLOOD_DEPTH } from "./flood.js";

function shape(ctx, rings) {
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
export class Atlas {
  constructor(world, element, minimap) {
    this.world = world;
    this.element = element;
    this.mini = minimap;
    const b = world.bounds;
    this.rasterScale = 0.6;
    this.raster = canvas(
      Math.ceil((b[2] - b[0]) * this.rasterScale),
      Math.ceil((b[3] - b[1]) * this.rasterScale),
    );
    const ctx = this.raster.getContext("2d");
    ctx.setTransform(
      this.rasterScale,
      0,
      0,
      this.rasterScale,
      -b[0] * this.rasterScale,
      -b[1] * this.rasterScale,
    );
    ctx.fillStyle = "#86a6a4";
    ctx.fillRect(b[0], b[1], b[2] - b[0], b[3] - b[1]);
    for (const [kind, color] of [
      ["green", "#7e9e97"],
      ["wood", "#70928a"],
      ["parking", "#7b9b99"],
      ["paving", "#9bb3aa"],
      ["water", "#648d97"],
    ])
      for (const f of world.features.filter((f) => f.kind === kind)) {
        shape(ctx, f.points);
        ctx.fillStyle = color;
        ctx.fill("evenodd");
      }
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const { roads, rails } of transportLayers(world.features)) {
      for (const f of roads) {
        line(ctx, f.points);
        ctx.strokeStyle = "#a5bdb5";
        ctx.lineWidth = f.width + 3;
        ctx.stroke();
      }
      for (const f of roads) {
        line(ctx, f.points);
        ctx.strokeStyle = ["footway", "path", "steps"].includes(f.tags.highway)
          ? "#90aaa4"
          : "#7a9b9b";
        ctx.lineWidth = f.width;
        ctx.stroke();
      }
      for (const f of rails) {
        line(ctx, f.points);
        ctx.strokeStyle = "#78866f";
        ctx.lineWidth = 1.6;
        ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    for (const f of world.features.filter((f) => f.kind === "building")) {
      shape(ctx, f.points);
      ctx.fillStyle = buildingHeight(f) > FLOOD_DEPTH ? "#4e6867" : "#759696";
      ctx.fill("evenodd");
    }
    this.pan = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
    this.scale = 0;
    this.drag = null;
    element.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        const rect = element.getBoundingClientRect(),
          mx = event.clientX - rect.left - rect.width / 2,
          my = event.clientY - rect.top - rect.height / 2;
        const old = this.scale;
        this.scale = Math.max(
          this.fitScale,
          Math.min(
            this.fitScale * 10,
            this.scale * Math.exp(-event.deltaY * 0.0015),
          ),
        );
        this.pan[0] += mx / old - mx / this.scale;
        this.pan[1] += my / old - my / this.scale;
        this.draw();
      },
      { passive: false },
    );
    element.addEventListener("pointerdown", (e) => {
      this.drag = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        pan: [...this.pan],
      };
      element.setPointerCapture(e.pointerId);
    });
    element.addEventListener("pointermove", (e) => {
      const rect = element.getBoundingClientRect();
      if (this.drag && this.drag.id === e.pointerId) {
        this.pan = [
          this.drag.pan[0] - (e.clientX - this.drag.x) / this.scale,
          this.drag.pan[1] - (e.clientY - this.drag.y) / this.scale,
        ];
        this.draw();
      }
      const point = [
        this.pan[0] + (e.clientX - rect.left - rect.width / 2) / this.scale,
        this.pan[1] + (e.clientY - rect.top - rect.height / 2) / this.scale,
      ];
      const [lon, lat] = unproject(point);
      document.querySelector("#mapCoordinate").textContent =
        `${lat.toFixed(5)}° N  ${Math.abs(lon).toFixed(5)}° W`;
    });
    const release = (e) => {
      if (this.drag?.id === e.pointerId) this.drag = null;
    };
    element.addEventListener("pointerup", release);
    element.addEventListener("pointercancel", release);
    element.addEventListener("lostpointercapture", release);
  }
  resize() {
    const rect = this.element.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    this.width = rect.width;
    this.height = rect.height;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.dpr = dpr;
    this.element.width = Math.round(rect.width * dpr);
    this.element.height = Math.round(rect.height * dpr);
    const b = this.world.bounds;
    this.fitScale = Math.min(
      (rect.width - 48) / (b[2] - b[0]),
      (rect.height - 48) / (b[3] - b[1]),
    );
    if (!this.scale) this.scale = this.fitScale;
    this.scale = Math.max(
      this.fitScale,
      Math.min(this.fitScale * 10, this.scale),
    );
    this.draw();
  }
  fit() {
    const b = this.world.bounds;
    this.pan = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
    this.scale = this.fitScale;
    this.draw();
  }
  draw(position = this.position) {
    this.position = position;
    if (!this.width) return;
    const ctx = this.element.getContext("2d"),
      w = this.width,
      h = this.height,
      b = this.world.bounds,
      s = this.scale;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = "#8aaba9";
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2 - this.pan[0] * s, h / 2 - this.pan[1] * s);
    ctx.scale(s, s);
    ctx.drawImage(
      this.raster,
      b[0],
      b[1],
      this.raster.width / this.rasterScale,
      this.raster.height / this.rasterScale,
    );
    ctx.restore();
    const occupied = [];
    for (const place of this.world.places) {
      const x = w / 2 + (place.position[0] - this.pan[0]) * s,
        y = h / 2 + (place.position[1] - this.pan[1]) * s;
      if (x < 0 || y < 0 || x > w || y > h) continue;
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fillStyle = "#20382d";
      ctx.fill();
      ctx.strokeStyle = "#eff0d6";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.font = "bold 10px Arial";
      const tw = ctx.measureText(place.name).width;
      const box = [x + 8, y - 7, x + tw + 18, y + 10];
      if (
        !occupied.some(
          (r) =>
            r[0] < box[2] && r[2] > box[0] && r[1] < box[3] && r[3] > box[1],
        )
      ) {
        occupied.push(box);
        ctx.fillStyle = "#f1efdbed";
        ctx.fillRect(box[0] - 3, box[1] - 2, tw + 9, 16);
        ctx.fillStyle = "#2b4436";
        ctx.fillText(place.name, box[0], y + 3);
      }
    }
    const detailColors = {
      education: "#507287",
      nightlife: "#8b5f75",
      parks: "#557b40",
      landmarks: "#916f3d",
    };
    for (const place of this.world.locations || []) {
      const filter = this.placeFilter;
      if (
        filter &&
        (!["all", "districts", place.category].includes(filter.category) ||
          !place.name.toLocaleLowerCase("en-GB").includes(filter.query))
      )
        continue;
      if (!filter && s < this.fitScale * 1.8) continue;
      const x = w / 2 + (place.point[0] - this.pan[0]) * s,
        y = h / 2 + (place.point[1] - this.pan[1]) * s;
      if (x < 5 || x > w - 5 || y < 5 || y > h - 5) continue;
      ctx.fillStyle = detailColors[place.category];
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
      if (s > this.fitScale * 3 || filter?.query) {
        ctx.font = "10px Arial";
        const tw = ctx.measureText(place.name).width,
          box = [x + 6, y - 7, x + tw + 12, y + 8];
        if (
          !occupied.some(
            (r) =>
              r[0] < box[2] && r[2] > box[0] && r[1] < box[3] && r[3] > box[1],
          )
        ) {
          occupied.push(box);
          ctx.fillStyle = "#f1efdbed";
          ctx.fillRect(box[0] - 2, box[1] - 2, tw + 7, 15);
          ctx.fillStyle = "#2b4436";
          ctx.fillText(place.name, box[0], y + 3);
        }
      }
    }
    this.drawGameMarkers(
      ctx,
      (p) => [
        w / 2 + (p[0] - this.pan[0]) * s,
        h / 2 + (p[1] - this.pan[1]) * s,
      ],
      w,
      h,
      s > this.fitScale * 2,
    );
    if (position) {
      const x = w / 2 + (position[0] - this.pan[0]) * s,
        y = h / 2 + (position[1] - this.pan[1]) * s;
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, Math.PI * 2);
      ctx.fillStyle = "#243d2a";
      ctx.fill();
      ctx.strokeStyle = "#fcffdf";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fillStyle = "#d9ef83";
      ctx.fill();
    }
    const metres = Math.pow(10, Math.floor(Math.log10(80 / s)));
    const length = metres * s;
    ctx.strokeStyle = "#344b3b";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(w - 20 - length, h - 30);
    ctx.lineTo(w - 20, h - 30);
    ctx.stroke();
    ctx.fillStyle = "#344b3b";
    ctx.font = "9px Courier New";
    ctx.textAlign = "right";
    ctx.fillText(`${metres} m`, w - 20, h - 36);
    ctx.textAlign = "left";
  }
  drawMini(position, angle) {
    const ctx = this.mini.getContext("2d"),
      range = 350,
      b = this.world.bounds,
      s = this.rasterScale;
    ctx.fillStyle = "#3d6671";
    ctx.fillRect(0, 0, 256, 256);
    ctx.drawImage(
      this.raster,
      (position[0] - range / 2 - b[0]) * s,
      (position[1] - range / 2 - b[1]) * s,
      range * s,
      range * s,
      0,
      0,
      256,
      256,
    );
    this.drawGameMarkers(
      ctx,
      (p) => [
        128 + ((p[0] - position[0]) / range) * 256,
        128 + ((p[1] - position[1]) / range) * 256,
      ],
      256,
      256,
      true,
    );
    ctx.save();
    ctx.translate(128, 128);
    ctx.beginPath();
    ctx.arc(0, 0, 10, 0, Math.PI * 2);
    ctx.fillStyle = "#20382de0";
    ctx.fill();
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-5, 6);
    ctx.closePath();
    ctx.fillStyle = "#edffac";
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = "#485f44";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(12, 226);
    ctx.lineTo(12 + (100 / range) * 256, 226);
    ctx.stroke();
    ctx.font = "11px Courier New";
    ctx.fillStyle = "#2c4435";
    ctx.fillText("100 m", 12, 219);
  }
  drawGameMarkers(ctx, project, width, height, showSalvage) {
    for (const marker of this.gameMarkers?.() || []) {
      if (!showSalvage && !["home", "waypoint"].includes(marker.kind)) continue;
      const [x, y] = project(marker.point);
      if (x < 4 || y < 4 || x > width - 4 || y > height - 4) continue;
      ctx.fillStyle =
        marker.kind === "fish"
          ? "#a8d6df"
          : marker.kind === "salvage"
            ? "#e1d0a2"
            : "#f1c770";
      ctx.strokeStyle = "#284946";
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (marker.kind === "salvage") {
        ctx.rect(x - 3, y - 3, 6, 6);
      } else {
        ctx.arc(x, y, marker.kind === "home" ? 5 : 3, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.stroke();
      if (marker.kind === "home") {
        ctx.font = "bold 10px Arial";
        ctx.fillStyle = "#172c29";
        ctx.fillText("HOME", x + 8, y + 3);
      }
    }
  }
}
