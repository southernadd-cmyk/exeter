import { inBounds, segmentDistanceSq } from "./geo.js";
import { railSupportConflict } from "./railClearance.js";

export const FENCE_HALF=.075;
export const FENCE_HEIGHT=1.65;
const mix=(a,b,t)=>a+(b-a)*t;
const at=(a,b,t)=>[mix(a[0],b[0],t),mix(a[1],b[1],t)];
const exposed=f=>!f.polygon&&f.heights&&f.tags.tunnel!=="yes"&&!(Number(f.tags.layer)<0&&f.tags.tunnel&&f.tags.tunnel!=="no");
function nearRail(rails,x,z,reach){
  for(const f of rails){
    if(!exposed(f))continue;
    const b=f.bounds;
    if(b&&(x<b[0]-reach||x>b[2]+reach||z<b[1]-reach||z>b[3]+reach))continue;
    for(let i=1;i<f.points.length;i++)if(segmentDistanceSq(x,z,f.points[i-1],f.points[i])<=reach*reach)return true;
  }
  return false;
}
function gateNear(world,x,z){
  return world.gates.query([x-2.2,z-2.2,x+2.2,z+2.2]).some(g=>Math.hypot(x-g.points[0],z-g.points[1])<2.2);
}
// Keep the original fence alignments. Use narrow terrain-following fence
// panels with conservative rail clearance and existing mapped gate gaps.
export function fenceSections(world,f,terrain){
  const sections=[];
  let postDistance=0;
  for(let i=1;i<f.points.length;i++){
    const a=f.points[i-1],b=f.points[i],length=Math.hypot(b[0]-a[0],b[1]-a[1]);
    if(length<.001)continue;
    const n=Math.ceil(length/.18);
    for(let k=0;k<n;k++){
      const p=at(a,b,k/n),q=at(a,b,(k+1)/n),c=at(p,q,.5);
      const ha=terrain.heightAt(...p),hb=terrain.heightAt(...q);
      const radius=Math.hypot(q[0]-p[0],q[1]-p[1])/2+FENCE_HALF;
      if(!inBounds(...c,world.bounds)||gateNear(world,...c)||railSupportConflict(world,...c,Math.min(ha,hb)-.1,Math.max(ha,hb)+FENCE_HEIGHT,radius/Math.SQRT2)){
        postDistance=0;continue;
      }
      const post=postDistance===0||postDistance>=2.4;
      if(post)postDistance=0;
      sections.push({a:p,b:q,ha,hb,post});
      postDistance+=length/n;
    }
  }
  return sections;
}
export function prepareRailFences(world,terrain){
  const rails=world.railSupportRails||[];
  const selected=[];
  for(const f of world.features){
    if(f.kind!=="barrier"||f.tags.barrier!=="fence"||f.polygon)continue;
    let near=false;
    for(let i=1;i<f.points.length&&!near;i++){
      const a=f.points[i-1],b=f.points[i],n=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])));
      for(let k=0;k<=n&&!near;k++)near=nearRail(rails,...at(a,b,k/n),5);
    }
    if(!near)continue;
    f.railFenceSections=fenceSections(world,f,terrain);
    selected.push(f);
  }
  return selected;
}
// Keep the trunk and original canopy height. Only trim horizontal crown
// spread if its conservative volume could overlap a railway at that level.
export function railTreeCrown(world,f,height,radius,variant){
  const y=f.base+height-radius*(variant===3?.95:.7);
  const bottom=y-radius*1.3,top=y+radius*1.3;
  const conflicts=r=>railSupportConflict(world,...f.points,bottom,top,r*1.12/Math.SQRT2);
  if(!conflicts(radius))return radius;
  if(conflicts(0))return 0;
  let lo=0,hi=radius;
  for(let i=0;i<16;i++){const m=(lo+hi)/2;if(conflicts(m))hi=m;else lo=m;}
  return lo;
}
export function railFenceContact(f,x,z,y,r){
  let best=null,distance=Infinity;
  for(const s of f.railFenceSections||[]){
    const reach=r+FENCE_HALF;
    if(x<Math.min(s.a[0],s.b[0])-reach||x>Math.max(s.a[0],s.b[0])+reach||z<Math.min(s.a[1],s.b[1])-reach||z>Math.max(s.a[1],s.b[1])+reach)continue;
    const dx=s.b[0]-s.a[0],dz=s.b[1]-s.a[1],l2=dx*dx+dz*dz;
    if(l2<1e-8)continue;
    const t=Math.max(0,Math.min(1,((x-s.a[0])*dx+(z-s.a[1])*dz)/l2));
    const h=mix(s.ha,s.hb,t);
    if(y!==null&&y!==undefined&&(y>h+FENCE_HEIGHT+.25||y+1.7<h-.1))continue;
    const p=at(s.a,s.b,t),d=Math.hypot(x-p[0],z-p[1]);
    if(d<distance){distance=d;best=p;}
  }
  return {point:best,distance};
}
