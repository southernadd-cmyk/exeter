import {handling} from "./driving.js";
import {edgeLanes,laneOffset} from "../lanes.js";
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
export function nextLane(edge,next,lane){
  const was=edgeLanes(edge).n,now=edgeLanes(next).n;
  return Math.max(0,Math.min(now-1,lane>(was-1)/2?now-(was-lane):lane));
}
export function lanePoint(net,edge,s,offset){
  const q=net.at(edge,s);
  return {...q,x:q.x+q.dz*offset,z:q.z-q.dx*offset};
}
// Measure the vehicle against its lane, not a virtual vehicle advancing
// ahead of it. A bounded search avoids jumping across looped road sections.
export function laneProgress(net,edge,x,z,offset,prior=0,range=18){
  let s=prior,best=Infinity;
  for(let i=1;i<edge.points.length;i++){
    if(edge.cum[i]<prior-range||edge.cum[i-1]>prior+range)continue;
    const a=edge.points[i-1],b=edge.points[i],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz)||1;
    const ax=a[0]+dz/len*offset,az=a[1]-dx/len*offset;
    const u=clamp(((x-ax)*dx+(z-az)*dz)/(len*len),0,1);
    const qx=ax+u*dx,qz=az+u*dz,d=(x-qx)**2+(z-qz)**2;
    if(d<best){best=d;s=edge.cum[i-1]+u*(edge.cum[i]-edge.cum[i-1]);}
  }
  return {s,distance:Math.sqrt(best)};
}
// Look along the selected legal exit, blending lane targets through the
// junction. At a dead end the goal stays on the current lane.
export function trafficGoal(net,ai,speed,length){
  const look=clamp(2.2+speed*.48+length*.12,2.8,10);
  const {edge,next,s}=ai,offset=ai.off??laneOffset(edge,ai.lane||0);
  const left=edge.length-s;
  if(!next||look<=left)return lanePoint(net,edge,s+look,offset);
  const off=laneOffset(next,nextLane(edge,next,ai.lane||0));
  return lanePoint(net,next,Math.min(next.length,Math.max(1.2,look-left)),off);
}
export function trafficControls(car,goal,target){
  const dx=goal.x-car.x,dz=goal.z-car.z,d=Math.hypot(dx,dz);
  const error=d>.08?wrap(Math.atan2(dx,-dz)-car.heading):0;
  const speed=Math.max(0,car.speed||0);
  const steer=clamp(error*1.8,-1,1);
  // Tight corners are negotiated slowly and the service brake stops the
  // vehicle without accidentally selecting reverse.
  const bendLimit=Math.abs(error)>.9?(car.spec.mass>=3?2.2:3.2):Math.abs(error)>.45?6:Infinity;
  const desired=Math.max(0,Math.min(target,bendLimit));
  const delta=desired-speed;
  if(desired<.15&&speed<.35)return {steer:0,throttle:0,handbrake:false,serviceBrake:1};
  return {steer,throttle:delta>.15?clamp(delta*.55,.15,1):0,
    serviceBrake:delta<-.1?clamp(-delta*.32,.12,1):0};
}
export function stoppingSpeed(gap,deceleration=4.5){return Math.sqrt(2*deceleration*Math.max(0,gap));}
export function recoveryControls(car,goal,allowReverse=false){
  const dx=goal.x-car.x,dz=goal.z-car.z,error=wrap(Math.atan2(dx,-dz)-car.heading);
  if(allowReverse&&Math.abs(error)>1.55)return {throttle:-.45,steer:clamp(-wrap(error-Math.sign(error)*Math.PI)*1.6,-1,1),serviceBrake:car.speed<-2?.8:0};
  return trafficControls(car,goal,Math.min(3,Math.hypot(dx,dz)));
}
