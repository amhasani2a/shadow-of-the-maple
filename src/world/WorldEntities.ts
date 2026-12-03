import * as THREE from 'three';
import type { Props3DKit } from '../models/Props3D';
import type { CampDef, ChestDef, SaveData, ShrineDef } from '../types';
import { getTerrainHeight } from './TerrainHeight';
import { CAMPS, CHESTS, SHRINES } from './WorldConfig';

export interface ShrineInstance {
  def: ShrineDef;
  group: THREE.Group;
  light: THREE.PointLight;
  ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
}

export interface ChestInstance {
  def: ChestDef;
  group: THREE.Group;
  glowRing: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  opened: boolean;
}

export interface CampBannerInstance {
  def: CampDef;
  group: THREE.Group;
  liberated: boolean;
}

/**
 * Manages True 3D interactive world landmarks:
 *  - 3D Hokora Rest Shrines (budgeted single nearest PointLight!)
 *  - 3D Lacquered Scroll Coffers
 *  - 3D Samurai Camp Nobori War Banners
 *  - 3D Dropped Sen Spirit Pouch at player's last death site (reclaimable stakes!)
 */
export class WorldEntities {
  public readonly shrines: ShrineInstance[] = [];
  public readonly chests: ChestInstance[] = [];
  public readonly banners: CampBannerInstance[] = [];

  private readonly group = new THREE.Group();
  private readonly dropMarker: THREE.Group;
  private readonly dropOrb: THREE.Mesh;

  constructor(
    private readonly scene: THREE.Scene,
    propsKit: Props3DKit,
    saveData: SaveData
  ) {
    const ringGeo = new THREE.RingGeometry(1.75, 2.2, 32);
    ringGeo.rotateX(-Math.PI / 2);

    // 1. Build 4 True 3D Sacred Rest Shrines
    for (const def of SHRINES) {
      const y = getTerrainHeight(def.x, def.z);
      const shrineObj = propsKit.createRestShrine();
      shrineObj.position.set(def.x, y - 0.05, def.z);
      this.group.add(shrineObj);

      // Budgeted light: starts at 0 and turns on ONLY when player is within 24m!
      const light = new THREE.PointLight(0xffb44c, 0, 16, 1.5);
      light.position.set(def.x, y + 2.2, def.z + 0.9);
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

      this.shrines.push({ def, group: shrineObj, light, ring });
    }

    // 2. Build 6 True 3D Ancient Skill Scroll Chests
    const chestRingGeo = new THREE.RingGeometry(0.95, 1.32, 24);
    chestRingGeo.rotateX(-Math.PI / 2);

    for (const def of CHESTS) {
      const y = getTerrainHeight(def.x, def.z);
      const opened = saveData.openedChests.includes(def.id);
      const chestObj = propsKit.createScrollChest();
      chestObj.position.set(def.x, y - 0.04, def.z);
      if (opened) chestObj.scale.set(0.92, 0.82, 0.92);
      this.group.add(chestObj);

      const glowMat = new THREE.MeshBasicMaterial({
        color: 0xffd858,
        transparent: true,
        opacity: opened ? 0 : 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const glowRing = new THREE.Mesh(chestRingGeo, glowMat);
      glowRing.position.set(def.x, y + 0.08, def.z);
      glowRing.visible = !opened;
      this.group.add(glowRing);

      this.chests.push({ def, group: chestObj, glowRing, opened });
    }

    // 3. Build 4 True 3D Enemy Camp Nobori War Banners
    for (const def of CAMPS) {
      const y = getTerrainHeight(def.x, def.z);
      const liberated = saveData.liberatedCamps.includes(def.id);
      const bannerObj = propsKit.createCampBanner();
      bannerObj.position.set(def.x, y - 0.05, def.z - 2.6);
      if (liberated) {
        bannerObj.rotation.z = 1.28;
        bannerObj.position.y = y - 0.4;
      }
      this.group.add(bannerObj);
      this.banners.push({ def, group: bannerObj, liberated });
    }

    // 4. Dropped Sen Spirit Beacon (appears where player last fell so death has real stakes!)
    this.dropMarker = new THREE.Group();
    this.dropOrb = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.45, 0),
      new THREE.MeshBasicMaterial({ color: 0xffdc64 })
    );
    this.dropOrb.position.y = 1.1;
    const dropRing = new THREE.Mesh(
      new THREE.RingGeometry(0.7, 1.05, 24),
      new THREE.MeshBasicMaterial({ color: 0xffc842, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false })
    );
    dropRing.rotation.x = -Math.PI / 2;
    dropRing.position.y = 0.08;
    this.dropMarker.add(this.dropOrb, dropRing);
    this.dropMarker.visible = false;
    this.group.add(this.dropMarker);

    this.syncDropMarker(saveData);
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
      c.group.scale.set(c.opened ? 0.92 : 1, c.opened ? 0.82 : 1, c.opened ? 0.92 : 1);
    }
    for (const b of this.banners) {
      const lib = saveData.liberatedCamps.includes(b.def.id);
      b.liberated = lib;
      const y = getTerrainHeight(b.def.x, b.def.z);
      b.group.rotation.z = lib ? 1.28 : 0;
      b.group.position.y = lib ? y - 0.4 : y - 0.05;
    }
    this.syncDropMarker(saveData);
  }

  public syncDropMarker(saveData: SaveData): void {
    const drop = saveData.droppedSen;
    if (drop && drop.amount > 0) {
      const y = getTerrainHeight(drop.x, drop.z);
      this.dropMarker.position.set(drop.x, y, drop.z);
      this.dropMarker.visible = true;
    } else {
      this.dropMarker.visible = false;
    }
  }

  public markChestOpened(id: string): void {
    const c = this.chests.find((x) => x.def.id === id);
    if (!c) return;
    c.opened = true;
    c.glowRing.visible = false;
    c.group.scale.set(0.92, 0.82, 0.92);
  }

  public markCampLiberated(id: string): void {
    const b = this.banners.find((x) => x.def.id === id);
    if (!b) return;
    b.liberated = true;
    const y = getTerrainHeight(b.def.x, b.def.z);
    b.group.rotation.z = 1.28;
    b.group.position.y = y - 0.4;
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

  public update(t: number, playerX: number, playerZ: number): void {
    // Budgeted Shrine Lights: only illuminate shrines within 26m of player!
    for (let i = 0; i < this.shrines.length; i++) {
      const s = this.shrines[i];
      const d = Math.hypot(playerX - s.def.x, playerZ - s.def.z);
      s.light.intensity = d < 26 ? 2.5 + Math.sin(t * 5.2 + i * 1.7) * 0.45 : 0;
      s.ring.material.opacity = 0.42 + Math.sin(t * 2.6 + i) * 0.16;
    }
    for (let i = 0; i < this.chests.length; i++) {
      const c = this.chests[i];
      if (!c.opened) {
        c.glowRing.scale.setScalar(0.95 + Math.sin(t * 4.2 + i) * 0.12);
      }
    }
    if (this.dropMarker.visible) {
      this.dropOrb.rotation.y = t * 2.4;
      this.dropOrb.position.y = 1.15 + Math.sin(t * 3.8) * 0.22;
    }
  }
}
