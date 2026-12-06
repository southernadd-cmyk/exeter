import * as THREE from "three";
import { PED_LOOKS, PedSpriteCrowd, gaitState } from "./pedSprites.js";
import { SpatialIndex } from "../geo.js";
import { pushOut } from "./collide.js";
import { surfaceHeight } from "../elevation.js";
import { temperament,retaliation,startFight,stopFight,updateFight } from "./npcCombat.js";
import { crossingAhead,crossingAllowed } from "./trafficIntelligence.js";

const MAX = 240;

// Pedestrians walk the mapped footways and the pavements beside roads.
export class Pedestrians {
  constructor(game, network) {
    this.game = game;
    this.net = network;
    this.list = [];
    this.target = 160;
    this.timer = 0;
    this.sprites = new PedSpriteCrowd(game.view.scene,MAX);
    this.splats = [];
    this.splatGeometry = new THREE.CircleGeometry(1, 10).rotateX(-Math.PI / 2);
    this.splatMaterial = new THREE.MeshBasicMaterial({ color: 0x7a1010, transparent: true, opacity: 0.85, depthWrite: false });
    this.index = new SpatialIndex(32);
    this.crossings=new Map();
    for(const stop of game.junctions.stops){
      if(stop.kind!=="zebra"&&!(stop.kind==="signal"&&stop.controller.pedOnly))continue;
      const key=stop.edge.feature;
      if(!this.crossings.has(key))this.crossings.set(key,[]);
      const list=this.crossings.get(key);
      if(!list.some(s=>s.node===stop.node))list.push(stop);
    }
  }
  offset(edge) {
    const road = !["footway", "path", "pedestrian", "steps", "cycleway"].includes(edge.tags.highway);
    return road ? edge.width / 2 + 1.5 : 0.5;
  }
  pose(p) {
    const q = this.net.at(p.edge, p.s),
      off = this.offset(p.edge) * p.side;
    return { x: q.x + q.dz * off, z: q.z - q.dx * off, y: q.y, heading: Math.atan2(q.dx, -q.dz) };
  }
  spawn(edge, s) {
    const p = {
      edge,
      s,
      side: Math.random() < 0.5 ? -1 : 1,
      speed: 1.1 + Math.random() * 0.6,
      look: Math.floor(Math.random()*PED_LOOKS.length),
      gait: "idle",
      x: 0,
      z: 0,
      y: 0,
      heading: 0,
      phase: Math.random() * 10,
      panic: 0,
      temperament:temperament(),health:100,fight:null,attackFrame:null,
      free: null, // when fleeing or knocked off the path: free movement
      bounds: [0, 0, 0, 0],
    };
    Object.assign(p, this.pose(p));
    this.list.push(p);
    return p;
  }
  spawnFree(x, z) {
    if (this.list.length >= MAX) return null;
    const hit = this.net.closest(x, z, 40);
    if (!hit) return null;
    const p = this.spawn(hit.edge, hit.s);
    p.x = x;
    p.z = z;
    p.free = true;
    return p;
  }
  near(x, z, r) {
    return this.index.query([x - r, z - r, x + r, z + r]);
  }
  hit(p,damage,source,weapon){
    if(!this.list.includes(p)||p.knocked>0)return;
    p.health=Math.max(0,(p.health??100)-damage);
    p.crossing=null;p.free=true;p.stagger=.35;p.panic=5;
    if(p.fight){p.fight.melee.cancel();p.attackFrame=null;}
    if(p.health<=0){p.knocked=7;p.stagger=0;stopFight(p);}
    else if(source===this.game.player){
      if(p.fight&&p.health>25){p.fight.life=14;p.panic=0;}
      else if(retaliation(p,weapon?.id!=="fists",this.list.filter(q=>q.fight&&q!==p).length))startFight(p);
      else stopFight(p);
    }
    for(const other of this.list)if(other!==p&&!other.fight&&Math.abs(other.y-p.y)<1.8&&Math.hypot(other.x-p.x,other.z-p.z)<9)other.panic=Math.max(other.panic,3);
  }
  kill(p, vx = 0, vz = 0) {
    const i=this.list.indexOf(p);if(i<0)return;
    this.list.splice(i, 1);
    const splat = new THREE.Mesh(this.splatGeometry, this.splatMaterial);
    splat.position.set(p.x + vx * 0.05, this.game.world.terrain.heightAt(p.x, p.z) + 0.06, p.z + vz * 0.05);
    splat.scale.setScalar(0.8 + Math.random() * 0.6);
    this.game.view.scene.add(splat);
    this.splats.push({ mesh: splat, age: 0 });
    this.game.events.emit("pedKilled", { ped: p });
  }
  update(dt, focus) {
    const world = this.game.world;
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 0.5;
      this.list = this.list.filter((p) => Math.hypot(p.x - focus[0], p.z - focus[1]) < 260);
      let attempts = 24;
      while (this.list.length < this.target && attempts-- > 0) {
        const a = Math.random() * Math.PI * 2,
          d = 45 + Math.random() * 150;
        const hit = this.net.closest(focus[0] + Math.cos(a) * d, focus[1] + Math.sin(a) * d, 40, (e) => e.length > 6);
        if (hit) {
          const pos = this.net.at(hit.edge, hit.s);
          if (Math.hypot(pos.x - focus[0], pos.z - focus[1]) < 35 || this.list.some((p) => Math.hypot(p.x - pos.x, p.z - pos.z) < 2)) continue;
          this.spawn(hit.edge, hit.s);
        }
      }
    }
    const player = this.game.player;
    const threat = player.vehicle && Math.abs(player.vehicle.speed) > 6 ? player.vehicle : null;
    this.index = new SpatialIndex(32);
    for (const p of this.list) {
      const oldX=p.x,oldZ=p.z;
      if (threat) {
        const d = Math.hypot(p.x - threat.x, p.z - threat.z);
        if (d < 14) p.panic = 3;
      }
      if(p.knocked>0){
        p.knocked=Math.max(0,p.knocked-dt);
        if(p.knocked===0){p.health=65;p.panic=5;}
      }else if(p.stagger>0){
        p.stagger=Math.max(0,p.stagger-dt);
      }else if(p.fight){
        updateFight(p,player,this.game,dt);
      }else if (p.panic > 0) {
        p.panic -= dt;
        p.crossing=null;
        const src = threat || player;
        let dx = p.x - src.x,
          dz = p.z - src.z;
        const l = Math.hypot(dx, dz) || 1;
        dx /= l;
        dz /= l;
        const r = pushOut(world, p.x + dx * 4.5 * dt, p.z + dz * 4.5 * dt, 0.3, { water: true, y: p.y });
        p.x = r.x;
        p.z = r.z;
        p.heading = Math.atan2(dx, -dz);
        p.free = true;
      } else if (p.free) {
        // Walk back onto the nearest path.
        const hit = this.net.closest(p.x, p.z, 30);
        if (hit) {
          p.edge = hit.edge;
          p.s = hit.s;
          p.free = null;
          const q=this.net.at(p.edge,p.s);
          p.side=(p.x-q.x)*q.dz-(p.z-q.z)*q.dx>=0?1:-1;
        }
      } else if(p.crossing){
        const c=p.crossing;
        const duration=Math.hypot(c.x-p.x,c.z-p.z)/p.speed;
        if(c.active||crossingAllowed(c.stop,this.game.junctions,duration,this.game.vehicles)){
          c.active=true;
          const dx=c.x-p.x,dz=c.z-p.z,d=Math.hypot(dx,dz),f=Math.min(1,p.speed*dt/(d||1));
          p.x+=dx*f;p.z+=dz*f;p.heading=Math.atan2(dx,-dz);
          if(d<0.15){p.side=-p.side;p.crossing=null;p.crossCooldown=25;}
        }
      } else {
        p.crossCooldown=Math.max(0,(p.crossCooldown||0)-dt);
        const stop=p.crossCooldown===0?crossingAhead(p,this.pose(p),this.crossings.get(p.edge.feature)||[]):null;
        if(stop&&Math.random()<dt*2){
          const q=this.net.at(p.edge,p.s),off=this.offset(p.edge)*-p.side;
          p.crossing={stop,x:q.x+q.dz*off,z:q.z-q.dx*off,active:false};
        }else{
        p.s += p.speed * dt;
        if (p.s > p.edge.length) {
          p.s -= p.edge.length;
          p.edge = this.net.next(p.edge) || p.edge.twin || p.edge;
          const q=this.net.at(p.edge,p.s);
          p.side=(p.x-q.x)*q.dz-(p.z-q.z)*q.dx>=0?1:-1;
        }
        const q = this.pose(p);
        p.x += (q.x - p.x) * Math.min(1, dt * 6);
        p.z += (q.z - p.z) * Math.min(1, dt * 6);
        p.heading = q.heading;
        p.y = q.y;
        }
      }
      p.y = surfaceHeight(world, p.x, p.z, p.y);
      const moved=Math.hypot(p.x-oldX,p.z-oldZ);
      p.gait=gaitState(moved,dt);
      p.phase+=moved;
      p.bounds = [p.x, p.z, p.x, p.z];
      this.index.add(p);
    }
    for (const s of this.splats) s.age += dt;
    while (this.splats.length && (this.splats[0].age > 60 || this.splats.length > 30)) {
      const s = this.splats.shift();
      this.game.view.scene.remove(s.mesh);
    }
    this.sprites.update(this.list);
  }
}
