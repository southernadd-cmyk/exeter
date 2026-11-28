import "./style.css";
import { World } from "./world.js";
import { CityRenderer } from "./renderer.js";
import { Atlas } from "./atlas.js";
import { unproject } from "./geo.js";
import { MovementClock, angleDifference } from "./motion.js";
import { FloodNavigation } from "./flood.js";
import { RowingBoat } from "./boat.js";
import { applyBuildingTags } from "./buildings.js";
import { attachPlaces, nearbyPlace, CATEGORY_LABELS } from "./details.js";

const $ = (selector) => document.querySelector(selector);
const keys = new Set();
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
  playing = true;
  $("#entry").hidden = true;
  $("#locationHud").hidden = false;
  $("#minimapWrap").hidden = false;
  $("#touchControls").hidden = false;
  clearInput();
  gameCanvas.focus({ preventScroll: true });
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
  position = navigation.findSpawn(place.point);
  angle = 0;
  boat.reset(position);
  city.teleport(position);
  closeDialogs();
  start();
  $("#streetName").textContent = world.streetAt(...position);
  atlas.drawMini(position, angle);
  toast(place.name);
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
        choose: () => warp(index),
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
    button.setAttribute("aria-label", `Start at ${place.name}`);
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
    ? `${rows.length} starting districts`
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
$("#returnButton").addEventListener("click", () => warp(0));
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
window.addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener("blur", clearInput);
document.addEventListener("visibilitychange", () => {
  clearInput();
  lastTime = performance.now();
});
window.addEventListener("resize", () => {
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
  const active = playing && !modalOpen() && !document.hidden;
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
    const alpha = movementClock.advance(dt, (step) => {
      previousPosition = [...boat.position];
      previousHeading = boat.heading;
      boat.step(input, step, strong, keys.has(" ") || brakeTouch);
    });
    position = boat.position;
    angle = boat.heading;
    viewPosition = position.map(
      (v, i) => previousPosition[i] + (v - previousPosition[i]) * alpha,
    );
    viewAngle =
      previousHeading + angleDifference(angle, previousHeading) * alpha;
  } else {
    movementClock.reset();
    previousPosition = [...position];
    previousHeading = angle;
  }
  try {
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
    atlas.drawMini(position, angle);
    const [lon, lat] = unproject(position);
    gameCanvas.dataset.position = `${lon.toFixed(7)},${lat.toFixed(7)}`;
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
  $("#loadingStatus").textContent = "Finding Exeter beneath the water";
  await new Promise(requestAnimationFrame);
  world = new World(data);
  applyBuildingTags(world, buildingData);
  attachPlaces(world, placeData);
  navigation = new FloodNavigation(world);
  position = navigation.findSpawn(world.places[0].position);
  boat = new RowingBoat(navigation, position);
  previousPosition = [...position];
  $("#loadingStatus").textContent = "Launching your rowing boat";
  await new Promise(requestAnimationFrame);
  city = new CityRenderer(gameCanvas, world, landmarkData);
  city.teleport(position);
  atlas = new Atlas(world, $("#atlasMap"), $("#minimap"));
  showPlaceList();
  const b = world.bounds,
    counts = data.metadata.counts;
  $("#atlasArea").textContent =
    `${((b[2] - b[0]) / 1000).toFixed(1)} × ${((b[3] - b[1]) / 1000).toFixed(1)} km · ${counts.building.toLocaleString("en-GB")} mapped building footprints`;
  $("#dataSummary").textContent =
    `Map snapshot: ${new Date(data.metadata.retrievedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}. ${counts.building.toLocaleString("en-GB")} building footprints; ${counts.road.toLocaleString("en-GB")} road and path features. No NPCs or missions in this version.`;
  // Prepare the first water/boat frame before accepting movement input.
  city.render(position, angle, boat, 0, false);
  await new Promise(requestAnimationFrame);
  $("#startButton").disabled = false;
  $("#atlasButton").disabled = false;
  $("#startText").textContent = "Launch boat";
  $("#loadingStatus").textContent = "Twelve feet of water. Your boat is ready.";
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
