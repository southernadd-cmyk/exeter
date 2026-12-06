// Offline import from the original cached map snapshot, never fetch at runtime.
import fs from "node:fs";
import {retailKind} from "../src/retail.js";
const base=JSON.parse(fs.readFileSync(new URL("../public/data/exeter.geojson",import.meta.url),"utf8"));
const raw=JSON.parse(fs.readFileSync(new URL("../.cache/exeter-osm.json",import.meta.url),"utf8"));
const [west,south,east,north]=base.bbox;
const features=[];
for(const e of raw.elements){
 if(e.type!=="node"||!e.tags?.name||!retailKind(e.tags,"node/"+e.id))continue;
 if(e.lon<west||e.lon>east||e.lat<south||e.lat>north)continue;
 // OSM level tags can describe shops upstairs or underground. Do not
 // attribute those to ground-floor frontage.
 if(e.tags.level!==undefined&&!String(e.tags.level).split(";").includes("0"))continue;
 const properties=Object.fromEntries(["name","shop","amenity","brand","addr:housenumber","addr:street","level"].filter(k=>e.tags[k]!==undefined).map(k=>[k,e.tags[k]]));
 features.push({type:"Feature",id:"node/"+e.id,properties,geometry:{type:"Point",coordinates:[e.lon,e.lat]}});
}
features.sort((a,b)=>a.id.localeCompare(b.id));
const result={type:"FeatureCollection",metadata:{source:"OpenStreetMap contributors",license:"ODbL-1.0",sourceUrl:"https://www.openstreetmap.org/copyright",snapshot:base.metadata.retrievedAt,notes:"Named retail nodes from cached OSM data; matched to building polygons by containment at runtime."},features};
fs.writeFileSync(new URL("../public/data/retail.geojson",import.meta.url),JSON.stringify(result));
console.log("Saved "+features.length+" mapped retail points");
