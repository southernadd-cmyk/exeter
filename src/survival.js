export const ITEMS = Object.freeze({
  wood: { name: "Planks", colour: "#b99569", symbol: "▰" },
  metal: { name: "Scrap metal", colour: "#a6b9b9", symbol: "◆" },
  cloth: { name: "Fabric", colour: "#d7c4a2", symbol: "▧" },
  plastic: { name: "Plastic", colour: "#91c4ba", symbol: "▱" },
  rope: { name: "Rope", colour: "#c9ae70", symbol: "∞" },
  parts: { name: "Machine parts", colour: "#c5a2ad", symbol: "⚙" },
  fish: { name: "Fresh fish", colour: "#91bacc", symbol: "◂" },
  meal: { name: "Cooked fish", colour: "#d5ba7b", symbol: "●" },
  water: { name: "Drinking water", colour: "#93c8dd", symbol: "◈" },
});
export const RECIPES = Object.freeze([
  {
    id: "rope",
    name: "Twist rope",
    text: "Turn fabric strips into a length of rope.",
    cost: { cloth: 2 },
    output: { rope: 1 },
  },
  {
    id: "patch",
    name: "Patch the hull",
    text: "Repair 35 hull points while afloat.",
    cost: { wood: 2, cloth: 1 },
    repair: 35,
  },
  {
    id: "bench",
    name: "Salvage workbench",
    text: "Build at the college. Unlock boat equipment and camp construction.",
    cost: { wood: 6, metal: 3 },
    upgrade: true,
  },
  {
    id: "hook",
    name: "Reinforced fishing rod",
    text: "A longer bite window and less line tension.",
    cost: { wood: 3, metal: 4, rope: 2 },
    requires: ["bench"],
    upgrade: true,
  },
  {
    id: "crate",
    name: "Cargo rack",
    text: "Carry 16 more items on each expedition.",
    cost: { wood: 7, rope: 2 },
    requires: ["bench"],
    upgrade: true,
  },
  {
    id: "net",
    name: "Landing net",
    text: "Bring in an extra fish from each successful catch.",
    cost: { cloth: 6, rope: 2, wood: 3 },
    requires: ["bench"],
    upgrade: true,
  },
  {
    id: "filter",
    name: "Water filter",
    text: "Unlock drinking-water crafting aboard your boat.",
    cost: { plastic: 5, cloth: 3, metal: 2 },
    requires: ["bench"],
    upgrade: true,
  },
  {
    id: "stove",
    name: "Small stove",
    text: "Cook fish into filling meals, even on an expedition.",
    cost: { metal: 5, wood: 3 },
    requires: ["bench"],
    upgrade: true,
  },
  {
    id: "hull",
    name: "Hull reinforcement",
    text: "Halve damage from collisions and drifting debris.",
    cost: { wood: 6, metal: 6, rope: 2 },
    requires: ["bench"],
    upgrade: true,
  },
  {
    id: "magnet",
    name: "Salvage magnet",
    text: "Recover machine parts from salvage, especially near education buildings.",
    cost: { metal: 7, rope: 3 },
    requires: ["bench"],
    upgrade: true,
  },
  {
    id: "meal",
    name: "Cook a catch",
    text: "One fish and a little fuel make two meals. Each restores 40 food.",
    cost: { fish: 1, wood: 1 },
    requires: ["stove"],
    output: { meal: 2 },
  },
  {
    id: "water",
    name: "Filter drinking water",
    text: "Make one bottle. Drinking it restores 45 water.",
    cost: { cloth: 1, plastic: 1 },
    requires: ["filter"],
    output: { water: 1 },
  },
  {
    id: "shelter",
    name: "Mooring shelter",
    text: "Finish a sheltered college camp with clean water, a stove and a workshop.",
    cost: { wood: 12, cloth: 8, rope: 6, parts: 3 },
    requires: ["bench", "filter", "stove"],
    upgrade: true,
  },
]);
export const TIDES = Object.freeze([
  {
    name: "Timber tide",
    item: "wood",
    text: "More timber has washed into the streets.",
    wear: 0.012,
  },
  {
    name: "Workshop drift",
    item: "metal",
    text: "Broken fittings and metal are drifting loose.",
    wear: 0.016,
  },
  {
    name: "Tangled water",
    item: "cloth",
    text: "Fabric and rope are caught in the debris.",
    wear: 0.012,
  },
  {
    name: "Bottle tide",
    item: "plastic",
    text: "Floating plastic is plentiful today.",
    wear: 0.009,
  },
]);
const sum = (bag) => Object.values(bag).reduce((a, n) => a + n, 0);
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
export function randomValue(seed, salt) {
  let n = (seed ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0;
  n ^= n >>> 16;
  n = Math.imul(n, 0x7feb352d);
  n ^= n >>> 15;
  n = Math.imul(n, 0x846ca68b);
  n ^= n >>> 16;
  return (n >>> 0) / 4294967296;
}
function bag(value) {
  return Object.fromEntries(
    Object.keys(ITEMS).flatMap((id) => {
      const n = value?.[id];
      return Number.isSafeInteger(n) && n > 0 && n <= 100000 ? [[id, n]] : [];
    }),
  );
}
function count(value) {
  return Number.isSafeInteger(value) && value >= 0 && value < 100000
    ? value
    : 0;
}
export function cleanProfile(value) {
  return {
    stash: bag(value?.stash),
    upgrades: Object.fromEntries(
      RECIPES.filter((r) => r.upgrade && value?.upgrades?.[r.id] === true).map(
        (r) => [r.id, true],
      ),
    ),
    expeditions: count(value?.expeditions),
    completed: count(value?.completed),
    rescues: count(value?.rescues),
    recovered: count(value?.recovered),
    best: count(value?.best),
  };
}

// The simulation has no browser or rendering dependencies. Menus pause it;
// rewards, costs and expedition results are committed as single operations.
export class Survival {
  constructor(profile) {
    this.profile = cleanProfile(profile);
    this.run = null;
    this.cast = null;
    this.held = false;
    this.message = "";
    this.lastReport = null;
  }
  get capacity() {
    return 32 + (this.profile.upgrades.crate ? 16 : 0);
  }
  get used() {
    return sum(this.run?.cargo || {});
  }
  get tide() {
    return TIDES[(this.run?.seed || 0) % TIDES.length];
  }
  launch(seed) {
    if (this.run?.status === "sailing") return false;
    this.profile.expeditions++;
    const cargo = {};
    for (const id of ["meal", "water"]) {
      const n = Math.min(2, this.profile.stash[id] || 0);
      if (n) {
        cargo[id] = n;
        this.profile.stash[id] -= n;
      }
    }
    this.run = {
      seed: seed >>> 0,
      status: "sailing",
      food: 100,
      water: 100,
      hull: 100,
      elapsed: 0,
      cargo,
      attempts: 0,
      hauls: 0,
      sites: {},
    };
    this.cast = null;
    this.held = false;
    this.message = this.tide.text;
    return true;
  }
  step(dt, { moored = false, strong = false } = {}) {
    if (this.run?.status !== "sailing" || !Number.isFinite(dt) || dt <= 0)
      return;
    const r = this.run;
    r.elapsed += dt;
    if (!moored) {
      r.food = Math.max(0, r.food - dt * (strong ? 0.078 : 0.06));
      r.water = Math.max(0, r.water - dt * (strong ? 0.105 : 0.08));
      r.hull = Math.max(
        0,
        r.hull - dt * this.tide.wear * (this.profile.upgrades.hull ? 0.5 : 1),
      );
    }
    if (r.food <= 0 || r.water <= 0 || r.hull <= 0) {
      this.finish(
        false,
        r.hull <= 0
          ? "The battered boat had to be recovered."
          : r.water <= 0
            ? "You ran out of drinking water."
            : "You ran out of food.",
      );
      return;
    }
    const c = this.cast;
    if (!c) return;
    c.elapsed += dt;
    if (c.phase === "waiting" && c.elapsed >= c.wait) {
      c.phase = "bite";
      c.elapsed = 0;
      this.message =
        c.mode === "fish"
          ? "A bite! Press F or Reel in."
          : "Something caught! Press F or Reel in.";
    } else if (c.phase === "bite" && c.elapsed > c.window)
      this.cancelCast("It slipped free. Cast again when you’re ready.");
    else if (c.phase === "reeling") {
      const resistance =
        (0.24 + 0.065 * Math.sin(c.elapsed * 3.4 + c.salt)) *
        (this.profile.upgrades.hook ? 0.7 : 1);
      c.tension = clamp(
        c.tension + dt * (this.held ? resistance : -0.37),
        0,
        1,
      );
      c.progress = clamp(
        c.progress + dt * (this.held ? 0.16 * (1 - c.tension * 0.2) : -0.006),
        0,
        1,
      );
      if (c.tension >= 1)
        this.cancelCast("The line snapped. Ease off when the tension rises.");
      else if (c.progress >= 1) this.landCatch();
    }
  }
  impact(speed) {
    if (this.run?.status !== "sailing") return;
    this.run.hull = Math.max(
      0,
      this.run.hull -
        Math.min(8, Math.max(0, speed - 1) * 0.85) *
          (this.profile.upgrades.hull ? 0.5 : 1),
    );
  }
  beginCast(mode, site, position) {
    if (this.run?.status !== "sailing" || this.cast) return false;
    if (this.used >= this.capacity) {
      this.message = "Cargo full. Use supplies, craft, or bring it home.";
      return false;
    }
    if (
      !site ||
      site.kind !== mode ||
      Math.hypot(site.point[0] - position[0], site.point[1] - position[1]) > 20
    ) {
      this.message = "Row closer to open water or a salvage patch.";
      return false;
    }
    if (site.id && (this.run.sites[site.id] || 0) >= 3) {
      this.message = "This patch is fished out for this expedition.";
      return false;
    }
    const salt = ++this.run.attempts;
    this.cast = {
      mode,
      site,
      phase: "waiting",
      elapsed: 0,
      wait: 1.3 + randomValue(this.run.seed, salt) * 2,
      window: 2.6 + (this.profile.upgrades.hook ? 0.9 : 0),
      progress: 0,
      tension: 0.25,
      salt,
      quality: 0,
    };
    this.held = false;
    this.message =
      mode === "fish"
        ? "Line out. Wait for the bite…"
        : "Hook out. Wait for a tug…";
    return true;
  }
  hook() {
    if (this.cast?.phase !== "bite") return false;
    this.cast.quality = this.cast.elapsed < 1.1 ? 1 : 0;
    this.cast.phase = "reeling";
    this.cast.elapsed = 0;
    this.held = true;
    this.message = "Hold to reel. Release to ease the tension.";
    return true;
  }
  cancelCast(message = "Line stowed.") {
    this.cast = null;
    this.held = false;
    this.message = message;
  }
  landCatch() {
    const c = this.cast;
    if (!c || this.run?.status !== "sailing") return;
    if (this.used >= this.capacity) {
      this.cancelCast(
        "Cargo filled while the line was out. Catch released; bank or use supplies first.",
      );
      return;
    }
    let id, quantity;
    if (c.mode === "fish") {
      id = "fish";
      quantity = 1 + c.quality + (this.profile.upgrades.net ? 1 : 0);
    } else {
      const tables = {
        street: [
          ["wood", 4],
          ["plastic", 3],
          ["cloth", 3],
          ["rope", 2],
          ["metal", 2],
        ],
        education: [
          ["metal", 5],
          ["wood", 3],
          ["cloth", 2],
          ["plastic", 2],
          ["rope", 2],
        ],
        parks: [
          ["wood", 5],
          ["rope", 4],
          ["cloth", 2],
          ["plastic", 2],
        ],
        nightlife: [
          ["plastic", 4],
          ["metal", 3],
          ["water", 2],
          ["meal", 2],
          ["cloth", 2],
        ],
        landmarks: [
          ["metal", 4],
          ["wood", 3],
          ["rope", 3],
          ["cloth", 2],
        ],
      };
      const options = (tables[c.site.theme] || tables.street).map(([id, w]) => [
        id,
        w + (id === this.tide.item ? 4 : 0),
      ]);
      if (this.profile.upgrades.magnet)
        options.push(["parts", c.site.theme === "education" ? 7 : 3]);
      const total = options.reduce((s, o) => s + o[1], 0);
      let value = randomValue(this.run.seed, c.salt * 13 + 3) * total;
      id = options.at(-1)[0];
      for (const item of options) {
        value -= item[1];
        if (value < 0) {
          id = item[0];
          break;
        }
      }
      if (c.site.guarantee) id = c.site.guarantee;
      quantity =
        2 +
        Math.floor(randomValue(this.run.seed, c.salt * 17 + 8) * 2) +
        c.quality;
      if (["parts", "meal", "water"].includes(id))
        quantity = Math.min(2, quantity);
    }
    quantity = Math.min(quantity, this.capacity - this.used);
    this.run.cargo[id] = (this.run.cargo[id] || 0) + quantity;
    if (c.site.id)
      this.run.sites[c.site.id] = (this.run.sites[c.site.id] || 0) + 1;
    this.run.hauls++;
    this.cast = null;
    this.held = false;
    this.message = `Recovered ${quantity} ${ITEMS[id].name.toLowerCase()}.`;
    return { id, quantity };
  }
  available(id, home) {
    return (
      (this.run?.cargo[id] || 0) + (home ? this.profile.stash[id] || 0 : 0)
    );
  }
  recipeProblem(recipe, distance) {
    if (!recipe) return "Unknown recipe";
    const home = distance <= 22;
    if (recipe.upgrade && !home) return "Build at the college mooring";
    if (!home && this.run?.status !== "sailing") return "Return to the mooring";
    if (recipe.upgrade && this.profile.upgrades[recipe.id])
      return "Already built";
    const missing = (recipe.requires || []).filter(
      (id) => !this.profile.upgrades[id],
    );
    if (missing.length)
      return `Needs ${missing.map((id) => RECIPES.find((r) => r.id === id).name.toLowerCase()).join(" and ")}`;
    if (
      recipe.repair &&
      (!this.run || this.run.status !== "sailing" || this.run.hull >= 100)
    )
      return "Hull does not need repair";
    if (
      Object.entries(recipe.cost).some(
        ([id, n]) => this.available(id, home) < n,
      )
    )
      return "Gather more materials";
    const freed = Object.entries(recipe.cost).reduce(
      (n, [id, amount]) => n + Math.min(amount, this.run?.cargo[id] || 0),
      0,
    );
    if (
      recipe.output &&
      this.run?.status === "sailing" &&
      this.used - freed + sum(recipe.output) > this.capacity
    )
      return "Cargo full";
    return "";
  }
  craft(id, distance) {
    const recipe = RECIPES.find((r) => r.id === id),
      problem = this.recipeProblem(recipe, distance);
    if (problem) {
      this.message = problem;
      return false;
    }
    for (const [key, n] of Object.entries(recipe.cost)) {
      const cargo = Math.min(n, this.run?.cargo[key] || 0);
      if (this.run) this.run.cargo[key] = (this.run.cargo[key] || 0) - cargo;
      this.profile.stash[key] = (this.profile.stash[key] || 0) - (n - cargo);
    }
    if (recipe.upgrade) this.profile.upgrades[id] = true;
    if (recipe.repair)
      this.run.hull = Math.min(100, this.run.hull + recipe.repair);
    const target =
      this.run?.status === "sailing" ? this.run.cargo : this.profile.stash;
    for (const [key, n] of Object.entries(recipe.output || {}))
      target[key] = (target[key] || 0) + n;
    this.message = `${recipe.name} ${recipe.upgrade ? "built" : "ready"}.`;
    return true;
  }
  use(id) {
    if (
      this.run?.status !== "sailing" ||
      !["meal", "water"].includes(id) ||
      !(this.run.cargo[id] > 0)
    )
      return false;
    const key = id === "meal" ? "food" : "water";
    if (this.run[key] >= 100) {
      this.message = `${key === "food" ? "Food" : "Water"} is already full.`;
      return false;
    }
    this.run.cargo[id]--;
    this.run[key] = Math.min(100, this.run[key] + (id === "meal" ? 40 : 45));
    this.message =
      id === "meal" ? "A meal restores 40 food." : "A drink restores 45 water.";
    return true;
  }
  pack(id, distance) {
    if (
      distance > 22 ||
      this.run?.status !== "sailing" ||
      !(this.profile.stash[id] > 0) ||
      this.used >= this.capacity
    )
      return false;
    this.profile.stash[id]--;
    this.run.cargo[id] = (this.run.cargo[id] || 0) + 1;
    this.message = `Packed ${ITEMS[id].name.toLowerCase()}.`;
    return true;
  }
  dock(distance) {
    if (distance > 22 || this.run?.status !== "sailing") return false;
    return this.finish(true, "Cargo banked safely at the college.");
  }
  finish(success, reason) {
    if (this.run?.status !== "sailing") return false;
    const recovered = sum(this.run.cargo);
    this.lastReport = {
      success,
      reason,
      cargo: { ...this.run.cargo },
      recovered,
      hauls: this.run.hauls,
      elapsed: this.run.elapsed,
    };
    if (success) {
      for (const [id, n] of Object.entries(this.run.cargo))
        this.profile.stash[id] = (this.profile.stash[id] || 0) + n;
      this.profile.completed++;
      this.profile.recovered += recovered;
      this.profile.best = Math.max(this.profile.best, recovered);
    } else this.profile.rescues++;
    this.run.cargo = {};
    this.run.status = success ? "docked" : "lost";
    this.cast = null;
    this.held = false;
    this.message = reason;
    return true;
  }
  snapshot() {
    return {
      version: 1,
      profile: this.profile,
      run: this.run,
      lastReport: this.lastReport,
    };
  }
  restore(value) {
    if (value?.version !== 1) return false;
    this.profile = cleanProfile(value.profile);
    const r = value.run;
    if (
      r &&
      ["sailing", "docked", "lost"].includes(r.status) &&
      Number.isSafeInteger(r.seed) &&
      r.seed >= 0 &&
      r.seed <= 0xffffffff &&
      ["food", "water", "hull", "elapsed"].every(
        (k) => Number.isFinite(r[k]) && r[k] >= 0,
      )
    ) {
      this.run = {
        seed: r.seed,
        status: r.status,
        food: clamp(r.food, 0, 100),
        water: clamp(r.water, 0, 100),
        hull: clamp(r.hull, 0, 100),
        elapsed: Math.min(r.elapsed, 1e7),
        cargo: bag(r.cargo),
        attempts: count(r.attempts),
        hauls: count(r.hauls),
        sites: Object.fromEntries(
          Object.entries(r.sites || {}).filter(
            ([id, n]) =>
              /^[a-z0-9,-]+$/.test(id) &&
              Number.isInteger(n) &&
              n >= 0 &&
              n <= 3,
          ),
        ),
      };
      let room = this.capacity;
      for (const id of Object.keys(this.run.cargo)) {
        this.run.cargo[id] = Math.min(room, this.run.cargo[id]);
        room -= this.run.cargo[id];
      }
      if (this.run.status !== "sailing") this.run.cargo = {};
    }
    this.lastReport =
      value.lastReport &&
      typeof value.lastReport.reason === "string" &&
      value.lastReport.cargo
        ? {
            success: value.lastReport.success === true,
            reason: value.lastReport.reason.slice(0, 160),
            cargo: bag(value.lastReport.cargo),
            recovered: count(value.lastReport.recovered),
            hauls: count(value.lastReport.hauls),
            elapsed: Math.max(
              0,
              Math.min(1e7, Number(value.lastReport.elapsed) || 0),
            ),
          }
        : null;
    return true;
  }
}
