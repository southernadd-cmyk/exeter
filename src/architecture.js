import {pointInPolygon,segmentDistanceSq} from "./geo.js";
export const ARCHITECTURE=["church","shop","pub","school","office","industrial","hospital","station","garage","civic","hotel","sports","residential"];
export function architecturalType(t){
 const b=t.building||"",a=t.amenity||"",n=t.name||"",use=t["building:use"]||"";
 if(["church","chapel","cathedral"].includes(b)||a==="place_of_worship"&&(!t.religion||t.religion==="christian"))return "church";
 if(["pub","bar","nightclub"].includes(a)||b==="pub")return "pub";
 if(t.railway==="station"||b==="train_station"||a==="bus_station")return "station";
 if(["hospital","clinic"].includes(a)||["hospital","clinic"].includes(b))return "hospital";
 if(["school","college","university","kindergarten"].includes(a)||["school","college","university","kindergarten"].includes(b)||use==="education")return "school";
 if(t.tourism==="hotel"||b==="hotel")return "hotel";
 if(["townhall","library","courthouse","fire_station","police","community_centre"].includes(a)||["civic","public","government","fire_station"].includes(b)||t.tourism==="museum")return "civic";
 if(t.shop&&t.shop!=="no"&&t.shop!=="vacant"||["retail","supermarket","kiosk"].includes(b)||["restaurant","cafe","fast_food","bank","pharmacy"].includes(a)||use==="retail")return "shop";
 if(["industrial","warehouse","factory","manufacture"].includes(b)||use==="industrial")return "industrial";
 if(["office","commercial"].includes(b)||t.office)return "office";
 if(["garage","garages","shed","carport"].includes(b))return "garage";
 if(["sports_hall","stadium","pavilion"].includes(b)||["sports_centre","fitness_centre"].includes(t.leisure))return "sports";
 if(["house","detached","semidetached_house","terrace","apartments","residential","bungalow","dormitory"].includes(b))return "residential";
 if(/\b(church|chapel|cathedral)\b/i.test(n)&&!/(road|street|close|court|house|hall|view|lane|school|centre)/i.test(n))return "church";
 return null;
}
// Supplement building tags with named places from the existing map snapshot.
// No proximity guess: a point must actually be inside a building footprint,
// or share its OSM ID. A large school site does not label every shed/house.
export function annotateArchitecture(world){
 const buildings=world.features.filter(f=>f.kind==="building"),byId=new Map();
 for(const f of buildings){const list=byId.get(f.osmId)||[];list.push(f);byId.set(f.osmId,list);}
 for(const place of world.locations||[]){
   const type=architecturalType(place.tags)||(place.category==="education"?"school":place.category==="nightlife"?"pub":null);
   if(!type||!place.point)continue;
   const exact=byId.get(place.id)||[];
   const candidates=exact.length?exact:world.index.query([place.point[0],place.point[1],place.point[0],place.point[1]]).filter(f=>f.kind==="building"&&pointInPolygon(...place.point,f.points));
   for(const f of candidates){
     if(!pointInPolygon(...place.point,f.points)&&!exact.includes(f))continue;
     const own=architecturalType(f.tags);
     if(own&&own!=="shop"&&own!=="office"&&own!=="residential"&&own!==type)continue;
     if(own==="residential"&&type!=="pub"&&type!=="shop")continue;
     f.architecture={type,name:place.name||f.tags.name,source:"mapped place"};break;
   }
 }
 for(const f of buildings)if(!f.architecture){const type=architecturalType(f.tags);if(type)f.architecture={type,name:f.tags.name,source:"building tags"};}
 return buildings.filter(f=>f.architecture).length;
}
export function frontage(feature,world){
 const ring=feature.points[0],edges=[];
 for(let i=0;i<ring.length;i++){
   const a=ring[i],b=ring[(i+1)%ring.length],length=Math.hypot(b[0]-a[0],b[1]-a[1]);
   if(length<1.8)continue;
   const x=(a[0]+b[0])/2,z=(a[1]+b[1])/2;
   let d=Infinity;
   if(world)for(const road of world.index.query([x-30,z-30,x+30,z+30]).filter(f=>f.kind==="road"))
     for(let j=1;j<road.points.length;j++)d=Math.min(d,segmentDistanceSq(x,z,road.points[j-1],road.points[j]));
   edges.push({i,length,score:Number.isFinite(d)?d/Math.min(12,length):10000-length});
 }
 return edges.sort((a,b)=>a.score-b.score)[0]?.i??-1;
}
