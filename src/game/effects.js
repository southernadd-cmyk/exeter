import * as THREE from "three";

// Explosions, splashes and the mission marker.
export class Effects {
  constructor(game) {
    this.game = game;
    this.scene = game.view.scene;
    this.items = [];
    this.shake = 0;
    this.fireGeometry = new THREE.IcosahedronGeometry(1, 1);
    const ring = new THREE.CylinderGeometry(6, 6, 300, 24, 1, true);
    ring.translate(0, 150, 0);
    this.markerMesh = new THREE.Mesh(
      ring,
      new THREE.MeshBasicMaterial({ color: 0xffdd33, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.markerMesh.visible = false;
    this.scene.add(this.markerMesh);
  }
  marker(target, y = null) {
    this.markerMesh.visible = Boolean(target);
    if (target) this.markerMesh.position.set(target[0], y ?? this.game.world.terrain.heightAt(...target), target[1]);
  }
  explosion(x, y, z) {
    this.shake = 1;
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(
        this.fireGeometry,
        new THREE.MeshBasicMaterial({ color: i < 6 ? 0xffd040 : i < 10 ? 0xff6a10 : 0x333333, transparent: true }),
      );
      m.position.set(x, y + 1, z);
      this.scene.add(m);
      const a = Math.random() * Math.PI * 2,
        s = 2 + Math.random() * 6;
      this.items.push({ mesh: m, age: 0, life: 0.9 + Math.random() * 0.8, v: [Math.cos(a) * s, 4 + Math.random() * 6, Math.sin(a) * s], grow: 1.5 + Math.random() * 2 });
    }
    const light = new THREE.PointLight(0xffa040, 600, 60);
    light.position.set(x, y + 4, z);
    this.scene.add(light);
    this.items.push({ mesh: light, age: 0, life: 0.6, light: true });
  }
  splash(x, y, z) {
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(this.fireGeometry, new THREE.MeshBasicMaterial({ color: 0xcfe8f0, transparent: true }));
      m.position.set(x, y + 0.5, z);
      this.scene.add(m);
      const a = Math.random() * Math.PI * 2,
        s = 1 + Math.random() * 3;
      this.items.push({ mesh: m, age: 0, life: 0.8, v: [Math.cos(a) * s, 3 + Math.random() * 3, Math.sin(a) * s], grow: 0.6 });
    }
  }
  update(dt) {
    if (this.markerMesh.visible) this.markerMesh.material.opacity = 0.2 + Math.sin(performance.now() / 200) * 0.08;
    for (const it of this.items) {
      it.age += dt;
      const k = it.age / it.life;
      if (it.light) it.mesh.intensity = 600 * (1 - k);
      else {
        it.mesh.position.x += it.v[0] * dt;
        it.mesh.position.y += it.v[1] * dt;
        it.mesh.position.z += it.v[2] * dt;
        it.v[1] -= 6 * dt;
        it.mesh.scale.setScalar(0.4 + it.grow * k);
        it.mesh.material.opacity = 1 - k;
      }
    }
    for (const it of this.items.filter((i) => i.age >= i.life)) {
      this.scene.remove(it.mesh);
      it.mesh.material?.dispose();
    }
    this.items = this.items.filter((i) => i.age < i.life);
  }
}
