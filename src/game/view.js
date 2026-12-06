import * as THREE from "three";
import { textureFrom, roofTexture, facadeTextures, canopyGeometry, cathedralTexture, pattern, canvas } from "../art.js";
import { hash, inBounds, SpatialIndex, segmentDistanceSq } from "../geo.js";
import { isBridge, isTunnel, portalApproachSegment, roadDeckHalfWidth, roadDeckEdge, parkingSigns, carParkSurfaceAt } from "../elevation.js";
import { subtractRailClearance, railSupportConflict } from "../railClearance.js";
import { railTreeCrown, FENCE_HEIGHT } from "../railCorridor.js";
import { NEW_NORTH_BRIDGE, newNorthMasonry, railCuttingPanels } from "../railMasonry.js";
import { stationBridgeDetails, STATION_BRIDGE_STYLES } from "../stationBridges.js";
import { arrowShapes, laneLines } from "../lanes.js";
import { isWall, wallColour, wallProfile } from "../walls.js";
import { inWater } from "./collide.js";
import { landmarkParts, cathedralGeometries } from "../landmarks.js";
import { propGeometries } from "../details.js";
import { buildingGeometries } from "../buildings.js";
import {retailAtlas,retailGeometries} from "../retail.js";
import {namedLandmarkGeometries,landmarkTexture,landmarkRoofTexture,LANDMARK_COLOURS} from "../landmarkModels.js";
import {architectureFacade,architecturalRoof,awningTexture,TYPE_PALETTES} from "../architectureArt.js";
import { groundTile } from "./ground.js";
import { daylight,cityLighting } from "./daylight.js";
import { retroSize } from "./retro.js";
import { QUALITY } from "./performance.js";
import { cameraStep,cameraHeight,applyOcclusionMaterial } from "./cameraRig.js";

export const CHUNK = 128;
const GRID = 4;

function appendGeometry(batches, key, g, dy) {
  if (!batches.has(key)) batches.set(key, { position: [], normal: [], uv: [] });
  const target = batches.get(key);
  const pos = g.getAttribute("position").array.slice();
  for (let i = 1; i < pos.length; i += 3) pos[i] += dy;
  target.position.push(pos);
  target.normal.push(g.getAttribute("normal").array);
  const uv = g.getAttribute("uv");
  target.uv.push(uv ? uv.array : new Float32Array((pos.length / 3) * 2));
}
// Only explicitly audited railway overpasses and facility passages are
// clipped. Ordinary buildings and buried tunnel roofs are untouched.
function clearRailGeometry(g,volumes,base){
  const src=g.index?g.toNonIndexed():g;
  const p=src.getAttribute("position"),n=src.getAttribute("normal"),u=src.getAttribute("uv");
  const tris=[];
  for(let i=0;i<p.count;i+=3){
    tris.push([0,1,2].map(k=>{const j=i+k;return [p.getX(j),p.getY(j),p.getZ(j),n.getX(j),n.getY(j),n.getZ(j),u?.getX(j)||0,u?.getY(j)||0];}));
  }
  const result=subtractRailClearance(tris,volumes,base),pos=[],normal=[],uv=[];
  for(const t of result)for(const v of t){pos.push(...v.slice(0,3));normal.push(...v.slice(3,6));uv.push(...v.slice(6,8));}
  const out=new THREE.BufferGeometry();
  out.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));
  out.setAttribute("normal",new THREE.Float32BufferAttribute(normal,3));
  out.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
  if(src!==g)src.dispose();
  return out;
}
function combined(attributes) {
  const g = new THREE.BufferGeometry();
  for (const [name, parts] of Object.entries(attributes)) {
    const data = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
    let o = 0;
    for (const p of parts) {
      data.set(p, o);
      o += p.length;
    }
    g.setAttribute(name, new THREE.BufferAttribute(data, name === "uv" ? 2 : 3));
  }
  g.computeBoundingSphere();
  return g;
}

export class CityView {
  constructor(canvasElement, world, landmarkData) {
    this.world = world;this.quality=QUALITY[0];this.dirty=true;
    this.terrain = world.terrain;
    this.element = canvasElement;
    this.renderer = new THREE.WebGLRenderer({ canvas: canvasElement, antialias: false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping=THREE.NoToneMapping;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color("#9fb8c4");
    this.camera = new THREE.PerspectiveCamera(42, 1, 1, 2000);
    this.camera.up.set(0, 0, -1);
    this.hemi = new THREE.HemisphereLight(0xdfe9f2, 0x5b5a48, 1.35);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff1dc, 2.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const s = this.sun.shadow.camera;
    s.left = s.bottom = -170;
    s.right = s.top = 170;
    s.near = 10;
    s.far = 700;
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.4;
    this.scene.add(this.sun, this.sun.target);
    this.sunOffset = new THREE.Vector3(-160, 300, 120);
    this.dayColour = new THREE.Color(0xfff0d6);
    this.nightColour = new THREE.Color(0x8296df);
    this.skyDay = new THREE.Color(0xc2d3de);
    this.skyNight = new THREE.Color(0x151d36);
    this.headlight = new THREE.SpotLight(0xffe7b0, 0, 26, Math.PI/5, 0.7, 1.4);
    this.scene.add(this.headlight, this.headlight.target);
    // Fixed-size pool: mapped lamps only, no new light per map feature.
    this.streetLights=Array.from({length:3},()=>new THREE.PointLight(0xffcb82,0,14,1.75));
    this.scene.add(...this.streetLights);this.lampScan=0;this.nearLamps=[];this.night=0;
    this.landmarkParts = landmarkParts(landmarkData);
    this.materials = new Map();
    for (const kind of ["slate", "red", "flat", "lead"])
      for (let v = 0; v < 3; v++)
        this.materials.set(
          `${kind}${v}`,
          new THREE.MeshLambertMaterial({ map: roofTexture(kind, v), color: 0xe6e4da }),
        );
    for (const kind of ["brick", "stone", "pale"]) for(let i=0;i<3;i++){
      const t=facadeTextures(kind,i);
      this.materials.set(`wall-${kind}-${i}`,new THREE.MeshLambertMaterial({map:t.map,emissiveMap:t.emissiveMap,emissive:0xffe4a0,emissiveIntensity:0}));
    }
    for(const type of Object.keys(TYPE_PALETTES)){
      for(const front of [false,true]){const t=architectureFacade(type,front);this.materials.set(`wall-${front?"front":"type"}-${type}`,new THREE.MeshLambertMaterial({map:t.map,emissiveMap:t.emissiveMap,emissive:0xffe4a0,emissiveIntensity:0}));}
      if(["industrial","garage","sports","school","hospital","office","shop"].includes(type))this.materials.set("arch-roof-"+type,new THREE.MeshLambertMaterial({map:architecturalRoof(type)}));
    }
    for(const type of ["shop","pub"])this.materials.set("arch-awning-"+type,new THREE.MeshLambertMaterial({map:awningTexture(type),side:THREE.DoubleSide}));
    for(const [key,colours] of Object.entries(LANDMARK_COLOURS)){
      this.materials.set("lm-wall-"+key,new THREE.MeshLambertMaterial({map:landmarkTexture(key)}));
      this.materials.set("lm-front-"+key,new THREE.MeshLambertMaterial({map:landmarkTexture(key,true),side:THREE.DoubleSide}));
      this.materials.set("lm-trim-"+key,new THREE.MeshLambertMaterial({color:colours[2],side:THREE.DoubleSide}));
      this.materials.set("lm-dark-"+key,new THREE.MeshLambertMaterial({color:colours[3]}));
      if(key.startsWith("princess")||["guildCentre","guildHigh","guildParking"].includes(key))this.materials.set("lm-roof-"+key,new THREE.MeshLambertMaterial({map:landmarkRoofTexture(key)}));
    }
    this.materials.set("lm-green",new THREE.MeshLambertMaterial({color:0x62958b}));
    retailAtlas(world.retailUnits||[]).forEach((map,i)=>this.materials.set("retail-atlas-"+i,new THREE.MeshLambertMaterial({map,side:THREE.DoubleSide})));
    this.materials.set("arch-stone",new THREE.MeshLambertMaterial({color:0xc5b79d}));
    this.materials.set(
      "canopy",
      new THREE.MeshLambertMaterial({ color: 0x9aa0a0, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.materials.set("chimney", new THREE.MeshLambertMaterial({ color: 0x887466 }));
    this.materials.set("equipment", new THREE.MeshLambertMaterial({ color: 0x8d9996 }));
    this.materials.set("lampGlass", new THREE.MeshLambertMaterial({ color: 0xfff0b0, emissive: 0xffd37c, emissiveIntensity: 0 }));
    for (const [name, kind, color] of [
      ["cathedralStone", "stone", 0xc6c2b5],
      ["cathedralMetal", "metal", 0xbabdb4],
    ])
      this.materials.set(
        name,
        new THREE.MeshLambertMaterial({ map: cathedralTexture(kind), color, side: THREE.DoubleSide }),
      );
    this.materials.set("iron", new THREE.MeshLambertMaterial({ color: 0x293c35 }));
    this.materials.set("bronze", new THREE.MeshLambertMaterial({ color: 0x526b57 }));
    this.materials.set("trunk", new THREE.MeshLambertMaterial({ color: 0x695b42 }));
    this.edgeMaterial = new THREE.LineBasicMaterial({ color: "#2f3530", transparent: true, opacity: 0.55 });
    this.treeGeometries = Array.from({ length: 4 }, (_, i) => canopyGeometry(i));
    this.treeMaterial = new THREE.MeshLambertMaterial({ vertexColors: true,flatShading:true });
    this.occlusionUniforms={exeterSubject:{value:new THREE.Vector3()},exeterCamera:{value:new THREE.Vector3()},exeterRadius:{value:0}};
    for(const [key,material] of this.materials)if(/^(slate|red|flat|lead|wall-|arch-|lm-|retail-|canopy|chimney|equipment|cathedral)/.test(key))applyOcclusionMaterial(material,this.occlusionUniforms);
    applyOcclusionMaterial(this.treeMaterial,this.occlusionUniforms);
    applyOcclusionMaterial(this.edgeMaterial,this.occlusionUniforms);
    this.chunks = new Map();
    this.chunkFeatures = new Map();
    for (const f of world.features) {
      if (!["building", "tree", "lamp", "gate", "statue"].includes(f.kind)) continue;
      const x = f.kind === "building" ? (f.bounds[0] + f.bounds[2]) / 2 : f.points[0],
        z = f.kind === "building" ? (f.bounds[1] + f.bounds[3]) / 2 : f.points[1];
      const key = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
      if (!this.chunkFeatures.has(key)) this.chunkFeatures.set(key, []);
      this.chunkFeatures.get(key).push(f);
    }
    this.pending = [];
    this.frame = 0;
    this.viewHeight = cameraHeight(false);this.cameraState=null;
    this.focus = new THREE.Vector3();
    this.buildBridges();
    this.buildParkingSigns();
    this.buildParkingBays();
    this.buildWalls();
    this.buildRailFences();
    this.buildPlatforms();
    this.buildStationCanopies();
    this.buildStationFootbridges();
    this.resize();
  }
  // Railway platforms: a concrete top at 915 mm above the rail, a white
  // coping and yellow line along the track edge, and faces down to the ground.
  buildPlatforms() {
    const top = [],
      sides = [],
      lines = [];
    const terrain = this.terrain;
    for (const p of this.world.platforms || []) {
      const R = p.ring,
        n = R.length;
      const tris = p.triangles;
      for (const t of tris) for (const k of t) top.push(R[k][0], p.tops[k], R[k][1]);
      // Inward direction of each side (towards the middle of the outline).
      const winding = R.reduce((a,q,i)=>a+q[0]*R[(i+1)%n][1]-q[1]*R[(i+1)%n][0],0);
      for (let k = 0; k < n; k++) {
        const j = (k + 1) % n,
          [ax, az] = R[k],
          [bx, bz] = R[j],
          ga = Math.min(terrain.heightAt(ax, az), p.tops[k] - 1.2) - 0.3,
          gb = Math.min(terrain.heightAt(bx, bz), p.tops[j] - 1.2) - 0.3;
        sides.push(ax, ga, az, bx, gb, bz, bx, p.tops[j], bz, ax, ga, az, bx, p.tops[j], bz, ax, p.tops[k], az);
        if (!(p.edge[k] && p.edge[j])) continue;
        // Track edge: coping (0-0.5 m) and the yellow line (0.7-0.8 m in).
        const l = Math.hypot(bx - ax, bz - az) || 1;
        let ix = -(bz - az) / l,
          iz = (bx - ax) / l;
        if (winding < 0) (ix = -ix), (iz = -iz);
        for (const [d0, d1, c] of [
          [0, 0.5, [0.86, 0.85, 0.8]],
          [0.7, 0.8, [0.93, 0.8, 0.12]],
        ]) {
          const P = (x, z, y, d) => [x + ix * d, y + 0.02, z + iz * d];
          const q = [P(ax, az, p.tops[k], d0), P(bx, bz, p.tops[j], d0), P(bx, bz, p.tops[j], d1), P(ax, az, p.tops[k], d1)];
          for (const v of [q[0], q[1], q[2], q[0], q[2], q[3]]) lines.push(...v, ...c);
        }
      }
    }
    // The same discrete tread heights are used by pedestrian movement.
    for(const s of this.world.stationStairs || [])for(const t of s.treads){
      const dx=t.b[0]-t.a[0],dz=t.b[1]-t.a[1],l=Math.hypot(dx,dz);
      const nx=-dz/l*s.half,nz=dx/l*s.half;
      const q=(p,side,y)=>[p[0]+side*nx,y,p[1]+side*nz];
      const al=q(t.a,1,t.y),ar=q(t.a,-1,t.y),bl=q(t.b,1,t.y),br=q(t.b,-1,t.y);
      const quad=(out,a,b,c,d)=>out.push(...a,...b,...c,...a,...c,...d);
      quad(top,al,ar,br,bl);
      quad(sides,q(t.a,1,t.below),q(t.a,-1,t.below),ar,al);
      quad(sides,q(t.a,1,t.below-.18),al,bl,q(t.b,1,t.below-.18));
      quad(sides,q(t.a,-1,t.below-.18),q(t.b,-1,t.below-.18),br,ar);
      const color=[.86,.85,.8];
      const inset=.055/l, a2=[t.a[0]+dx*Math.min(.5,inset),t.a[1]+dz*Math.min(.5,inset)];
      for(const v of [q(t.a,1,t.y+.012),q(t.a,-1,t.y+.012),q(a2,-1,t.y+.012),q(t.a,1,t.y+.012),q(a2,-1,t.y+.012),q(a2,1,t.y+.012)])lines.push(...v,...color);
    }
    const mesh = (pos, material, colours) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      if (colours) g.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, material);
      m.receiveShadow = true;
      this.scene.add(m);
      return m;
    };
    mesh(top, new THREE.MeshLambertMaterial({ color: 0xa8a59d, side: THREE.DoubleSide }));
    mesh(sides, new THREE.MeshLambertMaterial({ color: 0x8e8a82, side: THREE.DoubleSide })).castShadow = true;
    const pos = [],
      col = [];
    for (let i = 0; i < lines.length; i += 6) pos.push(lines[i], lines[i + 1], lines[i + 2]), col.push(lines[i + 3], lines[i + 4], lines[i + 5]);
    mesh(pos, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), col);
  }
  buildStationFootbridges(){
    const palettes={
      central:{panels:0xc5c0af,glazing:0x8c9c9e,roof:0x666b69,trim:0xa9a699,beams:0x8a877b},
      lattice:{panels:0x405a4e,glazing:0x9cadaa,roof:0x676f70,trim:0xe0dacc,beams:0x3d5549},
      east:{panels:0x41667c,glazing:0x9cadaa,roof:0x6b7478,trim:0x506b7b,beams:0x315568}
    };
    for(const d of stationBridgeDetails(this.world)){
      const colors=palettes[d.style];
      const add=(pos,color,glass=false)=>{
        if(!pos.length)return;
        const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));g.computeVertexNormals();
        const mat=new THREE.MeshLambertMaterial({color,side:THREE.DoubleSide,transparent:glass,opacity:glass?.43:1,depthWrite:!glass});
        applyOcclusionMaterial(mat,this.occlusionUniforms);
        const m=new THREE.Mesh(g,mat);m.castShadow=!glass;m.receiveShadow=true;this.scene.add(m);
      };
      for(const key of ["panels","glazing","roof","trim"])add(d[key],colors[key],key==="glazing");
      const pos=[];
      for(const {a,b,r} of d.beams){
        const A=new THREE.Vector3(...a),B=new THREE.Vector3(...b),v=B.clone().sub(A),len=v.length();
        if(len<.001)continue;
        const g=new THREE.CylinderGeometry(r,r,len,6).toNonIndexed();
        g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),v.normalize()));
        g.translate(...A.add(B).multiplyScalar(.5).toArray());
        for(const n of g.attributes.position.array)pos.push(n);
        g.dispose();
      }
      add(pos,colors.beams);
    }
  }
  buildStationCanopies(){
    const top=[],fascia=[],posts=[];
    for(const canopy of this.world.stationCanopies||[]){
      top.push(...canopy.top);fascia.push(...canopy.fascia);
      for(const p of canopy.columns){
        const h=p.top-p.base;
        for(const [r0,r1,height,y] of [[.13,.16,h,(p.top+p.base)/2],[.22,.22,.18,p.base+.09],[.24,.16,.25,p.top-.125]]){
          const g=new THREE.CylinderGeometry(r0,r1,height,8).toNonIndexed();
          g.translate(p.points[0],y,p.points[1]);posts.push(...g.attributes.position.array);g.dispose();
        }
      }
    }
    for(const [pos,color,cutaway] of [[top,0x626d69,true],[fascia,0xe0dbca,true],[posts,0x40584c,false]]){
      if(!pos.length)continue;
      const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));g.computeVertexNormals();
      const mat=new THREE.MeshLambertMaterial({color,side:THREE.DoubleSide});
      if(cutaway)applyOcclusionMaterial(mat,this.occlusionUniforms);
      const m=new THREE.Mesh(g,mat);m.castShadow=true;m.receiveShadow=true;this.scene.add(m);
    }
  }
  // Mapped walls, the city wall and retaining walls as solid walls, their
  // crests at the levels measured from LIDAR, their feet below the ground
  // either side so they never float on a slope.
  buildRailFences(){
    const pos=[],lines=[];
    const quad=(a,b,c,d)=>pos.push(...a,...b,...c,...a,...c,...d);
    for(const f of this.world.railFences||[])for(const s of f.railFenceSections){
      const {a,b,ha,hb}=s;
      const l=Math.hypot(b[0]-a[0],b[1]-a[1]);
      if(l<.001)continue;
      const nx=(b[1]-a[1])/l*.045,nz=-(b[0]-a[0])/l*.045;
      const p=(q,h,o=0)=>[q[0]+nx*o,h,q[1]+nz*o];
      for(const h of [.18,FENCE_HEIGHT-.07]){
        quad(p(a,ha+h),p(b,hb+h),p(b,hb+h+.07),p(a,ha+h+.07));
        quad(p(a,ha+h,-1),p(b,hb+h,-1),p(b,hb+h,1),p(a,ha+h,1));
      }
      // Fine vertical wire, with the heavier posts at normal fence spacing.
      lines.push(...p(a,ha+.18),...p(a,ha+FENCE_HEIGHT));
      if(s.post){
        const d=.045, corners=[[a[0]-d,a[1]-d],[a[0]+d,a[1]-d],[a[0]+d,a[1]+d],[a[0]-d,a[1]+d]];
        for(let i=0;i<4;i++){const u=corners[i],v=corners[(i+1)%4];quad([u[0],ha-.08,u[1]],[v[0],ha-.08,v[1]],[v[0],ha+FENCE_HEIGHT,v[1]],[u[0],ha+FENCE_HEIGHT,u[1]]);}
      }
    }
    if(pos.length){const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));g.computeVertexNormals();const mesh=new THREE.Mesh(g,new THREE.MeshLambertMaterial({color:0x53605a,side:THREE.DoubleSide}));mesh.castShadow=true;this.scene.add(mesh);}
    if(lines.length){const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(lines,3));this.scene.add(new THREE.LineSegments(g,new THREE.LineBasicMaterial({color:0x66736a,transparent:true,opacity:.65})));}
  }
  buildWalls() {
    const pos = [],
      col = [],
      colour = new THREE.Color();
    const tri = (c, ...ps) => {
      for (const p of ps) {
        pos.push(...p);
        col.push(c.r, c.g, c.b);
      }
    };
    const quad = (c, a, b, d, e) => tri(c, a, b, d, a, d, e);
    for (const f of this.world.features) {
      if (!isWall(f)) continue;
      const profile = wallProfile(f, this.terrain);
      if (!profile) continue;
      const { points: S, thick } = profile;
      colour.setHex(wallColour(f.tags));
      const side = colour.clone(),
        top = colour.clone().offsetHSL(0, -0.05, 0.08),
        end = colour.clone().multiplyScalar(0.85);
      const half = thick / 2;
      const rings = S.map((p, k) => {
        const a = S[Math.max(0, k - 1)],
          b = S[Math.min(S.length - 1, k + 1)],
          dx = b.x - a.x,
          dz = b.z - a.z,
          l = Math.hypot(dx, dz) || 1,
          nx = dz / l,
          nz = -dx / l;
        const foot =
          Math.min(
            p.ground,
            this.terrain.heightAt(p.x + nx * (half + 0.4), p.z + nz * (half + 0.4)),
            this.terrain.heightAt(p.x - nx * (half + 0.4), p.z - nz * (half + 0.4)),
          ) - 0.4;
        const L = [p.x + nx * half, p.z + nz * half],
          R = [p.x - nx * half, p.z - nz * half];
        return {
          Lb: [L[0], foot, L[1]],
          Lt: [L[0], p.top, L[1]],
          Rb: [R[0], foot, R[1]],
          Rt: [R[0], p.top, R[1]],
        };
      });
      for (let k = 1; k < rings.length; k++) {
        const a = rings[k - 1],
          b = rings[k];
        quad(side, a.Lb, b.Lb, b.Lt, a.Lt);
        quad(side, a.Rt, b.Rt, b.Rb, a.Rb);
        quad(top, a.Lt, b.Lt, b.Rt, a.Rt);
      }
      for (const r of [rings[0], rings.at(-1)]) quad(end, r.Lb, r.Lt, r.Rt, r.Rb);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    mesh.castShadow = mesh.receiveShadow = true;
    this.scene.add(mesh);
  }
  resize() {
    const w = this.element.clientWidth,
      h = this.element.clientHeight;
    const size=retroSize(w,h),scale=this.quality.scale;
    this.renderer.setSize(Math.max(1,Math.round(size.width*scale)),Math.max(1,Math.round(size.height*scale)),false);this.dirty=true;
    this.camera.aspect = Math.max(1,w) / Math.max(1,h);
    this.camera.updateProjectionMatrix();
  }
  setQuality(q){
    this.quality=q;this.renderer.shadowMap.enabled=q.shadows;this.renderer.shadowMap.autoUpdate=false;
    this.renderer.shadowMap.needsUpdate=q.shadows;this.resize();
  }
  // Raised decks for mapped road and rail bridges (the bare-earth model
  // removes them; deck levels come from the LIDAR surface model). Railway
  // bridges are masonry: walls from the deck down to the ground, open where a
  // street, path or water passes underneath, and one shared deck where tracks
  // run side by side.
  buildBridges() {
    const world = this.world,
      terrain = this.terrain;
    const out = { road: [], roadUv: [], rail: [], railUv: [], sides: [], walls: [], lines: [] };
    const parking = {road:[],roadUv:[],sides:[]};
    const masonry={stone:[],brick:[],ring:[],cutting:[],coping:[]};
    const quad = (arr, a, b, c, d) => arr.push(...a, ...b, ...c, ...a, ...c, ...d);
    // Track lifted above the ground model next to a bridge (see gradeRails)
    // is drawn the same way: a raised deck with walls down to the ground.
    const raised = (f, i) => f.heights[i] - terrain.heightAt(...f.points[i]) > 0.4;
    const lifted = world.features.filter(
      (f) => f.kind === "rail" && !isBridge(f.tags) && f.tags.tunnel !== "yes" && !(Number(f.tags.layer)<0 && isTunnel(f.tags)) && f.heights?.some((_, i) => raised(f, i)),
    );
    const nearPortal=(f,i)=>f.kind==="rail"&&!isBridge(f.tags)&&!isTunnel(f.tags)&&portalApproachSegment(world.railPortals,f.points[i-1],f.points[i],f.heights[i-1],f.heights[i]);
    const approaches=world.features.filter(f=>f.kind==="rail"&&f.heights&&!lifted.includes(f)&&f.points.some((_,i)=>i>0&&nearPortal(f,i)));
    const railBridges = [...world.bridges.filter((f) => f.kind === "rail"), ...lifted];
    // What passes under a bridge: roads and paths at ground level, streams, water.
    const under = world.features.filter(
      (f) => (f.kind === "road" && !isBridge(f.tags)) || f.kind === "stream",
    );
    const underIndex = new SpatialIndex(48);
    for (const f of under) underIndex.add(f);
    const openAt = (x, z, deck) => {
      if (deck - terrain.heightAt(x, z) < 2.2) return false;
      if (inWater(world, x, z)) return true;
      for (const f of underIndex.query([x - 8, z - 8, x + 8, z + 8])) {
        const half = (f.kind === "stream" ? 2 : (f.width || 4) / 2) + 1.2;
        for (let i = 1; i < f.points.length; i++)
          if (segmentDistanceSq(x, z, f.points[i - 1], f.points[i]) < half * half) return true;
      }
      return false;
    };
    // Distance to the nearest other rail bridge beside (x, z), at a similar level.
    const besideRail = (f, x, z, y) => {
      let best = Infinity;
      for (const g of railBridges) {
        if (g === f) continue;
        for (let i = 1; i < g.points.length; i++) {
          const d = Math.sqrt(segmentDistanceSq(x, z, g.points[i - 1], g.points[i]));
          if (d < best && Math.abs((g.heights[i] + g.heights[i - 1]) / 2 - y) < 2) best = d;
        }
      }
      return best;
    };
    for (const f of [...world.bridges, ...lifted, ...approaches, ...(world.roadApproaches || [])]) {
      const rail = f.kind === "rail",
        bridge = isBridge(f.tags);
      const deck = f.carParkInternal ? parking : out;
      const P = f.points,
        H = f.heights,
        thick = rail ? 1.0 : f.carParkInternal ? .32 : 1.1;
      const lines = f.carParkInternal || rail || f.tags.highway?.match(/foot|path|cycle|steps|pedestrian/) ? [] : laneLines(f);
      const edgeP=rail?null:roadDeckEdge(P,1,roadDeckHalfWidth(f)),
        edgeN=rail?null:roadDeckEdge(P,-1,roadDeckHalfWidth(f));
      if(!rail&&f.osmId===NEW_NORTH_BRIDGE){
        const structure=newNorthMasonry(world,f,edgeP,edgeN,terrain);
        for(const key of ["stone","brick","ring"])masonry[key]=structure[key];
      }
      let run = 0; // distance along the bridge, to keep the dashes in step
      // Mapped lane arrows on the deck, at the deck's level under each one.
      if (bridge && !rail)
        for (const { x, z, polys } of arrowShapes(f)) {
          let best = Infinity,
            y = H[0];
          for (let i = 1; i < P.length; i++) {
            const d = segmentDistanceSq(x, z, P[i - 1], P[i]);
            if (d >= best) continue;
            best = d;
            const [ax, az] = P[i - 1],
              ex = P[i][0] - ax,
              ez = P[i][1] - az,
              u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
            y = H[i - 1] + (H[i] - H[i - 1]) * u + 0.14;
          }
          for (const poly of polys)
            for (let k = 1; k < poly.length - 1; k++)
              out.lines.push(...[poly[0], poly[k], poly[k + 1]].flatMap(([px, pz]) => [px, y, pz]));
        }
      for (let i = 1; i < P.length; i++) {
        const portalApproach=nearPortal(f,i);
        if (!portalApproach && !f.carParkInternal && !bridge && !raised(f, i - 1) && !raised(f, i) && !(f.raisedApproach && (H[i - 1] > terrain.heightAt(...P[i - 1]) + 0.01 || H[i] > terrain.heightAt(...P[i]) + 0.01))) continue;
        const [ax, az] = P[i - 1],
          [bx, bz] = P[i],
          dx = bx - ax,
          dz = bz - az,
          l = Math.hypot(dx, dz) || 1,
          ux = dz / l,
          uz = -dx / l,
          ha = H[i - 1] + (rail ? 0.05 : 0.12),
          hb = H[i] + (rail ? 0.05 : 0.12);
        // Half-widths each side (+ is the (ux, uz) side). Rail decks meet a
        // neighbouring track halfway instead of overlapping it.
        let halfP = rail ? 2.4 : roadDeckHalfWidth(f),
          halfN = halfP,
          wallP = true,
          wallN = true;
        if (rail) {
          const mx = (ax + bx) / 2,
            mz = (az + bz) / 2,
            my = (ha + hb) / 2;
          for (const s of [1, -1]) {
            const d = besideRail(f, mx + ux * s * 3.5, mz + uz * s * 3.5, my);
            if (d < 2.5) {
              const half = Math.max(1.6, Math.min(2.4, (3.5 + d) / 2));
              if (s > 0) (halfP = half), (wallP = false);
              else (halfN = half), (wallN = false);
            }
          }
        }
        const al = rail?[ax+ux*halfP,ha,az+uz*halfP]:[edgeP[i-1][0],ha,edgeP[i-1][1]],
          ar = rail?[ax-ux*halfN,ha,az-uz*halfN]:[edgeN[i-1][0],ha,edgeN[i-1][1]],
          bl = rail?[bx+ux*halfP,hb,bz+uz*halfP]:[edgeP[i][0],hb,edgeP[i][1]],
          br = rail?[bx-ux*halfN,hb,bz-uz*halfN]:[edgeN[i][0],hb,edgeN[i][1]];
        if (rail) {
          quad(out.rail, ar, br, bl, al);
          // v runs across the track: 0.5 is the centre line, 4.8 m wide texture.
          const vN = 0.5 - halfN / 4.8,
            vP = 0.5 + halfP / 4.8;
          out.railUv.push(0, vN, l / 4, vN, l / 4, vP, 0, vN, l / 4, vP, 0, vP);
          // Exposed portal approaches are cuttings, not viaducts. Their
          // graded ballast surface and existing cutting walls suffice.
          if(portalApproach)continue;
        } else {
          quad(deck.road, ar, br, bl, al);
          deck.roadUv.push(0, 0, l / 4, 0, l / 4, 1, 0, 0, l / 4, 1, 0, 1);
          for (const m of lines) {
            const [on, off] = m.dash,
              period = on + off;
            for (let s = Math.floor(run / period) * period - run; s < l; s += period) {
              const t0 = Math.max(0, s) / l,
                t1 = Math.min(l, s + on) / l;
              if (t1 <= t0) continue;
              const pt = (t, side) => {
                const o = m.offset + side * m.width / 2;
                return [ax + dx * t + ux * o, ha + (hb - ha) * t + 0.02, az + dz * t + uz * o];
              };
              quad(out.lines, pt(t0, -1), pt(t1, -1), pt(t1, 1), pt(t0, 1));
            }
          }
          run += l;
        }
        const down = (p, t = thick) => [p[0], p[1] - t, p[2]],
          up = (p) => [p[0], p[1] + (rail ? 1.2 : 1.0), p[2]];
        // Deck edges, underside and parapets.
        quad(deck.sides, down(al), down(bl), bl, al);
        quad(deck.sides, ar, br, down(br), down(ar));
        quad(deck.sides, down(ar), down(br), down(bl), down(al));
        if (wallP && rail) quad(out.walls, al, bl, up(bl), up(al));
        if (wallN && rail) quad(out.walls, up(ar), up(br), br, ar);
        if (rail) {
          // Walls down to the ground in ~1 m steps, open over streets and water.
          const steps = Math.max(1, Math.round(l));
          for (const [side, half, on] of [
            [1, halfP, wallP],
            [-1, halfN, wallN],
          ]) {
            if (!on) continue;
            for (let k = 0; k < steps; k++) {
              const t0 = k / steps,
                t1 = (k + 1) / steps,
                p0 = [ax + dx * t0 + ux * side * half, az + dz * t0 + uz * side * half],
                p1 = [ax + dx * t1 + ux * side * half, az + dz * t1 + uz * side * half],
                y0 = ha + (hb - ha) * t0 - thick,
                y1 = ha + (hb - ha) * t1 - thick,
                mx = (p0[0] + p1[0]) / 2 - ux * side * half,
                mz = (p0[1] + p1[1]) / 2 - uz * side * half;
              if (openAt(mx, mz, (y0 + y1) / 2 + thick)) continue;
              const g0 = terrain.heightAt(...p0) - 0.5,
                g1 = terrain.heightAt(...p1) - 0.5;
              if (y0 - g0 < 0.3 && y1 - g1 < 0.3) continue;
              quad(out.walls, [p0[0], g0, p0[1]], [p1[0], g1, p1[1]], [p1[0], y1, p1[1]], [p0[0], y0, p0[1]]);
            }
          }
        } else if (bridge && f.osmId!==NEW_NORTH_BRIDGE && i % 2 === 0) {
          // Road bridges: piers every other vertex where the deck is high.
          const g = terrain.heightAt(ax, az);
          if (ha - g > 2.5) {
            const pw = 0.9;
            for (const [px, pz] of [
              [ax + ux * halfP * 0.6, az + uz * halfP * 0.6],
              [ax - ux * halfN * 0.6, az - uz * halfN * 0.6],
            ]) {
              const top = ha - thick,
                bot = g - 1;
              // Never put a procedural concrete pier in an active rail bore.
              if(railSupportConflict(world,px,pz,bot,top,pw))continue;
              const c = [
                [px - pw, pz - pw],
                [px + pw, pz - pw],
                [px + pw, pz + pw],
                [px - pw, pz + pw],
              ];
              for (let k = 0; k < 4; k++) {
                const p = c[k],
                  q = c[(k + 1) % 4];
                quad(deck.sides, [p[0], bot, p[1]], [q[0], bot, q[1]], [q[0], top, q[1]], [p[0], top, p[1]]);
              }
            }
          }
        }
      }
    }
    for(const p of railCuttingPanels(world,terrain)){
      const [nx,nz]=p.normal;
      const at=(q,y,offset=0)=>[q[0]+nx*offset,y,q[1]+nz*offset];
      quad(masonry.cutting,at(p.p,p.bottom0),at(p.q,p.bottom1),at(p.q,p.top1),at(p.p,p.top0));
      quad(masonry.coping,at(p.p,p.top0,-.12),at(p.q,p.top1,-.12),at(p.q,p.top1,.32),at(p.p,p.top0,.32));
      quad(masonry.cutting,at(p.p,p.bottom0,.25),at(p.q,p.bottom1,.25),at(p.q,p.top1,.25),at(p.p,p.top0,.25));
    }
    // Recessed railway bores: masonry surrounds, a short open track throat,
    // and a dark back face below the hill rather than a black panel at the mouth.
    const mouths=[],portalBrick=[],portalTrim=[];
    for(const f of world.railPortals||[]){
      const {x,z,y,dx,dz,ux,uz,half,depth}=f;
      const spring=3.4,rise=1.65,wall=1.1;
      const P=(side,h,d=0)=>[x+ux*side+dx*d,y+h,z+uz*side+dz*d];
      const arch=(t,extra=0)=>[(half+extra)*Math.cos(t),spring+(rise+extra)*Math.sin(t)];
      const n=16;
      for(let i=0;i<n;i++){
        const a=i*Math.PI/n,b=(i+1)*Math.PI/n;
        const A=arch(a),B=arch(b),C=arch(b,.55),D=arch(a,.55);
        quad(portalTrim,P(...A),P(...B),P(...C),P(...D));
        quad(portalBrick,P(...D),P(...C),P(C[0],spring+rise+wall),P(D[0],spring+rise+wall));
        // Inner barrel: the underside recedes into the hillside.
        quad(portalBrick,P(...A),P(...B),P(B[0],B[1],-depth),P(A[0],A[1],-depth));
        mouths.push(...P(0,spring,-depth),...P(A[0],A[1],-depth),...P(B[0],B[1],-depth));
      }
      for(const side of [-1,1]){
        const a=side*half,b=side*(half+.55),c=side*(half+wall+1.2);
        quad(portalTrim,P(a,-.35),P(b,-.35),P(b,spring),P(a,spring));
        quad(portalBrick,P(b,-.35),P(c,-.35),P(c,spring+rise+wall),P(b,spring+rise+wall));
        quad(portalBrick,P(a,-.35),P(a,spring),P(a,spring,-depth),P(a,-.35,-depth));
        // Wing walls continue down the cutting rather than floating on grass.
        const d=10,outer=side*(half+1.4);
        quad(portalBrick,P(a,-.35),P(outer,-.35,d),P(outer,Math.max(.4,terrain.heightAt(x+ux*outer+dx*d,z+uz*outer+dz*d)-y),d),P(a,2.4));
      }
      quad(mouths,P(-half,-.35,-depth),P(half,-.35,-depth),P(half,spring,-depth),P(-half,spring,-depth));
      // Individual track alignments retain their real mouth positions.
      for(const t of f.tracks){
        const q=(d,side)=>[t.x-t.dx*d+t.dz*side,t.y+t.grade*d+.05,t.z-t.dz*d-t.dx*side];
        // Only draw the buried throat here. The exposed continuation is
        // drawn from mapped points and heights, with no overlapping strip.
        quad(out.rail,q(0,-2.4),q(depth,-2.4),q(depth,2.4),q(0,2.4));
        out.railUv.push(0,0,depth/4,0,depth/4,1,0,0,depth/4,1,0,1);
      }
    }
    // RD05C: original landmark superstructures, attached to the surveyed
    // deck rather than changing its height or traffic graph. References:
    // geograph.org.uk/photo/4535926, commons.wikimedia.org/wiki/File:Millers_Crossing,_Exeter_-_geograph.org.uk_-_782875.jpg
    // and geograph.org.uk/photo/1919172. Dimensions except the 24 m Miller
    // mast and six Iron Bridge spans are visual approximations.
    const landmarkBeams = new Map();
    const beam = (a,b,r,colour) => {
      const A=new THREE.Vector3(...a), B=new THREE.Vector3(...b);
      const d=B.clone().sub(A), length=d.length();
      if(length<.001)return;
      const g=new THREE.CylinderGeometry(r,r,length,6,1);
      g.rotateX(0);
      const q=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize());
      g.applyQuaternion(q);
      g.translate(...A.clone().add(B).multiplyScalar(.5).toArray());
      appendGeometry(landmarkBeams,colour,g,0);
      g.dispose();
    };
    for(const f of world.bridges){
      if(f.kind!=="road"||!f.heights)continue;
      const name=f.tags.name||"";
      const iron=name==="Iron Bridge" && f.tags.highway==="unclassified";
      const mill=name==="Miller's Crossing" && f.tags.surface==="concrete";
      const trew=name==="Trew's Weir Suspension Bridge";
      if(!iron&&!mill&&!trew)continue;
      const P=f.points,H=f.heights, lengths=[0];
      for(let i=1;i<P.length;i++)lengths.push(lengths[i-1]+Math.hypot(P[i][0]-P[i-1][0],P[i][1]-P[i-1][1]));
      const total=lengths.at(-1);
      if(total<5)continue;
      const half=roadDeckHalfWidth(f);
      const at=(t,o,y)=>{
        const dist=Math.max(0,Math.min(total,t*total));
        let i=1;
        while(i<P.length-1 && lengths[i]<dist)i++;
        const l=lengths[i]-lengths[i-1]||1,u=(dist-lengths[i-1])/l;
        const dx=(P[i][0]-P[i-1][0])/l,dz=(P[i][1]-P[i-1][1])/l;
        return [P[i-1][0]+dx*l*u+dz*o,H[i-1]+(H[i]-H[i-1])*u+y,P[i-1][1]+dz*l*u-dx*o];
      };
      if(iron){
        const green=0x38574e;
        for(const side of [-1,1]){
          const o=side*(half-.35);
          for(let k=0;k<6;k++){
            const arch=(u)=>at((k+u)/6,o,-.9-3.0*(2*u-1)**2);
            for(let j=0;j<12;j++)beam(arch(j/12),arch((j+1)/12),.13,green);
            for(let j=1;j<8;j++){
              const u=j/8;
              beam(arch(u),at((k+u)/6,o,-.35),.045,green);
            }
            if(k>0){
              const a=arch(0), ground=terrain.heightAt(a[0],a[2]);
              if(a[1]>ground)beam([a[0],ground,a[2]],a,.22,green);
            }
          }
        }
      }else if(mill){
        const steel=0xc4c9c9, cable=0xa6afb1;
        // The main river span has a tall inclined A-frame at the island end.
        const mast=at(.94,0,24);
        for(const side of [-1,1]){
          const foot=at(.99,side*(half+.45),0);
          beam(foot,mast,.30,steel);
          for(const t of [.06,.30,.54,.76])beam(mast,at(t,side*(half-.18),.1),.045,cable);
          beam(mast,at(1,side*(half+1.3),-1.2),.09,cable);
        }
      }else{
        const tower=0xd2d1c5, cable=0x3a4742;
        for(const t of [.04,.96]){
          for(const side of [-1,1])beam(at(t,side*(half+.22),0),at(t,side*(half+.22),6),.14,tower);
          beam(at(t,-half-.22,6),at(t,half+.22,6),.13,tower);
        }
        for(const side of [-1,1]){
          const o=side*(half-.15);
          const top=t=>at(t,o,1.65+4.35*((t-.5)/.46)**2);
          const n=24;
          for(let j=0;j<n;j++){
            const t0=.04+.92*j/n,t1=.04+.92*(j+1)/n;
            beam(top(t0),top(t1),.065,cable);
            if(j>0)beam(top(t0),at(t0,o,1.05),.025,cable);
          }
        }
      }
    }
    for(const [colour,attrs] of landmarkBeams){
      const m=new THREE.Mesh(combined(attrs),new THREE.MeshLambertMaterial({color:colour}));
      m.castShadow=true;m.receiveShadow=true;this.scene.add(m);
    }
    // Road deck: asphalt; its lane lines are separate strips.
    const roadTex = canvas(64);
    let ctx = roadTex.getContext("2d");
    ctx.fillStyle = pattern(ctx, "asphalt");
    ctx.fillRect(0, 0, 64, 64);
    // Rail deck: ballast, sleepers and two rails (standard gauge 1.435 m on 4.8 m).
    const railTex = canvas(64);
    ctx = railTex.getContext("2d");
    ctx.fillStyle = "#6f6a62";
    ctx.fillRect(0, 0, 64, 64);
    for (let k = 0; k < 900; k++) {
      ctx.fillStyle = k % 3 ? "#7d776d" : "#5c5852";
      ctx.fillRect((k * 37) % 64, (k * 53) % 64, 1, 1);
    }
    ctx.fillStyle = "#4a3c30";
    for (let x = 0; x < 64; x += 10) ctx.fillRect(x, 32 - 11, 5, 22); // sleepers, 0.6 m apart
    ctx.fillStyle = "#b9bcbf";
    for (const v of [32 - 10, 32 + 9]) ctx.fillRect(0, v, 64, 1.5);
    const mesh = (pos, uv, material) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      if (uv) g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, material);
      m.receiveShadow = true;
      this.scene.add(m);
      return m;
    };
    mesh(out.road, out.roadUv, new THREE.MeshLambertMaterial({ map: textureFrom(roadTex, true), side: THREE.DoubleSide }));
    // Upper parking decks use the same camera cutaway as the building roofs.
    // This keeps the active lane visible beneath overlapping floor strips.
    const parkingMat = new THREE.MeshLambertMaterial({map:textureFrom(roadTex,true),side:THREE.DoubleSide});
    const parkingSide = new THREE.MeshLambertMaterial({color:0x9a9992,side:THREE.DoubleSide});
    applyOcclusionMaterial(parkingMat,this.occlusionUniforms);
    applyOcclusionMaterial(parkingSide,this.occlusionUniforms);
    if(parking.road.length)mesh(parking.road,parking.roadUv,parkingMat);
    if(parking.sides.length)mesh(parking.sides,null,parkingSide);
    mesh(out.rail, out.railUv, new THREE.MeshLambertMaterial({ map: textureFrom(railTex, true), side: THREE.DoubleSide }));
    mesh(out.lines, null, new THREE.MeshLambertMaterial({ color: 0xe8e4d0, side: THREE.DoubleSide }));
    mesh(out.sides, null, new THREE.MeshLambertMaterial({ color: 0x8b857a, side: THREE.DoubleSide })).castShadow = true;
    // Railway walls: weathered red sandstone and brick, as Exeter's viaducts.
    // Original procedural geometry, no photographic textures. The same
    // collision line remains active for open railings and solid walls.
    const styles={
      stone:{face:0x80766a,cap:0xc4bbaa},
      masonry:{face:0x906855,cap:0xc5b4a0},
      concrete:{face:0x9c9b93,cap:0xc8c8c1,rail:0x616c70},
      carPark:{face:0x96958d,cap:0xc2c1ba},
      parkingGuard:{face:0x777b79,cap:0xc8b15d,rail:0x9a782c},
      iron:{face:0x38574e,cap:0x52786c,rail:0x38574e},
      modern:{face:0x828b8d,cap:0xc4c8c8,rail:0x6b777d},
      suspension:{face:0x53605a,cap:0x829087,rail:0x53605a},
      stationRail:{face:0x43584d,cap:0x5c6d61,rail:0x43584d}
    };
    const buffers=Object.fromEntries(Object.keys(styles).map(k=>[k,{face:[],cap:[],rail:[]}]));
    for(const s of world.roadParapets || []){
      if(STATION_BRIDGE_STYLES[s.roadId])continue; // detailed sides use the same physical segments
      const dx=s.b[0]-s.a[0], dz=s.b[1]-s.a[1], l=Math.hypot(dx,dz);
      if(!l)continue;
      const key=styles[s.style]?s.style:"stone", buf=buffers[key];
      const p=(t,side,y)=>[s.a[0]+dx*t+side*dz/l,s.ha+(s.hb-s.ha)*t+.12+y,s.a[1]+dz*t-side*dx/l];
      const box=(arr,t0,t1,w,y0,y1)=>{
        for(const side of [-w,w])quad(arr,p(t0,side,y0),p(t1,side,y0),p(t1,side,y1),p(t0,side,y1));
        for(const t of [t0,t1])quad(arr,p(t,-w,y0),p(t,w,y0),p(t,w,y1),p(t,-w,y1));
        quad(arr,p(t0,-w,y1),p(t1,-w,y1),p(t1,w,y1),p(t0,w,y1));
      };
      if(key==="stationRail"){
        box(buf.rail,0,1,.045,.95,1.04);
        box(buf.rail,0,1,.025,.48,.53);
        box(buf.rail,0,Math.min(1,.045/l),.045,0,1.0);
        continue;
      }
      if(!styles[key].rail){
        box(buf.face,0,1,.22,0,1.05);
        box(buf.cap,0,1,.24,1.05,1.15);
        continue;
      }
      const plinth=key==="concrete"?.48:key==="parkingGuard"?.22:.16;
      box(buf.face,0,1,.22,0,plinth);
      box(buf.rail,0,1,.055,1.06,1.15);
      box(buf.rail,0,1,.035,plinth+.06,plinth+.12);
      const spacing=key==="iron"?.17:key==="concrete"?1.25:.65;
      const n=Math.max(1,Math.ceil(l/spacing));
      for(let i=0;i<=n;i++){
        const t=i/n,w=key==="iron"?.022:.045;
        box(buf.rail,Math.max(0,t-w/l),Math.min(1,t+w/l),w,plinth,1.1);
      }
      if(key==="modern"||key==="suspension"||key==="parkingGuard")
        for(const y of [.42,.72])box(buf.rail,0,1,.025,y,y+.035);
    }
    for(const [key,style] of Object.entries(styles))
      for(const part of ["face","cap","rail"])
        if(buffers[key][part].length){
          const mat=new THREE.MeshLambertMaterial({color:style[part],side:THREE.DoubleSide});
          if(key==="parkingGuard")applyOcclusionMaterial(mat,this.occlusionUniforms);
          mesh(buffers[key][part],null,mat).castShadow=true;
        }
    mesh(out.walls, null, new THREE.MeshLambertMaterial({ color: 0x8a5442, side: THREE.DoubleSide })).castShadow = true;
    for(const [key,color] of Object.entries({stone:0x8f8373,brick:0x895346,ring:0xa26d53,cutting:0x84776a,coping:0xb2a28a})){
      if(masonry[key].length)mesh(masonry[key],null,new THREE.MeshLambertMaterial({color,side:THREE.DoubleSide})).castShadow=true;
    }
    if(portalBrick.length)mesh(portalBrick,null,new THREE.MeshLambertMaterial({color:0x78665a,side:THREE.DoubleSide})).castShadow=true;
    if(portalTrim.length)mesh(portalTrim,null,new THREE.MeshLambertMaterial({color:0xa99c88,side:THREE.DoubleSide})).castShadow=true;
    if(mouths.length)mesh(mouths, null, new THREE.MeshBasicMaterial({ color: 0x0b0a09, side: THREE.DoubleSide }));
  }
  buildParkingSigns(){
    for(const s of parkingSigns(this.world.carParkRoads||[])){
      const c=canvas(256,128),ctx=c.getContext("2d");
      ctx.fillStyle=s.entry?"#284d76":"#343e40";ctx.fillRect(0,0,256,128);
      ctx.strokeStyle="#e6e2c8";ctx.lineWidth=5;ctx.strokeRect(5,5,246,118);
      ctx.fillStyle="#f5f0dc";ctx.textAlign="center";ctx.textBaseline="middle";
      ctx.font="bold "+(s.entry?31:45)+"px sans-serif";
      ctx.fillText(s.label,128,53);
      ctx.font="bold 21px sans-serif";ctx.fillText(s.entry?"CAR PARK":"GUILDHALL",128,94);
      // A road-painted identifier is readable from the overhead camera and
      // cannot block a vehicle. It follows the local longitudinal grade.
      const p=(u,v)=>{
        const d=v*1.25,w=u*s.width/2,x=s.x+s.ux*d+s.uz*w,z=s.z+s.uz*d-s.ux*w;
        const level=s.y+s.slope*d+.16;
        return [x,s.entry?Math.max(level,this.terrain.heightAt(x,z)+.04):level,z];
      };
      const points=[p(-1,-1),p(1,-1),p(1,1),p(-1,-1),p(1,1),p(-1,1)];
      const g=new THREE.BufferGeometry();
      g.setAttribute("position",new THREE.Float32BufferAttribute(points.flat(),3));
      g.setAttribute("uv",new THREE.Float32BufferAttribute([0,0,1,0,1,1,0,0,1,1,0,1],2));
      g.computeVertexNormals();
      const mat=new THREE.MeshBasicMaterial({map:textureFrom(c,false),side:THREE.DoubleSide});
      applyOcclusionMaterial(mat,this.occlusionUniforms);
      const m=new THREE.Mesh(g,mat);this.scene.add(m);
    }
  }
  buildParkingBays(){
    const deck=[],marks=[],sides=[];
    const quad=(out,a,b,c,d)=>out.push(...a,...b,...c,...a,...c,...d);
    for(const f of this.world.carParkBayRows||[]){
      const [a,b]=f.inner,[c,d]=f.outer,y=f.heights[0]+.12;
      const p=(t,u,h=y)=>[a[0]+(b[0]-a[0])*t+(c[0]-a[0])*u,h,a[1]+(b[1]-a[1])*t+(c[1]-a[1])*u];
      quad(deck,p(0,0),p(1,0),p(1,1),p(0,1));
      quad(sides,p(0,1,y-.32),p(1,1,y-.32),p(1,1),p(0,1));
      for(const t of [0,1])quad(sides,p(t,0,y-.32),p(t,1,y-.32),p(t,1),p(t,0));
      const length=Math.hypot(b[0]-a[0],b[1]-a[1]),w=.06/length;
      for(let i=0;i<=f.count;i++){
        const t=i/f.count,t0=Math.max(0,t-w),t1=Math.min(1,t+w);
        quad(marks,p(t0,.15,y+.025),p(t1,.15,y+.025),p(t1,.98,y+.025),p(t0,.98,y+.025));
      }
      quad(marks,p(0,.96,y+.025),p(1,.96,y+.025),p(1,.98,y+.025),p(0,.98,y+.025));
    }
    for(const [pos,color] of [[deck,0x656968],[sides,0x8d8d85],[marks,0xe5dfce]]){
      if(!pos.length)continue;
      const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));g.computeVertexNormals();
      const mat=new THREE.MeshLambertMaterial({color,side:THREE.DoubleSide});
      applyOcclusionMaterial(mat,this.occlusionUniforms);
      const mesh=new THREE.Mesh(g,mat);mesh.receiveShadow=true;this.scene.add(mesh);
    }
  }
  terrainMesh(tx, tz, texture) {
    const n = CHUNK / GRID + 1,
      positions = new Float32Array(n * n * 3),
      uvs = new Float32Array(n * n * 2),
      index = [];
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const x = tx * CHUNK + i * GRID,
          z = tz * CHUNK + j * GRID,
          k = j * n + i;
        positions[k * 3] = x;
        positions[k * 3 + 1] = this.terrain.heightAt(x, z);
        positions[k * 3 + 2] = z;
        uvs[k * 2] = i / (n - 1);
        uvs[k * 2 + 1] = 1 - j / (n - 1);
        if (i < n - 1 && j < n - 1) index.push(k, k + n, k + 1, k + 1, k + n, k + n + 1);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    g.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    g.setIndex(index);
    g.computeVertexNormals();
    const material = new THREE.MeshLambertMaterial({ map: texture });
    const mesh = new THREE.Mesh(g, material);
    mesh.receiveShadow = true;
    return mesh;
  }
  buildChunk(tx, tz) {
    const key = `${tx},${tz}`,
      group = new THREE.Group();
    const texture = textureFrom(groundTile(this.world, tx, tz, CHUNK));
    texture.anisotropy=2;
    group.add(this.terrainMesh(tx, tz, texture));
    const batches = new Map(),
      edges = [],
      trees = [[], [], [], []];
    for (const f of this.chunkFeatures.get(key) || []) {
      const base = f.base ?? 0;
      if (f.kind === "gate" || f.kind === "statue") {
        for (const { geometry, material } of propGeometries(f)) {
          appendGeometry(batches, material, geometry, base);
          geometry.dispose();
        }
        continue;
      }
      if (f.kind === "tree") {
        if (!inBounds(...f.points, this.world.bounds)) continue;
        trees[f.tags.leaf_type === "needleleaved" ? 3 : hash(f.id) % 3].push(f);
        const height = Math.max(4, Number.parseFloat(f.tags.height) || 7);
        const trunk = new THREE.CylinderGeometry(0.18, 0.28, height * 0.7, 5).toNonIndexed();
        trunk.translate(f.points[0], height * 0.35, f.points[1]);
        appendGeometry(batches, "trunk", trunk, base);
        trunk.dispose();
        continue;
      }
      if (f.kind === "lamp") {
        const pole = new THREE.CylinderGeometry(0.09, 0.15, 5.9, 5).toNonIndexed();
        pole.translate(f.points[0], 2.95, f.points[1]);
        appendGeometry(batches, "iron", pole, base);
        pole.dispose();
        const cap=new THREE.BoxGeometry(.84,.19,.49).toNonIndexed();cap.translate(f.points[0]+.24,6.02,f.points[1]);appendGeometry(batches,"iron",cap,base);cap.dispose();
        const head = new THREE.BoxGeometry(0.65,0.19,0.42).toNonIndexed();
        head.translate(f.points[0]+0.24,5.9,f.points[1]);
        appendGeometry(batches,"lampGlass",head,base); head.dispose();
        continue;
      }
      if (f.kind !== "building" || f.stationCanopy) continue;
      const parts = this.landmarkParts.get(f.osmId);
      const list = parts?.length ? cathedralGeometries(f, parts) : null;
      if (list) {
        for (const { material, geometry } of list) {
          appendGeometry(batches, material, geometry, base);
          geometry.dispose();
        }
        continue;
      }
      const b = namedLandmarkGeometries(f,this.world)||buildingGeometries(f,this.world);
      if(f.retailUnits?.length&&(!b.model||b.model.retailComplex||b.model.retainRetail)&&b.model?.key!=="guildParking")b.parts.push(...retailGeometries(f,this.world,b.style));
      // Canopies (platform roofs, petrol stations) are a raised roof only.
      const canopy = f.tags.building === "roof";
      for (const { material, geometry } of b.parts) {
        if (canopy && (material.startsWith("wall-") || material === "chimney")) {
          geometry.dispose();
          continue;
        }
        const cleared=f.railClearance?.length?clearRailGeometry(geometry,f.railClearance,base):geometry;
        if(cleared.getAttribute("position").count)appendGeometry(batches, canopy ? "canopy" : material, cleared, base);
        if(cleared!==geometry)cleared.dispose();
        geometry.dispose();
      }
      for (let i = 0; i < b.edges.length; i += 3) edges.push(b.edges[i], b.edges[i + 1] + base, b.edges[i + 2]);
    }
    for (const [material, attributes] of batches) {
      const mesh = new THREE.Mesh(combined(attributes), this.materials.get(material));
      mesh.castShadow = material !== "canopy";
      if (material === "canopy") mesh.renderOrder = 2;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    if (edges.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(edges, 3));
      group.add(new THREE.LineSegments(g, this.edgeMaterial));
    }
    const dummy = new THREE.Object3D();
    trees.forEach((list, i) => {
      if (!list.length) return;
      const mesh = new THREE.InstancedMesh(this.treeGeometries[i], this.treeMaterial, list.length);
      list.forEach((f, n) => {
        const height = Math.max(4, Number.parseFloat(f.tags.height) || 7);
        const radius = Math.min(
          7,
          Math.max(1.8, Number.parseFloat(f.tags.diameter_crown) / 2 || height * 0.32 + (hash(f.id) % 10) / 10),
        );
        dummy.position.set(f.points[0], f.base + height - radius * (i === 3 ? 0.95 : 0.7), f.points[1]);
        const spread=railTreeCrown(this.world,f,height,radius,i);
        dummy.scale.set(spread, radius, spread);
        dummy.rotation.set(0, ((hash(f.id) % 4) * Math.PI) / 2, 0);
        dummy.updateMatrix();
        mesh.setMatrixAt(n, dummy.matrix);
      });
      mesh.castShadow = true;
      mesh.computeBoundingSphere();
      group.add(mesh);
    });
    this.scene.add(group);
    const chunk = { key, group, texture, lastUsed: this.frame };
    this.chunks.set(key, chunk);
    return chunk;
  }
  disposeChunk(chunk) {
    this.scene.remove(chunk.group);
    chunk.group.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
      else if (o.geometry && !this.treeGeometries.includes(o.geometry)) o.geometry.dispose();
      if (o.material && o.material.map === chunk.texture) o.material.dispose();
    });
    chunk.texture.dispose();
    this.chunks.delete(chunk.key);
  }
  updateChunks(x, z, immediate = false) {
    const halfH = this.viewHeight * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) + 40,
      halfW = halfH * this.camera.aspect + 20;
    const x0 = Math.floor((x - halfW) / CHUNK),
      x1 = Math.floor((x + halfW) / CHUNK),
      z0 = Math.floor((z - halfH) / CHUNK),
      z1 = Math.floor((z + halfH) / CHUNK);
    const needed = [];
    for (let i = x0; i <= x1; i++)
      for (let j = z0; j <= z1; j++) {
        const key = `${i},${j}`;
        const c = this.chunks.get(key);
        if (c) {
          c.lastUsed = this.frame;
          c.group.visible = true;
        } else needed.push({ i, j, d: ((i + 0.5) * CHUNK - x) ** 2 + ((j + 0.5) * CHUNK - z) ** 2 });
      }
    needed.sort((a, b) => a.d - b.d);
    // Build the nearest missing chunk now (all of them on a teleport).
    const budget = immediate ? needed.length : Math.min(needed.length, 1);
    for (let n = 0; n < budget; n++) this.buildChunk(needed[n].i, needed[n].j).lastUsed = this.frame;
    for (const c of this.chunks.values()) {
      const [i, j] = c.key.split(",").map(Number);
      c.group.visible = i >= x0 && i <= x1 && j >= z0 && j <= z1;
    }
    if (this.chunks.size > this.quality.chunkLimit+6) {
      const old = [...this.chunks.values()].filter((c) => !c.group.visible).sort((a, b) => a.lastUsed - b.lastUsed);
      while (this.chunks.size > this.quality.chunkLimit && old.length) this.disposeChunk(old.shift());
    }
    return needed.length - budget;
  }
  setTime(hour, vehicle) {
    const t = daylight(hour);
    const l=cityLighting(t);this.night=t.night;
    this.hemi.intensity=l.hemi;
    this.hemi.color.copy(this.nightColour).lerp(this.skyDay,t.day);
    this.sun.intensity=l.sun;
    this.sun.color.copy(this.nightColour).lerp(this.dayColour,t.day);
    this.sun.color.lerp(new THREE.Color(0xffad69), t.twilight*0.28);
    this.sunOffset.set(t.sunX,t.sunY,100);
    this.scene.background.copy(this.skyNight).lerp(this.skyDay,t.day);
    for(const [key,mat] of this.materials)if(key.startsWith("wall-"))mat.emissiveIntensity=l.windows;
    this.materials.get("lampGlass").emissiveIntensity=l.lamps;
    this.lampIntensity=l.street;
    this.headlight.intensity = vehicle && !vehicle.wrecked ? t.night*65 : 0;
    if (vehicle) {
      const [fx,fz]=vehicle.forward;
      this.headlight.position.set(vehicle.x+fx*vehicle.spec.length/2,vehicle.y+0.95,vehicle.z+fz*vehicle.spec.length/2);
      this.headlight.target.position.set(vehicle.x+fx*14,vehicle.y,vehicle.z+fz*14);
    }
  }
  render(target, dt, { driving=false,speed=0,vx=0,vz=0,shake=0,subjectHeight=1.5 } = {}) {
    this.frame++;
    this.cameraState=cameraStep(this.cameraState,target,dt,{driving,speed,vx,vz,aspect:this.camera.aspect});
    const c=this.cameraState;
    this.viewHeight=c.height;
    this.focus.set(c.x,c.y,c.z);
    // Shake is applied only to the rendered camera, not its follow state.
    const sx=Math.sin(this.frame*2.4)*shake*.55,sz=Math.cos(this.frame*1.7)*shake*.55;
    this.camera.position.set(c.x+sx,c.y+c.height,c.z+sz+.01);
    this.camera.lookAt(c.x+sx,c.y,c.z+sz);
    this.occlusionUniforms.exeterSubject.value.set(target[0],target[1]+subjectHeight,target[2]);
    this.occlusionUniforms.exeterCamera.value.copy(this.camera.position);
    const parking=carParkSurfaceAt(this.world,target[0],target[2],target[1])!==null;
    this.occlusionUniforms.exeterRadius.value=parking?(driving?8:6):(driving?4.4:2.5);
    this.sun.position.copy(this.focus).add(this.sunOffset);
    this.sun.target.position.copy(this.focus);
    this.updateChunks(this.focus.x,this.focus.z);
    this.lampScan-=dt;
    if(this.night>.05&&this.lampScan<=0){
      this.lampScan=.4;
      this.nearLamps=this.world.index.query([target[0]-40,target[2]-40,target[0]+40,target[2]+40]).filter(f=>f.kind==="lamp"&&Math.abs((f.base??this.terrain.heightAt(...f.points))-target[1])<2.5).sort((a,b)=>Math.hypot(a.points[0]-target[0],a.points[1]-target[2])-Math.hypot(b.points[0]-target[0],b.points[1]-target[2])).slice(0,3);
    }
    this.streetLights.forEach((light,i)=>{const f=this.nearLamps[i];light.intensity=f&&this.night>.05?this.lampIntensity:0;if(f)light.position.set(f.points[0]+.24,(f.base??this.terrain.heightAt(...f.points))+5.7,f.points[1]);});
    if(this.quality.shadows&&(this.dirty||this.frame%this.quality.shadowEvery===0))this.renderer.shadowMap.needsUpdate=true;
    this.renderer.render(this.scene,this.camera);this.dirty=false;
  }
  snap(target) {
    this.dirty=true;this.cameraState=null;this.viewHeight=cameraHeight(false,0,this.camera.aspect);
    this.focus.set(target[0], target[1], target[2]);
    this.updateChunks(target[0], target[2], true);
  }
}
