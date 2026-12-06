import * as THREE from "three";
import { PED_LOOKS, PedSpriteCrowd, gaitState } from "./pedSprites.js";
import { SpatialIndex } from "../geo.js";
import { pushOut,pushOutVehicles } from "./collide.js";
import {beginReaction,stepReaction} from "./melee.js";
import {vehicleThreat,fleeDirection,crowdSteer,smoothHeading} from "./pedestrianMotion.js";
import {laneProgress} from "./trafficMotion.js";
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
      id:this.serial=(this.serial||0)+1,edge,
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
      panic: 0,threat:null,stuck:0,idleTime:0,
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
    p.x=x;p.z=z;p.y=surfaceHeight(this.game.world,x,z,p.y);
    p.free=true;p.previous=null;
    return p;
  }
  near(x, z, r) {
    return this.index.query([x-r,z-r,x+r,z+r]);
  }
  hit(p,damage,source,weapon){
    if(!this.list.includes(p)||p.knocked>0||(!source&&p.stagger>0))return;
    p.health=Math.max(0,(p.health??100)-damage);
    p.crossing=null;p.free=true;p.stagger=weapon?.stun??.35;p.panic=5;beginReaction(p,source,weapon,p.stagger);
    p.threat=source?{x:source.x,z:source.z,vx:0,vz:0}:{x:p.x-Math.sin(p.heading),z:p.z+Math.cos(p.heading),vx:0,vz:0};
    if(p.fight){p.fight.melee.cancel();p.attackFrame=null;}
    if(p.health<=0){p.knocked=p.knockedInitial=7;p.stagger=0;stopFight(p);}
    else if(source===this.game.player){
      if(p.fight&&p.health>25){p.fight.life=14;p.panic=0;}
      else if(retaliation(p,weapon?.id!=="fists",this.list.filter(q=>q.fight&&q!==p).length))startFight(p);
      else stopFight(p);
    }
    this.alarm(p.x,p.y,p.z,9,3,p);
  }
  kill(p, vx = 0, vz = 0,playerCaused=false) {
    const i=this.list.indexOf(p);if(i<0)return;
    this.list.splice(i, 1);
    const splat = new THREE.Mesh(this.splatGeometry, this.splatMaterial);
    splat.position.set(p.x + vx * 0.05, p.y + 0.06, p.z + vz * 0.05);
    splat.scale.setScalar(0.8 + Math.random() * 0.6);
    this.game.view.scene.add(splat);
    this.splats.push({ mesh: splat, age: 0 });
    this.game.events.emit("pedKilled", { ped: p,playerCaused });
  }
  alarm(x,y,z,radius,seconds,exclude=null){
    for(const p of this.list)if(p!==exclude&&!p.fight&&Math.abs(p.y-y)<1.8&&Math.hypot(p.x-x,p.z-z)<radius){
      p.panic=Math.max(p.panic,seconds);p.threat={x,z,vx:0,vz:0};
    }
  }
  move(p,goal,speed,dt,neighbors,vehicles){
    const world=this.game.world,[vx,vz]=crowdSteer(p,goal,neighbors,speed);
    const len=Math.hypot(vx,vz);if(len<.01)return 0;
    const step=Math.min(len*dt,Math.hypot(goal.x-p.x,goal.z-p.z));
    const heading=Math.atan2(vx,-vz);
    // Try the intended direction first, then short detours on either side.
    for(const turn of [0,.65,-.65,1.25,-1.25]){
      const angle=heading+turn,x=p.x+Math.sin(angle)*step,z=p.z-Math.cos(angle)*step;
      const r=pushOut(world,x,z,.30,{water:true,y:p.y});
      const b=pushOutVehicles(vehicles,r.x,r.z,p.y,.30);
      const safe=pushOut(world,b.x,b.z,.30,{water:true,y:p.y});
      const y=surfaceHeight(world,safe.x,safe.z,p.y),dx=safe.x-p.x,dz=safe.z-p.z,d=Math.hypot(dx,dz);
      if(d>step+.08||d<step*.15||Math.abs(y-p.y)>.65||dx*vx+dz*vz<0)continue;
      if(neighbors.some(q=>q!==p&&Math.abs(q.y-y)<1.4&&Math.hypot(q.x-safe.x,q.z-safe.z)<.46&&Math.hypot(q.x-safe.x,q.z-safe.z)<Math.hypot(q.x-p.x,q.z-p.z)))continue;
      p.x=safe.x;p.z=safe.z;p.y=y;p.heading=smoothHeading(p.heading,dx,dz,dt);return d;
    }
    return 0;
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
          const p=this.spawn(hit.edge,hit.s);
          const r=pushOut(world,p.x,p.z,.32,{water:true,y:p.y});
          if(Math.hypot(r.x-p.x,r.z-p.z)>.4||this.list.some(q=>q!==p&&Math.abs(q.y-p.y)<1.4&&Math.hypot(q.x-p.x,q.z-p.z)<.8)){this.list.pop();continue;}
          p.x=r.x;p.z=r.z;
        }
      }
    }
    const player=this.game.player,vehicles=this.game.vehicles;
    const crowd=new SpatialIndex(4),carIndex=new SpatialIndex(16);
    for(const p of this.list){p.previous={x:p.x,y:p.y,z:p.z,heading:p.heading};p.bounds=[p.x,p.z,p.x,p.z];crowd.add(p);}
    // Broad-phase index uses wrappers so the actual vehicle bounds are not mutated.
    for(const v of vehicles){const r=Math.hypot(v.spec.length,v.spec.width)/2+Math.hypot(v.vx,v.vz)*1.2+2;
      carIndex.add({v,bounds:[v.x-r,v.z-r,v.x+r,v.z+r]});}
    this.index=new SpatialIndex(32);
    for(const p of this.list){
      const oldX=p.x,oldZ=p.z,oldY=p.y;
      const neighbors=crowd.query([p.x-2,p.z-2,p.x+2,p.z+2]);
      if(!player.vehicle&&Math.abs(player.y-p.y)<1.4&&Math.hypot(player.x-p.x,player.z-p.z)<2)neighbors.push(player);
      const nearbyCars=carIndex.query([p.x-2,p.z-2,p.x+2,p.z+2]).map(q=>q.v);
      let threat=null;
      for(const v of nearbyCars){const q=vehicleThreat(p,v);if(q&&(!threat||q.urgency>threat.urgency))threat=q;}
      if(threat&&!p.fight){p.threat=threat;p.panic=Math.max(p.panic,1.6+threat.urgency);}
      stepReaction(this.game,p,dt);
      if(p.knocked>0){
        p.knocked=Math.max(0,p.knocked-dt);
        if(p.knocked===0){p.health=65;p.panic=4;}
      }else if(p.stagger>0)p.stagger=Math.max(0,p.stagger-dt);
      else if(p.fight)updateFight(p,player,this.game,dt);
      else if(p.panic>0){
        p.panic=Math.max(0,p.panic-dt);p.crossing=null;p.free=true;
        const src=p.threat||{x:p.x-Math.sin(p.heading),z:p.z+Math.cos(p.heading)};
        const [dx,dz]=fleeDirection(p,src);
        this.move(p,{x:p.x+dx*3,z:p.z+dz*3},4.6,dt,neighbors,nearbyCars);
        if(p.panic===0){p.threat=null;p.rejoin=null;}
      }else if(p.free){
        // Pick a reachable same-level path, walk back onto it, and only
        // resume graph navigation once physically close to the pavement.
        if((p.rejoinTimer||0)<=0){
          const hit=this.net.closest(p.x,p.z,35,e=>{
            const q=this.net.at(e,e.length/2);return Math.abs(q.y-p.y)<3||e.heights.some(y=>Math.abs(y-p.y)<1.5);
          });
          p.rejoin=hit;p.rejoinTimer=1.5;
        }
        p.rejoinTimer-=dt;
        if(p.rejoin){
          const {edge,s}=p.rejoin,q=this.net.at(edge,s),side=(p.x-q.x)*q.dz-(p.z-q.z)*q.dx>=0?1:-1;
          const off=this.offset(edge)*side,goal={x:q.x+q.dz*off,z:q.z-q.dx*off};
          if(Math.hypot(goal.x-p.x,goal.z-p.z)<.45&&Math.abs(q.y-p.y)<1.5){
            Object.assign(p,{edge,s,side,free:false,rejoin:null,stuck:0});
          }else this.move(p,goal,p.speed,dt,neighbors,nearbyCars);
        }
      }else if(p.crossing){
        const c=p.crossing,duration=Math.hypot(c.x-p.x,c.z-p.z)/p.speed;
        if(c.active||crossingAllowed(c.stop,this.game.junctions,duration,vehicles)){
          c.active=true;this.move(p,c,p.speed*1.15,dt,neighbors,nearbyCars);
          if(Math.hypot(c.x-p.x,c.z-p.z)<.18){p.side=-p.side;p.crossing=null;p.crossCooldown=25;}
        }
      }else{
        p.crossCooldown=Math.max(0,(p.crossCooldown||0)-dt);
        const stop=p.crossCooldown===0?crossingAhead(p,this.pose(p),this.crossings.get(p.edge.feature)||[]):null;
        if(stop&&Math.random()<dt*2){
          const q=this.net.at(p.edge,p.s),off=this.offset(p.edge)*-p.side;
          p.crossing={stop,x:q.x+q.dz*off,z:q.z-q.dx*off,active:false};
        }else{
          const off=this.offset(p.edge)*p.side;
          p.s=laneProgress(this.net,p.edge,p.x,p.z,off,p.s,5).s;
          if(p.edge.length-p.s<.45){
            const next=this.net.next(p.edge)||p.edge.twin;
            if(next){p.edge=next;p.s=0;const q=this.net.at(next,0);p.side=(p.x-q.x)*q.dz-(p.z-q.z)*q.dx>=0?1:-1;}
          }
          const q=this.pose({...p,s:Math.min(p.edge.length,p.s+1.2)});
          const moved=this.move(p,q,p.speed,dt,neighbors,nearbyCars);
          p.stuck=moved<.003?p.stuck+dt:0;
          if(p.stuck>2.2){
            const next=p.edge.twin;
            if(next){p.s=p.edge.length-p.s;p.edge=next;p.side=-p.side;}
            else{p.free=true;p.rejoin=null;}
            p.stuck=0;
          }
        }
      }
      // Movement and reactions already resolve surface height. Idle actors
      // retain their authoritative level, avoiding duplicate terrain queries.
      const moved=Math.hypot(p.x-oldX,p.z-oldZ);
      if(Math.abs(p.y-oldY)>1.5&&!p.fight){p.x=oldX;p.z=oldZ;p.y=oldY;p.free=true;p.rejoin=null;}
      p.gait=gaitState(moved,dt);p.phase+=moved;
      p.bounds=[p.x,p.z,p.x,p.z];this.index.add(p);
    }
    for (const s of this.splats) s.age += dt;
    while (this.splats.length && (this.splats[0].age > 60 || this.splats.length > 30)) {
      const s = this.splats.shift();
      this.game.view.scene.remove(s.mesh);
    }
  }
  render(alpha=1,bounds=null){this.sprites.update(this.list,alpha,bounds); }
}
