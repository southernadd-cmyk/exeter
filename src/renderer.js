import * as THREE from "three";
import {
  groundTile,
  textureFrom,
  roofTexture,
  facadeTextures,
  canopyGeometry,
  cathedralTexture,
} from "./art.js";
import { hash, inBounds } from "./geo.js";
import { FLOOD_DEPTH } from "./flood.js";
import { createBoat, poseBoat } from "./boat.js";
import { FloodWater } from "./water.js";
import { landmarkParts, cathedralGeometries } from "./landmarks.js";
import { propGeometries } from "./details.js";
import { buildingGeometries } from "./buildings.js";
import { Atmosphere } from "./atmosphere.js";

const SIZE = 128;
function appendGeometry(batches, key, g, start, count) {
  if (!batches.has(key)) batches.set(key, { position: [], normal: [], uv: [] });
  const target = batches.get(key);
  for (const name of ["position", "normal", "uv"]) {
    const attr = g.getAttribute(name),
      n = attr.itemSize;
    target[name].push(attr.array.subarray(start * n, (start + count) * n));
  }
}
function combined(attributes) {
  const g = new THREE.BufferGeometry();
  for (const [name, parts] of Object.entries(attributes)) {
    const data = new Float32Array(parts.reduce((sum, p) => sum + p.length, 0));
    let offset = 0;
    for (const p of parts) {
      data.set(p, offset);
      offset += p.length;
    }
    g.setAttribute(
      name,
      new THREE.BufferAttribute(data, name === "uv" ? 2 : 3),
    );
  }
  g.computeBoundingSphere();
  return g;
}

export class CityRenderer {
  constructor(element, world, landmarkData = { features: [] }) {
    this.world = world;
    this.element = element;
    this.renderer = new THREE.WebGLRenderer({
      canvas: element,
      antialias: false,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color("#273a35");
    this.compact =
      window.matchMedia("(pointer: coarse)").matches ||
      element.clientWidth < 700;
    this.reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.atmosphere = new Atmosphere(this.scene, this.renderer, world.bounds, {
      compact: this.compact,
      reducedMotion: this.reducedMotion,
    });
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 1500);
    this.camera.up.set(0, 0, -1);
    this.viewHeight = 150;
    this.viewOffset = 0;
    this.follow = [...world.places[0].position];
    this.chunks = new Map();
    this.frame = 0;
    this.landmarkParts = landmarkParts(landmarkData);
    this.pendingChunks = [];
    this.activeChunks = new Set();
    this.chunkTask = null;
    this.chunkRange = "";
    this.materials = new Map();
    this.textures = [];
    for (const kind of ["slate", "red", "flat", "lead"])
      for (let v = 0; v < 3; v++) {
        const t = roofTexture(kind, v);
        this.textures.push(t);
        this.materials.set(
          `${kind}${v}`,
          new THREE.MeshStandardMaterial({
            map: t,
            color: 0xe0ded2,
            roughness: kind === "lead" ? 0.62 : 0.9,
            metalness: kind === "lead" ? 0.35 : 0,
          }),
        );
      }
    for (const kind of ["brick", "stone", "pale"]) {
      const textures = facadeTextures(kind);
      this.textures.push(textures.map, textures.emissiveMap);
      const material = new THREE.MeshStandardMaterial({
        ...textures,
        roughness: 0.94,
        emissive: 0xffcd96,
        emissiveIntensity: 0,
      });
      material.userData.nightWindows = true;
      this.materials.set(`wall-${kind}`, material);
    }
    this.materials.set(
      "chimney",
      new THREE.MeshStandardMaterial({ color: 0x887466, roughness: 0.92 }),
    );
    this.materials.set(
      "equipment",
      new THREE.MeshStandardMaterial({
        color: 0x8d9996,
        roughness: 0.65,
        metalness: 0.3,
      }),
    );
    const lampGlass = new THREE.MeshStandardMaterial({
      color: 0xd5cfaa,
      emissive: 0xffc577,
      emissiveIntensity: 0,
    });
    lampGlass.userData.lamp = true;
    this.materials.set("lampGlass", lampGlass);
    for (const [name, kind, color] of [
      ["cathedralStone", "stone", 0xc6c2b5],
      ["cathedralMetal", "metal", 0xbabdb4],
    ]) {
      const t = cathedralTexture(kind);
      this.textures.push(t);
      this.materials.set(
        name,
        new THREE.MeshStandardMaterial({
          map: t,
          roughness: kind === "metal" ? 0.62 : 0.92,
          metalness: kind === "metal" ? 0.25 : 0,
          color,
          side: THREE.DoubleSide,
        }),
      );
    }
    this.materials.set(
      "iron",
      new THREE.MeshStandardMaterial({
        color: 0x293c35,
        roughness: 0.65,
        metalness: 0.5,
      }),
    );
    this.materials.set(
      "bronze",
      new THREE.MeshStandardMaterial({
        color: 0x526b57,
        roughness: 0.65,
        metalness: 0.7,
      }),
    );
    this.materials.set(
      "trunk",
      new THREE.MeshStandardMaterial({ color: 0x695b42, roughness: 1 }),
    );
    this.edgeMaterial = new THREE.LineBasicMaterial({
      color: "#364237",
      transparent: true,
      opacity: 0.8,
    });
    this.edgeDayColor = this.edgeMaterial.color.clone();
    this.waterlineMaterial = new THREE.LineBasicMaterial({
      color: 0xaec9c1,
      transparent: true,
      opacity: 0.13,
      depthWrite: false,
    });
    this.treeGeometries = Array.from({ length: 4 }, (_, i) =>
      canopyGeometry(i),
    );
    this.treeMaterials = Array.from({ length: 4 }, () => {
      const material = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 1,
      });
      material.userData.foliage = true;
      return material;
    });
    this.chunkFeatures = new Map();
    for (const f of world.features) {
      if (!["building", "tree", "lamp", "gate", "statue"].includes(f.kind))
        continue;
      const x = (f.bounds[0] + f.bounds[2]) / 2,
        z = (f.bounds[1] + f.bounds[3]) / 2;
      const key = `${Math.floor(x / SIZE)},${Math.floor(z / SIZE)}`;
      if (!this.chunkFeatures.has(key)) this.chunkFeatures.set(key, []);
      this.chunkFeatures.get(key).push(f);
    }
    this.boat = createBoat();
    this.scene.add(this.boat.group);
    this.water = new FloodWater(this.scene, world.bounds, {
      compact: this.compact,
    });
    this.atmosphere.register(this.boat.group);
    this.elapsed = 0;
    this.resize();
  }
  resize() {
    const w = this.element.clientWidth,
      h = this.element.clientHeight;
    this.renderer.setSize(
      Math.max(1, Math.round(w / 2)),
      Math.max(1, Math.round(h / 2)),
      false,
    );
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
  zoom(delta) {
    this.viewHeight = THREE.MathUtils.clamp(this.viewHeight + delta, 80, 260);
  }
  buildChunk(tx, tz) {
    const key = `${tx},${tz}`,
      group = new THREE.Group();
    const groundTexture = textureFrom(groundTile(this.world, tx, tz));
    const groundMaterial = new THREE.MeshBasicMaterial({ map: groundTexture });
    groundMaterial.userData.backdrop = true;
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(SIZE, SIZE),
      groundMaterial,
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set((tx + 0.5) * SIZE, 0, (tz + 0.5) * SIZE);
    group.add(ground);
    const batches = new Map(),
      edges = [],
      waterlines = [],
      trees = [[], [], [], []];
    for (const f of this.chunkFeatures.get(key) || []) {
      if (["gate", "statue"].includes(f.kind)) {
        for (const { geometry, material } of propGeometries(f)) {
          appendGeometry(
            batches,
            material,
            geometry,
            0,
            geometry.getAttribute("position").count,
          );
          geometry.dispose();
        }
        continue;
      }
      if (f.kind === "tree") {
        if (!inBounds(...f.points, this.world.bounds)) continue;
        trees[f.tags.leaf_type === "needleleaved" ? 3 : hash(f.id) % 3].push(f);
        const height = Math.max(5.5, Number.parseFloat(f.tags.height) || 7);
        const trunk = new THREE.CylinderGeometry(
          0.18,
          0.25,
          height,
          5,
        ).toNonIndexed();
        trunk.translate(f.points[0], height / 2, f.points[1]);
        appendGeometry(
          batches,
          "trunk",
          trunk,
          0,
          trunk.getAttribute("position").count,
        );
        trunk.dispose();
        continue;
      }
      if (f.kind === "lamp") {
        const pole = new THREE.CylinderGeometry(
          0.07,
          0.11,
          5.9,
          5,
        ).toNonIndexed();
        pole.translate(f.points[0], 2.95, f.points[1]);
        appendGeometry(
          batches,
          "iron",
          pole,
          0,
          pole.attributes.position.count,
        );
        pole.dispose();
        const head = new THREE.BoxGeometry(0.45, 0.2, 0.3).toNonIndexed();
        head.translate(f.points[0], 5.9, f.points[1]);
        appendGeometry(
          batches,
          "lampGlass",
          head,
          0,
          head.attributes.position.count,
        );
        head.dispose();
        continue;
      }
      if (f.kind !== "building") continue;
      const parts = this.landmarkParts.get(f.osmId);
      if (parts?.length) {
        for (const { material, geometry } of cathedralGeometries(f, parts)) {
          appendGeometry(
            batches,
            material,
            geometry,
            0,
            geometry.getAttribute("position").count,
          );
          geometry.dispose();
        }
        continue;
      }
      const building = buildingGeometries(f);
      for (const { material, geometry } of building.parts) {
        appendGeometry(
          batches,
          material,
          geometry,
          0,
          geometry.getAttribute("position").count,
        );
        geometry.dispose();
      }
      edges.push(...building.edges);
      if (building.style.height > FLOOD_DEPTH + 0.25)
        for (const ring of f.points)
          for (let i = 1; i < ring.length; i++)
            waterlines.push(
              ring[i - 1][0],
              FLOOD_DEPTH + 0.045,
              ring[i - 1][1],
              ring[i][0],
              FLOOD_DEPTH + 0.045,
              ring[i][1],
            );
    }

    for (const [material, attributes] of batches)
      group.add(
        new THREE.Mesh(combined(attributes), this.materials.get(material)),
      );
    if (edges.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(edges, 3));
      group.add(new THREE.LineSegments(g, this.edgeMaterial));
    }
    const dummy = new THREE.Object3D();
    trees.forEach((list, i) => {
      if (!list.length) return;
      const mesh = new THREE.InstancedMesh(
        this.treeGeometries[i],
        this.treeMaterials[i],
        list.length,
      );
      list.forEach((f, n) => {
        const radius = Math.min(
          6,
          Math.max(
            2,
            Number.parseFloat(f.tags.diameter_crown) / 2 ||
              2.8 + (hash(f.id) % 12) / 10,
          ),
        );
        dummy.position.set(
          f.points[0],
          Math.max(5.5, Number.parseFloat(f.tags.height) || 7) -
            radius * (i === 3 ? 0.95 : 0.7),
          f.points[1],
        );
        dummy.scale.set(radius, radius, radius);
        dummy.rotation.set(0, ((hash(f.id) % 4) * Math.PI) / 2, 0);
        dummy.updateMatrix();
        mesh.setMatrixAt(n, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      group.add(mesh);
    });
    if (waterlines.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(waterlines, 3),
      );
      const line = new THREE.LineSegments(g, this.waterlineMaterial);
      line.renderOrder = 3;
      group.add(line);
    }
    this.atmosphere.register(group);
    this.scene.add(group);
    const chunk = {
      key,
      group,
      groundTexture,
      groundMaterial,
      lastUsed: this.frame,
    };
    this.chunks.set(key, chunk);
    return chunk;
  }
  updateChunks(position, immediate = false) {
    const halfH = this.viewHeight * 0.65,
      halfW = halfH * this.camera.aspect;
    const needed = [];
    const range = [
      Math.floor((position[0] - halfW) / SIZE),
      Math.floor((position[0] + halfW) / SIZE),
      Math.floor((position[1] - halfH) / SIZE),
      Math.floor((position[1] + halfH) / SIZE),
    ].join(",");
    if (!immediate && range === this.chunkRange) return;
    this.chunkRange = range;
    for (
      let x = Math.floor((position[0] - halfW) / SIZE);
      x <= Math.floor((position[0] + halfW) / SIZE);
      x++
    )
      for (
        let z = Math.floor((position[1] - halfH) / SIZE);
        z <= Math.floor((position[1] + halfH) / SIZE);
        z++
      ) {
        const key = `${x},${z}`,
          distance =
            ((x + 0.5) * SIZE - position[0]) ** 2 +
            ((z + 0.5) * SIZE - position[1]) ** 2;
        needed.push({ key, x, z, distance });
      }
    needed.sort((a, b) => a.distance - b.distance);
    const active = (this.activeChunks = new Set(needed.map((n) => n.key)));
    for (const chunk of this.chunks.values())
      chunk.group.visible = active.has(chunk.key);
    for (const n of needed) {
      let chunk = this.chunks.get(n.key);
      if (!chunk && immediate) {
        chunk = this.buildChunk(n.x, n.z);
      }
      if (chunk) {
        chunk.group.visible = true;
        chunk.lastUsed = this.frame;
      }
    }
    this.pendingChunks = needed.filter((n) => !this.chunks.has(n.key));
    this.scheduleChunks();
    this.trimChunks();
  }
  scheduleChunks() {
    if (
      this.chunkTask !== null ||
      !this.pendingChunks.length ||
      this.disposed ||
      this.chunkError
    )
      return;
    const work = () => {
      this.chunkTask = null;
      const n = this.pendingChunks.shift();
      if (n && this.activeChunks.has(n.key) && !this.chunks.has(n.key)) {
        try {
          this.buildChunk(n.x, n.z);
        } catch (error) {
          this.chunkError = error;
          this.pendingChunks = [];
          return;
        }
      }
      this.trimChunks();
      this.scheduleChunks();
    };
    this.chunkTask =
      typeof window.requestIdleCallback === "function"
        ? window.requestIdleCallback(work, { timeout: 150 })
        : window.setTimeout(work, 0);
  }
  trimChunks() {
    if (this.chunks.size > 40) {
      const old = [...this.chunks.values()]
        .filter((c) => !this.activeChunks.has(c.key))
        .sort((a, b) => a.lastUsed - b.lastUsed);
      while (this.chunks.size > 40 && old.length)
        this.disposeChunk(old.shift());
    }
  }
  disposeChunk(chunk) {
    this.scene.remove(chunk.group);
    chunk.group.traverse((o) => {
      if (o.geometry && !this.treeGeometries.includes(o.geometry))
        o.geometry.dispose();
      if (o.isInstancedMesh) o.dispose();
    });
    chunk.groundTexture.dispose();
    chunk.groundMaterial.dispose();
    this.chunks.delete(chunk.key);
  }
  teleport(position) {
    this.follow = [...position];
    this.water.reset();
    this.updateChunks(position, true);
  }
  render(position, angle, state, dt, animate = true) {
    if (this.chunkError) throw this.chunkError;
    this.frame++;
    const t = 1 - Math.exp(-dt * 8);
    this.follow[0] += (position[0] - this.follow[0]) * t;
    this.follow[1] += (position[1] - this.follow[1]) * t;
    const distance =
      this.viewHeight / (2 * Math.tan(THREE.MathUtils.degToRad(17)));
    this.camera.position.set(
      this.follow[0],
      distance + FLOOD_DEPTH,
      this.follow[1] + this.viewHeight * this.viewOffset,
    );
    this.camera.lookAt(
      this.follow[0],
      FLOOD_DEPTH,
      this.follow[1] + this.viewHeight * this.viewOffset,
    );
    if (animate) this.elapsed += dt;
    const weather = this.atmosphere.update(
      animate ? dt : 0,
      position,
      angle,
      this.viewHeight,
      this.camera.aspect,
    );
    this.edgeMaterial.color
      .copy(this.edgeDayColor)
      .multiplyScalar(0.25 + 0.75 * weather.daylight);
    this.waterlineMaterial.opacity =
      (0.06 + weather.wind * 0.09) * (0.35 + 0.65 * weather.daylight);
    this.water.setAtmosphere(
      weather,
      this.atmosphere.direction,
      this.atmosphere.sun.color,
      this.atmosphere.sky,
      position,
    );
    poseBoat(
      this.boat,
      position,
      angle,
      state.phase,
      state.effort,
      state.speed,
      this.elapsed,
      this.reducedMotion,
    );
    this.water.update(
      animate && !this.reducedMotion ? dt : 0,
      position,
      state.speed > 0.1
        ? Math.atan2(state.velocity[0], -state.velocity[1])
        : angle,
      state.speed,
      animate && !this.reducedMotion,
    );
    this.updateChunks(this.follow);
    this.renderer.render(this.scene, this.camera);
  }
  dispose() {
    this.disposed = true;
    if (this.chunkTask !== null) {
      if (typeof window.cancelIdleCallback === "function")
        window.cancelIdleCallback(this.chunkTask);
      else window.clearTimeout(this.chunkTask);
    }
    for (const chunk of [...this.chunks.values()]) this.disposeChunk(chunk);
    for (const mat of this.materials.values()) mat.dispose();
    for (const mat of this.treeMaterials) mat.dispose();
    this.edgeMaterial.dispose();
    for (const g of this.treeGeometries) g.dispose();
    this.waterlineMaterial.dispose();
    this.atmosphere.dispose();
    this.boat.dispose();
    this.water.dispose();
    for (const t of this.textures) t.dispose();
    this.renderer.dispose();
  }
}
