import * as THREE from 'three';
import type { LoadedAssets } from '../engine/AssetLoader';
import { createRiverWaterMaterial } from '../engine/Shaders';
import { Props3DKit, type OccluderHandle } from '../models/Props3D';
import type { BiomeId } from '../types';
import { SpatialHash } from './SpatialHash';
import {
  getBridgeDeckHeight,
  getGroundMeshHeight,
  getGroundNormal,
  getRiverMask,
  getTerrainHeight,
  isDeepWater,
} from './TerrainHeight';
import {
  ACTIVE_CHUNK_RADIUS,
  BOSS_ARENA,
  BRIDGES,
  CAMPS,
  CHESTS,
  CHUNK_SIZE,
  createSeededRandom,
  getBiomeAt,
  SHRINES,
  WORLD_SEED,
} from './WorldConfig';

interface LoadedChunk {
  key: string;
  cx: number;
  cz: number;
  group: THREE.Group;
  occluders: OccluderHandle[];
  disposables: Array<{ dispose: () => void }>;
}

/**
 * True 3D Sumi-e Chunk Streaming World Manager
 *  - Seamless analytical terrain normals (zero chunk-border lighting seams!)
 *  - Animated GLSL flowing river water
 *  - All 3 arched 3D wooden bridges aligned mathematically onto river centerlines
 *  - True 3D stylized Japanese trees, cottages, Torii gates, lanterns, boulders & relics
 *  - Smooth foreground camera occlusion fading so trees/roofs never hide the player
 *  - Boss Arena crimson fog seal wall during Lord Kurogane duel
 *  - Budgeted dynamic lights (only nearest braziers active)
 */
export class ChunkManager {
  private readonly chunks = new Map<string, LoadedChunk>();
  private readonly groundMaterials: Record<BiomeId, THREE.MeshStandardMaterial>;
  private readonly waterMaterial: THREE.ShaderMaterial;
  private readonly landmarksGroup = new THREE.Group();
  private readonly keepBraziers: Array<{ light: THREE.PointLight; x: number; z: number }> = [];
  private bossSealWall!: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;

  private lastPlayerChunkX = Number.NaN;
  private lastPlayerChunkZ = Number.NaN;
  private bossSealed = false;

  constructor(
    private readonly scene: THREE.Scene,
    assets: LoadedAssets,
    public readonly spatialHash: SpatialHash,
    public readonly propsKit: Props3DKit
  ) {
    this.groundMaterials = {
      bamboo: new THREE.MeshStandardMaterial({
        map: assets.groundTextures.bamboo,
        vertexColors: true,
        roughness: 0.94,
        metalness: 0.02,
      }),
      village: new THREE.MeshStandardMaterial({
        map: assets.groundTextures.village,
        vertexColors: true,
        roughness: 0.96,
        metalness: 0.04,
      }),
      maple: new THREE.MeshStandardMaterial({
        map: assets.groundTextures.maple,
        vertexColors: true,
        roughness: 0.92,
        metalness: 0.02,
      }),
      shrine: new THREE.MeshStandardMaterial({
        map: assets.groundTextures.shrine,
        vertexColors: true,
        roughness: 0.85,
        metalness: 0.08,
      }),
    };

    this.waterMaterial = createRiverWaterMaterial();
    this.buildPermanentLandmarks();
    this.scene.add(this.landmarksGroup);
  }

  public setBossArenaSealed(sealed: boolean): void {
    this.bossSealed = sealed;
    if (this.bossSealWall) {
      this.bossSealWall.visible = sealed;
    }
  }

  public isBossArenaSealed(): boolean {
    return this.bossSealed;
  }

  private buildPermanentLandmarks(): void {
    // 1. Handcrafted 3D Arched Japanese Wooden Bridges spanning exact river centerlines
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x5c3c24, roughness: 0.86 });
    const stoneAbutMat = new THREE.MeshStandardMaterial({ color: 0x5b5f5a, roughness: 0.92 });
    const railRedMat = new THREE.MeshStandardMaterial({ color: 0xb52b1c, roughness: 0.68 });
    const postGoldMat = new THREE.MeshStandardMaterial({ color: 0xdca846, roughness: 0.4, metalness: 0.58 });

    for (const b of BRIDGES) {
      const bridgeGroup = new THREE.Group();
      bridgeGroup.position.set(b.x, 0, b.z);
      bridgeGroup.rotation.y = b.rotationY;

      // Carved stone bridge abutments anchoring both ends into the banks!
      for (const end of [-1, 1]) {
        const abut = new THREE.Mesh(new THREE.BoxGeometry(b.width + 0.9, 2.5, 2.2), stoneAbutMat);
        abut.position.set(0, -0.2, end * (b.length * 0.51));
        abut.castShadow = true;
        abut.receiveShadow = true;
        bridgeGroup.add(abut);
      }

      const planks = 16;
      const stepLen = b.length / planks;
      for (let i = 0; i < planks; i++) {
        const lz = -b.length * 0.5 + (i + 0.5) * stepLen;
        const archT = Math.cos((lz / (b.length * 0.53)) * (Math.PI * 0.5));
        const y = 0.92 + archT * 1.55;
        const plank = new THREE.Mesh(new THREE.BoxGeometry(b.width, 0.28, stepLen * 0.93), woodMat);
        plank.position.set(0, y - 0.14, lz);
        plank.receiveShadow = true;
        plank.castShadow = true;
        bridgeGroup.add(plank);
      }

      // Vermilion guardrails & golden Giboshi caps
      for (const side of [-1, 1]) {
        const railX = side * (b.width * 0.46);
        for (let i = 0; i <= 4; i++) {
          const lz = -b.length * 0.46 + (i / 4) * b.length * 0.92;
          const archT = Math.cos((lz / (b.length * 0.53)) * (Math.PI * 0.5));
          const y = 0.92 + archT * 1.55;
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.42, 0.28), railRedMat);
          post.position.set(railX, y + 0.64, lz);
          post.castShadow = true;
          bridgeGroup.add(post);

          const cap = new THREE.Mesh(new THREE.SphereGeometry(0.19, 8, 8), postGoldMat);
          cap.position.set(railX, y + 1.4, lz);
          bridgeGroup.add(cap);
        }

        for (let i = 0; i < 4; i++) {
          const z1 = -b.length * 0.46 + (i / 4) * b.length * 0.92;
          const z2 = -b.length * 0.46 + ((i + 1) / 4) * b.length * 0.92;
          const y1 = 0.92 + Math.cos((z1 / (b.length * 0.53)) * (Math.PI * 0.5)) * 1.55 + 1.14;
          const y2 = 0.92 + Math.cos((z2 / (b.length * 0.53)) * (Math.PI * 0.5)) * 1.55 + 1.14;
          const segLen = Math.hypot(z2 - z1, y2 - y1);
          const bar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, segLen), railRedMat);
          bar.position.set(railX, (y1 + y2) * 0.5, (z1 + z2) * 0.5);
          bar.rotation.x = -Math.atan2(y2 - y1, z2 - z1);
          bar.castShadow = true;
          bridgeGroup.add(bar);
        }
      }

      this.landmarksGroup.add(bridgeGroup);
    }

    // 2. Mountain Keep Boss Arena: Carved stone boundary ring, Grand 3D Torii Gate, Seal Fog Wall & Braziers
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x5c605c, roughness: 0.9 });
    const brazierIron = new THREE.MeshStandardMaterial({ color: 0x242628, roughness: 0.65, metalness: 0.5 });
    const emberMat = new THREE.MeshBasicMaterial({ color: 0xffa638 });

    const arenaY = getTerrainHeight(BOSS_ARENA.x, BOSS_ARENA.z);
    const pillarCount = 14;
    for (let i = 0; i < pillarCount; i++) {
      const ang = (i / pillarCount) * Math.PI * 2;
      const normAng = Math.atan2(Math.sin(ang - Math.PI * 0.75), Math.cos(ang - Math.PI * 0.75));
      if (Math.abs(normAng) < 0.38) continue;

      const px = BOSS_ARENA.x + Math.cos(ang) * (BOSS_ARENA.radius + 1.2);
      const pz = BOSS_ARENA.z + Math.sin(ang) * (BOSS_ARENA.radius + 1.2);
      const py = getTerrainHeight(px, pz);

      const pillar = new THREE.Mesh(new THREE.BoxGeometry(2.4, 5.2, 2.4), stoneMat);
      pillar.position.set(px, py + 2.4, pz);
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      this.landmarksGroup.add(pillar);

      this.spatialHash.insert({
        id: `keep_pillar_${i}`,
        x: px,
        z: pz,
        radius: 1.55,
        chunkKey: 'permanent',
      });
    }

    // Glowing Crimson Fog Seal Barrier across Boss Gate (activates when fighting Lord Kurogane!)
    this.bossSealWall = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 7),
      new THREE.MeshBasicMaterial({
        color: 0xd9321e,
        transparent: true,
        opacity: 0.36,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const gateY = getTerrainHeight(BOSS_ARENA.gateX, BOSS_ARENA.gateZ);
    this.bossSealWall.position.set(BOSS_ARENA.gateX + 4, gateY + 3.4, BOSS_ARENA.gateZ - 4);
    this.bossSealWall.rotation.y = Math.PI * 0.25;
    this.bossSealWall.visible = false;
    this.landmarksGroup.add(this.bossSealWall);

    // 4 Corner War Braziers (lights enabled dynamically only when player is near Boss Keep!)
    const brazierAngles = [0.25, Math.PI * 0.5 + 0.25, Math.PI + 0.25, Math.PI * 1.5 + 0.25];
    for (const ang of brazierAngles) {
      const bx = BOSS_ARENA.x + Math.cos(ang) * 18;
      const bz = BOSS_ARENA.z + Math.sin(ang) * 18;
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.45, 1.8, 8), brazierIron);
      stand.position.set(bx, arenaY + 0.9, bz);
      stand.castShadow = true;
      this.landmarksGroup.add(stand);

      const flame = new THREE.Mesh(new THREE.DodecahedronGeometry(0.58, 0), emberMat);
      flame.position.set(bx, arenaY + 2.05, bz);
      this.landmarksGroup.add(flame);

      const light = new THREE.PointLight(0xff8432, 0, 22, 1.5);
      light.position.set(bx, arenaY + 2.8, bz);
      this.landmarksGroup.add(light);
      this.keepBraziers.push({ light, x: bx, z: bz });
    }

    // Grand 3D Vermilion Torii Gate leading into Boss Keep
    const bossTorii = this.propsKit.createToriiGate(1.38);
    bossTorii.position.set(BOSS_ARENA.gateX, gateY - 0.1, BOSS_ARENA.gateZ);
    bossTorii.rotation.y = Math.PI * 0.25;
    this.landmarksGroup.add(bossTorii);

    // 3D Ceremonial Torii Gates framing each bridge approach cleanly!
    const sightlineGates = [
      { x: -56, z: -2, rot: 0, scale: 1.08 },
      { x: 28, z: 48, rot: Math.PI / 2, scale: 1.08 },
      { x: 27, z: -64, rot: Math.PI / 2, scale: 1.12 },
    ];
    for (const g of sightlineGates) {
      const mesh = this.propsKit.createToriiGate(g.scale);
      mesh.position.set(g.x, getTerrainHeight(g.x, g.z) - 0.1, g.z);
      mesh.rotation.y = g.rot;
      this.landmarksGroup.add(mesh);
    }
  }

  public update(playerX: number, playerZ: number, timeSeconds: number, cameraPos: THREE.Vector3): void {
    // Animate flowing GLSL river water!
    this.waterMaterial.uniforms.uTime.value = timeSeconds;

    // Pulse boss fog barrier
    if (this.bossSealed && this.bossSealWall) {
      this.bossSealWall.material.opacity = 0.28 + Math.sin(timeSeconds * 4.5) * 0.1;
    }

    // Budgeted Brazier PointLights: only activate the 2 closest braziers within 36m of player!
    const nearKeep = Math.hypot(playerX - BOSS_ARENA.x, playerZ - BOSS_ARENA.z) < 42;
    for (let i = 0; i < this.keepBraziers.length; i++) {
      const b = this.keepBraziers[i];
      if (!nearKeep) {
        b.light.intensity = 0;
      } else {
        const d = Math.hypot(playerX - b.x, playerZ - b.z);
        b.light.intensity = d < 32 ? 2.6 + Math.sin(timeSeconds * 8.5 + i * 2.1) * 0.55 : 0;
      }
    }

    // Foreground Occlusion Fade: smoothly fade any 3D tree/house blocking camera-to-player sightline!
    this.updateOcclusion(playerX, playerZ, cameraPos);

    const pcx = Math.floor(playerX / CHUNK_SIZE);
    const pcz = Math.floor(playerZ / CHUNK_SIZE);
    if (pcx === this.lastPlayerChunkX && pcz === this.lastPlayerChunkZ) {
      return;
    }
    this.lastPlayerChunkX = pcx;
    this.lastPlayerChunkZ = pcz;

    const needed = new Set<string>();
    for (let dx = -ACTIVE_CHUNK_RADIUS; dx <= ACTIVE_CHUNK_RADIUS; dx++) {
      for (let dz = -ACTIVE_CHUNK_RADIUS; dz <= ACTIVE_CHUNK_RADIUS; dz++) {
        const cx = pcx + dx;
        const cz = pcz + dz;
        const key = `${cx},${cz}`;
        needed.add(key);
        if (!this.chunks.has(key)) {
          this.loadChunk(cx, cz, key);
        }
      }
    }

    for (const [key, chunk] of this.chunks.entries()) {
      if (!needed.has(key)) {
        this.unloadChunk(chunk);
        this.chunks.delete(key);
      }
    }
  }

  private updateOcclusion(px: number, pz: number, camPos: THREE.Vector3): void {
    const segX = camPos.x - px;
    const segZ = camPos.z - pz;
    const segLenSq = segX * segX + segZ * segZ || 1;

    for (const chunk of this.chunks.values()) {
      for (const occ of chunk.occluders) {
        const ox = occ.x - px;
        const oz = occ.z - pz;
        // Project prop onto 2D segment from player to camera
        const t = (ox * segX + oz * segZ) / segLenSq;
        let blocked = false;
        if (t > 0.06 && t < 0.88) {
          const closestX = px + segX * t;
          const closestZ = pz + segZ * t;
          const perpDist = Math.hypot(occ.x - closestX, occ.z - closestZ);
          if (perpDist < occ.radius + 1.65) {
            blocked = true;
          }
        }

        const targetOp = blocked ? 0.28 : 1.0;
        if (Math.abs(occ.currentOpacity - targetOp) > 0.015) {
          occ.currentOpacity += (targetOp - occ.currentOpacity) * 0.18;
          const isTrans = occ.currentOpacity < 0.96;
          for (const m of occ.fadeMaterials) {
            if (m.transparent !== isTrans) {
              m.transparent = isTrans;
              m.depthWrite = !isTrans;
              m.needsUpdate = true;
            }
            m.opacity = occ.currentOpacity;
          }
        }
      }
    }
  }

  private loadChunk(cx: number, cz: number, key: string): void {
    const group = new THREE.Group();
    const disposables: Array<{ dispose: () => void }> = [];
    const occluders: OccluderHandle[] = [];

    const worldCenterX = (cx + 0.5) * CHUNK_SIZE;
    const worldCenterZ = (cz + 0.5) * CHUNK_SIZE;
    const dominantBiome = getBiomeAt(worldCenterX, worldCenterZ);

    // 1. Heightmapped 3D Ground Mesh with continuous analytical normals (zero chunk seams!)
    const segs = 18;
    const geo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    const normAttr = geo.attributes.normal as THREE.BufferAttribute;
    const colors = new Float32Array(posAttr.count * 3);
    const col = new THREE.Color();
    let hasWater = false;

    for (let i = 0; i < posAttr.count; i++) {
      const lx = posAttr.getX(i);
      const lz = posAttr.getZ(i);
      const wx = worldCenterX + lx;
      const wz = worldCenterZ + lz;
      const h = getGroundMeshHeight(wx, wz);
      posAttr.setY(i, h);

      // Continuous world-space normal eliminates lighting seam at chunk edges!
      const [nx, ny, nz] = getGroundNormal(wx, wz);
      normAttr.setXYZ(i, nx, ny, nz);

      const river = getRiverMask(wx, wz);
      if (river > 0.35) hasWater = true;

      const localBiome = getBiomeAt(wx, wz);
      if (localBiome === 'bamboo') col.setHex(0xcbe0be);
      else if (localBiome === 'maple') col.setHex(0xe8c4b0);
      else if (localBiome === 'village') col.setHex(0xc8b2a6);
      else col.setHex(0xc8d2de);

      const shade = 0.88 + Math.max(-0.18, Math.min(0.18, h * 0.04));
      col.multiplyScalar(shade * (1 - river * 0.45));

      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    disposables.push(geo);

    const groundMesh = new THREE.Mesh(geo, this.groundMaterials[dominantBiome]);
    groundMesh.position.set(worldCenterX, 0, worldCenterZ);
    groundMesh.receiveShadow = true;
    group.add(groundMesh);

    // 2. Animated GLSL Flowing River Water
    if (hasWater) {
      const wGeo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE);
      wGeo.rotateX(-Math.PI / 2);
      disposables.push(wGeo);
      const waterMesh = new THREE.Mesh(wGeo, this.waterMaterial);
      waterMesh.position.set(worldCenterX, -0.58, worldCenterZ);
      group.add(waterMesh);
    }

    // 3. Deterministic True 3D Biome Flora & Japanese Architecture
    const chunkSeed = (cx * 73856093) ^ (cz * 19349663) ^ WORLD_SEED;
    const rand = createSeededRandom(chunkSeed);
    const propCount =
      dominantBiome === 'bamboo' ? 20 : dominantBiome === 'maple' ? 16 : dominantBiome === 'village' ? 14 : 13;

    for (let i = 0; i < propCount; i++) {
      const wx = worldCenterX + (rand() - 0.5) * (CHUNK_SIZE - 4);
      const wz = worldCenterZ + (rand() - 0.5) * (CHUNK_SIZE - 4);

      if (isDeepWater(wx, wz) || getRiverMask(wx, wz) > 0.25) continue;
      if (getBridgeDeckHeight(wx, wz) !== null) continue;
      if (this.isInsideProtectedClearing(wx, wz)) continue;

      const localBiome = getBiomeAt(wx, wz);
      const pick = this.pickBiomeProp(localBiome, rand());
      const wy = getGroundMeshHeight(wx, wz);
      const scaleJitter = 0.85 + rand() * 0.32;

      let obj: THREE.Group;
      let fadeMats: THREE.MeshToonMaterial[] = [];

      switch (pick.id) {
        case 'maple_tree': {
          const res = this.propsKit.createMapleTree(rand);
          obj = res.group;
          fadeMats = res.fadeMats;
          break;
        }
        case 'bamboo_cluster': {
          const res = this.propsKit.createBambooCluster(rand);
          obj = res.group;
          fadeMats = res.fadeMats;
          break;
        }
        case 'burnt_tree': {
          const res = this.propsKit.createBurntTree(rand);
          obj = res.group;
          fadeMats = res.fadeMats;
          break;
        }
        case 'mountain_pine': {
          const res = this.propsKit.createMountainPine(rand);
          obj = res.group;
          fadeMats = res.fadeMats;
          break;
        }
        case 'ruined_house': {
          const res = this.propsKit.createRuinedHouse();
          obj = res.group;
          fadeMats = res.fadeMats;
          break;
        }
        case 'stone_lantern':
          obj = this.propsKit.createStoneLantern();
          break;
        case 'torii_gate':
          obj = this.propsKit.createToriiGate(0.92);
          break;
        case 'battlefield_relic':
          obj = this.propsKit.createBattlefieldRelic();
          break;
        default:
          obj = this.propsKit.createMossyBoulder(rand);
          break;
      }

      obj.position.set(wx, wy - 0.08, wz);
      obj.rotation.y = rand() * Math.PI * 2;
      obj.scale.setScalar(scaleJitter);
      group.add(obj);

      for (const fm of fadeMats) disposables.push(fm);

      if (fadeMats.length > 0) {
        occluders.push({
          x: wx,
          z: wz,
          radius: pick.occludeRadius * scaleJitter,
          height: 4.5,
          fadeMaterials: fadeMats,
          currentOpacity: 1.0,
        });
      }

      if (pick.colliderRadius > 0) {
        this.spatialHash.insert({
          id: `${key}_p_${i}`,
          x: wx,
          z: wz,
          radius: pick.colliderRadius * scaleJitter,
          chunkKey: key,
        });
      }
    }

    this.scene.add(group);
    this.chunks.set(key, { key, cx, cz, group, occluders, disposables });
  }

  private pickBiomeProp(
    biome: BiomeId,
    r: number
  ): { id: string; colliderRadius: number; occludeRadius: number } {
    if (biome === 'bamboo') {
      if (r < 0.60) return { id: 'bamboo_cluster', colliderRadius: 0.85, occludeRadius: 1.4 };
      if (r < 0.78) return { id: 'mossy_boulder', colliderRadius: 1.25, occludeRadius: 0 };
      if (r < 0.90) return { id: 'stone_lantern', colliderRadius: 0.65, occludeRadius: 0 };
      return { id: 'maple_tree', colliderRadius: 0.9, occludeRadius: 2.2 };
    }
    if (biome === 'village') {
      if (r < 0.28) return { id: 'ruined_house', colliderRadius: 2.6, occludeRadius: 3.1 };
      if (r < 0.62) return { id: 'burnt_tree', colliderRadius: 0.85, occludeRadius: 1.4 };
      if (r < 0.82) return { id: 'battlefield_relic', colliderRadius: 0.9, occludeRadius: 0 };
      return { id: 'mossy_boulder', colliderRadius: 1.2, occludeRadius: 0 };
    }
    if (biome === 'maple') {
      if (r < 0.56) return { id: 'maple_tree', colliderRadius: 0.95, occludeRadius: 2.2 };
      if (r < 0.76) return { id: 'battlefield_relic', colliderRadius: 0.9, occludeRadius: 0 };
      if (r < 0.91) return { id: 'mossy_boulder', colliderRadius: 1.25, occludeRadius: 0 };
      return { id: 'stone_lantern', colliderRadius: 0.65, occludeRadius: 0 };
    }
    if (r < 0.44) return { id: 'mountain_pine', colliderRadius: 0.95, occludeRadius: 2.0 };
    if (r < 0.68) return { id: 'stone_lantern', colliderRadius: 0.65, occludeRadius: 0 };
    if (r < 0.86) return { id: 'mossy_boulder', colliderRadius: 1.3, occludeRadius: 0 };
    return { id: 'torii_gate', colliderRadius: 0, occludeRadius: 0 };
  }

  private isInsideProtectedClearing(x: number, z: number): boolean {
    if (Math.hypot(x - BOSS_ARENA.x, z - BOSS_ARENA.z) < BOSS_ARENA.radius + 7) return true;
    if (Math.hypot(x - BOSS_ARENA.gateX, z - BOSS_ARENA.gateZ) < 10) return true;

    for (const s of SHRINES) {
      if (Math.hypot(x - s.x, z - s.z) < 9.5) return true;
    }
    for (const c of CAMPS) {
      if (Math.hypot(x - c.x, z - c.z) < c.radius + 2.5) return true;
    }
    for (const ch of CHESTS) {
      if (Math.hypot(x - ch.x, z - ch.z) < 5.5) return true;
    }
    for (const b of BRIDGES) {
      if (Math.hypot(x - b.x, z - b.z) < 14) return true;
    }
    return false;
  }

  private unloadChunk(chunk: LoadedChunk): void {
    this.scene.remove(chunk.group);
    this.spatialHash.removeChunk(chunk.key);
    for (const d of chunk.disposables) {
      d.dispose();
    }
  }

  public getActiveChunkCount(): number {
    return this.chunks.size;
  }
}
