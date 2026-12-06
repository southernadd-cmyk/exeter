import * as THREE from "three";
import {buildingGeometries} from "./buildings.js";
import {roofProfile} from "./landmarks.js";
import {project,pointInPolygon} from "./geo.js";
import {canvas,textureFrom} from "./art.js";
// Exact OSM IDs, not name matches (Guildhall shopping centre is not Guildhall).
// Reference sources and limitations are recorded in docs/landmark-accuracy.md.
export const LANDMARK_MODELS={
 "way/200071239":{key:"prospect",name:"The Prospect Inn",front:[-3.53079,50.71860],roof:"slate",retainRetail:true},
 "way/131430159":{key:"quayAntiques",name:"Exeter Quay Antiques",front:[-3.53127,50.71852],roof:"slate",retainRetail:true},
 "way/193688745":{key:"quayClimb",name:"Quay Climbing Centre",front:[-3.53085,50.71649],roof:"slate",retainRetail:true},
 "way/200071256":{key:"quayWarehouse",name:"Quayside warehouse range",front:[-3.53035,50.71842],roof:"slate",retainRetail:true},
 "way/1024956472":{key:"sidwellRetail",name:"Adjacent retail block",front:[-3.52660,50.72551],roof:"flat",retainRetail:true},
 "way/923930861":{key:"sidwellPoint",name:"St Sidwell’s Point",front:[-3.52402,50.72565],roof:"flat"},
 "way/83891471":{key:"sidwellParish",name:"St Sidwell’s Community Centre",front:[-3.52529,50.72712],roof:"lead"},
 "way/39537875":{key:"johnLewis",name:"John Lewis",front:[-3.52688,50.72572],roof:"flat",retainRetail:true},
 "way/283406587":{key:"tuckers",name:"Tuckers Hall",front:[-3.53515755,50.72067875],roof:"slate"},
 "way/281565583":{key:"priory",name:"St Nicholas Priory",front:[-3.5350158,50.7218729],roof:"slate"},
 "way/177964269":{key:"maryarches",name:"St Mary Arches",tower:[-3.533945,50.722298],towerWidth:3.4,roof:"slate"},
 "way/177964270":{key:"stolave",name:"St Olave’s Church",tower:[-3.53394,50.721724],towerWidth:3.5,roof:"slate"},
 "way/50362877":{key:"sacredheart",name:"Sacred Heart Church",tower:[-3.53112,50.72148],towerWidth:5,roof:"slate"},
 "way/278216115":{key:"cornexchange",name:"Exeter Corn Exchange",front:[-3.5329628,50.72152695],roof:"flat",retainRetail:true},
 "way/41713684":{key:"princessNorth",name:"Princesshay north retail block",front:[-3.52835,50.72485],roof:"flat",retailComplex:true},
 "way/167238710":{key:"princessEast",name:"Princesshay east retail block",front:[-3.52720,50.72539],roof:"flat",retailComplex:true},
 "way/167238730":{key:"princessSouth",name:"Princesshay south retail block",front:[-3.52774,50.72452],roof:"flat",retailComplex:true},
 "way/177199546":{key:"princessSquare",name:"Princesshay square retail block",front:[-3.52842,50.72400],roof:"flat",retailComplex:true},
 "way/7972912":{key:"guildCentre",name:"Guildhall Shopping Centre main block",front:[-3.53176,50.72438],roof:"flat",retailComplex:true},
 "way/286628688":{key:"guildHigh",name:"Guildhall Shopping Centre High Street block",front:[-3.53211,50.72306],roof:"flat",retailComplex:true},
 "way/522644781":{key:"guildParking",name:"Guildhall Car Park",roof:"flat",retailComplex:true},
 "way/287278414":{key:"guildhall",name:"Guildhall",front:[-3.531699,50.723279],roof:"lead"},
 "way/191449778":{key:"ramm",name:"Royal Albert Memorial Museum",front:[-3.532471,50.725112],roof:"slate"},
 "way/200071228":{key:"customhouse",name:"Custom House",front:[-3.531543,50.718829],roof:"slate"},
 "way/106662226":{key:"pancras",name:"St Pancras Church",roof:"slate"},
 "way/1130957989":{key:"clock",name:"Miles Clock Tower",roof:"lead"},
 "way/28602973":{key:"stdavids",name:"Exeter St Davids Station",front:[-3.54316,50.72913],roof:"lead"},
 "way/28602910":{key:"central",name:"Exeter Central Station",front:[-3.53301,50.72582],cupola:[-3.53308,50.72581],roof:"slate"},
 "way/1346430261":{key:"davidchurch",name:"St David’s Church",tower:[-3.53799,50.72745],roof:"slate"},
 "way/177964268":{key:"marysteps",name:"St Mary Steps",tower:[-3.53478,50.71989],roof:"slate"},
 "way/287694614":{key:"mols",name:"Mol’s Coffee House",front:[-3.53000985,50.7233746],roof:"slate"},
 "way/287694283":{key:"institution",name:"Devon and Exeter Institution",front:[-3.52933975,50.7230501],roof:"slate"},
 "way/177964266":{key:"stmartin",name:"St Martin’s Church",tower:[-3.529994,50.723481],roof:"slate",towerWidth:3.2},
 "way/50365318":{key:"ststephen",name:"St Stephen’s Church",tower:[-3.529987,50.724038],roof:"slate",towerWidth:3.2},
 "way/1029023092":{key:"stpetrock",name:"St Petrock’s Church",tower:[-3.532245,50.722766],roof:"slate",towerWidth:3.2},
 "way/202550311":{key:"hele",name:"Exeter College Hele Building",front:[-3.53819,50.72823],roof:"lead"}
};
export const LANDMARK_COLOURS={
 prospect:["#a19d90","#e8e5db","#f4f0e5","#525c5e"],
 quayAntiques:["#704338","#a05d43","#cfb18a","#274c69"],
 quayClimb:["#65433b","#985b48","#d4b278","#53656c"],
 quayWarehouse:["#785344","#aa755e","#d8c9ac","#485b60"],
 johnLewis:["#42525a","#c7c8c1","#e4e1d8","#6b929c"],
 sidwellPoint:["#263849","#c8c8be","#e2e0d5","#385c7c"],
 sidwellParish:["#8b7659","#c7ad82","#e0cdb0","#34464a"],
 johnLewisTower:["#586064","#c7c5b9","#e0ded2","#547782"],
 sidwellBell:["#48565b","#726757","#68787d","#536e5b"],
 sidwellRetail:["#69534a","#a9937d","#d4c7b0","#43565c"],
 tuckers:["#674537","#a1684c","#d7c29e","#303a3b"],
 priory:["#765040","#a37b5e","#c4ae8b","#373d3d"],
 maryarches:["#665b51","#998678","#d2c2a9","#3b454b"],
 stolave:["#704639","#9f7255","#cbb391","#353e41"],
 sacredheart:["#66616a","#a19a91","#e2d8bf","#37434b"],
 cornexchange:["#67564b","#ab8268","#dfdcd0","#4d707c"],
 princessNorth:["#505b60","#b9b8ad","#e3e3d8","#52767e"],
 princessEast:["#794f43","#b58068","#d9d4c9","#42636b"],
 princessSouth:["#776050","#ac886d","#d9d2bd","#52747f"],
 princessSquare:["#656663","#dad9d0","#f1eee3","#64828b"],
 guildCentre:["#655e50","#b7a58e","#e4d8bf","#475f65"],
 guildHigh:["#595e61","#d2c9bc","#e3ddcd","#526f79"],
 guildParking:["#52565a","#8c8c87","#d4d2c8","#323e43"],
 mols:["#292b2a","#ece7d8","#f3eee0","#272d32"],
 institution:["#a39c8d","#d3ccbc","#eee5d4","#384954"],
 stmartin:["#795241","#a37c63","#e9ddc3","#344047"],
 ststephen:["#78503e","#a17157","#d8c5a1","#344047"],
 stpetrock:["#705348","#a0876d","#d7cbb2","#343f42"],
 guildhall:["#8d8876","#c6bdab","#eee4ce","#293938"],
 ramm:["#785143","#a56e55","#dfc6a1","#35404b"],
 customhouse:["#713a30","#a64832","#f1e6d3","#293e58"],
 pancras:["#634438","#90664c","#bcaa8b","#303735"],
 clock:["#704b3d","#a16b54","#ddd3b5","#27323b"],
 stdavids:["#847d66","#c5b99a","#e2d5b5","#32474e"],
 central:["#754536","#a96652","#e7dbc3","#33444b"],
 davidchurch:["#77776d","#a9a69a","#dcd2bd","#303b40"],
 marysteps:["#704438","#a36d51","#d1bb94","#333b3b"],
 hele:["#527e7f","#7ba7a8","#e4e8df","#344d59"]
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
 const surveyed=Number.parseFloat(f.tags.height)||Number.parseFloat(f.tags["building:levels"])*3+1||12;
 if(key==="johnLewis"){
   // The bundled elevation record is a footprint-wide maximum, not a separate podium survey.
   clone.tags.height=String(Math.min(surveyed,Math.max(8,surveyed*.48)));
   clone.tags["roof:shape"]="flat";clone.tags["roof:height"]="0";
 }
 if(key==="sidwellParish"){
   clone.tags["roof:shape"]="gabled";clone.tags["roof:material"]="copper";
   clone.tags.height=String(surveyed);
   clone.tags["roof:height"]=String(Math.min(2.8,surveyed*.22));
 }
 if(model.tower){
   // The survey maximum represents the tower, not the entire nave. Retain
   // that top level, reconstruct a lower nave and a separate square tower.
   clone.tags.height=String(Math.min(surveyed*.65,Math.max(5,Number.parseFloat(f.tags["roof:height"])||surveyed*.51)));
   clone.tags["roof:shape"]="gabled";clone.tags["roof:height"]=String(Math.min(3,Number(clone.tags.height)*.3));
 }
 if(["tuckers","priory","prospect","quayWarehouse"].includes(key)&&!clone.tags["roof:shape"])clone.tags["roof:shape"]="gabled";
 if(["cornexchange","johnLewis","sidwellPoint","sidwellRetail"].includes(key)&&!clone.tags["roof:shape"])clone.tags["roof:shape"]="flat";
 if(key==="institution"&&!clone.tags["roof:shape"])clone.tags["roof:shape"]="hipped";
 if(key==="central"&&!clone.tags["roof:shape"])clone.tags["roof:shape"]="hipped";
 if(key==="stdavids")clone.tags["roof:shape"]="flat";
 if(model.retailComplex&&!clone.tags["roof:shape"])clone.tags["roof:shape"]="flat";
 if(!clone.tags["roof:material"])clone.tags["roof:material"]=model.roof==="lead"?"lead":"slate";
 const b=buildingGeometries(clone,world),style=b.style,profile=roofProfile({points:f.points,tags:{...clone.tags,height:String(style.height),"roof:shape":style.shape,"roof:height":String(style.rise)}});
 const parts=[];
 for(const p of b.parts){
   if(p.material==="chimney"||p.material==="equipment"||p.material.startsWith("arch-")){p.geometry.dispose();continue;}
   if(p.material.startsWith("wall-"))p.material="lm-wall-"+key;
   else if(model.retailComplex&&style.shape==="flat"&&/^(flat|slate|red|lead)\d$/.test(p.material)){
     p.material="lm-roof-"+key;
     // Parking texture repeats on a ten-metre module: each bay is about 2.5m wide.
     if(key==="guildParking"){
       const uv=p.geometry.getAttribute("uv");for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*.4,uv.getY(i)*.4);
     }
   }
   parts.push(p);
 }
 const es=edges(f),front=landmarkFront(f,model),h=profile.base;
 const trim="lm-trim-"+key;
 if(["prospect","quayAntiques","quayClimb","quayWarehouse"].includes(key)){
   const grand=key==="quayClimb",warehouse=key==="quayWarehouse";
   const street=grand?es.filter(e=>e.len>5):warehouse?es.filter(e=>e.len>6):[front].filter(Boolean);
   for(const e of street){
     facade(parts,e,"lm-front-"+key,h,.04);
     strip(parts,e,h-.13,.22,.22,trim);
     const bays=Math.max(1,Math.min(14,Math.round(e.len/(grand?4.2:warehouse?3.4:3.6))));
     const angle=-Math.atan2(e.uz,e.ux);
     if(grand||warehouse){
       for(const y of [h*.46,h*.75])strip(parts,e,y,.20,.16,trim);
       for(let i=0;i<=bays;i++){
         const u=(i/bays-.5)*e.len*.95;
         box(parts,trim,.18,h*.88,.22,e.x+e.ux*u+e.nx*.08,h*.46,e.z+e.uz*u+e.nz*.08,angle);
       }
     }
     if(key==="quayAntiques"){
       for(let i=0;i<=bays;i++){
         const u=(i/bays-.5)*e.len*.93;
         box(parts,"lm-dark-"+key,.12,h*.82,.20,e.x+e.ux*u+e.nx*.08,h*.42,e.z+e.uz*u+e.nz*.08,angle);
       }
     }
     if(key==="prospect")strip(parts,e,Math.min(3.0,h*.44),.23,.28,trim);
   }
   if(grand&&front){
     const w=Math.min(front.len*.85,8),angle=-Math.atan2(front.uz,front.ux);
     for(const u of [-.44,.44])box(parts,trim,.45,h*.9,.48,front.x+front.ux*u*w+front.nx*.18,h*.46,front.z+front.uz*u*w+front.nz*.18,angle);
     if(style.rise>.3)pediment(parts,front,h,Math.min(style.rise,1.7),w,trim);
   }
 }else if(["johnLewis","sidwellPoint","sidwellRetail"].includes(key)){
   const modern=key!=="sidwellRetail";
   for(const e of es.filter(e=>e.len>.8)){
     if(modern||e.len>3)facade(parts,e,"lm-front-"+key,h,.04);
     strip(parts,e,h-.13,.24,.20,trim);
     if(modern){
       const band=key==="johnLewis"?h*.48:h*.68;
       strip(parts,e,band,.32,.18,trim);
       const bays=Math.max(1,Math.min(18,Math.round(e.len/1.25)));
       for(let i=0;i<bays;i++){
         const u=((i+.5)/bays-.5)*e.len;
         box(parts,trim,.08,h*.83,.13,e.x+e.ux*u+e.nx*.09,h*.51,e.z+e.uz*u+e.nz*.09,-Math.atan2(e.uz,e.ux));
       }
     }else if(e.len>3)strip(parts,e,Math.min(3.3,h*.35),.22,.18,trim);
   }
   if(front&&modern)strip(parts,front,Math.min(3.5,h*.32),.18,.55,"lm-dark-"+key);
   if(key==="johnLewis"){
     // Upper tower: fit an oriented rectangle wholly inside the western portion of the mapped outline.
     const [x,z]=project([-3.52685,50.72594]);
     const a=project([-3.52712,50.7258565]),q=project([-3.5266948,50.7261165]);
     const angle=-Math.atan2(q[1]-a[1],q[0]-a[0]);
     let w=25,d=15;
     const inside=()=>[-1,0,1].every(i=>[-1,0,1].every(j=>pointInPolygon(x+i*w/2*Math.cos(angle)+j*d/2*Math.sin(angle),z-i*w/2*Math.sin(angle)+j*d/2*Math.cos(angle),f.points)));
     while(w>2&&!inside()){w*=.9;d*=.9;}
     if(w>2&&surveyed>h&&inside()){
       const rise=surveyed-h;
       box(parts,"lm-wall-johnLewisTower",w,rise,d,x,h+rise/2,z,angle);
       box(parts,"lm-trim-johnLewisTower",w,.20,d,x,surveyed-.10,z,angle);
       // Pale perimeter frame and continuous vertical mullions on the upper storeys.
       for(const side of [-1,1]){
         for(let i=0;i<=Math.max(2,Math.floor(w/1.25));i++){
           const u=(i/Math.max(2,Math.floor(w/1.25))-.5)*w,v=side*d/2;
           box(parts,"lm-trim-johnLewisTower",.10,rise,.12,x+u*Math.cos(angle)+v*Math.sin(angle),h+rise/2,z-u*Math.sin(angle)+v*Math.cos(angle),angle);
         }
         for(let i=0;i<=Math.max(2,Math.floor(d/1.25));i++){
           const u=side*w/2,v=(i/Math.max(2,Math.floor(d/1.25))-.5)*d;
           box(parts,"lm-trim-johnLewisTower",.12,rise,.10,x+u*Math.cos(angle)+v*Math.sin(angle),h+rise/2,z-u*Math.sin(angle)+v*Math.cos(angle),angle);
         }
       }
     }
   }
 }else if(key==="sidwellParish"&&front){
   facade(parts,front,"lm-front-"+key,h,.04);
   const w=front.len*.94,angle=-Math.atan2(front.uz,front.ux);
   for(const u of [-.43,-.25,.25,.43]){
     box(parts,trim,.28,h*.86,.34,front.x+front.ux*u*w+front.nx*.12,h*.45,front.z+front.uz*u*w+front.nz*.12,angle);
   }
   strip(parts,front,h-.13,.25,.30,trim,w);
   if(style.rise>.3)pediment(parts,front,h,Math.min(style.rise,2),w*.76,trim);
   for(const e of es.filter(e=>e.len>5&&e!==front))facade(parts,e,"lm-front-"+key,h,.04);
   // Geograph photo 8288103 records the subject at SX 92446 93046
   // (50.7270467, -3.525205); frame dimensions estimated from the photograph.
   const [x,z]=project([-3.525205,50.7270467]);
   const ground=world?.terrain?.heightAt(x,z);
   if(Number.isFinite(ground)&&Number.isFinite(f.base)&&!pointInPolygon(x,z,f.points)){
     const y=ground-f.base,steel="lm-trim-sidwellBell",wood="lm-wall-sidwellBell",bronze="lm-dark-sidwellBell";
     for(const dx of [-1,1])for(const dz of [-1,1]){
       const a=new THREE.Vector3(x+dx*.85,y,z+dz*.85),b=new THREE.Vector3(x+dx*.56,y+4.8,z+dz*.56);
       const g=new THREE.BoxGeometry(.13,a.distanceTo(b),.13).toNonIndexed();
       g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),b.clone().sub(a).normalize()));
       const c=a.clone().add(b).multiplyScalar(.5);g.translate(c.x,c.y,c.z);parts.push({material:steel,geometry:g});
     }
     for(const yy of [2.15,3.12,4.78]){
       for(const side of [-1,1]){
         box(parts,steel,1.40,.12,.13,x,y+yy,z+side*.62);
         box(parts,steel,.13,.12,1.40,x+side*.62,y+yy,z);
       }
     }
     // Raised slatted enclosure; the bottom remains open, as in the 2024 photo.
     for(const side of [-1,1]){
       box(parts,wood,1.36,.93,.06,x,y+2.63,z+side*.64);
       box(parts,wood,.06,.93,1.36,x+side*.64,y+2.63,z);
     }
     const bell=new THREE.LatheGeometry([[.02,0],[.55,0],[.52,.12],[.37,.30],[.28,.68],[.22,.88],[.08,.94]].map(p=>new THREE.Vector2(...p)),16).toNonIndexed();
     bell.translate(x,y+3.58,z);parts.push({material:bronze,geometry:bell});
     box(parts,steel,.12,.32,.12,x,y+4.65,z);
   }
 }else if(key==="tuckers"&&front){
   facade(parts,front,"lm-front-"+key,h,.04);
   const w=front.len*.96,angle=-Math.atan2(front.uz,front.ux);
   for(let i=0;i<=4;i++){
     const u=(i/4-.5)*w,x=front.x+front.ux*u+front.nx*.12,z=front.z+front.uz*u+front.nz*.12;
     box(parts,"lm-wall-"+key,.27,h*.91,.27,x,h*.48,z,angle);
     box(parts,trim,.38,.19,.35,x,h*.94,z,angle);
   }
   strip(parts,front,h*.50,.18,.25,trim,w);
   strip(parts,front,h-.12,.34,.37,trim,w);
 }else if(key==="priory"){
   for(const e of es.filter(e=>e.len>4))facade(parts,e,"lm-front-"+key,h,.035);
   const [x,z]=project([-3.53516,50.72194]),radius=1.55;
   if(Array.from({length:8},(_,i)=>i*Math.PI/4).every(a=>pointInPolygon(x+radius*Math.cos(a),z+radius*Math.sin(a),f.points))){
     const y=style.height,top=Math.max(y,h+.75),g=new THREE.CylinderGeometry(radius,radius,top,8).toNonIndexed();
     g.translate(x,top/2,z);parts.push({material:"lm-wall-"+key,geometry:g});
     const rim=new THREE.CylinderGeometry(radius+.07,radius+.07,.24,8).toNonIndexed();rim.translate(x,top-.12,z);parts.push({material:trim,geometry:rim});
     const slit=new THREE.BoxGeometry(.16,.9,.10).toNonIndexed();slit.translate(x,top-1.5,z-radius+.01);parts.push({material:"lm-dark-"+key,geometry:slit});
   }else if(front)strip(parts,front,h-.16,.24,.22,trim);
 }else if(key==="cornexchange"&&front){
   facade(parts,front,"lm-front-"+key,h,.045);
   for(const e of es.filter(e=>e.len>5)){
     strip(parts,e,h-.14,.30,.26,trim);
     strip(parts,e,Math.min(3.5,h*.34),.25,.35,trim);
     if(e!==front&&e.len>12)facade(parts,e,"lm-front-"+key,h,.035);
   }
   const w=front.len*.92,angle=-Math.atan2(front.uz,front.ux);
   for(let i=0;i<=3;i++){
     const u=(i/3-.5)*w;
     box(parts,trim,.28,h*.66,.31,front.x+front.ux*u+front.nx*.09,h*.65,front.z+front.uz*u+front.nz*.09,angle);
   }
 }else if(model.retailComplex){
   const parking=key==="guildParking",dark="lm-dark-"+key;
   // Mapped edges only; restrained parapets and bands follow the real perimeter.
   for(const e of es.filter(e=>e.len>.4)){
     strip(parts,e,Math.max(.2,h-.19),Math.min(.38,h*.3),.18,trim);
     if(e.len>4){
       if(parking){for(let y=2.5;y<h-1;y+=3.1)strip(parts,e,y,.23,.18,trim);}
       else {strip(parts,e,Math.min(3.6,h*.38),.23,.20,trim);if(h>8)strip(parts,e,h*.72,.16,.18,trim);}
     }
   }
   if(front&&!parking){
     facade(parts,front,"lm-front-"+key,h,.04);
     if(key==="guildHigh"){
       // Distinguish the High Street glass entrance from the historic civic Guildhall.
       const w=Math.min(front.len*.88,8),angle=-Math.atan2(front.uz,front.ux);
       for(let i=0;i<=5;i++){
         const u=(i/5-.5)*w;
         box(parts,trim,.10,h*.7,.20,front.x+front.ux*u+front.nx*.12,h*.45,front.z+front.uz*u+front.nz*.12,angle);
       }
       strip(parts,front,Math.min(3.3,h*.35),.28,.45,dark,w);
     }
   }
   // The aerial photo shows stepped service roofs, skylights and rooftop
   // terraces. Place small representative masses wholly inside each footprint.
   // Do not guess extra buildings or extend across public squares.
   if(!parking&&style.shape==="flat"){
     const ring=ringOf(f),xs=ring.map(p=>p[0]),zs=ring.map(p=>p[1]);
     const minX=Math.min(...xs),maxX=Math.max(...xs),minZ=Math.min(...zs),maxZ=Math.max(...zs);
     const step=key==="guildCentre"?18:12;
     let count=0;
     for(let x=minX+step/2;x<maxX-step/2&&count<18;x+=step){
       for(let z=minZ+step/2;z<maxZ-step/2&&count<18;z+=step){
         const w=key==="princessSouth"?4.6:3.4,d=key==="guildCentre"?5.4:3;
         if(![-1,0,1].every(a=>[-1,0,1].every(b=>pointInPolygon(x+a*(w/2+.8),z+b*(d/2+.8),f.points))))continue;
         const y=profile.heightAt([x,z]),skylight=count%3!==0;
         box(parts,trim,w,.24,d,x,y+.12,z);
         box(parts,skylight?dark:"lm-wall-"+key,w*.86,skylight?.40:.85,d*.82,x,y+(skylight?.44:.66),z);
         count++;
       }
     }
   }
 }else if(key==="mols"&&front){
   facade(parts,front,"lm-front-"+key,h);
   const angle=-Math.atan2(front.uz,front.ux),w=front.len*.94,dark="lm-dark-"+key;
   // The projecting black timber bays and gallery distinguish this narrow historic frontage.
   for(const y of [h*.36,h*.66,h*.82])strip(parts,front,y,.19,.32,dark,w);
   for(const side of [-1,1]){
     const u=side*w*.27,x=front.x+front.ux*u+front.nx*.18,z=front.z+front.uz*u+front.nz*.18;
     box(parts,trim,w*.37,h*.20,.44,x,h*.52,z,angle);
     for(let i=0;i<4;i++)box(parts,dark,.08,h*.16,.48,x+front.ux*(i-1.5)*w*.08,h*.53,z+front.uz*(i-1.5)*w*.08,angle);
   }
   // Stepped approximation to the curved Dutch-style gable, bounded by roof height.
   const rise=Math.max(.35,style.rise);
   for(let i=0;i<5;i++){
     const width=w*(1-i*.18),y=h+(i+.5)*rise/5;
     box(parts,trim,width,rise/5+.02,.20,front.x+front.nx*.05,y,front.z+front.nz*.05,angle);
     box(parts,dark,width,.09,.24,front.x+front.nx*.07,y+rise/10,front.z+front.nz*.07,angle);
   }
   for(let i=0;i<13;i++){const u=(i/12-.5)*w;box(parts,dark,.055,h*.11,.08,front.x+front.ux*u+front.nx*.40,h*.86,front.z+front.uz*u+front.nz*.40,angle);}
   strip(parts,front,h*.92,.10,.46,dark,w);
 }else if(key==="institution"&&front){
   facade(parts,front,"lm-front-"+key,h);
   strip(parts,front,h-.12,.22,.25,trim);
   // Two library lanterns and the smaller front lantern, positioned approximately within the mapped footprint.
   for(const [lon,lat,radius] of [[-3.52923,50.723075,1.35],[-3.52915,50.72310,1.25],[-3.52934,50.723113,.75]]){
     const [x,z]=project([lon,lat]);
     if(!pointInPolygon(x,z,f.points))continue;
     const y=profile.heightAt([x,z]);
     const base=new THREE.CylinderGeometry(radius,radius,.32,8).toNonIndexed();base.translate(x,y+.13,z);parts.push({material:trim,geometry:base});
     const glazing=new THREE.CylinderGeometry(radius*.88,radius*.88,.56,8).toNonIndexed();glazing.translate(x,y+.52,z);parts.push({material:"lm-dark-"+key,geometry:glazing});
     for(let i=0;i<8;i++){const a=i*Math.PI/4;box(parts,trim,.09,.6,.09,x+Math.cos(a)*radius*.84,y+.52,z+Math.sin(a)*radius*.84);}
     const cap=new THREE.SphereGeometry(radius*.94,8,4,0,Math.PI*2,0,Math.PI/2).toNonIndexed();cap.scale(1,.56,1);cap.translate(x,y+.80,z);parts.push({material:"lm-green",geometry:cap});
   }
 }else if(key==="guildhall"&&front){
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
 }else if(key==="stdavids"||key==="central"){
   const street=key==="stdavids"?es.filter(e=>e.nx>.5&&e.len>3):es.filter(e=>e.nx<-.4&&e.len>3);
   for(const e of street){
     facade(parts,e,"lm-front-"+key,h);strip(parts,e,h-.2,.28,.28,trim);
     if(key==="stdavids")strip(parts,e,h-.65,.18,.24,trim);
   }
   if(front){
     const w=Math.min(front.len, key==="stdavids"?22:18),angle=-Math.atan2(front.uz,front.ux),y=Math.min(3.3,h*.47),depth=1.7;
     box(parts,"lm-dark-"+key,w,.28,depth,front.x+front.nx*depth*.48,y,front.z+front.nz*depth*.48,angle);
     for(let i=0;i<5;i++){const u=(i/4-.5)*w*.94;box(parts,trim,.18,y,.18,front.x+front.ux*u+front.nx*depth*.85,y/2,front.z+front.uz*u+front.nz*depth*.85,angle);}
     strip(parts,front,y+.04,.28,.12,"lm-dark-"+key,w);
   }
   if(model.cupola){const [x,z]=project(model.cupola);if(pointInPolygon(x,z,f.points)){
     const y=profile.heightAt([x,z]);box(parts,trim,2.1,.35,2.1,x,y+.1,z);box(parts,"lm-green",1.65,.65,1.65,x,y+.54,z);
     for(const dx of [-.65,.65])for(const dz of [-.65,.65])box(parts,trim,.2,1.05,.2,x+dx,y+1.35,z+dz);
     box(parts,trim,1.9,.22,1.9,x,y+1.94,z);const g=new THREE.ConeGeometry(1.22,.7,4).toNonIndexed();g.rotateY(Math.PI/4);g.translate(x,y+2.37,z);parts.push({material:"lm-green",geometry:g});
     box(parts,"lm-green",.1,.55,.1,x,y+2.9,z);
   }}
 }else if(model.tower){
   const [x,z]=project(model.tower),max=surveyed,low=style.height*.65;
   let w=model.towerWidth||(key==="davidchurch"?7:4.6);
   const quarter=["stmartin","ststephen","stpetrock","maryarches","stolave","sacredheart"].includes(key);
   if(quarter)for(const e of es.filter(e=>e.len>3)){facade(parts,e,"lm-front-"+key,h);strip(parts,e,h-.18,.18,.15,trim);}
   while(w>1.5&&![-1,1].every(a=>[-1,1].every(b=>pointInPolygon(x+a*w/2,z+b*w/2,f.points))))w*=.85;
   if(w>1.5&&pointInPolygon(x,z,f.points)){
     const top=Math.max(low+1,max-.55);box(parts,"lm-wall-"+key,w,top,w,x,top/2,z);
     if(key==="stpetrock"){
       const oct=new THREE.CylinderGeometry(w*.43,w*.51,.65,8).toNonIndexed();oct.translate(x,top-.15,z);parts.push({material:trim,geometry:oct});
       const cap=new THREE.CylinderGeometry(w*.17,w*.24,.32,8).toNonIndexed();cap.translate(x,top+.3,z);parts.push({material:"lm-dark-"+key,geometry:cap});
     }
     for(let i=0;i<4;i++){
       const ang=i*Math.PI/2,ux=Math.cos(ang),uz=Math.sin(ang),nx=-uz,nz=ux;
       const e={a:[x-ux*w/2+nx*w/2,z-uz*w/2+nz*w/2],len:w,ux,uz,nx,nz,x:x+nx*w/2,z:z+nz*w/2};
       const before=parts.length;facade(parts,e,"lm-front-"+key,top);parts[before].geometry.translate(0,0,0);
       strip(parts,e,top-.1,.32,.3,trim);strip(parts,e,top*.62,.18,.18,trim);
       if(["stmartin","maryarches","sacredheart"].includes(key))strip(parts,e,max-.28,.40,.22,trim);
       else for(let j=0;j<4;j++){const u=(j/3-.5)*w*.9;box(parts,trim,w*.15,.55,w*.15,e.x+ux*u,max-.28,e.z+uz*u,-ang);}
     }
     for(const dx of [-1,1])for(const dz of [-1,1]){
       box(parts,trim,.38,top*.88,.38,x+dx*w*.47,top*.47,z+dz*w*.47);
       if(key==="maryarches"){const g=new THREE.SphereGeometry(.18,8,6).toNonIndexed();g.translate(x+dx*w*.43,max-.05,z+dz*w*.43);parts.push({material:trim,geometry:g});}
     }
   }
 }else if(key==="hele"){
   for(const e of es.filter(e=>e.len>3)){
     facade(parts,e,"lm-front-"+key,h);
     strip(parts,e,h-.18,.26,.45,"lm-dark-"+key);
     strip(parts,e,h*.68,.3,.55,trim);
     if(e.nx>.2||e.nz<-.2){
       const bays=Math.min(12,Math.max(1,Math.round(e.len/3)));
       for(let i=0;i<bays;i++){const u=((i+.5)/bays-.5)*e.len;box(parts,"lm-dark-"+key,.09,.16,.55,e.x+e.ux*u+e.nx*.24,h*.7,e.z+e.uz*u+e.nz*.24,-Math.atan2(e.uz,e.ux));}
     }
   }
   if(front){strip(parts,front,h*.4,.25,.5,trim);strip(parts,front,h*.75,.18,.65,"lm-dark-"+key);}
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
 if(["princessNorth","princessEast","princessSouth","princessSquare","guildCentre","guildHigh","guildParking"].includes(key)){
   rect(body,0,0,128,128);
   if(key==="guildParking"){
     for(let y=0;y<128;y+=36){rect(dark,0,y+9,128,19);rect(trim,0,y+28,128,4);for(let x=3;x<128;x+=32)rect(body,x,y+9,4,19);}
   }else{
     const tall=key==="princessSquare"||key==="guildHigh";
     for(let y=0;y<128;y+=32){
       rect(trim,0,y,128,4);
       for(let x=4;x<128;x+=32){rect(dark,x,y+6,26,23);rect(glass,x+2,y+8,22,19);rect("#a1b6b6",x+4,y+9,4,17);rect(trim,x+14,y+8,1,19);if(!tall)rect(body,x+23,y+5,5,25);}
     }
     if(front){rect(dark,0,96,128,32);for(let x=3;x<128;x+=16){rect(glass,x,99,13,27);rect(trim,x+1,99,1,27);}}
     if(front&&key==="guildHigh"){rect(glass,0,8,128,84);for(let x=0;x<128;x+=16)rect(trim,x,8,2,84);for(let y=8;y<92;y+=21)rect(trim,0,y,128,2);}
   }
   return textureFrom(c,true);
 }
 if(["prospect","quayAntiques","quayClimb","quayWarehouse"].includes(key)){
   if(key==="prospect"){
     rect(body,0,0,128,128);
     for(const x of [10,50,90])window(x,12,23,37);
     rect(trim,0,59,128,17);ctx.fillStyle="#92743f";ctx.font="bold 11px monospace";ctx.textAlign="center";ctx.fillText("THE PROSPECT",64,71,120);
     for(const x of [8,86])window(x,85,32,33);
     rect(dark,49,83,30,45);rect(glass,54,88,20,28);
   }else if(key==="quayAntiques"){
     for(const x of [5,69]){
       rect("#234b68",x,24,54,104);rect("#19394f",x+26,24,2,104);
       rect(trim,x+4,47,46,12);ctx.fillStyle="#26455a";ctx.font="bold 6px monospace";ctx.textAlign="center";ctx.fillText(x===5?"ANTIQUES":"RIVERSIDE",x+27,55,44);
       for(const y of [28,110])rect(dark,x,y,54,3);
     }
   }else{
     const climb=key==="quayClimb";
     for(const y of climb?[9,50,91]:[5,35,65,95])for(const x of [8,48,88])window(x,y,climb?30:25,climb?28:22,true);
     for(const y of [0,43,83])rect(trim,0,y,128,3);
     if(climb){rect(trim,0,124,128,4);rect(dark,49,91,30,37);window(53,93,22,30,true);}
   }
   return textureFrom(c,!front);
 }
 if(["johnLewis","sidwellPoint","sidwellRetail"].includes(key)){
   rect(body,0,0,128,128);
   if(key==="johnLewis"){
     for(const [y,height] of [[5,48],[60,45]]){rect(glass,0,y,128,height);for(let x=0;x<128;x+=12)rect(trim,x,y,1,height);rect(dark,0,y+height/2,128,1);}
     rect(dark,0,109,128,19);for(let x=3;x<128;x+=20)rect(glass,x,111,17,17);
   }else if(key==="sidwellPoint"){
     rect(glass,0,15,128,29);rect(glass,0,53,128,32);rect(dark,0,103,128,25);
     for(let x=0;x<128;x+=16){rect(dark,x,15,1,29);rect(dark,x,53,1,32);rect(glass,x+2,105,12,23);}
     for(let y=0;y<128;y+=12)if(y<15||y>85&&y<103)rect(dark,0,y,128,1);
   }else{
     for(const y of [10,45])for(let x=5;x<128;x+=26)window(x,y,17,23);
     rect(dark,0,88,128,40);for(let x=3;x<128;x+=25)rect(glass,x,96,21,32);
   }
   if(front&&key!=="sidwellRetail"){ctx.fillStyle=trim;ctx.fillRect(0,89,128,12);ctx.fillStyle=dark;ctx.font="bold 9px monospace";ctx.textAlign="center";ctx.fillText(key==="johnLewis"?"JOHN LEWIS":"ST SIDWELL’S POINT",64,98,122);}
   return textureFrom(c,!front);
 }
 if(key==="sidwellBell"){rect("#726757",0,0,128,128);for(let x=0;x<128;x+=9)rect("#484b49",x,0,2,128);return textureFrom(c,true);}
 if(key==="johnLewisTower"){
   rect(body,0,0,128,128);
   for(let y=0;y<128;y+=32){rect(dark,0,y,128,1);for(let x=6;x<128;x+=32){rect(glass,x,y+5,9,22);rect(trim,x+10,y+4,2,24);}}
   return textureFrom(c,true);
 }
 if(key==="sidwellParish"&&front){
   for(const x of [8,38,68,98])window(x,12,18,76,true);
   for(const x of [15,51,87])window(x,91,24,36,true);
   rect(trim,0,82,128,4);return textureFrom(c,false);
 }
 if(key==="tuckers"&&front){
   for(let i=0;i<4;i++){window(i*32+5,15,21,37,true);window(i*32+5,76,21,35,true);rect(trim,i*32+15,23,1,27);}
   rect(dark,5,81,21,47);rect(trim,0,59,128,5);rect(trim,0,0,128,6);return textureFrom(c,false);
 }
 if(key==="priory"){
   if(front){window(12,26,13,16);window(70,22,18,20);window(48,79,13,17);rect("#38545c",104,89,18,39);}
   else for(const y of [23,80])window(56,y,12,18);
   return textureFrom(c,!front);
 }
 if(front&&["maryarches","stolave","sacredheart"].includes(key)){
   if(key==="sacredheart"){for(const x of [13,74])window(x,12,40,46,true);for(const x of [12,49,86])window(x,69,27,46,true);}
   else {for(const x of [11,49,87])window(x,47,29,63,true);if(key==="maryarches"){
     ctx.fillStyle=trim;ctx.beginPath();ctx.arc(64,28,12,0,Math.PI*2);ctx.fill();ctx.fillStyle=glass;ctx.beginPath();ctx.arc(64,28,9,0,Math.PI*2);ctx.fill();rect(trim,63,21,2,8);rect(trim,64,28,6,1);
   }else {window(43,12,42,24,true);}}
   rect(trim,0,0,128,4);return textureFrom(c,false);
 }
 if(key==="cornexchange"){
   rect(body,0,0,128,128);
   for(const y of [8,47]){rect(trim,0,y,128,4);for(let x=3;x<128;x+=21){rect(glass,x,y+5,18,29);rect("#a2babd",x+2,y+7,3,25);}}
   rect(trim,0,88,128,5);
   if(front){rect(dark,0,94,128,34);for(let x=3;x<128;x+=24)rect(glass,x,99,19,29);rect(trim,31,78,66,10);ctx.font="bold 7px monospace";ctx.textAlign="center";ctx.fillStyle=dark;ctx.fillText("CORN EXCHANGE",64,85,64);}
   return textureFrom(c,!front);
 }
 if(key==="mols"){
   rect("#eee9dc",0,0,128,128);rect(dark,0,0,128,5);
   for(const y of [16,46,80]){rect(dark,0,y-3,128,4);for(const x of [7,32,72,97]){window(x,y,23,23);for(let k=4;k<23;k+=5)rect(dark,x+k,y,1,23);}}
   rect(dark,0,105,128,5);window(8,109,42,19);window(77,109,42,19);rect(glass,57,108,14,20);
   rect(dark,55,42,18,28);rect("#bba55c",60,48,8,10);return textureFrom(c,!front);
 }
 if(front&&["stmartin","ststephen","stpetrock"].includes(key)){
   for(const x of [8,48,88])window(x,24,31,65,true);
   rect(trim,0,0,128,5);rect(trim,0,94,128,3);return textureFrom(c,false);
 }
 if(front&&key==="institution"){
   rect(body,0,0,128,128);for(const y of [12,50,88])for(const x of [8,40,72,104])window(x,y,15,27);
   rect(trim,0,43,128,3);rect(trim,0,81,128,3);rect(glass,57,94,17,34);return textureFrom(c,false);
 }
 if(!front&&key==="hele"){rect("#e6e9e1",0,0,128,128);rect(body,0,35,128,66);for(let x=0;x<128;x+=5)rect(dark,x,35,1,66);for(let x=4;x<128;x+=28)window(x,12,20,17);for(let x=4;x<128;x+=28)window(x,60,23,18);return textureFrom(c,true);}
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
 }else if(key==="stdavids"||key==="central"){
   rect(trim,0,0,128,7);rect(trim,0,52,128,4);
   for(let i=0;i<5;i++)window(6+i*25,15,14,30);
   for(let i=0;i<3;i++)window(8+i*42,76,28,50,key==="central");
   rect("#34464c",0,59,128,15);ctx.font="bold 8px monospace";ctx.textAlign="center";ctx.fillStyle="#eee9d9";ctx.fillText(key==="central"?"EXETER CENTRAL":"EXETER ST DAVIDS",64,69,120);
 }else if(key==="davidchurch"||key==="marysteps"){
   window(18,13,32,37,true);window(78,13,32,37,true);
   if(key==="davidchurch"){for(let y=22;y<47;y+=4){rect(dark,20,y,28,2);rect(dark,80,y,28,2);}}
   else{ctx.fillStyle="#c8ac68";ctx.beginPath();ctx.arc(64,67,14,0,Math.PI*2);ctx.fill();rect("#293437",62,56,3,13);rect("#293437",64,67,9,2);for(let i=0;i<3;i++){rect(trim,49+i*12,85,7,12);rect(dark,50+i*12,97,5,6);}}
 }else if(key==="hele"){
   rect("#e4e8df",0,0,128,42);rect(body,0,42,128,65);for(let x=0;x<128;x+=5)rect(dark,x,42,1,65);
   for(let i=0;i<4;i++)window(5+i*32,12,23,20);
   rect(glass,0,74,128,15);for(let x=0;x<128;x+=16)rect(trim,x,74,1,15);
   rect("#666b62",0,107,128,21);ctx.fillStyle="#244b61";ctx.font="bold 11px monospace";ctx.textAlign="center";ctx.fillText("exetercollege",64,58,110);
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

// Stylised rooftop surfaces, using only original pixel artwork. Repeating
// modules are illustrative, not surveyed bay or roof-panel positions.
export function landmarkRoofTexture(key){
 const c=canvas(128),ctx=c.getContext("2d"),rect=(color,x,y,w,h)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h);};
 const parking=key==="guildParking";
 rect(parking?"#62666a":"#595e61",0,0,128,128);
 if(parking){
   for(const y of [2,78]){rect("#d9d7c7",0,y,128,2);for(let x=0;x<128;x+=32)rect("#d9d7c7",x,y,2,45);}
 }else{
   for(let y=0;y<128;y+=32){rect("#454b4e",0,y,128,2);for(let x=0;x<128;x+=64)rect("#747b7c",x+(y%64?20:0),y,1,32);}
 }
 return textureFrom(c,true);
}
