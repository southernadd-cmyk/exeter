import "./game.css";
import { World } from "../world.js";
import { mergeRoadTags } from "../lanes.js";
import { buildPlatforms, stationStops } from "../platforms.js";
import { applyBuildingTags } from "../buildings.js";
import {annotateArchitecture} from "../architecture.js";
import {annotateRetail} from "../retail.js";
import { attachPlaces } from "../details.js";
import { applyElevation, surfaceHeight } from "../elevation.js";
import { loadTerrain } from "../terrain.js";
import { project } from "../geo.js";
import { CityView } from "./view.js";
import { Network, canDrive, canBus, canWalk } from "./network.js";
import { Traffic, Vehicle } from "./vehicles.js";
import { refreshSpeed } from "./driving.js";
import {solveVehicles,impactDamage} from "./collisionSolver.js";
import { Pedestrians } from "./peds.js";
import { Railway, STATIONS } from "./trains.js";
import { Player } from "./player.js";
import { advanceClock, clockLabel, headingTowards } from "./daylight.js";
import { Police } from "./police.js";
import { Equipment,loadOwned,STOCK } from "./equipment.js";
import { MeleeState,MELEE } from "./melee.js";
import { CityAudio } from "./cityAudio.js";
import { MapImage, drawMinimap, drawRoute } from "./hud.js";
import { missionRoute } from "./navigation.js";
import { Missions } from "./missions.js";
import { createContacts } from "./contacts.js";
import { CityMap } from "./citymap.js";
import { Effects } from "./effects.js";
import { Junctions } from "./junctions.js";
import { SignalView } from "./signals.js";
import { FrameClock,InputBuffer,FIXED_DT } from "./frameClock.js";
import { RenderInterpolation } from "./renderInterpolation.js";
import {AdaptiveQuality,stickVector,renderBounds} from "./performance.js";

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

const inputBuffer=new InputBuffer();
const keys=inputBuffer.held,pressed=inputBuffer.pressed;
const clock=new FrameClock(),interpolation=new RenderInterpolation();
addEventListener("keydown", (e) => {
  if(e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement||e.target instanceof HTMLSelectElement)return;
  if(e.target instanceof HTMLButtonElement&&["Space","Enter"].includes(e.code))return;
  inputBuffer.press(e.code);
  if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)&&!game.paused) e.preventDefault();
});
addEventListener("keyup", (e) => inputBuffer.release(e.code));
addEventListener("blur", resetInput);
document.addEventListener("visibilitychange",()=>{resetInput();clock.reset();interpolation.reset();last=null;game.combatAudio?.enable(!game.paused&&!document.hidden);});
const down = (...codes) => codes.some((c) => keys.has(c));
const hit = (...codes) => codes.some((c) => pressed.has(c));

// Touch controls: a stick on the left, buttons on the right.
const touch = { x: 0, z: 0, active: false };
function resetInput(){inputBuffer.clear();touch.x=touch.z=0;touch.active=false;const knob=$("#stickKnob");if(knob)knob.style.transform="";}
const isTouch=matchMedia("(any-pointer: coarse)").matches;
const quality=new AdaptiveQuality(isTouch,localStorage.getItem("exeter-quality")||"auto");
document.documentElement.classList.toggle("touch", isTouch);
function setupTouch() {
  const stick = $("#stick"),
    knob = $("#stickKnob");
  if (!stick) return;
  let id = null,
    cx = 0,
    cy = 0,radius=50;
  const updateStick=e=>{const q=stickVector(e.clientX-cx,e.clientY-cy,radius);touch.x=q.x;touch.z=q.z;knob.style.transform=`translate(${q.dx}px, ${q.dy}px)`;};
  stick.addEventListener("pointerdown", (e) => {
    if(id!==null&&touch.active)return;
    id = e.pointerId;
    const r = stick.getBoundingClientRect();
    cx = r.left + r.width / 2;
    cy = r.top + r.height / 2;
    radius=Math.max(16,(Math.min(r.width,r.height)-knob.offsetWidth)/2-5);
    stick.setPointerCapture(id);
    touch.active = true;
    updateStick(e);
  });
  stick.addEventListener("pointermove", (e) => {
    if (e.pointerId !== id||!touch.active) return;
    updateStick(e);
  });
  const end = (e) => {
    if(e.pointerId!==id)return;
    id = null;
    touch.x = touch.z = 0;
    touch.active = false;
    knob.style.transform = "";
  };
  stick.addEventListener("pointerup", end);
  stick.addEventListener("pointercancel", end);
  stick.addEventListener("lostpointercapture",end);
  for (const b of document.querySelectorAll("[data-key]")) {
    let pointer=null;
    b.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if(pointer!==null&&keys.has(b.dataset.key))return;
      pointer=e.pointerId;b.setPointerCapture(pointer);inputBuffer.press(b.dataset.key);
    });
    const up = e=>{if(e.pointerId!==pointer)return;pointer=null;inputBuffer.release(b.dataset.key);};
    b.addEventListener("pointerup", up);
    b.addEventListener("pointercancel", up);
    b.addEventListener("lostpointercapture",up);
  }
}

const game = { events: new Events(), vehicles: [], hour: 9, cash: Number(localStorage.getItem("exeter-cash") || 0), paused: true };
window.exeterGame = game;
game.engine={fixedHz:1/FIXED_DT,ticks:0,droppedSeconds:0,steps:0,alpha:0};
// Test hook: drive frames manually when the page is in the background.
game.frame = (ms = 16) => {
  loop(performance.now(), true, Math.max(0,ms)/1000);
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
  const [data, landmarks, places, buildingTags, roadTags, elevation, terrain, junctionData, restrictionData, walls, platformData,retailData] = await Promise.all([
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
    json(`${BASE}data/retail.geojson`),
  ]);
  // Retaining walls are fetched apart from the base map.
  data.features.push(...walls.features);
  status("Surveying the hills…");
  await new Promise((r) => setTimeout(r, 0));
  const world = new World(data);
  applyBuildingTags(world, buildingTags);
  mergeRoadTags(world, roadTags.features);
  game.busRoutes = roadTags.busRoutes || [];
  attachPlaces(world, places);world.architectureCount=annotateArchitecture(world);annotateRetail(world,retailData);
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
  game.view = new CityView($("#city"), world, landmarks);game.view.setQuality(quality.settings);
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
  game.equipment=new Equipment(game,localStorage);game.combatAudio=new CityAudio();game.combatAudio.muted=localStorage.getItem("exeter-sound")==="off";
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
    // Start on the pavement beside the waiting car.
    const dx = game.home[0] - car.x,
      dz = game.home[1] - car.z,
      l = Math.hypot(dx, dz) || 1;
    game.player.x = car.x + (dx / l) * 3;
    game.player.z = car.z + (dz / l) * 3;
    game.player.y = surfaceHeight(world,game.player.x,game.player.z,car.y);
  }
  // North-up overhead camera: positive X is screen right, irrespective of the parked car.
  game.player.heading = Math.PI / 2;
  game.player.mesh.position.set(game.player.x,game.player.y,game.player.z);
  game.player.mesh.rotation.y = -game.player.heading;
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
  const sound=(kind,source,strength=1)=>{const [x,y,z]=game.player.position;game.combatAudio.effect(kind,source,{x,y,z},strength);};
  ev.on("horn",({vehicle})=>sound("horn",vehicle));
  ev.on("door",({vehicle})=>sound("door",vehicle));
  ev.on("meleeHit",({target,weapon})=>{game.police.crime(target.onFoot&&target.driver==="police"?1.2:.65);game.effects.shake=Math.max(game.effects.shake,weapon==="fists"?.12:.25);});
  ev.on("npcMeleeHit",({weapon})=>{game.effects.shake=Math.max(game.effects.shake,.18);game.combatAudio.play(weapon||"fists",true);});
  ev.on("meleeSwing",({weapon,hit})=>game.combatAudio.play(weapon,hit));
  ev.on("weaponPickup",({id})=>{message("Picked up "+MELEE.find(w=>w.id===id).name,2);game.combatAudio.play("pickup");});
  ev.on("pedKilled", ({playerCaused}) => {
    if(playerCaused){addCash(10,"");game.police.crime(.7);}
  });
  ev.on("carjack", ({ vehicle }) => {
    const route = vehicle.route ? `: route ${vehicle.route.ref}${vehicle.route.to ? ` to ${vehicle.route.to}` : ""}` : "";
    message(`Stole ${/^([aeiou]|SUV)/i.test(vehicle.spec.name) ? "an" : "a"} ${vehicle.spec.name}${route}`, 3);
    game.police.crime(vehicle.type === "police" ? 2 : 0.25);
  });
  ev.on("explode", ({vehicle,playerCaused})=>{
    sound("explosion",vehicle);
    game.effects.explosion(vehicle.x,vehicle.y,vehicle.z);
    game.peds.alarm(vehicle.x,vehicle.y,vehicle.z,18,4);
    if(playerCaused){if(vehicle!==game.player.vehicle)addCash(50,"wreck");game.police.crime(vehicle.type==="police"?1.5:.6);}
    const near=a=>Math.abs(a.y-vehicle.y)<2&&Math.hypot(a.x-vehicle.x,a.z-vehicle.z)<6;
    for(const p of [...game.peds.near(vehicle.x,vehicle.z,6)])if(near(p))game.peds.kill(p,0,0,playerCaused);
    for(const v of game.vehicles)if(v!==vehicle&&near(v))v.damage(40,playerCaused);
    const pl=game.player;if(!pl.vehicle&&near(pl))pl.hurt(70);
  });
  ev.on("splash", ({ vehicle }) => {
    sound("splash",vehicle);
    game.effects.splash(vehicle.x, vehicle.y, vehicle.z);
    if (vehicle === game.player.vehicle) message("Into the Exe!", 2);
  });
  ev.on("crash", ({vehicle,impact,point})=>{
    if(!vehicle)return;
    sound("crash",vehicle,Math.min(1,impact/22));
    if(impact>5)game.effects.crash(point?.[0]??vehicle.x,vehicle.y,point?.[1]??vehicle.z,impact);
    if(impact>9)game.peds.alarm(vehicle.x,vehicle.y,vehicle.z,9,2);
    if(vehicle===game.player.vehicle&&impact>5)game.effects.shake=Math.max(game.effects.shake,Math.min(.85,impact/26));
  });
  ev.on("trainStop", ({ station }) => {
    const [px, , pz] = game.player.position;
    sound("train",{x:station.at[0],y:game.world.terrain.heightAt(...station.at),z:station.at[1]},.6);
    if (Math.hypot(px - station.at[0], pz - station.at[1]) < 150) message(`Train calling at ${station.name}`, 2.5);
  });
  $("#startButton").addEventListener("click", () => {
    game.combatAudio.unlock();
    $("#title").hidden = true;
    game.paused = false;resetInput();clock.reset();interpolation.reset();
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
  const soundButton=$("#soundToggle");
  soundButton.textContent=game.combatAudio.muted?"Sound off":"Sound on";
  soundButton.addEventListener("click",()=>{game.combatAudio.muted=!game.combatAudio.muted;localStorage.setItem("exeter-sound",game.combatAudio.muted?"off":"on");soundButton.textContent=game.combatAudio.muted?"Sound off":"Sound on";game.combatAudio.unlock();game.combatAudio.enable(!game.paused&&!document.hidden);});
  const qSelect=$("#graphicsQuality");qSelect.value=quality.mode;
  qSelect.addEventListener("change",()=>{game.view.setQuality(quality.setMode(qSelect.value));localStorage.setItem("exeter-quality",quality.mode);});
  $("#briefDecline").addEventListener("click",()=>{game.missions.decline();closeBrief();});
  addEventListener("resize",()=>{if(!$("#mapOverlay").hidden)game.cityMap.draw();});
  // Settings must remain interactive while paused. Only Resume or a
  // click on the actual backdrop dismisses this overlay.
  $("#resumeButton").addEventListener("click",resumeGame);
  $("#pause").addEventListener("click",e=>{if(e.target===e.currentTarget)resumeGame();});
}

function resumeGame(){
  $("#pause").hidden=true;syncPause();$("#city").focus();
}
function syncPause(){
  const paused=["title","mapOverlay","pause","briefing","shop","bigText"].some(id=>!$("#"+id).hidden);
  if(paused!==game.paused){resetInput();clock.reset();interpolation.reset();quality.reset();game.view.dirty=true;}
  game.paused=paused;game.combatAudio?.enable(!paused&&!document.hidden);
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
let last = null,
  hudTimer = 0,mapTimer=0,
  street = "",
  area = "";
function movingMeshes(){return [game.player.mesh,...game.vehicles.map(v=>v.mesh),...game.police.officers.map(o=>o.mesh),...game.railway.trains.flatMap(t=>t.meshes)];}
function loop(now, manual = false, manualDt = null) {
  const elapsed=manualDt??(last===null?0:Math.max(0,(now-last)/1000));
  const dt=Math.min(.1,elapsed);last=now;
  const wasPaused=game.paused;
  if(!manual&&document.hidden){game.combatAudio.enable(false);clock.reset();last=null;requestAnimationFrame(loop);return;}
  if (inputBuffer.consume("KeyM")) toggleMap();
  if (inputBuffer.consume("Escape", "KeyP") && $("#title").hidden) {
    if(!$("#shop").hidden)closeShop();
    else if(!$("#briefing").hidden){game.missions.decline();closeBrief();}
    else if(!$("#mapOverlay").hidden)toggleMap();
    else if($("#bigText").hidden){if(!$("#pause").hidden)resumeGame();else{$("#pause").hidden=false;syncPause();$("#resumeButton").focus();}}
  }
  let result={steps:0,alpha:1};
  if(!game.paused&&(!document.hidden||manual)&&!wasPaused){
    result=clock.advance(elapsed, fixed=>{
      interpolation.capture(movingMeshes());
      step(fixed);pressed.clear();
      return !game.paused;
    });
  }else{clock.reset();interpolation.reset();if(game.paused||document.hidden)pressed.clear();}
  if(!manual&&!game.paused&&!wasPaused&&quality.sample(elapsed))game.view.setQuality(quality.settings);
  Object.assign(game.engine,{ticks:clock.ticks,droppedSeconds:clock.dropped,steps:result.steps,alpha:result.alpha,fps:quality.fps,quality:quality.settings.name});
  if(!manual&&game.paused&&wasPaused&&!game.view.dirty){game.combatAudio.enable(false);requestAnimationFrame(loop);return;}
  const restore=interpolation.apply(movingMeshes(),game.paused?1:result.alpha);
  const actual=game.player.position,mesh=game.player.access?.kind==="exit"&&game.player.mesh.visible?game.player.mesh:game.player.vehicle?.mesh||game.player.mesh;
  const pos=[mesh.position.x,mesh.position.y,mesh.position.z];
  const v = game.player.vehicle;
  const speed = v ? Math.hypot(v.vx,v.vz) : 0;
  const shake = game.effects.shake;
  game.effects.shake = Math.max(0, shake - dt * 2);
  game.view.setTime(game.hour,v);
  game.combatAudio.tick(dt,game,!game.paused&&!document.hidden);
  const c=game.view.cameraState;
  game.peds.render(game.paused?1:result.alpha,renderBounds(c?.x??pos[0],c?.z??pos[2],Math.max(game.view.viewHeight,v?100:45),game.view.camera.aspect));
  try{game.view.render(
    pos,dt,
    { driving:!!v,speed,vx:v?.vx??0,vz:v?.vz??0,shake,subjectHeight:v?v.spec.height*.82:1.48 },
  );}finally{restore();}
  hudTimer -= dt;
  if (hudTimer <= 0) {
    hudTimer = 0.25;
    updateHud();
  }
  mapTimer-=dt;
  if(mapTimer<=0||manual||game.paused){mapTimer=1/quality.settings.mapHz;
  const mm = $("#minimap");
  drawMinimap(mm.getContext("2d"), game.map, actual, mm.width, {
    target: game.missions.navigationTarget,
    contactTarget: !game.missions.active,
    contacts: game.missions.contacts,
    route: currentRoute(),
    heading: v ? v.heading : game.player.heading,
    trains: game.railway.trains,
    police: [...game.police.cars,...game.police.officers],equipment:game.equipment.markers,
  });
  }
  if (!manual) requestAnimationFrame(loop);
}

function step(dt) {
  game.hour = advanceClock(game.hour,dt);
  const player = game.player;
  if(player.vehicle&&!player.access&&hit("KeyH"))game.events.emit("horn",{vehicle:player.vehicle});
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
  const controlled=player.vehicle;
  player.update(input, dt);
  // Only while still driving: getting out this frame leaves no vehicle.
  if (before && player.vehicle) redLight(before, player.vehicle);
  const focus = [player.position[0], player.position[2]];
  game.traffic.update(dt, focus);
  game.peds.update(dt, focus);
  game.railway.update(dt);
  game.police.update(dt);
  for(const v of game.vehicles)v.updateDamage(dt);
  // Damaged AI and abandoned cars still coast and sink; a controlled
  // vehicle has already advanced once this tick, even if the player exited.
  for(const v of game.vehicles)
    if(v!==controlled&&v!==player.vehicle&&!v.interaction&&(!v.driver||v.wrecked||v.sinking)&&(Math.abs(v.vx)+Math.abs(v.vz)>.05||v.sinking>0&&v.sinking<4))v.drive({throttle:0,steer:0,handbrake:true},dt);
  collisions(dt);
  player.resolveCars();
  game.missions.update(dt);
  game.equipment.update();
  game.effects.update(dt);
  if (player.health <= 0&&!game.paused) respawn("WASTED", -Math.min(game.cash, 200));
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
  const physical=vehicles.filter(v=>!v.wrecked&&v.sinking<1&&Math.hypot(v.vx,v.vz)>3);
  solveVehicles(vehicles,{
    onMoved:v=>{
      // A car pushed sideways against scenery must not remain inside it.
      if(!v.interaction&&!v.sinking)v.resolveScenery();
      refreshSpeed(v);v.sync(dt);
    },
    onImpact:({a,b,impact,point})=>{
      for(const v of [a,b])if(v.driver==="ai"&&!v.interaction&&impact>2)v.stunned=Math.max(v.stunned,Math.min(1.8,impact*.1+.18));
      if(impact<=4||a.impactCooldown>0&&b.impactCooldown>0)return;
      const playerCaused=a.driver==="player"||b.driver==="player"||a.playerDamageTime>0||b.playerDamageTime>0;
      a.impactCooldown=b.impactCooldown=.16;
      a.damage(impactDamage(impact,b.spec.mass,a.spec.mass),playerCaused);
      b.damage(impactDamage(impact,a.spec.mass,b.spec.mass),playerCaused);
      game.events.emit("crash",{vehicle:a.driver==="player"?a:b.driver==="player"?b:a,impact,point});
      if((a.driver==="player"||b.driver==="player")&&(a.type==="police"||b.type==="police"))game.police.crime(.4);
    }
  });
  // Running people over.
  for (const v of physical) {
    if (Math.hypot(v.vx,v.vz) < 3) continue;
    for (const p of [...game.peds.near(v.x, v.z, 6)]) {
      if (Math.abs(v.y - p.y) < 1.8 && v.circles().some(([cx, cz]) => Math.hypot(p.x - cx, p.z - cz) < v.radius + 0.35)) {
        if(v.driver==="player")game.peds.kill(p,v.vx,v.vz,true);
        else if(!(p.knocked>0)&&Math.hypot(v.vx,v.vz)>8)game.peds.hit(p,35,null,null);
        else p.panic=2;
      }
    }
  }
  // Trains do not stop for anything.
  const rail = game.railway;
  for (const v of game.vehicles) {
    if (v.wrecked) continue;
    const h = v.circles().map(([x,z])=>rail.hit(x,z,v.radius+.4,v.y)).find(Boolean);
    if (h) {
      const sx = -h.fz,
        sz = h.fx,
        side = Math.sign(h.side) || 1;
      v.x += sx * side * 1.5;
      v.z += sz * side * 1.5;
      v.vx = sx * side * 8 + h.fx * 6;
      v.vz = sz * side * 8 + h.fz * 6;
      v.damage(1000,v.driver==="player");
      v.sync(dt);
    }
  }
  if (!player.vehicle && rail.hit(player.x, player.z, 0.4, player.y)) player.hurt(1000);
  for (const p of [...game.peds.list]) if (rail.hit(p.x, p.z, 0.4,p.y)) game.peds.kill(p,0,0,false);
  // Arrest requires sustained contact on the same level with a stopped suspect.
  if(game.police.stars>0&&game.police.arrest>=2&&!game.paused)
    respawn("BUSTED",-Math.min(game.cash,500));
}

function respawn(word, penalty) {
  const el = $("#bigText");
  if(!el.hidden)return;
  el.textContent = word;
  el.hidden = false;
  game.paused = true;resetInput();clock.reset();interpolation.reset();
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
    game.paused = false;resetInput();clock.reset();interpolation.reset();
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
  $("#weaponTouch").hidden=!!v;$("#hornTouch").hidden=!v;
  $("#accessTouch").textContent=v?"EXIT":"ENTER";
  $("#speed").textContent = v ? `${Math.round(Math.hypot(v.vx,v.vz) * 2.237)}` : "—";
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
