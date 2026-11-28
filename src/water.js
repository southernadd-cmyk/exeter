import * as THREE from "three";
import { FLOOD_DEPTH } from "./flood.js";

export class FloodWater {
  constructor(scene, bounds) {
    this.scene = scene;
    this.time = 0;
    this.trails = [];
    this.lastTrail = 0;
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uDeep: { value: new THREE.Color("#315d68") },
        uLight: { value: new THREE.Color("#72999a") },
      },
      vertexShader: `varying vec2 vWorld;void main(){vec4 p=modelMatrix*vec4(position,1.0);vWorld=p.xz;gl_Position=projectionMatrix*viewMatrix*p;}`,
      fragmentShader: `
        uniform float uTime;uniform vec3 uDeep;uniform vec3 uLight;varying vec2 vWorld;
        void main(){
          vec2 p=vWorld;
          float a=sin(dot(p,vec2(.34,.12))+sin(p.y*.15+uTime*.2)*.6-uTime*.95);
          float b=sin(dot(p,vec2(-.19,.46))+uTime*.7);
          float broad=sin(dot(p,vec2(.024,-.017))+uTime*.12);
          float wave=.5+.25*(a+b);
          float glint=smoothstep(.97,1.0,a)*smoothstep(-.15,.6,sin(p.x*.18-p.y*.23))*.045;
          vec3 color=mix(uDeep,uLight,.22+wave*.055+broad*.04)+vec3(glint);
          gl_FragColor=vec4(color,.87);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(
        bounds[2] - bounds[0] + 512,
        bounds[3] - bounds[1] + 512,
      ),
      this.material,
    );
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.set(
      (bounds[0] + bounds[2]) / 2,
      FLOOD_DEPTH,
      (bounds[1] + bounds[3]) / 2,
    );
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);
    this.positions = new Float32Array(48 * 4 * 3);
    this.colors = new Float32Array(this.positions.length);
    this.wakeGeometry = new THREE.BufferGeometry();
    this.wakeGeometry.setAttribute(
      "position",
      new THREE.BufferAttribute(this.positions, 3).setUsage(
        THREE.DynamicDrawUsage,
      ),
    );
    this.wakeGeometry.setAttribute(
      "color",
      new THREE.BufferAttribute(this.colors, 3).setUsage(
        THREE.DynamicDrawUsage,
      ),
    );
    this.wakeGeometry.setDrawRange(0, 0);
    this.wakeMaterial = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    });
    this.wake = new THREE.LineSegments(this.wakeGeometry, this.wakeMaterial);
    this.wake.renderOrder = 3;
    this.wake.frustumCulled = false;
    scene.add(this.wake);
    this.deep = new THREE.Color("#46747a");
    this.foam = new THREE.Color("#c7ded0");
  }
  reset() {
    this.trails = [];
    this.wakeGeometry.setDrawRange(0, 0);
  }
  update(dt, position, heading, speed, moving) {
    this.time += dt;
    this.material.uniforms.uTime.value = this.time;
    this.trails = this.trails.filter((t) => this.time - t.time < 2.6);
    if (moving && speed > 0.3 && this.time - this.lastTrail > 0.09) {
      this.lastTrail = this.time;
      this.trails.push({
        x: position[0] - Math.sin(heading) * 1.5,
        z: position[1] + Math.cos(heading) * 1.5,
        heading,
        time: this.time,
        speed,
      });
      if (this.trails.length > 48) this.trails.shift();
    }
    let n = 0;
    for (const trail of this.trails) {
      const age = this.time - trail.time,
        r = 0.7 + age * 0.6,
        forward = [Math.sin(trail.heading), -Math.cos(trail.heading)],
        right = [Math.cos(trail.heading), Math.sin(trail.heading)],
        color = this.foam.clone().lerp(this.deep, age / 2.6);
      for (const side of [-1, 1])
        for (const end of [0, 1]) {
          this.positions[n] =
            trail.x +
            right[0] * side * (r + end * 0.3) -
            forward[0] * end * 0.35;
          this.positions[n + 1] = FLOOD_DEPTH + 0.055;
          this.positions[n + 2] =
            trail.z +
            right[1] * side * (r + end * 0.3) -
            forward[1] * end * 0.35;
          this.colors[n] = color.r;
          this.colors[n + 1] = color.g;
          this.colors[n + 2] = color.b;
          n += 3;
        }
    }
    this.wakeGeometry.setDrawRange(0, n / 3);
    this.wakeGeometry.attributes.position.needsUpdate = true;
    this.wakeGeometry.attributes.color.needsUpdate = true;
  }
  dispose() {
    this.scene.remove(this.mesh, this.wake);
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.wakeGeometry.dispose();
    this.wakeMaterial.dispose();
  }
}
