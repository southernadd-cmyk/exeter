import * as THREE from "three";
import { edgeLanes, laneOffset, lanesFor, turnKind, turnLanes } from "../lanes.js";
import { VEHICLE_TYPES, vehicleMesh, paintFor, pickWeighted } from "./models.js";
import { pushOut, inWater } from "./collide.js";
import { surfaceHeight } from "../elevation.js";

import { driveMotion, wallImpulse, refreshSpeed,handling } from "./driving.js";
import {nextLane,lanePoint,laneProgress,trafficGoal,trafficControls,stoppingSpeed,recoveryControls} from "./trafficMotion.js";
import {wallDamage} from "./collisionSolver.js";
import {doorPose} from "./vehicleAccess.js";
import { sameLevel,laneGap,exitBlocked,nearestOnEdge } from "./trafficIntelligence.js";
// Bus route directions (indices into busRoutes) that run along this edge its way.
const busRels = (edge) =>
  (edge.tags.bus_rels || "")
    .split(";")
    .filter((r) => r && r.endsWith(edge.forward ? "+" : "-"))
    .map((r) => parseInt(r, 10));
// Share of each type in ordinary traffic (cars by body style, then vans and taxis).
const MIX = [
  ["supermini", 24], ["hatch", 20], ["crossover", 17], ["suv", 9], ["estate", 7], ["saloon", 6],
  ["mpv", 3], ["sports", 1.5], ["pickup", 1], ["smallvan", 4], ["van", 8], ["taxi", 1.6], ["taximpv", 0.5], ["hackney", 0.4],
];
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class Vehicle {
  constructor(game, type, paint = paintFor(type)) {
    this.game = game;
    this.type = type;
    this.spec = VEHICLE_TYPES[type];
    this.mesh = vehicleMesh(type, paint);
    this.mesh.rotation.order = "YXZ";
    game.view.scene.add(this.mesh);
    this.x = this.z = this.y = 0;
    this.heading = 0;
    this.vx = this.vz = 0;
    this.speed = 0; // signed forward speed
    this.maxHealth = this.spec.health || 100;
    this.health = this.maxHealth;
    this.driver = "ai";
    this.ai = null;
    this.wrecked = false;
    this.sinking = 0;
    this.stunned = 0;
    this.pitch = 0;
    this.radius = this.spec.width / 2;
    this.interaction = false;
    this.yaw=0;this.slip=0;this.drifting=false;this.impactCooldown=0;this.smokeTimer=0;this.playerDamageTime=0;
  }
  get forward() {
    return [Math.sin(this.heading), -Math.cos(this.heading)];
  }
  circles() {
    const [fx, fz] = this.forward,
      half = this.spec.length / 2 - this.radius;
    const n = Math.max(2, Math.ceil((half * 2) / (this.radius * 1.4)) + 1),
      out = [];
    for (let i = 0; i < n; i++) {
      const t = -half + (2 * half * i) / (n - 1);
      out.push([this.x + fx * t, this.z + fz * t]);
    }
    return out;
  }
  place(x, z, heading) {
    this.x = x;
    this.z = z;
    this.heading = heading;
    this.y = surfaceHeight(this.game.world, x, z);
    this.sync(0);
  }
  // Momentum and heading evolve independently, with tyre slip and yaw.
  drive(input,dt){
    if(this.wrecked||this.sinking)input={throttle:0,steer:0,handbrake:true};
    if(this.sinking>=4&&this.driver!=="player"){this.vx=this.vz=this.speed=0;return;}
    const [fx,fz]=this.forward,world=this.game.world;
    const front=surfaceHeight(world,this.x+fx*1.5,this.z+fz*1.5,this.y);
    const rear=surfaceHeight(world,this.x-fx*1.5,this.z-fz*1.5,this.y);
    this.audioThrottle=input.throttle||0;this.audioHandbrake=!!input.handbrake;
    driveMotion(this,input,dt,(front-rear)/3);
    this.integrate(dt);
    if(this.driver==="player"&&!this.sinking&&!this.wrecked&&Math.hypot(this.vx,this.vz)>3&&(this.drifting||this.slip>2.4||input.handbrake&&Math.abs(this.speed)>6)){
      this.game.effects?.skid(this);
    }else this.skidPrevious=null;
  }
  integrate(dt) {
    const world = this.game.world;
    const steps = Math.max(1, Math.ceil((Math.hypot(this.vx, this.vz) * dt) / 0.5));
    let impact = 0;
    for (let s = 0; s < steps; s++) {
      this.x += (this.vx * dt) / steps;
      this.z += (this.vz * dt) / steps;
      // Resolve the deepest contact first, then recompute the vehicle
      // footprint. Do not sum multiple overlapping wheel circles.
      for(let pass=0;pass<3;pass++){
        let hit=null;
        for(const [cx,cz] of this.circles()){
          const r=pushOut(world,cx,cz,this.radius,{y:this.y}),depth=Math.hypot(r.px,r.pz);
          if(r.hit&&depth>1e-5&&(!hit||depth>hit.depth))hit={r,depth,cx,cz};
        }
        if(!hit)break;
        const {r,depth,cx,cz}=hit,nx=r.px/depth,nz=r.pz/depth;
        impact=Math.max(impact,wallImpulse(this,nx,nz,cx-nx*this.radius,cz-nz*this.radius));
        this.x+=r.px;this.z+=r.pz;
      }
      if (!this.sinking) this.y = surfaceHeight(world, this.x, this.z, this.y);
    }
    if(impact>4&&this.impactCooldown<=0){
      this.impactCooldown=.16;
      this.damage(wallDamage(impact),this.driver==="player");
      this.game.events.emit("crash",{vehicle:this,impact,point:[this.x,this.z]});
    }
    const ground = surfaceHeight(world, this.x, this.z, this.y);
    if (!this.sinking && ground < world.terrain.heightAt(this.x, this.z) + 0.3 && inWater(world, this.x, this.z)) {
      this.sinking = 0.01;
      this.game.events.emit("splash", { vehicle: this });
    }
    if (this.sinking) {
      this.sinking = Math.min(4,this.sinking+dt);
      this.vx *= Math.exp(-2 * dt);
      this.vz *= Math.exp(-2 * dt);
      this.y = ground - Math.min(3.5, this.sinking * 0.9);
    } else this.y = ground;
    refreshSpeed(this);
    this.sync(dt);
  }
  resolveScenery(){
    for(let pass=0;pass<3;pass++){
      let best=null;
      for(const [x,z] of this.circles()){
        const r=pushOut(this.game.world,x,z,this.radius,{y:this.y}),depth=Math.hypot(r.px,r.pz);
        if(r.hit&&depth>1e-5&&(!best||depth>best.depth))best={r,depth,x,z};
      }
      if(!best)break;
      const {r,depth,x,z}=best,nx=r.px/depth,nz=r.pz/depth;
      wallImpulse(this,nx,nz,x-nx*this.radius,z-nz*this.radius);
      this.x+=r.px;this.z+=r.pz;
    }
    this.y=surfaceHeight(this.game.world,this.x,this.z,this.y);
  }
  damage(amount,playerCaused=false) {
    if(this.wrecked||amount<=0)return;
    if(playerCaused)this.playerDamageTime=6;
    this.health=Math.max(0,this.health-amount);
    const h=this.health/this.maxHealth;
    this.mesh.material.color.setRGB(.45+.55*h,.43+.57*h,.40+.60*h);
    if(this.health<=0)this.explode();
  }
  updateDamage(dt){
    this.impactCooldown=Math.max(0,this.impactCooldown-dt);this.playerDamageTime=Math.max(0,this.playerDamageTime-dt);
    if(this.wrecked||this.sinking||this.health/this.maxHealth>.35)return;
    this.smokeTimer-=dt;
    if(this.smokeTimer<=0){this.smokeTimer=this.health/this.maxHealth<.15?.16:.34;this.game.effects?.vehicleSmoke(this);}
  }
  explode() {
    this.wrecked = true;
    this.health = 0;
    this.mesh.material.color.set(0x222222);
    this.game.events.emit("explode", { vehicle: this,playerCaused:this.driver==="player"||this.playerDamageTime>0 });
  }
  sync(dt) {
    const [fx, fz] = this.forward,
      half = this.spec.length / 2;
    const world = this.game.world;
    if (!this.sinking) {
      const front = surfaceHeight(world, this.x + fx * half, this.z + fz * half, this.y),
        back = surfaceHeight(world, this.x - fx * half, this.z - fz * half, this.y);
      const target = Math.atan2(front - back, this.spec.length);
      this.pitch += (target - this.pitch) * Math.min(1, dt * 10 || 1);
    }
    this.mesh.position.set(this.x, this.y, this.z);
    this.mesh.rotation.set(this.pitch, -this.heading, 0);
  }
  setDoor(amount) {
    const d=this.mesh.userData.accessDoor;
    if(!d)return;
    const pose=doorPose(d.info,amount);
    d.pivot.visible=amount>0.005;d.pivot.rotation.y=pose.angle;d.pivot.position.z=d.info.hinge+pose.slide;
    if(d.sill)d.sill.visible=amount>.12;
  }
  dispose() {
    this.game.view.scene.remove(this.mesh);
    this.mesh.material.dispose();
    const d=this.mesh.userData.accessDoor;
    if(d){d.door.geometry.dispose();d.door.material.map.dispose();d.door.material.dispose();if(d.sill){d.sill.geometry.dispose();d.sill.material.dispose();}}
  }
}

// Traffic follows the mapped road graph on the left (UK), obeys one-way
// streets and roundabout direction, and brakes for anything ahead.
export class Traffic {
  constructor(game, network) {
    this.game = game;
    this.net = network;
    this.cars = [];
    this.target = 76;
    this.timer = 0;
    this.lanes = new Map();
  }
  // Lateral offset of a car's lane (left of travel). Multi-lane roads use
  // their mapped lanes; cars drift across smoothly when changing lane.
  pose(car) {
    const { edge, s } = car.ai;
    const p = this.net.at(edge, s),
      off = car.ai.off ?? laneOffset(edge, car.ai.lane || 0);
    // Left of travel direction: (dz, -dx).
    return { x: p.x + p.dz * off, z: p.z - p.dx * off, y: p.y, heading: Math.atan2(p.dx, -p.dz) };
  }
  // Today's mix: buses only on mapped bus routes; otherwise roughly the UK
  // fleet (DfT licensing statistics: about 1 in 8 vehicles is a van).
  typeFor(edge) {
    const tags = edge.tags,
      r = Math.random();
    if (busRels(edge).length && r < 0.07) return Math.random() < 0.2 ? "decker" : "bus";
    if (tags.highway === "residential" && r < 0.015) return "refuse";
    if (r < 0.004) return "ambulance";
    return pickWeighted(MIX);
  }
  joinRoute(car, index) {
    const route = this.game.busRoutes?.[index];
    car.ai.rel = index;
    car.ai.route = route?.ref;
    car.route = route;
  }
  // Buses follow their route relation in its direction of travel; others
  // pick a street at random.
  nextEdge(car, edge) {
    const rel = car.ai?.rel;
    if (rel !== undefined) {
      const out = edge.to.out.filter((e) => e !== edge.twin);
      const on = out.filter((e) => busRels(e).includes(rel) && this.net.allowed(edge, e, true));
      if (on.length) return on[Math.floor(Math.random() * on.length)];
      // Off the mapped route (it ends or leaves the map): drive on as normal.
      car.ai.rel = undefined;
    }
    return this.net.next(edge, Math.random, 0, car.type === "bus" || car.type === "decker");
  }
  spawn(edge, s, type = this.typeFor(edge)) {
    const car = new Vehicle(this.game, type);
    car.ai = { edge, s, next: null, wait: 0, cruise: 0.85 + Math.random() * 0.25, id: (this.serial = (this.serial || 0) + 1) };
    car.ai.lane = Math.floor(Math.random() * edgeLanes(edge).n);
    car.ai.off = laneOffset(edge, car.ai.lane);
    if (type === "bus" || type === "decker") {
      // Join one of the mapped routes that runs this way along the street.
      const here = busRels(edge);
      if (here.length) this.joinRoute(car, here[Math.floor(Math.random() * here.length)]);
    }
    car.speed = 0;
    const p = this.pose(car);
    car.place(p.x, p.z, p.heading);
    car.y = p.y;
    car.sync(0);
    this.cars.push(car);
    this.game.vehicles.push(car);
    return car;
  }
  remove(car) {
    car.dispose();
    this.cars.splice(this.cars.indexOf(car), 1);
    const i = this.game.vehicles.indexOf(car);
    if (i >= 0) this.game.vehicles.splice(i, 1);
  }
  update(dt, focus) {
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 0.4;
      for (const car of [...this.cars])
        if (!car.interaction && car.driver !== "player" &&
          (Math.hypot(car.x-focus[0],car.z-focus[1])>340 ||
          ((car.wrecked||car.sinking||car.ai?.recoveryWait>15)&&Math.hypot(car.x-focus[0],car.z-focus[1])>120))) this.remove(car);
      let attempts = 14;
      while (this.cars.filter((c) => c.driver === "ai" && !c.wrecked && !c.sinking).length < this.target && attempts-- > 0) {
        const a = Math.random() * Math.PI * 2,
          d = 80 + Math.random() * 200;
        const hit = this.net.closest(focus[0] + Math.cos(a) * d, focus[1] + Math.sin(a) * d, 60, (e) => e.length > 12 && !e.busOnly);
        if (!hit) continue;
        const pos = this.net.at(hit.edge, hit.s);
        if (Math.hypot(pos.x - focus[0], pos.z - focus[1]) < 65) continue;
        if (this.game.vehicles.some((c) => Math.abs(c.y - pos.y) < 2 && Math.hypot(c.x - pos.x, c.z - pos.z) < 12)) continue;
        this.spawn(hit.edge, hit.s);
      }
    }
    for (const car of this.cars) if (!car.interaction && car.driver === "ai" && !car.wrecked && !car.sinking) this.drive(car, dt);
  }
  // Get in lane for the next turn: left lane to turn left, right lane to
  // turn right (not on roundabouts); otherwise now and then move over, when
  // the lane beside is clear.
  chooseLane(car, dt) {
    const ai = car.ai,
      { n } = edgeLanes(ai.edge);
    if (n < 2) return;
    let want = ai.lane;
    const remaining = ai.edge.length - ai.s,
      arrows = turnLanes(ai.edge);
    const kind = () =>
      turnKind(this.net.at(ai.edge, ai.edge.length), this.net.at(ai.next, Math.min(8, ai.next.length)));
    // Mapped lane arrows: the nearest lane marked for our turn (an unmarked
    // lane goes straight on). Arrows on a short piece just ahead count too:
    // choose the exit after it now and get in lane early.
    const ahead = ai.next && remaining < 60 && (!arrows || ai.next.length < 10) ? ai.next : null,
      aheadArrows = ahead && ahead.length < 40 && turnLanes(ahead);
    if (aheadArrows && !ai.after) ai.after = this.nextEdge(car, ahead);
    const nearest = (lanes) => lanes.reduce((x, y) => (Math.abs(y - ai.lane) < Math.abs(x - ai.lane) ? y : x));
    // A piece's arrows only decide where the road actually splits at its end;
    // otherwise they repeat the arrows of the junction just beyond.
    const splits = ai.edge.to.out.filter((e) => e !== ai.edge.twin).length > 1;
    const own = ai.next && arrows && splits ? lanesFor(arrows, this.net.at(ai.edge, ai.edge.length), this.net.at(ai.next, Math.min(8, ai.next.length))) : [];
    if (aheadArrows && ai.after) {
      const m = aheadArrows.length,
        ok = lanesFor(aheadArrows, this.net.at(ahead, ahead.length), this.net.at(ai.after, Math.min(8, ai.after.length)));
      // Map the lanes ahead onto ours, from the nearer kerb; where this
      // piece has arrows too, keep to lanes that suit both.
      const mapped = ok.map((i) => Math.max(0, Math.min(n - 1, i > (m - 1) / 2 ? n - (m - i) : i)));
      const both = own.length ? mapped.filter((i) => own.includes(i)) : mapped;
      const pick = both.length ? both : own.length ? own : mapped;
      if (pick.length) want = nearest(pick);
    } else if (own.length) {
      want = nearest(own);
    } else if (ai.next && remaining < 80 && ai.edge.tags.junction !== "roundabout") {
      const k = kind();
      if (k !== "through") want = k === "left" ? 0 : n - 1;
      else if (edgeLanes(ai.next).n < n) want = Math.min(want, edgeLanes(ai.next).n - 1);
    } else if (Math.random() < dt * 0.04) want = Math.floor(Math.random() * n);
    if (want === ai.lane) return;
    const next = ai.lane + Math.sign(want - ai.lane);
    // Wait for a gap in the lane alongside.
    const busy = this.cars.some(
      (c) => c !== car && c.ai?.edge === ai.edge && c.ai.lane === next && Math.abs(c.ai.s - ai.s) < 9,
    );
    if (!busy) ai.lane = next;
  }
  drive(car, dt) {
    const ai = car.ai;
    if(car.stunned>0){
      car.stunned=Math.max(0,car.stunned-dt);
      car.drive({throttle:0,steer:0,handbrake:true},dt);
      ai.recovering=true;return;
    }
    if(ai.recovering){
      ai.recoveryWait=(ai.recoveryWait||0)+dt;
      const bus=car.type==="bus"||car.type==="decker";
      if(!ai.recoveryGoal||!ai.recoveryGoal.edge||ai.recoveryWait-(ai.recoveryScan||0)>2){
        ai.recoveryScan=ai.recoveryWait;
        const hit=this.net.closest(car.x,car.z,22,e=>{
          if(e.busOnly&&!bus)return false;
          const q=nearestOnEdge(this.net,e,car.x,car.z);
          return q&&sameLevel(car,q);
        });
        ai.recoveryGoal=hit;
      }
      const hit=ai.recoveryGoal;
      if(!hit){car.drive({throttle:0,steer:0,serviceBrake:1},dt);return;}
      const lane=Math.min(ai.lane||0,edgeLanes(hit.edge).n-1),off=laneOffset(hit.edge,lane);
      const progress=laneProgress(this.net,hit.edge,car.x,car.z,off,hit.s,25);
      const q=lanePoint(this.net,hit.edge,Math.min(hit.edge.length,progress.s+4),off);
      const aligned=lanePoint(this.net,hit.edge,progress.s,off);
      if(progress.distance<.8&&Math.abs(wrap(Math.atan2(aligned.dx,-aligned.dz)-car.heading))<.35&&car.speed>=-.1){
        Object.assign(ai,{edge:hit.edge,s:progress.s,next:null,after:null,lane,off,recovering:false,recoveryWait:0,recoveryGoal:null,wait:0,stuck:0});
        return;
      }
      const [fx,fz]=car.forward,backX=car.x-fx*(car.spec.length/2+2.5),backZ=car.z-fz*(car.spec.length/2+2.5);
      const rearClear=laneGap(car,this.game.vehicles,backX,backZ,car.y,.1)&&!pushOut(this.game.world,backX,backZ,car.radius,{y:car.y}).hit;
      const inputs=recoveryControls(car,q,rearClear);
      if(inputs.throttle>=0&&!laneGap(car,this.game.vehicles,car.x+fx*(car.spec.length/2+1),car.z+fz*(car.spec.length/2+1),car.y,.1)){
        car.drive({throttle:0,steer:0,serviceBrake:1},dt);return;
      }
      car.drive(inputs,dt);return;
    }
    // Synchronise the route cursor with actual motion before consulting
    // stop lines. The route never moves the car directly.
    const projection=laneProgress(this.net,ai.edge,car.x,car.z,ai.off,ai.s);
    ai.s=projection.s;
    if(projection.distance>Math.max(5,ai.edge.width*.65)&&ai.edge.length-ai.s>8){ai.recovering=true;return;}
    if (!ai.next) ai.next = this.nextEdge(car, ai.edge);
    const limit = Math.min(ai.edge.speed * ai.cruise, handling(car.spec,car.type).top*.8);
    let target = limit;
    // Slow for the corner at the end of this edge.
    const remaining = ai.edge.length - ai.s;
    if (ai.next && remaining < 25) {
      const a = this.net.at(ai.edge, ai.edge.length),
        b = this.net.at(ai.next, Math.min(4, ai.next.length));
      const dot = a.dx * b.dx + a.dz * b.dz;
      const heavy=car.spec.mass>=3;
      const corner = dot > .9 ? limit : dot > .3 ? (heavy?5:7) : dot > -.5 ? (heavy?2.6:4) : (heavy?1.8:2.6);
      target=Math.min(target,Math.sqrt(corner*corner+2*3.5*Math.max(0,remaining-5)));
    }
    if(!ai.next)target=Math.min(target,stoppingSpeed(remaining-1));
    // Also slow for bends inside a mapped polyline, not just junction nodes.
    const tangent=this.net.at(ai.edge,ai.s),ahead=this.net.at(ai.edge,Math.min(ai.edge.length,ai.s+Math.max(5,car.speed*.8)));
    const bend=tangent.dx*ahead.dx+tangent.dz*ahead.dz;
    if(bend<.8)target=Math.min(target,bend<.2?3.8:6.5);
    // Junction controls: lights, give-way, zebra crossings, level crossings.
    const junctions = this.game.junctions;
    const stopFor = (distance) => {
      // Ease to a halt ~1 m before the line.
      target = Math.min(target, stoppingSpeed(distance-1,4));
    };
    const control = junctions?.ahead(ai.edge, ai.s, ai.next);
    if (control) {
      const { stop, distance } = control;
      if (stop.kind === "give") target = Math.min(target, 3.5 + distance * 0.4);
      if (stop.kind === "zebra") target = Math.min(target, 6 + distance * 0.5);
      if (junctions.mustStop(stop, distance, car.speed, car)) {
        ai.held = (ai.held || 0) + (car.speed < 0.5 ? dt : 0);
        stopFor(distance-car.spec.length/2);
      } else ai.held = 0;
    } else if (junctions && ai.next && remaining < 14) {
      // Unmarked junction: give way when joining a bigger road or a roundabout.
      const { rank } = junctions;
      const joiningBigger = rank(ai.next.tags) > rank(ai.edge.tags) + 1;
      const enteringRoundabout = ai.next.tags.junction === "roundabout" && ai.edge.tags.junction !== "roundabout";
      const out = ai.edge.to.out.length + ai.edge.to.in.length;
      if ((joiningBigger || enteringRoundabout) && out > 2) {
        target = Math.min(target, 3 + remaining * 0.4);
        const [nx, nz] = ai.edge.points.at(-1);
        if (remaining < 5 && junctions.traffic(nx, nz, car, 22)) {
          ai.held = (ai.held || 0) + (car.speed < 0.5 ? dt : 0);
          stopFor(remaining-car.spec.length/2);
        } else ai.held = 0;
      }
    }
    // Do not enter a junction with a stationary queue at its exit.
    if(ai.next&&remaining<18&&exitBlocked(car,ai.next,this.game.vehicles)){
      stopFor(remaining-car.spec.length/2);
      ai.exitWait=(ai.exitWait||0)+(car.speed<0.5?dt:0);
      if(ai.exitWait>5&&ai.rel===undefined){
        const alternatives=ai.edge.to.out.filter(e=>e!==ai.next&&e!==ai.edge.twin&&this.net.allowed(ai.edge,e,car.type==="bus"||car.type==="decker")&&!exitBlocked(car,e,this.game.vehicles));
        if(alternatives.length){ai.next=alternatives[0];ai.after=null;ai.exitWait=0;}
      }
    }else ai.exitWait=0;
    // Brake for anything ahead in our path.
    const [fx, fz] = car.forward,
      rx = -fz,
      rz = fx;
    const look = 6 + car.spec.length / 2 + Math.max(0, car.speed) * 1.25 + car.speed*car.speed/12;
    let blocked = Infinity,
      blocker = null;
    const check = (x, z, w, who = null) => {
      const dx = x - car.x,
        dz = z - car.z,
        along = dx * fx + dz * fz,
        side = Math.abs(dx * rx + dz * rz);
      if (along > 0.2 && along < look && side < car.spec.width/2+.22+w && along < blocked) (blocked = along), (blocker = who);
    };
    for (const other of this.game.vehicles)
      if (other !== car && sameLevel(other,car) && Math.abs(other.x - car.x) < look+8 && Math.abs(other.z - car.z) < look+8)
        // Oncoming traffic in the other lane is not in our way.
        check(other.x, other.z, other.spec.width/2, other);
    ai.blocker = blocker;
    // Never ignore a physical blocker to break a standoff.
    const player = this.game.player;
    if (!player.vehicle && sameLevel(player,car)) check(player.x, player.z, 0.3);
    for (const ped of this.game.peds.near(car.x, car.z, Math.min(50,look+4))) if(sameLevel(ped,car)) check(ped.x, ped.z, 0.3);
    if (blocked < Infinity) {
      const gap = blocked - car.spec.length / 2 - (blocker ? blocker.spec.length/2 : 0.35) - 1.5;
      target=Math.min(target,stoppingSpeed(gap,4.5),Math.max(0,(blocker?Math.max(0,blocker.speed):0)+gap*.7));
      ai.wait += target < 0.5 ? dt : 0;
      if (ai.wait > 6 && Math.random() < dt*.6) this.game.events.emit("horn",{vehicle:car});
    } else ai.wait = 0;
    this.chooseLane(car,dt);
    const want=laneOffset(ai.edge,ai.lane);
    ai.off+=Math.sign(want-ai.off)*Math.min(Math.abs(want-ai.off),Math.max(0,Math.min(1.4,car.speed*.25))*dt);
    const goal=trafficGoal(this.net,ai,Math.max(0,car.speed),car.spec.length);
    const oldX=car.x,oldZ=car.z;
    car.drive(trafficControls(car,goal,target),dt);
    const moved=Math.hypot(car.x-oldX,car.z-oldZ);
    const current=laneProgress(this.net,ai.edge,car.x,car.z,ai.off,ai.s);
    ai.s=current.s;
    if(ai.next&&ai.edge.length-ai.s<Math.max(7,ai.edge.width)){
      const lane=nextLane(ai.edge,ai.next,ai.lane||0),off=laneOffset(ai.next,lane);
      const next=laneProgress(this.net,ai.next,car.x,car.z,off,0,20);
      const q=this.net.at(ai.next,next.s);
      if(next.s>.7&&next.distance<Math.max(1.5,car.spec.width)&&next.distance<=current.distance+.2&&Math.cos(Math.atan2(q.dx,-q.dz)-car.heading)>.65){
        ai.edge=ai.next;ai.s=next.s;ai.lane=lane;ai.off=off;
        ai.next=ai.after?.from===ai.edge.to?ai.after:this.nextEdge(car,ai.edge);ai.after=null;
      }
    }
    ai.stuck=target>1.2&&moved<dt*.12?(ai.stuck||0)+dt:0;
    if(ai.stuck>3.5){ai.recovering=true;ai.recoveryWait=0;ai.recoveryGoal=null;ai.stuck=0;}

  }
}
export { wrap };
