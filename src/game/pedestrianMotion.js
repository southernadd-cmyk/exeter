// Local crowd steering and predictive, elevation-aware threat perception.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
export function vehicleThreat(p,v){
  if(v.wrecked||v.sinking||Math.abs(v.y-p.y)>1.8)return null;
  const speed=Math.hypot(v.vx,v.vz);
  if(speed<3)return null;
  const dx=p.x-v.x,dz=p.z-v.z;
  const along=(dx*v.vx+dz*v.vz)/speed,side=Math.abs(dx*v.vz-dz*v.vx)/speed;
  if(along< -v.spec.length/2||along>v.spec.length/2+speed*1.15||side>v.spec.width/2+1.15)return null;
  return {x:v.x,z:v.z,vx:v.vx,vz:v.vz,urgency:clamp(1-(along-v.spec.length/2)/(speed*1.15),0,1)};
}
export function fleeDirection(p,threat){
  const dx=p.x-threat.x,dz=p.z-threat.z,speed=Math.hypot(threat.vx||0,threat.vz||0);
  if(speed>3){
    const x=-threat.vz/speed,z=threat.vx/speed,sign=Math.sign(dx*x+dz*z)||p.side||1;
    return [x*sign,z*sign];
  }
  const len=Math.hypot(dx,dz);
  return len>.01?[dx/len,dz/len]:[Math.sin(p.heading||0),-Math.cos(p.heading||0)];
}
export function crowdSteer(p,goal,neighbors,speed){
  const dx=goal.x-p.x,dz=goal.z-p.z,d=Math.hypot(dx,dz);
  if(d<.025)return [0,0];
  let x=dx/d,z=dz/d;
  const fx=x,fz=z;
  let slow=1;
  for(const q of neighbors){
    if(q===p||q.id===p.id&&p.id!==undefined||Math.abs(q.y-p.y)>1.4)continue;
    const ax=q.x-p.x,az=q.z-p.z,r=Math.hypot(ax,az);
    if(r>1.65)continue;
    const ahead=ax*fx+az*fz;
    if(ahead>-.15&&Math.abs(ax*fz-az*fx)<.85){
      const side=Math.sign(ax*fz-az*fx)||1;
      const strength=(1-r/1.65)*.95;
      x+=fz*(-side)*strength;z-=fx*(-side)*strength;
      if(ahead>0&&r<.85)slow=Math.min(slow,.35+r*.5);
    }
    if(r<.62){const n=r||1;x-=ax/n*(.62-r)*2;z-=az/n*(.62-r)*2;}
  }
  const len=Math.hypot(x,z)||1;
  return [x/len*speed*slow,z/len*speed*slow];
}
export function smoothHeading(current,dx,dz,dt){
  if(Math.hypot(dx,dz)<.001)return current;
  return wrap(current+clamp(wrap(Math.atan2(dx,-dz)-current),-9*dt,9*dt));
}
export function pedestrianRenderPose(p,alpha){
  const q=p.previous;
  if(!q||Math.hypot(p.x-q.x,p.z-q.z)>3||Math.abs(p.y-q.y)>1.5)return p;
  return {x:q.x+(p.x-q.x)*alpha,y:q.y+(p.y-q.y)*alpha,z:q.z+(p.z-q.z)*alpha,
    heading:wrap(q.heading+wrap(p.heading-q.heading)*alpha)};
}
