import { ITEMS, RECIPES } from "./survival.js";
import { sprite, recipeSprite, ITEM_HELP } from "./ui-art.js";
const $ = (id) => document.getElementById(id);
const node = (tag, text, className) => {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (className) e.className = className;
  return e;
};
const total = (bag) => Object.values(bag || {}).reduce((s, n) => s + n, 0);
export class SurvivalUI {
  constructor(model, actions, context) {
    this.model = model;
    this.actions = actions;
    this.context = context;
    this.tab = "cargo";
    this.mode = "salvage";
    this.item = "wood";
    this.source = "cargo";
    this.recipe = "bench";
    this.lastHauls = model.run?.hauls || 0;
    this.hadCast = false;
    for (const mode of ["salvage", "fish"])
      $(mode + "Mode").addEventListener("click", () => this.selectTool(mode));
    for (const [id, key] of [
      ["quickMeal", "meal"],
      ["quickWater", "water"],
      ["quickRepair", "patch"],
    ])
      $(id).addEventListener("click", () => this.quickAction(key));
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
    for (const id of ["bagButton", "hudBagButton"])
      $(id).addEventListener("click", () => actions.open("cargo"));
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
  selectTool(mode) {
    if (this.model.cast) this.actions.cancel();
    this.mode = mode;
    this.update();
  }
  quickAction(id) {
    const m = this.model;
    if (m.run?.status !== "sailing") return;
    if (id === "patch") {
      const problem = m.recipeProblem(
        RECIPES.find((r) => r.id === "patch"),
        this.context().distance,
      );
      if (problem) {
        this.actions.notify?.(problem);
        return;
      }
      this.actions.craft("patch");
    } else {
      if (!(m.run.cargo[id] > 0)) {
        this.actions.notify?.(`No ${ITEMS[id].name.toLowerCase()} aboard.`);
        return;
      }
      this.actions.use(id);
    }
  }
  update() {
    const m = this.model,
      r = m.run,
      c = this.context(),
      cast = m.cast,
      active = r?.status === "sailing";
    $("tripLabel").textContent = `Trip ${m.profile.expeditions || 1}`;
    $("tideName").textContent = m.tide.name;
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
      target = c.target,
      button = $("fishButton");
    button.disabled = !active || (!cast && (full || !target));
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
          : "Cast hook";
    button.classList.toggle("bite", cast?.phase === "bite");
    button.classList.toggle("reeling", cast?.phase === "reeling");
    $("fishTarget").textContent = cast
      ? cast.site.name
      : target
        ? target.name
        : this.mode === "salvage"
          ? "Find floating salvage"
          : "Find open water";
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
          ? `Haul ${Math.round(cast.progress * 100)}%`
          : cast.phase === "bite"
            ? "Tug!"
            : "Line out";
      $("castTip").textContent =
        cast.phase === "reeling"
          ? "Hold to pull"
          : cast.phase === "bite"
            ? "Press to hook"
            : "Wait for a tug";
    }
    if (
      (r?.hauls || 0) > this.lastHauls ||
      (this.hadCast &&
        !cast &&
        m.message &&
        !m.message.startsWith("Line stowed"))
    )
      this.actions.notify?.(m.message);
    this.lastHauls = r?.hauls || 0;
    this.hadCast = Boolean(cast);
    for (const [id, item, stat] of [
      ["quickMeal", "meal", "food"],
      ["quickWater", "water", "water"],
    ]) {
      $(id + "Count").textContent = r?.cargo[item] || 0;
      $(id).disabled = !active || !(r.cargo[item] > 0) || r[stat] >= 100;
    }
    const patch = RECIPES.find((r) => r.id === "patch"),
      home = c.distance <= 22;
    $("quickRepairCount").textContent = Math.min(
      Math.floor(m.available("wood", home) / 2),
      m.available("cloth", home),
    );
    $("quickRepair").disabled =
      !active || Boolean(m.recipeProblem(patch, c.distance));
    $("bagCount").textContent = `${m.used}/${m.capacity}`;
    $("dockAction").textContent =
      home && active
        ? "Dock & bank"
        : "Home · " + Math.round(c.distance) + " m";
    $("nextStep").textContent =
      r?.water < 25
        ? "Water low · drink [4] or head home"
        : r?.food < 25
          ? "Food low · eat [3] or head home"
          : !m.profile.upgrades.bench
            ? `Workbench: ${m.available("wood", true)}/6 planks · ${m.available("metal", true)}/3 metal`
            : !m.profile.upgrades.shelter
              ? "Next build: sheltered mooring"
              : "Mooring complete";
    $("waypointLabel").hidden = !c.waypoint;
    if (c.waypoint)
      $("waypointLabel").textContent =
        `◇ ${c.waypoint.name} · ${Math.round(Math.hypot(c.waypoint.point[0] - c.position[0], c.waypoint.point[1] - c.position[1]))} m`;
  }
  button(text, key, fn, disabled = false, primary = false) {
    const b = node("button", text, `game-button${primary ? " primary" : ""}`);
    b.dataset.focusKey = key;
    b.disabled = disabled;
    b.addEventListener("click", fn);
    return b;
  }
  inventory(tab = this.tab) {
    const changed = tab !== this.tab,
      body = $("survivalBody"),
      scroll = changed ? 0 : body.scrollTop,
      focus = document.activeElement?.dataset.focusKey;
    const oldList = body.querySelector(".recipe-list"),
      listScroll = changed
        ? [0, 0]
        : [oldList?.scrollLeft || 0, oldList?.scrollTop || 0];
    this.tab = tab;
    const m = this.model,
      r = m.run,
      c = this.context(),
      home = c.distance <= 22;
    for (const key of ["cargo", "craft", "camp"])
      $(key + "Tab").setAttribute("aria-pressed", String(key === tab));
    $("survivalTitle").textContent = {
      cargo: "Inventory",
      craft: "Crafting",
      camp: "College mooring",
    }[tab];
    $("inventoryContext").textContent = home
      ? "At mooring · cargo + banked supplies available"
      : "Afloat · cargo supplies available";
    body.replaceChildren();
    if (tab === "cargo") this.cargo(body, c);
    else if (tab === "craft") this.crafting(body, c);
    else this.camp(body, c);
    $("campLaunch").hidden = r?.status === "sailing";
    $("campLaunch").textContent = `Launch trip ${m.profile.expeditions + 1}`;
    $("campDock").hidden = r?.status !== "sailing" || !home;
    $("saveStatus").textContent = c.saveError
      ? "Save unavailable. Keep this tab open."
      : "Saved on this browser · game paused";
    body.scrollTop = scroll;
    const list = body.querySelector(".recipe-list");
    if (list) {
      list.scrollLeft = listScroll[0];
      list.scrollTop = listScroll[1];
      if (changed)
        list
          .querySelector('[aria-pressed="true"]')
          ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    if (focus) {
      const next = [...body.querySelectorAll("button")].find(
        (b) => b.dataset.focusKey === focus,
      );
      if (next && !next.disabled) next.focus({ preventScroll: true });
      else if (tab === "craft")
        body
          .querySelector(`[data-focus-key="recipe-${this.recipe}"]`)
          ?.focus({ preventScroll: true });
    }
  }
  cargo(body, c) {
    const m = this.model,
      r = m.run,
      layout = node("div", undefined, "cargo-layout");
    for (const [source, title, bag, label] of [
      ["cargo", "Boat cargo", r?.cargo || {}, `${m.used}/${m.capacity} units`],
      ["stash", "Mooring stash", m.profile.stash, "Banked"],
    ]) {
      const section = node("section"),
        heading = node("div", undefined, "storage-heading");
      heading.append(node("h3", title), node("span", label));
      section.append(heading);
      const grid = node("div", undefined, "item-grid");
      grid.setAttribute("aria-label", title);
      for (const [id, item] of Object.entries(ITEMS)) {
        const n = bag[id] || 0,
          b = node("button", undefined, `item-slot${n ? "" : " empty"}`);
        b.dataset.focusKey = `item-${source}-${id}`;
        b.dataset.item = id;
        b.dataset.source = source;
        b.setAttribute(
          "aria-label",
          `${item.name}: ${n}, ${source === "cargo" ? "aboard" : "banked"}`,
        );
        b.setAttribute(
          "aria-pressed",
          String(this.item === id && this.source === source),
        );
        b.title = `${item.name} · ${n}`;
        b.append(sprite(id), node("span", String(n), "stack-count"));
        b.addEventListener("click", () => {
          this.item = id;
          this.source = source;
          this.inventory();
        });
        grid.append(b);
      }
      section.append(
        grid,
        node(
          "p",
          source === "cargo"
            ? "Cargo aboard is lost if you need rescue."
            : c.distance <= 22
              ? "Pack supplies or use them to craft here."
              : "Safe at the college. Pack supplies at the mooring.",
          "storage-note",
        ),
      );
      layout.append(section);
    }
    const item = ITEMS[this.item],
      n =
        this.source === "cargo"
          ? r?.cargo[this.item] || 0
          : m.profile.stash[this.item] || 0,
      detail = node("section", undefined, "item-detail");
    detail.append(
      sprite(this.item),
      node("h3", item.name),
      node("p", ITEM_HELP[this.item]),
      node(
        "p",
        `${n} ${this.source === "cargo" ? "aboard" : "banked at college"}`,
        "item-meta",
      ),
    );
    const actions = node("div", undefined, "item-actions");
    if (this.source === "cargo" && ["meal", "water"].includes(this.item))
      actions.append(
        this.button(
          this.item === "meal" ? "Eat +40 food" : "Drink +45 water",
          `use-${this.item}`,
          () => this.actions.use(this.item),
          r?.status !== "sailing" ||
            n === 0 ||
            r[this.item === "meal" ? "food" : "water"] >= 100,
          true,
        ),
      );
    if (this.source === "stash")
      actions.append(
        this.button(
          "Pack 1",
          `pack-${this.item}`,
          () => this.actions.pack(this.item),
          c.distance > 22 ||
            r?.status !== "sailing" ||
            !n ||
            m.used >= m.capacity,
          true,
        ),
      );
    const uses = RECIPES.filter((recipe) => recipe.cost[this.item]);
    if (uses.length)
      actions.append(
        this.button("Craft with this", `recipes-${this.item}`, () => {
          this.recipe = uses[0].id;
          this.inventory("craft");
        }),
      );
    detail.append(actions);
    if (uses.length)
      detail.append(
        node("small", "Used in: " + uses.map((r) => r.name).join(", ")),
      );
    layout.append(detail);
    body.append(layout);
  }
  crafting(body, c) {
    const m = this.model,
      layout = node("div", undefined, "craft-layout"),
      list = node("div", undefined, "recipe-list");
    list.setAttribute("aria-label", "Recipes");
    for (const recipe of RECIPES) {
      const problem = m.recipeProblem(recipe, c.distance),
        built = Boolean(recipe.upgrade && m.profile.upgrades[recipe.id]),
        b = node("button", undefined, "recipe-choice");
      b.dataset.recipe = recipe.id;
      b.dataset.focusKey = `recipe-${recipe.id}`;
      b.setAttribute("aria-label", recipe.name);
      b.setAttribute("aria-pressed", String(this.recipe === recipe.id));
      b.title =
        recipe.name +
        (built ? " · Built" : problem ? " · " + problem : " · Ready");
      b.append(
        sprite(recipeSprite(recipe.id)),
        node("span", recipe.name, "recipe-name"),
        node(
          "span",
          built ? "✓" : !problem ? "●" : "·",
          `recipe-state${built || !problem ? " ready" : ""}`,
        ),
      );
      b.addEventListener("click", () => {
        this.recipe = recipe.id;
        this.inventory();
      });
      b.addEventListener("keydown", (e) => {
        if (
          ![
            "ArrowDown",
            "ArrowUp",
            "ArrowRight",
            "ArrowLeft",
            "Home",
            "End",
          ].includes(e.key)
        )
          return;
        e.preventDefault();
        const index = RECIPES.indexOf(recipe),
          n =
            e.key === "Home"
              ? 0
              : e.key === "End"
                ? RECIPES.length - 1
                : Math.max(
                    0,
                    Math.min(
                      RECIPES.length - 1,
                      index +
                        (["ArrowDown", "ArrowRight"].includes(e.key) ? 1 : -1),
                    ),
                  );
        this.recipe = RECIPES[n].id;
        this.inventory();
        const next = $("survivalBody").querySelector(
          `[data-focus-key="recipe-${this.recipe}"]`,
        );
        next.focus({ preventScroll: true });
        next.scrollIntoView({ block: "nearest", inline: "nearest" });
      });
      list.append(b);
    }
    const recipe = RECIPES.find((r) => r.id === this.recipe) || RECIPES[0],
      detail = node("section", undefined, "recipe-detail"),
      title = node("div", undefined, "recipe-title"),
      heading = node("div");
    detail.dataset.recipeDetail = recipe.id;
    heading.append(
      node("h3", recipe.name),
      node(
        "span",
        recipe.upgrade
          ? "Permanent equipment · build at mooring"
          : "Supplies · craft aboard",
      ),
    );
    title.append(sprite(recipeSprite(recipe.id)), heading);
    detail.append(title, node("p", recipe.text));
    const ingredients = node("div", undefined, "ingredient-list");
    for (const [id, n] of Object.entries(recipe.cost)) {
      const owned = m.available(id, c.distance <= 22),
        row = node(
          "div",
          undefined,
          `ingredient-row${owned < n ? " short" : ""}`,
        );
      row.append(
        sprite(id),
        node("span", ITEMS[id].name),
        node("span", `${owned} / ${n}`, "owned"),
      );
      ingredients.append(row);
    }
    detail.append(ingredients);
    const problem = m.recipeProblem(recipe, c.distance),
      built = recipe.upgrade && m.profile.upgrades[recipe.id];
    detail.append(
      this.button(
        built ? "Built" : recipe.upgrade ? "Build equipment" : "Craft",
        `craft-${recipe.id}`,
        () => this.actions.craft(recipe.id),
        Boolean(problem),
        true,
      ),
      node("p", problem || "Materials ready", "recipe-reason"),
    );
    layout.append(list, detail);
    body.append(layout);
  }
  camp(body, c) {
    const m = this.model,
      r = m.run,
      report = m.lastReport;
    if (report && r?.status !== "sailing") {
      const result = node("section", undefined, "camp-result");
      result.append(
        node(
          "h3",
          report.success
            ? `Haul banked: ${report.recovered}`
            : `Cargo lost: ${report.recovered}`,
        ),
        node(
          "p",
          report.success
            ? "Safely home. Your materials are in the mooring stash."
            : report.reason + " Banked materials and equipment are safe.",
        ),
      );
      const items = node("div", undefined, "result-items");
      for (const [id, n] of Object.entries(report.cargo))
        if (n) {
          const item = node("span", undefined, "result-item");
          item.title = ITEMS[id].name;
          item.append(sprite(id), node("span", String(n)));
          items.append(item);
        }
      result.append(items);
      body.append(result);
    }
    const stations = node("div", undefined, "camp-stations");
    for (const recipe of RECIPES.filter((r) => r.upgrade)) {
      const built = m.profile.upgrades[recipe.id],
        b = node("button", undefined, `station-row${built ? " built" : ""}`);
      b.dataset.focusKey = `station-${recipe.id}`;
      b.append(
        sprite(recipeSprite(recipe.id)),
        node("span", recipe.name),
        node("span", built ? "Built" : "Build", "station-state"),
      );
      b.addEventListener("click", () => {
        this.recipe = recipe.id;
        this.inventory("craft");
      });
      stations.append(b);
    }
    body.append(stations);
    const summary = node("div", undefined, "camp-summary");
    summary.append(
      node(
        "span",
        `${m.profile.completed} safe returns · ${m.profile.recovered} items banked`,
      ),
      node("span", `Best haul ${m.profile.best}`),
    );
    body.append(
      summary,
      node("p", m.tide.name + " — " + m.tide.text, "camp-tide"),
    );
    if (r?.status !== "sailing")
      body.append(
        node(
          "p",
          "Next trip packs up to 2 meals and 2 bottles from your stash.",
          "storage-note",
        ),
      );
  }
}
