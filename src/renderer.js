import * as THREE from "three";
import {
  groundTile,
  textureFrom,
  roofTexture,
  wallTexture,
  treeTexture,
  playerAtlas,
  cathedralTexture,
} from "./art.js";
import { hash, inBounds } from "./geo.js";
import { PLAYER, PlayerAnimation } from "./motion.js";
import { landmarkParts, cathedralGeometries } from "./landmarks.js";
import { propGeometries } from "./details.js";

const SIZE = 128;
function polygonShape(rings) {
  const shape = new THREE.Shape(
    rings[0].map(([x, z]) => new THREE.Vector2(x, -z)),
  );
  for (const ring of rings.slice(1))
    shape.holes.push(
      new THREE.Path(ring.map(([x, z]) => new THREE.Vector2(x, -z))),
    );
  return shape;
}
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
    this.scene.add(new THREE.AmbientLight(0xffffff, 2.1));
    const sun = new THREE.DirectionalLight(0xfff1cf, 1.3);
    sun.position.set(-120, 180, -160);
    this.scene.add(sun);
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 1500);
    this.camera.up.set(0, 0, -1);
    this.viewHeight = 150;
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
          new THREE.MeshLambertMaterial({ map: t, color: 0xbab8a8 }),
        );
      }
    const walls = wallTexture();
    this.textures.push(walls);
    this.materials.set(
      "wall",
      new THREE.MeshLambertMaterial({ map: walls, color: 0xb0a58d }),
    );
    for (const [name, kind, color] of [
      ["cathedralStone", "stone", 0xc6c2b5],
      ["cathedralMetal", "metal", 0xbabdb4],
    ]) {
      const t = cathedralTexture(kind);
      this.textures.push(t);
      this.materials.set(
        name,
        new THREE.MeshLambertMaterial({
          map: t,
          color,
          side: THREE.DoubleSide,
        }),
      );
    }
    this.materials.set(
      "iron",
      new THREE.MeshLambertMaterial({ color: 0x293c35 }),
    );
    this.materials.set(
      "bronze",
      new THREE.MeshLambertMaterial({ color: 0x526b57 }),
    );
    this.edgeMaterial = new THREE.LineBasicMaterial({
      color: "#364237",
      transparent: true,
      opacity: 0.8,
    });
    this.treeGeometry = new THREE.PlaneGeometry(1, 1);
    this.treeGeometry.rotateX(-Math.PI / 2);
    this.treeMaterials = Array.from({ length: 3 }, (_, i) => {
      const t = treeTexture(i);
      this.textures.push(t);
      return new THREE.MeshBasicMaterial({
        map: t,
        alphaTest: 0.4,
        side: THREE.DoubleSide,
      });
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
    this.atlas = playerAtlas();
    this.textures.push(this.atlas);
    this.player = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.atlas,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.player.scale.set(4, 5, 1);
    this.playerAnimation = new PlayerAnimation();
    this.lastPlayerPosition = [...world.places[0].position];
    this.player.renderOrder = 100;
    this.scene.add(this.player);
    const shadowCanvas = document.createElement("canvas");
    shadowCanvas.width = 32;
    shadowCanvas.height = 32;
    const ctx = shadowCanvas.getContext("2d");
    ctx.fillStyle = "#101c24aa";
    ctx.beginPath();
    ctx.ellipse(16, 16, 10, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    const shadowTexture = textureFrom(shadowCanvas);
    this.textures.push(shadowTexture);
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(3, 3),
      new THREE.MeshBasicMaterial({
        map: shadowTexture,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.12;
    this.scene.add(this.shadow);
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
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(SIZE, SIZE),
      groundMaterial,
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set((tx + 0.5) * SIZE, 0, (tz + 0.5) * SIZE);
    group.add(ground);
    const batches = new Map(),
      edges = [],
      trees = [[], [], []];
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
        trees[hash(f.id) % 3].push(f);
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
      const seed = hash(f.id),
        t = f.tags;
      const cathedral = t.building === "cathedral";
      const height = Math.min(
        48,
        Math.max(
          3,
          Number.parseFloat(t.height) ||
            Number.parseFloat(t["building:levels"]) * 3 + 1 ||
            (cathedral
              ? 23
              : ["garage", "garages", "shed"].includes(t.building)
                ? 3.2
                : 7.5 + (seed % 5)),
        ),
      );
      const roof =
        t["roof:material"] === "copper" || cathedral
          ? "lead"
          : /red|brown|terracotta/i.test(t["roof:colour"] || "")
            ? "red"
            : t["roof:shape"] === "flat" ||
                (!t["roof:shape"] && t.building === "college") ||
                ["retail", "commercial", "industrial", "supermarket"].includes(
                  t.building,
                )
              ? "flat"
              : seed % 5 === 0
                ? "red"
                : "slate";
      const g = new THREE.ExtrudeGeometry(polygonShape(f.points), {
        depth: height,
        bevelEnabled: false,
        curveSegments: 1,
      });
      let dx = 1,
        dz = 0,
        longest = 0;
      const ring = f.points[0];
      for (let i = 1; i < ring.length; i++) {
        const x = ring[i][0] - ring[i - 1][0],
          z = ring[i][1] - ring[i - 1][1],
          length = Math.hypot(x, z);
        if (length > longest) {
          longest = length;
          dx = x / length;
          dz = z / length;
        }
      }
      const uvPoints = ring.map(([x, z]) => [
        x * dx + z * dz,
        -x * dz + z * dx,
      ]);
      const u0 = Math.min(...uvPoints.map((p) => p[0])),
        u1 = Math.max(...uvPoints.map((p) => p[0]));
      const v0 = Math.min(...uvPoints.map((p) => p[1])),
        v1 = Math.max(...uvPoints.map((p) => p[1]));
      const pos = g.getAttribute("position"),
        uv = g.getAttribute("uv");
      for (const part of g.groups)
        if (part.materialIndex === 0)
          for (let i = part.start; i < part.start + part.count; i++) {
            const x = pos.getX(i),
              z = -pos.getY(i);
            uv.setXY(
              i,
              (x * dx + z * dz - u0) / (u1 - u0 || 1),
              (-x * dz + z * dx - v0) / (v1 - v0 || 1),
            );
          }
      g.rotateX(-Math.PI / 2);
      for (const part of g.groups)
        appendGeometry(
          batches,
          part.materialIndex === 0 ? `${roof}${seed % 3}` : "wall",
          g,
          part.start,
          part.count,
        );
      for (const boundary of f.points)
        for (let i = 1; i < boundary.length; i++)
          edges.push(
            boundary[i - 1][0],
            height + 0.025,
            boundary[i - 1][1],
            boundary[i][0],
            height + 0.025,
            boundary[i][1],
          );
      g.dispose();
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
        this.treeGeometry,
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
        dummy.position.set(f.points[0], 4.2, f.points[1]);
        dummy.scale.set(radius * 2.3, 1, radius * 2.3);
        dummy.rotation.set(0, ((hash(f.id) % 4) * Math.PI) / 2, 0);
        dummy.updateMatrix();
        mesh.setMatrixAt(n, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      group.add(mesh);
    });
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
      if (o.geometry && o.geometry !== this.treeGeometry) o.geometry.dispose();
      if (o.isInstancedMesh) o.dispose();
    });
    chunk.groundTexture.dispose();
    chunk.groundMaterial.dispose();
    this.chunks.delete(chunk.key);
  }
  teleport(position) {
    this.follow = [...position];
    this.lastPlayerPosition = [...position];
    this.playerAnimation.reset();
    this.updateChunks(position, true);
  }
  render(position, angle, running, dt, animate = true) {
    if (this.chunkError) throw this.chunkError;
    this.frame++;
    const t = 1 - Math.exp(-dt * 8);
    this.follow[0] += (position[0] - this.follow[0]) * t;
    this.follow[1] += (position[1] - this.follow[1]) * t;
    const distance =
      this.viewHeight / (2 * Math.tan(THREE.MathUtils.degToRad(17)));
    this.camera.position.set(this.follow[0], distance, this.follow[1]);
    this.camera.lookAt(this.follow[0], 0, this.follow[1]);
    this.player.position.set(position[0], 1.6, position[1]);
    const travelled = Math.hypot(
      position[0] - this.lastPlayerPosition[0],
      position[1] - this.lastPlayerPosition[1],
    );
    const pose = this.playerAnimation.update(
      angle,
      animate ? travelled : 0,
      animate ? dt : 0,
      running,
    );
    this.atlas.offset.set(
      pose.frame / PLAYER.columns,
      (PLAYER.directions - 1 - pose.direction) / PLAYER.directions,
    );
    this.lastPlayerPosition = [...position];
    this.shadow.position.set(position[0] + 0.25, 0.12, position[1] + 0.35);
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
    this.treeGeometry.dispose();
    this.shadow.geometry.dispose();
    this.shadow.material.dispose();
    this.player.material.dispose();
    for (const t of this.textures) t.dispose();
    this.renderer.dispose();
  }
}
