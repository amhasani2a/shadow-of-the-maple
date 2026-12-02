import * as THREE from 'three';
import type { BiomeId } from '../types';
import { SlashArcEffect } from './Shaders';

interface PooledParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  gravity: number;
  spin: number;
  angle: number;
  color: THREE.Color;
}

interface AmbientParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  phase: number;
  size: number;
  rotSpeed: number;
}

interface ShockwaveRing {
  mesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  active: boolean;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
}

interface TelegraphGlint {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  active: boolean;
  life: number;
  maxLife: number;
}

/**
 * Zero-Allocation Object-Pooled VFX System
 * Pools InstancedMesh combat sparks/sumi-e ink splatters, biome ambient weather particles,
 * expanding shockwave rings, telegraph glint stars, and GLSL slash arcs.
 */
export class VfxPool {
  private readonly combatMax = 260;
  private readonly combatParticles: PooledParticle[] = [];
  private readonly combatInstanced: THREE.InstancedMesh;
  private combatCursor = 0;

  private readonly ambientMax = 260;
  private readonly ambientParticles: AmbientParticle[] = [];
  private readonly ambientInstanced: THREE.InstancedMesh;

  private readonly rings: ShockwaveRing[] = [];
  private readonly glints: TelegraphGlint[] = [];
  private readonly slashes: SlashArcEffect[] = [];
  private slashCursor = 0;

  private readonly dummy = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();
  private elapsed = 0;

  constructor(private readonly scene: THREE.Scene) {
    // 1. Pooled Combat Particles (Sparks, Sumi-e Ink, Crimson Drops, Dust)
    const pGeo = new THREE.PlaneGeometry(0.28, 0.28);
    const pMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
    });
    this.combatInstanced = new THREE.InstancedMesh(pGeo, pMat, this.combatMax);
    this.combatInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.combatInstanced.frustumCulled = false;

    for (let i = 0; i < this.combatMax; i++) {
      this.combatParticles.push({
        active: false,
        x: 0, y: -100, z: 0,
        vx: 0, vy: 0, vz: 0,
        life: 0, maxLife: 1,
        size: 1, gravity: 9.8,
        spin: 0, angle: 0,
        color: new THREE.Color(0xffffff),
      });
      this.dummy.position.set(0, -100, 0);
      this.dummy.scale.setScalar(0);
      this.dummy.updateMatrix();
      this.combatInstanced.setMatrixAt(i, this.dummy.matrix);
      this.combatInstanced.setColorAt(i, this.tmpColor.setHex(0xffffff));
    }
    this.combatInstanced.instanceMatrix.needsUpdate = true;
    if (this.combatInstanced.instanceColor) this.combatInstanced.instanceColor.needsUpdate = true;
    this.scene.add(this.combatInstanced);

    // 2. Pooled Ambient Biome Weather Particles (Organic shaped leaves, embers, rain)
    const leafTex = createLeafParticleTexture();
    const aGeo = new THREE.PlaneGeometry(0.22, 0.28);
    const aMat = new THREE.MeshBasicMaterial({
      map: leafTex,
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      alphaTest: 0.15,
      opacity: 0.88,
      depthWrite: false,
    });
    this.ambientInstanced = new THREE.InstancedMesh(aGeo, aMat, this.ambientMax);
    this.ambientInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.ambientInstanced.frustumCulled = false;

    for (let i = 0; i < this.ambientMax; i++) {
      this.ambientParticles.push({
        x: (Math.random() - 0.5) * 44,
        y: Math.random() * 7.5 + 0.4,
        z: (Math.random() - 0.5) * 44,
        vx: (Math.random() - 0.5) * 1.4,
        vy: -(0.55 + Math.random() * 1.05),
        vz: (Math.random() - 0.5) * 1.2,
        phase: Math.random() * Math.PI * 2,
        size: 0.52 + Math.random() * 0.55,
        rotSpeed: (Math.random() - 0.5) * 3.5,
      });
      this.ambientInstanced.setColorAt(i, this.tmpColor.setHex(0x8bb868));
    }
    this.scene.add(this.ambientInstanced);

    // 3. Pooled Shockwave Ground Rings
    const ringGeo = new THREE.RingGeometry(0.75, 1.0, 32);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 8; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffd27a,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.rings.push({ mesh, active: false, life: 0, maxLife: 0.4, startScale: 0.5, endScale: 4 });
    }

    // 4. Pooled Telegraph Glint Stars (crisp canvas starburst texture)
    const glintTex = createGlintStarTexture();
    const glintGeo = new THREE.PlaneGeometry(1.75, 1.75);
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: glintTex,
        color: 0xffd25a,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(glintGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 20;
      this.scene.add(mesh);
      this.glints.push({ mesh, active: false, life: 0, maxLife: 0.35 });
    }

    // 5. Pooled GLSL Slash Arcs
    for (let i = 0; i < 6; i++) {
      const arc = new SlashArcEffect();
      this.scene.add(arc.mesh);
      this.slashes.push(arc);
    }
  }

  private allocCombat(): PooledParticle {
    const p = this.combatParticles[this.combatCursor];
    this.combatCursor = (this.combatCursor + 1) % this.combatMax;
    return p;
  }

  public spawnSlashArc(
    x: number,
    y: number,
    z: number,
    yaw: number,
    scale: number,
    coreHex: number,
    edgeHex: number,
    duration = 0.22
  ): void {
    const arc = this.slashes[this.slashCursor];
    this.slashCursor = (this.slashCursor + 1) % this.slashes.length;
    arc.trigger(x, y, z, yaw, scale, coreHex, edgeHex, duration);
  }

  public spawnParrySparks(x: number, y: number, z: number, perfect: boolean): void {
    const count = perfect ? 28 : 12;
    for (let i = 0; i < count; i++) {
      const p = this.allocCombat();
      const ang = Math.random() * Math.PI * 2;
      const spd = (perfect ? 5.5 : 3.2) + Math.random() * (perfect ? 8.5 : 4.5);
      p.active = true;
      p.x = x;
      p.y = y + 1.25;
      p.z = z;
      p.vx = Math.cos(ang) * spd;
      p.vy = 2.5 + Math.random() * (perfect ? 7.5 : 4.0);
      p.vz = Math.sin(ang) * spd;
      p.life = 0;
      p.maxLife = 0.24 + Math.random() * (perfect ? 0.32 : 0.18);
      p.size = perfect ? 0.75 + Math.random() * 0.8 : 0.45 + Math.random() * 0.45;
      p.gravity = 16;
      p.spin = (Math.random() - 0.5) * 14;
      p.angle = Math.random() * Math.PI;
      p.color.setHex(
        perfect
          ? i % 3 === 0
            ? 0xffffff
            : i % 3 === 1
            ? 0xffdf6b
            : 0xff8a2b
          : 0xffe0a0
      );
    }
    this.spawnShockwave(x, y + 1.2, z, perfect ? 0xffd560 : 0xd8c8a0, 0.3, perfect ? 3.8 : 1.9, perfect ? 0.28 : 0.18);
  }

  /**
   * Sumi-e black ink & vermilion crimson impact splatter!
   */
  public spawnInkSplatter(x: number, y: number, z: number, dirX: number, dirZ: number, heavy: boolean): void {
    const count = heavy ? 26 : 14;
    const baseAng = Math.atan2(dirZ, dirX);
    for (let i = 0; i < count; i++) {
      const p = this.allocCombat();
      const spread = (Math.random() - 0.5) * 1.45;
      const spd = (heavy ? 4.2 : 2.6) + Math.random() * (heavy ? 6.5 : 4.2);
      p.active = true;
      p.x = x;
      p.y = y + 1.15 + (Math.random() - 0.5) * 0.5;
      p.z = z;
      p.vx = Math.cos(baseAng + spread) * spd;
      p.vy = 1.6 + Math.random() * (heavy ? 5.2 : 3.2);
      p.vz = Math.sin(baseAng + spread) * spd;
      p.life = 0;
      p.maxLife = 0.28 + Math.random() * 0.36;
      p.size = (heavy ? 0.85 : 0.55) + Math.random() * 0.85;
      p.gravity = 13.5;
      p.spin = (Math.random() - 0.5) * 10;
      p.angle = Math.random() * Math.PI;
      // Authentic sumi-e ink + vermilion splatter palette!
      p.color.setHex(i % 2 === 0 ? 0x161212 : i % 5 === 0 ? 0xff3c26 : 0xb81f16);
    }
  }

  public spawnDustPuff(x: number, y: number, z: number, count = 6): void {
    for (let i = 0; i < count; i++) {
      const p = this.allocCombat();
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.8 + Math.random() * 2.2;
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 0.4;
      p.y = y + 0.15;
      p.z = z + (Math.random() - 0.5) * 0.4;
      p.vx = Math.cos(ang) * spd;
      p.vy = 0.6 + Math.random() * 1.3;
      p.vz = Math.sin(ang) * spd;
      p.life = 0;
      p.maxLife = 0.32 + Math.random() * 0.25;
      p.size = 0.7 + Math.random() * 0.8;
      p.gravity = 1.8;
      p.spin = (Math.random() - 0.5) * 4;
      p.angle = Math.random() * Math.PI;
      p.color.setHex(0x8e8372);
    }
  }

  public spawnShockwave(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    startScale: number,
    endScale: number,
    duration = 0.38
  ): void {
    const slot = this.rings.find((r) => !r.active) || this.rings[0];
    slot.active = true;
    slot.life = 0;
    slot.maxLife = duration;
    slot.startScale = startScale;
    slot.endScale = endScale;
    slot.mesh.position.set(x, y + 0.12, z);
    slot.mesh.scale.setScalar(startScale);
    slot.mesh.material.color.setHex(colorHex);
    slot.mesh.material.opacity = 0.92;
    slot.mesh.visible = true;
  }

  public spawnTelegraphGlint(x: number, y: number, z: number, heavy = false): void {
    const slot = this.glints.find((g) => !g.active) || this.glints[0];
    slot.active = true;
    slot.life = 0;
    slot.maxLife = heavy ? 0.46 : 0.34;
    slot.mesh.position.set(x, y + 1.85, z);
    slot.mesh.material.color.setHex(heavy ? 0xff3b24 : 0xffe26a);
    slot.mesh.material.opacity = 1;
    slot.mesh.scale.setScalar(0.4);
    slot.mesh.visible = true;
  }

  public update(dt: number, camera: THREE.Camera, focusX: number, focusY: number, focusZ: number, biome: BiomeId): void {
    this.elapsed += dt;

    // 1. Update pooled combat particles
    let combatDirty = false;
    for (let i = 0; i < this.combatMax; i++) {
      const p = this.combatParticles[i];
      if (!p.active) continue;
      combatDirty = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this.dummy.position.set(0, -100, 0);
        this.dummy.scale.setScalar(0);
        this.dummy.updateMatrix();
        this.combatInstanced.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.angle += p.spin * dt;

      const t = 1 - p.life / p.maxLife;
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.quaternion.copy(camera.quaternion);
      this.dummy.rotateZ(p.angle);
      this.dummy.scale.setScalar(p.size * t);
      this.dummy.updateMatrix();
      this.combatInstanced.setMatrixAt(i, this.dummy.matrix);
      this.combatInstanced.setColorAt(i, p.color);
    }
    if (combatDirty) {
      this.combatInstanced.instanceMatrix.needsUpdate = true;
      if (this.combatInstanced.instanceColor) this.combatInstanced.instanceColor.needsUpdate = true;
    }

    // 2. Update pooled ambient biome particles around player
    const isRain = biome === 'shrine';
    const isEmber = biome === 'village';
    const isMaple = biome === 'maple';
    const spread = 42;

    for (let i = 0; i < this.ambientMax; i++) {
      const a = this.ambientParticles[i];
      if (isEmber) {
        a.y += (1.1 + (i % 5) * 0.25) * dt;
        a.x += Math.sin(this.elapsed * 1.4 + a.phase) * 0.9 * dt;
        a.z += Math.cos(this.elapsed * 1.1 + a.phase) * 0.7 * dt;
      } else if (isRain) {
        a.y -= 13.5 * dt;
        a.x -= 2.2 * dt;
      } else {
        // Floating crimson maple leaves or bamboo grove leaves
        a.y += a.vy * dt;
        a.x += (Math.sin(this.elapsed * 1.3 + a.phase) * 1.6 - 0.8) * dt;
        a.z += Math.cos(this.elapsed * 0.9 + a.phase) * 0.9 * dt;
      }

      // Wrap seamlessly inside box centered on player
      const dx = a.x - focusX;
      const dz = a.z - focusZ;
      if (dx > spread * 0.5) a.x -= spread;
      else if (dx < -spread * 0.5) a.x += spread;
      if (dz > spread * 0.5) a.z -= spread;
      else if (dz < -spread * 0.5) a.z += spread;

      if (isEmber) {
        if (a.y > focusY + 8.5) a.y = focusY + 0.3;
      } else {
        if (a.y < focusY - 0.4) a.y = focusY + 7.2 + (i % 3);
      }

      this.dummy.position.set(a.x, a.y, a.z);
      this.dummy.quaternion.copy(camera.quaternion);
      if (isRain) {
        this.dummy.rotateZ(0.16);
        this.dummy.scale.set(0.12, 2.2, 1);
        this.tmpColor.setHex(0xa8c4df);
      } else if (isEmber) {
        this.dummy.rotateZ(this.elapsed * a.rotSpeed);
        this.dummy.scale.setScalar(a.size * 0.45);
        this.tmpColor.setHex(i % 3 === 0 ? 0xffaa38 : i % 3 === 1 ? 0xe8481c : 0x625a55);
      } else if (isMaple) {
        this.dummy.rotateZ(this.elapsed * a.rotSpeed + a.phase);
        this.dummy.scale.set(a.size * 0.95, a.size * 0.75, 1);
        this.tmpColor.setHex(i % 3 === 0 ? 0xd92f1e : i % 3 === 1 ? 0xeb5e28 : 0xa31b14);
      } else {
        // Bamboo leaves + occasional golden firefly
        this.dummy.rotateZ(this.elapsed * a.rotSpeed + a.phase);
        const isFirefly = i % 9 === 0;
        this.dummy.scale.set(isFirefly ? 0.42 : a.size * 1.1, isFirefly ? 0.42 : a.size * 0.32, 1);
        this.tmpColor.setHex(isFirefly ? 0xffe680 : i % 2 === 0 ? 0x6ea64d : 0x99bd68);
      }
      this.dummy.updateMatrix();
      this.ambientInstanced.setMatrixAt(i, this.dummy.matrix);
      this.ambientInstanced.setColorAt(i, this.tmpColor);
    }
    this.ambientInstanced.instanceMatrix.needsUpdate = true;
    if (this.ambientInstanced.instanceColor) this.ambientInstanced.instanceColor.needsUpdate = true;

    // 3. Shockwave rings
    for (const r of this.rings) {
      if (!r.active) continue;
      r.life += dt;
      const t = r.life / r.maxLife;
      if (t >= 1) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const easeOut = 1 - Math.pow(1 - t, 3);
      r.mesh.scale.setScalar(r.startScale + (r.endScale - r.startScale) * easeOut);
      r.mesh.material.opacity = (1 - t) * 0.9;
    }

    // 4. Telegraph glints
    for (const g of this.glints) {
      if (!g.active) continue;
      g.life += dt;
      const t = g.life / g.maxLife;
      if (t >= 1) {
        g.active = false;
        g.mesh.visible = false;
        continue;
      }
      g.mesh.quaternion.copy(camera.quaternion);
      const pulse = Math.sin(t * Math.PI);
      g.mesh.scale.setScalar(0.5 + pulse * 1.45);
      g.mesh.material.opacity = pulse;
    }

    // 5. Slash arcs
    for (const s of this.slashes) {
      s.update(dt);
    }
  }
}

function createGlintStarTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 58);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.28, 'rgba(255,235,160,0.85)');
  grad.addColorStop(1, 'rgba(255,160,40,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  // Crisp 4-point anime/samurai weapon glint cross
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.moveTo(64, 4);
  ctx.lineTo(72, 56);
  ctx.lineTo(124, 64);
  ctx.lineTo(72, 72);
  ctx.lineTo(64, 124);
  ctx.lineTo(56, 72);
  ctx.lineTo(4, 64);
  ctx.lineTo(56, 56);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLeafParticleTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 64, 64);
  ctx.fillStyle = '#FFFFFF';
  // Organic pointed Japanese leaf silhouette (works smoothly for maple, bamboo, ember, and raindrop!)
  ctx.beginPath();
  ctx.moveTo(32, 4);
  ctx.quadraticCurveTo(54, 24, 42, 48);
  ctx.quadraticCurveTo(32, 60, 22, 48);
  ctx.quadraticCurveTo(10, 24, 32, 4);
  ctx.closePath();
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
