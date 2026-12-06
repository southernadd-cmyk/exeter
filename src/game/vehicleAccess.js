// Local x is the car's right; local z points towards its rear.
export const ACCESS_SPEED=2.2;
export function doorInfo(type,spec){
  const bus=type==="bus"||type==="decker";
  const hinge=-spec.length/2+(spec.cabin?.[0]??(bus?.85:1.05))+.12;
  return {side:bus?-1:1,hinge,length:bus?.85:Math.min(1.05,spec.length*.23),sliding:bus};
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
  if(Math.abs(b)>=v.spec.length/2+.3){const endZ=Math.sign(b)*l;candidates.push([[a,endZ],[d.side*w,endZ],end]);}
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
export const ACCESS_POSES={reach:42,pull:43,lean:44,step:45,seat:46,stand:47,stumble:48};
const unit=n=>Math.max(0,Math.min(1,n));
const ease=n=>{const u=unit(n);return u*u*(3-2*u);};
export function accessTimeline(kind,t){
  const exit=kind==="exit",jack=kind==="jack";
  const transfer=jack?.73:exit?.32:.38,end=transfer+.30,finish=jack?1.32:exit?.98:1.02;
  const door=ease((t-.08)/.20)*(1-ease((t-(finish-.23))/.23));
  const u=ease((t-transfer)/.30),slide=exit?1-u:u;
  let pose=ACCESS_POSES.reach;
  if(exit)pose=t<transfer?ACCESS_POSES.seat:t<transfer+.12?ACCESS_POSES.step:t<end?ACCESS_POSES.lean:t<finish-.12?ACCESS_POSES.pull:ACCESS_POSES.stand;
  else if(jack&&t>=.30&&t<transfer)pose=ACCESS_POSES.pull;
  else if(t>=transfer)pose=t<transfer+.13?ACCESS_POSES.lean:t<end?ACCESS_POSES.step:ACCESS_POSES.seat;
  else if(t>=.28)pose=ACCESS_POSES.pull;
  return {door,slide,eject:jack&&t>=.42,done:t>=finish,pose,victimProgress:jack?ease((t-.34)/.32):0};
}
export function victimPose(v,progress){
  const d=doorInfo(v.type,v.spec);
  return worldPoint(v,d.side*(v.spec.width/2-.35+1.8*progress),d.hinge+d.length*.55+progress*.65);
}
export function doorPose(info,amount){
  const u=unit(amount);
  return info.sliding?{angle:0,slide:info.length*.82*u}:{angle:info.side*u*1.15,slide:0};
}
export function shortestTurn(from,to,maxStep){
  const delta=Math.atan2(Math.sin(to-from),Math.cos(to-from));
  return from+Math.sign(delta)*Math.min(Math.abs(delta),maxStep);
}
