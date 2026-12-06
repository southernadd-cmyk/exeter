import { Vehicle, wrap } from "./vehicles.js";
import { pushOut,pushOutVehicles } from "./collide.js";
import {missionRoute} from "./navigation.js";
import {trafficControls,stoppingSpeed} from "./trafficMotion.js";
import {accessTimeline} from "./vehicleAccess.js";
import { policeActive,canObserve,arrestPressure,heatStep,roadblockCandidate,sameFloor,flatDistance } from "./policeLogic.js";
import { nearestOnEdge } from "./trafficIntelligence.js";
import { FootOfficer,officerExitPoint } from "./footPolice.js";
import { shouldExit,footArrest,searchGoals,policeGoal,advanceLine,dispatchNeeded } from "./policeLogic.js";

export class Police {
  constructor(game, network) {
    this.game = game;
    this.net = network;
    // Police may drive against one-way streets in pursuit.
    this.cars = [];this.officers=[];this.exits=new Map();
    this.heat = 0;
    this.calm = 0;
    this.spawnTimer = 0;
    this.blockTimer=0;this.scanTimer=0;this.lost=0;this.lastSeen=null;this.visible=false;this.arrest=0;this.retired=[];this.previous=null;this.searchTimer=0;this.searchRound=0;this.sightingGrace=0;
  }
  get stars() {
    return Math.min(4, Math.floor(this.heat));
  }
  crime(amount) {
    this.heat = Math.min(4.99, this.heat + amount);
    this.calm = 0;
    this.lost=0;
    const [x,y,z]=this.game.player.position;
    this.lastSeen={x,y,z};this.sightingGrace=1.2;this.visible=true;this.scanTimer=0;this.searchTimer=0;
  }
  clear() {
    this.heat=0;this.lost=0;this.visible=false;this.lastSeen=null;this.arrest=0;this.previous=null;this.sightingGrace=0;this.searchTimer=0;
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
    const d=flatDistance(a,b),n=Math.ceil(d/.8);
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
    const target={x,y,z,speed,inCar:!!player.vehicle,access:!!player.access,fx:Math.sin(heading),fz:-Math.cos(heading)};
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
    this.scanTimer-=dt;this.sightingGrace=Math.max(0,this.sightingGrace-dt);
    if(this.scanTimer<=0){
      this.scanTimer=.3;
      const seen=[...this.cars,...this.officers].some(c=>canObserve(c,target,(a,b)=>this.blocked(a,b)));
      this.visible=seen;
      if(seen){this.lastSeen={x,y,z};this.searchTimer=0;}
    }
    if(this.visible||this.sightingGrace>0)this.lost=0;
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
    this.searchTimer-=dt;
    if(!this.visible&&destination&&this.searchTimer<=0){
      this.searchTimer=4.5;
      const units=[...this.cars.filter(c=>!c.roadblock),...this.officers];
      if(units.length){const n=this.searchRound++%units.length,ordered=[...units.slice(n),...units.slice(0,n)];
        const goals=searchGoals(this.net,destination,ordered);ordered.forEach((u,i)=>{u.searchGoal=goals[i];if(u.chase)u.chase.timer=0;else u.routeTimer=0;});}
    }
    if(destination&&this.lost<8&&dispatchNeeded(this.cars,this.officers,this.stars,target.inCar)&&this.spawnTimer<=0){
      this.spawnTimer=2.5;
      for(let i=0;i<4;i++){
        const a=Math.random()*Math.PI*2;
        const hit=this.net.closest(destination.x+Math.cos(a)*150,destination.z+Math.sin(a)*150,60,e=>e.length>10);
        if(!hit)continue;
        const q=this.net.at(hit.edge,hit.s);
        if(flatDistance(q,destination)<95||!sameFloor(q,destination))continue;
        if(this.spawnAt(q,Math.atan2(q.dx,-q.dz)))break;
      }
    }
    if(this.stars>=3&&this.visible&&this.blockTimer<=0&&this.cars.filter(c=>c.roadblock).length<2){
      this.blockTimer=12;this.tryRoadblock(target);
    }
    for(const c of [...this.cars]){
      if(this.exits.has(c)){
        const exit=this.exits.get(c);exit.time+=dt;c.setDoor(accessTimeline("exit",exit.time).door);
        if(c.wrecked||c.sinking||!officerExitPoint(game,c)){this.cancelExit(c);continue;}
        if(exit.time>=.98){
          const point=officerExitPoint(game,c);this.cancelExit(c);
          this.officers.push(new FootOfficer(game,c,point));this.retire(c);this.cars.splice(this.cars.indexOf(c),1);
        }
        continue;
      }
      if(c.interaction||!c.chase)continue;
      if(shouldExit(c,target,this.visible)&&officerExitPoint(game,c)){
        c.vx=c.vz=c.speed=c.yaw=0;c.interaction=true;this.exits.set(c,{time:0});continue;
      }
      if(!target.inCar&&this.visible&&sameFloor(c,target)&&flatDistance(c,target)<15&&!c.roadblock&&officerExitPoint(game,c)){
        c.drive({throttle:0,steer:0,serviceBrake:1},dt);continue;
      }
      if(c.roadblock){
        c.chase.age+=dt;
        if(Math.hypot(c.vx,c.vz)>.1)c.drive({throttle:0,steer:0,handbrake:true},dt);
        if(c.chase.age>35||flatDistance(c,target)>260||this.stars<3){c.roadblock=false;c.chase.timer=0;}
        continue;
      }
      const goal=policeGoal(c,destination,this.visible);
      if(goal)this.drive(c,dt,goal.x,goal.z,goal.y);
    }
    for(const o of [...this.officers]){
      if(flatDistance(o,target)>230){o.dispose();this.officers.splice(this.officers.indexOf(o),1);continue;}
      const goal=policeGoal(o,destination,this.visible);
      o.update(dt,goal,this.visible,this.stars);
    }
    this.arrest=target.inCar?arrestPressure(this.arrest,dt,target,this.cars,(a,b)=>this.blocked(a,b)):
      footArrest(this.arrest,dt,target,this.officers,(a,b)=>this.blocked(a,b));
  }
  drive(car,dt,px,pz,py){
    const ch=car.chase,d=Math.hypot(px-car.x,pz-car.z);
    ch.timer-=dt;
    let goal={x:px,z:pz};
    const direct=Math.abs(car.y-py)<1.6&&d<25&&!this.blocked(car,{x:px,y:py,z:pz});
    if(!direct){
      if(ch.timer<=0){
        ch.timer=1.5;
        ch.line=missionRoute(this.net,[car.x,car.y,car.z],[px,pz],{targetY:py});
        ch.idx=0;
      }
      const next=advanceLine(ch.line,car.x,car.z,ch.idx||0,Math.max(4,Math.min(12,4+car.speed*.4)));
      if(!next||ch.line.length<2){car.drive({throttle:0,steer:0,serviceBrake:1},dt);return;}
      goal=next;ch.idx=next.index;
    }
    const [fx,fz]=car.forward;
    let desired=Math.min(27,stoppingSpeed(d-2,6));
    for(const other of this.game.vehicles){
      if(other===car||!sameFloor(car,other)||other===this.game.player.vehicle)continue;
      const dx=other.x-car.x,dz=other.z-car.z,along=dx*fx+dz*fz,side=Math.abs(dx*fz-dz*fx);
      if(along>0&&along<45&&side<(car.spec.width+other.spec.width)/2+.2){
        const gap=along-(car.spec.length+other.spec.length)/2-1;
        desired=Math.min(desired,stoppingSpeed(gap,5)+Math.max(0,other.speed||0));
      }
    }
    if(!this.visible&&d<3&&Math.abs(car.y-py)<1.6)desired=0;
    if(this.visible&&!this.game.player.vehicle&&d<10&&officerExitPoint(this.game,car))desired=0;
    let input=trafficControls(car,goal,desired);
    ch.stuck=desired>2&&Math.abs(car.speed)<.7?(ch.stuck||0)+dt:0;
    if(ch.stuck>2){ch.reverse=.65;ch.stuck=0;ch.timer=0;}
    if(ch.reverse>0){
      ch.reverse-=dt;
      const x=car.x-fx*(car.spec.length/2+1.5),z=car.z-fz*(car.spec.length/2+1.5);
      const r=pushOut(this.game.world,x,z,car.radius,{y:car.y});
      const b=pushOutVehicles(this.game.vehicles.filter(v=>v!==car),x,z,car.y,car.radius);
      input=!r.hit&&Math.hypot(b.x-x,b.z-z)<.05?{steer:-input.steer,throttle:-.4,serviceBrake:car.speed<-2?1:0}:{steer:0,throttle:0,serviceBrake:1};
    }
    car.drive(input,dt);
  }
}
