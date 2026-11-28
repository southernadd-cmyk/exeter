// Keep source coordinates intact and paint transport at its mapped level.
// A railway tunnel belongs in the database, but not on the visible surface.
export function transportLayers(features) {
  const groups = new Map();
  for (const feature of features) {
    if (!["road", "rail"].includes(feature.kind)) continue;
    const tags = feature.tags;
    if (
      feature.kind === "rail" &&
      ((tags.tunnel && tags.tunnel !== "no") || tags.covered === "yes")
    )
      continue;
    const bridge = Boolean(tags.bridge && tags.bridge !== "no");
    const explicit = Number.parseFloat(tags.layer);
    const layer = Number.isFinite(explicit) ? explicit : bridge ? 1 : 0;
    const key = `${layer}:${bridge}`;
    if (!groups.has(key))
      groups.set(key, { layer, bridge, roads: [], rails: [] });
    groups.get(key)[feature.kind === "road" ? "roads" : "rails"].push(feature);
  }
  return [...groups.values()].sort(
    (a, b) => a.layer - b.layer || Number(a.bridge) - Number(b.bridge),
  );
}
