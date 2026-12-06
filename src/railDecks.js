import { segmentDistanceSq } from "./geo.js";

export const RAIL_HEADROOM=4.8;
const DECK_DEPTH=.98; // road surface offset +.12 minus 1.1m slab
const MARGIN=.15;
const mix=(a,b,t)=>a+(b-a)*t;
const lerp=(a,b,t)=>[mix(a[0],b[0],t),mix(a[1],b[1],t)];
const bridge=t=>Boolean(t.bridge&&t.bridge!=="no");
const exposed=f=>!f.polygon&&f.heights&&f.tags.tunnel!=="yes"&&!(Number(f.tags.layer)<0&&f.tags.tunnel&&f.tags.tunnel!=="no");
function intersection(a,b,c,d){
  const x=b[0]-a[0],z=b[1]-a[1],u=d[0]-c[0],v=d[1]-c[1],det=x*v-z*u;
  if(Math.abs(det)<1e-8)return false;
  const q=c[0]-a[0],r=c[1]-a[1],t=(q*v-r*u)/det,s=(q*z-r*x)/det;
  return t>=-1e-8&&t<=1+1e-8&&s>=-1e-8&&s<=1+1e-8;
}
function overlaps(a,b){
  return !a||!b||!(a[0]>b[2]||a[2]<b[0]||a[1]>b[3]||a[3]<b[1]);
}
// Explicit road bridges crossing exposed, non-bridge railways only. Level
// crossings, buried lines and ambiguous bridge-on-bridge cases are untouched.
export function crossingRails(road,rails){
  if(!bridge(road.tags)||!road.heights||road.polygon)return [];
  return rails.filter(f=>exposed(f)&&!bridge(f.tags)&&overlaps(road.bounds,f.bounds)&&
    road.points.slice(1).some((b,i)=>f.points.slice(1).some((d,j)=>intersection(road.points[i],b,f.points[j],d))));
}
function railCeiling(rails,x,z,radius){
  let highest=-Infinity;
  const reach=radius+2.1;
  for(const rail of rails){
    for(let j=1;j<rail.points.length;j++){
      const a=rail.points[j-1],b=rail.points[j],dx=b[0]-a[0],dz=b[1]-a[1],l=Math.hypot(dx,dz);
      if(l<.01||segmentDistanceSq(x,z,a,b)>reach*reach)continue;
      const along=((x-a[0])*dx+(z-a[1])*dz)/l;
      const t0=Math.max(0,Math.min(1,(along-reach)/l)),t1=Math.max(0,Math.min(1,(along+reach)/l));
      const h0=mix(rail.heights[j-1],rail.heights[j],t0),h1=mix(rail.heights[j-1],rail.heights[j],t1);
      if(Number.isFinite(h0)&&Number.isFinite(h1))highest=Math.max(highest,h0,h1);
    }
  }
  return highest;
}
// Conservatively bound each small strip of the actual mitered deck by a
// circle. Include the full deck width, railway envelope and slope. The
// minimum interpolated deck height across the strip determines clearance.
export function auditRailDeck(road,rails,halfWidth,deckEdge){
  const relevant=crossingRails(road,rails);
  if(!relevant.length)return null;
  const P=road.points,H=road.heights,half=halfWidth(road),left=deckEdge(P,1,half),right=deckEdge(P,-1,half);
  const lifts=Array(H.length).fill(0);
  let minClearance=Infinity;
  for(let i=1;i<P.length;i++){
    const steps=Math.max(1,Math.ceil(Math.hypot(P[i][0]-P[i-1][0],P[i][1]-P[i-1][1])/.75));
    for(let k=0;k<steps;k++){
      const t=k/steps,u=(k+1)/steps;
      const corners=[lerp(left[i-1],left[i],t),lerp(left[i-1],left[i],u),lerp(right[i-1],right[i],u),lerp(right[i-1],right[i],t)];
      const x=corners.reduce((s,p)=>s+p[0],0)/4,z=corners.reduce((s,p)=>s+p[1],0)/4;
      const radius=Math.max(...corners.map(p=>Math.hypot(p[0]-x,p[1]-z)));
      const ceiling=railCeiling(relevant,x,z,radius);
      if(!Number.isFinite(ceiling))continue;
      const bottom=Math.min(mix(H[i-1],H[i],t),mix(H[i-1],H[i],u))-DECK_DEPTH;
      const clearance=bottom-ceiling;
      minClearance=Math.min(minClearance,clearance);
      const lift=Math.max(0,RAIL_HEADROOM+MARGIN-clearance);
      lifts[i-1]=Math.max(lifts[i-1],lift);lifts[i]=Math.max(lifts[i],lift);
    }
  }
  return {road:road.osmId,rails:relevant.map(f=>f.osmId),minClearance,lifts};
}
export function correctRailDecks(roads,rails,halfWidth,deckEdge){
  const reports=[];
  for(const road of roads){
    const before=auditRailDeck(road,rails,halfWidth,deckEdge);
    if(!before)continue;
    const lift=before.lifts.slice();
    // Smooth the correction (not the original measured slope) on adjacent
    // vertices. Shared road approaches are connected by gradeRoadApproaches.
    for(let i=1;i<lift.length;i++)lift[i]=Math.max(lift[i],lift[i-1]-.12*Math.hypot(road.points[i][0]-road.points[i-1][0],road.points[i][1]-road.points[i-1][1]));
    for(let i=lift.length-2;i>=0;i--)lift[i]=Math.max(lift[i],lift[i+1]-.12*Math.hypot(road.points[i][0]-road.points[i+1][0],road.points[i][1]-road.points[i+1][1]));
    const maxLift=Math.max(...lift);
    if(maxLift>1e-6){
      road.heights=road.heights.map((h,i)=>h+lift[i]);
      road.base=Math.min(...road.heights);
      road.railDeckAdjusted=true;
    }
    const after=auditRailDeck(road,rails,halfWidth,deckEdge);
    reports.push({...before,maxLift,after:after.minClearance});
  }
  return reports;
}
