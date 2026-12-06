import * as THREE from "three";
import { surfaceHeight } from "../elevation.js";

// Explosions, splashes and the mission marker.
export class Effects {
  constructor(game) {
    this.game = game;
    this.scene = game.view.scene;
    this.items = [];
    this.shake = 0;
    this.skidCount=0;this.skidCursor=0;this.skidMax=600;
    const g=new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2);
    this.skids=new THREE.InstancedMesh(g,new THREE.MeshBasicMaterial({color:0x26242a,transparent:true,opacity:.62,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2}),this.skidMax);
    this.skids.count=0;this.skids.frustumCulled=false;
    this.skids.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.skidDummy=new THREE.Object3D();this.scene.add(this.skids);
    this.fireGeometry = new THREE.IcosahedronGeometry(1, 1);
    const ring = new THREE.CylinderGeometry(6, 6, 300, 24, 1, true);
    ring.translate(0, 150, 0);
    this.markerMesh = new THREE.Mesh(
      ring,
      new THREE.MeshBasicMaterial({ color: 0xffdd33, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.markerMesh.visible = false;
    this.scene.add(this.markerMesh);
  }
  skid(v){
    const [fx,fz]=v.forward,rx=-fz,rz=fx;
    const points=[-1,1].map(side=>[v.x-fx*v.spec.length*.31+rx*v.spec.width*.39*side,v.z-fz*v.spec.length*.31+rz*v.spec.width*.39*side]);
    const prev=v.skidPrevious;
    if(!prev){v.skidPrevious=points;return;}
    if(Math.hypot(points[0][0]-prev[0][0],points[0][1]-prev[0][1])<.28)return;
    v.skidPrevious=points;
    for(let i=0;i<2;i++){
      const a=prev[i],b=points[i],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
      if(len>4||len<.03)continue;
      const x=(a[0]+b[0])/2,z=(a[1]+b[1])/2,d=this.skidDummy;
      d.position.set(x,surfaceHeight(this.game.world,x,z,v.y)+.035,z);
      d.rotation.set(0,Math.atan2(dx,dz),0);d.scale.set(.14,1,len+.025);d.updateMatrix();
      this.skids.setMatrixAt(this.skidCursor,d.matrix);
      this.skidCursor=(this.skidCursor+1)%this.skidMax;
      this.skidCount=Math.min(this.skidMax,this.skidCount+1);
    }
    this.skids.count=this.skidCount;this.skids.instanceMatrix.needsUpdate=true;
  }
  marker(target, y = null) {
    this.markerMesh.visible = Boolean(target);
    if (target) this.markerMesh.position.set(target[0], y ?? this.game.world.terrain.heightAt(...target), target[1]);
  }
  explosion(x, y, z) {
    this.shake = 1;
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(
        this.fireGeometry,
        new THREE.MeshBasicMaterial({ color: i < 6 ? 0xffd040 : i < 10 ? 0xff6a10 : 0x333333, transparent: true }),
      );
      m.position.set(x, y + 1, z);
      this.scene.add(m);
      const a = Math.random() * Math.PI * 2,
        s = 2 + Math.random() * 6;
      this.items.push({ mesh: m, age: 0, life: 0.9 + Math.random() * 0.8, v: [Math.cos(a) * s, 4 + Math.random() * 6, Math.sin(a) * s], grow: 1.5 + Math.random() * 2 });
    }
    const light = new THREE.PointLight(0xffa040, 600, 60);
    light.position.set(x, y + 4, z);
    this.scene.add(light);
    this.items.push({ mesh: light, age: 0, life: 0.6, light: true });
  }
  crash(x,y,z,impact){
    if(this.items.length>160)return;
    for(let i=0;i<Math.min(8,Math.ceil(impact/3));i++){
      const a=Math.random()*Math.PI*2,s=1+Math.random()*3;
      const mesh=new THREE.Mesh(this.fireGeometry,new THREE.MeshBasicMaterial({color:i%2?0xffd16a:0xb7b2a7,transparent:true}));
      mesh.position.set(x,y+.6,z);this.scene.add(mesh);
      this.items.push({mesh,age:0,life:.22+Math.random()*.22,v:[Math.cos(a)*s,1.4,Math.sin(a)*s],baseScale:.10,grow:-.05});
    }
  }
  vehicleSmoke(v){
    if(this.items.length>160)return;
    const [fx,fz]=v.forward,mesh=new THREE.Mesh(this.fireGeometry,new THREE.MeshBasicMaterial({color:0x55535a,transparent:true,depthWrite:false}));
    mesh.position.set(v.x+fx*v.spec.length*.32,v.y+v.spec.height*.9,v.z+fz*v.spec.length*.32);this.scene.add(mesh);
    this.items.push({mesh,age:0,life:1.05,v:[v.vx*.1,1.4,v.vz*.1],baseScale:.16,grow:.62,gravity:-.6});
  }
  meleeImpact(x,y,z,weapon="fists",heading=0){
    if(this.items.length>160)return;
    const count=weapon==="fists"?4:7;
    for(let i=0;i<count;i++){
      const a=heading+(i/(count-1)-.5)*2.4,m=new THREE.Mesh(this.fireGeometry,new THREE.MeshBasicMaterial({color:i%2?0xffe6aa:0xffffff,transparent:true}));
      m.position.set(x,y+1.55,z);m.scale.setScalar(.16);this.scene.add(m);
      this.items.push({mesh:m,age:0,life:.13+i*.012,v:[Math.sin(a)*3,.4,-Math.cos(a)*3],grow:-.15,baseScale:.17});
    }
  }
  splash(x, y, z) {
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(this.fireGeometry, new THREE.MeshBasicMaterial({ color: 0xcfe8f0, transparent: true }));
      m.position.set(x, y + 0.5, z);
      this.scene.add(m);
      const a = Math.random() * Math.PI * 2,
        s = 1 + Math.random() * 3;
      this.items.push({ mesh: m, age: 0, life: 0.8, v: [Math.cos(a) * s, 3 + Math.random() * 3, Math.sin(a) * s], grow: 0.6 });
    }
  }
  update(dt) {
    if (this.markerMesh.visible) this.markerMesh.material.opacity = 0.2 + Math.sin(performance.now() / 200) * 0.08;
    for (const it of this.items) {
      it.age += dt;
      const k = it.age / it.life;
      if (it.light) it.mesh.intensity = 600 * (1 - k);
      else {
        it.mesh.position.x += it.v[0] * dt;
        it.mesh.position.y += it.v[1] * dt;
        it.mesh.position.z += it.v[2] * dt;
        it.v[1] -= (it.gravity??6)*dt;
        it.mesh.scale.setScalar(Math.max(.04,(it.baseScale??.4) + it.grow * k));
        it.mesh.material.opacity = 1 - k;
      }
    }
    for (const it of this.items.filter((i) => i.age >= i.life)) {
      this.scene.remove(it.mesh);
      it.mesh.material?.dispose();
    }
    this.items = this.items.filter((i) => i.age < i.life);
  }
}
