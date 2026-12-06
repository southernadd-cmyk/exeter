// Foot patrol simulation. Officers use the same mapped walking network and
// arcade melee obstruction rules as the player, not a straight-line teleport.
import { personSprite,setPedFrame,gaitFrame,gaitState,POLICE_LOOK,KNOCKED_FRAME } from "./pedSprites.js";
import { pushOut,pushOutVehicles } from "./collide.js";
import { surfaceHeight } from "../elevation.js";
import { MeleeState,meleeTarget,meleeBlocked,beginReaction,stepReaction,reactionFrame } from "./melee.js";
import { missionRoute } from "./navigation.js";
import { flatDistance,sameFloor } from "./policeLogic.js";
import { accessPoint,shortestTurn } from "./vehicleAccess.js";
export class FootOfficer{
  constructor(game,car,point){
    this.game=game;this.car=car;this.x=point[0];this.z=point[1];this.y=car.y;
    this.heading=car.heading;this.driver="police";this.onFoot=true;this.vx=0;this.vz=0;
    this.health=100;this.knocked=0;this.stagger=0;this.phase=0;this.routeTimer=0;this.path=[];
    this.melee=new MeleeState();this.melee.slot=1;this.cooldown=.5;
    this.mesh=personSprite(POLICE_LOOK);game.view.scene.add(this.mesh);this.sync(0,0);
  }
  sync(moved,dt){
    this.phase+=moved;this.mesh.position.set(this.x,this.y,this.z);this.mesh.rotation.y=-this.heading;
    setPedFrame(this.mesh,reactionFrame(this)??this.melee.frame??gaitFrame(this.phase,gaitState(moved,dt)));
  }
  dispose(){this.game.view.scene.remove(this.mesh);this.mesh.material.dispose();}
  hit(damage,source,weapon){
    if(this.knocked>0)return;
    this.health=Math.max(0,this.health-damage);this.melee.cancel();this.stagger=weapon?.stun??.4;beginReaction(this,source,weapon,this.stagger);
    if(this.health===0){this.knocked=this.knockedInitial=12;this.stagger=0;}
  }
  update(dt,destination,visible,stars){
    const game=this.game,player=game.player;
    this.cooldown=Math.max(0,this.cooldown-dt);this.vx=this.vz=0;stepReaction(game,this,dt);
    if(this.knocked>0){this.knocked=Math.max(0,this.knocked-dt);if(!this.knocked){this.health=65;this.stagger=1;}this.sync(0,dt);return;}
    if(this.stagger>0){this.stagger-=dt;this.sync(0,dt);return;}
    if(!destination){this.melee.cancel();this.sync(0,dt);return;}
    const oldX=this.x,oldZ=this.z,d=flatDistance(this,destination);
    const close=visible&&!player.vehicle&&sameFloor(this,player)&&flatDistance(this,player)<1.65&&!meleeBlocked(game,this,player);
    if(!visible&&this.melee.swing)this.melee.cancel();
    // At one star, officers primarily arrest; higher heat permits truncheon attacks.
    const strike=close&&stars>=2&&this.cooldown<=0&&!player.access&&player.health>0;
    if(!this.melee.swing){
      if(close)this.heading=shortestTurn(this.heading,Math.atan2(player.x-this.x,-(player.z-this.z)),dt*12);
      else if(d>1.4){
        let goal=destination;
        this.routeTimer-=dt;
        if(!sameFloor(this,destination)||game.police.blocked(this,destination)){
          if(this.routeTimer<=0){
            this.routeTimer=1.3;
            this.path=missionRoute(game.walk,[this.x,this.y,this.z],[destination.x,destination.z],{targetY:destination.y}).slice(1);
          }
          while(this.path.length&&Math.hypot(this.path[0][0]-this.x,this.path[0][1]-this.z)<1.2)this.path.shift();
          goal=this.path.length?{x:this.path[0][0],z:this.path[0][1]}:null;
        }
        if(goal){
          const dx=goal.x-this.x,dz=goal.z-this.z,len=Math.hypot(dx,dz);
          if(len>.01){
            this.heading=shortestTurn(this.heading,Math.atan2(dx,-dz),dt*12);
            const step=Math.min(len,Math.max(0,d-(visible&&!player.vehicle?1.2:.4)),dt*(visible?4.7:2.3)),x=this.x+dx/len*step,z=this.z+dz/len*step;
            const r=pushOut(game.world,x,z,.32,{water:true,y:this.y});
            const b=pushOutVehicles(game.vehicles,r.x,r.z,this.y,.32);
            const q=pushOut(game.world,b.x,b.z,.32,{water:true,y:this.y});
            const y=surfaceHeight(game.world,q.x,q.z,this.y);
            if(Math.abs(y-this.y)<.8&&Math.hypot(q.x-this.x,q.z-this.z)<=step+.12&&!game.police.officers.some(o=>o!==this&&sameFloor(o,this)&&Math.hypot(o.x-q.x,o.z-q.z)<.55&&Math.hypot(o.x-q.x,o.z-q.z)<Math.hypot(o.x-this.x,o.z-this.z))){this.x=q.x;this.z=q.z;this.y=y;}
          }
        }
      }
    }
    this.melee.update(dt,strike,weapon=>{
      if(visible&&!player.vehicle&&!player.access&&player.health>0&&meleeTarget(this,[player],{...weapon,reach:1.65},(a,b)=>meleeBlocked(game,a,b))){
        player.hurt(13);player.melee.cancel();player.hitStun=.3;beginReaction(player,this,weapon,.3);
        game.effects.meleeImpact(player.x,player.y,player.z,weapon.id,this.heading);game.events.emit("npcMeleeHit",{ped:this,weapon:weapon.id});this.cooldown=1.1;return true;
      }
      this.cooldown=1.1;
    });
    this.vx=(this.x-oldX)/Math.max(dt,.001);this.vz=(this.z-oldZ)/Math.max(dt,.001);
    this.sync(Math.hypot(this.x-oldX,this.z-oldZ),dt);
  }
}
export function officerExitPoint(game,car){
  const [x,z]=accessPoint(car,1);
  const r=pushOut(game.world,x,z,.34,{water:true,y:car.y});
  const b=pushOutVehicles(game.vehicles.filter(v=>v!==car),r.x,r.z,car.y,.34);
  if(Math.hypot(b.x-x,b.z-z)>.12||Math.abs(surfaceHeight(game.world,x,z,car.y)-car.y)>1)return null;
  return [x,z];
}
