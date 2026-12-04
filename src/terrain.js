// Real ground elevation from the Environment Agency LIDAR DTM, resampled to a
// 4 m grid in game metres (see scripts/fetch-elevation.mjs). Heights are
// metres above Ordnance Datum (sea level).
export class Terrain {
  constructor(buffer) {
    const view = new DataView(buffer);
    const magic = String.fromCharCode(
      ...new Uint8Array(buffer, 0, 4),
    );
    if (magic !== "EXTR") throw new Error("Unrecognised terrain file");
    this.width = view.getUint32(4, true);
    this.height = view.getUint32(8, true);
    this.x0 = view.getFloat32(12, true);
    this.z0 = view.getFloat32(16, true);
    this.step = view.getFloat32(20, true);
    const raw = new Uint16Array(buffer, 32, this.width * this.height);
    this.data = new Float32Array(raw.length);
    let lo = Infinity,
      hi = -Infinity;
    for (let i = 0; i < raw.length; i++) {
      const v = raw[i] / 100;
      this.data[i] = v;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    this.min = lo;
    this.max = hi;
  }
  static flat(bounds, level = 0) {
    const t = Object.create(Terrain.prototype);
    Object.assign(t, {
      width: 2,
      height: 2,
      x0: bounds[0],
      z0: bounds[1],
      step: Math.max(bounds[2] - bounds[0], bounds[3] - bounds[1]),
      data: new Float32Array(4).fill(level),
      min: level,
      max: level,
    });
    return t;
  }
  heightAt(x, z) {
    const gx = Math.min(
        this.width - 1.0001,
        Math.max(0, (x - this.x0) / this.step),
      ),
      gz = Math.min(
        this.height - 1.0001,
        Math.max(0, (z - this.z0) / this.step),
      );
    const i = Math.floor(gx),
      j = Math.floor(gz),
      tx = gx - i,
      tz = gz - j,
      w = this.width,
      d = this.data;
    const a = d[j * w + i],
      b = d[j * w + i + 1],
      c = d[(j + 1) * w + i],
      e = d[(j + 1) * w + i + 1];
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + e * tx) * tz;
  }
  // Rise per metre travelled in direction (dx, dz) (unit vector).
  slope(x, z, dx, dz, span = 3) {
    return (
      (this.heightAt(x + dx * span, z + dz * span) -
        this.heightAt(x - dx * span, z - dz * span)) /
      (2 * span)
    );
  }
}

export async function loadTerrain(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Terrain request failed: ${response.status}`);
  const bytes = await response.arrayBuffer();
  const head = new Uint8Array(bytes, 0, 2);
  const buffer =
    head[0] === 0x1f && head[1] === 0x8b
      ? await new Response(
          new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
        ).arrayBuffer()
      : bytes;
  return new Terrain(buffer);
}
