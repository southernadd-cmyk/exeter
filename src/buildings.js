import * as THREE from "three";
import { roofProfile } from "./landmarks.js";
import { estimatedHeight as buildingHeight } from "./elevation.js";
import { hash, pointInPolygon } from "./geo.js";
import {architecturalType,frontage} from "./architecture.js";

const open = (ring) =>
  ring.length > 1 &&
  ring[0][0] === ring.at(-1)[0] &&
  ring[0][1] === ring.at(-1)[1]
    ? ring.slice(0, -1)
    : ring;
const area = (ring) =>
  ring.reduce((s, a, i) => {
    const b = ring[(i + 1) % ring.length];
    return s + a[0] * b[1] - b[0] * a[1];
  }, 0) / 2;
function clip(ring, side) {
  const result = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      fa = side(a),
      fb = side(b),
      ai = fa <= 1e-8,
      bi = fb <= 1e-8;
    if (ai) result.push(a);
    if (ai !== bi) {
      const t = fa / (fa - fb);
      result.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return result;
}
function geometry(positions, uvs) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  return g;
}
export function applyBuildingTags(world, data) {
  for (const f of world.features)
    if (f.kind === "building" && data.features[f.osmId])
      Object.assign(f.tags, data.features[f.osmId]);
}
export function buildingStyle(feature) {
  const t = feature.tags,
    seed = hash(feature.id),
    height = buildingHeight(feature),
    ring = open(feature.points[0]),
    footprint = Math.abs(area(ring)),type=feature.architecture?.type||architecturalType(t);
  let shape = t["roof:shape"];
  if (["half-hipped", "side_hipped", "side_half-hipped"].includes(shape))
    shape = "hipped";
  if (["gabled_row", "pitched", "saltbox"].includes(shape)) shape = "gabled";
  if (shape === "lean_to") shape = "skillion";
  if (!["flat", "gabled", "hipped", "pyramidal", "skillion"].includes(shape))
    shape =
      [
        "college",
        "university",
        "retail",
        "commercial",
        "industrial",
        "supermarket",
      ].includes(t.building) ||
      ((height > 18 || footprint > 420) && type!=="church")
        ? "flat"
        : "gabled";
  if(!t["roof:shape"]&&type==="church")shape="gabled";
  if(!t["roof:shape"]&&["industrial","office","hospital","garage"].includes(type)&&footprint>100)shape="flat";
  const roof =
    t["roof:material"] === "copper" || t["roof:material"] === "lead"
      ? "lead"
      : /red|brown|terracotta/i.test(t["roof:colour"] || "")
        ? "red"
        : shape === "flat"
          ? "flat"
          : /slate|grey|gray|black/i.test(
                `${t["roof:material"] || ""} ${t["roof:colour"] || ""}`,
              )
            ? "slate"
            : /tile|terracotta|concrete/i.test(t["roof:material"] || "")
              ? "red"
              : seed % 5 === 0
                ? "red"
                : "slate";
  const recorded = t["building:material"] || "";
  const facade = /brick/.test(recorded)
    ? "brick"
    : /stone|limestone|sandstone|granite/.test(recorded)
      ? "stone"
      : /plaster|render|concrete|glass|cement/.test(recorded) ||
          /white|beige|#c5e0ba/i.test(t["building:colour"] || "")
        ? "pale"
        : t.building === "college" || t.building === "university"
          ? "pale"
          : type === "church"
            ? "stone"
            : seed % 4 === 0
              ? "pale"
              : seed % 3 === 0
                ? "stone"
                : "brick";
  return {
    shape,
    type,
    roof,
    facade,
    height,
    seed,
    footprint,
    rise:
      shape === "flat"
        ? 0
        : Math.min(
            height - 1,
            Number.parseFloat(t["roof:height"]) || (type==="church"?Math.min(5,height*.38):Math.min(2.3, height * 0.28)),
          ),
  };
}

// Triangulate the original polygon including holes, then split each triangle
// along roof planes. Courtyards remain open even under a pitched roof.
export function buildingGeometries(feature,world=null) {
  const style = buildingStyle(feature),
    rings = feature.points.map(open);
  const profile = roofProfile({
    points: feature.points,
    tags: {
      ...feature.tags,
      height: String(style.height),
      "roof:height": String(style.rise),
      "roof:shape": style.shape,
    },
  });
  const positions = [],
    uvs = [],
    walls = [],
    wallUvs = [],specialWalls=[],specialUvs=[],frontWalls=[],frontUvs=[],
    edges = [];
  const type=style.type,typed=type&&type!=="residential";
  const streetFront=["shop","pub","hotel","station","civic","school","hospital","office"].includes(type),front=streetFront?frontage(feature,world):-1;
  const frontHeight=Math.min(3.4,Math.max(1.2,profile.base-.15));
  const vertices = rings.flat().map(([x, z]) => new THREE.Vector2(x, z));
  const triangles = THREE.ShapeUtils.triangulateShape(
    rings[0].map(([x, z]) => new THREE.Vector2(x, z)),
    rings.slice(1).map((r) => r.map(([x, z]) => new THREE.Vector2(x, z))),
  );
  for (const indices of triangles)
    for (let i = 0; i < profile.planes.length; i++) {
      const p = profile.planes[i];
      let face = indices.map((n) => [vertices[n].x, vertices[n].y]);
      for (let j = 0; j < profile.planes.length && face.length >= 3; j++)
        if (i !== j) {
          const q = profile.planes[j];
          face = clip(face, (point) => {
            const [u, v] = profile.uv(point);
            return (p[0] - q[0]) * u + (p[1] - q[1]) * v + p[2] - q[2];
          });
        }
      for (let n = 1; n < face.length - 1; n++) {
        let points = [face[0], face[n], face[n + 1]].map((p) =>
          p.map(Math.fround),
        );
        const a = area(points);
        if (Math.abs(a) < 1e-5) continue;
        if (a > 0) points = [points[0], points[2], points[1]];
        for (const point of points) {
          const uv = profile.uv(point);
          positions.push(point[0], profile.heightAt(point), point[1]);
          uvs.push(uv[0] / 4, uv[1] / 4);
        }
      }
    }
  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r],
      reverse = area(ring) > 0 !== r > 0;
    let distance = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length],
        length = Math.hypot(b[0] - a[0], b[1] - a[1]),
        cuts = [0, 1],
        au = profile.uv(a),
        bu = profile.uv(b);
      for (let j = 0; j < profile.planes.length; j++)
        for (let k = j + 1; k < profile.planes.length; k++) {
          const p = profile.planes[j],
            q = profile.planes[k],
            f = (uv) =>
              (p[0] - q[0]) * uv[0] + (p[1] - q[1]) * uv[1] + p[2] - q[2],
            fa = f(au),
            fb = f(bu),
            t = fa / (fa - fb);
          if (t > 1e-7 && t < 1 - 1e-7) cuts.push(t);
        }
      cuts.sort((a, b) => a - b);
      for (let n = 1; n < cuts.length; n++) {
        const t0 = cuts[n - 1],
          t1 = cuts[n];
        if (t1 - t0 < 1e-7) continue;
        const p = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0],
          q = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1],
          ph = profile.heightAt(p),
          qh = profile.heightAt(q);
        const ps = [
            [p[0], 0, p[1]],
            [q[0], 0, q[1]],
            [q[0], qh, q[1]],
            [p[0], ph, p[1]],
          ],
          us = [
            [(distance + t0 * length) / 9.6, 0],
            [(distance + t1 * length) / 9.6, 0],
            [(distance + t1 * length) / 9.6, qh / 9.6],
            [(distance + t0 * length) / 9.6, ph / 9.6],
          ];
        const order = reverse ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
        if(typed){
          const ground=r===0&&i===front&&streetFront,cut=ground?Math.min(frontHeight,ph,qh):0;
          // Non-repeating ground-floor frontage plus architectural upper walls.
          const emit=(pos,uv,low,highP,highQ,scale,frontage)=>{
            if(highP-low<.001&&highQ-low<.001)return;
            const pts=[[p[0],low,p[1]],[q[0],low,q[1]],[q[0],highQ,q[1]],[p[0],highP,p[1]]];
            const u0=frontage?t0*length/5:(distance+t0*length)/scale,u1=frontage?t1*length/5:(distance+t1*length)/scale;
            const y0=frontage?0:low/scale,yP=frontage?1:highP/scale,yQ=frontage?1:highQ/scale;
            const tex=[[u0,y0],[u1,y0],[u1,yQ],[u0,yP]];
            for(const index of order){pos.push(...pts[index]);uv.push(...tex[index]);}
          };
          if(cut>0)emit(frontWalls,frontUvs,0,cut,cut,5,true);
          emit(specialWalls,specialUvs,cut,ph,qh,type==="church"?7:9.6,false);
        }else for(const index of order){walls.push(...ps[index]);wallUvs.push(...us[index]);}
        edges.push(p[0], ph + 0.025, p[1], q[0], qh + 0.025, q[1]);
      }
      distance += length;
    }
  }
  const result = [
    ...(walls.length?[{material:`wall-${style.facade}-${style.seed%3}`,geometry:geometry(walls,wallUvs)}]:[]),
    ...(specialWalls.length?[{material:`wall-type-${type}`,geometry:geometry(specialWalls,specialUvs)}]:[]),
    ...(frontWalls.length?[{material:`wall-front-${type}`,geometry:geometry(frontWalls,frontUvs)}]:[]),
    {
      material: typed&&style.shape==="flat"&&["industrial","garage","sports","school","hospital","office","shop"].includes(type)?`arch-roof-${type}`:`${style.roof}${style.seed % 3}`,
      geometry: geometry(positions, uvs),
    },
  ];
  // Small street-facing architectural overhangs read from directly above.
  // These are visual estimates, not new collision geometry.
  if(front>=0&&["shop","pub"].includes(type)&&profile.base>2.8&&!feature.retailUnits?.length){
    const a=rings[0][front],b=rings[0][(front+1)%rings[0].length],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
    if(len>3.5){
      const dir=area(rings[0])>0?1:-1,nx=dir*dz/len,nz=-dir*dx/len;
      const width=Math.min(len-.8,7),x=(a[0]+b[0])/2,z=(a[1]+b[1])/2,ux=dx/len*width/2,uz=dz/len*width/2;
      const h=Math.min(3.1,profile.base-.15),depth=type==="pub"?.55:.8;
      const pts=[[x-ux,h,z-uz],[x+ux,h,z+uz],[x+ux+nx*depth,h-.3,z+uz+nz*depth],[x-ux+nx*depth,h-.3,z-uz+nz*depth]];
      const pos=[],uv=[],coords=[[0,0],[width/2,0],[width/2,1],[0,1]];
      for(const k of [0,1,2,0,2,3]){pos.push(...pts[k]);uv.push(...coords[k]);}
      result.push({material:"arch-awning-"+type,geometry:geometry(pos,uv)});
    }
  }
  // Modest roof furniture is an artistic estimate, not additional map data.
  const centre = [
    rings[0].reduce((s, p) => s + p[0], 0) / rings[0].length,
    rings[0].reduce((s, p) => s + p[1], 0) / rings[0].length,
  ];
  if (style.footprint > 35 && pointInPolygon(...centre, feature.points)) {
    if(type==="church"){
      // A low ridge finial, not a fabricated steeple. Measured roof shape
      // and footprint remain authoritative; small mapped chapels stay small.
      if(style.height>5){
        const y=profile.heightAt(centre),post=new THREE.BoxGeometry(.18,.78,.18).toNonIndexed(),bar=new THREE.BoxGeometry(.65,.16,.16).toNonIndexed();
        post.translate(centre[0],y+.35,centre[1]);bar.translate(centre[0],y+.5,centre[1]);result.push({material:"arch-stone",geometry:post},{material:"arch-stone",geometry:bar});
      }
    }else if (style.shape !== "flat" && style.footprint < 300 && (!typed||type==="pub"||type==="hotel")) {
      const g = new THREE.BoxGeometry(0.65, 1.1, 0.55).toNonIndexed();
      g.translate(centre[0], profile.heightAt(centre) + 0.35, centre[1]);
      result.push({ material: "chimney", geometry: g });
    } else if (style.shape === "flat" && style.footprint > 160) {
      const g = new THREE.BoxGeometry(1.5, 0.45, 0.9).toNonIndexed();
      g.translate(centre[0], style.height + 0.225, centre[1]);
      result.push({ material: "equipment", geometry: g });
    }
  }
  return { parts: result, edges, style };
}
