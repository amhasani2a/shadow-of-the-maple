import * as THREE from 'three';
import type { LoadedAssets } from '../engine/AssetLoader';
import { createHD2DSpriteMesh } from '../engine/Shaders';
import type { CampDef, ChestDef, SaveData, ShrineDef } from '../types';
import { getTerrainHeight } from './TerrainHeight';
import { CAMPS, CHESTS, SHRINES } from './WorldConfig';

export interface ShrineInstance {
  def: ShrineDef;
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  light: THREE.PointLight;
  ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
}

export interface ChestInstance {
  def: ChestDef;
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  glowRing: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  opened: boolean;
}

export interface CampBannerInstance {
  def: CampDef;
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  liberated: boolean;
}

/**
 * Manages interactive world structures: Rest Shrines, Ancient Skill Scroll Chests,
 * and Enemy Camp War Banners.
 */
export class WorldEntities {
  public readonly shrines: ShrineInstance[] = [];
  public readonly chests: ChestInstance[] = [];
  public readonly banners: CampBannerInstance[] = [];

  private readonly group = new THREE.Group();

  constructor(
    private readonly scene: THREE.Scene,
    assets: LoadedAssets,
    saveData: SaveData
  ) {
    // 1. Build 4 Sacred Rest Shrines
    const ringGeo = new THREE.RingGeometry(1.6, 2.05, 32);
    ringGeo.rotateX(-Math.PI / 2);

    for (const def of SHRINES) {
      const y = getTerrainHeight(def.x, def.z);
      const mesh = createHD2DSpriteMesh(assets.propTextures.rest_shrine, 5.2, 5.2);
      mesh.position.set(def.x, y - 0.08, def.z);
      this.group.add(mesh);

      const light = new THREE.PointLight(0xffb44c, 2.6, 16, 1.5);
      light.position.set(def.x, y + 2.4, def.z + 0.8);
      this.group.add(light);

      const ringMat = new THREE.MeshBasicMaterial({
        color: saveData.discoveredShrines.includes(def.id) ? 0xffd268 : 0x8ea098,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(def.x, y + 0.08, def.z);
      this.group.add(ring);

      this.shrines.push({ def, mesh, light, ring });
    }

    // 2. Build 6 Ancient Skill Scroll Chests
    const chestRingGeo = new THREE.RingGeometry(0.9, 1.25, 24);
    chestRingGeo.rotateX(-Math.PI / 2);

    for (const def of CHESTS) {
      const y = getTerrainHeight(def.x, def.z);
      const opened = saveData.openedChests.includes(def.id);
      const mesh = createHD2DSpriteMesh(assets.propTextures.scroll_chest, 2.5, 2.5);
      mesh.position.set(def.x, y - 0.04, def.z);
      if (opened) {
        mesh.material.color.setHex(0x6b6760);
      }
      this.group.add(mesh);

      const glowMat = new THREE.MeshBasicMaterial({
        color: 0xffd858,
        transparent: true,
        opacity: opened ? 0 : 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const glowRing = new THREE.Mesh(chestRingGeo, glowMat);
      glowRing.position.set(def.x, y + 0.08, def.z);
      glowRing.visible = !opened;
      this.group.add(glowRing);

      this.chests.push({ def, mesh, glowRing, opened });
    }

    // 3. Build 4 Enemy Camp Crimson Nobori War Banners
    for (const def of CAMPS) {
      const y = getTerrainHeight(def.x, def.z);
      const liberated = saveData.liberatedCamps.includes(def.id);
      const mesh = createHD2DSpriteMesh(assets.propTextures.camp_banner, 4.8, 4.8);
      mesh.position.set(def.x, y - 0.08, def.z - 2.6);
      if (liberated) {
        mesh.rotation.z = 1.25; // Fallen conquered war banner!
        mesh.position.y = y - 0.7;
        mesh.material.color.setHex(0x706864);
      }
      this.group.add(mesh);
      this.banners.push({ def, mesh, liberated });
    }

    this.scene.add(this.group);
  }

  public syncSave(saveData: SaveData): void {
    for (const s of this.shrines) {
      const disc = saveData.discoveredShrines.includes(s.def.id);
      s.ring.material.color.setHex(disc ? 0xffd268 : 0x8ea098);
    }
    for (const c of this.chests) {
      c.opened = saveData.openedChests.includes(c.def.id);
      c.glowRing.visible = !c.opened;
      c.mesh.material.color.setHex(c.opened ? 0x6b6760 : 0xffffff);
    }
    for (const b of this.banners) {
      const lib = saveData.liberatedCamps.includes(b.def.id);
      b.liberated = lib;
      const y = getTerrainHeight(b.def.x, b.def.z);
      if (lib) {
        b.mesh.rotation.z = 1.25;
        b.mesh.position.y = y - 0.7;
        b.mesh.material.color.setHex(0x706864);
      } else {
        b.mesh.rotation.z = 0;
        b.mesh.position.y = y - 0.08;
        b.mesh.material.color.setHex(0xffffff);
      }
    }
  }

  public markChestOpened(id: string): void {
    const c = this.chests.find((x) => x.def.id === id);
    if (!c) return;
    c.opened = true;
    c.glowRing.visible = false;
    c.mesh.material.color.setHex(0x6b6760);
  }

  public markCampLiberated(id: string): void {
    const b = this.banners.find((x) => x.def.id === id);
    if (!b) return;
    b.liberated = true;
    const y = getTerrainHeight(b.def.x, b.def.z);
    b.mesh.rotation.z = 1.25;
    b.mesh.position.y = y - 0.7;
    b.mesh.material.color.setHex(0x706864);
  }

  public markShrineDiscovered(id: string): void {
    const s = this.shrines.find((x) => x.def.id === id);
    if (!s) return;
    s.ring.material.color.setHex(0xffd268);
  }

  public findNearestShrine(x: number, z: number, maxDist = 4.2): ShrineInstance | null {
    let best: ShrineInstance | null = null;
    let bestD = maxDist;
    for (const s of this.shrines) {
      const d = Math.hypot(s.def.x - x, s.def.z - z);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    return best;
  }

  public findNearestClosedChest(x: number, z: number, maxDist = 3.4): ChestInstance | null {
    let best: ChestInstance | null = null;
    let bestD = maxDist;
    for (const c of this.chests) {
      if (c.opened) continue;
      const d = Math.hypot(c.def.x - x, c.def.z - z);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  }

  public update(t: number): void {
    for (let i = 0; i < this.shrines.length; i++) {
      const s = this.shrines[i];
      s.light.intensity = 2.4 + Math.sin(t * 5.2 + i * 1.7) * 0.45;
      s.ring.material.opacity = 0.42 + Math.sin(t * 2.6 + i) * 0.16;
    }
    for (let i = 0; i < this.chests.length; i++) {
      const c = this.chests[i];
      if (!c.opened) {
        c.glowRing.scale.setScalar(0.95 + Math.sin(t * 4.2 + i) * 0.12);
      }
    }
  }
}
