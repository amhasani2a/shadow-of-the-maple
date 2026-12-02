import { createNoise2D } from 'simplex-noise';
import {
  BOSS_ARENA,
  BRIDGES,
  CAMPS,
  CHESTS,
  createSeededRandom,
  getBiomeAt,
  SHRINES,
  WORLD_SEED,
} from './WorldConfig';

const elevNoise1 = createNoise2D(createSeededRandom(WORLD_SEED + 101));
const elevNoise2 = createNoise2D(createSeededRandom(WORLD_SEED + 202));

/**
 * Signed distance to valley stream axes (forms a scenic cross-valley river bed spanned by wooden bridges)
 */
export function getRiverMask(x: number, z: number): number {
  const meanderZ = Math.sin(x * 0.032) * 5.2;
  const distEW = Math.abs(z - (-12 + meanderZ));

  const meanderX = Math.cos(z * 0.028) * 5.0;
  const distNS = Math.abs(x - (14 + meanderX));

  const d = Math.min(distEW, distNS);
  // Don't cut through Boss Arena or Shrine flat zones
  if (Math.hypot(x - BOSS_ARENA.x, z - BOSS_ARENA.z) < 42) return 0;
  if (d >= 7.5) return 0;
  const t = 1 - d / 7.5;
  return t * t * (3 - 2 * t);
}

/**
 * Checks if (x, z) is standing on one of the 3D wooden Japanese arched bridges
 */
export function getBridgeDeckHeight(x: number, z: number): number | null {
  for (const b of BRIDGES) {
    const dx = x - b.x;
    const dz = z - b.z;
    const cos = Math.cos(-b.rotationY);
    const sin = Math.sin(-b.rotationY);
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    if (Math.abs(lx) <= b.width * 0.54 && Math.abs(lz) <= b.length * 0.52) {
      const archT = Math.cos((lz / (b.length * 0.52)) * (Math.PI * 0.5));
      return 0.65 + archT * 1.45;
    }
  }
  return null;
}

/**
 * Deterministic heightmap elevation at any world (x, z).
 * Smoothly levels out Shrines, Enemy Camps, Chests, and the Boss Keep Terrace for clean HD-2D combat!
 */
export function getTerrainHeight(x: number, z: number): number {
  const bridgeH = getBridgeDeckHeight(x, z);
  if (bridgeH !== null) return bridgeH;

  // Base undulating hills via 2-octave simplex noise
  let h =
    elevNoise1(x * 0.011, z * 0.011) * 2.4 +
    elevNoise2(x * 0.034, z * 0.034) * 0.65;

  // Mountain Shrine & Keep rises majestically to the North-East!
  const keepDist = Math.hypot(x - BOSS_ARENA.x, z - BOSS_ARENA.z);
  const keepBoost = Math.max(0, 1 - keepDist / 95);
  h += keepBoost * keepBoost * 5.2;

  // Smoothly flatten Boss Arena terrace at a crisp elevated plateau
  if (keepDist < 34) {
    const flatT = Math.max(0, Math.min(1, (34 - keepDist) / 10));
    const smooth = flatT * flatT * (3 - 2 * flatT);
    h = h * (1 - smooth) + 5.6 * smooth;
    return h;
  }

  // Smoothly flatten around Shrines & Camps so combat arenas feel fair & readable
  for (const s of SHRINES) {
    const d = Math.hypot(x - s.x, z - s.z);
    if (d < 16) {
      const targetH = s.biome === 'shrine' ? 3.2 : 1.0;
      const t = Math.max(0, Math.min(1, (16 - d) / 8));
      const sm = t * t * (3 - 2 * t);
      h = h * (1 - sm) + targetH * sm;
    }
  }

  for (const c of CAMPS) {
    const d = Math.hypot(x - c.x, z - c.z);
    if (d < c.radius + 8) {
      const targetH = c.biome === 'shrine' ? 4.2 : 1.1;
      const t = Math.max(0, Math.min(1, (c.radius + 8 - d) / 9));
      const sm = t * t * (3 - 2 * t);
      h = h * (1 - sm) + targetH * sm;
    }
  }

  for (const ch of CHESTS) {
    const d = Math.hypot(x - ch.x, z - ch.z);
    if (d < 7) {
      const t = Math.max(0, Math.min(1, (7 - d) / 4));
      h = h * (1 - t * 0.6) + 1.0 * (t * 0.6);
    }
  }

  // Carve scenic river channel
  const river = getRiverMask(x, z);
  if (river > 0.01) {
    h = h * (1 - river) + (-1.35) * river;
  }

  return h;
}

/**
 * Returns acoustic ground surface for procedural footstep SFX!
 */
export function getFootstepSurface(x: number, z: number): 'dirt' | 'wood' | 'stone' {
  if (getBridgeDeckHeight(x, z) !== null) return 'wood';
  const biome = getBiomeAt(x, z);
  if (biome === 'shrine') return 'stone';
  return 'dirt';
}

/**
 * Checks if position is deep impassable river water (outside bridges)
 */
export function isDeepWater(x: number, z: number): boolean {
  if (getBridgeDeckHeight(x, z) !== null) return false;
  return getRiverMask(x, z) > 0.62;
}
