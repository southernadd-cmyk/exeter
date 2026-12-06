// Fictional pedestrian combat personalities and bounded encounters.
import { MeleeState,meleeTarget,meleeBlocked,beginReaction } from "./melee.js";
import { pushOut,pushOutVehicles } from "./collide.js";
import { surfaceHeight } from "../elevation.js";
export function temperament(random=Math.random){
  const r=random();
  return r<.65?"timid":r<.91?"defensive":"tough";
}
export function retaliation(p,armed,active){
  return p.temperament!=="timid"&&p.health>25&&active<3&&(!armed||p.temperament==="tough");
}
export function disengage(p,player){
  return !!player.vehicle||Math.abs(p.y-player.y)>1.8||Math.hypot(p.x-player.x,p.z-player.z)>15||player.health<=0;
}
export function startFight(p){
  p.fight={life:14,delay:.35,melee:new MeleeState(),stuck:0};
  p.panic=0;p.crossing=null;p.free=true;
}
export function stopFight(p){
  p.fight=null;p.attackFrame=null;p.panic=5;p.free=true;
}
export function updateFight(p,player,game,dt){
  const f=p.fight;
  f.life-=dt;f.delay=Math.max(0,f.delay-dt);
  if(f.life<=0||disengage(p,player)){stopFight(p);return;}
  const dx=player.x-p.x,dz=player.z-p.z,d=Math.hypot(dx,dz);
  if(!f.melee.swing){
    p.heading=Math.atan2(dx,-dz);
    if(d>1.08){
      const step=Math.min(d-1.08,dt*3.2),x=p.x+dx/d*step,z=p.z+dz/d*step;
      const r=pushOut(game.world,x,z,.32,{water:true,y:p.y});
      const b=pushOutVehicles(game.vehicles,r.x,r.z,p.y,.32);
      const safe=pushOut(game.world,b.x,b.z,.32,{water:true,y:p.y});
      const y=surfaceHeight(game.world,safe.x,safe.z,p.y);
      const moved=Math.hypot(safe.x-p.x,safe.z-p.z);
      if(Math.abs(y-p.y)<.7){p.x=safe.x;p.z=safe.z;p.y=y;}
      f.stuck=moved<step*.15?f.stuck+dt:0;
      if(f.stuck>2){stopFight(p);return;}
    }
  }
  const ready=f.delay<=0&&d<=1.3&&!player.access&&!meleeBlocked(game,p,player);
  f.melee.update(dt,ready,weapon=>{
    if(!player.vehicle&&!player.access&&meleeTarget(p,[player],weapon,(a,b)=>meleeBlocked(game,a,b))){
      player.hurt(p.temperament==="tough"?12:8);
      player.melee.cancel();player.hitStun=.23;beginReaction(player,p,weapon,.23);
      game.effects.meleeImpact(player.x,player.y,player.z,weapon.id,p.heading);
      game.events.emit("npcMeleeHit",{ped:p,weapon:weapon.id});f.delay=.5;return true;
    }
    f.delay=.5;
  });
  p.attackFrame=f.melee.frame;
}
