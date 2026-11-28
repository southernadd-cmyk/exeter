import { ITEMS, RECIPES } from "./survival.js";
const $ = (id) => document.getElementById(id);
const node = (tag, text, className) => {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (className) e.className = className;
  return e;
};
const quantity = (bag) => Object.values(bag).reduce((s, n) => s + n, 0);
export class SurvivalUI {
  constructor(model, actions, context) {
    this.model = model;
    this.actions = actions;
    this.context = context;
    this.tab = "cargo";
    this.mode = "salvage";
    for (const mode of ["salvage", "fish"])
      $(mode + "Mode").addEventListener("click", () => {
        if (model.cast) actions.cancel();
        this.mode = mode;
        this.update();
      });
    const button = $("fishButton");
    button.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (button.disabled) return;
      button.setPointerCapture(e.pointerId);
      actions.press();
    });
    for (const event of ["pointerup", "pointercancel", "lostpointercapture"])
      button.addEventListener(event, actions.release);
    button.addEventListener("click", (e) => {
      if (e.detail === 0) {
        if (model.cast?.phase === "reeling" && model.held) actions.release();
        else actions.press();
      }
    });
    button.addEventListener("keydown", (e) => {
      if ([" ", "Enter"].includes(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) actions.press();
      }
    });
    button.addEventListener("keyup", (e) => {
      if ([" ", "Enter"].includes(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        actions.release();
      }
    });
    $("bagButton").addEventListener("click", () => actions.open("cargo"));
    $("dockButton").addEventListener("click", () => {
      const c = context();
      if (c.distance <= 22 && model.run?.status === "sailing") actions.dock();
      else actions.home();
    });
    $("campLaunch").addEventListener("click", actions.launch);
    $("campDock").addEventListener("click", actions.dock);
    for (const tab of ["cargo", "craft", "camp"])
      $(tab + "Tab").addEventListener("click", () => this.inventory(tab));
  }
  update() {
    const m = this.model,
      r = m.run,
      c = this.context(),
      cast = m.cast;
    $("tripLabel").textContent =
      `EXPEDITION ${String(m.profile.expeditions || 1).padStart(2, "0")} · ${m.tide.name.toUpperCase()}`;
    for (const [id, key] of [
      ["food", "food"],
      ["drink", "water"],
      ["hull", "hull"],
    ]) {
      const value = Math.round(r?.[key] ?? 100);
      $(id + "Value").textContent = value;
      $(id + "Fill").style.width = `${value}%`;
      $(id + "Gauge").classList.toggle("low", value < 25);
      $(id + "Gauge").setAttribute("aria-valuenow", value);
    }
    for (const mode of ["salvage", "fish"])
      $(mode + "Mode").setAttribute("aria-pressed", String(this.mode === mode));
    const full = m.used >= m.capacity,
      button = $("fishButton"),
      target = c.target;
    button.disabled = r?.status !== "sailing" || (!cast && (full || !target));
    $("fishAction").textContent = cast
      ? cast.phase === "waiting"
        ? "Wait for a tug"
        : cast.phase === "bite"
          ? "Reel in!"
          : "Hold to reel"
      : full
        ? "Cargo full"
        : this.mode === "fish"
          ? "Cast line"
          : "Cast salvage hook";
    button.classList.toggle("bite", cast?.phase === "bite");
    button.classList.toggle("reeling", cast?.phase === "reeling");
    $("fishTarget").textContent = cast
      ? cast.site.name
      : target
        ? target.name
        : this.mode === "salvage"
          ? "Row towards floating crates"
          : "Find open water";
    $("castTip").textContent = cast
      ? cast.phase === "reeling"
        ? "Release to ease tension. Hold to pull."
        : m.message
      : m.message || "Cast, wait for a tug, then hold to reel.";
    $("reelMeters").hidden = !cast;
    if (cast) {
      const progress =
        cast.phase === "waiting"
          ? Math.min(1, cast.elapsed / cast.wait)
          : cast.phase === "bite"
            ? 1
            : cast.progress;
      $("haulFill").style.width = `${progress * 100}%`;
      $("tensionFill").style.width = `${cast.tension * 100}%`;
      $("tensionMeter").classList.toggle("danger", cast.tension > 0.75);
      $("tensionMeter").hidden = cast.phase !== "reeling";
      $("haulLabel").textContent =
        cast.phase === "reeling"
          ? `HAUL ${Math.round(cast.progress * 100)}%`
          : cast.phase === "bite"
            ? "TUG — REEL NOW"
            : "LINE OUT";
    }
    $("bagCount").textContent = `${m.used}/${m.capacity}`;
    $("dockButton").textContent =
      c.distance <= 22 && r?.status === "sailing"
        ? "Dock & bank cargo"
        : `Mooring · ${Math.round(c.distance)} m`;
    $("nextStep").textContent =
      r?.water < 25
        ? "Water is low. Drink from your cargo or head home."
        : r?.food < 25
          ? "Food is low. Cook a catch or head home."
          : !m.profile.upgrades.bench
            ? "Bring home 6 planks + 3 scrap for a workbench."
            : !m.profile.upgrades.shelter
              ? "Build your boat. Work towards a sheltered mooring."
              : "A sheltered home. A whole city left to fish.";
    $("waypointLabel").hidden = !c.waypoint;
    if (c.waypoint)
      $("waypointLabel").textContent =
        `${c.waypoint.name} · ${Math.round(Math.hypot(c.waypoint.point[0] - c.position[0], c.waypoint.point[1] - c.position[1]))} m`;
  }
  action(text, key, fn, disabled = false) {
    const b = node("button", text, "item-action");
    b.dataset.focusKey = key;
    b.disabled = disabled;
    b.addEventListener("click", fn);
    return b;
  }
  inventory(tab = this.tab) {
    const changedTab = tab !== this.tab;
    this.tab = tab;
    const body = $("survivalBody"),
      scroll = changedTab ? 0 : body.scrollTop,
      focus = document.activeElement?.dataset.focusKey;
    const m = this.model,
      r = m.run,
      c = this.context(),
      home = c.distance <= 22;
    for (const key of ["cargo", "craft", "camp"])
      $(key + "Tab").setAttribute("aria-pressed", String(key === tab));
    $("inventoryContext").textContent = home
      ? "COLLEGE MOORING · CARGO + BANKED MATERIALS"
      : "AFLOAT · CARGO MATERIALS ONLY";
    body.replaceChildren();
    if (tab === "cargo") {
      body.append(node("h3", `Aboard · ${m.used} / ${m.capacity}`));
      const cargo = node("div", undefined, "cargo-list");
      for (const [id, item] of Object.entries(ITEMS)) {
        const n = r?.cargo[id] || 0;
        if (!n) continue;
        const row = this.itemRow(id, n);
        if (["meal", "water"].includes(id))
          row.append(
            this.action(
              id === "meal" ? "Eat +40" : "Drink +45",
              `use-${id}`,
              () => this.actions.use(id),
              r.status !== "sailing",
            ),
          );
        cargo.append(row);
      }
      if (!quantity(r?.cargo || {}))
        cargo.append(
          node(
            "p",
            "Your cargo is empty. Fish for food or cast your hook beside floating crates.",
            "panel-note",
          ),
        );
      body.append(cargo, node("h3", "Banked at the college"));
      const stash = node("div", undefined, "cargo-list");
      for (const [id, item] of Object.entries(ITEMS)) {
        const n = m.profile.stash[id] || 0;
        if (!n) continue;
        const row = this.itemRow(id, n);
        row.append(
          this.action(
            "Pack 1",
            `pack-${id}`,
            () => this.actions.pack(id),
            !home || r?.status !== "sailing" || m.used >= m.capacity,
          ),
        );
        stash.append(row);
      }
      if (!quantity(m.profile.stash))
        stash.append(
          node(
            "p",
            "Dock at the college with salvage to build a permanent stash. Unbanked cargo is lost if you need rescue.",
            "panel-note",
          ),
        );
      body.append(stash);
    } else if (tab === "craft") {
      body.append(
        node(
          "p",
          home
            ? "Use cargo and banked supplies. Equipment stays built between expeditions."
            : "Rope, repairs and unlocked cooking/filtering can be crafted afloat. Build equipment at the mooring.",
          "panel-note",
        ),
      );
      const grid = node("div", undefined, "recipe-grid");
      for (const recipe of RECIPES) {
        const card = node("article", undefined, "recipe-card");
        card.dataset.recipe = recipe.id;
        card.append(node("h3", recipe.name), node("p", recipe.text));
        const cost = node("div", undefined, "recipe-cost");
        for (const [id, n] of Object.entries(recipe.cost)) {
          const owned = m.available(id, home),
            v = node(
              "span",
              `${ITEMS[id].name} ${owned}/${n}`,
              owned >= n ? "enough" : "short",
            );
          cost.append(v);
        }
        card.append(cost);
        const problem = m.recipeProblem(recipe, c.distance);
        card.append(
          this.action(
            m.profile.upgrades[recipe.id]
              ? "Built"
              : recipe.upgrade
                ? "Build"
                : "Craft",
            `craft-${recipe.id}`,
            () => this.actions.craft(recipe.id),
            Boolean(problem),
          ),
          node("small", problem || "Materials ready"),
        );
        grid.append(card);
      }
      body.append(grid);
    } else {
      const report = m.lastReport;
      if (report && r?.status !== "sailing") {
        body.append(
          node(
            "p",
            report.success ? "SAFE AT THE MOORING" : "RECOVERED AT THE COLLEGE",
            "eyebrow",
          ),
          node(
            "h3",
            report.success
              ? `${report.recovered} items banked`
              : `${report.recovered} unbanked items lost`,
          ),
          node("p", report.reason, "panel-note"),
        );
        body.append(
          node(
            "p",
            "Your banked stash and crafted equipment are safe. Each new expedition brings a different drift of salvage.",
            "panel-note",
          ),
        );
      }
      body.append(
        node("h3", "Your college mooring"),
        node(
          "p",
          `${m.profile.completed} safe returns · ${m.profile.recovered} items recovered · best haul ${m.profile.best}`,
          "panel-note",
        ),
      );
      const upgrades = node("div", undefined, "camp-upgrades");
      for (const recipe of RECIPES.filter((r) => r.upgrade)) {
        const row = node(
          "div",
          undefined,
          m.profile.upgrades[recipe.id] ? "built" : "unbuilt",
        );
        row.append(
          node("span", m.profile.upgrades[recipe.id] ? "✓" : "·"),
          node("span", recipe.name),
        );
        upgrades.append(row);
      }
      body.append(
        upgrades,
        node("h3", "The next expedition"),
        node(
          "p",
          "Food, drinking water and the hull need looking after. Bank a smaller haul or push further for better supplies. A new trip packs up to two stored meals and two bottles automatically.",
          "panel-note",
        ),
      );
    }
    $("campLaunch").hidden = r?.status === "sailing";
    $("campLaunch").textContent =
      `Launch expedition ${m.profile.expeditions + 1}`;
    $("campDock").hidden = r?.status !== "sailing" || !home;
    $("saveStatus").textContent = c.saveError
      ? "Saving is unavailable. Keep this tab open to retain progress."
      : "Progress saved on this browser · menus pause the game";
    body.scrollTop = scroll;
    if (focus) {
      const next = [...body.querySelectorAll("button")].find(
        (b) => b.dataset.focusKey === focus,
      );
      if (next && !next.disabled) next.focus({ preventScroll: true });
    }
  }
  itemRow(id, n) {
    const row = node("div", undefined, "cargo-row"),
      item = ITEMS[id],
      icon = node("span", item.symbol, "item-icon");
    icon.style.color = item.colour;
    icon.setAttribute("aria-hidden", "true");
    row.append(icon, node("span", item.name), node("strong", String(n)));
    return row;
  }
}
