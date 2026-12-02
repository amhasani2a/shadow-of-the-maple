import * as THREE from 'three';
import type { BiomeId } from '../types';

/**
 * Creates an HD-2D upright billboard sprite mesh with:
 *  - Dynamic 3D lighting (MeshStandardMaterial)
 *  - Alpha-tested silhouette shadow casting (customDepthMaterial) so samurai & maple trees
 *    cast REAL crisp silhouettes onto the 3D heightmapped terrain!
 */
export function createHD2DSpriteMesh(
  texture: THREE.Texture,
  width: number,
  height: number,
  isCharacter = false
): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial> {
  const geo = new THREE.PlaneGeometry(width, height);
  // Shift geometry upward so local origin (0,0,0) sits right at feet/ground pivot!
  geo.translate(0, height * 0.48, 0);

  const mat = new THREE.MeshStandardMaterial({
    map: texture,
    transparent: false,
    alphaTest: 0.32,
    side: THREE.DoubleSide,
    roughness: isCharacter ? 0.78 : 0.88,
    metalness: isCharacter ? 0.08 : 0.02,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  // Custom depth material guarantees silhouette-accurate shadows instead of boxy plane shadows!
  mesh.customDepthMaterial = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: texture,
    alphaTest: 0.35,
  });

  return mesh;
}

/**
 * Clones a character atlas texture so each entity can independently animate UV frame offsets & flip horizontally!
 */
export function createAnimatedSpriteTexture(
  baseTexture: THREE.Texture,
  frameCount: number
): THREE.Texture {
  const tex = baseTexture.clone();
  tex.needsUpdate = true;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(1 / frameCount, 1);
  tex.offset.set(0, 0);
  return tex;
}

export function setSpriteAtlasFrame(
  tex: THREE.Texture,
  frameIndex: number,
  frameCount: number,
  facingLeft: boolean
): void {
  const step = 1 / frameCount;
  if (facingLeft) {
    tex.repeat.set(-step, 1);
    tex.offset.set((frameIndex + 1) * step, 0);
  } else {
    tex.repeat.set(step, 1);
    tex.offset.set(frameIndex * step, 0);
  }
}

/**
 * Custom GLSL Sumi-e Blade Slash Arc Mesh
 * Renders a razor-sharp crescent ink & steel-energy arc sweeping through 3D space.
 */
export class SlashArcEffect {
  public readonly mesh: THREE.Mesh;
  private readonly mat: THREE.ShaderMaterial;
  private timer = 0;
  private duration = 0.22;

  constructor() {
    const geo = new THREE.RingGeometry(1.1, 3.1, 28, 1, -Math.PI * 0.62, Math.PI * 1.24);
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
          // Sweep fade along arc & radial falloff
          float radial = sin(vUv.y * 3.14159265);
          float lead = smoothstep(max(0.0, uProgress - 0.55), uProgress, vUv.x);
          float trail = 1.0 - smoothstep(uProgress, min(1.0, uProgress + 0.12), vUv.x);
          float fadeOut = 1.0 - smoothstep(0.55, 1.0, uProgress);
          float alpha = radial * lead * trail * fadeOut * 0.95;
          vec3 col = mix(uColorEdge, uColorCore, pow(radial, 1.5));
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
    this.mesh.position.set(x, y + 1.25, z);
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
  skyTop: THREE.Color;
  ambientColor: THREE.Color;
  sunTint: THREE.Color;
}

const BIOME_ATMOS: Record<BiomeId, BiomeAtmosphere> = {
  bamboo: {
    fogColor: new THREE.Color(0x283a36),
    fogDensity: 0.0155,
    skyTop: new THREE.Color(0x1b2b29),
    ambientColor: new THREE.Color(0x88b09a),
    sunTint: new THREE.Color(0xffe7bc),
  },
  village: {
    fogColor: new THREE.Color(0x3a261f),
    fogDensity: 0.0175,
    skyTop: new THREE.Color(0x241714),
    ambientColor: new THREE.Color(0xb87e62),
    sunTint: new THREE.Color(0xffa768),
  },
  maple: {
    fogColor: new THREE.Color(0x472824),
    fogDensity: 0.014,
    skyTop: new THREE.Color(0x301b1b),
    ambientColor: new THREE.Color(0xd1947c),
    sunTint: new THREE.Color(0xffc082),
  },
  shrine: {
    fogColor: new THREE.Color(0x202738),
    fogDensity: 0.015,
    skyTop: new THREE.Color(0x131926),
    ambientColor: new THREE.Color(0x8ca2c4),
    sunTint: new THREE.Color(0xdce8ff),
  },
};

/**
 * Dynamic Day-Night Cycle + Biome-Adaptive Distance Fog & Shadow Sun Rig
 */
export class AtmosphereController {
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly playerLantern: THREE.PointLight;
  private readonly fog: THREE.FogExp2;

  private timeOfDay = 0.24; // Starts in golden late-afternoon autumn light (0..1 full cycle)
  private readonly blendedFogColor = new THREE.Color(0x283a36);
  private readonly blendedAmbient = new THREE.Color(0x88b09a);
  private readonly blendedSun = new THREE.Color(0xffe7bc);

  constructor(private readonly scene: THREE.Scene) {
    this.fog = new THREE.FogExp2(0x283a36, 0.015);
    this.scene.fog = this.fog;
    this.scene.background = this.blendedFogColor.clone();

    this.hemiLight = new THREE.HemisphereLight(0xa8c6b8, 0x2a241e, 0.95);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffe6ba, 2.25);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 4;
    this.sunLight.shadow.camera.far = 96;
    const d = 30;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.04;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Subtle warm lantern rim light illuminating player & nearby sprites at dusk/night
    this.playerLantern = new THREE.PointLight(0xffb464, 1.8, 16, 1.4);
    this.scene.add(this.playerLantern);
  }

  public update(dt: number, biome: BiomeId, focusX: number, focusY: number, focusZ: number): void {
    // Full day-night cycle every ~220 seconds (keeps dramatic dusk/dawn/moonlit moods flowing)
    this.timeOfDay = (this.timeOfDay + dt / 220) % 1;
    const sunAngle = this.timeOfDay * Math.PI * 2;
    const dayFactor = Math.max(0, Math.sin(sunAngle)); // 0 at night, 1 at noon
    const duskFactor = Math.exp(-Math.pow((dayFactor - 0.22) * 4.0, 2));

    const target = BIOME_ATMOS[biome];
    const rate = 1 - Math.exp(-1.8 * dt);

    // Blend biome fog tinted by day/night cycle
    const nightFog = new THREE.Color(0x111824);
    const duskFog = new THREE.Color(0x522a22);
    const goalFog = target.fogColor.clone();
    goalFog.lerp(nightFog, (1 - dayFactor) * 0.55);
    goalFog.lerp(duskFog, duskFactor * 0.35);

    this.blendedFogColor.lerp(goalFog, rate);
    this.fog.color.copy(this.blendedFogColor);
    this.fog.density += (target.fogDensity - this.fog.density) * rate;
    (this.scene.background as THREE.Color).copy(this.blendedFogColor);

    this.blendedAmbient.lerp(target.ambientColor, rate);
    this.hemiLight.color.copy(this.blendedAmbient);
    this.hemiLight.intensity = 0.85 + dayFactor * 0.65;

    const goalSun = target.sunTint.clone().lerp(new THREE.Color(0x9ab4e8), (1 - dayFactor) * 0.65);
    goalSun.lerp(new THREE.Color(0xff9452), duskFactor * 0.45);
    this.blendedSun.lerp(goalSun, rate);
    this.sunLight.color.copy(this.blendedSun);
    this.sunLight.intensity = 1.45 + dayFactor * 1.35;

    // Anchor shadow frustum cleanly around the player so shadows stay razor-sharp across the open world!
    const orbitX = Math.cos(sunAngle) * 30;
    const orbitY = 18 + dayFactor * 22;
    const orbitZ = 18 + Math.sin(sunAngle) * 14;
    this.sunLight.position.set(focusX + orbitX, focusY + orbitY, focusZ + orbitZ);
    this.sunLight.target.position.set(focusX, focusY, focusZ);

    this.playerLantern.position.set(focusX, focusY + 2.4, focusZ + 1.2);
    this.playerLantern.intensity = 1.15 + (1 - dayFactor) * 1.45;
  }

  public getTimeOfDay(): number {
    return this.timeOfDay;
  }
}
