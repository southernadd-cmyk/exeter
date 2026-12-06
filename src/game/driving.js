// Independent planar arcade dynamics. x/z are metres; heading is clockwise
// from north. Velocity remains in world space when a vehicle turns.
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const approach=(x,t,step)=>x+Math.sign(t-x)*Math.min(Math.abs(t-x),step);
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
export function handling(spec,type){
  const heavy=spec.mass>=3,sport=type==="sports"||type==="police";
  return {grip:heavy?5.5:sport?10:8,turn:heavy?1.15:sport?2.7:2.25,
    brake:heavy?9:sport?18:14,handGrip:heavy?1.8:.65,handBrake:heavy?4:5.5,
    inertia:spec.mass*(spec.length**2+spec.width**2)/12};
}
export function driveMotion(v,input,dt,slope=0){
  const h=handling(v.spec,v.type),speedLimit=v.spec.speed*(v.health<30?.6:1);
  let fx=Math.sin(v.heading),fz=-Math.cos(v.heading),rx=-fz,rz=fx;
  let forward=v.vx*fx+v.vz*fz,lateral=v.vx*rx+v.vz*rz;
  const throttle=clamp(input.throttle||0,-1,1),steer=clamp(input.steer||0,-1,1);
  if(throttle>0){
    if(forward<0)forward=approach(forward,0,h.brake*throttle*dt);
    else forward+=v.spec.accel*Math.max(0,1-forward/speedLimit)*throttle*dt;
  }else if(throttle<0){
    if(forward>0)forward=approach(forward,0,h.brake*-throttle*dt);
    else forward=Math.max(-9,forward+v.spec.accel*.6*throttle*dt);
  }else forward=approach(forward,0,(.65+Math.abs(forward)*.13)*dt);
  forward-=9.81*clamp(slope,-.3,.3)*.8*dt;
  if(input.handbrake)forward=approach(forward,0,h.handBrake*dt);
  // Turning changes orientation, not the direction of travel. Tyres then
  // gradually pull the existing world-space momentum towards the new heading.
  const turn=h.turn*clamp(Math.abs(forward)/4,0,1)*(1-clamp(Math.abs(forward)/75,0,.65));
  const desired=steer*turn*Math.sign(forward)*(input.handbrake?1.32:1);
  const response=input.handbrake?5:8;
  v.yaw=(v.yaw||0)+(desired-(v.yaw||0))*(1-Math.exp(-response*dt));
  v.vx=fx*forward+rx*lateral;v.vz=fz*forward+rz*lateral;
  v.heading=wrap(v.heading+v.yaw*dt);
  fx=Math.sin(v.heading);fz=-Math.cos(v.heading);rx=-fz;rz=fx;
  forward=v.vx*fx+v.vz*fz;lateral=v.vx*rx+v.vz*rz;
  const grip=input.handbrake?h.handGrip:h.grip/(1+Math.abs(forward)/36);
  lateral*=Math.exp(-grip*dt);
  v.vx=fx*forward+rx*lateral;v.vz=fz*forward+rz*lateral;
  v.slip=Math.abs(lateral);v.speed=forward;
  if(Math.hypot(v.vx,v.vz)<.035&&Math.abs(throttle)<.01&&Math.abs(slope)<.01){v.vx=v.vz=v.speed=v.slip=0;}
}
function axes(v){const c=Math.cos(v.heading),s=Math.sin(v.heading);return [[c,s],[-s,c]];}
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
function extent(v,axis,basis){return Math.abs(dot(axis,basis[0]))*v.spec.width/2+Math.abs(dot(axis,basis[1]))*v.spec.length/2;}
function support(v,n,basis){
  const u=dot(n,basis[0]),w=dot(n,basis[1]);
  const a=Math.abs(u)<1e-7?0:Math.sign(u)*v.spec.width/2,b=Math.abs(w)<1e-7?0:Math.sign(w)*v.spec.length/2;
  return [v.x+basis[0][0]*a+basis[1][0]*b,v.z+basis[0][1]*a+basis[1][1]*b];
}
// Four-axis rectangle SAT: stable normal even for coincident car centres.
export function vehicleContact(a,b){
  if(Math.abs(a.y-b.y)>1.8)return null;
  const aa=axes(a),bb=axes(b),delta=[a.x-b.x,a.z-b.z];
  let depth=Infinity,normal;
  for(const n of [...aa,...bb]){
    const d=dot(delta,n),overlap=extent(a,n,aa)+extent(b,n,bb)-Math.abs(d);
    if(overlap<=0)return null;
    if(overlap<depth){depth=overlap;normal=d<0?[-n[0],-n[1]]:n;}
  }
  const sa=support(a,[-normal[0],-normal[1]],aa),sb=support(b,normal,bb);
  return {normal,depth,point:[(sa[0]+sb[0])/2,(sa[1]+sb[1])/2]};
}
const invMass=v=>v.interaction?0:1/v.spec.mass;
const invMoment=v=>v.interaction?0:1/handling(v.spec,v.type).inertia;
const cross=(x,z,nx,nz)=>x*nz-z*nx;
function contactVelocity(v,rx,rz){return [v.vx-(v.yaw||0)*rz,v.vz+(v.yaw||0)*rx];}
function impulse(v,jx,jz,rx,rz){
  v.vx+=jx*invMass(v);v.vz+=jz*invMass(v);
  v.yaw=clamp((v.yaw||0)+cross(rx,rz,jx,jz)*invMoment(v),-4.5,4.5);
}
export function resolveContact(a,b,c){
  const [nx,nz]=c.normal,[x,z]=c.point,ax=x-a.x,az=z-a.z,bx=x-b.x,bz=z-b.z;
  const ia=invMass(a),ib=invMass(b),sum=ia+ib;
  if(!sum)return 0;
  const av=contactVelocity(a,ax,az),bv=contactVelocity(b,bx,bz);
  const relative=(av[0]-bv[0])*nx+(av[1]-bv[1])*nz;
  if(relative<0){
    const ca=cross(ax,az,nx,nz),cb=cross(bx,bz,nx,nz);
    const j=-(1.18)*relative/(sum+ca*ca*invMoment(a)+cb*cb*invMoment(b));
    impulse(a,j*nx,j*nz,ax,az);impulse(b,-j*nx,-j*nz,bx,bz);
  }
  const correction=Math.max(0,c.depth-.015)*.86/sum;
  a.x+=nx*correction*ia;a.z+=nz*correction*ia;b.x-=nx*correction*ib;b.z-=nz*correction*ib;
  return Math.max(0,-relative);
}
export function wallImpulse(v,nx,nz,x,z){
  const rx=x-v.x,rz=z-v.z,[vx,vz]=contactVelocity(v,rx,rz);
  const relative=vx*nx+vz*nz;
  if(relative>=0)return 0;
  const c=cross(rx,rz,nx,nz),den=invMass(v)+c*c*invMoment(v);
  if(!den)return 0;
  const j=-1.15*relative/den;
  impulse(v,j*nx,j*nz,rx,rz);
  v.vx*=.88;v.vz*=.88;return -relative;
}
export function refreshSpeed(v){
  v.speed=v.vx*Math.sin(v.heading)-v.vz*Math.cos(v.heading);
  v.slip=Math.abs(v.vx*Math.cos(v.heading)+v.vz*Math.sin(v.heading));
}
