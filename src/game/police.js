import { Vehicle, wrap } from "./vehicles.js";
import { pushOut } from "./collide.js";
import { policeActive,canObserve,arrestPressure,heatStep,roadblockCandidate,sameFloor,flatDistance } from "./policeLogic.js";
import { nearestOnEdge } from "./trafficIntelligence.js";
import { FootOfficer,officerExitPoint } from "./footPolice.js";
import { shouldExit,footArrest } from "./policeLogic.js";

// Shortest path on the road graph (Dijkstra; the graph is a few thousand edges).
function route(net, fromNode, toNode) {
  const dist = new Map([[fromNode, 0]]),
    prev = new Map(),
    open = [[0, fromNode]];
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i;
    const [d, node] = open.splice(bi, 1)[0];
    if (node === toNode) break;
    if (d > (dist.get(node) ?? Infinity)) continue;
    for (const e of node.out) {
      const nd = d + e.length;
      if (nd < (dist.get(e.to) ?? Infinity)) {
        dist.set(e.to, nd);
        prev.set(e.to, e);
        open.push([nd, e.to]);
      }
    }
    if (open.length > 6000) break;
  }
  if(fromNode===toNode)return [];
  if (!prev.has(toNode)) return null;
  const path = [];
  for (let n = toNode; n !== fromNode; ) {
    const e = prev.get(n);
    path.unshift(e);
    n = e.from;
  }
  return path;
}

export class Police {
  constructor(game, network) {
    this.game = game;
    this.net = network;
    // Police may drive against one-way streets in pursuit.
    this.cars = [];this.officers=[];this.exits=new Map();
    this.heat = 0;
    this.calm = 0;
    this.spawnTimer = 0;
    this.blockTimer=0;this.scanTimer=0;this.lost=0;this.lastSeen=null;this.visible=false;this.arrest=0;this.retired=[];this.previous=null;
  }
  get stars() {
    return Math.min(4, Math.floor(this.heat));
  }
  crime(amount) {
    this.heat = Math.min(4.99, this.heat + amount);
    this.calm = 0;
    this.lost=0;
    const [x,y,z]=this.game.player.position;
    this.lastSeen={x,y,z};this.visible=true;this.scanTimer=.3;
  }
  clear() {
    this.heat=0;this.lost=0;this.visible=false;this.lastSeen=null;this.arrest=0;this.previous=null;
    for(const c of this.cars){this.cancelExit(c);this.retire(c);}
    this.cars=[];for(const o of this.officers)o.dispose();this.officers=[];
  }
  cancelExit(c){if(this.exits.has(c)){this.exits.delete(c);c.interaction=false;c.setDoor(0);}}
  retire(c){
    if(c.driver!=="police")return;
    c.driver=null;c.chase=null;c.roadblock=false;
    this.retired.push(c);
  }
  remove(c){
    const i=this.game.vehicles.indexOf(c);
    if(i>=0){c.dispose();this.game.vehicles.splice(i,1);}
  }
  // Sample solid geometry on the same level. Building interiors/walls hide
  // the player; the inexpensive scan runs only a few times a second.
  blocked(a,b){
    const d=flatDistance(a,b),n=Math.ceil(d/3);
    for(let i=1;i<n;i++){
      const f=i/n;
      if(pushOut(this.game.world,a.x+(b.x-a.x)*f,a.z+(b.z-a.z)*f,.25,{y:a.y+(b.y-a.y)*f}).hit)return true;
    }
    return false;
  }
  spawnAt(q,heading,block=false){
    const game=this.game;
    if(game.vehicles.some(v=>sameFloor(v,q)&&flatDistance(v,q)<10))return null;
    // A police car has a 4.9 x 1.86 m footprint: check the full length.
    for(const f of [-1.6,0,1.6]){
      if(pushOut(game.world,q.x+Math.sin(heading)*f,q.z-Math.cos(heading)*f,1,{y:q.y}).hit)return null;
    }
    const v=new Vehicle(game,"police");
    v.place(q.x,q.z,heading);v.y=q.y;v.sync(0);
    v.driver="police";v.roadblock=block;
    v.chase={timer:0,stuck:0,reverse:0,age:0};
    game.vehicles.push(v);this.cars.push(v);
    return v;
  }
  tryRoadblock(target){
    if(!target.inCar||target.speed<4)return false;
    const candidates=[];
    for(const e of this.net.near(target.x+target.fx*150,target.z+target.fz*150,75)){
      if(e.length<12||e.width<5||e.tags.junction==="roundabout")continue;
      for(let s=7;s<e.length-6;s+=12){
        const q=this.net.at(e,s);
        if(roadblockCandidate(target,q,e.width,this.game.vehicles))candidates.push(q);
      }
    }
    candidates.sort((a,b)=>Math.abs(flatDistance(target,a)-145)-Math.abs(flatDistance(target,b)-145));
    for(const q of candidates.slice(0,12)){
      if(this.spawnAt(q,Math.atan2(q.dx,-q.dz)+Math.PI/2,true))return true;
    }
    return false;
  }
  update(dt) {
    const game=this.game,player=game.player,[x,y,z]=player.position;
    const speed=player.vehicle?Math.hypot(player.vehicle.vx,player.vehicle.vz):
      this.previous?Math.hypot(x-this.previous.x,z-this.previous.z)/Math.max(dt,.001):0;
    this.previous={x,z};
    const heading=player.vehicle?.heading??player.heading;
    const target={x,y,z,speed,inCar:!!player.vehicle,fx:Math.sin(heading),fz:-Math.cos(heading)};
    for(const c of this.retired.slice()){
      if(c.driver){this.retired.splice(this.retired.indexOf(c),1);continue;}
      if(!c.interaction&&flatDistance(c,target)>180){this.remove(c);this.retired.splice(this.retired.indexOf(c),1);}
    }
    for(const c of this.cars.slice()){
      if(!policeActive(c)&&!c.interaction){
        if(c.driver==="police")this.retire(c);
        this.cars.splice(this.cars.indexOf(c),1);
      }else if(!c.interaction&&flatDistance(c,target)>500){
        this.remove(c);this.cars.splice(this.cars.indexOf(c),1);
      }
    }
    if(this.heat<=0){if(this.cars.length||this.officers.length)this.clear();return;}
    this.scanTimer-=dt;
    if(this.scanTimer<=0){
      this.scanTimer=.3;
      this.visible=[...this.cars,...this.officers].some(c=>canObserve(c,target,(a,b)=>this.blocked(a,b)));
    }
    if(this.visible){this.lastSeen={x,y,z};this.lost=0;}
    else this.lost+=dt;
    this.heat=heatStep(this.heat,this.lost,dt);
    if(this.stars===0){
      for(const c of this.cars){this.cancelExit(c);this.retire(c);}
      this.cars=[];for(const o of this.officers)o.dispose();this.officers=[];this.arrest=0;return;
    }
    const want=Math.min(5,this.stars+1);
    this.spawnTimer-=dt;this.blockTimer-=dt;
    // Dispatch near the last confirmed position, not the hidden player.
    const destination=this.lastSeen;
    if(destination&&this.lost<8&&this.cars.filter(c=>!c.roadblock).length+this.officers.length<want&&this.spawnTimer<=0){
      this.spawnTimer=2.5;
      for(let i=0;i<4;i++){
        const a=Math.random()*Math.PI*2;
        const hit=this.net.closest(destination.x+Math.cos(a)*150,destination.z+Math.sin(a)*150,60,e=>e.length>10);
        if(!hit)continue;
        const q=this.net.at(hit.edge,hit.s);
        if(flatDistance(q,target)<100||!sameFloor(q,destination))continue;
        if(this.spawnAt(q,Math.atan2(q.dx,-q.dz)))break;
      }
    }
    if(this.stars>=3&&this.visible&&this.blockTimer<=0&&this.cars.filter(c=>c.roadblock).length<2){
      this.blockTimer=12;this.tryRoadblock(target);
    }
    for(const c of [...this.cars]){
      if(this.exits.has(c)){
        const exit=this.exits.get(c);exit.time+=dt;c.setDoor(Math.min(1,exit.time/.2));
        if(c.wrecked||c.sinking||target.inCar||!officerExitPoint(game,c)){this.cancelExit(c);continue;}
        if(exit.time>=.65){
          const point=officerExitPoint(game,c);this.cancelExit(c);
          this.officers.push(new FootOfficer(game,c,point));this.retire(c);this.cars.splice(this.cars.indexOf(c),1);
        }
        continue;
      }
      if(c.interaction||!c.chase)continue;
      if(shouldExit(c,target,this.visible)&&officerExitPoint(game,c)){
        c.vx=c.vz=c.speed=c.yaw=0;c.interaction=true;this.exits.set(c,{time:0});continue;
      }
      if(!target.inCar&&this.visible&&sameFloor(c,target)&&flatDistance(c,target)<15&&!c.roadblock){
        c.drive({throttle:0,steer:0,handbrake:true},dt);continue;
      }
      if(c.roadblock){
        c.chase.age+=dt;
        if(Math.hypot(c.vx,c.vz)>.1)c.drive({throttle:0,steer:0,handbrake:true},dt);
        if(c.chase.age>35||flatDistance(c,target)>260||this.stars<3){c.roadblock=false;c.chase.timer=0;}
        continue;
      }
      if(destination)this.drive(c,dt,destination.x,destination.z,destination.y);
    }
    for(const o of [...this.officers]){
      if(flatDistance(o,target)>230){o.dispose();this.officers.splice(this.officers.indexOf(o),1);continue;}
      o.update(dt,destination,this.visible,this.stars);
    }
    this.arrest=target.inCar?arrestPressure(this.arrest,dt,target,this.cars,(a,b)=>this.blocked(a,b)):
      footArrest(this.arrest,dt,target,this.officers,(a,b)=>this.blocked(a,b));
  }
  drive(car, dt, px, pz, py) {
    const ch = car.chase;
    ch.timer -= dt;
    const d = Math.hypot(px - car.x, pz - car.z);
    let tx = px,
      tz = pz;
    const direct=Math.abs(car.y-py)<2&&d<35&&!this.blocked(car,{x:px,y:py,z:pz});
    if (!direct) {
      if (ch.timer <= 0) {
        ch.timer = 1.5;
        const nearLevel=(x,z,y)=>(e)=>{const q=nearestOnEdge(this.net,e,x,z);return q&&Math.abs(q.y-y)<2;};
        let from=this.net.closest(car.x,car.z,40,nearLevel(car.x,car.z,car.y));
        const to=this.net.closest(px,pz,100,nearLevel(px,pz,py));
        if (from) {
          // Route onwards in the direction the car is already facing.
          const q = this.net.at(from.edge, from.s),
            [fx, fz] = car.forward;
          if (q.dx * fx + q.dz * fz < 0 && from.edge.twin) from = { edge: from.edge.twin, s: from.edge.length - from.s };
        }
        const same=from&&to&&from.edge===to.edge&&to.s>=from.s;
        const path=from&&to?(same?[]:route(this.net,from.edge.to,to.edge.from)):null;
        ch.line = null;
        if (path) {
          // One polyline from the car's position along the route.
          const line = [[car.x, car.z]];
          const first = from.edge;
          for(let i=1;i<first.points.length;i++)if(first.cum[i]>from.s&&(!same||first.cum[i]<to.s))line.push(first.points[i]);
          for(const e of path)line.push(...e.points.slice(1));
          if(!same)for(let i=1;i<to.edge.points.length;i++)if(to.edge.cum[i]<to.s)line.push(to.edge.points[i]);
          const end=this.net.at(to.edge,to.s);line.push([end.x,end.z]);
          ch.line = line;
          ch.idx = 0;
        }
      }
      if(!ch.line){car.drive({throttle:0,steer:0,handbrake:true},dt);return;}
      if (ch.line) {
        const L = ch.line;
        // Advance to the nearest vertex, then aim ~14 m further along.
        let best = ch.idx,
          bestD = Infinity;
        for (let i = ch.idx; i < Math.min(L.length, ch.idx + 25); i++) {
          const dd = Math.hypot(L[i][0] - car.x, L[i][1] - car.z);
          if (dd < bestD) {
            bestD = dd;
            best = i;
          }
        }
        ch.idx = best;
        let i = best,
          left = 14;
        [tx, tz] = L[i];
        while (i < L.length - 1 && left > 0) {
          const seg = Math.hypot(L[i + 1][0] - L[i][0], L[i + 1][1] - L[i][1]);
          if (seg >= left) {
            const t = left / seg;
            tx = L[i][0] + (L[i + 1][0] - L[i][0]) * t;
            tz = L[i][1] + (L[i + 1][1] - L[i][1]) * t;
            break;
          }
          left -= seg;
          i++;
          [tx, tz] = L[i];
        }
      }
    }
    const want = Math.atan2(tx - car.x, -(tz - car.z)),
      diff = wrap(want - car.heading);
    let input = {
      steer: Math.max(-1, Math.min(1, diff * 2.2)),
      throttle: 1,
      handbrake: false,
    };
    // Corner speed: slow right down for sharp turns, flat out on straights.
    const a = Math.abs(diff),
      desired = d < 8 ? 3 : a > 0.9 ? 6 : a > 0.45 ? 10 : a > 0.2 ? 16 : 26;
    if(car.speed>desired+1)input.throttle=car.speed>desired+4?-1:0;
    if(d<4&&!this.game.player.vehicle&&this.visible){input.throttle=0;input.handbrake=true;}
    if(!this.visible&&d<6&&Math.abs(car.y-py)<2){input.throttle=0;input.handbrake=true;ch.stuck=0;car.drive(input,dt);return;}
    if (Math.abs(car.speed) < 1.2 && d > 8) ch.stuck += dt;
    else ch.stuck = 0;
    if (ch.stuck > 1.5) {
      ch.reverse = 1.2;
      ch.stuck = 0;
    }
    if (ch.reverse > 0) {
      ch.reverse -= dt;
      input = { steer: -input.steer, throttle: -1, handbrake: false };
    }
    car.drive(input, dt);
  }
}
