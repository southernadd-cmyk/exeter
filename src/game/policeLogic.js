// Police decisions are independent of rendering and tested with synthetic scenes.
export const flatDistance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
export const sameFloor=(a,b)=>Math.abs(a.y-b.y)<2;
export const policeActive=c=>c.driver==="police"&&!c.wrecked&&!c.sinking&&!c.interaction&&!c.knocked&&!c.stagger;
export function canObserve(car,target,blocked=()=>false){
  return policeActive(car)&&sameFloor(car,target)&&flatDistance(car,target)<=80&&!blocked(car,target);
}
export function arrestPressure(previous,dt,target,units,blocked=()=>false){
  const slow=target.inCar?target.speed<1.5:target.speed<2;
  if(target.access)return Math.max(0,previous-dt*3);
  const near=slow&&units.some(c=>policeActive(c)&&sameFloor(c,target)&&
    flatDistance(c,target)<(target.inCar?5.5:4.5)&&Math.hypot(c.vx,c.vz)<3&&!blocked(c,target));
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

export function dispatchNeeded(cars,officers,stars,inCar){
  const want=Math.min(5,stars+1),drivers=cars.filter(c=>!c.roadblock).length;
  return drivers+officers.length<want||inCar&&drivers<Math.min(2,want)&&drivers+officers.length<want+2;
}
export function shouldExit(car,target,visible){
  return visible&&!target.inCar&&!car.roadblock&&!car.interaction&&sameFloor(car,target)&&flatDistance(car,target)<18&&Math.hypot(car.vx,car.vz)<1.3;
}
export function footArrest(previous,dt,target,officers,blocked=()=>false){
  if(target.inCar||target.access)return Math.max(0,previous-dt*3);
  const near=target.speed<2&&officers.some(c=>policeActive(c)&&c.onFoot&&!c.stagger&&sameFloor(c,target)&&flatDistance(c,target)<1.8&&Math.hypot(c.vx,c.vz)<3&&!blocked(c,target));
  return near?Math.min(2,previous+dt):Math.max(0,previous-dt*3);
}

 // Fictional game search goals are sampled from the mapped network around
 // the last confirmed sighting, independently of the hidden player.
export function searchGoals(net,last,units){
  if(!last)return [];
  const candidates=[];
  for(const e of net.near(last.x,last.z,65)){
    if(e.length<4)continue;
    for(const s of [e.length*.3,e.length*.7]){
      const q=net.at(e,s),d=flatDistance(q,last);
      if(d>12&&d<60&&sameFloor(q,last)&&!candidates.some(p=>flatDistance(p,q)<14))candidates.push(q);
    }
  }
  candidates.sort((a,b)=>flatDistance(a,last)-flatDistance(b,last));
  const goals=[last,...candidates.slice(0,10)];
  return units.map((u,i)=>goals[i%goals.length]);
}
export function policeGoal(unit,last,visible){
  return visible?last:unit.searchGoal||last;
}
export function advanceLine(line,x,z,index=0,look=8){
  if(!line?.length)return null;
  let best=Infinity,segment=Math.min(index,line.length-1),fraction=0;
  for(let i=segment;i<Math.min(line.length-1,segment+18);i++){
    const a=line[i],b=line[i+1],dx=b[0]-a[0],dz=b[1]-a[1],len=dx*dx+dz*dz;
    if(len<1e-6)continue;
    const u=Math.max(0,Math.min(1,((x-a[0])*dx+(z-a[1])*dz)/len));
    const d=(x-a[0]-u*dx)**2+(z-a[1]-u*dz)**2;
    if(d<best){best=d;segment=i;fraction=u;}
  }
  let i=segment,remaining=look,u=fraction;
  while(i<line.length-1){
    const a=line[i],b=line[i+1],len=Math.hypot(b[0]-a[0],b[1]-a[1]),available=len*(1-u);
    if(len>0&&remaining<=available){const f=u+remaining/len;return {x:a[0]+(b[0]-a[0])*f,z:a[1]+(b[1]-a[1])*f,index:segment};}
    remaining-=available;i++;u=0;
  }
  return {x:line.at(-1)[0],z:line.at(-1)[1],index:segment};
}
