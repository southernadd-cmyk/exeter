import * as THREE from "three";
import {pointInPolygon,project,segmentDistanceSq,hash} from "./geo.js";
import {architecturalType} from "./architecture.js";
import {canvas,textureFrom} from "./art.js";
// These IDs have actual business names in the bundled map, even where OSM
// has only building=yes. Shopping-centre names are not individual tenants.
export const KNOWN_RETAIL={
 "way/40022293":"supermarket","way/50339209":"supermarket","way/249410908":"supermarket",
 "way/193478425":"agency","way/193478447":"agency","way/217900776":"electronics",
 "way/287279886":"department","way/287279896":"convenience","way/287694614":"cafe",
 "way/1349608645":"variety","way/152407173":"supermarket","way/329131967":"convenience"
};
const FOOD=["restaurant","cafe","fast_food","pub","bar","nightclub","ice_cream"];
export function retailKind(tags,id){
 if(KNOWN_RETAIL[id])return KNOWN_RETAIL[id];
 if(FOOD.includes(tags.amenity))return tags.amenity;
 if(["bank","pharmacy","post_office"].includes(tags.amenity))return tags.amenity;
 if(tags.shop&& !["no","vacant"].includes(tags.shop))return tags.shop;
 if(["retail","supermarket","kiosk"].includes(tags.building)&&tags.name&&!/princesshay|guildhall|retail park/i.test(tags.name))return tags.building;
 return null;
}
function area(r){return Math.abs(r.reduce((sum,a,i)=>{const b=r[(i+1)%r.length];return sum+a[0]*b[1]-b[0]*a[1];},0)/2);}
export function matchRetailBuilding(world,poi){
 const p=poi.point;
 const exact=world.featuresByRetailId?.get(poi.id)||[];
 const candidates=exact.length?exact:world.index.query([p[0],p[1],p[0],p[1]]).filter(f=>f.kind==="building"&&pointInPolygon(...p,f.points));
 return candidates.filter(f=>f.kind==="building"&&!["roof","parking","garage","garages","shed","church","cathedral"].includes(f.tags.building)&&!["school","college","university","place_of_worship"].includes(f.tags.amenity))
 .sort((a,b)=>area(a.points[0])-area(b.points[0]))[0]||null;
}
export function annotateRetail(world,data={features:[]}){
 const buildings=world.features.filter(f=>f.kind==="building"),index=new Map();
 for(const f of buildings){const list=index.get(f.osmId)||[];list.push(f);index.set(f.osmId,list);f.retailUnits=[];}
 world.featuresByRetailId=index;
 const add=(f,name,kind,point,id)=>{
   if(!f||!name||!kind)return;
   const old=f.retailUnits.find(u=>u.name.toLowerCase()===name.toLowerCase());
   if(old){if(point&&!old.point)old.point=point;return;}
   f.retailUnits.push({name,kind,point,id});
 };
 for(const f of buildings)if(f.tags.name)add(f,f.tags.name,retailKind(f.tags,f.osmId),null,f.osmId);
 for(const loc of world.locations||[]){
   const kind=retailKind(loc.tags,loc.id);if(kind)add(matchRetailBuilding(world,loc),loc.name,kind,loc.point,loc.id);
 }
 for(const f of data.features||[]){
   if(f.geometry?.type!=="Point"||!f.properties?.name)continue;
   const tags=f.properties,kind=retailKind(tags,f.id);
   if(!kind)continue;
   const point=project(f.geometry.coordinates);
   add(matchRetailBuilding(world,{point,id:f.id}),tags.name,kind,point,f.id);
 }
 const units=[];
 for(const f of buildings)if(f.retailUnits.length){
   const kind=f.retailUnits[0].kind,type=["pub","bar","nightclub"].includes(kind)?"pub":"shop";
   f.architecture={type,name:f.retailUnits[0].name,source:"mapped retail"};
   for(const u of f.retailUnits){u.atlas=units.length;units.push(u);}
 }
 delete world.featuresByRetailId;world.retailUnits=units;return units;
}
// Choose a street-facing edge. POI distance selects the actual unit's side;
// the frontage should face a mapped public street, not an internal courtyard.
function edgeList(f,world){
 const ring=f.points[0],r=ring[0][0]===ring.at(-1)[0]&&ring[0][1]===ring.at(-1)[1]?ring.slice(0,-1):ring;
 const sign=r.reduce((s,a,i)=>{const b=r[(i+1)%r.length];return s+a[0]*b[1]-b[0]*a[1];},0)>0?1:-1;
 return r.map((a,i)=>{const b=r[(i+1)%r.length],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz)||1,x=(a[0]+b[0])/2,z=(a[1]+b[1])/2,nx=sign*dz/len,nz=-sign*dx/len;
 let distance=900;
 for(const road of world.index.query([x-35,z-35,x+35,z+35]))if(road.kind==="road"&&!["service","steps","motorway","motorway_link"].includes(road.tags.highway))
 for(let j=1;j<road.points.length;j++){
   const p=road.points[j-1],q=road.points[j],vx=q[0]-p[0],vz=q[1]-p[1],u=Math.max(0,Math.min(1,((x-p[0])*vx+(z-p[1])*vz)/(vx*vx+vz*vz||1)));
   const rx=p[0]+u*vx-x,rz=p[1]+u*vz-z;
   if(rx*nx+rz*nz>-.5)distance=Math.min(distance,rx*rx+rz*rz);
 }
 return {i,a,b,len,x,z,ux:dx/len,uz:dz/len,nx,nz,distance};
 }).filter(e=>e.len>2);
}
export function retailFrontages(f,world){
 const edges=edgeList(f,world),assigned=new Map();
 for(const u of f.retailUnits||[]){
   const e=edges.slice().sort((a,b)=>score(a)-score(b))[0];
   function score(e){return Math.sqrt(e.distance)+(u.point?Math.sqrt(segmentDistanceSq(...u.point,e.a,e.b))*.9:0)-Math.min(e.len,12)*.12;}
   if(!e)continue;
   const along=u.point?Math.max(0,Math.min(e.len,(u.point[0]-e.a[0])*e.ux+(u.point[1]-e.a[1])*e.uz)):e.len/2;
   const list=assigned.get(e)||[];list.push({u,along});assigned.set(e,list);
 }
 const result=[];
 for(const [e,list] of assigned){
   list.sort((a,b)=>a.along-b.along||a.u.name.localeCompare(b.u.name));
   // Evenly ordered units prevent overlapping signs when several POIs use
   // an identical centroid; widths are estimates, not cadastral boundaries.
   const width=e.len/list.length;
   list.forEach(({u},i)=>{if(width>=1.5)result.push({e,u,center:(i+.5)*width,width:Math.min(width-.12, u.kind==="department"||u.kind==="supermarket"?22:10)});});
 }
 return result;
}
const BRAND={
 "marks & spencer":["#252a29","#f4f4eb"],"tesco express":["#f3f1ea","#c52d39"],"aldi":["#183969","#f0d87b"],
 "sainsbury's":["#e57925","#fff5df"],"waitrose":["#e6eadd","#4e6656"],"the co-operative food":["#28776e","#eef6e6"],
 "poundland":["#286c58","#f3eacb"],"bang & olufsen":["#292b2d","#f0eeea"],"mcdonald's":["#9e2e32","#efd564"],
 "starbucks":["#284d3d","#e8e5d7"],"kfc":["#a93237","#f2ede1"],"burger king":["#bc5c35","#f3dfb8"]
};
function colours(u){
 const p=BRAND[u.name.toLowerCase()];if(p)return p;
 const options=["#31483d","#524338","#38485b","#783e36","#69553f"];
 return [options[hash(u.name)%options.length],"#ede2c5"];
}
const COLS=8,ROWS=16,TW=128,TH=64,CAP=COLS*ROWS;
export function retailAtlas(units){
 const pages=[];
 for(let start=0;start<units.length;start+=CAP){
   const c=canvas(COLS*TW,ROWS*TH),ctx=c.getContext("2d");
   for(let i=0;i<Math.min(CAP,units.length-start);i++){
     const u=units[start+i],[bg,fg]=colours(u),x=(i%COLS)*TW,y=Math.floor(i/COLS)*TH;
     ctx.save();ctx.translate(x,y);
     const fill=(color,a,b,w,h)=>{ctx.fillStyle=color;ctx.fillRect(a,b,w,h);};
     fill(bg,0,0,TW,TH);fill("#201e1c",0,0,TW,2);fill(fg,0,17,TW,2);
     ctx.font="bold 12px monospace";ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillStyle=fg;
     ctx.fillText(u.name.toUpperCase(),64,9,122);
     const isFood=FOOD.includes(u.kind),wide=["supermarket","department","variety"].includes(u.kind);
     for(const a of [5,76]){fill(fg,a,23,47,34);fill("#253944",a+2,25,43,30);
       fill("#6b8c96",a+4,26,13,26);fill(bg,a+23,25,2,30);
       if(isFood){fill("#ab8a66",a+3,47,40,4);fill("#d1bb8a",a+9,41,9,6);}
       else if(wide){for(let j=0;j<4;j++)fill(["#d1aa6a","#7f9e9c","#a8917c","#c1b0a0"][j],a+5+j*10,43,7,8);}
       else {fill("#c9bda1",a+5,42,18,8);fill("#ad9377",a+29,39,10,12);}
     }
     fill(fg,55,21,18,43);fill("#24333b",57,23,14,41);fill("#809ba2",59,25,10,25);fill(fg,66,49,2,4);
     fill(bg,0,58,54,6);fill(bg,74,58,54,6);
     ctx.restore();
   }
   pages.push(textureFrom(c,false));
 }
 return pages;
}
function surface(e,unit,center,width,height,depth=0){
 const i=unit.atlas%CAP,tx=(i%COLS)*TW,ty=Math.floor(i/COLS)*TH,aw=COLS*TW,ah=ROWS*TH;
 const pos=[],uv=[],pt=(u,v)=>[e.a[0]+e.ux*(center+(u-.5)*width)+e.nx*(depth?depth*(1-v):.045),depth?height+.28*v:height*v,e.a[1]+e.uz*(center+(u-.5)*width)+e.nz*(depth?depth*(1-v):.045)];
 for(const [u,v] of [[0,0],[1,0],[1,1],[0,0],[1,1],[0,1]]){
   pos.push(...pt(u,v));uv.push((tx+.5+u*(TW-1))/aw,1-(ty+.5+(1-v)*(depth?17:TH-1))/ah);
 }
 const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));g.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));g.computeVertexNormals();return g;
}
export function retailGeometries(f,world,style){
 const result=[],h=Math.min(3.2,style.height-style.rise-.15);
 if(h<1.6)return result;
 for(const {e,u,center,width} of retailFrontages(f,world)){
   const material="retail-atlas-"+Math.floor(u.atlas/CAP);
   result.push({material,geometry:surface(e,u,center,width,h)});
   // Sloping fascia reads in the overhead view without a roof billboard.
   result.push({material,geometry:surface(e,u,center,width,h,FOOD.includes(u.kind)?1.15:.72)});
 }
 return result;
}
