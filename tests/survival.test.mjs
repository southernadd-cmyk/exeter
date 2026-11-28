import { test } from "node:test";
import assert from "node:assert/strict";
import { Survival, RECIPES } from "../src/survival.js";

const point = [0, 0];
const patch = {
  id: "test-wood",
  kind: "salvage",
  point,
  theme: "street",
  guarantee: "wood",
};
function haul(game, site = patch) {
  assert.equal(game.beginCast(site.kind, site, point), true);
  let seconds = 0;
  while (game.cast && seconds < 40) {
    if (game.cast.phase === "bite") game.hook();
    if (game.cast?.phase === "reeling") game.held = game.cast.tension < 0.7;
    game.step(1 / 60, { moored: true });
    seconds += 1 / 60;
  }
  assert.ok(seconds < 40);
  return seconds;
}
test("a haul requires a bite and controlled reeling; early, missed and broken lines give no reward", () => {
  const game = new Survival();
  game.launch(123);
  game.beginCast("salvage", patch, point);
  assert.equal(game.hook(), false);
  game.step(game.cast.wait, { moored: true });
  game.step(4, { moored: true });
  assert.equal(game.cast, null);
  assert.equal(game.used, 0);
  game.beginCast("salvage", patch, point);
  game.step(game.cast.wait, { moored: true });
  game.hook();
  for (let n = 0; n < 300 && game.cast; n++)
    game.step(1 / 60, { moored: true });
  assert.equal(game.cast, null);
  assert.equal(game.used, 0);
  haul(game);
  assert.ok(game.run.cargo.wood >= 3);
  const used = game.used;
  game.landCatch();
  assert.equal(game.used, used, "a landed catch cannot be committed twice");
});
test("salvage is deterministic, patches deplete, and a nearly full boat cannot overflow", () => {
  const a = new Survival(),
    b = new Survival();
  a.launch(91);
  b.launch(91);
  for (let n = 0; n < 3; n++) {
    haul(a);
    haul(b);
  }
  assert.deepEqual(a.run.cargo, b.run.cargo);
  assert.equal(a.beginCast("salvage", patch, point), false);
  a.run.cargo = { wood: a.capacity - 1 };
  haul(a, { ...patch, id: "fresh" });
  assert.equal(a.used, a.capacity);
  assert.equal(
    a.beginCast("salvage", { ...patch, id: "another" }, point),
    false,
  );
  assert.equal(
    b.beginCast("salvage", { ...patch, id: "distant", point: [21, 0] }, point),
    false,
  );
  const c = new Survival();
  c.launch(22);
  c.beginCast("salvage", patch, point);
  c.run.cargo = { wood: c.capacity };
  c.landCatch();
  assert.equal(c.used, c.capacity);
  assert.equal(c.run.hauls, 0);
  assert.equal(c.cast, null);
});
test("docking banks once, rescue loses cargo, and built gear and the stash survive new runs", () => {
  const g = new Survival();
  g.launch(12);
  g.run.cargo = { wood: 6, metal: 3 };
  assert.equal(g.dock(23), false);
  assert.equal(g.profile.completed, 0);
  assert.equal(g.dock(0), true);
  assert.equal(g.dock(0), false);
  assert.equal(g.craft("bench", 0), true);
  assert.equal(g.profile.upgrades.bench, true);
  g.profile.stash = { wood: 8, meal: 3, water: 1 };
  g.launch(13);
  assert.deepEqual(g.run.cargo, { meal: 2, water: 1 });
  assert.equal(g.profile.stash.meal, 1);
  g.run.cargo.metal = 9;
  g.finish(false, "A test rescue");
  assert.equal(g.used, 0);
  assert.equal(g.profile.stash.wood, 8);
  assert.equal(g.profile.upgrades.bench, true);
  assert.equal(g.profile.rescues, 1);
  assert.equal(g.finish(false, "Again"), false);
  g.launch(14);
  assert.notEqual(g.run.seed, 13);
  assert.equal(g.profile.upgrades.bench, true);
});
test("crafting enforces recipes, camp range, exact costs, capacity and upgrade prerequisites atomically", () => {
  const g = new Survival();
  g.launch(31);
  g.profile.stash = {
    wood: 30,
    metal: 30,
    cloth: 30,
    plastic: 30,
    rope: 30,
    parts: 30,
  };
  const before = JSON.stringify(g.snapshot());
  assert.equal(g.craft("filter", 0), false);
  assert.equal(JSON.stringify(g.snapshot()), before);
  assert.equal(g.craft("bench", 100), false);
  assert.equal(g.craft("bench", 0), true);
  assert.equal(g.profile.stash.wood, 24);
  assert.equal(g.profile.stash.metal, 27);
  assert.equal(g.craft("bench", 0), false);
  assert.equal(g.craft("filter", 0), true);
  g.run.cargo = { metal: g.capacity };
  assert.equal(
    g.craft("water", 0),
    false,
    "stash ingredients do not free cargo space",
  );
  assert.equal(g.used, g.capacity);
  g.run.cargo = { cloth: 2 };
  assert.equal(g.craft("rope", 100), true);
  assert.equal(g.run.cargo.rope, 1);
  assert.equal(
    g.craft("water", 100),
    false,
    "banked ingredients are unavailable at sea",
  );
  g.run.cargo = { cloth: 1, plastic: 1 };
  assert.equal(g.craft("water", 100), true);
  assert.equal(g.used, 1);
  assert.equal(g.use("water"), false);
  g.run.water = 70;
  assert.equal(g.use("water"), true);
  assert.equal(g.run.water, 100);
  assert.equal(g.use("water"), false);
  assert.equal(g.craft("missing", 0), false);
});
test("food, water and hull make expeditions finite; pause and safe mooring preserve them", () => {
  const g = new Survival();
  g.launch(70);
  const initial = { ...g.run };
  g.step(300, { moored: true });
  for (const key of ["food", "water", "hull"])
    assert.equal(g.run[key], initial[key]);
  const paused = g.snapshot();
  g.step(0);
  assert.deepEqual(g.snapshot(), paused);
  g.run.cargo = { wood: 3 };
  g.step(2000);
  assert.equal(g.run.status, "lost");
  assert.equal(g.profile.rescues, 1);
  assert.equal(g.used, 0);
  const h = new Survival();
  h.launch(70);
  h.impact(7);
  const normal = 100 - h.run.hull;
  h.run.hull = 100;
  h.profile.upgrades.hull = true;
  h.impact(7);
  assert.ok(Math.abs(100 - h.run.hull - normal / 2) < 1e-8);
  h.run.cargo = { wood: 2, cloth: 1 };
  h.run.hull = 40;
  assert.equal(h.craft("patch", 100), true);
  assert.equal(h.run.hull, 75);
  assert.equal(h.used, 0);
});
test("checkpoints round-trip progression without replaying pending catches and sanitise invalid inventories", () => {
  const g = new Survival();
  g.launch(987);
  haul(g);
  g.beginCast("salvage", patch, point);
  const snapshot = JSON.parse(JSON.stringify(g.snapshot())),
    restored = new Survival();
  assert.equal(restored.restore(snapshot), true);
  assert.equal(restored.cast, null);
  assert.equal(restored.run.attempts, g.run.attempts);
  assert.deepEqual(restored.run.cargo, g.run.cargo);
  assert.deepEqual(restored.profile, g.profile);
  const malformed = JSON.parse(JSON.stringify(snapshot));
  malformed.run.cargo = {
    wood: 100000,
    metal: -5,
    water: "free",
    fish: Infinity,
  };
  malformed.profile.stash = { parts: -9, wood: 12, unknown: 9 };
  const safe = new Survival();
  safe.restore(malformed);
  assert.equal(safe.used, safe.capacity);
  assert.equal(safe.profile.stash.wood, 12);
  assert.equal(safe.profile.stash.parts, undefined);
  assert.equal(safe.run.cargo.water, undefined);
  assert.equal(new Survival().restore({ version: 99 }), false);
});
test("every blueprint is reachable from gathered materials and permanent stations unlock field supplies", () => {
  const g = new Survival();
  g.launch(27);
  g.profile.stash = {
    wood: 100,
    metal: 100,
    cloth: 100,
    plastic: 100,
    rope: 100,
    parts: 100,
    fish: 10,
  };
  g.dock(0);
  for (const recipe of RECIPES.filter((r) => r.upgrade))
    assert.equal(g.craft(recipe.id, 0), true, recipe.id);
  assert.equal(g.profile.upgrades.shelter, true);
  g.launch(28);
  g.run.cargo = { fish: 1, wood: 1, cloth: 1, plastic: 1 };
  assert.equal(g.craft("meal", 200), true);
  assert.equal(g.craft("water", 200), true);
  assert.equal(g.run.cargo.meal, 2);
  assert.equal(g.run.cargo.water, 1);
  assert.equal(g.capacity, 48);
});
