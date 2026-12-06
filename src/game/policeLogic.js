// Police decisions are independent of rendering and tested with synthetic scenes.
export const flatDistance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
export const sameFloor=(a,b)=>Math.abs(a.y-b.y)<2;
export const policeActive=c=>c.driver==="police"&&!c.wrecked&&!c.sinking&&!c.interaction&&!c.knocked;
export function canObserve(car,target,blocked=()=>false){
  return policeActive(car)&&sameFloor(car,target)&&flatDistance(car,target)<=80&&!blocked(car,target);
}
export function arrestPressure(previous,dt,target,units,blocked=()=>false){
  const slow=target.inCar?target.speed<1.5:target.speed<2;
  const near=slow&&units.some(c=>policeActive(c)&&sameFloor(c,target)&&
    flatDistance(c,target)<(target.inCar?7:4.5)&&Math.hypot(c.vx,c.vz)<3&&!blocked(c,target));
  return near?Math.min(2,previous+dt):Math.max(0,previous-dt*3);
}
export function heatStep(heat,lost,dt){
  return lost>10?Math.max(0,heat-dt/9):heat;
}
export function roadblockCandidate(pos,q,width,units){
  const d=flatDistance(pos,q);
  const ahead=(q.x-pos.x)*pos.fx+(q.z-pos.z)*pos.fz;
  return width>=5&&d>=95&&d<=220&&ahead>70&&Math.abs(pos.y-q.y)<3&&
    Math.abs(q.dx*pos.fx+q.dz*pos.fz)>.65&&
    !units.some(v=>sameFloor(v,q)&&flatDistance(v,q)<12);
}

export function shouldExit(car,target,visible){
  return visible&&!target.inCar&&!car.roadblock&&!car.interaction&&sameFloor(car,target)&&flatDistance(car,target)<18&&Math.hypot(car.vx,car.vz)<1.3;
}
export function footArrest(previous,dt,target,officers,blocked=()=>false){
  if(target.inCar)return Math.max(0,previous-dt*3);
  const near=target.speed<2&&officers.some(c=>policeActive(c)&&c.onFoot&&!c.stagger&&sameFloor(c,target)&&flatDistance(c,target)<1.8&&Math.hypot(c.vx,c.vz)<3&&!blocked(c,target));
  return near?Math.min(2,previous+dt):Math.max(0,previous-dt*3);
}
