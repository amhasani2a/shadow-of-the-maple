import * as THREE from 'three';
import type { LoadedAssets } from '../engine/AssetLoader';
import { createHD2DSpriteMesh } from '../engine/Shaders';
import type { BiomeId } from '../types';
import { SpatialHash } from './SpatialHash';
import { getBridgeDeckHeight, getRiverMask, getTerrainHeight, isDeepWater } from './TerrainHeight';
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
  billboards: THREE.Mesh[];
  disposables: Array<{ dispose: () => void }>;
}

/**
 * Deterministic Chunk Streaming Manager for the Open World.
 * Keeps only a 5x5 grid of chunks around the player in GPU memory and SpatialHash,
 * sustaining rock-solid 60 FPS across all 4 interconnected Japanese biomes.
 */
export class ChunkManager {
  private readonly chunks = new Map<string, LoadedChunk>();
  private readonly groundMaterials: Record<BiomeId, THREE.MeshStandardMaterial>;
  private readonly waterMaterial: THREE.MeshStandardMaterial;
  private readonly landmarksGroup = new THREE.Group();
  private readonly keepBraziers: THREE.PointLight[] = [];

  private lastPlayerChunkX = Number.NaN;
  private lastPlayerChunkZ = Number.NaN;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly assets: LoadedAssets,
    public readonly spatialHash: SpatialHash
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

    this.waterMaterial = new THREE.MeshStandardMaterial({
      color: 0x1b3742,
      roughness: 0.22,
      metalness: 0.35,
      transparent: true,
      opacity: 0.84,
    });

    this.buildPermanentLandmarks();
    this.scene.add(this.landmarksGroup);
  }

  private buildPermanentLandmarks(): void {
    // 1. Handcrafted 3D Arched Japanese Wooden Bridges spanning the valley river
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x5c3c24, roughness: 0.88 });
    const railRedMat = new THREE.MeshStandardMaterial({ color: 0xa8281a, roughness: 0.72 });
    const postGoldMat = new THREE.MeshStandardMaterial({ color: 0xd4a64a, roughness: 0.45, metalness: 0.55 });

    for (const b of BRIDGES) {
      const bridgeGroup = new THREE.Group();
      bridgeGroup.position.set(b.x, 0, b.z);
      bridgeGroup.rotation.y = b.rotationY;

      const planks = 14;
      const stepLen = b.length / planks;
      for (let i = 0; i < planks; i++) {
        const lz = -b.length * 0.5 + (i + 0.5) * stepLen;
        const archT = Math.cos((lz / (b.length * 0.52)) * (Math.PI * 0.5));
        const y = 0.65 + archT * 1.45;
        const plank = new THREE.Mesh(new THREE.BoxGeometry(b.width, 0.24, stepLen * 0.92), woodMat);
        plank.position.set(0, y - 0.12, lz);
        plank.receiveShadow = true;
        plank.castShadow = true;
        bridgeGroup.add(plank);
      }

      // Vermilion bridge side rails & ornate golden Giboshi pillar caps
      for (const side of [-1, 1]) {
        const railX = side * (b.width * 0.46);
        for (let i = 0; i <= 4; i++) {
          const lz = -b.length * 0.46 + (i / 4) * b.length * 0.92;
          const archT = Math.cos((lz / (b.length * 0.52)) * (Math.PI * 0.5));
          const y = 0.65 + archT * 1.45;
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.26, 1.35, 0.26), railRedMat);
          post.position.set(railX, y + 0.62, lz);
          post.castShadow = true;
          bridgeGroup.add(post);

          const cap = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), postGoldMat);
          cap.position.set(railX, y + 1.34, lz);
          bridgeGroup.add(cap);
        }

        // Top handrail beam segments
        for (let i = 0; i < 4; i++) {
          const z1 = -b.length * 0.46 + (i / 4) * b.length * 0.92;
          const z2 = -b.length * 0.46 + ((i + 1) / 4) * b.length * 0.92;
          const y1 = 0.65 + Math.cos((z1 / (b.length * 0.52)) * (Math.PI * 0.5)) * 1.45 + 1.1;
          const y2 = 0.65 + Math.cos((z2 / (b.length * 0.52)) * (Math.PI * 0.5)) * 1.45 + 1.1;
          const segLen = Math.hypot(z2 - z1, y2 - y1);
          const bar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, segLen), railRedMat);
          bar.position.set(railX, (y1 + y2) * 0.5, (z1 + z2) * 0.5);
          bar.rotation.x = -Math.atan2(y2 - y1, z2 - z1);
          bar.castShadow = true;
          bridgeGroup.add(bar);
        }
      }

      this.landmarksGroup.add(bridgeGroup);
    }

    // 2. Mountain Keep Boss Arena: Carved stone boundary ring, Grand Vermilion Torii Gate, and 4 War Braziers
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x5c605c, roughness: 0.9 });
    const brazierIron = new THREE.MeshStandardMaterial({ color: 0x242628, roughness: 0.65, metalness: 0.5 });
    const emberMat = new THREE.MeshBasicMaterial({ color: 0xff9a34 });

    const arenaY = getTerrainHeight(BOSS_ARENA.x, BOSS_ARENA.z);
    const pillarCount = 12;
    for (let i = 0; i < pillarCount; i++) {
      const ang = (i / pillarCount) * Math.PI * 2;
      // Leave wide ceremonial entrance facing South-West (toward gateX/gateZ)
      const normAng = Math.atan2(Math.sin(ang - Math.PI * 0.75), Math.cos(ang - Math.PI * 0.75));
      if (Math.abs(normAng) < 0.48) continue;

      const px = BOSS_ARENA.x + Math.cos(ang) * (BOSS_ARENA.radius + 1.5);
      const pz = BOSS_ARENA.z + Math.sin(ang) * (BOSS_ARENA.radius + 1.5);
      const py = getTerrainHeight(px, pz);

      const pillar = new THREE.Mesh(new THREE.BoxGeometry(2.2, 4.4, 2.2), stoneMat);
      pillar.position.set(px, py + 2.0, pz);
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      this.landmarksGroup.add(pillar);

      this.spatialHash.insert({
        id: `keep_pillar_${i}`,
        x: px,
        z: pz,
        radius: 1.45,
        chunkKey: 'permanent',
      });
    }

    // 4 Corner War Braziers with live flickering firelights around Kurogane's Arena!
    const brazierAngles = [0.25, Math.PI * 0.5 + 0.25, Math.PI + 0.25, Math.PI * 1.5 + 0.25];
    for (const ang of brazierAngles) {
      const bx = BOSS_ARENA.x + Math.cos(ang) * 18;
      const bz = BOSS_ARENA.z + Math.sin(ang) * 18;
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.45, 1.8, 8), brazierIron);
      stand.position.set(bx, arenaY + 0.9, bz);
      stand.castShadow = true;
      this.landmarksGroup.add(stand);

      const flame = new THREE.Mesh(new THREE.DodecahedronGeometry(0.55, 0), emberMat);
      flame.position.set(bx, arenaY + 2.0, bz);
      this.landmarksGroup.add(flame);

      const light = new THREE.PointLight(0xff8432, 3.2, 22, 1.5);
      light.position.set(bx, arenaY + 2.8, bz);
      this.landmarksGroup.add(light);
      this.keepBraziers.push(light);
    }

    // Grand Entry Torii Gate leading into Boss Keep
    if (this.assets.propTextures.torii_gate) {
      const torii = createHD2DSpriteMesh(this.assets.propTextures.torii_gate, 11.5, 11.5);
      const gy = getTerrainHeight(BOSS_ARENA.gateX, BOSS_ARENA.gateZ);
      torii.position.set(BOSS_ARENA.gateX, gy - 0.15, BOSS_ARENA.gateZ);
      this.landmarksGroup.add(torii);
    }

    // Ceremonial Torii Gates at biome border approaches for clear visual sightlines!
    const sightlineGates = [
      { x: -56, z: 2, scale: 8.8 },
      { x: 26, z: 48, scale: 8.8 },
      { x: 40, z: -64, scale: 9.2 },
    ];
    for (const g of sightlineGates) {
      if (!this.assets.propTextures.torii_gate) continue;
      const mesh = createHD2DSpriteMesh(this.assets.propTextures.torii_gate, g.scale, g.scale);
      mesh.position.set(g.x, getTerrainHeight(g.x, g.z) - 0.1, g.z);
      this.landmarksGroup.add(mesh);
    }
  }

  public update(playerX: number, playerZ: number, timeSeconds: number): void {
    // Flicker boss arena fire braziers
    for (let i = 0; i < this.keepBraziers.length; i++) {
      this.keepBraziers[i].intensity = 2.8 + Math.sin(timeSeconds * 8.5 + i * 2.1) * 0.65;
    }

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

    // Stream out & dispose distant chunks cleanly
    for (const [key, chunk] of this.chunks.entries()) {
      if (!needed.has(key)) {
        this.unloadChunk(chunk);
        this.chunks.delete(key);
      }
    }
  }

  private loadChunk(cx: number, cz: number, key: string): void {
    const group = new THREE.Group();
    const disposables: Array<{ dispose: () => void }> = [];
    const billboards: THREE.Mesh[] = [];

    const worldCenterX = (cx + 0.5) * CHUNK_SIZE;
    const worldCenterZ = (cz + 0.5) * CHUNK_SIZE;
    const dominantBiome = getBiomeAt(worldCenterX, worldCenterZ);

    // 1. Heightmapped 3D Ground Mesh with smooth vertex color biome tinting & river darkening
    const segs = 18;
    const geo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(posAttr.count * 3);
    const col = new THREE.Color();
    let hasWater = false;

    for (let i = 0; i < posAttr.count; i++) {
      const lx = posAttr.getX(i);
      const lz = posAttr.getZ(i);
      const wx = worldCenterX + lx;
      const wz = worldCenterZ + lz;
      const h = getTerrainHeight(wx, wz);
      posAttr.setY(i, h);

      const river = getRiverMask(wx, wz);
      if (river > 0.35) hasWater = true;

      const localBiome = getBiomeAt(wx, wz);
      if (localBiome === 'bamboo') col.setHex(0xcbe0be);
      else if (localBiome === 'maple') col.setHex(0xe8c4b0);
      else if (localBiome === 'village') col.setHex(0xc4b0a4);
      else col.setHex(0xc8d2de);

      // Subtle height shading + wet riverbank darkening
      const shade = 0.88 + Math.max(-0.18, Math.min(0.18, h * 0.04));
      col.multiplyScalar(shade * (1 - river * 0.42));

      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    disposables.push(geo);

    const groundMesh = new THREE.Mesh(geo, this.groundMaterials[dominantBiome]);
    groundMesh.position.set(worldCenterX, 0, worldCenterZ);
    groundMesh.receiveShadow = true;
    group.add(groundMesh);

    // 2. River water sheet if river traverses this chunk
    if (hasWater) {
      const wGeo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE);
      wGeo.rotateX(-Math.PI / 2);
      disposables.push(wGeo);
      const waterMesh = new THREE.Mesh(wGeo, this.waterMaterial);
      waterMesh.position.set(worldCenterX, -0.58, worldCenterZ);
      waterMesh.receiveShadow = true;
      group.add(waterMesh);
    }

    // 3. Deterministic Biome Props (HD-2D upright sprites with silhouette shadows & SpatialHash collision)
    const chunkSeed = (cx * 73856093) ^ (cz * 19349663) ^ WORLD_SEED;
    const rand = createSeededRandom(chunkSeed);
    const propCount = dominantBiome === 'bamboo' ? 22 : dominantBiome === 'maple' ? 18 : dominantBiome === 'village' ? 15 : 14;

    for (let i = 0; i < propCount; i++) {
      const wx = worldCenterX + (rand() - 0.5) * (CHUNK_SIZE - 3);
      const wz = worldCenterZ + (rand() - 0.5) * (CHUNK_SIZE - 3);

      // Keep river, bridges, shrines, camps, chests, and boss arena unobstructed!
      if (isDeepWater(wx, wz) || getRiverMask(wx, wz) > 0.25) continue;
      if (getBridgeDeckHeight(wx, wz) !== null) continue;
      if (this.isInsideProtectedClearing(wx, wz)) continue;

      const localBiome = getBiomeAt(wx, wz);
      const pick = this.pickBiomeProp(localBiome, rand());
      const tex = this.assets.propTextures[pick.id];
      if (!tex) continue;

      const scaleJitter = 0.85 + rand() * 0.35;
      const w = pick.size * scaleJitter;
      const h = pick.size * scaleJitter;
      const mesh = createHD2DSpriteMesh(tex, w, h);
      const wy = getTerrainHeight(wx, wz);
      mesh.position.set(wx, wy - 0.12, wz);

      // Slight random horizontal flip for organic hand-painted variety
      if (rand() > 0.5) mesh.scale.x = -1;

      group.add(mesh);
      billboards.push(mesh);
      disposables.push(mesh.geometry, mesh.material);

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
    this.chunks.set(key, { key, cx, cz, group, billboards, disposables });
  }

  private pickBiomeProp(
    biome: BiomeId,
    r: number
  ): { id: string; size: number; colliderRadius: number } {
    if (biome === 'bamboo') {
      if (r < 0.62) return { id: 'bamboo_cluster', size: 7.4, colliderRadius: 0.95 };
      if (r < 0.78) return { id: 'mossy_boulder', size: 3.1, colliderRadius: 1.15 };
      if (r < 0.90) return { id: 'stone_lantern', size: 3.0, colliderRadius: 0.65 };
      return { id: 'maple_tree', size: 6.8, colliderRadius: 1.0 };
    }
    if (biome === 'village') {
      if (r < 0.28) return { id: 'ruined_house', size: 8.6, colliderRadius: 2.5 };
      if (r < 0.64) return { id: 'burnt_tree', size: 7.0, colliderRadius: 0.95 };
      if (r < 0.82) return { id: 'battlefield_relic', size: 3.2, colliderRadius: 0.8 };
      return { id: 'mossy_boulder', size: 3.0, colliderRadius: 1.0 };
    }
    if (biome === 'maple') {
      if (r < 0.58) return { id: 'maple_tree', size: 7.6, colliderRadius: 1.05 };
      if (r < 0.78) return { id: 'battlefield_relic', size: 3.3, colliderRadius: 0.8 };
      if (r < 0.92) return { id: 'mossy_boulder', size: 3.2, colliderRadius: 1.1 };
      return { id: 'stone_lantern', size: 3.0, colliderRadius: 0.65 };
    }
    // Mountain Shrine & Keep
    if (r < 0.44) return { id: 'mountain_pine', size: 7.6, colliderRadius: 1.05 };
    if (r < 0.66) return { id: 'stone_lantern', size: 3.2, colliderRadius: 0.65 };
    if (r < 0.84) return { id: 'mossy_boulder', size: 3.4, colliderRadius: 1.2 };
    return { id: 'torii_gate', size: 7.8, colliderRadius: 0 };
  }

  private isInsideProtectedClearing(x: number, z: number): boolean {
    if (Math.hypot(x - BOSS_ARENA.x, z - BOSS_ARENA.z) < BOSS_ARENA.radius + 7) return true;
    if (Math.hypot(x - BOSS_ARENA.gateX, z - BOSS_ARENA.gateZ) < 9) return true;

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
      if (Math.hypot(x - b.x, z - b.z) < 13) return true;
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
