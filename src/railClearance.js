import { pointInPolygon, segmentDistanceSq } from "./geo.js";

const CENTRAL="way/28602910";
const DEPOT=new Set(["way/375002061","way/954613881"]);
const buried=f=>f.tags.tunnel==="yes" || Number(f.tags.layer)<0 && f.tags.tunnel;
export function railBuildingAudit(world){
  const hits=[];
  for(const rail of world.features.filter(f=>f.kind==="rail"&&!f.polygon)){
    const buildings=world.index.query(rail.bounds).filter(f=>f.kind==="building"&&f.polygon);
    for(const building of buildings){
      let length=0;
      const runs=[];
      for(let i=1;i<rail.points.length;i++){
        const a=rail.points[i-1],b=rail.points[i],dx=b[0]-a[0],dz=b[1]-a[1],l=Math.hypot(dx,dz);
        if(l<.01)continue;
        const n=Math.max(1,Math.ceil(l/.5));
        let count=0;
        for(let k=0;k<n;k++){
          const t=(k+.5)/n;
          if(pointInPolygon(a[0]+dx*t,a[1]+dz*t,building.points))count++;
        }
        if(!count)continue;
        length+=count*l/n;
        runs.push({a,b,ha:rail.heights?.[i-1],hb:rail.heights?.[i]});
      }
      if(length<=1)continue;
      const type=buried(rail)?"buried":
        building.osmId===CENTRAL?"station-overpass":
        DEPOT.has(building.osmId)&&["building_passage","covered"].includes(rail.tags.tunnel)?"rail-facility":"unexpected";
      hits.push({rail:rail.osmId,building:building.osmId,length,type,runs});
    }
  }
  return hits;
}
export function attachRailClearance(world){
  world.railBuildingHits=railBuildingAudit(world);
  const byId=new Map(world.features.filter(f=>f.kind==="building").map(f=>[f.osmId,f]));
  for(const hit of world.railBuildingHits){
    if(!["station-overpass","rail-facility"].includes(hit.type))continue;
    const f=byId.get(hit.building);
    f.railClearance ||= [];
    for(const {a,b,ha,hb} of hit.runs){
      if(!Number.isFinite(ha)||!Number.isFinite(hb))continue;
      const dx=b[0]-a[0],dz=b[1]-a[1],l=Math.hypot(dx,dz);
      if(l<.01)continue;
      f.railClearance.push({a,b,ha,hb,ux:dx/l,uz:dz/l,length:l,half:2.1,height:4.8});
    }
  }
}
export function clearanceContains(c,x,y,z){
  const dx=x-c.a[0],dz=z-c.a[1],s=dx*c.ux+dz*c.uz,v=dx*c.uz-dz*c.ux;
  const h=c.ha+(c.hb-c.ha)*s/c.length;
  return s>=-1&&s<=c.length+1&&Math.abs(v)<=c.half&&y>=h-.35&&y<=h+c.height;
}
// Each building triangle is partitioned against a convex track clearance
// prism. Keep the outside fragments, with interpolated UVs and normals.
// The remaining upper station frontage and roof stay in their real footprint.
export function subtractRailClearance(triangles,volumes,base){
  const clip=(poly,plane,inside)=>{
    const out=[];
    for(let i=0;i<poly.length;i++){
      const a=poly[i],b=poly[(i+1)%poly.length],fa=plane(a),fb=plane(b);
      const ia=inside?fa>=0:fa<0,ib=inside?fb>=0:fb<0;
      if(ia)out.push(a);
      if(ia!==ib){const t=fa/(fa-fb);out.push(a.map((v,j)=>v+(b[j]-v)*t));}
    }
    return out;
  };
  let pieces=triangles;
  for(const c of volumes){
    const s=p=>(p[0]-c.a[0])*c.ux+(p[2]-c.a[1])*c.uz;
    const v=p=>(p[0]-c.a[0])*c.uz-(p[2]-c.a[1])*c.ux;
    const h=p=>p[1]+base-c.ha-(c.hb-c.ha)*s(p)/c.length;
    const planes=[p=>s(p)+1,p=>c.length+1-s(p),p=>c.half-v(p),p=>c.half+v(p),p=>h(p)+.35,p=>c.height-h(p)];
    const next=[];
    for(const piece of pieces){
      // A polygon wholly outside any prism plane cannot intersect the volume.
      // Preserve it intact rather than fragmenting roofs and remote walls.
      if(planes.some(plane=>piece.every(p=>plane(p)<0))){next.push(piece);continue;}
      let remainder=piece;
      for(const plane of planes){
        if(remainder.length<3)break;
        const outside=clip(remainder,plane,false);
        if(outside.length>=3)next.push(outside);
        remainder=clip(remainder,plane,true);
      }
    }
    pieces=next;
  }
  return pieces.flatMap(poly=>poly.slice(1,-1).map((p,i)=>[poly[0],p,poly[i+2]]));
}


// A bridge support is a vertical square prism. Compare its circumscribed
// radius to the mapped track envelope, and require a vertical overlap.
// A road above a tunnel does not conflict unless its support reaches the bore.
export function railSupportConflict(world,x,z,bottom,top,halfWidth=.9){
  const reach=halfWidth*Math.SQRT2+2.1;
  // The general world index is clipped at the map boundary, even for
  // railway ways extending beyond it. The complete rail list is small.
  const candidates=world.railSupportRails ?? world.features?.filter(f=>f.kind==="rail") ?? world.index.query([x-reach,z-reach,x+reach,z+reach]);
  for(const rail of candidates){
    if(rail.kind!=="rail"||rail.polygon||!rail.heights)continue;
    const b=rail.bounds;
    if(b&&(b[0]>x+reach||b[2]<x-reach||b[1]>z+reach||b[3]<z-reach))continue;
    for(let i=1;i<rail.points.length;i++){
      const a=rail.points[i-1],b=rail.points[i],ha=rail.heights[i-1],hb=rail.heights[i];
      if(!Number.isFinite(ha)||!Number.isFinite(hb))continue;
      if(segmentDistanceSq(x,z,a,b)>reach*reach)continue;
      const dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
      if(len<.01)continue;
      const along=((x-a[0])*dx+(z-a[1])*dz)/len;
      const t0=Math.max(0,Math.min(1,(along-reach)/len));
      const t1=Math.max(0,Math.min(1,(along+reach)/len));
      const h0=ha+(hb-ha)*t0,h1=ha+(hb-ha)*t1;
      if(top>=Math.min(h0,h1)-.35&&bottom<=Math.max(h0,h1)+4.8)return true;
    }
  }
  return false;
}
