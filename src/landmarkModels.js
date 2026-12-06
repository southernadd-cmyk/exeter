import * as THREE from "three";
import {buildingGeometries} from "./buildings.js";
import {roofProfile} from "./landmarks.js";
import {project,pointInPolygon} from "./geo.js";
import {canvas,textureFrom} from "./art.js";
// Exact OSM IDs, not name matches (Guildhall shopping centre is not Guildhall).
// Reference sources and limitations are recorded in docs/landmark-accuracy.md.
export const LANDMARK_MODELS={
 "way/287278414":{key:"guildhall",name:"Guildhall",front:[-3.531699,50.723279],roof:"lead"},
 "way/191449778":{key:"ramm",name:"Royal Albert Memorial Museum",front:[-3.532471,50.725112],roof:"slate"},
 "way/200071228":{key:"customhouse",name:"Custom House",front:[-3.531543,50.718829],roof:"slate"},
 "way/106662226":{key:"pancras",name:"St Pancras Church",roof:"slate"},
 "way/1130957989":{key:"clock",name:"Miles Clock Tower",roof:"lead"}
};
export const LANDMARK_COLOURS={
 guildhall:["#8d8876","#c6bdab","#eee4ce","#293938"],
 ramm:["#785143","#a56e55","#dfc6a1","#35404b"],
 customhouse:["#713a30","#a64832","#f1e6d3","#293e58"],
 pancras:["#634438","#90664c","#bcaa8b","#303735"],
 clock:["#704b3d","#a16b54","#ddd3b5","#27323b"]
};
export const landmarkModel=f=>LANDMARK_MODELS[f.osmId];
function ringOf(f){const r=f.points[0];return r[0][0]===r.at(-1)[0]&&r[0][1]===r.at(-1)[1]?r.slice(0,-1):r;}
function area(r){return r.reduce((s,a,i)=>{const b=r[(i+1)%r.length];return s+a[0]*b[1]-a[1]*b[0];},0)/2;}
function edges(f){
 const r=ringOf(f),sign=area(r)>0?1:-1;
 return r.map((a,i)=>{const b=r[(i+1)%r.length],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz)||1;
 return {a,b,len,ux:dx/len,uz:dz/len,nx:sign*dz/len,nz:-sign*dx/len,x:(a[0]+b[0])/2,z:(a[1]+b[1])/2};});
}
export function landmarkFront(f,model){
 if(!model.front)return null;const q=project(model.front);
 return edges(f).filter(e=>e.len>2).sort((a,b)=>Math.hypot(a.x-q[0],a.z-q[1])-Math.hypot(b.x-q[0],b.z-q[1]))[0];
}
function box(parts,material,w,h,d,x,y,z,angle=0){
 const g=new THREE.BoxGeometry(w,h,d).toNonIndexed();g.rotateY(angle);g.translate(x,y,z);parts.push({material,geometry:g});
}
function facade(parts,e,material,height,offset=.025){
 const pos=[],uv=[],p=(u,v)=>[e.a[0]+e.ux*e.len*u+e.nx*offset,v*height,e.a[1]+e.uz*e.len*u+e.nz*offset];
 for(const [u,v] of [[0,0],[1,0],[1,1],[0,0],[1,1],[0,1]]){pos.push(...p(u,v));uv.push(u,v);}
 const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));g.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));g.computeVertexNormals();parts.push({material,geometry:g});
}
function strip(parts,e,y,h,depth,material,width=e.len){
 box(parts,material,width,h,depth,e.x+e.nx*depth*.25,y,e.z+e.nz*depth*.25,-Math.atan2(e.uz,e.ux));
}
function pediment(parts,e,y,rise,width,material){
 const pos=[],uv=[],p=(u,h)=>[e.x+e.ux*u+e.nx*.06,y+h,e.z+e.uz*u+e.nz*.06];
 for(const q of [p(-width/2,0),p(width/2,0),p(0,rise)])pos.push(...q);
 uv.push(0,0,1,0,.5,1);
 const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));g.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));g.computeVertexNormals();parts.push({material,geometry:g});
}
export function namedLandmarkGeometries(f,world){
 const model=landmarkModel(f);if(!model)return null;
 const key=model.key,clone={...f,architecture:{type:"residential"},tags:{...f.tags}};
 if(!clone.tags["roof:material"])clone.tags["roof:material"]=model.roof==="lead"?"lead":"slate";
 const b=buildingGeometries(clone,world),style=b.style,profile=roofProfile({points:f.points,tags:{...clone.tags,height:String(style.height),"roof:shape":style.shape,"roof:height":String(style.rise)}});
 const parts=[];
 for(const p of b.parts){
   if(p.material==="chimney"||p.material==="equipment"||p.material.startsWith("arch-")){p.geometry.dispose();continue;}
   if(p.material.startsWith("wall-"))p.material="lm-wall-"+key;
   parts.push(p);
 }
 const es=edges(f),front=landmarkFront(f,model),h=profile.base;
 const trim="lm-trim-"+key;
 if(key==="guildhall"&&front){
   facade(parts,front,"lm-front-"+key,h);
   // Four granite piers and the projecting two-storey High Street portico.
   const w=front.len*.96,angle=-Math.atan2(front.uz,front.ux),floor=Math.min(3.5,h*.43);
   for(let i=0;i<4;i++){
     const u=(i/3-.5)*w*.92,x=front.x+front.ux*u+front.nx*.48,z=front.z+front.uz*u+front.nz*.48;
     box(parts,trim,.44,floor,.44,x,floor/2,z,angle);
     box(parts,trim,.62,.22,.62,x,.13,z,angle);
     box(parts,trim,.62,.24,.62,x,floor-.12,z,angle);
   }
   strip(parts,front,floor+.1,.28,.85,trim,w);
   strip(parts,front,h-.25,.36,.6,trim,w);
   for(let i=0;i<12;i++){
     const u=(i/11-.5)*w*.94;box(parts,trim,.18,.55,.24,front.x+front.ux*u+front.nx*.13,h+.08,front.z+front.uz*u+front.nz*.13,angle);
   }
   strip(parts,front,h+.35,.17,.32,trim,w);
   pediment(parts,front,h-.2,Math.min(1.6,style.rise),w*.55,trim);
 }else if(key==="ramm"){
   for(const e of es.filter(e=>e.len>5)){
     facade(parts,e,"lm-front-"+key,h);
     strip(parts,e,h*.53,.18,.24,trim);strip(parts,e,h-.3,.35,.35,trim);
     const bays=Math.min(10,Math.max(2,Math.round(e.len/5)));
     for(let i=0;i<=bays;i++){
       const u=(i/bays-.5)*e.len*.92,x=e.x+e.ux*u,z=e.z+e.uz*u,angle=-Math.atan2(e.uz,e.ux);
       box(parts,trim,.32,h*.86,.35,x,h*.46,z,angle);
       if(i===0||i===bays){box(parts,trim,.56,.8,.56,x,h-.1,z,angle);const g=new THREE.ConeGeometry(.43,1.1,4).toNonIndexed();g.rotateY(angle+Math.PI/4);g.translate(x,h+.7,z);parts.push({material:trim,geometry:g});}
     }
   }
 }else if(key==="customhouse"&&front){
   facade(parts,front,"lm-front-"+key,h);
   strip(parts,front,h*.49,.24,.18,trim);strip(parts,front,h-.16,.28,.36,trim);
   pediment(parts,front,h-.05,Math.min(1.6,style.rise),front.len*.45,trim);
   const r=ringOf(f);
   for(const q of r)for(let y=.4;y<h-.3;y+=.65)box(parts,trim,.32,.32,.32,q[0],y,q[1]);
 }else if(key==="pancras"){
   // The actual small west-gable bellcote, not a generic spire.
   const r=ringOf(f),west=r.reduce((a,b)=>a[0]<b[0]?a:b),near=r.filter(q=>q[0]<west[0]+1.5),x=near.reduce((s,q)=>s+q[0],0)/near.length,z=near.reduce((s,q)=>s+q[1],0)/near.length;
   const y=profile.heightAt([x,z]);
   for(const side of [-1,1])box(parts,"lm-trim-"+key,.32,1.4,.32,x,y+.56,z+side*.42);
   box(parts,trim,.55,.25,1.15,x,y+1.25,z);
   const roof=new THREE.ConeGeometry(.68,.72,4).toNonIndexed();roof.rotateY(Math.PI/4);roof.translate(x,y+1.68,z);parts.push({material:trim,geometry:roof});
   box(parts,"lm-dark-"+key,.25,.55,.3,x,y+.75,z);
 }else if(key==="clock"){
   for(const e of es.filter(e=>e.len>1)){
     facade(parts,e,"lm-front-"+key,h);
     strip(parts,e,h*.73,.24,.28,trim);strip(parts,e,h-.15,.3,.32,trim);
   }
   for(const q of ringOf(f))box(parts,trim,.26,h*.75,.26,q[0],h*.44,q[1]);
 }
 return {...b,parts,model};
}
// Original pixel artwork drawn from architectural reference; not photo textures.
export function landmarkTexture(key,front=false){
 const c=canvas(128),ctx=c.getContext("2d"),[dark,body,trim,glass]=LANDMARK_COLOURS[key];
 const rect=(color,x,y,w,h)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h);};
 rect(body,0,0,128,128);
 for(let y=0;y<128;y+=6){rect(dark,0,y,128,1);for(let x=(y%12?0:10);x<128;x+=20)rect(dark,x,y,1,6);}
 function window(x,y,w,h,arch=false){
   rect(trim,x-2,y-2,w+4,h+4);rect(glass,x,y,w,h);
   if(arch)for(let i=0;i<Math.floor(w/2);i++){const n=Math.floor(w/2)-i;rect(body,x-2,y+i-2,n+1,1);rect(body,x+w-n+1,y+i-2,n+1,1);}
   rect("#98abb1",x+2,y+4,Math.max(1,w*.2),h*.65);
   rect(trim,x+w/2,y,1,h);rect(trim,x,y+h*.52,w,1);
 }
 if(!front){for(let y=12;y<128;y+=42)for(let x=10;x<128;x+=32)window(x,y,12,24,key==="pancras"||key==="ramm");return textureFrom(c,true);}
 if(key==="guildhall"){
   rect(trim,0,0,128,8);rect(trim,0,58,128,8);
   for(let i=0;i<3;i++){window(i*42+9,17,23,34);window(i*42+6,80,30,46,true);}
   for(let i=0;i<4;i++){rect(trim,i*40+2,9,5,49);rect(trim,i*40+2,66,7,62);}
 }else if(key==="ramm"){
   for(let y of [18,76])for(let x of [8,38,68,98])window(x,y,21,38,true);
   rect(trim,0,62,128,5);rect(trim,0,0,128,6);
 }else if(key==="customhouse"){
   rect(trim,0,0,128,4);rect(trim,0,62,128,5);
   for(let i=0;i<5;i++){window(i*25+7,14,13,34);window(i*25+6,79,15,43,true);}
   rect("#28527d",55,84,17,44);
   for(let y=0;y<128;y+=12){rect(trim,0,y,7,7);rect(trim,121,y,7,7);}
 }else if(key==="clock"){
   rect(trim,0,0,128,5);rect(trim,0,33,128,5);rect(trim,0,80,128,5);
   const x=64,y=19,r=18;ctx.fillStyle=trim;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
   ctx.strokeStyle=dark;ctx.lineWidth=2;ctx.stroke();ctx.fillStyle=glass;
   for(let i=0;i<12;i++){const a=i*Math.PI/6;ctx.fillRect(x+Math.sin(a)*14-1,y-Math.cos(a)*14-1,2,2);}
   ctx.beginPath();ctx.moveTo(x,y-10);ctx.lineTo(x,y);ctx.lineTo(x+7,y+4);ctx.stroke();
   for(let u of [9,109])rect(trim,u,38,10,90);
   window(43,91,42,35,true);
 }
 return textureFrom(c,false);
}
