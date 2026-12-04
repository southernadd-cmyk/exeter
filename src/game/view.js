import * as THREE from "three";
import { textureFrom, roofTexture, facadeTextures, canopyGeometry, cathedralTexture, pattern, canvas } from "../art.js";
import { hash, inBounds } from "../geo.js";
import { landmarkParts, cathedralGeometries } from "../landmarks.js";
import { propGeometries } from "../details.js";
import { buildingGeometries } from "../buildings.js";
import { groundTile } from "./ground.js";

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
    this.world = world;
    this.terrain = world.terrain;
    this.element = canvasElement;
    this.renderer = new THREE.WebGLRenderer({ canvas: canvasElement, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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
    this.landmarkParts = landmarkParts(landmarkData);
    this.materials = new Map();
    for (const kind of ["slate", "red", "flat", "lead"])
      for (let v = 0; v < 3; v++)
        this.materials.set(
          `${kind}${v}`,
          new THREE.MeshLambertMaterial({ map: roofTexture(kind, v), color: 0xe6e4da }),
        );
    for (const kind of ["brick", "stone", "pale"]) {
      const t = facadeTextures(kind);
      this.materials.set(`wall-${kind}`, new THREE.MeshLambertMaterial({ map: t.map }));
    }
    this.materials.set(
      "canopy",
      new THREE.MeshLambertMaterial({ color: 0x9aa0a0, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.materials.set("chimney", new THREE.MeshLambertMaterial({ color: 0x887466 }));
    this.materials.set("equipment", new THREE.MeshLambertMaterial({ color: 0x8d9996 }));
    this.materials.set("lampGlass", new THREE.MeshLambertMaterial({ color: 0xfff0b0, emissive: 0x806020 }));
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
    this.treeMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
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
    this.viewHeight = 70;
    this.focus = new THREE.Vector3();
    this.buildBridges();
    this.resize();
  }
  resize() {
    const w = this.element.clientWidth,
      h = this.element.clientHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
  // Raised decks for mapped road and rail bridges (the DTM removes them).
  buildBridges() {
    const deck = [],
      sides = [],
      deckUv = [];
    const quad = (out, a, b, c, d) => out.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (const f of this.world.bridges) {
      const half = f.kind === "rail" ? 2.4 : f.width / 2 + (f.tags.highway?.match(/foot|path|cycle|steps/) ? 0.3 : 1.6);
      const thick = 1.1;
      const P = f.points,
        H = f.heights;
      for (let i = 1; i < P.length; i++) {
        const [ax, az] = P[i - 1],
          [bx, bz] = P[i],
          dx = bx - ax,
          dz = bz - az,
          l = Math.hypot(dx, dz) || 1,
          nx = (dz / l) * half,
          nz = (-dx / l) * half,
          ha = H[i - 1] + 0.12,
          hb = H[i] + 0.12;
        const al = [ax + nx, ha, az + nz],
          ar = [ax - nx, ha, az - nz],
          bl = [bx + nx, hb, bz + nz],
          br = [bx - nx, hb, bz - nz];
        quad(deck, ar, br, bl, al);
        deckUv.push(0, 0, l / 4, 0, l / 4, 1, 0, 0, l / 4, 1, 0, 1);
        const down = (p) => [p[0], p[1] - thick, p[2]],
          up = (p) => [p[0], p[1] + 1.0, p[2]];
        quad(sides, down(al), down(bl), bl, al);
        quad(sides, ar, br, down(br), down(ar));
        quad(sides, al, bl, up(bl), up(al));
        quad(sides, up(ar), up(br), br, ar);
        quad(sides, down(ar), down(br), down(bl), down(al));
        // Piers every ~18 m.
        if (i % 2 === 0) {
          const g = this.terrain.heightAt(ax, az);
          if (ha - g > 2.5) {
            const pw = 0.9;
            for (const [px, pz] of [
              [ax + nx * 0.6, az + nz * 0.6],
              [ax - nx * 0.6, az - nz * 0.6],
            ]) {
              const top = ha - thick,
                bot = g - 1;
              const c = [
                [px - pw, pz - pw],
                [px + pw, pz - pw],
                [px + pw, pz + pw],
                [px - pw, pz + pw],
              ];
              for (let k = 0; k < 4; k++) {
                const p = c[k],
                  q = c[(k + 1) % 4];
                quad(sides, [p[0], bot, p[1]], [q[0], bot, q[1]], [q[0], top, q[1]], [p[0], top, p[1]]);
              }
            }
          }
        }
      }
    }
    const tex = canvas(64);
    const ctx = tex.getContext("2d");
    ctx.fillStyle = pattern(ctx, "asphalt");
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = "#d8d4c088";
    ctx.fillRect(0, 31, 64, 2);
    const map = textureFrom(tex, true);
    const g1 = new THREE.BufferGeometry();
    g1.setAttribute("position", new THREE.Float32BufferAttribute(deck, 3));
    g1.setAttribute("uv", new THREE.Float32BufferAttribute(deckUv, 2));
    g1.computeVertexNormals();
    const g2 = new THREE.BufferGeometry();
    g2.setAttribute("position", new THREE.Float32BufferAttribute(sides, 3));
    g2.computeVertexNormals();
    const m1 = new THREE.Mesh(g1, new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide }));
    const m2 = new THREE.Mesh(g2, new THREE.MeshLambertMaterial({ color: 0x8b857a, side: THREE.DoubleSide }));
    m1.receiveShadow = m2.receiveShadow = m2.castShadow = true;
    this.scene.add(m1, m2);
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
    texture.anisotropy = 4;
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
        const pole = new THREE.CylinderGeometry(0.07, 0.11, 5.9, 5).toNonIndexed();
        pole.translate(f.points[0], 2.95, f.points[1]);
        appendGeometry(batches, "iron", pole, base);
        pole.dispose();
        continue;
      }
      if (f.kind !== "building") continue;
      const parts = this.landmarkParts.get(f.osmId);
      const list = parts?.length ? cathedralGeometries(f, parts) : null;
      if (list) {
        for (const { material, geometry } of list) {
          appendGeometry(batches, material, geometry, base);
          geometry.dispose();
        }
        continue;
      }
      const b = buildingGeometries(f);
      // Canopies (platform roofs, petrol stations) are a raised roof only.
      const canopy = f.tags.building === "roof";
      for (const { material, geometry } of b.parts) {
        if (canopy && (material.startsWith("wall-") || material === "chimney")) {
          geometry.dispose();
          continue;
        }
        appendGeometry(batches, canopy ? "canopy" : material, geometry, base);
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
        dummy.scale.set(radius, radius, radius);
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
      c.group.visible = i >= x0 - 1 && i <= x1 + 1 && j >= z0 - 1 && j <= z1 + 1;
    }
    if (this.chunks.size > 70) {
      const old = [...this.chunks.values()].filter((c) => !c.group.visible).sort((a, b) => a.lastUsed - b.lastUsed);
      while (this.chunks.size > 60 && old.length) this.disposeChunk(old.shift());
    }
    return needed.length - budget;
  }
  render(target, dt, { height = 70, lead = [0, 0] } = {}) {
    this.frame++;
    const k = 1 - Math.exp(-dt * 2.5);
    this.viewHeight += (height - this.viewHeight) * k;
    const fx = target[0] + lead[0],
      fz = target[2] + lead[1];
    const kf = 1 - Math.exp(-dt * 6);
    this.focus.x += (fx - this.focus.x) * kf;
    this.focus.y += (target[1] - this.focus.y) * kf;
    this.focus.z += (fz - this.focus.z) * kf;
    this.camera.position.set(this.focus.x, this.focus.y + this.viewHeight, this.focus.z + 0.01);
    this.camera.lookAt(this.focus.x, this.focus.y, this.focus.z);
    this.sun.position.copy(this.focus).add(this.sunOffset);
    this.sun.target.position.copy(this.focus);
    this.updateChunks(this.focus.x, this.focus.z);
    this.renderer.render(this.scene, this.camera);
  }
  snap(target) {
    this.focus.set(target[0], target[1], target[2]);
    this.updateChunks(target[0], target[2], true);
  }
}
