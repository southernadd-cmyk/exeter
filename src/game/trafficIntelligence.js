// GTA05 traffic geometry, in metres.
export const sameLevel=(a,b)=>Math.abs(a.y-b.y)<1.8;
export function laneGap(car,others,x,z,y,margin=1.5){
  return !others.some(v=>v!==car&&!v.sinking&&sameLevel(v,{y})&&Math.hypot(v.x-x,v.z-z)<(v.spec.length+car.spec.length)/2+margin);
}
export function exitBlocked(car,edge,cars){
  return !!edge&&cars.some(v=>v!==car&&sameLevel(v,car)&&v.ai?.edge===edge&&v.ai.s-v.spec.length/2<car.spec.length+3&&(v.wrecked||v.stunned>0||Math.abs(v.speed)<1));
}
export function crossingAhead(p,pose,stops){
  const fx=Math.sin(pose.heading),fz=-Math.cos(pose.heading);
  return stops.find(s=>{
    const dx=s.node.p[0]-pose.x,dz=s.node.p[1]-pose.z,along=dx*fx+dz*fz;
    return s.edge.feature===p.edge.feature&&sameLevel(pose,s)&&along>=-0.5&&along<=1.5&&Math.abs(dx*fz-dz*fx)<s.width/2+3;
  })||null;
}
export function crossingAllowed(stop,junctions,duration,vehicles){
  if(stop.kind==="signal"&&(junctions.light(stop)!=="red"||!(stop.controller.left>duration+1)))return false;
  const [x,z]=stop.node.p;
  return !vehicles.some(v=>{
    if(v.sinking||!sameLevel(v,stop))return false;
    const dx=x-v.x,dz=z-v.z,d=Math.hypot(dx,dz);
    const along=Math.abs(dx*stop.dx+dz*stop.dz),side=Math.abs(dx*stop.dz-dz*stop.dx);
    if(along<v.spec.length/2+1.5&&side<stop.width/2+v.spec.width/2)return true;
    const toward=(dx*v.vx+dz*v.vz)/(d||1);
    return toward>0.7&&side<stop.width/2+2&&d<toward*2+v.spec.length/2+2;
  });
}
export function nearestOnEdge(net,e,x,z){
  let best=null,bestD=Infinity;
  for(let i=1;i<e.points.length;i++){
    const a=e.points[i-1],b=e.points[i],dx=b[0]-a[0],dz=b[1]-a[1];
    const f=Math.max(0,Math.min(1,((x-a[0])*dx+(z-a[1])*dz)/(dx*dx+dz*dz||1)));
    const d=Math.hypot(x-a[0]-dx*f,z-a[1]-dz*f);
    if(d<bestD){bestD=d;best=net.at(e,e.cum[i-1]+(e.cum[i]-e.cum[i-1])*f);}
  }
  return best;
}
