import { pushOut,pushOutVehicles } from "./collide.js";
// Arcade melee: fictional game balance, not real-world weapon physics.
export const MELEE=[
  {id:"fists",name:"Fists",reach:1.35,damage:18,cycle:.46,windup:.13},
  {id:"bat",name:"Baseball bat",reach:1.95,damage:36,cycle:.78,windup:.25},
  {id:"crowbar",name:"Crowbar",reach:1.65,damage:44,cycle:.88,windup:.27}
];
export function meleeTarget(actor,targets,weapon,blocked=()=>false){
  const fx=Math.sin(actor.heading),fz=-Math.cos(actor.heading);
  let best=null,score=Infinity;
  for(const target of targets){
    if(target===actor||target.knocked>0||Math.abs(target.y-actor.y)>1.5)continue;
    const dx=target.x-actor.x,dz=target.z-actor.z,d=Math.hypot(dx,dz);
    if(d<.001||d>weapon.reach||(dx*fx+dz*fz)/d<.58||blocked(actor,target))continue;
    if(d<score){best=target;score=d;}
  }
  return best;
}
export class MeleeState{
  constructor(owned=null){this.slot=0;this.elapsed=0;this.swing=null;this.owned=new Set(owned===null?MELEE.map(w=>w.id):["fists",...owned.filter(id=>MELEE.some(w=>w.id===id))]);}
  get weapon(){return MELEE[this.slot];}
  cycle(step){if(this.swing)return false;for(let i=0;i<MELEE.length;i++){this.slot=(this.slot+Math.sign(step)+MELEE.length)%MELEE.length;if(this.owned.has(this.weapon.id))return true;}return false;}
  acquire(id){if(!MELEE.some(w=>w.id===id)||this.owned.has(id))return false;this.owned.add(id);if(!this.swing)this.slot=MELEE.findIndex(w=>w.id===id);return true;}
  cancel(){this.swing=null;this.elapsed=0;}
  update(dt,held,onStrike){
    if(!this.swing&&held){this.swing=this.weapon;this.elapsed=0;}
    if(!this.swing)return;
    const before=this.elapsed;this.elapsed+=dt;
    if(before<this.swing.windup&&this.elapsed>=this.swing.windup)onStrike(this.swing);
    if(this.elapsed>=this.swing.cycle)this.cancel();
  }
  get frame(){
    if(!this.swing)return null;
    const pose=this.elapsed<this.swing.windup?0:this.elapsed<this.swing.windup+.12?1:2;
    return 12+MELEE.indexOf(this.swing)*3+pose;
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
