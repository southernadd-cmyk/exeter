import { pushOut,pushOutVehicles } from "./collide.js";
import {surfaceHeight} from "../elevation.js";
// Arcade melee: fictional game balance.
export const SWING_START=49,SWING_POSES=6;
export const REACTION={flinch:67,stumble:68,fall:69,rise:70};
export const MELEE=[
  {id:"fists",name:"Fists",reach:1.35,damage:18,cycle:.46,windup:.13,arc:.66,stun:.23},
  {id:"bat",name:"Baseball bat",reach:1.95,damage:36,cycle:.78,windup:.25,arc:.48,stun:.36},
  {id:"crowbar",name:"Crowbar",reach:1.65,damage:44,cycle:.88,windup:.27,arc:.62,stun:.42}
];
export function meleeTarget(actor,targets,weapon,blocked=()=>false){
  const fx=Math.sin(actor.heading),fz=-Math.cos(actor.heading);
  let best=null,score=Infinity;
  for(const target of targets){
    if(target===actor||target.knocked>0||target.vehicle||target.access||target.health===0||Math.abs(target.y-actor.y)>1.25)continue;
    const dx=target.x-actor.x,dz=target.z-actor.z,d=Math.hypot(dx,dz);
    const facing=(dx*fx+dz*fz)/(d||1);
    if(d<.001||d>weapon.reach||facing<(weapon.arc??.58)||blocked(actor,target))continue;
    const priority=d+(1-facing)*.65;
    if(priority<score){best=target;score=priority;}
  }
  return best;
}
export class MeleeState{
  constructor(owned=null){this.slot=0;this.elapsed=0;this.swing=null;this.hitPause=0;this.owned=new Set(owned===null?MELEE.map(w=>w.id):["fists",...owned.filter(id=>MELEE.some(w=>w.id===id))]);}
  get weapon(){return MELEE[this.slot];}
  cycle(step){if(this.swing)return false;for(let i=0;i<MELEE.length;i++){this.slot=(this.slot+Math.sign(step)+MELEE.length)%MELEE.length;if(this.owned.has(this.weapon.id))return true;}return false;}
  acquire(id){if(!MELEE.some(w=>w.id===id)||this.owned.has(id))return false;this.owned.add(id);if(!this.swing)this.slot=MELEE.findIndex(w=>w.id===id);return true;}
  cancel(){this.swing=null;this.elapsed=0;this.hitPause=0;}
  get committed(){return !!this.swing&&this.elapsed>=this.swing.windup*.55;}
  get movementScale(){return !this.swing?1:this.elapsed<this.swing.windup?.65:this.elapsed<this.swing.windup+.10?.18:.5;}
  update(dt,held,onStrike){
    if(this.hitPause>0){this.hitPause=Math.max(0,this.hitPause-dt);return;}
    if(!this.swing&&held){this.swing=this.weapon;this.elapsed=0;}
    if(!this.swing)return;
    const swing=this.swing,before=this.elapsed;this.elapsed+=dt;
    if(before<swing.windup&&this.elapsed>=swing.windup){
      const hit=onStrike(swing);
      if(this.swing!==swing)return;
      if(hit===true)this.hitPause=swing.id==="fists"?.035:.055;
    }
    if(this.elapsed>=swing.cycle)this.cancel();
  }
  get frame(){
    if(!this.swing)return null;
    const w=this.swing,t=this.elapsed;
    const pose=t<w.windup*.5?0:t<w.windup?1:t<w.windup+.065?2:t<w.windup+.14?3:t<w.cycle*.86?4:5;
    return SWING_START+MELEE.indexOf(w)*SWING_POSES+pose;
  }
}

export function meleeBlocked(game,a,b){
  const d=Math.hypot(a.x-b.x,a.z-b.z),n=Math.ceil(d/.25);
  for(let i=1;i<n;i++){
    const f=i/n,x=a.x+(b.x-a.x)*f,z=a.z+(b.z-a.z)*f;
    if(pushOut(game.world,x,z,.12,{y:a.y}).hit)return true;
    const r=pushOutVehicles(game.vehicles,x,z,a.y,.12);
    if(Math.hypot(r.x-x,r.z-z)>.03)return true;
  }
  return false;
}

export function beginReaction(target,source,weapon,stun){
  const dx=target.x-(source?.x??target.x-Math.sin(target.heading||0)),dz=target.z-(source?.z??target.z+Math.cos(target.heading||0)),len=Math.hypot(dx,dz)||1;
  target.reaction={time:0,duration:stun,dx:dx/len,dz:dz/len,strength:weapon?.id==="fists"?1.1:weapon?1.7:.8};
}
export function stepReaction(game,target,dt){
  const r=target.reaction;if(!r)return;
  const step=r.strength*Math.max(0,1-r.time/.15)*dt;r.time+=dt;
  if(step>0){
    const x=target.x+r.dx*step,z=target.z+r.dz*step;
    const a=pushOut(game.world,x,z,.32,{water:true,y:target.y});
    const b=pushOutVehicles(game.vehicles,a.x,a.z,target.y,.32);
    const c=pushOut(game.world,b.x,b.z,.32,{water:true,y:target.y});
    const y=surfaceHeight(game.world,c.x,c.z,target.y);
    if(Math.hypot(c.x-target.x,c.z-target.z)<=step+.04&&Math.abs(y-target.y)<.5){target.x=c.x;target.z=c.z;target.y=y;}
  }
  if(r.time>=r.duration)target.reaction=null;
}
export function reactionFrame(actor){
  if(actor.knocked>0){
    if(actor.knockedInitial-actor.knocked<.18)return REACTION.fall;
    if(actor.knocked<.28)return REACTION.rise;
    return 21;
  }
  if(actor.reaction)return actor.reaction.time<.12?REACTION.flinch:REACTION.stumble;
  return null;
}
