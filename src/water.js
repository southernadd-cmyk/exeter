import * as THREE from "three";
import { Reflector } from "three/addons/objects/Reflector.js";
import { FLOOD_DEPTH } from "./flood.js";
import { CLOUD_GLSL } from "./atmosphere.js";

export class FloodWater {
  constructor(scene, bounds, { compact = false } = {}) {
    this.scene = scene;
    this.time = 0;
    this.trails = [];
    this.lastTrail = 0;
    const shader = {
      uniforms: {
        uTime: { value: 0 },
        uDeep: { value: new THREE.Color("#315d68") },
        uLight: { value: new THREE.Color("#72999a") },
        tDiffuse: { value: null },
        textureMatrix: { value: new THREE.Matrix4() },
        color: { value: new THREE.Color("#577681") },
        uDay: { value: 1 },
        uNight: { value: 0 },
        uCover: { value: 0.6 },
        uRain: { value: 0 },
        uWind: { value: 0.4 },
        uSunDirection: { value: new THREE.Vector3(0, 1, 0) },
        uSunColor: { value: new THREE.Color("#fff0d5") },
        uSky: { value: new THREE.Color("#a4bec5") },
        uBoat: { value: new THREE.Vector2() },
      },
      vertexShader: `uniform mat4 textureMatrix;varying vec4 vReflection;varying vec3 vWorld;void main(){vec4 p=modelMatrix*vec4(position,1.0);vWorld=p.xyz;vReflection=textureMatrix*vec4(position,1.0);gl_Position=projectionMatrix*viewMatrix*p;}`,
      fragmentShader: `
        uniform float uTime,uDay,uNight,uCover,uRain,uWind;uniform vec3 uDeep,uLight,uSunDirection,uSunColor,uSky;uniform vec2 uBoat;uniform sampler2D tDiffuse;varying vec3 vWorld;varying vec4 vReflection;
        ${CLOUD_GLSL}
        void main(){
          vec2 p=vWorld.xz;
          float a=dot(p,vec2(.72,.23))-uTime*(.8+uWind);
          float b=dot(p,vec2(-.39,.84))+uTime*.72;
          float amplitude=.04+uWind*.07;
          vec3 normal=normalize(vec3(-(cos(a)*.72-cos(b)*.39)*amplitude,1.0,-(cos(a)*.23+cos(b)*.84)*amplitude));
          vec3 view=normalize(cameraPosition-vWorld);
          float fresnel=.06+pow(1.0-max(dot(view,normal),0.0),3.0);
          vec4 reflected=vReflection;reflected.xy+=normal.xz*.012*reflected.w;
          vec3 reflection=texture2DProj(tDiffuse,reflected).rgb;
          float broad=sin(dot(p,vec2(.025,-.018))+uTime*.13);
          vec3 color=mix(uDeep,uLight,.16+broad*.025)*(.23+.77*uDay)*(1.0-uCover*.16);
          color=mix(color,reflection,.12+fresnel*.35);
          color*=1.0-wxCloud(p,uTime,uCover,uWind)*.18*uDay;
          float shine=pow(max(dot(reflect(-uSunDirection,normal),view),0.0),55.0);
          color+=uSunColor*shine*(.15*uDay+.025*uNight);
          vec2 cell=floor(p/3.2),local=fract(p/3.2)*3.2-vec2(1.6)+(vec2(wxHash(cell),wxHash(cell+7.0))-.5)*.8;
          float age=fract(uTime*1.25+wxHash(cell+19.0)*7.0);
          float ring=(1.0-smoothstep(.025,.075,abs(length(local)-age*.68)))*(1.0-age)*step(1.0-uRain*.85,wxHash(cell+4.0));
          color+=vec3(ring*(.055*uDay+.018));
          color+=vec3(.55,.28,.095)*exp(-dot(p-uBoat,p-uBoat)/14.0)*uNight*.4;
          color=mix(color,uSky,(.015+uRain*.04));
          gl_FragColor=vec4(color,.9);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    };
    this.mesh = new Reflector(
      new THREE.PlaneGeometry(
        bounds[2] - bounds[0] + 512,
        bounds[3] - bounds[1] + 512,
      ),
      {
        textureWidth: compact ? 128 : 256,
        textureHeight: compact ? 128 : 256,
        multisample: 0,
        clipBias: 0.003,
        shader,
      },
    );
    this.material = this.mesh.material;
    this.material.transparent = true;
    this.material.depthWrite = false;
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
  setAtmosphere(state, direction, sunColor, sky, position) {
    const u = this.material.uniforms;
    for (const [key, value] of Object.entries({
      uDay: state.daylight,
      uNight: state.night,
      uCover: state.cloud,
      uRain: state.rain,
      uWind: state.wind,
    }))
      u[key].value = value;
    u.uSunDirection.value.copy(direction);
    u.uSunColor.value.copy(sunColor);
    u.uSky.value.copy(sky);
    u.uBoat.value.set(...position);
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
    this.mesh.dispose();
    this.wakeGeometry.dispose();
    this.wakeMaterial.dispose();
  }
}
