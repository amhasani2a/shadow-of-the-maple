import * as THREE from 'three';
import type { SpatialHash } from '../world/SpatialHash';
import { getTerrainHeight } from '../world/TerrainHeight';

export interface PooledProjectile {
  active: boolean;
  kind: 'arrow' | 'kunai';
  mesh: THREE.Group;
  x: number;
  y: number;
  z: number;
  prevX: number;
  prevZ: number;
  vx: number;
  vz: number;
  speed: number;
  damage: number;
  postureDamage: number;
  fromPlayer: boolean;
  ownerId: string;
  life: number;
  maxLife: number;
  trailMat: THREE.MeshBasicMaterial;
}

/**
 * Object-Pooled 3D Projectile System (Parriable Enemy Arrows + Player Shinobi Kunai)
 */
export class ProjectilePool {
  public readonly arrows: PooledProjectile[] = [];
  private cursor = 0;

  constructor(private readonly scene: THREE.Scene, poolSize = 32) {
    const shaftGeo = new THREE.BoxGeometry(0.08, 0.08, 1.25);
    const tipGeo = new THREE.ConeGeometry(0.11, 0.30, 4);
    tipGeo.rotateX(Math.PI / 2);
    tipGeo.translate(0, 0, 0.68);
    const trailGeo = new THREE.BoxGeometry(0.14, 0.05, 1.45);
    trailGeo.translate(0, 0, -0.52);

    const shaftMat = new THREE.MeshStandardMaterial({ color: 0xb88b4e, roughness: 0.75 });
    const tipMat = new THREE.MeshStandardMaterial({ color: 0xe6edf2, metalness: 0.7, roughness: 0.25 });

    for (let i = 0; i < poolSize; i++) {
      const group = new THREE.Group();
      const shaft = new THREE.Mesh(shaftGeo, shaftMat);
      const tip = new THREE.Mesh(tipGeo, tipMat);
      const trailMat = new THREE.MeshBasicMaterial({
        color: 0xffd26a,
        transparent: true,
        opacity: 0.75,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const trail = new THREE.Mesh(trailGeo, trailMat);
      group.add(shaft, tip, trail);
      group.visible = false;
      this.scene.add(group);

      this.arrows.push({
        active: false,
        kind: 'arrow',
        mesh: group,
        x: 0, y: 0, z: 0,
        prevX: 0, prevZ: 0,
        vx: 0, vz: 0,
        speed: 19,
        damage: 16,
        postureDamage: 18,
        fromPlayer: false,
        ownerId: '',
        life: 0,
        maxLife: 2.6,
        trailMat,
      });
    }
  }

  public spawnArrow(
    x: number,
    z: number,
    dirX: number,
    dirZ: number,
    speed: number,
    damage: number,
    postureDamage: number,
    ownerId: string
  ): void {
    const a = this.arrows[this.cursor];
    this.cursor = (this.cursor + 1) % this.arrows.length;

    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;

    a.active = true;
    a.kind = 'arrow';
    a.x = x + nx * 0.9;
    a.z = z + nz * 0.9;
    a.prevX = a.x;
    a.prevZ = a.z;
    a.y = getTerrainHeight(a.x, a.z) + 1.25;
    a.vx = nx * speed;
    a.vz = nz * speed;
    a.speed = speed;
    a.damage = damage;
    a.postureDamage = postureDamage;
    a.fromPlayer = false;
    a.ownerId = ownerId;
    a.life = 0;
    a.maxLife = 2.6;
    a.trailMat.color.setHex(0xffc95c);

    a.mesh.scale.set(1, 1, 1);
    a.mesh.position.set(a.x, a.y, a.z);
    a.mesh.rotation.y = Math.atan2(nx, nz);
    a.mesh.visible = true;
  }

  /**
   * Player Shinobi Kunai dart (interrupts archers/windups & deals ranged posture damage!)
   */
  public spawnKunai(x: number, z: number, dirX: number, dirZ: number, damage: number): void {
    const a = this.arrows[this.cursor];
    this.cursor = (this.cursor + 1) % this.arrows.length;

    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;
    const speed = 26;

    a.active = true;
    a.kind = 'kunai';
    a.x = x + nx * 0.85;
    a.z = z + nz * 0.85;
    a.prevX = a.x;
    a.prevZ = a.z;
    a.y = getTerrainHeight(a.x, a.z) + 1.22;
    a.vx = nx * speed;
    a.vz = nz * speed;
    a.speed = speed;
    a.damage = damage;
    a.postureDamage = 24;
    a.fromPlayer = true;
    a.ownerId = 'player';
    a.life = 0;
    a.maxLife = 1.4;
    a.trailMat.color.setHex(0x9be2ff);

    a.mesh.scale.set(0.85, 0.85, 0.65);
    a.mesh.position.set(a.x, a.y, a.z);
    a.mesh.rotation.y = Math.atan2(nx, nz);
    a.mesh.visible = true;
  }

  public deflectArrow(arrow: PooledProjectile, reflectDirX: number, reflectDirZ: number): void {
    const len = Math.hypot(reflectDirX, reflectDirZ) || 1;
    const nx = reflectDirX / len;
    const nz = reflectDirZ / len;
    const fast = arrow.speed * 1.85;
    arrow.vx = nx * fast;
    arrow.vz = nz * fast;
    arrow.fromPlayer = true;
    arrow.damage = Math.round(arrow.damage * 2.4);
    arrow.postureDamage = 58;
    arrow.life = 0;
    arrow.maxLife = 2.0;
    arrow.trailMat.color.setHex(0xfff4b0);
    arrow.mesh.rotation.y = Math.atan2(nx, nz);
  }

  public deactivate(arrow: PooledProjectile): void {
    arrow.active = false;
    arrow.mesh.visible = false;
  }

  public clearAll(): void {
    for (const a of this.arrows) {
      a.active = false;
      a.mesh.visible = false;
    }
  }

  public update(dt: number, spatialHash: SpatialHash): void {
    for (const a of this.arrows) {
      if (!a.active) continue;
      a.life += dt;
      if (a.life >= a.maxLife) {
        this.deactivate(a);
        continue;
      }

      a.prevX = a.x;
      a.prevZ = a.z;
      a.x += a.vx * dt;
      a.z += a.vz * dt;
      a.y = getTerrainHeight(a.x, a.z) + 1.25;

      if (spatialHash.hitsObstacle(a.x, a.z, 0.22)) {
        this.deactivate(a);
      }
    }
  }

  public interpolateVisuals(alpha: number): void {
    for (const a of this.arrows) {
      if (!a.active) continue;
      const ix = a.prevX + (a.x - a.prevX) * alpha;
      const iz = a.prevZ + (a.z - a.prevZ) * alpha;
      a.mesh.position.set(ix, a.y, iz);
    }
  }
}
