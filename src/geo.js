// Local equirectangular projection, in metres, centred on Exeter Cathedral.
// Geographic coordinates are retained in the published GeoJSON snapshot.
export const ORIGIN = [-3.52976, 50.72251];
const R = 6371008.8;
const RAD = Math.PI / 180;
export function project([lon, lat]) {
  return [
    (lon - ORIGIN[0]) * RAD * R * Math.cos(ORIGIN[1] * RAD),
    -(lat - ORIGIN[1]) * RAD * R,
  ];
}
export function unproject([x, y]) {
  return [
    ORIGIN[0] + x / (RAD * R * Math.cos(ORIGIN[1] * RAD)),
    ORIGIN[1] - y / (RAD * R),
  ];
}
export function boundsOf(points) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    b[0] = Math.min(b[0], x);
    b[1] = Math.min(b[1], y);
    b[2] = Math.max(b[2], x);
    b[3] = Math.max(b[3], y);
  }
  return b;
}
export function inBounds(x, y, b, pad = 0) {
  return (
    x >= b[0] - pad && y >= b[1] - pad && x <= b[2] + pad && y <= b[3] + pad
  );
}
export function pointInRing(x, y, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[i],
      [bx, by] = points[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax)
      inside = !inside;
  }
  return inside;
}
export function pointInPolygon(x, y, rings) {
  return (
    pointInRing(x, y, rings[0]) &&
    !rings.slice(1).some((r) => pointInRing(x, y, r))
  );
}
export function segmentDistanceSq(x, y, a, b) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  const t = Math.max(
    0,
    Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)),
  );
  const px = a[0] + t * dx,
    py = a[1] + t * dy;
  return (x - px) ** 2 + (y - py) ** 2;
}
export function lineDistanceSq(x, y, points) {
  let distance = Infinity;
  for (let i = 1; i < points.length; i++)
    distance = Math.min(
      distance,
      segmentDistanceSq(x, y, points[i - 1], points[i]),
    );
  return distance;
}
export function circleTouchesPolygon(x, y, radius, rings) {
  return (
    pointInPolygon(x, y, rings) ||
    rings.some((r) => lineDistanceSq(x, y, r) < radius * radius)
  );
}
export class SpatialIndex {
  constructor(size = 96) {
    this.size = size;
    this.cells = new Map();
  }
  add(item, b = item.bounds) {
    for (
      let x = Math.floor(b[0] / this.size);
      x <= Math.floor(b[2] / this.size);
      x++
    ) {
      for (
        let y = Math.floor(b[1] / this.size);
        y <= Math.floor(b[3] / this.size);
        y++
      ) {
        const key = `${x},${y}`;
        if (!this.cells.has(key)) this.cells.set(key, []);
        this.cells.get(key).push(item);
      }
    }
  }
  query(b) {
    const found = new Set();
    for (
      let x = Math.floor(b[0] / this.size);
      x <= Math.floor(b[2] / this.size);
      x++
    ) {
      for (
        let y = Math.floor(b[1] / this.size);
        y <= Math.floor(b[3] / this.size);
        y++
      ) {
        for (const item of this.cells.get(`${x},${y}`) || []) {
          if (
            item.bounds[0] <= b[2] &&
            item.bounds[2] >= b[0] &&
            item.bounds[1] <= b[3] &&
            item.bounds[3] >= b[1]
          )
            found.add(item);
        }
      }
    }
    return [...found];
  }
}
export function hash(value) {
  let h = 2166136261;
  for (const c of String(value)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}
export function roadWidth(tags) {
  const explicit = Number.parseFloat(tags.width || tags["width:carriageway"]);
  if (explicit > 0 && explicit < 80) return explicit;
  return (
    {
      motorway: 12,
      trunk: 10,
      primary: 8,
      secondary: 7,
      tertiary: 6.5,
      residential: 5.5,
      unclassified: 5,
      service: 3.5,
      living_street: 4,
      pedestrian: 5,
      footway: 1.8,
      path: 1.5,
      cycleway: 2.5,
      steps: 2,
      track: 3,
    }[tags.highway] || 3
  );
}
