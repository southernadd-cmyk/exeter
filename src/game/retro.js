import * as THREE from "three";
import { doorInfo } from "./vehicleAccess.js";

// Original pixel artwork and Three.js integration; no GTA game assets.
// Render the world at a stable logical resolution, leaving the DOM HUD sharp.
export function retroSize(width,height){
  const w=Math.max(1,width),h=Math.max(1,height);
  const scale=Math.min(1,960/w,480/h,360/Math.min(w,h));
  return {width:Math.max(1,Math.round(w*scale)),height:Math.max(1,Math.round(h*scale))};
}

const PPM=12;
export function spriteSize(spec){
  return {width:Math.max(12,Math.round(spec.width*PPM)),height:Math.max(24,Math.round(spec.length*PPM))};
}
function hex(n){return "#"+n.toString(16).padStart(6,"0");}
function shade(n,k,offset=0){
  const c=[n>>16&255,n>>8&255,n&255].map(v=>Math.max(0,Math.min(255,Math.round(v*k+offset))));
  return hex((c[0]<<16)|(c[1]<<8)|c[2]);
}
// Integer-pixel artwork drawn into a native resolution canvas. Geometry,
// collision dimensions, steering, pitch and bridge elevations are unchanged.
export function drawMotor(ctx,type,spec,paint){
  const {width:w,height:h}=spriteSize(spec);
  const fill=(color,x,y,width,height)=>{
    if(width<=0||height<=0)return;
    ctx.fillStyle=color;ctx.fillRect(Math.round(x),Math.round(y),Math.round(width),Math.round(height));
  };
  const body=hex(paint),dark=shade(paint,.52),mid=shade(paint,.78),hi=shade(paint,1.18,14),shine=shade(paint,1.32,27);
  const glass="#304258",glassDark="#1b293a",glassHi="#7897ac",outline="#171823",rubber="#24232b";
  ctx.clearRect(0,0,w,h);
  const long=["bus","decker","ambulance","refuse"].includes(type),box=long||spec.box;
  const round=long?1:type==="sports"?3:2;
  // Tyres, dark silhouette, bumpers and a stepped body rim.
  for(const y of [Math.round(h*.19),Math.round(h*.76)]){
    fill(outline,0,y,4,Math.max(4,h*.12));fill(outline,w-4,y,4,Math.max(4,h*.12));
    fill("#55535a",0,y+1,1,Math.max(2,h*.08));fill("#55535a",w-1,y+1,1,Math.max(2,h*.08));
  }
  for(let y=0;y<h;y++){
    const inset=y===0||y===h-1?round+1:y===1||y===h-2?round:1;
    fill(outline,inset,y,w-inset*2,1);
  }
  for(let y=2;y<h-2;y++){
    const inset=y<4||y>h-5?round:2;
    fill(mid,inset,y,w-inset*2,1);
    fill(body,inset+1,y,w-inset*2-2,1);
  }
  fill(hi,3,4,2,h-8);fill(dark,w-5,4,2,h-8);
  fill(shine,4,3,w-8,1);fill(dark,4,h-4,w-8,1);
  fill(rubber,5,1,w-10,2);fill(rubber,5,h-3,w-10,2);
  // White front and yellow rear registration plates, as on British cars.
  fill("#eee9d9",w/2-3,1,6,1);fill("#d8b331",w/2-3,h-2,6,1);
  for(const x of [3,w-7]){
    fill("#d1d5cb",x,3,4,3);fill("#fff4ca",x+1,3,2,1);
    fill("#782c36",x,h-6,4,3);fill("#e65650",x+1,h-5,3,1);
  }
  const front=Math.max(6,Math.round((spec.cabin?.[0]??0.7)*PPM));
  if(box){
    const cabEnd=long?Math.max(9,Math.round(h*.13)):Math.min(h-10,front+9);
    fill(glassDark,4,6,w-8,cabEnd-6);fill(glass,5,7,w-10,cabEnd-7);
    fill(glassHi,6,7,w-12,1);fill(glassHi,5,8,1,Math.max(1,cabEnd-9));
    fill(dark,3,cabEnd,w-6,2);
    const roof=type==="refuse"?"#aab2b4":long?"#e6e2d3":body;
    fill(roof,4,cabEnd+2,w-8,h-cabEnd-8);
    fill(type==="refuse"?"#d2d6cd":hi,4,cabEnd+2,2,h-cabEnd-8);
    fill(dark,w-6,cabEnd+3,2,h-cabEnd-10);
    for(let y=cabEnd+6;y<h-8;y+=9)fill(type==="refuse"?"#7b8588":mid,6,y,w-12,1);
    if(type==="bus"||type==="decker"){
      for(let y=cabEnd+4;y<h-8;y+=7){fill(glassDark,2,y,3,5);fill(glassDark,w-5,y,3,5);}
      for(const y of [cabEnd+8,Math.round(h*.62)]){fill("#9baba8",w/2-4,y,8,7);fill("#d1d5cb",w/2-3,y+1,6,1);}
      if(type==="decker")fill("#373b45",w/2-3,h-13,6,6);
    }
    if(type==="ambulance"){
      for(let y=cabEnd+2;y<h-7;y+=7){fill("#e3d936",2,y,3,3);fill("#2d9b50",2,y+3,3,4);fill("#2d9b50",w-5,y,3,3);fill("#e3d936",w-5,y+3,3,4);}
      fill("#244dbb",3,cabEnd+4,w-6,3);fill("#84baff",4,cabEnd+4,4,1);
      fill("#244dbb",4,h-10,w-8,3);
    }
  }else{
    const rear=Math.min(h-6,h-Math.max(5,Math.round((spec.cabin?.[1]??.7)*PPM)));
    const glassFront=type==="sports"?6:5,glassRear=type==="saloon"||type==="sports"?6:4;
    const top=Math.min(rear-5,front+glassFront),bottom=Math.max(top+3,rear-glassRear);
    // Tapered glasshouse, windscreen, dark side glass and rear window.
    fill(dark,3,front,w-6,Math.max(3,rear-front));
    fill(glassDark,4,front+1,w-8,rear-front-2);
    fill(glass,5,front+1,w-10,glassFront);
    fill(glassHi,6,front+2,w-12,1);
    fill("#aec5cd",6,front+3,1,Math.max(1,glassFront-3));
    fill(glass,5,bottom,w-10,Math.max(1,rear-bottom-1));
    fill(glassHi,6,bottom+1,w-12,1);
    fill(mid,5,top,w-10,bottom-top);
    fill(body,6,top+1,w-12,bottom-top-2);
    fill(shine,6,top+1,w-12,1);
    fill(hi,6,top+2,1,Math.max(1,bottom-top-3));
    fill(dark,w-7,top+1,1,bottom-top-1);
    fill(glassHi,4,top+2,1,Math.max(1,bottom-top-4));
    fill(glassHi,w-5,top+2,1,Math.max(1,bottom-top-4));
    fill(dark,6,7,w-12,1);fill(hi,6,8,w-12,1);
    fill(outline,0,front+3,3,3);fill(outline,w-3,front+3,3,3);
    fill(hi,1,front+3,2,1);fill(hi,w-3,front+3,2,1);
    if(type==="pickup"){fill(outline,4,bottom+1,w-8,h-bottom-7);for(let x=6;x<w-5;x+=3)fill("#66666b",x,bottom+2,1,h-bottom-9);}
    if(type==="police"){
      for(let y=8;y<h-7;y+=6){fill("#2363ba",2,y,3,3);fill("#e5d832",2,y+3,3,3);fill("#e5d832",w-5,y,3,3);fill("#2363ba",w-5,y+3,3,3);}
      fill("#112c70",3,top+2,w-6,4);fill("#60adff",4,top+2,4,2);fill("#60adff",w-8,top+2,4,2);fill("#e1edf4",w/2-2,top+2,4,2);
    }
    if(spec.sign==="roof"){fill(outline,w/2-4,top+1,8,5);fill("#ffdb62",w/2-3,top+2,6,3);}
    if(spec.sign==="door"){fill("#e7b83d",2,top+1,3,5);fill("#e7b83d",w-5,top+1,3,5);}
  }
  return {width:w,height:h};
}
const textures=new Map(),planes=new Map();
export function motorSprite(type,spec,paint){
  const key=type+":"+paint;
  if(!textures.has(key)){
    const {width,height}=spriteSize(spec),c=document.createElement("canvas");
    c.width=width;c.height=height;
    drawMotor(c.getContext("2d"),type,spec,paint);
    const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;
    t.magFilter=THREE.NearestFilter;t.minFilter=THREE.NearestMipmapLinearFilter;
    textures.set(key,t);
  }
  if(!planes.has(type)){
    const g=new THREE.PlaneGeometry(spec.width,spec.length);
    g.rotateX(-Math.PI/2);
    // Place the sprite above the contact surface, so a bridge deck can
    // occlude cars underneath it exactly as it does the existing models.
    g.translate(0,spec.height*.82,0);planes.set(type,g);
  }
  const material=new THREE.MeshLambertMaterial({map:textures.get(key),color:0xffffff,alphaTest:.5,side:THREE.DoubleSide});
  const mesh=new THREE.Mesh(planes.get(type),material);
  mesh.castShadow=true;mesh.receiveShadow=true;
  // Independent hinged door, hidden when shut. The closed body sprite
  // stays unchanged; an open door extends from the correct side.
  const d=doorInfo(type,spec);
  const pivot=new THREE.Object3D();
  pivot.position.set(d.side*(spec.width/2-.04),spec.height*.82+.025,d.hinge);
  const panel=new THREE.PlaneGeometry(.22,d.length);
  panel.rotateX(-Math.PI/2);panel.translate(0,0,d.length/2);
  const c=document.createElement("canvas");c.width=4;c.height=16;
  const ctx=c.getContext("2d");ctx.fillStyle="#22232b";ctx.fillRect(0,0,4,16);
  ctx.fillStyle=hex(paint);ctx.fillRect(1,1,2,14);
  ctx.fillStyle="#66849a";ctx.fillRect(1,2,2,7);
  ctx.fillStyle=shade(paint,1.2,20);ctx.fillRect(1,10,1,5);
  const tex=new THREE.CanvasTexture(c);tex.colorSpace=THREE.SRGBColorSpace;
  tex.magFilter=tex.minFilter=THREE.NearestFilter;tex.generateMipmaps=false;
  const door=new THREE.Mesh(panel,new THREE.MeshLambertMaterial({map:tex,side:THREE.DoubleSide}));
  door.castShadow=true;pivot.add(door);pivot.visible=false;mesh.add(pivot);
  const sill=new THREE.Mesh(new THREE.PlaneGeometry(.24,d.length*.85).rotateX(-Math.PI/2),new THREE.MeshBasicMaterial({color:0x20232c}));
  sill.position.set(d.side*(spec.width/2-.14),spec.height*.82+.01,d.hinge+d.length*.48);sill.visible=false;mesh.add(sill);
  mesh.userData.accessDoor={pivot,door,side:d.side,info:d,sill};
  return mesh;
}
