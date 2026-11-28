import "./style.css";
import { World } from "./world.js";
import { CityRenderer } from "./renderer.js";
import { Atlas } from "./atlas.js";
import { unproject } from "./geo.js";

const $ = (selector) => document.querySelector(selector);
const keys = new Set();
let world,
  city,
  atlas,
  position,
  angle = 0,
  playing = false,
  runTouch = false;
let stick = { x: 0, z: 0 },
  stickPointer = null,
  animationId,
  lastTime = performance.now(),
  walkTime = 0,
  lastHud = 0,
  toastTimer;
const gameCanvas = $("#city");
const dialogs = [...document.querySelectorAll("dialog")];
const modalOpen = () => dialogs.some((d) => d.open);
function clearInput() {
  keys.clear();
  stick = { x: 0, z: 0 };
  runTouch = false;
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
  position = [...place.position];
  city.teleport(position);
  closeDialogs();
  start();
  $("#streetName").textContent = world.streetAt(...position);
  atlas.drawMini(position, angle);
  toast(place.name);
}
for (const dialog of dialogs) {
  for (const button of dialog.querySelectorAll("[data-close]"))
    button.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    clearInput();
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
$("#fitMap").addEventListener("click", () => atlas?.fit());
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
const runButton = $("#runButton");
runButton.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  runTouch = true;
  runButton.setPointerCapture(e.pointerId);
});
for (const event of ["pointerup", "pointercancel", "lostpointercapture"])
  runButton.addEventListener(event, () => {
    runTouch = false;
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
  const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;
  let moving = false;
  if (playing && !modalOpen() && !document.hidden) {
    let x =
      (keys.has("d") || keys.has("arrowright") ? 1 : 0) -
      (keys.has("a") || keys.has("arrowleft") ? 1 : 0) +
      stick.x;
    let z =
      (keys.has("s") || keys.has("arrowdown") ? 1 : 0) -
      (keys.has("w") || keys.has("arrowup") ? 1 : 0) +
      stick.z;
    const length = Math.hypot(x, z);
    if (length > 1) {
      x /= length;
      z /= length;
    }
    if (length > 0.08) {
      const speed = keys.has("shift") || runTouch ? 7.5 : 3.4;
      const next = world.move(position, x * speed * dt, z * speed * dt);
      moving =
        Math.hypot(next[0] - position[0], next[1] - position[1]) > 0.0001;
      position = next;
      angle = Math.atan2(x, -z);
      if (moving) walkTime += dt * (speed / 3.4);
    }
  }
  try {
    city.render(position, angle, moving, walkTime, dt);
  } catch (e) {
    fail(e);
    return;
  }
  if (now - lastHud > 150) {
    lastHud = now;
    $("#streetName").textContent = world.streetAt(...position);
    atlas.drawMini(position, angle);
    const [lon, lat] = unproject(position);
    gameCanvas.dataset.position = `${lon.toFixed(7)},${lat.toFixed(7)}`;
  }
  animationId = requestAnimationFrame(tick);
}

async function init() {
  const compressed = typeof DecompressionStream === "function";
  const response = await fetch(
    `${import.meta.env.BASE_URL}data/exeter.geojson${compressed ? ".gz" : ""}`,
  );
  if (!response.ok) throw new Error(`Map request failed: ${response.status}`);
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
  $("#loadingStatus").textContent = "Placing streets, buildings and the river";
  await new Promise(requestAnimationFrame);
  world = new World(data);
  position = [...world.places[0].position];
  $("#loadingStatus").textContent = "Drawing your first view of Exeter";
  await new Promise(requestAnimationFrame);
  city = new CityRenderer(gameCanvas, world);
  city.teleport(position);
  atlas = new Atlas(world, $("#atlasMap"), $("#minimap"));
  world.places.forEach((place, index) => {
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
    small.textContent = place.subtitle;
    button.append(strong, small);
    button.addEventListener("click", () => warp(index));
    $("#placeList").append(button);
  });
  const b = world.bounds,
    counts = data.metadata.counts;
  $("#atlasArea").textContent =
    `${((b[2] - b[0]) / 1000).toFixed(1)} × ${((b[3] - b[1]) / 1000).toFixed(1)} km · ${counts.building.toLocaleString("en-GB")} mapped building footprints`;
  $("#dataSummary").textContent =
    `Map snapshot: ${new Date(data.metadata.retrievedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}. ${counts.building.toLocaleString("en-GB")} building footprints; ${counts.road.toLocaleString("en-GB")} road and path features. No NPCs or missions in v0.1.`;
  $("#startButton").disabled = false;
  $("#atlasButton").disabled = false;
  $("#startText").textContent = "Walk the city";
  $("#loadingStatus").textContent = "Real geography. Ready to explore.";
  $("#app").dataset.ready = "true";
  lastTime = performance.now();
  animationId = requestAnimationFrame(tick);
  if (import.meta.env.DEV)
    window.__exeter = {
      world,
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
