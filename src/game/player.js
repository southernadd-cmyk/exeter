import { personSprite, setPedFrame, gaitFrame, gaitState, PLAYER_LOOK } from "./pedSprites.js";
import { pushOut, inWater, pushOutVehicles } from "./collide.js";
import { surfaceHeight } from "../elevation.js";
import { wrap } from "./vehicles.js";
import { MeleeState,meleeTarget } from "./melee.js";
import { ACCESS_SPEED, accessPoint, approachPath, bodyDistance, accessTimeline } from "./vehicleAccess.js";

// On foot: turning rate (rad/s) and walking-backwards speed (m/s).
const TURN = 3.6,
  BACK = 2;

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
    this.phase = 0;
    this.dead = 0;
    this.access=null;
    this.melee=new MeleeState();
  }
  get position() {
    return this.vehicle ? [this.vehicle.x, this.vehicle.y, this.vehicle.z] : [this.x, this.y, this.z];
  }
  clearAt(v,x,z){
    const world=this.game.world;
    if(world.blocked(x,z,.36))return false;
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
    const occupied=(v.driver==="ai"&&v.ai)||v.driver==="police";
    v.interaction=true;v.vx=v.vz=v.speed=v.yaw=0;
    this.access={v,path,kind:occupied?"jack":"enter",time:0,origin:[v.x,v.z],ejected:false,stage:"approach"};
    return true;
  }
  exit(){
    const v=this.vehicle;
    if(!v||this.access||Math.hypot(v.vx,v.vz)>ACCESS_SPEED)return false;
    const [x,z]=accessPoint(v);
    if(!this.clearAt(v,x,z))return false;
    v.interaction=true;v.vx=v.vz=v.speed=v.yaw=0;
    this.access={v,kind:"exit",stage:"door",time:0,origin:[v.x,v.z],ejected:false};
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
    this.vehicle=null;this.melee.cancel();this.mesh.visible=true;setPedFrame(this.mesh,0);
    this.mesh.position.set(this.x,this.y,this.z);
  }
  cancelAccess(){
    const a=this.access;if(!a)return;
    a.v.interaction=false;a.v.setDoor(0);this.access=null;
    if(a.ejected&&!this.vehicle){a.v.driver=null;a.v.ai=null;}
    this.mesh.visible=!this.vehicle;setPedFrame(this.mesh,0);
    if(!this.vehicle){
      const r=pushOutVehicles(this.game.vehicles,this.x,this.z,this.y,.35);
      const safe=pushOut(this.game.world,r.x,r.z,.35,{water:true,y:this.y});
      this.x=safe.x;this.z=safe.z;this.mesh.position.set(this.x,this.y,this.z);
    }
  }
  updateAccess(dt){
    const a=this.access,v=a.v;
    if(v.wrecked||v.sinking||!this.game.vehicles.includes(v)||Math.hypot(v.x-a.origin[0],v.z-a.origin[1])>.45){
      this.cancelAccess();return;
    }
    if(a.stage==="approach"){
      const q=a.path[0],dx=q[0]-this.x,dz=q[1]-this.z,d=Math.hypot(dx,dz);
      if(d<.05){a.path.shift();if(!a.path.length)a.stage="door";return;}
      const step=Math.min(d,dt*4.2),x=this.x+dx/d*step,z=this.z+dz/d*step;
      if(!this.clearAt(v,x,z)){this.cancelAccess();return;}
      this.x=x;this.z=z;this.y=surfaceHeight(this.game.world,x,z,v.y);
      this.heading=Math.atan2(dx,-dz);this.phase+=step;
      setPedFrame(this.mesh,gaitFrame(this.phase,"walk"));
      this.mesh.position.set(x,this.y,z);this.mesh.rotation.y=-this.heading;
      return;
    }
    a.time+=dt;
    const t=accessTimeline(a.kind,a.time),[ox,oz]=accessPoint(v),[ix,iz]=accessPoint(v,-v.spec.width*.3);
    if(!this.clearAt(v,ox,oz)){this.cancelAccess();return;}
    v.setDoor(t.door);
    if(t.eject&&!a.ejected){
      a.ejected=true;
      const [ex,ez]=accessPoint(v,1.8);
      const r=pushOut(this.game.world,ex,ez,.35,{water:true,y:v.y});
      const ped=this.game.peds.spawnFree(r.x,r.z);
      if(ped){ped.y=v.y;ped.panic=4;}
      v.driver=null;v.ai=null;v.chase=null;
      this.game.events.emit("carjack",{vehicle:v});
    }
    this.x=ox+(ix-ox)*t.slide;this.z=oz+(iz-oz)*t.slide;this.y=v.y;
    this.heading=Math.atan2(ix-ox,-(iz-oz))+(a.kind==="exit"?Math.PI:0);
    this.mesh.position.set(this.x,this.y,this.z);this.mesh.rotation.y=-this.heading;
    this.mesh.visible=t.slide<.85;
    setPedFrame(this.mesh,t.door>0?9+Math.min(2,Math.floor(t.slide*3)):0);
    if(!t.done)return;
    v.setDoor(0);v.interaction=false;this.access=null;
    if(a.kind==="exit"){
      this.vehicle=null;v.driver=null;v.ai=null;this.mesh.visible=true;
      this.x=ox;this.z=oz;this.mesh.position.set(ox,this.y,oz);this.heading=v.heading;
    }else{
      this.vehicle=v;v.driver="player";v.ai=null;v.chase=null;this.mesh.visible=false;
    }
    setPedFrame(this.mesh,0);
  }
  update(input, dt) {
    const world = this.game.world;
    if(this.access||this.vehicle)this.melee.cancel();
    if(this.access){this.updateAccess(dt);return;}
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
    if(input.weaponCycle)this.melee.cycle(input.weaponCycle);
    let mx = 0,
      mz = 0,
      back = false;
    if (input.turn !== undefined) {
      this.heading = wrap(this.heading + input.turn * TURN * dt);
      if (input.move) {
        back = input.move < 0;
        mx = Math.sin(this.heading) * Math.sign(input.move);
        mz = -Math.cos(this.heading) * Math.sign(input.move);
      }
    } else {
      mx = input.x;
      mz = input.z;
    }
    const oldX=this.x,oldZ=this.z;
    const l = Math.hypot(mx, mz);
    if (l > 0) {
      mx /= l;
      mz /= l;
      const speed = this.melee.swing?1.4:back ? BACK : input.run ? 7 : 3.2;
      const slope = world.terrain.slope(this.x, this.z, mx, mz);
      const s = speed * (1 - Math.max(0, slope) * 1.5);
      const r = pushOut(world, this.x + mx * s * dt, this.z + mz * s * dt, 0.35, { water: true, y: this.y });
      const body = pushOutVehicles(this.game.vehicles, r.x, r.z, this.y, 0.35);
      const safe = pushOut(world, body.x, body.z, 0.35, { water: true, y: this.y });
      this.x = safe.x;
      this.z = safe.z;
      if (input.turn === undefined) {
        const target = Math.atan2(mx, -mz);
        this.heading = wrap(this.heading + wrap(target - this.heading) * Math.min(1, dt * 14));
      }
    }
    this.y = surfaceHeight(world, this.x, this.z, this.y);
    if (inWater(world, this.x, this.z) && this.y < world.terrain.heightAt(this.x, this.z) + 0.5) this.hurt(dt * 20);
    const moved=Math.hypot(this.x-oldX,this.z-oldZ);
    this.phase+=back?-moved:moved;
    this.melee.update(dt,input.attack,weapon=>this.strike(weapon));
    setPedFrame(this.mesh,this.melee.frame??gaitFrame(this.phase,gaitState(moved,dt)));
    this.mesh.position.set(this.x,this.y,this.z);
    this.mesh.rotation.set(0, -this.heading, 0);
  }
  strike(weapon){
    const game=this.game;
    const target=meleeTarget(this,game.peds.list,weapon,(a,b)=>{
      const d=Math.hypot(a.x-b.x,a.z-b.z),n=Math.ceil(d/.25);
      for(let i=1;i<n;i++){
        const f=i/n,x=a.x+(b.x-a.x)*f,z=a.z+(b.z-a.z)*f;
        if(pushOut(game.world,x,z,.12,{y:a.y}).hit)return true;
        const r=pushOutVehicles(game.vehicles,x,z,a.y,.12);
        if(Math.hypot(r.x-x,r.z-z)>.03)return true;
      }
      return false;
    });
    if(target){
      game.peds.hit(target,weapon.damage,this);
      game.effects.meleeImpact(target.x,target.y,target.z);
      game.events.emit("meleeHit",{weapon:weapon.id,target});
    }
    game.events.emit("meleeSwing",{weapon:weapon.id,hit:!!target});
  }
  resolveCars() {
    if (this.vehicle || this.access?.stage==="door") return;
    const r = pushOutVehicles(this.game.vehicles, this.x, this.z, this.y, 0.35);
    if (r.x === this.x && r.z === this.z) return;
    const safe = pushOut(this.game.world, r.x, r.z, 0.35, { water: true, y: this.y });
    this.x = safe.x; this.z = safe.z;
    this.y = surfaceHeight(this.game.world, this.x, this.z, this.y);
    this.mesh.position.set(this.x, this.y, this.z);
  }
  hurt(n) {
    this.health = Math.max(0, this.health - n);
  }
}
