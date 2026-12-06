import "./game.css";
import { World } from "../world.js";
import { mergeRoadTags } from "../lanes.js";
import { buildPlatforms, stationStops } from "../platforms.js";
import { applyBuildingTags } from "../buildings.js";
import { attachPlaces } from "../details.js";
import { applyElevation, surfaceHeight } from "../elevation.js";
import { loadTerrain } from "../terrain.js";
import { project } from "../geo.js";
import { CityView } from "./view.js";
import { Network, canDrive, canBus, canWalk } from "./network.js";
import { Traffic, Vehicle } from "./vehicles.js";
import { vehicleContact, resolveContact, refreshSpeed } from "./driving.js";
import { Pedestrians } from "./peds.js";
import { Railway, STATIONS } from "./trains.js";
import { Player } from "./player.js";
import { advanceClock, clockLabel, headingTowards } from "./daylight.js";
import { Police } from "./police.js";
import { Equipment,loadOwned,STOCK } from "./equipment.js";
import { MeleeState,MELEE } from "./melee.js";
import { CombatAudio } from "./combatAudio.js";
import { MapImage, drawMinimap, drawRoute } from "./hud.js";
import { missionRoute, cameraHeight } from "./navigation.js";
import { Missions } from "./missions.js";
import { createContacts } from "./contacts.js";
import { CityMap } from "./citymap.js";
import { Effects } from "./effects.js";
import { Junctions } from "./junctions.js";
import { SignalView } from "./signals.js";

const $ = (s) => document.querySelector(s);
const BASE = import.meta.env.BASE_URL;
// Cover layout is present at first paint. Only reveal the text fallback
// after a real image failure, never while the artwork is downloading.
const cover = $("#menuCover");
function coverFailed() {
  cover.hidden = true;
  $("#menuFallback").hidden = false;
  $("#title").classList.remove("has-cover");
}
cover.addEventListener("error", coverFailed, { once: true });
if (cover.complete && !cover.naturalWidth) coverFailed();
const status = (t) => ($("#loadingStatus").textContent = t);

class Events {
  constructor() {
    this.handlers = new Map();
  }
  on(name, fn) {
    if (!this.handlers.has(name)) this.handlers.set(name, []);
    this.handlers.get(name).push(fn);
  }
  emit(name, data) {
    for (const fn of this.handlers.get(name) || []) fn(data);
  }
}

async function gunzipJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const bytes = await res.arrayBuffer();
  const head = new Uint8Array(bytes, 0, 2);
  if (head[0] === 0x1f && head[1] === 0x8b)
    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
  return JSON.parse(new TextDecoder().decode(bytes));
}
const json = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
};

const keys = new Set();
const pressed = new Set();
addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLInputElement) return;
  if (!keys.has(e.code)) pressed.add(e.code);
  keys.add(e.code);
  if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab"].includes(e.code)) e.preventDefault();
});
addEventListener("keyup", (e) => keys.delete(e.code));
addEventListener("blur", () => keys.clear());
const down = (...codes) => codes.some((c) => keys.has(c));
const hit = (...codes) => codes.some((c) => pressed.has(c));

// Touch controls: a stick on the left, buttons on the right.
const touch = { x: 0, z: 0, active: false };
const isTouch = matchMedia("(pointer: coarse)").matches;
document.documentElement.classList.toggle("touch", isTouch);
function setupTouch() {
  const stick = $("#stick"),
    knob = $("#stickKnob");
  if (!stick) return;
  let id = null,
    cx = 0,
    cy = 0;
  stick.addEventListener("pointerdown", (e) => {
    id = e.pointerId;
    const r = stick.getBoundingClientRect();
    cx = r.left + r.width / 2;
    cy = r.top + r.height / 2;
    stick.setPointerCapture(id);
    touch.active = true;
  });
  stick.addEventListener("pointermove", (e) => {
    if (e.pointerId !== id) return;
    const dx = e.clientX - cx,
      dy = e.clientY - cy,
      l = Math.min(50, Math.hypot(dx, dy)) / (Math.hypot(dx, dy) || 1);
    touch.x = (dx * l) / 50;
    touch.z = (dy * l) / 50;
    knob.style.transform = `translate(${dx * l}px, ${dy * l}px)`;
  });
  const end = () => {
    id = null;
    touch.x = touch.z = 0;
    touch.active = false;
    knob.style.transform = "";
  };
  stick.addEventListener("pointerup", end);
  stick.addEventListener("pointercancel", end);
  for (const b of document.querySelectorAll("[data-key]")) {
    b.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      pressed.add(b.dataset.key);
      keys.add(b.dataset.key);
    });
    const up = () => keys.delete(b.dataset.key);
    b.addEventListener("pointerup", up);
    b.addEventListener("pointerleave", up);
    b.addEventListener("pointercancel", up);
  }
}

const game = { events: new Events(), vehicles: [], hour: 9, cash: Number(localStorage.getItem("exeter-cash") || 0), paused: true };
window.exeterGame = game;
// Test hook: drive frames manually when the page is in the background.
game.frame = (ms = 16) => {
  last -= ms;
  loop(performance.now(), true);
};

function message(text, seconds = 3) {
  const el = $("#message");
  el.textContent = text;
  el.hidden = false;
  clearTimeout(message.timer);
  message.timer = setTimeout(() => (el.hidden = true), seconds * 1000);
}
function addCash(n, why) {
  game.cash = Math.max(0, game.cash + n);
  localStorage.setItem("exeter-cash", String(game.cash));
  if (why) {
    const el = document.createElement("div");
    el.className = "cash-pop";
    el.textContent = `${n >= 0 ? "+" : "−"}£${Math.abs(n)} ${why}`;
    $("#pops").append(el);
    setTimeout(() => el.remove(), 1800);
  }
}

game.addCash = addCash;

async function init() {
  status("Reading the city map…");
  const [data, landmarks, places, buildingTags, roadTags, elevation, terrain, junctionData, restrictionData, walls, platformData] = await Promise.all([
    gunzipJson(`${BASE}data/exeter.geojson.gz`),
    json(`${BASE}data/landmarks.geojson`),
    json(`${BASE}data/places.geojson`),
    json(`${BASE}data/building-tags.json`),
    json(`${BASE}data/road-tags.json`),
    json(`${BASE}data/elevation.json`),
    loadTerrain(`${BASE}data/terrain.bin.gz`),
    json(`${BASE}data/junctions.json`),
    json(`${BASE}data/restrictions.json`),
    json(`${BASE}data/walls.geojson`),
    json(`${BASE}data/platforms.geojson`),
  ]);
  // Retaining walls are fetched apart from the base map.
  data.features.push(...walls.features);
  status("Surveying the hills…");
  await new Promise((r) => setTimeout(r, 0));
  const world = new World(data);
  applyBuildingTags(world, buildingTags);
  mergeRoadTags(world, roadTags.features);
  game.busRoutes = roadTags.busRoutes || [];
  attachPlaces(world, places);
  applyElevation(world, terrain, elevation);
  // Platforms stand on the track levels; trains stop at their middles.
  const stops = stationStops(platformData, buildPlatforms(world, platformData));
  if (stops.length) STATIONS.splice(0, STATIONS.length, ...stops);
  game.stations = STATIONS;
  game.world = world;
  status("Laying out the roads…");
  await new Promise((r) => setTimeout(r, 0));
  const roads = world.roads;
  // Traffic graph: every street a car or bus may use; bus-only streets are
  // marked on their edges, and mapped turn restrictions apply at junctions.
  game.drive = new Network(roads.filter((f) => canBus(f.tags)), { buses: true });
  game.drive.addRestrictions(restrictionData.restrictions, project);
  game.chaseNet = new Network(roads.filter((f) => canDrive(f.tags)), { oneways: false });
  game.walk = new Network(roads.filter((f) => canWalk(f.tags)), { oneways: false });
  game.rail = new Network(
    world.features.filter(
      (f) => f.kind === "rail" && !["siding", "yard", "spur"].includes(f.tags.service) && !/Freight|Depot|Waggoners/.test(f.tags.name || ""),
    ),
    { oneways: false },
  );
  game.junctions = new Junctions(game, junctionData);
  world.junctionStops = game.junctions.stops;
  status("Building Exeter…");
  await new Promise((r) => setTimeout(r, 0));
  game.view = new CityView($("#city"), world, landmarks);
  game.map = new MapImage(world);
  game.traffic = new Traffic(game, game.drive);
  game.peds = new Pedestrians(game, game.walk);
  game.railway = new Railway(game, game.rail);
  game.police = new Police(game, game.chaseNet);
  game.effects = new Effects(game);
  game.signals = new SignalView(game);
  game.home = world.places[0].position;
  game.player = new Player(game, ...game.home);
  game.missions = new Missions(game);
  game.missions.contacts = createContacts(game);
  game.missions.selected = game.missions.contacts[0] || null;
  game.player.melee=new MeleeState(loadOwned(localStorage));
  game.equipment=new Equipment(game,localStorage);game.combatAudio=new CombatAudio();
  game.cityMap = new CityMap(game,$("#fullMap"),currentRoute,selectContact);
  // A car waiting outside the college.
  const parked = game.drive.closest(game.home[0], game.home[1], 60, (e) => !e.busOnly);
  if (parked) {
    const p = game.drive.at(parked.edge, parked.s);
    const car = new Vehicle(game, "hatch", 0xd8a02a);
    const off = parked.edge.width / 2 - 0.9;
    car.place(p.x - p.dz * off, p.z + p.dx * off, Math.atan2(p.dx, -p.dz));
    car.driver = null;
    game.vehicles.push(car);
    // Start on the pavement beside it, facing the waiting car.
    const dx = game.home[0] - car.x,
      dz = game.home[1] - car.z,
      l = Math.hypot(dx, dz) || 1;
    game.player.x = car.x + (dx / l) * 3;
    game.player.z = car.z + (dz / l) * 3;
    game.player.y = surfaceHeight(world,game.player.x,game.player.z,car.y);
    game.player.heading = headingTowards(game.player.x,game.player.z,car.x,car.z);
    game.player.mesh.position.set(game.player.x,game.player.y,game.player.z);
    game.player.mesh.rotation.y = -game.player.heading;
  }
  game.view.setTime(game.hour,null);
  game.view.snap(game.player.position);
  setupEvents();
  setupTouch();
  addEventListener("resize", () => game.view.resize());
  $("#startButton").disabled = false;
  $("#startButton").textContent = "Play";
  status(
    `${world.surveyedBuildings.toLocaleString()} buildings at LIDAR-measured heights · terrain ${terrain.min.toFixed(0)}–${terrain.max.toFixed(0)} m above sea level`,
  );
  requestAnimationFrame(loop);
}

function setupEvents() {
  const ev = game.events;
  ev.on("meleeHit",({target})=>game.police.crime(target.onFoot&&target.driver==="police"?1.2:.65));
  ev.on("npcMeleeHit",()=>{game.effects.shake=Math.max(game.effects.shake,.12);game.combatAudio.play("fists",true);});
  ev.on("meleeSwing",({weapon,hit})=>game.combatAudio.play(weapon,hit));
  ev.on("weaponPickup",({id})=>{message("Picked up "+MELEE.find(w=>w.id===id).name,2);game.combatAudio.play("pickup");});
  ev.on("pedKilled", () => {
    addCash(10, "");
    game.police.crime(0.7);
  });
  ev.on("carjack", ({ vehicle }) => {
    const route = vehicle.route ? `: route ${vehicle.route.ref}${vehicle.route.to ? ` to ${vehicle.route.to}` : ""}` : "";
    message(`Stole ${/^([aeiou]|SUV)/i.test(vehicle.spec.name) ? "an" : "a"} ${vehicle.spec.name}${route}`, 3);
    game.police.crime(vehicle.type === "police" ? 2 : 0.25);
  });
  ev.on("explode", ({ vehicle }) => {
    game.effects.explosion(vehicle.x, vehicle.y, vehicle.z);
    if (vehicle !== game.player.vehicle) addCash(50, "wreck");
    game.police.crime(vehicle.type === "police" ? 1.5 : 0.6);
    for (const p of [...game.peds.near(vehicle.x, vehicle.z, 6)]) game.peds.kill(p);
    for (const v of game.vehicles) if (v !== vehicle && Math.hypot(v.x - vehicle.x, v.z - vehicle.z) < 6) v.damage(40);
    const pl = game.player;
    if (!pl.vehicle && Math.hypot(pl.x - vehicle.x, pl.z - vehicle.z) < 6) pl.hurt(70);
  });
  ev.on("splash", ({ vehicle }) => {
    game.effects.splash(vehicle.x, vehicle.y, vehicle.z);
    if (vehicle === game.player.vehicle) message("Into the Exe!", 2);
  });
  ev.on("crash", ({ vehicle, impact }) => {
    if (vehicle === game.player.vehicle && impact > 10) game.effects.shake = Math.min(1, impact / 25);
  });
  ev.on("trainStop", ({ station }) => {
    const [px, , pz] = game.player.position;
    if (Math.hypot(px - station.at[0], pz - station.at[1]) < 150) message(`Train calling at ${station.name}`, 2.5);
  });
  $("#startButton").addEventListener("click", () => {
    game.combatAudio.unlock();
    $("#title").hidden = true;
    game.paused = false;
    $("#city").focus();
    message(isTouch ? "Follow the yellow route to a contact. Tap TALK when nearby." : "Follow the yellow route to a contact. Press E when nearby.", 4);
  });
  $("#closeMap").addEventListener("click", toggleMap);
  $("#mapPlus").addEventListener("click",()=>game.cityMap.zoom(1.5));
  $("#mapMinus").addEventListener("click",()=>game.cityMap.zoom(1/1.5));
  $("#mapMe").addEventListener("click",()=>game.cityMap.centerPlayer());
  $("#mapReset").addEventListener("click",()=>game.cityMap.open());
  $("#briefAccept").addEventListener("click",()=>{game.missions.accept();closeBrief();});
  $("#shopClose").addEventListener("click",closeShop);
  $("#soundToggle").addEventListener("click",()=>{game.combatAudio.muted=!game.combatAudio.muted;$("#soundToggle").textContent=game.combatAudio.muted?"Sound off":"Sound on";game.combatAudio.unlock();});
  $("#briefDecline").addEventListener("click",()=>{game.missions.decline();closeBrief();});
  addEventListener("resize",()=>{if(!$("#mapOverlay").hidden)game.cityMap.draw();});
  // Tap the pause screen to carry on.
  $("#pause").addEventListener("pointerdown", () => pressed.add("Escape"));
}

function syncPause(){
  game.paused=["title","mapOverlay","pause","briefing","shop","bigText"].some(id=>!$("#"+id).hidden);
}
function portrait(c){return BASE+"portraits/"+c.portrait+".svg";}
function selectContact(c){
  if(game.missions.select(c)){refreshMapContacts();game.cityMap.draw();}
}
function refreshMapContacts(){
  const m=game.missions,box=$("#mapContacts");box.replaceChildren();
  for(const c of m.contacts){
    const b=document.createElement("button"),img=document.createElement("img"),label=document.createElement("span"),area=document.createElement("small");
    img.src=portrait(c);img.alt="";label.textContent=c.name;area.textContent=c.meet;label.append(area);b.append(img,label);
    b.disabled=m.active;b.setAttribute("aria-pressed",String(m.selected===c));b.addEventListener("click",()=>selectContact(c));box.append(b);
  }
  $("#mapSelection").textContent=m.active?(m.target?"Job active: follow the yellow route.":"Job active: lose the police."):m.selected?"Route to "+m.selected.name+" selected. Meet on foot.":"Select a contact to set your route.";
}
function toggleMap(){
  if(!$("#title").hidden||!$("#briefing").hidden||!$("#shop").hidden||!$("#bigText").hidden)return;
  const el=$("#mapOverlay");el.hidden=!el.hidden;syncPause();
  if(!el.hidden){refreshMapContacts();game.cityMap.open();}
  else $("#city").focus();
}
function openShop(){
  const box=$("#shopStock");box.replaceChildren();$("#shopCash").textContent="Cash £"+game.cash.toLocaleString();
  for(const s of STOCK){
    const weapon=MELEE.find(w=>w.id===s.id),button=document.createElement("button");
    const owned=game.player.melee.owned.has(s.id);
    button.textContent=weapon.name+" · "+(owned?"Owned":"£"+s.price);
    button.disabled=owned||game.cash<s.price;
    button.addEventListener("click",()=>{if(game.equipment.buy(s.id)){game.combatAudio.play("pickup");openShop();}});
    box.append(button);
  }
  $("#shop").hidden=false;syncPause();keys.clear();$("#shopClose").focus();
}
function closeShop(){$("#shop").hidden=true;syncPause();keys.clear();$("#city").focus();}
function openBrief(){
  const job=game.missions.brief();
  if(!job){message("No job available here right now.",2);return;}
  $("#briefPortrait").src=portrait(job.contact);$("#briefPortrait").alt=job.contact.name;
  $("#briefName").textContent=job.contact.name;$("#briefJob").textContent=job.title;
  $("#briefLine").textContent=job.line;
  $("#briefTerms").textContent="Reward: £"+job.reward+" · "+Math.floor(job.time/60)+":"+String(job.time%60).padStart(2,"0")+" · "+(job.contact.vehicle?"Car required":"Any transport")+" · "+job.stages.length+" stages";
   $("#briefStages").replaceChildren(...job.stages.map((s,i)=>{const li=document.createElement("li");li.textContent=s.label+(s.place?" — "+s.place.name:"");return li;}));
  $("#briefing").hidden=false;syncPause();keys.clear();$("#briefAccept").focus();
}
function closeBrief(){$("#briefing").hidden=true;syncPause();keys.clear();$("#city").focus();}

// Cache the route between recalculations; replan when entering/exiting a
// vehicle, a job changes, or the player moves away from the previous origin.
let routeCache = null;
function currentRoute(force = false) {
  const target = game.missions.navigationTarget;
  if (!target) { routeCache = null; return []; }
  const position = game.player.position, vehicle = game.player.vehicle;
  const now = performance.now();
  const moved = routeCache && Math.hypot(position[0]-routeCache.position[0],position[2]-routeCache.position[2]);
  if (force || !routeCache || routeCache.target !== target || routeCache.vehicle !== vehicle ||
      (moved > 3 && now-routeCache.now > 400)) {
    const targetY = game.missions.navigationY ?? null;
    const points = missionRoute(vehicle ? game.drive : game.walk, position, target, {
      bus: vehicle?.type === "bus" || vehicle?.type === "decker", targetY
    });
    routeCache = { target, vehicle, position, now, points };
  }
  const points = routeCache.points;
  return points.length ? [[position[0],position[2]],...points.slice(1)] : [];
}
const DISTRICTS = () => game.world.places;
let last = performance.now(),
  hudTimer = 0,
  street = "",
  area = "";
function loop(now, manual = false) {
  // Never negative: manual test frames and rAF timestamps can interleave.
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
  last = now;
  if (hit("KeyM")) toggleMap();
  if (hit("Escape", "KeyP") && $("#title").hidden) {
    if(!$("#shop").hidden)closeShop();
    else if(!$("#briefing").hidden){game.missions.decline();closeBrief();}
    else if(!$("#mapOverlay").hidden)toggleMap();
    else if($("#bigText").hidden){$("#pause").hidden=!$("#pause").hidden;syncPause();}
  }
  if (!game.paused) step(dt);
  pressed.clear();
  const pos = game.player.position;
  const v = game.player.vehicle;
  const speed = v ? Math.abs(v.speed) : 0;
  const lead = v ? [v.vx * 0.45, v.vz * 0.45] : [0, 0];
  const shake = game.effects.shake;
  game.effects.shake = Math.max(0, shake - dt * 2);
  game.view.setTime(game.hour,v);
  game.view.render(
    [pos[0] + (Math.random() - 0.5) * shake * 2, pos[1], pos[2] + (Math.random() - 0.5) * shake * 2],
    dt,
    { height: cameraHeight(Boolean(v), speed), lead },
  );
  hudTimer -= dt;
  if (hudTimer <= 0) {
    hudTimer = 0.25;
    updateHud();
  }
  const mm = $("#minimap");
  drawMinimap(mm.getContext("2d"), game.map, pos, mm.width, {
    target: game.missions.navigationTarget,
    contactTarget: !game.missions.active,
    contacts: game.missions.contacts,
    route: currentRoute(),
    heading: v ? v.heading : game.player.heading,
    trains: game.railway.trains,
    police: [...game.police.cars,...game.police.officers],equipment:game.equipment.markers,
  });
  if (!manual) requestAnimationFrame(loop);
}

function step(dt) {
  game.hour = advanceClock(game.hour,dt);
  const player = game.player;
  if(hit("KeyE") && game.missions.nearby){openBrief();return;}
  if(hit("KeyE") && game.equipment.nearby){openShop();return;}
  if (hit("KeyF", "Enter") && !player.access) {
    if (player.vehicle) {if(!player.exit())message("Stop the car and leave room at the door",1.5);}
    else if (!player.enterNearest()) message("No stopped car with a clear door nearby", 1.2);
  }
  const steer = (down("KeyD", "ArrowRight") ? 1 : 0) - (down("KeyA", "ArrowLeft") ? 1 : 0);
  const throttle = (down("KeyW", "ArrowUp") ? 1 : 0) - (down("KeyS", "ArrowDown") ? 1 : 0);
  let input;
  if (player.vehicle) {
    input = touch.active
      ? { steer: Math.max(-1, Math.min(1, touch.x * 1.4)), throttle: -touch.z > 0.25 ? 1 : -touch.z < -0.35 ? -1 : 0, handbrake: down("Space") }
      : { steer, throttle, handbrake: down("Space") };
  } else {
    input = touch.active
      ? { x: touch.x, z: touch.z, run: Math.hypot(touch.x, touch.z) > 0.8 }
      : { turn: steer, move: throttle, run: down("ShiftLeft", "ShiftRight") };
  }
  if(!player.vehicle){input.attack=down("Space")||hit("Space");input.weaponCycle=hit("KeyX")?1:hit("KeyZ")?-1:0;}
  game.junctions.update(dt);
  game.signals.update();
  const before = player.vehicle ? [player.vehicle.x, player.vehicle.z] : null;
  player.update(input, dt);
  // Only while still driving: getting out this frame leaves no vehicle.
  if (before && player.vehicle) redLight(before, player.vehicle);
  const focus = [player.position[0], player.position[2]];
  game.traffic.update(dt, focus);
  game.peds.update(dt, focus);
  game.railway.update(dt);
  game.police.update(dt);
  // Unattended cars coast to a stop.
  for (const v of game.vehicles)
    if (!v.interaction && !v.driver && (Math.abs(v.vx) + Math.abs(v.vz) > 0.05 || v.sinking)) v.drive({ throttle: 0, steer: 0, handbrake: true }, dt);
  collisions(dt);
  player.resolveCars();
  game.missions.update(dt);
  game.equipment.update();
  game.effects.update(dt);
  if (player.health <= 0) respawn("WASTED", -Math.min(game.cash, 200));
}

// Driving through a red light in view of the police is a (small) crime.
function redLight([x0, z0], v) {
  for (const stop of game.junctions.stops) {
    if (stop.kind !== "signal" || Math.abs(stop.x - v.x) > 30 || Math.abs(stop.z - v.z) > 30) continue;
    const a = (x0 - stop.x) * stop.dx + (z0 - stop.z) * stop.dz,
      b = (v.x - stop.x) * stop.dx + (v.z - stop.z) * stop.dz,
      side = Math.abs((v.x - stop.x) * stop.dz - (v.z - stop.z) * stop.dx);
    if (a < 0 && b >= 0 && side < stop.width / 2 + 1.5 && game.junctions.light(stop) === "red") {
      const seen = game.police.cars.some(c=>c.driver==="police"&&!c.wrecked&&Math.abs(c.y-v.y)<2&&Math.hypot(c.x-v.x,c.z-v.z)<60&&!game.police.blocked(c,v));
      message(seen ? "Ran a red light — in front of the police!" : "Ran a red light", 1.5);
      if (seen) game.police.crime(1);
    }
  }
}

// Vehicle-vehicle, vehicle-pedestrian and train collisions.
function collisions(dt) {
  const player = game.player;
  const vehicles=game.vehicles;
  const active=v=>v.driver==="player"||v.driver==="police"||v.stunned>0||(!v.driver&&Math.hypot(v.vx,v.vz)>.05);
  const physical=vehicles.filter(active),changed=new Set();
  // Each pair receives at most one damage event per tick. Two solver passes
  // help clear overlaps without repeating the same impact damage.
  for(let pass=0;pass<2;pass++)for(let i=0;i<vehicles.length;i++)for(let j=i+1;j<vehicles.length;j++){
    const a=vehicles[i],b=vehicles[j];
    if(!active(a)&&!active(b))continue;
    if(Math.abs(a.y-b.y)>1.8||Math.abs(a.x-b.x)>14||Math.abs(a.z-b.z)>14)continue;
    const c=vehicleContact(a,b);if(!c)continue;
    const impact=resolveContact(a,b,c);changed.add(a);changed.add(b);
    if(impact>1.2){
      for(const v of [a,b])if(v.driver==="ai"&&!v.interaction)v.stunned=Math.max(v.stunned,Math.min(2,impact*.12+.25));
    }
    if(pass===0&&impact>5){
      a.damage(impact*1.3);b.damage(impact*1.3);
      if(a.driver==="player"||b.driver==="player"){
        game.events.emit("crash",{vehicle:player.vehicle,impact});
        if(a.type==="police"||b.type==="police")game.police.crime(.4);
      }
    }
  }
  for(const v of changed){refreshSpeed(v);if(!v.sinking)v.y=surfaceHeight(game.world,v.x,v.z,v.y);v.sync(dt);}
  // Running people over.
  for (const v of physical) {
    if (Math.hypot(v.vx,v.vz) < 3) continue;
    for (const p of [...game.peds.near(v.x, v.z, 6)]) {
      if (Math.abs(v.y - p.y) < 1.8 && v.circles().some(([cx, cz]) => Math.hypot(p.x - cx, p.z - cz) < v.radius + 0.35)) {
        if (v.driver === "player") game.peds.kill(p, v.vx, v.vz);
        else p.panic = 2;
      }
    }
  }
  // Trains do not stop for anything.
  const rail = game.railway;
  for (const v of game.vehicles) {
    if (v.wrecked) continue;
    const h = rail.hit(v.x, v.z, v.radius + 0.4, v.y);
    if (h) {
      const sx = -h.fz,
        sz = h.fx,
        side = Math.sign(h.side) || 1;
      v.x += sx * side * 1.5;
      v.z += sz * side * 1.5;
      v.vx = sx * side * 8 + h.fx * 6;
      v.vz = sz * side * 8 + h.fz * 6;
      v.damage(1000);
    }
  }
  if (!player.vehicle && rail.hit(player.x, player.z, 0.4, player.y)) player.hurt(1000);
  for (const p of [...game.peds.list]) if (rail.hit(p.x, p.z, 0.4)) game.peds.kill(p);
  // Arrest requires sustained contact on the same level with a stopped suspect.
  if(game.police.stars>0&&game.police.arrest>=2&&!game.paused)
    respawn("BUSTED",-Math.min(game.cash,500));
}

function respawn(word, penalty) {
  const el = $("#bigText");
  el.textContent = word;
  el.hidden = false;
  game.paused = true;
  setTimeout(() => {
    el.hidden = true;
    const player = game.player;
    player.forceExit();
    player.vehicle = null;
    player.mesh.visible = true;
    player.health = 100;
    player.x = game.home[0];
    player.z = game.home[1];
    player.y = game.world.terrain.heightAt(player.x, player.z);
    addCash(penalty, word === "BUSTED" ? "fine" : "hospital");
    game.police.clear();
    game.missions.fail("");
    player.mesh.position.set(player.x,player.y,player.z);
    game.view.snap(player.position);
    game.paused = false;
  }, 2200);
}

function updateHud() {
  const player = game.player,
    [x, y, z] = player.position,
    v = player.vehicle;
  street = game.world.streetAt(x, z);
  let best = Infinity;
  for (const p of DISTRICTS()) {
    const d = Math.hypot(p.position[0] - x, p.position[1] - z);
    if (d < best) {
      best = d;
      area = p.name;
    }
  }
  $("#street").textContent = street;
  $("#area").textContent = area;
  $("#elevation").textContent = `${y.toFixed(0)} m above sea level`;
  $("#clock").textContent = clockLabel(game.hour);
  $("#cash").textContent = `£${game.cash.toLocaleString()}`;
  $("#stars").textContent = "★".repeat(game.police.stars) + "☆".repeat(4 - game.police.stars);
  const police=game.police,wanted=$("#wantedState");
  wanted.hidden=police.stars===0;
  wanted.textContent=police.arrest>0?"ARREST "+Math.ceil(police.arrest/2*100)+"%":
    police.visible?"PURSUIT":police.lost>10?"LOSING POLICE":"SEARCHING";
  wanted.classList.toggle("arrest",police.arrest>0);
  $("#health").style.width = `${player.health}%`;
  $("#weaponHud").hidden=!!v;
  $("#weaponHud").textContent=player.melee.weapon.name.toUpperCase();
  $("#attackTouch").textContent=v?"BRAKE":"ATTACK";
  $("#weaponTouch").hidden=!!v;
  $("#speed").textContent = v ? `${Math.round(Math.abs(v.speed) * 2.237)}` : "—";
  $("#vehicleHealth").style.width = v ? `${Math.max(0, (v.health / v.maxHealth) * 100)}%` : "0%";
  $("#speedo").classList.toggle("on-foot", !v);
  const m = game.missions;
  const objective=m.text || (m.selected&&!m.active?"Meet "+m.selected.name+" · "+m.selected.meet:"");
  $("#mission").hidden = !objective;
  $("#missionText").textContent = objective;
  $("#missionProgress").textContent=m.active?"STAGE "+m.progress:"";
  $("#missionProgress").hidden=!m.active;
  $("#missionTimer").textContent = m.timeLeft > 0 ? `${Math.floor(m.timeLeft / 60)}:${String(Math.floor(m.timeLeft % 60)).padStart(2, "0")}` : "";
  const prompt = !v && !player.access && Boolean(player.nearestAccess());
  const contact=m.nearby;
  const shop=game.equipment.nearby;
  $("#contactPrompt").hidden=!contact&&!shop;
  $("#contactPrompt").textContent=contact?(isTouch?"Tap TALK to meet ":"Press E to meet ")+contact.name:shop?(isTouch?"Tap SHOP":"Press E to browse equipment"):"";
  $("#talkTouch").hidden=!contact&&!shop;$("#talkTouch").textContent=contact?"TALK":"SHOP";
  $("#prompt").hidden = !prompt || Boolean(contact);
}

init().catch((error) => {
  console.error(error);
  status(`Could not load Exeter: ${error.message}`);
});
export { game, project };
