import type { Lang, SaveData } from '../types';

const STORAGE_KEY = 'shadow_of_the_maple_save_v2';

export function createDefaultSave(lang: Lang = 'fa'): SaveData {
  return {
    version: 2,
    lang,
    lastShrineId: 'shrine_bamboo',
    playerX: -54,
    playerZ: 60.5,
    discoveredShrines: ['shrine_bamboo'],
    liberatedCamps: [],
    openedChests: [],
    exploredBiomes: ['bamboo'],
    bossDefeated: false,
    sen: 0,
    droppedSen: null,
    upgrades: {
      attackLevel: 0,
      vitalityLevel: 0,
      postureLevel: 0,
      maxGourds: 3,
      parryLevel: 0,
    },
    stats: {
      kills: 0,
      parries: 0,
      executions: 0,
      deaths: 0,
    },
    settings: {
      masterVolume: 0.72,
      musicEnabled: true,
      shakeStrength: 1.0,
    },
  };
}

export class SaveManager {
  private data: SaveData;
  private hasExisting: boolean = false;

  constructor() {
    this.data = this.load();
  }

  public hasSaveFile(): boolean {
    return this.hasExisting;
  }

  public getData(): SaveData {
    return this.data;
  }

  public load(): SaveData {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        this.hasExisting = false;
        return createDefaultSave('fa');
      }
      const parsed = JSON.parse(raw) as Partial<SaveData>;
      const def = createDefaultSave(parsed.lang === 'en' ? 'en' : 'fa');
      this.hasExisting = true;
      return {
        ...def,
        ...parsed,
        discoveredShrines: Array.isArray(parsed.discoveredShrines)
          ? Array.from(new Set(['shrine_bamboo', ...parsed.discoveredShrines]))
          : def.discoveredShrines,
        liberatedCamps: Array.isArray(parsed.liberatedCamps) ? parsed.liberatedCamps : [],
        openedChests: Array.isArray(parsed.openedChests) ? parsed.openedChests : [],
        exploredBiomes: Array.isArray(parsed.exploredBiomes)
          ? Array.from(new Set(['bamboo', ...parsed.exploredBiomes]))
          : def.exploredBiomes,
        sen: typeof parsed.sen === 'number' ? parsed.sen : 0,
        droppedSen: parsed.droppedSen || null,
        upgrades: { ...def.upgrades, ...(parsed.upgrades || {}) },
        stats: { ...def.stats, ...(parsed.stats || {}) },
        settings: { ...def.settings, ...(parsed.settings || {}) },
      };
    } catch {
      this.hasExisting = false;
      return createDefaultSave('fa');
    }
  }

  public save(): void {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
      this.hasExisting = true;
    } catch {
      // Ignore quota/private-mode storage restrictions gracefully
    }
  }

  public reset(): SaveData {
    const lang = this.data.lang;
    const settings = { ...this.data.settings };
    this.data = createDefaultSave(lang);
    this.data.settings = settings;
    this.save();
    return this.data;
  }
}
