import * as THREE from "three";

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
  const run=frame>=5;
  const pose=frame===0?0:[2,0,-2,0][(frame-1)%4]*(run?2:1);
  const reach=run?2:0;
  const passing=frame!==0 && ((frame-1)%4===1 || (frame-1)%4===3);
  const lift=passing?((frame-1)%4===1?1:-1):0;
  // Feet and trousers extend in opposite directions on alternating steps.
  for(const [x,dy] of [[5,pose],[9,-pose]]){
    const y=12+dy+(x===5?lift:-lift);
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
  if(frame>=9){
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
    for(let i=0;i<PED_FRAMES+ACCESS_FRAMES;i++){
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
    this.batches=PED_LOOKS.map(look=>Array.from({length:PED_FRAMES},(_,frame)=>{
      const mesh=new THREE.InstancedMesh(pedGeometry(),pedMaterial(look,frame),max);
      mesh.count=0;mesh.visible=false;mesh.frustumCulled=false;
      mesh.castShadow=true;mesh.receiveShadow=true;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(mesh);return mesh;
    }));
    this.dummy=new THREE.Object3D();this.max=max;
  }
  update(list){
    for(const row of this.batches)for(const mesh of row){mesh.count=0;mesh.visible=false;}
    const d=this.dummy;
    for(const p of list.slice(0,this.max)){
      const mesh=this.batches[p.look][gaitFrame(p.phase,p.gait)];
      d.position.set(p.x,p.y,p.z);d.rotation.set(0,-p.heading,0);
      d.updateMatrix();mesh.setMatrixAt(mesh.count++,d.matrix);mesh.visible=true;
    }
    for(const row of this.batches)for(const mesh of row)if(mesh.visible)mesh.instanceMatrix.needsUpdate=true;
  }
}
