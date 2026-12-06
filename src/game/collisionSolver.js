import {vehicleContact,resolveContact,refreshSpeed} from "./driving.js";
// Broad phase on actual oriented-body bounding circles, not driver type.
// Bridge/underpass separation is retained in the narrow phase.
export function candidatePairs(vehicles,cell=12){
  const grid=new Map(),pairs=[],seen=new Set();
  for(let i=0;i<vehicles.length;i++){
    const v=vehicles[i];if(v.sinking>1)continue;
    const r=Math.hypot(v.spec.length,v.spec.width)/2+.15;
    for(let x=Math.floor((v.x-r)/cell);x<=Math.floor((v.x+r)/cell);x++)
      for(let z=Math.floor((v.z-r)/cell);z<=Math.floor((v.z+r)/cell);z++){
        const key=x+","+z,list=grid.get(key)||[];
        for(const j of list){
          const k=j+":"+i;
          if(!seen.has(k)){seen.add(k);pairs.push([j,i]);}
        }
        list.push(i);grid.set(key,list);
      }
  }
  return pairs;
}
export function impactDamage(impact,otherMass,mass){
  const closing=Math.max(0,impact-3.5);
  return Math.min(85,closing*(1.05+closing*.055)*Math.max(.45,Math.min(1.9,otherMass/mass)));
}
export function wallDamage(impact){const s=Math.max(0,impact-3.5);return Math.min(85,s*(1.2+s*.07));}
export function solveVehicles(vehicles,{passes=3,onImpact=()=>{},onMoved=()=>{}}={}){
  const changed=new Set(),hits=new Map();
  for(let pass=0;pass<passes;pass++){
    for(const [i,j] of candidatePairs(vehicles)){
      const a=vehicles[i],b=vehicles[j],c=vehicleContact(a,b);
      if(!c||a.interaction&&b.interaction)continue;
      const impact=resolveContact(a,b,c);
      changed.add(a);changed.add(b);
      const key=i+":"+j,old=hits.get(key);
      if(impact>1.2&&(!old||impact>old.impact))hits.set(key,{a,b,impact,point:c.point});
    }
  }
  for(const v of changed){refreshSpeed(v);onMoved(v);}
  for(const hit of hits.values())onImpact(hit);
  return hits.size;
}
