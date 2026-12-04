import * as THREE from "three";

const ON = {
  red: new THREE.Color(0xff2a1a),
  amber: new THREE.Color(0xffb000),
  green: new THREE.Color(0x29ff5a),
};
const OFF = new THREE.Color(0x221d18);

// A traffic-light pole beside each signal stop line (on the near-side kerb,
// UK left), with three lamps on top so they read from the overhead camera.
export class SignalView {
  constructor(game) {
    this.game = game;
    const stops = (this.stops = game.junctions.stops.filter((s) => s.kind === "signal"));
    const n = stops.length;
    const pole = new THREE.CylinderGeometry(0.09, 0.11, 3.2, 6);
    pole.translate(0, 1.6, 0);
    const head = new THREE.BoxGeometry(0.56, 0.5, 1.45);
    head.translate(0, 3.25, 0);
    const lamp = new THREE.BoxGeometry(0.42, 0.12, 0.42);
    this.poles = new THREE.InstancedMesh(pole, new THREE.MeshLambertMaterial({ color: 0x2b2f2c }), n);
    this.heads = new THREE.InstancedMesh(head, new THREE.MeshLambertMaterial({ color: 0x1b1d1c }), n);
    this.lamps = new THREE.InstancedMesh(lamp, new THREE.MeshBasicMaterial({ color: 0xffffff }), n * 3);
    this.lamps.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 9), 3);
    const m = new THREE.Object3D(),
      terrain = game.world.terrain;
    stops.forEach((s, i) => {
      // Left of travel: (dz, -dx).
      const off = (s.oneway ? s.width / 2 : s.width / 2) + 0.7;
      const x = s.x + s.dz * off,
        z = s.z - s.dx * off,
        y = terrain.heightAt(x, z),
        heading = Math.atan2(s.dx, -s.dz);
      m.position.set(x, y, z);
      m.rotation.set(0, -heading, 0);
      m.updateMatrix();
      this.poles.setMatrixAt(i, m.matrix);
      this.heads.setMatrixAt(i, m.matrix);
      // Red furthest from the approaching driver, green nearest.
      for (let k = 0; k < 3; k++) {
        m.position.set(x + s.dx * (0.46 - k * 0.46), y + 3.56, z + s.dz * (0.46 - k * 0.46));
        m.updateMatrix();
        this.lamps.setMatrixAt(i * 3 + k, m.matrix);
      }
    });
    for (const mesh of [this.poles, this.heads, this.lamps]) {
      mesh.castShadow = mesh !== this.lamps;
      mesh.computeBoundingSphere();
      mesh.frustumCulled = false;
      game.view.scene.add(mesh);
    }
    this.update();
  }
  update() {
    const j = this.game.junctions;
    this.stops.forEach((s, i) => {
      const light = j.light(s);
      this.lamps.setColorAt(i * 3, light === "red" ? ON.red : OFF);
      this.lamps.setColorAt(i * 3 + 1, light === "amber" ? ON.amber : OFF);
      this.lamps.setColorAt(i * 3 + 2, light === "green" ? ON.green : OFF);
    });
    this.lamps.instanceColor.needsUpdate = true;
  }
}
