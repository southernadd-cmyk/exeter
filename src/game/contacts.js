import * as THREE from "three";
import { personGeometry } from "./models.js";
import { surfaceHeight } from "../elevation.js";
import { missionRoute } from "./navigation.js";

// Entirely fictional characters; area names are meeting locations, not
// allegations about actual businesses, residents or organisations.
export const CONTACTS = [
  {id:"mick",name:"Mick 'The Meter' Marsh",area:"Exeter College",meet:"Hele Road",colour:0x805237,portrait:"mick",job:"Motor delivery",vehicle:true,line:"I've got a buyer waiting. Get a motor over to {place}, keep it in one piece, and we're square."},
  {id:"vera",name:"Vera 'The Ledger' Pike",area:"The Quayside",meet:"Quayside",colour:0x75385e,portrait:"vera",job:"Urgent courier",vehicle:false,line:"A little envelope needs to be at {place}. No questions. Walk, run or drive — just don't be late."},
  {id:"len",name:"Len 'Two-Tone' Rudge",area:"St David’s",meet:"St David’s",colour:0x376b86,portrait:"len",job:"Getaway motor",vehicle:true,line:"A mate needs wheels at {place}. Find a decent car and leave it there before the clock runs out."},
  {id:"dot",name:"Dot 'The Duchess' Bell",area:"St Sidwell’s",meet:"Sidwell Street",colour:0x47743c,portrait:"dot",job:"Collection run",vehicle:false,line:"I've arranged a collection at {place}. Get there sharpish. I pay for results, not excuses."},
  {id:"ron",name:"Ron 'The Ferry' Vale",area:"St Thomas",meet:"St Thomas",colour:0x5a555c,portrait:"ron",job:"Cross-town delivery",vehicle:true,line:"There's a job across town at {place}. Bring a motor, not a bus. I'll make it worth your while."},
];

export function contactPositions(world, walk) {
  const found=[];
  for(const def of CONTACTS){
    const area=world.places.find(p=>p.name===def.area);
    if(!area) continue;
    const [x,z]=area.position;
    const edges=walk.near(x,z,65).filter(e=>!e.tags.bridge && !e.tags.tunnel);
    let best=null;
    for(const e of edges) {
      const hit=walk.closest(x,z,65,k=>k===e);
      if(!hit) continue;
      const q=walk.at(e,hit.s);
      const foot=/^(footway|path|pedestrian|steps|cycleway)$/.test(e.tags.highway);
      const off=foot?0:e.width/2+1.3;
      for(const side of [-1,1]){
        const point=[q.x+q.dz*off*side,q.z-q.dx*off*side];
        if(world.blocked(...point,0.8)) continue;
        const score=Math.hypot(point[0]-x,point[1]-z)+(foot?0:8);
        if(!best || score<best.score) best={point,score,y:surfaceHeight(world,...point,q.y)};
      }
    }
    if(best) found.push({...def,point:best.point,y:best.y});
  }
  return found;
}
export function createContacts(game) {
  return contactPositions(game.world,game.walk).map(c=>{
    const mesh=new THREE.Mesh(personGeometry(),new THREE.MeshLambertMaterial({vertexColors:true,color:c.colour}));
    mesh.position.set(c.point[0],c.y,c.point[1]);
    mesh.scale.setScalar(1.12);mesh.castShadow=true;
    const ring=new THREE.Mesh(new THREE.RingGeometry(0.8,1.1,16),new THREE.MeshBasicMaterial({color:0xff71cf,side:THREE.DoubleSide}));
    ring.rotation.x=-Math.PI/2;ring.position.set(c.point[0],c.y+0.08,c.point[1]);
    game.view.scene.add(mesh,ring);
    return {...c,mesh,ring};
  });
}
export function nearContact(contacts,player,radius=4.5) {
  if(player.vehicle) return null;
  const [x,y,z]=player.position;
  return contacts.filter(c=>Math.abs(c.y-y)<2 && Math.hypot(c.point[0]-x,c.point[1]-z)<=radius)
    .sort((a,b)=>Math.hypot(a.point[0]-x,a.point[1]-z)-Math.hypot(b.point[0]-x,b.point[1]-z))[0]||null;
}
export function findJob(game,contact,random=Math.random) {
  const [x,z]=contact.point;
  const candidates=game.world.locations.filter(l=>{
    const d=Math.hypot(l.point[0]-x,l.point[1]-z);
    return l.name && d>300 && d<1600;
  });
  // Bounded search for an actual reachable destination.
  for(let i=0;i<Math.min(36,candidates.length);i++){
    const j=i+Math.floor(random()*(candidates.length-i));
    [candidates[i],candidates[j]]=[candidates[j],candidates[i]];
    const place=candidates[i],net=contact.vehicle?game.drive:game.walk;
    const hit=net.closest(...place.point,45,e=>!e.busOnly);
    if(!hit) continue;
    const p=net.at(hit.edge,hit.s),target=[p.x,p.z];
    const route=missionRoute(net,[x,contact.y,z],target,{targetY:p.y});
    if(route.length<2) continue;
    let distance=0;
    for(let k=1;k<route.length;k++)distance+=Math.hypot(route[k][0]-route[k-1][0],route[k][1]-route[k-1][1]);
    return {contact,place,target,y:p.y,time:Math.ceil(distance/(contact.vehicle?6:4)+45),reward:Math.round((distance/2+100)/10)*10};
  }
  return null;
}
