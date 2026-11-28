import * as THREE from "three";
import { Climate } from "./climate.js";
import { FLOOD_DEPTH } from "./flood.js";

export const CLOUD_GLSL = `
float wxHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float wxNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(wxHash(i),wxHash(i+vec2(1,0)),f.x),mix(wxHash(i+vec2(0,1)),wxHash(i+vec2(1,1)),f.x),f.y);}
float wxCloud(vec2 point,float time,float cover,float wind){vec2 p=point*.009+vec2(time*.004,-time*.003)*(.4+wind);float n=.57*wxNoise(p)+.28*wxNoise(p*2.03)+.15*wxNoise(p*4.11);return smoothstep(.62-cover*.34,.8-cover*.34,n);}
`;

export class Atmosphere {
  constructor(
    scene,
    renderer,
    bounds,
    { compact = false, reducedMotion = false } = {},
  ) {
    this.scene = scene;
    this.renderer = renderer;
    this.reducedMotion = reducedMotion;
    this.climate = new Climate();
    this.materials = new Set();
    this.state = this.climate.state;
    this.uniforms = {
      uWxTime: { value: 0 },
      uWxCloud: { value: 0.64 },
      uWxWind: { value: 0.42 },
      uWxDay: { value: 1 },
      uWxRain: { value: 0 },
    };
    this.hemisphere = new THREE.HemisphereLight(0xc5d8e8, 0x525a4a, 1.3);
    this.sun = new THREE.DirectionalLight(0xffedcc, 3.7);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(compact ? 512 : 1024, compact ? 512 : 1024);
    Object.assign(this.sun.shadow.camera, {
      left: -200,
      right: 200,
      top: 200,
      bottom: -200,
      near: 1,
      far: 650,
    });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.shadow.bias = -0.00025;
    this.sun.shadow.normalBias = 0.16;
    this.lantern = new THREE.PointLight(0xffc078, 0, 19, 2);
    scene.add(this.hemisphere, this.sun, this.sun.target, this.lantern);
    scene.fog = new THREE.FogExp2(0x8ba6ab, 0.0004);
    this.shadowMaterial = new THREE.ShadowMaterial({
      color: 0x162a38,
      opacity: 0.24,
    });
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(
        bounds[2] - bounds[0] + 512,
        bounds[3] - bounds[1] + 512,
      ),
      this.shadowMaterial,
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.set(
      (bounds[0] + bounds[2]) / 2,
      FLOOD_DEPTH + 0.018,
      (bounds[1] + bounds[3]) / 2,
    );
    this.shadow.receiveShadow = true;
    this.shadow.renderOrder = 4;
    scene.add(this.shadow);
    this.cloudMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        ...this.uniforms,
        uSky: { value: new THREE.Color("#d2d9d6") },
      },
      vertexShader:
        "varying vec2 vWx;void main(){vec4 p=modelMatrix*vec4(position,1.0);vWx=p.xz;gl_Position=projectionMatrix*viewMatrix*p;}",
      fragmentShader: `
        uniform float uWxTime,uWxCloud,uWxWind;
        uniform vec3 uSky;
        varying vec2 vWx;
        ${CLOUD_GLSL}
        void main(){
          float cloud=wxCloud(vWx,uWxTime,uWxCloud,uWxWind);
          gl_FragColor=vec4(uSky,cloud*(.035+.105*uWxCloud));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.clouds = new THREE.Mesh(
      new THREE.PlaneGeometry(
        bounds[2] - bounds[0] + 1024,
        bounds[3] - bounds[1] + 1024,
      ),
      this.cloudMaterial,
    );
    this.clouds.rotation.x = -Math.PI / 2;
    this.clouds.position.set(
      this.shadow.position.x,
      76,
      this.shadow.position.z,
    );
    this.clouds.renderOrder = 6;
    scene.add(this.clouds);
    this.rainCount = compact ? 160 : 320;
    this.rainPositions = new Float32Array(this.rainCount * 6);
    this.drops = [];
    for (let i = 0; i < this.rainCount; i++)
      this.drops.push({
        x: ((i * 0.61803398875) % 1) - 0.5,
        z: ((i * 0.754877666) % 1) - 0.5,
        phase: (i * 0.569840296) % 1,
      });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(this.rainPositions, 3).setUsage(
        THREE.DynamicDrawUsage,
      ),
    );
    this.rainMaterial = new THREE.LineBasicMaterial({
      color: 0xc3d8df,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.rain = new THREE.LineSegments(geometry, this.rainMaterial);
    this.rain.frustumCulled = false;
    this.rain.renderOrder = 7;
    scene.add(this.rain);
    this.daySky = new THREE.Color("#b5cbd0");
    this.nightSky = new THREE.Color("#182a43");
    this.goldSky = new THREE.Color("#bda18b");
    this.sky = new THREE.Color();
    this.dayLight = new THREE.Color("#fff0d5");
    this.goldLight = new THREE.Color("#ffc085");
    this.moonLight = new THREE.Color("#a7c1e8");
    this.nightHemi = new THREE.Color("#90a8ce");
    this.dayHemi = new THREE.Color("#ccdfeb");
    this.direction = new THREE.Vector3();
  }
  register(object) {
    object.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = !o.material?.userData.backdrop;
      o.receiveShadow = true;
      for (const m of Array.isArray(o.material) ? o.material : [o.material])
        this.registerMaterial(m);
    });
  }
  registerMaterial(material) {
    if (
      !material ||
      material.isShaderMaterial ||
      material.isShadowMaterial ||
      this.materials.has(material)
    )
      return;
    this.materials.add(material);
    material.addEventListener("dispose", () => this.materials.delete(material));
    material.userData.dryRoughness = material.roughness;
    const foliage = Boolean(material.userData.foliage),
      backdrop = Boolean(material.userData.backdrop);
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader =
        "varying vec3 vClimateWorld;uniform float uWxTime,uWxWind;\n" +
        shader.vertexShader;
      if (foliage)
        shader.vertexShader = shader.vertexShader.replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>\ntransformed.x+=sin(uWxTime*.65+position.z*2.0)*.035*uWxWind*(position.y+.8);`,
        );
      shader.vertexShader = shader.vertexShader.replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
        vec4 climatePosition=vec4(transformed,1.0);
        #ifdef USE_INSTANCING
        climatePosition=instanceMatrix*climatePosition;
        #endif
        vClimateWorld=(modelMatrix*climatePosition).xyz;`,
      );
      shader.fragmentShader =
        `varying vec3 vClimateWorld;uniform float uWxTime,uWxCloud,uWxWind,uWxDay,uWxRain;${CLOUD_GLSL}\n` +
        shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>\ntotalEmissiveRadiance*=smoothstep(${(FLOOD_DEPTH + 0.1).toFixed(4)},${(FLOOD_DEPTH + 0.65).toFixed(4)},vClimateWorld.y);`,
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `outgoingLight*=1.0-wxCloud(vClimateWorld.xz,uWxTime,uWxCloud,uWxWind)*.32*uWxDay;${backdrop ? "outgoingLight*=.18+.82*uWxDay;" : ""}
        #include <opaque_fragment>`,
      );
    };
    material.customProgramCacheKey = () =>
      `high-water-climate-${foliage}-${backdrop}`;
    material.needsUpdate = true;
  }
  update(dt, position, heading, viewHeight, aspect) {
    const s = (this.state = this.climate.update(dt)),
      time = this.reducedMotion ? 0 : this.climate.seconds;
    for (const [name, value] of Object.entries({
      uWxTime: time,
      uWxCloud: s.cloud,
      uWxWind: s.wind,
      uWxDay: s.daylight,
      uWxRain: s.rain,
    }))
      this.uniforms[name].value = value;
    this.sky
      .copy(this.nightSky)
      .lerp(this.daySky, s.daylight)
      .lerp(this.goldSky, s.golden * 0.45);
    this.scene.background.copy(this.sky);
    this.scene.fog.color.copy(this.sky);
    this.scene.fog.density = 0.00025 + s.mist * 0.00125;
    this.cloudMaterial.uniforms.uSky.value
      .copy(this.sky)
      .lerp(new THREE.Color("#e0e5de"), s.daylight * 0.3);
    this.hemisphere.color.copy(this.nightHemi).lerp(this.dayHemi, s.daylight);
    this.hemisphere.intensity = 0.85 + s.daylight * 0.65;
    this.sun.color
      .copy(this.moonLight)
      .lerp(this.dayLight, s.daylight)
      .lerp(this.goldLight, s.golden * 0.65);
    this.sun.intensity =
      (0.3 * s.night +
        s.daylight *
          (1.5 +
            2.5 * Math.max(0, Math.sin(((s.hour - 6) / 24) * Math.PI * 2)))) *
      (1 - s.cloud * 0.48);
    this.direction.set(...s.sunDirection).normalize();
    const snap = 400 / this.sun.shadow.mapSize.x,
      x = Math.round(position[0] / snap) * snap,
      z = Math.round(position[1] / snap) * snap;
    this.sun.target.position.set(x, FLOOD_DEPTH, z);
    this.sun.position.set(
      x + this.direction.x * 230,
      FLOOD_DEPTH + this.direction.y * 230,
      z + this.direction.z * 230,
    );
    this.shadowMaterial.opacity =
      (0.12 + 0.25 * s.daylight) * (1 - s.cloud * 0.35);
    this.lantern.intensity = s.night * 24;
    this.lantern.position.set(
      position[0] + Math.sin(heading) * 1.4,
      FLOOD_DEPTH + 1.05,
      position[1] - Math.cos(heading) * 1.4,
    );
    for (const material of this.materials) {
      if (material.roughness !== undefined)
        material.roughness =
          material.userData.dryRoughness * (1 - s.rain * 0.3);
      if (material.userData.nightWindows)
        material.emissiveIntensity = s.night * 0.95;
      if (material.userData.lamp)
        material.emissiveIntensity = 0.05 + s.night * 2.2;
    }
    this.rain.visible = s.rain > 0.02 && !this.reducedMotion;
    this.rainMaterial.opacity = s.rain * (0.13 + 0.11 * s.daylight);
    const height = viewHeight * 1.45,
      width = height * aspect;
    for (let i = 0; i < this.rainCount; i++) {
      const d = this.drops[i],
        cycle = (d.phase + time * (0.65 + s.wind * 0.2)) % 1,
        y = FLOOD_DEPTH + (1 - cycle) * 64;
      const px = position[0] + d.x * width - cycle * s.wind * 8,
        pz = position[1] + d.z * height + cycle * s.wind * 10,
        n = i * 6;
      this.rainPositions.set(
        [px, y, pz, px + s.wind * 0.5, y - 4, pz + s.wind * 1.8],
        n,
      );
    }
    this.rain.geometry.setDrawRange(0, Math.floor(this.rainCount * s.rain) * 2);
    this.rain.geometry.attributes.position.needsUpdate = true;
    return s;
  }
  dispose() {
    for (const o of [this.clouds, this.rain, this.shadow]) {
      this.scene.remove(o);
      o.geometry.dispose();
      o.material.dispose();
    }
    this.scene.remove(this.sun, this.sun.target, this.hemisphere, this.lantern);
    this.sun.shadow.map?.dispose();
  }
}
