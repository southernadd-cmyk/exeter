// Walls in 3D: mapped walls, Exeter's city wall and retaining walls, built to
// the crest level measured from LIDAR every 2 m along each one (see
// scripts/fetch-elevation.mjs). Where the survey can't see a wall, its
// mapped `height` or a typical height for the kind of wall is used.

export const WALL_KINDS = ["wall", "city_wall", "retaining_wall"];
export const isWall = (f) => f.kind === "barrier" && WALL_KINDS.includes(f.tags.barrier);

// Fill unmeasured samples between measured ones; null if none measured.
export function fillGaps(values) {
  if (!values?.some((v) => v != null)) return null;
  const out = values.slice();
  let last = -1;
  for (let i = 0; i <= out.length; i++) {
    if (i < out.length && out[i] == null) continue;
    for (let j = last + 1; j < i; j++) {
      const a = last >= 0 ? out[last] : out[i],
        b = i < out.length ? out[i] : out[last];
      out[j] = a + ((b - a) * (j - last)) / (i - last);
    }
    last = i;
  }
  return out;
}

const THICK = { city_wall: 2.2, retaining_wall: 0.6, wall: 0.35 };
const TYPICAL = { city_wall: 4, retaining_wall: 1.2, wall: 1.6 };
// Exeter's city wall and older walls are red Heavitree breccia and
// sandstone; others brick, stone or concrete as mapped.
export function wallColour(tags) {
  const m = tags.material || tags.wall || "";
  if (tags.barrier === "city_wall") return 0x8f4e3c;
  if (/brick/.test(m)) return 0x8e5040;
  if (/concrete/.test(m)) return 0x9a978e;
  if (/stone|sandstone|flint/.test(m)) return 0x8a7864;
  return tags.barrier === "retaining_wall" ? 0x7f776a : 0x86705f;
}

// Points along a wall: every vertex plus every 2 m, each with the distance
// along it, the wall's top (AOD) and the ground under it.
export function wallProfile(f, terrain) {
  const P = f.points,
    cum = [0];
  for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const L = cum.at(-1);
  if (L < 0.5) return null;
  const tops = f.wallTops,
    thick = THICK[f.tags.barrier] ?? 0.35;
  const tagged = Number.parseFloat(f.tags.height);
  const typical = tagged > 0 && tagged < 15 ? tagged : TYPICAL[f.tags.barrier] ?? 1.6;
  const topAt = (s) => {
    if (!tops) return null;
    const u = (s / L) * (tops.length - 1),
      k = Math.min(tops.length - 2, Math.floor(u));
    return tops[k] + (tops[k + 1] - tops[k]) * (u - k);
  };
  const stations = new Set(cum);
  for (let s = 2; s < L; s += 2) stations.add(s);
  const out = [];
  for (const s of [...stations].sort((a, b) => a - b)) {
    let i = 1;
    while (i < P.length - 1 && cum[i] < s) i++;
    const t = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1),
      x = P[i - 1][0] + (P[i][0] - P[i - 1][0]) * t,
      z = P[i - 1][1] + (P[i][1] - P[i - 1][1]) * t;
    const ground = terrain.heightAt(x, z);
    const measured = topAt(s);
    out.push({ s, x, z, ground, top: measured != null ? Math.max(measured, ground + 0.5) : ground + typical });
  }
  return { points: out, thick };
}
