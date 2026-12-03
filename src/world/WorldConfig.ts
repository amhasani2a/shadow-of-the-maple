import { createNoise2D } from 'simplex-noise';
import type { BiomeId, CampDef, ChestDef, ShrineDef } from '../types';

export const WORLD_SEED = 1600; // Year of Sekigahara
export const WORLD_HALF_EXTENT = 195;
export const CHUNK_SIZE = 46;
export const ACTIVE_CHUNK_RADIUS = 1; // 3x3 active chunks (138m x 138m -> fast 60+ FPS)

export function createSeededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const biomeWarpNoise = createNoise2D(createSeededRandom(WORLD_SEED + 77));

/**
 * Exact meandering river centerlines — shared by TerrainHeight, Bridges, AND Minimap/WorldMap
 * so every single bridge sits mathematically DEAD CENTER over the water!
 */
export function getRiverCenterZ(x: number): number {
  return -12 + Math.sin(x * 0.032) * 5.2;
}

export function getRiverCenterX(z: number): number {
  return 14 + Math.cos(z * 0.028) * 5.0;
}

export function getBiomeAt(x: number, z: number): BiomeId {
  const warpX = biomeWarpNoise(x * 0.009, z * 0.009) * 18;
  const warpZ = biomeWarpNoise(x * 0.009 + 50, z * 0.009 - 35) * 18;
  const wx = x + warpX;
  const wz = z + warpZ;

  if (Math.hypot(x - BOSS_ARENA.x, z - BOSS_ARENA.z) < 42) return 'shrine';
  if (Math.hypot(x + 54, z - 56) < 28) return 'bamboo';

  if (wx >= 14 && wz <= -12) return 'shrine';
  if (wx < 14 && wz <= -12) return 'maple';
  if (wx >= 14 && wz > -12) return 'village';
  return 'bamboo';
}

export const BOSS_ARENA = {
  x: 108,
  z: -108,
  radius: 26,
  gateX: 84,
  gateZ: -84,
};

export interface BridgeDef {
  id: string;
  x: number;
  z: number;
  length: number;
  width: number;
  rotationY: number;
}

/**
 * Hand-placed 3D Arched Japanese Wooden Bridges mathematically anchored to the EXACT
 * meandering river centerlines (all 3 bridges span water cleanly bank-to-bank!).
 */
export const BRIDGES: BridgeDef[] = [
  {
    id: 'bridge_bamboo_maple',
    x: -56,
    z: Number(getRiverCenterZ(-56).toFixed(2)), // -17.07 (exact EW river centerline!)
    length: 20,
    width: 6.8,
    rotationY: 0,
  },
  {
    id: 'bridge_bamboo_village',
    x: Number(getRiverCenterX(48).toFixed(2)), // 15.12 (exact NS river centerline!)
    z: 48,
    length: 20,
    width: 6.8,
    rotationY: Math.PI / 2,
  },
  {
    id: 'bridge_maple_shrine',
    x: Number(getRiverCenterX(-64).toFixed(2)), // 12.90 (FIXED: exact NS river centerline!)
    z: -64,
    length: 20,
    width: 6.8,
    rotationY: Math.PI / 2,
  },
];

export const SHRINES: ShrineDef[] = [
  {
    id: 'shrine_bamboo',
    biome: 'bamboo',
    x: -54,
    z: 56,
    nameFa: 'معبد سکوت بامبو',
    nameEn: 'Bamboo Silence Shrine',
  },
  {
    id: 'shrine_village',
    biome: 'village',
    x: 64,
    z: 74,
    nameFa: 'آتشکده روستای سوخته',
    nameEn: 'Ashen Village Hearth',
  },
  {
    id: 'shrine_maple',
    biome: 'maple',
    x: -88,
    z: -74,
    nameFa: 'معبد تیغه افرای سرخ',
    nameEn: 'Crimson Maple Shrine',
  },
  {
    id: 'shrine_keep',
    biome: 'shrine',
    x: 60,
    z: -68,
    nameFa: 'دروازه صعود قلعه',
    nameEn: 'Keep Ascent Shrine',
  },
];

export const CAMPS: CampDef[] = [
  {
    id: 'camp_bamboo_outpost',
    biome: 'bamboo',
    x: -34,
    z: 24,
    radius: 14,
    nameFa: 'پاسگاه مه بامبو',
    nameEn: 'Misty Bamboo Outpost',
    enemies: [
      { type: 'ashigaru', dx: -4, dz: -2 },
      { type: 'ashigaru', dx: 4, dz: 2 },
      { type: 'archer', dx: 1, dz: -7 },
    ],
  },
  {
    id: 'camp_village_garrison',
    biome: 'village',
    x: 84,
    z: 30,
    radius: 17,
    nameFa: 'پادگان خاکستر روستا',
    nameEn: 'Scorched Village Garrison',
    miniBossNameFa: 'کاپیتان تیغ خاکستر',
    miniBossNameEn: 'Captain of the Ashen Blade',
    miniBossType: 'ronin',
    enemies: [
      { type: 'ronin', dx: 0, dz: 0 },
      { type: 'ashigaru', dx: -6, dz: 4 },
      { type: 'archer', dx: 7, dz: -5 },
      { type: 'ashigaru', dx: 5, dz: 6 },
    ],
  },
  {
    id: 'camp_maple_ridge',
    biome: 'maple',
    x: -66,
    z: -112,
    radius: 17,
    nameFa: 'اردوگاه میدان افرا',
    nameEn: 'Crimson Battlefield Camp',
    miniBossNameFa: 'سردار نیزه خونین',
    miniBossNameEn: 'Crimson Spear General',
    miniBossType: 'ashigaru',
    enemies: [
      { type: 'ashigaru', dx: 0, dz: 0 },
      { type: 'ronin', dx: -6, dz: -3 },
      { type: 'archer', dx: 7, dz: -6 },
      { type: 'archer', dx: -5, dz: 6 },
    ],
  },
  {
    id: 'camp_keep_gate',
    biome: 'shrine',
    x: 76,
    z: -86,
    radius: 15,
    nameFa: 'نگهبانان دروازه توری',
    nameEn: 'Torii Gatekeepers',
    miniBossNameFa: 'رونین محافظ دروازه',
    miniBossNameEn: 'Gatekeeper Ronin',
    miniBossType: 'ronin',
    enemies: [
      { type: 'ronin', dx: 0, dz: 0 },
      { type: 'ashigaru', dx: -5, dz: 4 },
      { type: 'archer', dx: 6, dz: 3 },
    ],
  },
];

export const CHESTS: ChestDef[] = [
  {
    id: 'chest_bamboo_1',
    biome: 'bamboo',
    x: -94,
    z: 22,
    upgradeType: 'attack',
    labelFa: 'طومار تیغه باد (+۱۸٪ قدرت شمشیر)',
    labelEn: 'Wind Edge Scroll (+18% Sword Damage)',
  },
  {
    id: 'chest_bamboo_2',
    biome: 'bamboo',
    x: -22,
    z: 74,
    upgradeType: 'parry',
    labelFa: 'طومار چشم آرام (+پنجره پَری دقیق)',
    labelEn: 'Calm Eye Scroll (+Parry Deflect Window)',
  },
  {
    id: 'chest_village_1',
    biome: 'village',
    x: 112,
    z: 62,
    upgradeType: 'vitality',
    labelFa: 'طومار جان آهنین (+۲۵ حداکثر جان)',
    labelEn: 'Iron Vitality Scroll (+25 Max HP)',
  },
  {
    id: 'chest_village_2',
    biome: 'village',
    x: 56,
    z: 8,
    upgradeType: 'gourd',
    labelFa: 'کدوی شفای کهن (+۱ اکسیر شفا)',
    labelEn: 'Ancient Gourd (+1 Healing Charge)',
  },
  {
    id: 'chest_maple_1',
    biome: 'maple',
    x: -116,
    z: -48,
    upgradeType: 'posture',
    labelFa: 'طومار کوه استوار (+۲۵ تعادل و استامینا)',
    labelEn: 'Steadfast Mountain Scroll (+25 Posture & Stamina)',
  },
  {
    id: 'chest_shrine_1',
    biome: 'shrine',
    x: 42,
    z: -118,
    upgradeType: 'attack',
    labelFa: 'طومار شمشیر افرای خونین (+۱۸٪ قدرت شمشیر)',
    labelEn: 'Crimson Maple Blade Scroll (+18% Sword Damage)',
  },
];
