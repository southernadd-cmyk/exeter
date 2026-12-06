// Local x is the car's right; local z points towards its rear.
export const ACCESS_SPEED=2.2;
export function doorInfo(type,spec){
  const bus=type==="bus"||type==="decker";
  const hinge=-spec.length/2+(spec.cabin?.[0]??(bus?.85:1.05))+.12;
  return {side:bus?-1:1,hinge,length:bus?.85:Math.min(1.05,spec.length*.23)};
}
export function worldPoint(v,x,z){
  const c=Math.cos(v.heading),s=Math.sin(v.heading);
  return [v.x+x*c-z*s,v.z+x*s+z*c];
}
export function localPoint(v,x,z){
  const c=Math.cos(v.heading),s=Math.sin(v.heading),dx=x-v.x,dz=z-v.z;
  return [dx*c+dz*s,-dx*s+dz*c];
}
export function bodyDistance(v,x,z){
  const [a,b]=localPoint(v,x,z);
  return Math.hypot(Math.max(0,Math.abs(a)-v.spec.width/2),Math.max(0,Math.abs(b)-v.spec.length/2));
}
export function accessPoint(v,extra=.8){
  const d=doorInfo(v.type,v.spec);
  return worldPoint(v,d.side*(v.spec.width/2+extra),d.hinge+d.length*.55);
}
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
export function approachPath(v,x,z,clear=()=>true){
  const d=doorInfo(v.type,v.spec),[a,b]=localPoint(v,x,z);
  const w=v.spec.width/2+.8,l=v.spec.length/2+.8;
  const end=[d.side*w,d.hinge+d.length*.55],start=[a,b];
  const candidates=[];
  if(a*d.side>=w-.3)candidates.push([end]);
  // A passenger-side approach walks around a bumper instead of crossing
  // the bonnet or teleporting through the vehicle.
  for(const back of [-l,l]){
    const side=a*d.side>=0?d.side:-d.side;
    candidates.push([[side*w,b],[side*w,back],[d.side*w,back],end]);
  }
  candidates.sort((a,b)=>length(a)-length(b));
  function length(points){let p=start,n=0;for(const q of points){n+=dist(p,q);p=q;}return n;}
  for(const points of candidates){
    let prev=start,ok=true;
    for(const q of points){
      const steps=Math.max(1,Math.ceil(dist(prev,q)/.25));
      for(let i=1;i<=steps;i++){
        const t=i/steps,p=[prev[0]+(q[0]-prev[0])*t,prev[1]+(q[1]-prev[1])*t];
        if(Math.abs(p[0])<v.spec.width/2+.30 && Math.abs(p[1])<v.spec.length/2+.30){ok=false;break;}
        if(!clear(...worldPoint(v,...p))){ok=false;break;}
      }
      if(!ok)break;prev=q;
    }
    if(ok)return points.map(p=>worldPoint(v,...p));
  }
  return null;
}
export function accessTimeline(kind,t){
  const clamp=n=>Math.max(0,Math.min(1,n));
  // Door opening, occupant getting out (if any), seating, closing.
  const enter=kind!=="exit",occupied=kind==="jack";
  const start=.24, transfer=occupied?.72:.38, finish=occupied?1.25:.91;
  const door=clamp(t/start)*clamp((finish-t)/.25);
  const slide=clamp((t-transfer)/.26);
  return {door,slide:enter?slide:1-slide,eject:occupied&&t>=.40,done:t>=finish};
}
