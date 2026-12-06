import {roadDeckEdge,roadDeckHalfWidth} from "./elevation.js";

// Match only identified structures, not every footway bridge in Exeter.
// Central west is the listed concrete-panelled, flat-roofed bridge.
// Central east is a separate contemporary steel crossing.
export const STATION_BRIDGE_STYLES={
  "way/32485831":"central",
  "way/32485833":"east",
  "way/215482624":"lattice",
  "way/215482627":"lattice"
};
const quad=(arr,a,b,c,d)=>arr.push(...a,...b,...c,...a,...c,...d);
export function stationBridgeDetails(world){
  const result=[];
  for(const f of world.bridges||[]){
    const style=STATION_BRIDGE_STYLES[f.osmId];
    if(!style||f.kind!=="road"||!f.heights||f.points.length<2)continue;
    const panels=[],glazing=[],roof=[],trim=[],beams=[];
    const sections=(world.roadParapets||[]).filter(p=>p.roadId===f.osmId);
    // Side geometry inherits the collision parapet segments exactly, so
    // RL08's openings at the stair heads remain unobstructed.
    for(const p of sections){
      const len=Math.hypot(p.b[0]-p.a[0],p.b[1]-p.a[1]);
      if(len<.001)continue;
      const at=(t,y)=>[p.a[0]+(p.b[0]-p.a[0])*t,p.ha+(p.hb-p.ha)*t+.12+y,p.a[1]+(p.b[1]-p.a[1])*t];
      const face=(arr,t0,t1,h0,h1)=>quad(arr,at(t0,h0),at(t1,h0),at(t1,h1),at(t0,h1));
      const member=(a,b,r=.045)=>beams.push({a,b,r});
      if(style==="east"){
        face(panels,0,1,.12,1.04);
        member(at(0,1.08),at(1,1.08),.065);
        const n=Math.max(1,Math.ceil(len/1.6));
        for(let j=0;j<=n;j++)member(at(j/n,.08),at(j/n,1.08));
        continue;
      }
      if(style==="central"){
        face(panels,0,1,.03,2.45);
        // Repeated recessed-looking concrete panel joints.
        const n=Math.max(1,Math.ceil(len/1.65));
        for(let j=0;j<=n;j++)member(at(j/n,.05),at(j/n,2.45),.045);
        member(at(0,.13),at(1,.13),.05);
        member(at(0,2.36),at(1,2.36),.055);
      }else{
        face(panels,0,1,.03,.26);
        face(glazing,0,1,1.10,2.28);
        member(at(0,.26),at(1,.26),.065);
        member(at(0,1.10),at(1,1.10),.065);
        member(at(0,2.28),at(1,2.28),.06);
        const n=Math.max(1,Math.ceil(len/1.45));
        for(let j=0;j<n;j++){
          const a=j/n,b=(j+1)/n;
          member(at(a,.27),at(b,1.10),.045);
          member(at(a,1.10),at(b,.27),.045);
          member(at(a,.12),at(a,2.28),.05);
        }
        member(at(1,.12),at(1,2.28),.05);
      }
    }
    // Roof is wholly above the existing walking surface. Use the same
    // mitered edges as the deck; no new pier, deck or rail elevation.
    if(style!=="east"){
      const half=roadDeckHalfWidth(f)+.12;
      const left=roadDeckEdge(f.points,-1,half),right=roadDeckEdge(f.points,1,half);
      const at=(i,p,h)=>[p[0],f.heights[i]+.12+h,p[1]];
      const eave=style==="central"?2.55:2.48, ridge=style==="central"?eave:2.98;
      for(let i=1;i<f.points.length;i++){
        const j=i-1;
        for(const edge of [left,right]){
          const a=at(j,edge[j],eave),b=at(i,edge[i],eave);
          quad(roof,a,b,at(i,f.points[i],ridge),at(j,f.points[j],ridge));
          quad(trim,at(j,edge[j],eave-.12),at(i,edge[i],eave-.12),b,a);
        }
      }
    }
    result.push({id:f.osmId,style,sections,panels,glazing,roof,trim,beams});
  }
  return result;
}
