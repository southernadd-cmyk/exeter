import { railSupportConflict } from "./railClearance.js";
import { segmentDistanceSq, pointInPolygon } from "./geo.js";
import { platformAt } from "./platforms.js";

export const NEW_NORTH_BRIDGE="way/26626694";
const CUTTING_RAILS=new Set(["way/32485611","way/1455021190","way/1455021195"]);
const mix=(a,b,t)=>a+(b-a)*t;
const lerp=(a,b,t)=>[mix(a[0],b[0],t),mix(a[1],b[1],t)];

// Segmental barrel profile follows the actual railway, including skew.
// The centre is deliberately higher than the clearance envelope. No rail
// alignment or deck elevation is changed by the decorative masonry.
export function railArchFloor(world,x,z,ground){
  let floor=ground;
  for(const f of world.railSupportRails||[]){
    if(f.polygon||!f.heights||f.tags.tunnel==="yes")continue;
    const b=f.bounds;
    if(b&&(x<b[0]-6||x>b[2]+6||z<b[1]-6||z>b[3]+6))continue;
    for(let i=1;i<f.points.length;i++){
      const a=f.points[i-1],b=f.points[i],dx=b[0]-a[0],dz=b[1]-a[1],l2=dx*dx+dz*dz;
      if(l2<.0001)continue;
      const d2=segmentDistanceSq(x,z,a,b),half=5.3;
      if(d2>=half*half)continue;
      const t=Math.max(0,Math.min(1,((x-a[0])*dx+(z-a[1])*dz)/l2));
      const h=mix(f.heights[i-1],f.heights[i],t);
      if(!Number.isFinite(h))continue;
      floor=Math.max(floor,h+2.5+3.4*Math.sqrt(1-d2/(half*half)));
    }
  }
  return floor;
}

// Each cell is bounded conservatively by a circle around its footprint.
// If a decorative arch would enter a train envelope, raise its entire
// underside; if the existing deck is too low, omit that masonry cell.
export function masonryCell(world,corners,top,ground,ceiling=top){
  const x=corners.reduce((s,p)=>s+p[0],0)/corners.length;
  const z=corners.reduce((s,p)=>s+p[1],0)/corners.length;
  const radius=Math.max(...corners.map(p=>Math.hypot(p[0]-x,p[1]-z)));
  let bottom=Math.max(ground,...corners.map(p=>railArchFloor(world,...p,ground)));
  const blocked=h=>railSupportConflict(world,x,z,h,ceiling,radius/Math.SQRT2);
  if(bottom>=top-.05||blocked(top))return null;
  if(blocked(bottom)){
    let lo=bottom,hi=top;
    for(let i=0;i<18;i++){const m=(lo+hi)/2;if(blocked(m))lo=m;else hi=m;}
    bottom=hi+.02;
  }
  return bottom<top-.05?{bottom,arched:bottom>ground+.5}:null;
}

// A grid follows the existing curved bridge edges, not a straight proxy.
// Stone spandrels, red-brick soffits and ring courses are built in separate
// batches. Closed cells provide visible piers between the three rail bores.
export function newNorthMasonry(world,f,edgeP,edgeN,terrain){
  const stone=[],brick=[],ring=[];
  const quad=(out,a,b,c,d)=>out.push(...a,...b,...c,...a,...c,...d);
  for(let i=1;i<f.points.length;i++){
    const steps=Math.max(1,Math.ceil(Math.hypot(f.points[i][0]-f.points[i-1][0],f.points[i][1]-f.points[i-1][1])/.55));
    const width=Math.max(Math.hypot(edgeP[i][0]-edgeN[i][0],edgeP[i][1]-edgeN[i][1]),Math.hypot(edgeP[i-1][0]-edgeN[i-1][0],edgeP[i-1][1]-edgeN[i-1][1]));
    const across=Math.max(1,Math.ceil(width/1));
    const at=(t,u)=>lerp(lerp(edgeN[i-1],edgeN[i],t),lerp(edgeP[i-1],edgeP[i],t),u);
    for(let k=0;k<steps;k++)for(let j=0;j<across;j++){
      const t=k/steps,v=(k+1)/steps,u=j/across,w=(j+1)/across;
      const corners=[at(t,u),at(v,u),at(v,w),at(t,w)];
      const tops=[t,v,v,t].map(s=>mix(f.heights[i-1],f.heights[i],s)-.98);
      const top=Math.min(...tops);
      const ground=Math.min(...corners.map(p=>terrain.heightAt(...p)))-.45;
      const cell=masonryCell(world,corners,top,ground,Math.max(...tops));
      if(!cell)continue;
      const B=corners.map(p=>[p[0],cell.bottom,p[1]]);
      const T=corners.map((p,n)=>[p[0],tops[n],p[1]]);
      quad(brick,B[0],B[3],B[2],B[1]);
      for(let n=0;n<4;n++){
        const m=(n+1)%4;
        const exterior=(n===0&&j===0)||(n===2&&j===across-1);
        if(exterior&&cell.arched){
          const cap=q=>[B[q][0],Math.min(T[q][1],B[q][1]+.38),B[q][2]];
          quad(ring,B[n],B[m],cap(m),cap(n));
          quad(stone,cap(n),cap(m),T[m],T[n]);
        }else quad(exterior?stone:brick,B[n],B[m],T[m],T[n]);
      }
    }
  }
  return {stone,brick,ring};
}

// Only the mapped Central approaches receive inferred retaining panels.
// Panels require an uphill bank and are excluded near another railway,
// mapped buildings, roads or platforms. No terrain/track is relocated.
export function railCuttingPanels(world,terrain){
  const panels=[];
  const occupied=(x,z)=>platformAt(world,x,z)||world.index.query([x-3,z-3,x+3,z+3]).some(f=>{
    if(f.kind==="building"&&f.polygon)return pointInPolygon(x,z,f.points);
    if(f.kind==="road"&&!f.polygon)return f.points.slice(1).some((b,i)=>segmentDistanceSq(x,z,f.points[i],b)<((f.width||2)/2+.6)**2);
    return false;
  });
  for(const f of world.railSupportRails||[]){
    if(!CUTTING_RAILS.has(f.osmId)||f.tags.tunnel==="yes")continue;
    for(let i=1;i<f.points.length;i++){
      const a=f.points[i-1],b=f.points[i],dx=b[0]-a[0],dz=b[1]-a[1],l=Math.hypot(dx,dz);
      if(l<.1)continue;
      const nx=dz/l,nz=-dx/l,n=Math.ceil(l/1.5);
      for(const side of [-1,1])for(let k=0;k<n;k++){
        const point=(t,offset)=>[a[0]+dx*t+nx*side*offset,a[1]+dz*t+nz*side*offset];
        const t=k/n,v=(k+1)/n,m=(t+v)/2;
        const p=point(t,3.8),q=point(v,3.8),c=point(m,3.8);
        const h0=mix(f.heights[i-1],f.heights[i],t),h1=mix(f.heights[i-1],f.heights[i],v);
        const g0=terrain.heightAt(...p),g1=terrain.heightAt(...q);
        const top0=Math.min(h0+5,terrain.heightAt(...point(t,7.5))),top1=Math.min(h1+5,terrain.heightAt(...point(v,7.5)));
        if(top0-g0<.7||top1-g1<.7||Math.min(top0-h0,top1-h1)<2)continue;
        if([p,q,c].some(r=>occupied(...r)))continue;
        const radius=Math.hypot(q[0]-p[0],q[1]-p[1])/2+.32;
        if(railSupportConflict(world,...c,Math.min(g0,g1)-.3,Math.max(top0,top1),radius/Math.SQRT2))continue;
        panels.push({p,q,bottom0:g0-.3,bottom1:g1-.3,top0,top1,normal:[nx*side,nz*side]});
      }
    }
  }
  return panels;
}
