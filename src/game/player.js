import { personSprite, setPedFrame, gaitFrame, gaitState, PLAYER_LOOK } from "./pedSprites.js";
import { pushOut, inWater, pushOutVehicles } from "./collide.js";
import { surfaceHeight } from "../elevation.js";
import { locomotion,acceptedSpeed,advanceGait,playerGaitFrame } from "./locomotion.js";
import { MeleeState,meleeTarget,meleeBlocked,stepReaction,reactionFrame } from "./melee.js";
import { ACCESS_SPEED, accessPoint, approachPath, bodyDistance, accessTimeline,victimPose,shortestTurn,ACCESS_POSES } from "./vehicleAccess.js";
import { PED_LOOKS,POLICE_LOOK } from "./pedSprites.js";


export class Player {
  constructor(game, x, z) {
    this.game = game;
    this.x = x;
    this.z = z;
    this.y = game.world.terrain.heightAt(x, z);
    this.heading = 0;
    this.vehicle = null;
    this.health = 100;
    this.mesh = personSprite(PLAYER_LOOK);
    this.mesh.castShadow = true;
    game.view.scene.add(this.mesh);
    this.phase = 0;this.moveSpeed=0;this.walkCycle={gait:"idle",phase:0};
    this.dead = 0;
    this.access=null;
    this.melee=new MeleeState();this.hitStun=0;this.reaction=null;
  }
  get position() {
    return this.vehicle ? [this.vehicle.x, this.vehicle.y, this.vehicle.z] : [this.x, this.y, this.z];
  }
  clearAt(v,x,z){
    const world=this.game.world;
    const wall=pushOut(world,x,z,.36,{water:true,y:v.y});
    if(Math.hypot(wall.x-x,wall.z-z)>.08)return false;
    if(Math.abs(surfaceHeight(world,x,z,v.y)-v.y)>1.3)return false;
    const r=pushOutVehicles(this.game.vehicles.filter(c=>c!==v),x,z,v.y,.35);
    return Math.hypot(r.x-x,r.z-z)<.08;
  }
  nearestAccess(){
    if(this.access||this.vehicle)return null;
    const vehicles=this.game.vehicles.filter(v=>!v.wrecked&&!v.sinking&&!v.interaction&&Math.abs(v.y-this.y)<1.8&&Math.hypot(v.vx,v.vz)<=ACCESS_SPEED&&bodyDistance(v,this.x,this.z)<=2.6);
    vehicles.sort((a,b)=>bodyDistance(a,this.x,this.z)-bodyDistance(b,this.x,this.z));
    for(const v of vehicles){
      const path=approachPath(v,this.x,this.z,(x,z)=>this.clearAt(v,x,z));
      if(path)return {v,path};
    }
    return null;
  }
  enterNearest(){
    const target=this.nearestAccess();
    if(!target)return false;
    const {v,path}=target;
    const occupied=!!v.driver&&v.driver!=="player";
    this.resetMotion();v.interaction=true;v.vx=v.vz=v.speed=v.yaw=0;
    this.access={v,path,kind:occupied?"jack":"enter",time:0,origin:[v.x,v.z],heading:v.heading,ejected:false,stage:"approach",approachTime:0};
    return true;
  }
  exit(){
    const v=this.vehicle;
    if(!v||this.access||Math.hypot(v.vx,v.vz)>ACCESS_SPEED)return false;
    const [x,z]=accessPoint(v);
    if(!this.clearAt(v,x,z))return false;
    v.interaction=true;v.vx=v.vz=v.speed=v.yaw=0;
    this.access={v,kind:"exit",stage:"door",time:0,origin:[v.x,v.z],heading:v.heading,ejected:false};
    return true;
  }
  // Emergency removal bypasses the animation, e.g. wreck, water or respawn.
  forceExit(){
    const v=this.vehicle||this.access?.v;
    this.cancelAccess();
    if(this.vehicle&&v){
      const [x,z]=accessPoint(v,1);
      const r=pushOut(this.game.world,x,z,.35,{water:true,y:v.y});
      this.x=r.x;this.z=r.z;this.y=v.y;this.heading=v.heading;
      v.driver=null;v.ai=null;v.vx*=.3;v.vz*=.3;
    }
    this.vehicle=null;this.resetMotion();this.melee.cancel();this.hitStun=0;this.reaction=null;this.mesh.visible=true;setPedFrame(this.mesh,0);
    this.mesh.position.set(this.x,this.y,this.z);
  }
  cancelAccess(){
    const a=this.access;if(!a)return;
    a.v.interaction=false;a.v.setDoor(0);
    if(a.ejected&&a.victim)this.finishVictim(a);
    this.releaseVictim(a);this.access=null;
    if(a.ejected&&!this.vehicle){a.v.driver=null;a.v.ai=null;}
    this.mesh.visible=!this.vehicle;setPedFrame(this.mesh,0);
    if(!this.vehicle){
      const r=pushOutVehicles(this.game.vehicles,this.x,this.z,this.y,.35);
      const safe=pushOut(this.game.world,r.x,r.z,.35,{water:true,y:this.y});
      this.x=safe.x;this.z=safe.z;this.mesh.position.set(this.x,this.y,this.z);
    }
  }
  releaseVictim(a){if(a.victim){this.game.view.scene.remove(a.victim);a.victim.material.dispose();a.victim=null;}}
  finishVictim(a){
    const v=a.v,[ex,ez]=victimPose(v,1),r=pushOut(this.game.world,ex,ez,.35,{water:true,y:v.y});
    const b=pushOutVehicles(this.game.vehicles,r.x,r.z,v.y,.32),safe=pushOut(this.game.world,b.x,b.z,.32,{water:true,y:v.y});
    const y=surfaceHeight(this.game.world,safe.x,safe.z,v.y);
    if(Math.abs(y-v.y)<1.4&&Math.hypot(safe.x-ex,safe.z-ez)<2){
      const ped=this.game.peds.spawnFree(safe.x,safe.z);
      if(ped){ped.y=y;ped.heading=Math.atan2(safe.x-v.x,-(safe.z-v.z));ped.stagger=.35;ped.panic=4;ped.threat={x:this.x,z:this.z,vx:0,vz:0};const look=PED_LOOKS.indexOf(a.victimLook);if(look>=0)ped.look=look;}
    }
    this.releaseVictim(a);
  }
  updateAccess(dt){
    const a=this.access,v=a.v;
    if(v.wrecked||v.sinking||!this.game.vehicles.includes(v)||Math.hypot(v.x-a.origin[0],v.z-a.origin[1])>.45||Math.abs(Math.atan2(Math.sin(v.heading-a.heading),Math.cos(v.heading-a.heading)))>.18){
      this.cancelAccess();return;
    }
    if(a.stage==="approach"){
      a.approachTime+=dt;if(a.approachTime>5){this.cancelAccess();return;}
      const q=a.path[0],dx=q[0]-this.x,dz=q[1]-this.z,d=Math.hypot(dx,dz);
      if(d<.05){a.path.shift();if(!a.path.length)a.stage="align";return;}
      const step=Math.min(d,dt*4.2),x=this.x+dx/d*step,z=this.z+dz/d*step;
      if(!this.clearAt(v,x,z)){this.cancelAccess();return;}
      this.x=x;this.z=z;this.y=surfaceHeight(this.game.world,x,z,v.y);
      this.heading=shortestTurn(this.heading,Math.atan2(dx,-dz),dt*14);
      a.walkCycle=advanceGait(a.walkCycle||{gait:"idle",phase:0},step,dt);
      setPedFrame(this.mesh,playerGaitFrame(a.walkCycle));
      this.mesh.position.set(x,this.y,z);this.mesh.rotation.y=-this.heading;return;
    }
    const [ox,oz]=accessPoint(v),[ix,iz]=accessPoint(v,-v.spec.width*.3),inward=Math.atan2(ix-ox,-(iz-oz));
    if(!this.clearAt(v,ox,oz)){this.cancelAccess();return;}
    if(a.stage==="align"){
      this.heading=shortestTurn(this.heading,inward,dt*15);this.mesh.rotation.y=-this.heading;
      a.walkCycle=advanceGait(a.walkCycle||{gait:"idle",phase:0},0,dt,{turning:true});
      setPedFrame(this.mesh,playerGaitFrame(a.walkCycle));
      if(Math.abs(Math.atan2(Math.sin(inward-this.heading),Math.cos(inward-this.heading)))<.06){a.stage="door";a.time=0;}
      return;
    }
    a.time+=dt;const t=accessTimeline(a.kind,a.time);
    if(t.door>.1&&!a.doorOpened){a.doorOpened=true;this.game.events.emit("door",{vehicle:v});}
    v.setDoor(t.door);
    if(a.kind==="jack"&&a.time>=.34&&!a.ejected&&!a.victim){
      a.victimLook=v.driver==="police"?POLICE_LOOK:PED_LOOKS[(v.ai?.id||0)%PED_LOOKS.length];
      a.victim=personSprite(a.victimLook);this.game.view.scene.add(a.victim);
    }
    if(a.victim){
      const [ex,ez]=victimPose(v,t.victimProgress);
      a.victim.position.set(ex,v.y,ez);a.victim.rotation.y=-(inward+Math.PI);
      a.victim.visible=t.victimProgress>.22;
      setPedFrame(a.victim,t.victimProgress<.6?ACCESS_POSES.step:ACCESS_POSES.stumble);
    }
    if(t.eject&&!a.ejected){a.ejected=true;v.driver=null;v.ai=null;v.chase=null;this.game.events.emit("carjack",{vehicle:v});}
    if(a.victim&&t.victimProgress>=1)this.finishVictim(a);
    this.x=ox+(ix-ox)*t.slide;this.z=oz+(iz-oz)*t.slide;this.y=v.y;
    this.heading=inward+(a.kind==="exit"?Math.PI:0);
    this.mesh.position.set(this.x,this.y+Math.sin(t.slide*Math.PI)*.12,this.z);this.mesh.rotation.y=-this.heading;
    this.mesh.visible=t.slide<.76;setPedFrame(this.mesh,t.pose);
    if(!t.done)return;
    v.setDoor(0);this.game.events.emit("door",{vehicle:v});v.interaction=false;this.releaseVictim(a);this.access=null;
    if(a.kind==="exit"){
      this.vehicle=null;v.driver=null;v.ai=null;this.mesh.visible=true;
      this.x=ox;this.z=oz;this.mesh.position.set(ox,this.y,oz);this.mesh.rotation.y=-this.heading;
    }else{
      this.vehicle=v;v.driver="player";v.ai=null;v.chase=null;this.mesh.visible=false;
    }
    setPedFrame(this.mesh,0);
  }
  resetMotion(){this.moveSpeed=0;this.walkCycle={gait:"idle",phase:0};}
  update(input, dt) {
    const world = this.game.world;
    if(this.access||this.vehicle){this.melee.cancel();this.resetMotion();this.reaction=null;this.hitStun=0;}
    if(this.access){this.updateAccess(dt);if(!this.vehicle||this.access)return;}
    if (this.vehicle) {
      const v = this.vehicle;
      v.drive(input, dt);
      if (v.sinking > 2.5 || (v.wrecked && v.sinking)) {
        this.forceExit();
        this.x = v.x;
        this.z = v.z;
        this.mesh.position.set(this.x,this.y,this.z);
      }
      if (v.wrecked && !v.sinking) {
        this.forceExit();
        this.hurt(60);
      }
      return;
    }
    // On foot. Keys: left and right turn on the spot, up walks the way you
    // face, down steps backwards; Shift runs. The touch stick moves
    // screen-relative.
    this.hitStun=Math.max(0,this.hitStun-dt);stepReaction(this.game,this,dt);
    if(input.weaponCycle)this.melee.cycle(input.weaponCycle);
    const aimInput=this.melee.committed?{...input,turn:0,move:input.turn===undefined?0:input.move}:input;
    const motion=locomotion(this,aimInput,dt,{stunned:this.hitStun>0,attacking:!!this.melee.swing||!!input.attack});
    this.heading=motion.heading;this.moveSpeed=motion.moveSpeed*this.melee.movementScale;
    const oldX=this.x,oldZ=this.z,oldY=this.y;
    if(Math.abs(this.moveSpeed)>.001){
      const slope=world.terrain.slope(this.x,this.z,motion.mx,motion.mz);
      const distance=Math.abs(this.moveSpeed)*Math.max(.3,1-Math.max(0,slope)*1.3)*dt;
      const r=pushOut(world,this.x+motion.mx*distance,this.z+motion.mz*distance,.35,{water:true,y:this.y});
      const body=pushOutVehicles(this.game.vehicles,r.x,r.z,this.y,.35);
      const safe=pushOut(world,body.x,body.z,.35,{water:true,y:this.y});
      const nextY=surfaceHeight(world,safe.x,safe.z,this.y,true);
      // A correction that launches us across a wall or between storeys is
      // not accepted as movement. Tangential sliding remains possible.
      if(Math.hypot(safe.x-oldX,safe.z-oldZ)<distance+.20&&Math.abs(nextY-oldY)<.85){
        this.x=safe.x;this.z=safe.z;this.y=nextY;
      }
    }
    this.y=surfaceHeight(world,this.x,this.z,this.y,true);
    if(inWater(world,this.x,this.z)&&this.y<world.terrain.heightAt(this.x,this.z)+.5)this.hurt(dt*20);
    const moved=Math.hypot(this.x-oldX,this.z-oldZ);
    const progress=Math.max(0,(this.x-oldX)*motion.mx+(this.z-oldZ)*motion.mz);
    if(Math.abs(this.moveSpeed)>.001&&progress<Math.abs(this.moveSpeed)*dt*.15)this.moveSpeed=acceptedSpeed(this.moveSpeed,progress,dt);
    this.walkCycle=advanceGait(this.walkCycle,moved,dt,{back:motion.back,turning:motion.turning&&!this.melee.swing});
    this.melee.update(dt,input.attack&&this.hitStun<=0,weapon=>this.strike(weapon));
    setPedFrame(this.mesh,reactionFrame(this)??this.melee.frame??playerGaitFrame(this.walkCycle));
    this.mesh.position.set(this.x,this.y,this.z);
    this.mesh.rotation.set(0, -this.heading, 0);
  }
  strike(weapon){
    const game=this.game;
    const target=meleeTarget(this,[...game.peds.list,...(game.police?.officers||[])],weapon,(a,b)=>meleeBlocked(game,a,b));
    if(target){
      if(target.onFoot&&target.driver==="police")target.hit(weapon.damage,this,weapon);
      else game.peds.hit(target,weapon.damage,this,weapon);
      game.effects.meleeImpact(target.x,target.y,target.z,weapon.id,this.heading);
      game.events.emit("meleeHit",{weapon:weapon.id,target});
    }
    game.events.emit("meleeSwing",{weapon:weapon.id,hit:!!target});return !!target;
  }
  resolveCars() {
    if (this.vehicle || this.access?.stage==="door"||this.access?.stage==="align") return;
    const r = pushOutVehicles(this.game.vehicles, this.x, this.z, this.y, 0.35);
    if (r.x === this.x && r.z === this.z) return;
    const safe = pushOut(this.game.world, r.x, r.z, 0.35, { water: true, y: this.y });
    const y=surfaceHeight(this.game.world,safe.x,safe.z,this.y);
    if(Math.abs(y-this.y)>1.3||Math.hypot(safe.x-this.x,safe.z-this.z)>2)return;
    this.x = safe.x; this.z = safe.z;this.y=y;
    this.mesh.position.set(this.x, this.y, this.z);
  }
  hurt(n) {
    this.health = Math.max(0, this.health - n);
  }
}
