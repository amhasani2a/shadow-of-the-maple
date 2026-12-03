import * as THREE from 'three';
import type { BiomeId } from '../types';

/**
 * Custom GLSL Flowing River Water Shader with shimmering ink ripples & warm reflections
 */
export function createRiverWaterMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uColorDeep: { value: new THREE.Color(0x16323d) },
      uColorShallow: { value: new THREE.Color(0x2d5e6c) },
      uFoamColor: { value: new THREE.Color(0xbce0e4) },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColorDeep;
      uniform vec3 uColorShallow;
      uniform vec3 uFoamColor;
      varying vec3 vWorldPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        vec2 uv1 = vWorldPos.xz * 0.22 + vec2(uTime * 0.35, -uTime * 0.22);
        vec2 uv2 = vWorldPos.xz * 0.45 + vec2(-uTime * 0.25, uTime * 0.42);
        float w = noise(uv1) * 0.6 + noise(uv2) * 0.4;
        float crest = smoothstep(0.68, 0.86, w);
        vec3 col = mix(uColorDeep, uColorShallow, smoothstep(0.25, 0.72, w));
        col = mix(col, uFoamColor, crest * 0.55);
        gl_FragColor = vec4(col, 0.86);
      }
    `,
  });
}

/**
 * Custom GLSL Sumi-e Blade Slash Arc Mesh (sweeps along 3D katana strikes!)
 */
export class SlashArcEffect {
  public readonly mesh: THREE.Mesh;
  private readonly mat: THREE.ShaderMaterial;
  private timer = 0;
  private duration = 0.22;

  constructor() {
    const geo = new THREE.RingGeometry(0.95, 2.85, 28, 1, -Math.PI * 0.58, Math.PI * 1.16);
    geo.rotateX(-Math.PI / 2);

    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uProgress: { value: 1.0 },
        uColorCore: { value: new THREE.Color(0xfff5dc) },
        uColorEdge: { value: new THREE.Color(0xd93824) },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uProgress;
        uniform vec3 uColorCore;
        uniform vec3 uColorEdge;
        varying vec2 vUv;
        void main() {
          float radial = sin(vUv.y * 3.14159265);
          float lead = smoothstep(max(0.0, uProgress - 0.55), uProgress, vUv.x);
          float trail = 1.0 - smoothstep(uProgress, min(1.0, uProgress + 0.12), vUv.x);
          float fadeOut = 1.0 - smoothstep(0.55, 1.0, uProgress);
          float alpha = radial * lead * trail * fadeOut * 0.96;
          vec3 col = mix(uColorEdge, uColorCore, pow(radial, 1.4));
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.visible = false;
  }

  public trigger(
    x: number,
    y: number,
    z: number,
    yaw: number,
    scale: number,
    coreHex: number,
    edgeHex: number,
    duration = 0.22,
    tilt = 0.14
  ): void {
    this.mesh.position.set(x, y + 1.15, z);
    this.mesh.rotation.set(tilt, yaw, (Math.random() - 0.5) * 0.25);
    this.mesh.scale.setScalar(scale);
    this.mat.uniforms.uColorCore.value.setHex(coreHex);
    this.mat.uniforms.uColorEdge.value.setHex(edgeHex);
    this.mat.uniforms.uProgress.value = 0.05;
    this.duration = duration;
    this.timer = 0.001;
    this.mesh.visible = true;
  }

  public update(dt: number): void {
    if (!this.mesh.visible) return;
    this.timer += dt;
    const p = Math.min(1, this.timer / this.duration);
    this.mat.uniforms.uProgress.value = p;
    if (p >= 1) {
      this.mesh.visible = false;
    }
  }
}

interface BiomeAtmosphere {
  fogColor: THREE.Color;
  fogDensity: number;
  ambientColor: THREE.Color;
  sunTint: THREE.Color;
}

const BIOME_ATMOS: Record<BiomeId, BiomeAtmosphere> = {
  bamboo: {
    fogColor: new THREE.Color(0x283c36),
    fogDensity: 0.014,
    ambientColor: new THREE.Color(0x96bca6),
    sunTint: new THREE.Color(0xffe9c2),
  },
  village: {
    fogColor: new THREE.Color(0x3f2a22),
    fogDensity: 0.0155,
    ambientColor: new THREE.Color(0xc28a6c),
    sunTint: new THREE.Color(0xffb278),
  },
  maple: {
    fogColor: new THREE.Color(0x4b2a24),
    fogDensity: 0.013,
    ambientColor: new THREE.Color(0xd99c82),
    sunTint: new THREE.Color(0xffc688),
  },
  shrine: {
    fogColor: new THREE.Color(0x222c3f),
    fogDensity: 0.0135,
    ambientColor: new THREE.Color(0x96aed0),
    sunTint: new THREE.Color(0xe0ecff),
  },
};

/**
 * Dynamic Day-Night Atmosphere with:
 *  - Zero per-frame Color allocations (reuses scratch Colors -> zero GC!)
 *  - Shadow-map texel snapping (eliminates shadow edge shimmer as player moves!)
 *  - Lightning flash support during Boss Phase 3 storm!
 *  - Serene 600s cycle so lighting mood evolves naturally
 */
export class AtmosphereController {
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly playerLantern: THREE.PointLight;
  private readonly fog: THREE.FogExp2;

  private timeOfDay = 0.24;
  private lightningFlash = 0;

  // Scratch reusable colors (zero per-frame heap allocation!)
  private readonly blendedFogColor = new THREE.Color(0x283c36);
  private readonly blendedAmbient = new THREE.Color(0x96bca6);
  private readonly blendedSun = new THREE.Color(0xffe9c2);
  private readonly scratchGoalFog = new THREE.Color();
  private readonly scratchGoalSun = new THREE.Color();
  private readonly nightFog = new THREE.Color(0x131b28);
  private readonly duskFog = new THREE.Color(0x542c22);
  private readonly moonTint = new THREE.Color(0x9eb8ec);
  private readonly duskSun = new THREE.Color(0xff9854);

  constructor(private readonly scene: THREE.Scene) {
    this.fog = new THREE.FogExp2(0x283c36, 0.014);
    this.scene.fog = this.fog;
    this.scene.background = this.blendedFogColor.clone();

    this.hemiLight = new THREE.HemisphereLight(0xa8c6b8, 0x332b24, 1.05);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffe6ba, 2.2);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 4;
    this.sunLight.shadow.camera.far = 92;
    const d = 28;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.04;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Only 1 persistent player lantern light + nearest dynamic shrine/brazier lights!
    this.playerLantern = new THREE.PointLight(0xffb868, 1.5, 14, 1.5);
    this.scene.add(this.playerLantern);
  }

  public triggerLightningFlash(): void {
    this.lightningFlash = 1.0;
  }

  public update(dt: number, biome: BiomeId, focusX: number, focusY: number, focusZ: number): void {
    this.timeOfDay = (this.timeOfDay + dt / 600) % 1;
    const sunAngle = this.timeOfDay * Math.PI * 2;
    const dayFactor = Math.max(0.18, Math.sin(sunAngle));
    const duskFactor = Math.exp(-Math.pow((dayFactor - 0.25) * 4.0, 2));

    if (this.lightningFlash > 0) {
      this.lightningFlash = Math.max(0, this.lightningFlash - dt * 4.2);
    }

    const target = BIOME_ATMOS[biome];
    const rate = 1 - Math.exp(-1.8 * dt);

    this.scratchGoalFog.copy(target.fogColor);
    this.scratchGoalFog.lerp(this.nightFog, (1 - dayFactor) * 0.45);
    this.scratchGoalFog.lerp(this.duskFog, duskFactor * 0.30);

    this.blendedFogColor.lerp(this.scratchGoalFog, rate);
    this.fog.color.copy(this.blendedFogColor);
    this.fog.density += (target.fogDensity - this.fog.density) * rate;
    (this.scene.background as THREE.Color).copy(this.blendedFogColor);

    this.blendedAmbient.lerp(target.ambientColor, rate);
    this.hemiLight.color.copy(this.blendedAmbient);
    this.hemiLight.intensity = 0.88 + dayFactor * 0.58 + this.lightningFlash * 1.4;

    this.scratchGoalSun.copy(target.sunTint);
    this.scratchGoalSun.lerp(this.moonTint, (1 - dayFactor) * 0.55);
    this.scratchGoalSun.lerp(this.duskSun, duskFactor * 0.38);
    this.blendedSun.lerp(this.scratchGoalSun, rate);
    this.sunLight.color.copy(this.blendedSun);
    this.sunLight.intensity = 1.45 + dayFactor * 1.25 + this.lightningFlash * 2.2;

    // Texel-snap shadow frustum center (56m frustum / 1024px ≈ 0.0547m -> snap to 0.22m grid)
    // Eliminates shimmering shadow edges as the player walks!
    const snap = 0.22;
    const sx = Math.round(focusX / snap) * snap;
    const sz = Math.round(focusZ / snap) * snap;
    const sy = Math.round(focusY / snap) * snap;

    const orbitX = Math.cos(sunAngle) * 24;
    const orbitY = 20 + dayFactor * 18;
    const orbitZ = 16 + Math.sin(sunAngle) * 10;
    this.sunLight.position.set(sx + orbitX, sy + orbitY, sz + orbitZ);
    this.sunLight.target.position.set(sx, sy, sz);

    this.playerLantern.position.set(focusX, focusY + 2.2, focusZ + 1.0);
    this.playerLantern.intensity = 1.1 + (1 - dayFactor) * 1.2;
  }
}
