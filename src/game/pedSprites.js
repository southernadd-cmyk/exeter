import * as THREE from "three";
import {pedestrianRenderPose} from "./pedestrianMotion.js";
import {inRenderBounds} from "./performance.js";
import {ACCESS_POSES} from "./vehicleAccess.js";
import {SWING_START,SWING_POSES,REACTION,reactionFrame} from "./melee.js";
import { PLAYER_WALK_START,PLAYER_RUN_START,PLAYER_TURN_START } from "./locomotion.js";

// Original overhead pixel art. A cycle is advanced by actual distance
// travelled, not by key presses or a bouncing whole-body model.
export const PED_LOOKS=[
  {shirt:"#b64c39",light:"#eb805c",dark:"#703027",skin:"#d6a078",shade:"#92654e",hair:"#382923",trousers:"#334056"},
  {shirt:"#327db4",light:"#65b3d8",dark:"#254668",skin:"#9b6b49",shade:"#644330",hair:"#262026",trousers:"#44414a"},
  {shirt:"#d3a22b",light:"#f6d264",dark:"#936423",skin:"#e9ba91",shade:"#b98062",hair:"#a97842",trousers:"#304356"},
  {shirt:"#437b52",light:"#82b66f",dark:"#2a5037",skin:"#c18b69",shade:"#885440",hair:"#53352d",trousers:"#363c43"},
  {shirt:"#895491",light:"#bf8ec8",dark:"#57355c",skin:"#77503e",shade:"#52342a",hair:"#29262c",trousers:"#333e51"},
  {shirt:"#c7c4b7",light:"#f0e9d9",dark:"#878781",skin:"#dca986",shade:"#9d6b53",hair:"#77716b",trousers:"#454954"},
];
export const POLICE_LOOK={shirt:"#26394d",light:"#637e98",dark:"#192637",skin:"#d6a078",shade:"#92654e",hair:"#26394d",trousers:"#202b3b",police:true};
export const PLAYER_LOOK={shirt:"#d6a426",light:"#ffdf5d",dark:"#9c6522",skin:"#d9a078",shade:"#986345",hair:"#332a25",trousers:"#34405b"};
export const CONTACT_LOOKS={
  mick:{...PED_LOOKS[0],shirt:"#805237",light:"#b57c4b",dark:"#52372c",hair:"#817368"},
  vera:{...PED_LOOKS[4],shirt:"#75385e",light:"#bf648d",dark:"#46283f",hair:"#743b32"},
  len:{...PED_LOOKS[1],shirt:"#376b86",light:"#80abc4",dark:"#27465a",hair:"#b9b0a0"},
  dot:{...PED_LOOKS[3],shirt:"#47743c",light:"#91ae66",dark:"#2b482c",hair:"#b5b9ad"},
  ron:{...PED_LOOKS[5],shirt:"#5a555c",light:"#93929c",dark:"#37343d",hair:"#4d5058"}
};
export const PED_FRAMES=9; // crowd: idle, four walk poses, four run poses
export const ACCESS_FRAMES=3; // reach, lean, climb
export const MELEE_FRAMES=9; // wind-up, contact, recovery for each weapon
export const KNOCKED_FRAME=21;
export function gaitFrame(distance,state){
  if(state==="idle")return 0;
  const cycle=state==="run"?2.15:1.25;
  const phase=((distance%cycle)+cycle)%cycle;
  return (state==="run"?5:1)+Math.min(3,Math.floor(phase/cycle*4));
}
export function gaitState(distance,dt){
  if(dt<=0||distance<=0.0005)return "idle";
  return distance/dt>3.7?"run":"walk";
}
export function drawPed(ctx,look,frame){
  const w=16,h=20;
  const rect=(c,x,y,a,b)=>{ctx.fillStyle=c;ctx.fillRect(x,y,a,b);};
  const black="#24232a",shoe="#1a1b23";
  ctx.clearRect(0,0,w,h);
  const extended=frame>=PLAYER_WALK_START&&frame<ACCESS_POSES.reach,turn=frame>=PLAYER_TURN_START&&frame<ACCESS_POSES.reach;
  const run=frame>=5&&frame<9||extended&&frame>=PLAYER_RUN_START&&!turn;
  const phase=extended?(turn?frame-PLAYER_TURN_START:frame-(run?PLAYER_RUN_START:PLAYER_WALK_START)):(frame-1)%4;
  const pose=frame===0?0:extended?(turn?[0,1,0,-1][phase]:[0,1,2,1,0,-1,-2,-1][phase]*(run?2:1)):[2,0,-2,0][phase]*(run?2:1);
  const reach=run?1:0;
  const passing=frame!==0&&(extended?phase%4===0:phase===1||phase===3);
  const lift=passing?(phase===0||phase===1?1:-1):0;
  // Feet and trousers extend in opposite directions on alternating steps.
  for(const [x,dy] of [[5,pose],[9,-pose]]){
    const y=Math.max(8,Math.min(15,12+dy+(x===5?lift:-lift)));
    rect(black,x-1,y-1,4,5);
    rect(look.trousers,x,y,2,3);
    rect(shoe,x-1,y+3,4,2);
    rect("#64616a",x,y+3,2,1);
  }
  // Arms swing against the opposite leg, with distinct hands.
  for(const [x,dy] of [[2,-pose],[11,pose]]){
    const y=Math.max(2,Math.min(13,8+dy+(x===2?-lift:lift)));
    rect(black,x-1,y-1,4,5+reach);
    rect(look.dark,x,y,2,4+reach);
    rect(look.light,x,y,1,2);
    rect(look.skin,x,y+3+reach,2,2);
  }
  // Broad shoulders and jacket, then head on top of the silhouette.
  rect(black,4,6,8,8);rect(black,3,7,10,5);
  rect(look.dark,4,7,8,6);rect(look.shirt,5,7,6,5);
  rect(look.light,5,7,5,1);rect(look.light,5,8,1,3);
  rect(look.dark,10,10,1,3);
  rect(black,5,3,6,6);rect(black,4,4,8,4);
  rect(look.shade,5,4,6,4);
  rect(look.skin,6,3,4,5);
  rect(look.hair,5,4,6,3);rect(look.hair,6,3,4,2);
  rect(look.shade,10,5,1,2);rect(look.skin,5,5,1,1);
  rect(look.skin,10,3,1,1);
  // Nose/front highlight gives the rotating sprite a readable direction.
  rect(look.skin,7,2,2,2);rect(look.shade,7,2,1,1);
  if(frame>=9&&frame<12){
    // Side-reaching hand and a tucked/crouched silhouette for climbing.
    ctx.clearRect(0,0,w,h);
    const crouch=frame-9;
    rect(black,4,6+crouch,8,8-crouch);rect(look.shirt,5,7+crouch,6,6-crouch);
    rect(look.light,5,7+crouch,5,1);
    rect(black,5,12,3,5);rect(black,9,12-crouch,3,5);
    rect(look.trousers,6,13,1,3);rect(look.trousers,10,13-crouch,1,3);
    rect(black,5,3+crouch,6,6);rect(look.skin,6,3+crouch,4,5);
    rect(look.hair,5,4+crouch,5,3);
    rect(black,7,1+crouch,4,4);rect(look.skin,8,1+crouch,2,3);
    rect(look.dark,3,8+crouch,2,4);
  }
  if(frame>=12&&frame<21){
    const weapon=Math.floor((frame-12)/3),pose=(frame-12)%3;
    ctx.clearRect(0,0,w,h);
    // Feet planted, shoulders turned, then the striking arm extends north.
    rect(black,4,12,4,6);rect(look.trousers,5,13,2,3);rect(shoe,4,16,4,2);
    rect(black,9,12,4,5);rect(look.trousers,10,13,2,2);rect(shoe,9,15,4,2);
    rect(black,4,6,8,8);rect(look.shirt,5,7,6,6);rect(look.light,5,7,5,1);
    rect(black,2,6,4,6);rect(look.dark,3,7,2,4);rect(look.skin,3,6,2,2);
    const armX=pose===0?12:pose===1?10:11,armY=pose===0?8:pose===1?2:5;
    rect(black,armX-1,armY,4,7);rect(look.dark,armX,armY+1,2,5);rect(look.skin,armX,armY,2,2);
    rect(black,5,3,6,6);rect(look.skin,6,3,4,5);rect(look.hair,5,4,6,3);
    if(weapon){
      const colour=look.police?"#545966":weapon===1?"#ac7950":"#8d9bab",edge=look.police?"#1c222b":weapon===1?"#56371f":"#454b56";
      if(pose===0){rect(edge,13,2,2,8);rect(colour,13,2,1,7);}
      else if(pose===1){rect(edge,10,0,6,2);rect(colour,10,0,5,1);}
      else {rect(edge,12,1,2,7);rect(colour,12,1,1,6);}
      if(weapon===2)rect(edge,pose===1?15:12,pose===1?1:0,2,2);
    }
  }else if(frame===KNOCKED_FRAME){
    ctx.clearRect(0,0,w,h);
    rect(black,1,7,14,6);rect(look.trousers,2,8,5,4);rect(look.shirt,7,8,4,4);
    rect(look.skin,11,8,3,4);rect(look.hair,13,8,2,4);rect(shoe,1,7,2,6);
    rect(look.dark,8,5,4,3);rect(look.skin,11,5,2,2);
  }
  if(frame>=ACCESS_POSES.reach&&frame<=ACCESS_POSES.stumble){
    ctx.clearRect(0,0,w,h);
    const lean=frame===ACCESS_POSES.lean,step=frame===ACCESS_POSES.step,seat=frame===ACCESS_POSES.seat,pull=frame===ACCESS_POSES.pull,stumble=frame===ACCESS_POSES.stumble,stand=frame===ACCESS_POSES.stand;
    const shift=lean||seat?2:0,bodyY=seat?9:6+shift;
    rect(black,4,bodyY,8,7);rect(look.shirt,5,bodyY+1,6,5);rect(look.light,5,bodyY+1,5,1);
    rect(black,4,12+shift,4,step?6:4);rect(look.trousers,5,13+shift,2,step?4:2);
    rect(black,9,step?10:12+shift,4,5);rect(look.trousers,10,step?11:13+shift,2,3);
    const armY=pull?5:seat||stand?8:stumble?6:2;
    rect(black,2,stumble?5:bodyY+1,4,6);rect(look.dark,3,stumble?6:bodyY+2,2,4);
    rect(black,10,armY,4,pull?6:5);rect(look.skin,11,armY,2,2);rect(look.dark,11,armY+2,2,3);
    const headY=seat?7:lean?5:3;
    rect(black,5,headY,6,6);rect(look.skin,6,headY,4,5);rect(look.hair,5,headY+1,6,3);
    if(pull||stumble){rect(black,0,5,4,4);rect(look.skin,1,5,2,2);}
  }
  if(frame>=SWING_START&&frame<REACTION.flinch){
    ctx.clearRect(0,0,w,h);
    const weapon=Math.floor((frame-SWING_START)/SWING_POSES),p=(frame-SWING_START)%SWING_POSES;
    const shift=[0,1,-1,-1,0,0][p],hx=[12,13,8,4,3,11][p],hy=[9,5,0,2,6,8][p];
    rect(black,4,13,4,5);rect(look.trousers,5,14,2,3);rect(black,9,11,4,6);rect(look.trousers,10,12,2,3);
    rect(black,4+shift,6,8,8);rect(look.shirt,5+shift,7,6,6);rect(look.light,5+shift,7,5,1);
    rect(black,2,6,4,5);rect(look.dark,3,7,2,3);rect(look.skin,3,6,2,2);
    rect(black,5+shift,3,6,6);rect(look.skin,6+shift,3,4,5);rect(look.hair,5+shift,4,6,3);
    rect(black,Math.min(hx,10),Math.min(hy,8),Math.abs(hx-10)+3,3);
    rect(look.dark,Math.min(hx,10)+1,Math.min(hy,8)+1,Math.abs(hx-10)+1,2);
    rect(black,hx-1,hy,4,3);rect(look.skin,hx,hy,2,2);
    if(weapon){
      const col=look.police?"#89919c":weapon===1?"#bc9161":"#a4b3be",edge=weapon===1?"#583e27":"#48515e";
      const points=weapon===1?[[14,15],[15,1],[8,0],[1,1],[0,7],[13,14]]:[[15,13],[15,0],[8,0],[0,2],[1,7],[14,13]];
      const [tx,ty]=points[p],len=Math.max(Math.abs(tx-hx),Math.abs(ty-hy),1);
      for(let i=0;i<=len;i++){const x=Math.round(hx+(tx-hx)*i/len),y=Math.round(hy+(ty-hy)*i/len);rect(edge,x,y,2,2);rect(col,x,y,1,1);}
      if(weapon===2)rect(col,Math.max(0,tx-1),ty,3,1);
    }
  }
  if(frame>=REACTION.flinch){
    ctx.clearRect(0,0,w,h);
    if(frame===REACTION.fall){rect(black,2,7,12,7);rect(look.trousers,3,8,5,5);rect(look.shirt,8,8,4,5);rect(look.skin,12,8,3,4);}
    else{
      const shift=frame===REACTION.stumble?2:frame===REACTION.rise?3:1;
      rect(black,4,7+shift,8,7);rect(look.shirt,5,8+shift,6,5);
      rect(black,4,13,4,5);rect(look.trousers,5,14,2,3);rect(black,9,12,4,6);rect(look.trousers,10,13,2,3);
      rect(black,5,4+shift,6,6);rect(look.skin,6,4+shift,4,4);rect(look.hair,5,5+shift,6,3);
      rect(black,1,5,4,5);rect(look.skin,2,5,2,2);rect(black,11,4,4,6);rect(look.skin,12,4,2,2);
    }
  }
  if(look.police&&frame!==KNOCKED_FRAME){rect("#172331",5,3,6,3);rect("#b3bdc9",7,3,2,1);rect("#172331",5,6,6,1);}
  return {width:w,height:h};
}
let geometry;
function pedGeometry(){
  if(!geometry){
    geometry=new THREE.PlaneGeometry(1.10,1.38);
    geometry.rotateX(-Math.PI/2);
    geometry.translate(0,1.48,0);
  }
  return geometry;
}
const banks=new WeakMap();
function framesFor(look){
  if(!banks.has(look)){
    const frames=[];
    const count=REACTION.rise+1;
    for(let i=0;i<count;i++){
      const canvas=document.createElement("canvas");canvas.width=16;canvas.height=20;
      drawPed(canvas.getContext("2d"),look,i);
      const t=new THREE.CanvasTexture(canvas);t.colorSpace=THREE.SRGBColorSpace;
      t.magFilter=THREE.NearestFilter;t.minFilter=THREE.NearestFilter;
      t.generateMipmaps=false;frames.push(t);
    }
    banks.set(look,frames);
  }
  return banks.get(look);
}
function pedMaterial(look,frame=0){
  return new THREE.MeshLambertMaterial({map:framesFor(look)[frame],alphaTest:.5,side:THREE.DoubleSide});
}
export function personSprite(look){
  const mesh=new THREE.Mesh(pedGeometry(),pedMaterial(look));
  mesh.castShadow=true;mesh.receiveShadow=true;
  mesh.userData.frames=framesFor(look);mesh.userData.frame=0;
  return mesh;
}
export function setPedFrame(mesh,frame){
  if(mesh.userData.frame!==frame){
    mesh.material.map=mesh.userData.frames[frame];mesh.userData.frame=frame;
  }
}
// Instancing keeps crowd rendering bounded by occupied appearance/pose
// combinations, not the number of pedestrians. Empty batches are invisible.
export class PedSpriteCrowd {
  constructor(scene,max){
    this.frameIds=[...Array.from({length:PED_FRAMES},(_,i)=>i),KNOCKED_FRAME,...Array.from({length:SWING_POSES},(_,i)=>SWING_START+i),...Object.values(REACTION)];
    this.batches=PED_LOOKS.map(look=>this.frameIds.map(frame=>{
      const mesh=new THREE.InstancedMesh(pedGeometry(),pedMaterial(look,frame),max);
      mesh.count=0;mesh.visible=false;mesh.frustumCulled=false;
      mesh.castShadow=true;mesh.receiveShadow=true;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(mesh);return mesh;
    }));
    this.dummy=new THREE.Object3D();this.max=max;
  }
  update(list,alpha=1,bounds=null){
    for(const row of this.batches)for(const mesh of row){mesh.count=0;mesh.visible=false;}
    const d=this.dummy;
    for(const p of list){
      if(!inRenderBounds(p,bounds))continue;
      const frame=reactionFrame(p)??p.attackFrame??gaitFrame(p.phase,p.gait);
      const mesh=this.batches[p.look][Math.max(0,this.frameIds.indexOf(frame))];if(mesh.count>=this.max)continue;
      const q=pedestrianRenderPose(p,alpha);
      d.position.set(q.x,q.y,q.z);d.rotation.set(0,-q.heading,0);
      d.updateMatrix();mesh.setMatrixAt(mesh.count++,d.matrix);mesh.visible=true;
    }
    for(const row of this.batches)for(const mesh of row)if(mesh.visible)mesh.instanceMatrix.needsUpdate=true;
  }
}
