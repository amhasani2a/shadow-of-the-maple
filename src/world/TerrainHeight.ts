import { createNoise2D } from 'simplex-noise';
import {
  BOSS_ARENA,
  BRIDGES,
  CAMPS,
  CHESTS,
  createSeededRandom,
  getBiomeAt,
  getRiverCenterX,
  getRiverCenterZ,
  SHRINES,
  WORLD_SEED,
} from './WorldConfig';

const elevNoise1 = createNoise2D(createSeededRandom(WORLD_SEED + 101));
const elevNoise2 = createNoise2D(createSeededRandom(WORLD_SEED + 202));

/**
 * Signed river channel depth mask using exact shared meandering centerlines
 */
export function getRiverMask(x: number, z: number): number {
  const distEW = Math.abs(z - getRiverCenterZ(x));
  const distNS = Math.abs(x - getRiverCenterX(z));
  const d = Math.min(distEW, distNS);
  if (Math.hypot(x - BOSS_ARENA.x, z - BOSS_ARENA.z) < 42) return 0;
  if (d >= 7.5) return 0;
  const t = 1 - d / 7.5;
  return t * t * (3 - 2 * t);
}

/**
 * Returns bridge deck height smoothly meeting both riverbanks if standing on a bridge
 */
export function getBridgeDeckHeight(x: number, z: number): number | null {
  for (const b of BRIDGES) {
    const dx = x - b.x;
    const dz = z - b.z;
    const cos = Math.cos(-b.rotationY);
    const sin = Math.sin(-b.rotationY);
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    if (Math.abs(lx) <= b.width * 0.54 && Math.abs(lz) <= b.length * 0.53) {
      const archT = Math.cos((lz / (b.length * 0.53)) * (Math.PI * 0.5));
      return 0.92 + archT * 1.55;
    }
  }
  return null;
}

/**
 * Ground terrain height (WITHOUT bridge deck) — used for continuous seamless chunk mesh vertices & normals!
 */
export function getGroundMeshHeight(x: number, z: number): number {
  let h =
    elevNoise1(x * 0.011, z * 0.011) * 2.4 +
    elevNoise2(x * 0.034, z * 0.034) * 0.65;

  const keepDist = Math.hypot(x - BOSS_ARENA.x, z - BOSS_ARENA.z);
  const keepBoost = Math.max(0, 1 - keepDist / 95);
  h += keepBoost * keepBoost * 5.2;

  if (keepDist < 34) {
    const flatT = Math.max(0, Math.min(1, (34 - keepDist) / 10));
    const smooth = flatT * flatT * (3 - 2 * flatT);
    return h * (1 - smooth) + 5.6 * smooth;
  }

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

  // Smooth bridge bank approach aprons so bridge ends NEVER float above banks!
  for (const b of BRIDGES) {
    const dx = x - b.x;
    const dz = z - b.z;
    const cos = Math.cos(-b.rotationY);
    const sin = Math.sin(-b.rotationY);
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    const absZ = Math.abs(lz);
    if (Math.abs(lx) < b.width * 0.9 && absZ >= b.length * 0.42 && absZ <= b.length * 0.82) {
      const t = 1 - Math.abs(absZ - b.length * 0.56) / (b.length * 0.26);
      const sm = Math.max(0, Math.min(1, t));
      h = h * (1 - sm) + 0.68 * sm;
    }
  }

  const river = getRiverMask(x, z);
  if (river > 0.01) {
    h = h * (1 - river) + (-1.45) * river;
  }

  return h;
}

/**
 * Walkable elevation (includes arched 3D bridge decks!)
 */
export function getTerrainHeight(x: number, z: number): number {
  const bridgeH = getBridgeDeckHeight(x, z);
  if (bridgeH !== null) return bridgeH;
  return getGroundMeshHeight(x, z);
}

/**
 * Continuous analytical central-difference terrain normal (eliminates chunk seam lighting breaks!)
 */
export function getGroundNormal(x: number, z: number): [number, number, number] {
  const eps = 0.65;
  const hL = getGroundMeshHeight(x - eps, z);
  const hR = getGroundMeshHeight(x + eps, z);
  const hD = getGroundMeshHeight(x, z - eps);
  const hU = getGroundMeshHeight(x, z + eps);
  const nx = hL - hR;
  const ny = 2 * eps;
  const nz = hD - hU;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

export function getFootstepSurface(x: number, z: number): 'dirt' | 'wood' | 'stone' {
  if (getBridgeDeckHeight(x, z) !== null) return 'wood';
  const biome = getBiomeAt(x, z);
  if (biome === 'shrine') return 'stone';
  return 'dirt';
}

export function isDeepWater(x: number, z: number): boolean {
  if (getBridgeDeckHeight(x, z) !== null) return false;
  return getRiverMask(x, z) > 0.58;
}
