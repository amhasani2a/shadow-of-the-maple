import * as THREE from 'three';
import type { SpatialHash } from '../world/SpatialHash';
import { getTerrainHeight } from '../world/TerrainHeight';

export interface PooledArrow {
  active: boolean;
  mesh: THREE.Group;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  speed: number;
  damage: number;
  postureDamage: number;
  fromPlayer: boolean; // Becomes true when Perfect-Parried back at enemies!
  ownerId: string;
  life: number;
  maxLife: number;
  trailMat: THREE.MeshBasicMaterial;
}

/**
 * Object-Pooled 3D Parriable Arrow System (zero per-shot allocation)
 */
export class ProjectilePool {
  public readonly arrows: PooledArrow[] = [];
  private cursor = 0;

  constructor(private readonly scene: THREE.Scene, poolSize = 28) {
    const shaftGeo = new THREE.BoxGeometry(0.08, 0.08, 1.35);
    const tipGeo = new THREE.ConeGeometry(0.11, 0.28, 4);
    tipGeo.rotateX(Math.PI / 2);
    tipGeo.translate(0, 0, 0.72);
    const trailGeo = new THREE.BoxGeometry(0.14, 0.05, 1.45);
    trailGeo.translate(0, 0, -0.55);

    const shaftMat = new THREE.MeshStandardMaterial({ color: 0xb88b4e, roughness: 0.75 });
    const tipMat = new THREE.MeshStandardMaterial({ color: 0xe6edf2, metalness: 0.7, roughness: 0.25 });

    for (let i = 0; i < poolSize; i++) {
      const group = new THREE.Group();
      const shaft = new THREE.Mesh(shaftGeo, shaftMat);
      const tip = new THREE.Mesh(tipGeo, tipMat);
      const trailMat = new THREE.MeshBasicMaterial({
        color: 0xffd26a,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const trail = new THREE.Mesh(trailGeo, trailMat);
      group.add(shaft, tip, trail);
      group.visible = false;
      this.scene.add(group);

      this.arrows.push({
        active: false,
        mesh: group,
        x: 0, y: 0, z: 0,
        vx: 0, vz: 0,
        speed: 18,
        damage: 14,
        postureDamage: 16,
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
    a.x = x + nx * 0.9;
    a.z = z + nz * 0.9;
    a.y = getTerrainHeight(a.x, a.z) + 1.35;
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

    a.mesh.position.set(a.x, a.y, a.z);
    a.mesh.rotation.y = Math.atan2(nx, nz);
    a.mesh.visible = true;
  }

  /**
   * Reflects an incoming arrow straight back toward target direction with blazing golden energy!
   */
  public deflectArrow(arrow: PooledArrow, reflectDirX: number, reflectDirZ: number): void {
    const len = Math.hypot(reflectDirX, reflectDirZ) || 1;
    const nx = reflectDirX / len;
    const nz = reflectDirZ / len;
    const fast = arrow.speed * 1.8;
    arrow.vx = nx * fast;
    arrow.vz = nz * fast;
    arrow.fromPlayer = true;
    arrow.damage = Math.round(arrow.damage * 2.4);
    arrow.postureDamage = 55;
    arrow.life = 0;
    arrow.maxLife = 2.0;
    arrow.trailMat.color.setHex(0xfff4b0);
    arrow.mesh.rotation.y = Math.atan2(nx, nz);
  }

  public deactivate(arrow: PooledArrow): void {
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

      a.x += a.vx * dt;
      a.z += a.vz * dt;
      a.y = getTerrainHeight(a.x, a.z) + 1.32;
      a.mesh.position.set(a.x, a.y, a.z);

      if (spatialHash.hitsObstacle(a.x, a.z, 0.22)) {
        this.deactivate(a);
      }
    }
  }
}
