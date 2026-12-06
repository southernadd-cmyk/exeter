import * as THREE from "three";
import { surfaceHeight } from "../elevation.js";
import { MELEE } from "./melee.js";
export const STOCK=[{id:"bat",price:150},{id:"crowbar",price:250}];
export function loadOwned(storage){try{const a=JSON.parse(storage.getItem("exeter-melee")||"[]");return Array.isArray(a)?a:[];}catch{return [];}}
export function purchase(inventory,cash,id){
  const stock=STOCK.find(s=>s.id===id);
  if(!stock||inventory.owned.has(id)||!Number.isFinite(cash)||cash<stock.price)return 0;
  return inventory.acquire(id)?stock.price:0;
}
// Virtual kiosks and caches, deliberately not associated with real shops.
export function equipmentSites(world,walk,contacts){
  const sites=[];
  const defs=[["shop","Exeter College",85,0],["shop","St Thomas",90,0],["bat","St David’s",65,1],["crowbar","The Quayside",85,-1],["bat","St Sidwell’s",95,-1]];
  for(const [kind,area,d,sign] of defs){
    const origin=world.places.find(p=>p.name===area);
    if(!origin)continue;
    const [x,z]=origin.position;
    let best=null;
    for(const e of walk.near(x,z,180)){
      if(e.tags.bridge||e.tags.tunnel||e.length<8)continue;
      const hit=walk.closest(x,z,180,k=>k===e);if(!hit)continue;
      for(const s of [hit.s,Math.max(2,Math.min(e.length-2,hit.s+d)),Math.max(2,Math.min(e.length-2,hit.s-d))]){
        const q=walk.at(e,s),foot=/^(footway|path|pedestrian|steps|cycleway)$/.test(e.tags.highway),off=foot?.5:e.width/2+1.6;
        for(const side of [-1,1]){
          const point=[q.x+q.dz*off*side,q.z-q.dx*off*side],dist=Math.hypot(point[0]-x,point[1]-z);
          if(dist<25||dist>165||world.blocked(...point,.9)||contacts.some(c=>Math.hypot(c.point[0]-point[0],c.point[1]-point[1])<15)||sites.some(c=>Math.hypot(c.point[0]-point[0],c.point[1]-point[1])<25))continue;
          const y=surfaceHeight(world,...point,q.y);
          if(Math.abs(y-q.y)>1.5)continue;
          const score=Math.abs(dist-d)+(foot?0:8)+(sign&&side!==sign?3:0);
          if(!best||score<best.score)best={point,y,score};
        }
      }
    }
    if(best)sites.push({...best,kind,area,name:kind==="shop"?"Equipment kiosk":MELEE.find(w=>w.id===kind).name+" cache"});
  }
  return sites;
}
export class Equipment{
  constructor(game,storage){
    this.game=game;this.storage=storage;
    this.sites=equipmentSites(game.world,game.walk,game.missions.contacts).map(s=>{
      const group=new THREE.Group(),colour=s.kind==="shop"?0x72edb0:0xa8f05b;
      const ring=new THREE.Mesh(new THREE.RingGeometry(.8,1.05,4),new THREE.MeshBasicMaterial({color:colour,side:THREE.DoubleSide}));
      ring.rotation.x=-Math.PI/2;ring.position.y=.08;group.add(ring);
      const box=new THREE.Mesh(new THREE.BoxGeometry(s.kind==="shop"?1.4:.65,.55,.8),new THREE.MeshLambertMaterial({color:s.kind==="shop"?0x245943:0x786038}));
      box.position.y=.3;group.add(box);group.position.set(s.point[0],s.y,s.point[1]);game.view.scene.add(group);
      return {...s,group};
    });
    this.refresh();
  }
  get inventory(){return this.game.player.melee;}
  save(){try{this.storage.setItem("exeter-melee",JSON.stringify([...this.inventory.owned]));}catch{}this.refresh();}
  refresh(){for(const s of this.sites)s.group.visible=s.kind==="shop"||!this.inventory.owned.has(s.kind);}
  get markers(){return this.sites.filter(s=>s.group.visible);}
  get nearby(){const p=this.game.player;if(p.vehicle||p.access)return null;return this.sites.find(s=>s.kind==="shop"&&Math.abs(s.y-p.y)<1.8&&Math.hypot(s.point[0]-p.x,s.point[1]-p.z)<3);}
  buy(id){if(!this.nearby)return false;const price=purchase(this.inventory,this.game.cash,id);if(!price)return false;this.game.addCash(-price,"equipment");this.save();return true;}
  update(){const p=this.game.player;if(p.vehicle||p.access)return;for(const s of this.markers){if(s.kind==="shop"||Math.abs(s.y-p.y)>1.5||Math.hypot(s.point[0]-p.x,s.point[1]-p.z)>1.5)continue;
    if(this.inventory.acquire(s.kind)){this.save();this.game.events.emit("weaponPickup",{id:s.kind});}
  }}
}
