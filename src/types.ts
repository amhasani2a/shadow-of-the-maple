export type Lang = 'fa' | 'en';

export type BiomeId = 'bamboo' | 'village' | 'maple' | 'shrine';

export type SwordStance = 'wind' | 'stone';

export type PerilousType = 'none' | 'sweep' | 'thrust';

export type PlayerStateName =
  | 'IDLE'
  | 'MOVE'
  | 'SPRINT'
  | 'ATTACK_1'
  | 'ATTACK_2'
  | 'ATTACK_3'
  | 'HEAVY_ATTACK'
  | 'GUARD'
  | 'PARRY_SUCCESS'
  | 'DODGE'
  | 'EXECUTION'
  | 'HEAL'
  | 'KUNAI'
  | 'HURT'
  | 'STAGGERED'
  | 'DEAD';

export type EnemyArchetype = 'ashigaru' | 'ronin' | 'archer' | 'warlord';

export type EnemyStateName =
  | 'IDLE'
  | 'PATROL'
  | 'RETURNING'
  | 'APPROACH'
  | 'CIRCLE'
  | 'RETREAT'
  | 'GUARD'
  | 'WINDUP'
  | 'ATTACK'
  | 'RECOVER'
  | 'HURT'
  | 'STAGGERED'
  | 'PHASE_TRANSITION'
  | 'DEAD';

export interface Vec2 {
  x: number;
  z: number;
}

export interface CharacterManifestEntry {
  path: string;
  frameWidth: number;
  frameHeight: number;
  frameCount: number;
  atlasWidth: number;
  atlasHeight: number;
  anchor: { x: number; y: number };
  frames: Record<string, number>;
}

export interface PropManifestEntry {
  path: string;
  width: number;
  height: number;
  aspect: number;
  anchor: { x: number; y: number };
}

export interface AssetManifest {
  generatedAt: string;
  characters: Record<string, CharacterManifestEntry>;
  props: Record<string, PropManifestEntry>;
  textures: Record<string, { path: string; width: number; height: number }>;
  ui: Record<string, { path: string; width: number; height: number }>;
}

export interface ShrineDef {
  id: string;
  biome: BiomeId;
  x: number;
  z: number;
  nameFa: string;
  nameEn: string;
}

export interface CampDef {
  id: string;
  biome: BiomeId;
  x: number;
  z: number;
  radius: number;
  nameFa: string;
  nameEn: string;
  miniBossNameFa?: string;
  miniBossNameEn?: string;
  miniBossType?: EnemyArchetype;
  enemies: Array<{ type: EnemyArchetype; dx: number; dz: number }>;
}

export interface ChestDef {
  id: string;
  biome: BiomeId;
  x: number;
  z: number;
  upgradeType: 'attack' | 'vitality' | 'posture' | 'gourd' | 'parry';
  labelFa: string;
  labelEn: string;
}

export interface PlayerUpgrades {
  attackLevel: number;
  vitalityLevel: number;
  postureLevel: number;
  maxGourds: number;
  parryLevel: number;
}

export interface DroppedSen {
  x: number;
  z: number;
  amount: number;
}

export interface SaveData {
  version: number;
  lang: Lang;
  lastShrineId: string;
  playerX: number;
  playerZ: number;
  discoveredShrines: string[];
  liberatedCamps: string[];
  openedChests: string[];
  exploredBiomes: BiomeId[];
  bossDefeated: boolean;
  sen: number;
  droppedSen: DroppedSen | null;
  upgrades: PlayerUpgrades;
  stats: {
    kills: number;
    parries: number;
    executions: number;
    deaths: number;
  };
  settings: {
    masterVolume: number;
    musicEnabled: boolean;
    shakeStrength: number;
  };
}

export interface InputSnapshot {
  moveX: number;
  moveZ: number;
  sprint: boolean;
  guardHeld: boolean;
  lightPressed: boolean;
  heavyPressed: boolean;
  parryPressed: boolean;
  dodgePressed: boolean;
  interactPressed: boolean;
  healPressed: boolean;
  stancePressed: boolean;
  lockPressed: boolean;
  kunaiPressed: boolean;
  mapPressed: boolean;
  pausePressed: boolean;
  pointerNdcX: number;
  pointerNdcY: number;
  hasRecentPointerAim: boolean;
}
