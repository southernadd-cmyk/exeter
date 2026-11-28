import "./style.css";
import { World } from "./world.js";
import { CityRenderer } from "./renderer.js";
import { Atlas } from "./atlas.js";
import { unproject, inBounds } from "./geo.js";
import { MovementClock, angleDifference } from "./motion.js";
import { FloodNavigation } from "./flood.js";
import { RowingBoat } from "./boat.js";
import { applyBuildingTags } from "./buildings.js";
import { attachPlaces, nearbyPlace, CATEGORY_LABELS } from "./details.js";
import { Survival } from "./survival.js";
import { salvageSites, campLocation, targetAt } from "./salvage-sites.js";
import { SurvivalView } from "./survival-view.js";
import { SurvivalUI } from "./survival-ui.js";
import { decorateSprites } from "./ui-art.js";

decorateSprites();

const $ = (selector) => document.querySelector(selector);
const keys = new Set();
const survival = new Survival();
const SAVE_KEY = "exeter-high-water-survival-v1";
let saved = null,
  saveError = false,
  home,
  camp,
  sites = [],
  survivalView,
  survivalUI,
  waypoint = null,
  impactCooldown = 0,
  lastSave = 0;
try {
  saved = JSON.parse(localStorage.getItem(SAVE_KEY) || "null");
  if (saved?.version === 1) survival.restore(saved.survival);
} catch {
  saveError = true;
}
let world,
  navigation,
  boat,
  previousHeading = 0,
  brakeTouch = false,
  city,
  atlas,
  position,
  previousPosition,
  angle = 0,
  playing = false,
  powerTouch = false;
let stick = { x: 0, z: 0 },
  stickPointer = null,
  animationId,
  lastTime = performance.now(),
  lastHud = 0,
  toastTimer;
const gameCanvas = $("#city");
const movementClock = new MovementClock();
const dialogs = [...document.querySelectorAll("dialog")];
const modalOpen = () => dialogs.some((d) => d.open);
function clearInput() {
  survival.held = false;
  keys.clear();
  stick = { x: 0, z: 0 };
  powerTouch = false;
  brakeTouch = false;
  boat?.halt();
  previousHeading = angle;
  movementClock.reset();
  if (position) previousPosition = [...position];
  stickPointer = null;
  $("#joystickKnob").style.transform = "translate(0,0)";
}
function toast(text) {
  clearTimeout(toastTimer);
  $("#toast").textContent = text;
  $("#toast").hidden = false;
  toastTimer = setTimeout(() => {
    $("#toast").hidden = true;
  }, 3000);
}
function openDialog(dialog) {
  clearInput();
  for (const d of dialogs) if (d.open) d.close();
  dialog.showModal();
  if (dialog === $("#atlasDialog"))
    requestAnimationFrame(() => {
      atlas?.resize();
      atlas?.draw(position);
    });
}
function closeDialogs() {
  for (const d of dialogs) if (d.open) d.close();
}
function start() {
  if (!world) return;
  if (survival.run?.status !== "sailing") {
    survival.launch(crypto.getRandomValues(new Uint32Array(1))[0]);
    sites = salvageSites(world, navigation, home, survival.run.seed);
    survivalView.sites(sites);
    relocate(home);
    city.atmosphere.climate.seconds = (survival.run.seed % 8) * 150;
    city.atmosphere.climate.minutes = 13 * 60;
    city.atmosphere.climate.setTimeMode("cycle");
    city.atmosphere.climate.setWeatherMode("auto");
    $("#timeOfDay").value = "cycle";
    $("#weatherSelect").value = "auto";
  }
  closeDialogs();
  playing = true;
  $("#entry").hidden = true;
  $("#locationHud").hidden = false;
  $("#minimapWrap").hidden = false;
  $("#touchControls").hidden = false;
  $("#survivalControls").hidden = false;
  $("#app").classList.add("survival-active");
  clearInput();
  survivalUI.update();
  recordProgress();
  gameCanvas.focus({ preventScroll: true });
}
function recordProgress() {
  if (!survival.run || !position || !city) return;
  const climate = city.atmosphere.climate;
  try {
    localStorage.setItem(
      SAVE_KEY,
      JSON.stringify({
        version: 1,
        survival: survival.snapshot(),
        position,
        heading: angle,
        climate: {
          minutes: climate.minutes,
          seconds: climate.seconds,
          timeMode: climate.timeMode,
          weatherMode: climate.weatherMode,
        },
      }),
    );
    saveError = false;
  } catch {
    saveError = true;
  }
}
function relocate(point) {
  position = navigation.findSpawn(point);
  angle = 0;
  boat.reset(position);
  previousPosition = [...position];
  previousHeading = 0;
  city.teleport(position);
}
function markPlace(place) {
  waypoint = { name: place.name, point: place.position || place.point };
  atlas.waypoint = waypoint;
  closeDialogs();
  atlas.drawMini(position, angle);
  survivalUI?.update();
  toast(`Charted ${place.name}. Row there using the map.`);
}
function openSurvival(tab = "cargo") {
  if (!world) return;
  clearInput();
  survivalUI.inventory(tab);
  openDialog($("#survivalDialog"));
}
function dock() {
  if (!survival.dock(Math.hypot(position[0] - home[0], position[1] - home[1])))
    return;
  relocate(home);
  clearInput();
  recordProgress();
  openSurvival("camp");
}
function fishingPress() {
  if (!playing || modalOpen() || survival.run?.status !== "sailing") return;
  if (survival.cast?.phase === "bite") survival.hook();
  else if (survival.cast?.phase === "reeling") survival.held = true;
  else if (!survival.cast) {
    const target = targetAt(
      sites,
      survival.run,
      position,
      survivalUI.mode,
      navigation,
      angle,
    );
    clearInput();
    survival.beginCast(survivalUI.mode, target, position);
    recordProgress();
  }
  survivalUI.update();
}
function warp(index) {
  if (!world?.places[index]) return;
  const place = world.places[index];
  position = navigation.findSpawn(place.position);
  angle = 0;
  boat.reset(position);
  city.teleport(position);
  closeDialogs();
  start();
  $("#streetName").textContent = world.streetAt(...position);
  atlas.drawMini(position, angle);
  toast(place.name);
}
function visitPlace(place) {
  markPlace(place);
}
function showPlaceList() {
  if (!world || !atlas) return;
  const query = $("#placeSearch").value.trim().toLocaleLowerCase("en-GB"),
    category = $("#placeCategory").value;
  const districtMode = !query && category === "districts";
  const rows = districtMode
    ? world.places.map((p, index) => ({
        ...p,
        description: p.subtitle,
        choose: () => markPlace(p),
      }))
    : world.locations
        .filter(
          (p) =>
            (category === "districts" ||
              category === "all" ||
              p.category === category) &&
            p.name.toLocaleLowerCase("en-GB").includes(query),
        )
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((p) => ({
          ...p,
          description:
            p.tags.amenity?.replaceAll("_", " ") || CATEGORY_LABELS[p.category],
          choose: () => visitPlace(p),
        }));
  const list = $("#placeList");
  list.replaceChildren();
  for (const place of rows) {
    const button = document.createElement("button");
    button.className = "place-button";
    button.setAttribute("aria-label", `Mark ${place.name}`);
    const strong = document.createElement("strong");
    strong.append(document.createTextNode(place.name));
    const arrow = document.createElement("span");
    arrow.className = "arrow-icon";
    arrow.setAttribute("aria-hidden", "true");
    strong.append(arrow);
    const small = document.createElement("small");
    small.textContent = place.description;
    button.append(strong, small);
    button.addEventListener("click", place.choose);
    list.append(button);
  }
  $("#placeResults").textContent = districtMode
    ? `${rows.length} charted districts`
    : `${rows.length} mapped places`;
  atlas.placeFilter = districtMode ? null : { query, category };
  atlas.draw(position);
}
for (const dialog of dialogs) {
  for (const button of dialog.querySelectorAll("[data-close]"))
    button.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    if (playing && !modalOpen()) gameCanvas.focus({ preventScroll: true });
  });
}
$("#startButton").addEventListener("click", start);
$("#atlasButton").addEventListener(
  "click",
  () => atlas && openDialog($("#atlasDialog")),
);
$("#minimapButton").addEventListener("click", () =>
  openDialog($("#atlasDialog")),
);
$("#helpButton").addEventListener("click", () => openDialog($("#helpDialog")));
$("#pauseButton").addEventListener("click", () =>
  openDialog($(playing ? "#pauseDialog" : "#helpDialog")),
);
$("#resumeButton").addEventListener("click", closeDialogs);
$("#pauseMapButton").addEventListener("click", () =>
  openDialog($("#atlasDialog")),
);
$("#pauseHelpButton").addEventListener("click", () =>
  openDialog($("#helpDialog")),
);
$("#returnButton").addEventListener("click", () =>
  markPlace({ name: "College mooring", point: home }),
);
$("#timeOfDay").addEventListener("change", (event) =>
  city?.atmosphere.climate.setTimeMode(event.target.value),
);
$("#weatherSelect").addEventListener("change", (event) =>
  city?.atmosphere.climate.setWeatherMode(event.target.value),
);
$("#fitMap").addEventListener("click", () => atlas?.fit());
$("#placeSearch").addEventListener("input", showPlaceList);
$("#placeCategory").addEventListener("change", showPlaceList);
$("#zoomIn").addEventListener("click", () => city?.zoom(-20));
$("#zoomOut").addEventListener("click", () => city?.zoom(20));
$("#retryButton").addEventListener("click", () => window.location.reload());
gameCanvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    city?.zoom(Math.sign(e.deltaY) * 12);
  },
  { passive: false },
);
gameCanvas.addEventListener("pointerdown", () =>
  gameCanvas.focus({ preventScroll: true }),
);
window.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (
    e.target instanceof Element &&
    e.target.closest('input,textarea,select,[contenteditable="true"]')
  )
    return;
  if (modalOpen()) {
    if (k === "m" && !e.repeat && $("#atlasDialog").open) {
      e.preventDefault();
      $("#atlasDialog").close();
    }
    return;
  }
  if (playing && ["f", "i", "e"].includes(k)) {
    e.preventDefault();
    if (e.repeat) return;
    if (k === "f") fishingPress();
    else if (k === "i") openSurvival("cargo");
    else if (Math.hypot(position[0] - home[0], position[1] - home[1]) <= 22)
      dock();
    else markPlace({ name: "College mooring", point: home });
    return;
  }
  if (
    playing &&
    survivalUI &&
    (["1", "2", "3", "4", "5", "c"].includes(k) ||
      (k === "tab" && e.target === gameCanvas))
  ) {
    e.preventDefault();
    if (e.repeat) return;
    if (k === "1" || k === "2")
      survivalUI.selectTool(k === "1" ? "salvage" : "fish");
    else if (["3", "4", "5"].includes(k))
      survivalUI.quickAction({ 3: "meal", 4: "water", 5: "patch" }[k]);
    else openSurvival(k === "c" ? "craft" : "cargo");
    return;
  }
  if (
    e.target instanceof Element &&
    e.target.closest("button,a") &&
    [" ", "enter"].includes(k)
  )
    return;
  if (e.repeat && ["m", "escape"].includes(k)) return;
  if (k === "m" && atlas) {
    e.preventDefault();
    openDialog($("#atlasDialog"));
    return;
  }
  if (k === "escape" && playing) {
    e.preventDefault();
    openDialog($("#pauseDialog"));
    return;
  }
  if (k === "=" || k === "+") {
    e.preventDefault();
    city?.zoom(-15);
    return;
  }
  if (k === "-") {
    e.preventDefault();
    city?.zoom(15);
    return;
  }
  if (
    playing &&
    [
      "w",
      "a",
      "s",
      "d",
      "arrowup",
      "arrowdown",
      "arrowleft",
      "arrowright",
      "shift",
      " ",
    ].includes(k)
  ) {
    e.preventDefault();
    keys.add(k);
  }
});
window.addEventListener("keyup", (e) => {
  keys.delete(e.key.toLowerCase());
  if (e.key.toLowerCase() === "f") survival.held = false;
});
window.addEventListener("blur", clearInput);
document.addEventListener("visibilitychange", () => {
  clearInput();
  recordProgress();
  lastTime = performance.now();
});
window.addEventListener("pagehide", recordProgress);
window.addEventListener("resize", () => {
  if (city) city.viewOffset = innerWidth < 700 ? 0.12 : 0;
  city?.resize();
  if ($("#atlasDialog").open) atlas?.resize();
});

const joystick = $("#joystick");
function updateStick(e) {
  const rect = joystick.getBoundingClientRect(),
    radius = rect.width / 2 - 22;
  let x = e.clientX - rect.left - rect.width / 2,
    z = e.clientY - rect.top - rect.height / 2;
  const length = Math.hypot(x, z);
  if (length > radius) {
    x = (x / length) * radius;
    z = (z / length) * radius;
  }
  stick = { x: x / radius, z: z / radius };
  $("#joystickKnob").style.transform = `translate(${x}px,${z}px)`;
}
joystick.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  stickPointer = e.pointerId;
  joystick.setPointerCapture(e.pointerId);
  updateStick(e);
});
joystick.addEventListener("pointermove", (e) => {
  if (e.pointerId === stickPointer) updateStick(e);
});
function releaseStick(e) {
  if (e.pointerId === stickPointer) {
    stickPointer = null;
    stick = { x: 0, z: 0 };
    $("#joystickKnob").style.transform = "translate(0,0)";
  }
}
for (const event of ["pointerup", "pointercancel", "lostpointercapture"])
  joystick.addEventListener(event, releaseStick);
const powerButton = $("#powerButton");
powerButton.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  powerTouch = true;
  powerButton.setPointerCapture(e.pointerId);
});
for (const event of ["pointerup", "pointercancel", "lostpointercapture"])
  powerButton.addEventListener(event, () => {
    powerTouch = false;
  });

const brakeButton = $("#brakeButton");
brakeButton.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  brakeTouch = true;
  brakeButton.setPointerCapture(e.pointerId);
});
for (const event of ["pointerup", "pointercancel", "lostpointercapture"])
  brakeButton.addEventListener(event, () => {
    brakeTouch = false;
  });

function fail(error) {
  console.error(error);
  cancelAnimationFrame(animationId);
  clearInput();
  closeDialogs();
  $("#entry").hidden = true;
  $("#locationHud").hidden = true;
  $("#minimapWrap").hidden = true;
  $("#touchControls").hidden = true;
  $("#survivalControls").hidden = true;
  $("#errorPanel").hidden = false;
  playing = false;
  for (const id of ["#atlasButton", "#pauseButton", "#zoomIn", "#zoomOut"])
    $(id).disabled = true;
  $("#errorText").textContent = error.message?.includes("WebGL")
    ? "The graphics view could not start. Check that hardware acceleration is enabled, then reload."
    : "The real Exeter map could not be loaded. Check your connection, then try again.";
  $("#retryButton").focus({ preventScroll: true });
}
gameCanvas.addEventListener("webglcontextlost", (event) => {
  event.preventDefault();
  fail(new Error("WebGL context lost"));
});

function tick(now) {
  const dt = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;
  let viewPosition = position,
    viewAngle = angle;
  const active =
    playing &&
    survival.run?.status === "sailing" &&
    !modalOpen() &&
    !document.hidden;
  const strong = keys.has("shift") || powerTouch;
  if (active) {
    const input = {
      x:
        (keys.has("d") || keys.has("arrowright") ? 1 : 0) -
        (keys.has("a") || keys.has("arrowleft") ? 1 : 0) +
        stick.x,
      z:
        (keys.has("s") || keys.has("arrowdown") ? 1 : 0) -
        (keys.has("w") || keys.has("arrowup") ? 1 : 0) +
        stick.z,
    };
    if (survival.cast && Math.hypot(input.x, input.z) > 0.15)
      survival.cancelCast("Line stowed before rowing.");
    impactCooldown = Math.max(0, impactCooldown - dt);
    const alpha = movementClock.advance(dt, (step) => {
      previousPosition = [...boat.position];
      previousHeading = boat.heading;
      boat.step(
        input,
        step,
        strong,
        keys.has(" ") || brakeTouch || Boolean(survival.cast),
      );
      if (boat.impact > 1.4 && impactCooldown <= 0) {
        survival.impact(boat.impact);
        impactCooldown = 1.5;
      }
    });
    position = boat.position;
    angle = boat.heading;
    viewPosition = position.map(
      (v, i) => previousPosition[i] + (v - previousPosition[i]) * alpha,
    );
    viewAngle =
      previousHeading + angleDifference(angle, previousHeading) * alpha;
    const hauls = survival.run.hauls;
    survival.step(dt, {
      moored: Math.hypot(position[0] - home[0], position[1] - home[1]) <= 22,
      strong: strong && boat.effort > 0,
    });
    if (survival.run.hauls !== hauls) recordProgress();
    if (survival.run.status !== "sailing") {
      relocate(home);
      viewPosition = position;
      viewAngle = angle;
      clearInput();
      recordProgress();
      openSurvival("camp");
    }
  } else {
    movementClock.reset();
    previousPosition = [...position];
    previousHeading = angle;
  }
  try {
    const target = playing
      ? targetAt(
          sites,
          survival.run,
          position,
          survivalUI.mode,
          navigation,
          angle,
        )
      : null;
    survivalView.update(
      active ? dt : 0,
      survival,
      viewPosition,
      target,
      waypoint,
    );
    city.render(
      viewPosition,
      viewAngle,
      boat,
      dt,
      active || (!playing && !modalOpen() && !document.hidden),
    );
  } catch (e) {
    fail(e);
    return;
  }
  if (now - lastHud > 150) {
    lastHud = now;
    $("#streetName").textContent = world.streetAt(...position);
    const place = nearbyPlace(world, ...position);
    $("#nearbyPlace").textContent =
      place && place.name !== $("#streetName").textContent
        ? `Nearby · ${place.name}`
        : "";
    $("#rowingState").textContent = boat.effort
      ? boat.reversing
        ? "Rowing astern"
        : strong
          ? "Strong strokes"
          : "Steady strokes"
      : boat.speed > 0.1
        ? "Drifting"
        : "Oars rested";
    $("#worldClock").textContent = city.atmosphere.state.time;
    $("#weatherName").textContent = city.atmosphere.state.label;
    if (playing) survivalUI.update();
    atlas.drawMini(position, angle);
    const [lon, lat] = unproject(position);
    gameCanvas.dataset.position = `${lon.toFixed(7)},${lat.toFixed(7)}`;
  }
  if (now - lastSave > 5000) {
    lastSave = now;
    recordProgress();
  }
  animationId = requestAnimationFrame(tick);
}

async function init() {
  const compressed = typeof DecompressionStream === "function";
  const [response, landmarkResponse, placesResponse, buildingResponse] =
    await Promise.all([
      fetch(
        `${import.meta.env.BASE_URL}data/exeter.geojson${compressed ? ".gz" : ""}`,
      ),
      fetch(`${import.meta.env.BASE_URL}data/landmarks.geojson`),
      fetch(`${import.meta.env.BASE_URL}data/places.geojson`),
      fetch(`${import.meta.env.BASE_URL}data/building-tags.json`),
    ]);
  if (!response.ok) throw new Error(`Map request failed: ${response.status}`);
  if (!landmarkResponse.ok)
    throw new Error(`Landmark request failed: ${landmarkResponse.status}`);
  const landmarkData = await landmarkResponse.json();
  if (!placesResponse.ok)
    throw new Error(`Place request failed: ${placesResponse.status}`);
  const placeData = await placesResponse.json();
  if (!buildingResponse.ok)
    throw new Error(
      `Building detail request failed: ${buildingResponse.status}`,
    );
  const buildingData = await buildingResponse.json();
  const bytes = await response.arrayBuffer();
  // Some hosts decode gzip automatically; others serve the .gz file as bytes.
  const header = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  const data =
    header[0] === 0x1f && header[1] === 0x8b
      ? await new Response(
          new Blob([bytes])
            .stream()
            .pipeThrough(new DecompressionStream("gzip")),
        ).json()
      : JSON.parse(new TextDecoder().decode(bytes));
  $("#loadingStatus").textContent = "Preparing city map…";
  await new Promise(requestAnimationFrame);
  world = new World(data);
  applyBuildingTags(world, buildingData);
  attachPlaces(world, placeData);
  navigation = new FloodNavigation(world);
  home = navigation.findSpawn(world.places[0].position);
  camp = campLocation(home, navigation);
  navigation.extraObstacles.push([
    [
      [-1.4, -1.8],
      [1.4, -1.8],
      [1.4, 1.8],
      [-1.4, 1.8],
      [-1.4, -1.8],
    ].map(([x, z]) => [camp[0] + x, camp[1] + z]),
  ]);
  const savedPosition =
    survival.run?.status === "sailing" &&
    Array.isArray(saved?.position) &&
    saved.position.length === 2 &&
    saved.position.every(Number.isFinite) &&
    inBounds(...saved.position, world.bounds, -3)
      ? saved.position
      : home;
  try {
    position = navigation.findSpawn(savedPosition);
  } catch {
    position = [...home];
  }
  boat = new RowingBoat(navigation, position);
  previousPosition = [...position];
  $("#loadingStatus").textContent = "Preparing boat…";
  await new Promise(requestAnimationFrame);
  city = new CityRenderer(gameCanvas, world, landmarkData);
  city.viewOffset = innerWidth < 700 ? 0.12 : 0;
  survivalView = new SurvivalView(city, camp);
  sites = salvageSites(world, navigation, home, survival.run?.seed || 12345);
  survivalView.sites(sites);
  if (survival.run?.status === "sailing" && saved?.climate) {
    const c = saved.climate;
    if (Number.isFinite(c.minutes) && c.minutes >= 0 && c.minutes < 1440)
      city.atmosphere.climate.minutes = c.minutes;
    if (Number.isFinite(c.seconds) && c.seconds >= 0)
      city.atmosphere.climate.seconds = Math.min(c.seconds, 1e7);
    if (["cycle", "dawn", "day", "sunset", "night"].includes(c.timeMode)) {
      city.atmosphere.climate.setTimeMode(c.timeMode);
      $("#timeOfDay").value = c.timeMode;
    }
    if (["auto", "clear", "cloudy", "rain", "storm"].includes(c.weatherMode)) {
      city.atmosphere.climate.setWeatherMode(c.weatherMode);
      $("#weatherSelect").value = c.weatherMode;
    }
  }
  if (survival.run?.status === "sailing" && Number.isFinite(saved?.heading)) {
    angle = saved.heading;
    boat.reset(position, angle);
    previousHeading = angle;
  }
  survivalUI = new SurvivalUI(
    survival,
    {
      press: fishingPress,
      release: () => {
        survival.held = false;
      },
      cancel: () => survival.cancelCast(),
      open: openSurvival,
      home: () => markPlace({ name: "College mooring", point: home }),
      dock,
      launch: start,
      notify: toast,
      craft: (id) => {
        survival.craft(
          id,
          Math.hypot(position[0] - home[0], position[1] - home[1]),
        );
        recordProgress();
        if ($("#survivalDialog").open) survivalUI.inventory();
        survivalUI.update();
        toast(survival.message);
      },
      use: (id) => {
        survival.use(id);
        recordProgress();
        if ($("#survivalDialog").open) survivalUI.inventory();
        survivalUI.update();
        toast(survival.message);
      },
      pack: (id) => {
        survival.pack(
          id,
          Math.hypot(position[0] - home[0], position[1] - home[1]),
        );
        recordProgress();
        if ($("#survivalDialog").open) survivalUI.inventory();
        survivalUI.update();
      },
    },
    () => ({
      distance: Math.hypot(position[0] - home[0], position[1] - home[1]),
      position,
      target: targetAt(
        sites,
        survival.run,
        position,
        survivalUI?.mode || "salvage",
        navigation,
        angle,
      ),
      waypoint,
      saveError,
    }),
  );
  city.teleport(position);
  atlas = new Atlas(world, $("#atlasMap"), $("#minimap"));
  atlas.gameMarkers = () => [
    { kind: "home", point: home, name: "College mooring" },
    ...sites.filter((s) => (survival.run?.sites[s.id] || 0) < 3),
    ...(waypoint ? [{ ...waypoint, kind: "waypoint" }] : []),
  ];
  showPlaceList();
  const b = world.bounds,
    counts = data.metadata.counts;
  $("#atlasArea").textContent =
    `${((b[2] - b[0]) / 1000).toFixed(1)} × ${((b[3] - b[1]) / 1000).toFixed(1)} km · ${counts.building.toLocaleString("en-GB")} mapped building footprints`;
  $("#dataSummary").textContent =
    `Map snapshot: ${new Date(data.metadata.retrievedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}. ${counts.building.toLocaleString("en-GB")} building footprints; ${counts.road.toLocaleString("en-GB")} road and path features. Survival expeditions use fictional salvage and a player-built college mooring.`;
  // Prepare the first water/boat frame before accepting movement input.
  city.render(position, angle, boat, 0, false);
  await new Promise(requestAnimationFrame);
  $("#startButton").disabled = false;
  $("#atlasButton").disabled = false;
  $("#startText").textContent =
    survival.run?.status === "sailing"
      ? "Continue expedition"
      : "Launch expedition";
  $("#loadingStatus").textContent =
    survival.run?.status === "sailing"
      ? "Boat and cargo saved. Ready to resume."
      : "Your boat is ready at the college mooring.";
  $("#app").dataset.ready = "true";
  lastTime = performance.now();
  animationId = requestAnimationFrame(tick);
  if (import.meta.env.DEV)
    window.__exeter = {
      world,
      navigation,
      boat,
      city,
      atlas,
      survival,
      get sites() {
        return sites;
      },
      home,
      camp,
      survivalView,
      get position() {
        return [...position];
      },
      warp,
      start,
      get playing() {
        return playing;
      },
    };
}
init().catch(fail);
