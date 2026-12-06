// Independent planar arcade dynamics. x/z are metres; heading is clockwise
// from north. Velocity remains in world space when a vehicle turns.
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const approach=(x,t,step)=>x+Math.sign(t-x)*Math.min(Math.abs(t-x),step);
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
// Arcade calibration is deliberately separate from mapped road limits and
// physical dimensions. Vehicles retain their own weight and collision shape.
const PROFILES={
  compact:{top:32,accel:1.65,turn:3.2,grip:13,brake:21,drift:.95,handBrake:10,reverse:7.5,coast:2.8},
  saloon:{top:36,accel:1.55,turn:2.8,grip:11,brake:19,drift:.8,handBrake:9,reverse:8,coast:2.6},
  utility:{top:31,accel:1.35,turn:2.35,grip:10,brake:17,drift:1.25,handBrake:8,reverse:7,coast:2.4},
  sports:{top:45,accel:1.55,turn:3.05,grip:14,brake:24,drift:.65,handBrake:11,reverse:9,coast:2.5},
  police:{top:42,accel:1.55,turn:2.95,grip:13,brake:23,drift:.85,handBrake:10,reverse:8,coast:2.6},
  heavy:{top:23,accel:1.45,turn:1.35,grip:9,brake:13,drift:2.4,handBrake:7,reverse:5.5,coast:2.1}
};
export function handling(spec,type){
  const kind=type==="sports"||type==="police"?type:spec.mass>=3?"heavy":
    ["supermini","hatch"].includes(type)?"compact":
    ["crossover","suv","mpv","taximpv","pickup","smallvan","van"].includes(type)?"utility":"saloon";
  const h=PROFILES[kind];
  return {...h,kind,top:Math.min(h.top,spec.speed??h.top),
    inertia:spec.mass*(spec.length**2+spec.width**2)/12};
}
export function driveMotion(v,input,dt,slope=0){
  const h=handling(v.spec,v.type);
  const condition=clamp(v.health/(v.maxHealth??v.spec.health??100),0,1);
  const power=condition<.3?.58+.42*condition/.3:1;
  const speedLimit=h.top*power;
  let fx=Math.sin(v.heading),fz=-Math.cos(v.heading),rx=-fz,rz=fx;
  let forward=v.vx*fx+v.vz*fz,lateral=v.vx*rx+v.vz*rz;
  const throttle=clamp(input.throttle||0,-1,1),steer=clamp(input.steer||0,-1,1),hand=!!input.handbrake;
  // Opposite pedal brakes first; reverse has its own much lower speed cap.
  // Handbrake cuts engine thrust and never creates reverse motion.
  const accel=(v.spec.accel??7)*h.accel*power;
  const serviceBrake=clamp(input.serviceBrake||0,0,1);
  if(serviceBrake>0)forward=approach(forward,0,h.brake*serviceBrake*dt);
  else if(hand)forward=approach(forward,0,h.handBrake*dt);
  else if(throttle>0){
    if(forward<-.05)forward=approach(forward,0,h.brake*throttle*dt);
    else if(forward<speedLimit)forward=Math.min(speedLimit,forward+accel*Math.max(.12,1-(Math.max(0,forward)/speedLimit)**2)*throttle*dt);
  }else if(throttle<0){
    if(forward>.05)forward=approach(forward,0,h.brake*-throttle*dt);
    else forward=Math.max(-h.reverse,forward+accel*.65*throttle*dt);
  }else forward=approach(forward,0,(h.coast+Math.abs(forward)*.09)*dt);
  // Real terrain remains, but steep slopes cannot overpower a stopped car
  // with the brakes held or make a damaged car accelerate indefinitely.
  if(!hand&&!(serviceBrake>.8&&Math.abs(forward)<.1))forward-=9.81*clamp(slope,-.3,.3)*.65*dt;
  if(forward>speedLimit)forward=approach(forward,speedLimit,dt*6);
  if(forward<-h.reverse)forward=approach(forward,-h.reverse,dt*6);
  // Responsive manoeuvring at junction speeds; steering progressively
  // softens at high speed. A stationary vehicle cannot pivot on the spot.
  const pace=Math.abs(forward);
  const turn=h.turn*clamp(pace/2.8,0,1)/(1+(pace/23)**1.65);
  const targetYaw=steer*turn*Math.sign(forward)*(hand?1.65:1);
  const response=hand?12:Math.abs(steer)>.01?17:13;
  v.yaw=(v.yaw||0)+(targetYaw-(v.yaw||0))*(1-Math.exp(-response*dt));
  v.vx=fx*forward+rx*lateral;v.vz=fz*forward+rz*lateral;
  v.heading=wrap(v.heading+v.yaw*dt);
  fx=Math.sin(v.heading);fz=-Math.cos(v.heading);rx=-fz;rz=fx;
  forward=v.vx*fx+v.vz*fz;lateral=v.vx*rx+v.vz*rz;
  // Retain world momentum through a drift, then restore traction rapidly
  // after release so the slide is recoverable rather than perpetual.
  const grip=hand?h.drift:h.grip/(1+Math.abs(forward)/50);
  lateral*=Math.exp(-grip*dt);
  v.vx=fx*forward+rx*lateral;v.vz=fz*forward+rz*lateral;
  v.slip=Math.abs(lateral);v.speed=forward;
  v.drifting=hand&&v.slip>1.6&&Math.hypot(v.vx,v.vz)>4;
  if(Math.hypot(v.vx,v.vz)<.08&&(hand||Math.abs(throttle)<.01&&Math.abs(slope)<.025)){
    v.vx=v.vz=v.speed=v.slip=0;v.drifting=false;
    if(Math.abs(v.yaw)<.05)v.yaw=0;
  }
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
    const j=-(1+(relative<-5?.18:0))*relative/(sum+ca*ca*invMoment(a)+cb*cb*invMoment(b));
    impulse(a,j*nx,j*nz,ax,az);impulse(b,-j*nx,-j*nz,bx,bz);
    // Coulomb-limited tangential impulse: glancing contact retains some
    // momentum but does not slide indefinitely along another vehicle.
    const tx=-nz,tz=nx,aa=contactVelocity(a,ax,az),bb=contactVelocity(b,bx,bz);
    const ta=cross(ax,az,tx,tz),tb=cross(bx,bz,tx,tz);
    const jt=clamp(-((aa[0]-bb[0])*tx+(aa[1]-bb[1])*tz)/(sum+ta*ta*invMoment(a)+tb*tb*invMoment(b)),-j*.28,j*.28);
    impulse(a,jt*tx,jt*tz,ax,az);impulse(b,-jt*tx,-jt*tz,bx,bz);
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
