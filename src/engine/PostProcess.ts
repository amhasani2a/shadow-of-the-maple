import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { BiomeId } from '../types';

const BIOME_TINTS: Record<BiomeId, THREE.Color> = {
  bamboo: new THREE.Color(0.97, 1.03, 0.97),
  village: new THREE.Color(1.06, 0.96, 0.90),
  maple: new THREE.Color(1.07, 0.96, 0.92),
  shrine: new THREE.Color(0.94, 0.98, 1.06),
};

/**
 * Sumi-e / Ukiyo-e Post-Processing Pipeline:
 *  - Half-res Selective UnrealBloom (crisp glowing parry sparks, lanterns & slash arcs at high FPS!)
 *  - Proper Three.js OutputPass (ACES Filmic ToneMapping + Linear->sRGB encoding for vibrant daylight!)
 *  - Sumi-e Washi Paper Grain + Soft Vignette + Biome Grading + Momentary Parry Chromatic Aberration!
 */
export class SumiePostProcessor {
  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;
  private readonly sumiePass: ShaderPass;
  private readonly currentTint = new THREE.Color(0.97, 1.03, 0.97);

  private chromaPulse = 0;
  private inkFlash = 0;
  private time = 0;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera
  ) {
    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, camera));

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(window.innerWidth * 0.5)), Math.max(1, Math.floor(window.innerHeight * 0.5))),
      0.28, // selective bloom strength
      0.48, // radius
      0.86  // threshold so only bright sparks, lantern flames & slash energy glow
    );
    this.composer.addPass(this.bloomPass);

    // CRITICAL: converts linear HDR render target -> ACES Filmic ToneMapping + sRGB color space!
    this.composer.addPass(new OutputPass());

    this.sumiePass = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        uTime: { value: 0 },
        uBiomeTint: { value: new THREE.Color(1, 1, 1) },
        uChroma: { value: 0 },
        uInkFlash: { value: 0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float uTime;
        uniform vec3 uBiomeTint;
        uniform float uChroma;
        uniform float uInkFlash;
        varying vec2 vUv;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
        }

        void main() {
          vec2 dir = vUv - vec2(0.5);
          float dist = length(dir);

          // Momentary chromatic aberration on Perfect Parry / Mikiri / Execution!
          vec2 caOffset = dir * uChroma * 0.016;
          float r = texture2D(tDiffuse, vUv + caOffset).r;
          float g = texture2D(tDiffuse, vUv).g;
          float b = texture2D(tDiffuse, vUv - caOffset).b;
          vec3 col = vec3(r, g, b);

          // Subtle Biome Sumi-e color grading
          col *= uBiomeTint;

          // Subtle Japanese Washi paper fiber grain
          float grain = (hash(vUv * vec2(640.0, 360.0) + floor(uTime * 12.0) * 0.07) - 0.5) * 0.022;
          col += grain;

          // Dramatic cinematic Execution red-ink contrast pulse
          if (uInkFlash > 0.001) {
            float luma = dot(col, vec3(0.299, 0.587, 0.114));
            vec3 inkCol = mix(vec3(0.08, 0.05, 0.05), vec3(0.96, 0.24, 0.14), smoothstep(0.28, 0.72, luma));
            col = mix(col, inkCol, uInkFlash * 0.55);
          }

          // Soft sumi-e ink vignette framing (gentle so 3D scenery stays crisp & luminous!)
          float vig = smoothstep(1.05, 0.48, dist);
          col *= mix(0.80, 1.0, vig);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.composer.addPass(this.sumiePass);
  }

  public pulseParryChroma(amount = 0.85): void {
    this.chromaPulse = Math.max(this.chromaPulse, amount);
  }

  public pulseExecutionInk(amount = 1.0): void {
    this.inkFlash = Math.max(this.inkFlash, amount);
    this.chromaPulse = Math.max(this.chromaPulse, 1.0);
  }

  public resize(width: number, height: number): void {
    this.composer.setSize(width, height);
    this.bloomPass.setSize(Math.max(1, Math.floor(width * 0.5)), Math.max(1, Math.floor(height * 0.5)));
  }

  public update(rawDt: number, biome: BiomeId): void {
    this.time += rawDt;
    this.chromaPulse = Math.max(0, this.chromaPulse - rawDt * 4.5);
    this.inkFlash = Math.max(0, this.inkFlash - rawDt * 2.1);

    this.currentTint.lerp(BIOME_TINTS[biome], 1 - Math.exp(-2.2 * rawDt));
    this.sumiePass.uniforms.uTime.value = this.time;
    this.sumiePass.uniforms.uBiomeTint.value.copy(this.currentTint);
    this.sumiePass.uniforms.uChroma.value = this.chromaPulse;
    this.sumiePass.uniforms.uInkFlash.value = this.inkFlash;
  }

  public render(): void {
    this.composer.render();
  }
}
