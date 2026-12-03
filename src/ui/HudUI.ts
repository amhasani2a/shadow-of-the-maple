import type { EnemyUnit } from '../combat/EnemyAI';
import type { PlayerController } from '../combat/PlayerController';
import { I18N, type Translations } from '../i18n';
import type { BiomeId, Lang, SaveData } from '../types';
import {
  BOSS_ARENA,
  BRIDGES,
  CAMPS,
  CHESTS,
  getBiomeAt,
  getRiverCenterX,
  getRiverCenterZ,
  SHRINES,
  WORLD_HALF_EXTENT,
} from '../world/WorldConfig';

export interface HudCallbacks {
  onStartNew: () => void;
  onContinue: () => void;
  onResume: () => void;
  onReturnShrine: () => void;
  onUpgradeBlade: () => void;
  onResetSave: () => void;
  onRespawn: () => void;
  onToggleLang: () => void;
  onFastTravel: (shrineId: string) => void;
  onToggleMap: () => void;
  onTogglePause: () => void;
  onVolumeChange: (val: number) => void;
  onToggleMusic: () => void;
  onShakeChange: (val: number) => void;
  onInteractTap: () => void;
}

const BIOME_MAP_COLORS: Record<BiomeId, [number, number, number]> = {
  bamboo: [36, 56, 44],
  village: [58, 39, 32],
  maple: [74, 36, 30],
  shrine: [34, 44, 62],
};

/**
 * Bilingual (Persian RTL / English LTR) Sumi-e Game HUD:
 *  - Throttled DOM writes (zero redundant layout thrashing!)
 *  - Pre-baked exact curved-river & biome terrain map canvas (fixes Critique §5!)
 *  - Stealth-respecting Minimap (15Hz redraw; hides unalerted patrolling enemies!)
 *  - Cinematic Execution Letterbox bars + dramatic Kanji 「斬」 stamp
 *  - Sen currency, Kunai count, 2-click Reset Save confirmation & Shrine Blade Upgrade
 */
export class HudUI {
  private lang: Lang;
  private t: Translations;

  private hudLayer!: HTMLElement;
  private hpFill!: HTMLElement;
  private hpText!: HTMLElement;
  private stamFill!: HTMLElement;
  private postFill!: HTMLElement;
  private gourdPips!: HTMLElement;
  private stancePill!: HTMLElement;
  private senValEl!: HTMLElement;
  private kunaiValEl!: HTMLElement;
  private fpsBadge!: HTMLElement;

  private biomeBanner!: HTMLElement;
  private biomeTitle!: HTMLElement;
  private biomeSub!: HTMLElement;
  private biomeBannerTimer = 0;

  private bossWrap!: HTMLElement;
  private bossNameEl!: HTMLElement;
  private bossPhaseEl!: HTMLElement;
  private bossHpFill!: HTMLElement;
  private bossPostFill!: HTMLElement;

  private calloutEl!: HTMLElement;
  private calloutTimer = 0;

  private execCinemaEl!: HTMLElement;
  private execCinemaTimer = 0;

  private promptEl!: HTMLElement;

  private titleOverlay!: HTMLElement;
  private pauseOverlay!: HTMLElement;
  private mapOverlay!: HTMLElement;
  private deathOverlay!: HTMLElement;
  private victoryOverlay!: HTMLElement;
  private controlsOverlay!: HTMLElement;

  private minimapCanvas!: HTMLCanvasElement;
  private minimapCtx!: CanvasRenderingContext2D;
  private worldmapCanvas!: HTMLCanvasElement;
  private worldmapCtx!: CanvasRenderingContext2D;

  // Pre-rendered accurate world terrain + curved rivers bitmap (blitted in O(1)!)
  private readonly terrainMapCanvas: HTMLCanvasElement;

  private currentSave!: SaveData;
  private mapOpen = false;
  private resetConfirmArmed = false;

  // Throttling & DOM write cache (Fixes Critique §4!)
  private minimapTimer = 0;
  private lastHpStr = '';
  private lastHpPct = '';
  private lastStamPct = '';
  private lastPostPct = '';
  private lastGourds = -1;
  private lastMaxGourds = -1;
  private lastStance = '';
  private lastSen = -1;
  private lastKunai = -1;
  private lastFps = -1;
  private lastBossActive = false;
  private lastBossHpPct = '';
  private lastBossPostPct = '';
  private lastBossPhase = '';
  private lastPromptText: string | null = null;
  private lastPromptDanger = false;

  constructor(
    private readonly root: HTMLElement,
    private readonly crestUrl: string,
    saveData: SaveData,
    private readonly hasSave: boolean,
    private readonly cb: HudCallbacks
  ) {
    this.lang = saveData.lang;
    this.t = I18N[this.lang];
    this.currentSave = saveData;
    this.terrainMapCanvas = this.bakeAccurateTerrainMap();
    this.applyDirection();
    this.renderShell();
  }

  /**
   * Pre-renders exact biome boundaries and true meandering river centerlines once at startup!
   */
  private bakeAccurateTerrainMap(): HTMLCanvasElement {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    const data = img.data;

    const span = WORLD_HALF_EXTENT * 2;
    for (let py = 0; py < size; py++) {
      const wz = (py / size) * span - WORLD_HALF_EXTENT;
      const riverX = getRiverCenterX(wz);
      for (let px = 0; px < size; px++) {
        const wx = (px / size) * span - WORLD_HALF_EXTENT;
        const riverZ = getRiverCenterZ(wx);

        const dRiver = Math.min(Math.abs(wx - riverX), Math.abs(wz - riverZ));
        const idx = (py * size + px) * 4;

        if (dRiver < 5.6) {
          // True curved river channel
          data[idx] = 52;
          data[idx + 1] = 108;
          data[idx + 2] = 128;
          data[idx + 3] = 255;
        } else {
          const biome = getBiomeAt(wx, wz);
          const col = BIOME_MAP_COLORS[biome];
          const bankShade = dRiver < 8.5 ? 0.85 : 1.0;
          data[idx] = Math.round(col[0] * bankShade);
          data[idx + 1] = Math.round(col[1] * bankShade);
          data[idx + 2] = Math.round(col[2] * bankShade);
          data[idx + 3] = 255;
        }
      }
    }

    ctx.putImageData(img, 0, 0);

    // Draw exact bridge crossings right onto baked terrain!
    ctx.fillStyle = '#d49a52';
    for (const b of BRIDGES) {
      const bx = ((b.x + WORLD_HALF_EXTENT) / span) * size;
      const by = ((b.z + WORLD_HALF_EXTENT) / span) * size;
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(-b.rotationY);
      ctx.fillRect(-5, -9, 10, 18);
      ctx.restore();
    }

    return c;
  }

  private applyDirection(): void {
    document.documentElement.lang = this.lang;
    document.documentElement.dir = this.lang === 'fa' ? 'rtl' : 'ltr';
  }

  public setLanguage(lang: Lang, saveData: SaveData): void {
    this.lang = lang;
    this.t = I18N[lang];
    this.currentSave = saveData;
    this.resetConfirmArmed = false;
    this.applyDirection();
    const wasTitle = this.titleOverlay?.classList.contains('active');
    const wasPause = this.pauseOverlay?.classList.contains('active');
    const wasMap = this.mapOverlay?.classList.contains('active');
    const wasDeath = this.deathOverlay?.classList.contains('active');
    const wasVictory = this.victoryOverlay?.classList.contains('active');
    const wasHudHidden = this.hudLayer?.classList.contains('hidden');

    this.invalidateDomCaches();
    this.renderShell();

    if (wasTitle) this.titleOverlay.classList.add('active');
    if (wasPause) this.pauseOverlay.classList.add('active');
    if (wasMap) {
      this.mapOverlay.classList.add('active');
      this.mapOpen = true;
    }
    if (wasDeath) this.deathOverlay.classList.add('active');
    if (wasVictory) this.victoryOverlay.classList.add('active');
    if (!wasHudHidden) this.hudLayer.classList.remove('hidden');
  }

  private invalidateDomCaches(): void {
    this.lastHpStr = '';
    this.lastHpPct = '';
    this.lastStamPct = '';
    this.lastPostPct = '';
    this.lastGourds = -1;
    this.lastMaxGourds = -1;
    this.lastStance = '';
    this.lastSen = -1;
    this.lastKunai = -1;
    this.lastFps = -1;
    this.lastBossActive = false;
    this.lastBossHpPct = '';
    this.lastBossPostPct = '';
    this.lastBossPhase = '';
    this.lastPromptText = null;
  }

  private renderShell(): void {
    const t = this.t;
    const s = this.currentSave;

    this.root.innerHTML = `
      <!-- CINEMATIC EXECUTION LETTERBOX & KANJI 「斬」 STAMP -->
      <div class="exec-cinema" id="exec-cinema">
        <div class="cinema-bar top"></div>
        <div class="exec-kanji">斬</div>
        <div class="cinema-bar bottom"></div>
      </div>

      <!-- LIVE GAMEPLAY HUD -->
      <div class="hud-layer hidden" id="hud-layer">
        <div class="hud-topbar">
          <div class="hud-status">
            <div class="bar-row">
              <div class="bar-label"><span>${t.hp}</span><span id="hud-hp-txt" dir="ltr">120 / 120</span></div>
              <div class="bar-track tall"><div class="bar-fill hp" id="hud-hp-fill"></div></div>
            </div>
            <div class="bar-row">
              <div class="bar-label"><span>${t.stamina}</span><span></span></div>
              <div class="bar-track"><div class="bar-fill stamina" id="hud-stam-fill"></div></div>
            </div>
            <div class="bar-row" style="margin-bottom:0">
              <div class="bar-label"><span>${t.posture}</span><span></span></div>
              <div class="bar-track"><div class="bar-fill posture" id="hud-post-fill"></div></div>
            </div>
            <div class="status-footer">
              <div class="gourd-badge">
                <span class="gourd-txt">${t.gourd}</span>
                <div class="gourd-pips" id="hud-gourds"></div>
              </div>
              <div class="resource-pills">
                <span class="res-pill kunai" title="${t.kunaiLabel}">✧ <b id="hud-kunai">6</b></span>
                <span class="res-pill sen" title="${t.senLabel}">◈ <b id="hud-sen">0</b></span>
              </div>
              <div class="stance-pill wind" id="hud-stance">${t.stances.wind.name}</div>
            </div>
          </div>

          <div class="hud-minimap-wrap">
            <div class="minimap-frame" id="minimap-click" title="${t.mapTitle} [M]">
              <canvas id="minimap-canvas" width="160" height="160"></canvas>
            </div>
            <div class="minimap-meta">
              <span id="hud-fps" dir="ltr">60 FPS</span>
              <span class="fps-sep">•</span>
              <button class="mini-btn" id="btn-mini-map" type="button">${this.lang === 'fa' ? 'نقشه' : 'Map'}</button>
              <button class="mini-btn" id="btn-mini-pause" type="button">${this.lang === 'fa' ? 'منو' : 'Menu'}</button>
              <button class="mini-btn" id="btn-mini-lang" type="button">${t.langToggle}</button>
            </div>
          </div>
        </div>

        <div class="biome-banner" id="biome-banner">
          <h2 id="biome-title"></h2>
          <p id="biome-sub"></p>
        </div>

        <div class="boss-bar-wrap" id="boss-bar-wrap">
          <div class="boss-header">
            <span class="boss-name" id="boss-name">${t.bossName}</span>
            <span class="boss-phase" id="boss-phase">PHASE I</span>
          </div>
          <div class="bar-track tall" style="margin-bottom:5px"><div class="bar-fill hp" id="boss-hp-fill"></div></div>
          <div class="bar-track"><div class="bar-fill posture" id="boss-post-fill"></div></div>
        </div>

        <div class="callout-banner" id="callout-banner"></div>
        <button class="interact-prompt" id="interact-prompt" type="button"></button>

        <div class="controls-ribbon">
          <span><b>WASD</b> ${this.lang === 'fa' ? 'حرکت' : 'Move'}</span>
          <span><b>LMB</b> ${this.lang === 'fa' ? 'ضربه' : 'Slash'}</span>
          <span><b>K</b> ${this.lang === 'fa' ? 'سنگین' : 'Heavy'}</span>
          <span><b>RMB</b> ${this.lang === 'fa' ? 'پَری' : 'Parry'}</span>
          <span><b>Space</b> ${this.lang === 'fa' ? 'جاخالی/میکیری' : 'Dodge/Mikiri'}</span>
          <span><b>Q</b> ${this.lang === 'fa' ? 'قفل' : 'Lock'}</span>
          <span><b>G</b> ${this.lang === 'fa' ? 'کونای' : 'Kunai'}</span>
          <span><b>E</b> ${this.lang === 'fa' ? 'تعامل/斬' : 'Interact/斬'}</span>
          <span><b>M</b> ${this.lang === 'fa' ? 'نقشه' : 'Map'}</span>
        </div>
      </div>

      <!-- TITLE OVERLAY -->
      <div class="overlay title-overlay active" id="title-overlay">
        <div class="panel-card title-card">
          <img class="crest-img" src="${this.crestUrl}" alt="Shadow of the Maple Crest" />
          <h1 class="game-title">${t.title}</h1>
          <div class="game-subtitle">${t.subtitle}</div>
          <p class="tagline">${t.storyTagline}</p>
          <div class="btn-stack">
            ${this.hasSave ? `<button class="btn primary" id="btn-continue" type="button">${t.continueGame}</button>` : ''}
            <button class="btn ${this.hasSave ? '' : 'primary'}" id="btn-start-new" type="button">${t.playNew}</button>
            <div class="btn-row">
              <button class="btn" id="btn-show-controls" type="button">${t.controlsBtn}</button>
              <button class="btn" id="btn-title-lang" type="button">${t.langToggle}</button>
            </div>
          </div>
        </div>
      </div>

      <!-- CONTROLS MODAL -->
      <div class="overlay" id="controls-overlay">
        <div class="panel-card">
          <h2 class="modal-heading">${t.controlsBtn}</h2>
          <p class="mobile-ctrl-note">${
            this.lang === 'fa'
              ? '📱 موبایل: جوی‌استیک چپ برای حرکت و دویدن؛ سمت راست برای ضربه، پَری دقیق، قفل هدف (◎)، کونای (✧) و جاخالی/میکیری.'
              : '📱 Mobile: Drag the left analog joystick to move/sprint; use the right pad for Slash, Parry, Lock-On (◎), Kunai (✧), and Dodge/Mikiri.'
          }</p>
          <div class="controls-grid">
            ${t.controlsList.map((c) => `<div class="ctrl-item"><span>${c.action}</span><span class="ctrl-key">${c.key}</span></div>`).join('')}
          </div>
          <button class="btn primary" id="btn-close-controls" type="button">${this.lang === 'fa' ? 'بستن' : 'Close'}</button>
        </div>
      </div>

      <!-- PAUSE & SETTINGS OVERLAY -->
      <div class="overlay" id="pause-overlay">
        <div class="panel-card">
          <h2 class="modal-heading">${t.paused}</h2>
          <div class="setting-row">
            <span>${t.settings.volume}</span>
            <input type="range" id="set-volume" min="0" max="100" value="${Math.round(s.settings.masterVolume * 100)}" />
          </div>
          <div class="setting-row">
            <span>${t.settings.music}</span>
            <button class="btn btn-compact" id="btn-toggle-music" type="button">${s.settings.musicEnabled ? t.settings.on : t.settings.off}</button>
          </div>
          <div class="setting-row">
            <span>${t.settings.shake}</span>
            <input type="range" id="set-shake" min="0" max="100" value="${Math.round(s.settings.shakeStrength * 100)}" />
          </div>
          <div class="btn-stack">
            <button class="btn primary" id="btn-resume" type="button">${t.resume}</button>
            <button class="btn gold-btn" id="btn-upgrade-blade" type="button">${t.shrineUpgradeBtn} — ◈ ${s.sen}</button>
            <div class="btn-row">
              <button class="btn" id="btn-pause-controls" type="button">${t.controlsBtn}</button>
              <button class="btn" id="btn-pause-lang" type="button">${t.langToggle}</button>
            </div>
            <button class="btn" id="btn-return-shrine" type="button">${t.restartShrine}</button>
            <button class="btn danger" id="btn-reset-save" type="button">${t.resetSave}</button>
          </div>
        </div>
      </div>

      <!-- FULL WORLD MAP OVERLAY -->
      <div class="overlay" id="map-overlay">
        <div class="panel-card map-card">
          <div class="map-header">
            <div>
              <h2 class="modal-heading" style="margin-bottom:2px">${t.mapTitle}</h2>
              <p class="map-sub">${t.fastTravelHint}</p>
            </div>
            <button class="btn btn-compact primary" id="btn-close-map-top" type="button">✕</button>
          </div>
          <canvas id="worldmap-canvas" width="520" height="520"></canvas>
          <div class="map-legend">
            <span><i class="legend-dot" style="background:#ffffff"></i>${t.legend.player}</span>
            <span><i class="legend-dot" style="background:#ffd359"></i>${t.legend.shrine}</span>
            <span><i class="legend-dot" style="background:#e03224"></i>${t.legend.camp}</span>
            <span><i class="legend-dot" style="background:#5db874"></i>${t.legend.campCleared}</span>
            <span><i class="legend-dot" style="background:#f5a742"></i>${t.legend.chest}</span>
            <span><i class="legend-dot" style="background:#ff4f38;border:1px solid #ffd359"></i>${t.legend.boss}</span>
          </div>
          <div class="map-footer">
            <button class="btn primary" id="btn-close-map" type="button">${t.mapHint}</button>
          </div>
        </div>
      </div>

      <!-- DEATH OVERLAY -->
      <div class="overlay" id="death-overlay">
        <div class="panel-card">
          <h2 class="death-heading">${t.deathTitle}</h2>
          <p class="tagline">${t.deathSub}</p>
          <button class="btn primary" id="btn-respawn" type="button">${t.respawnBtn}</button>
        </div>
      </div>

      <!-- VICTORY OVERLAY -->
      <div class="overlay" id="victory-overlay">
        <div class="panel-card">
          <img class="crest-img crest-sm" src="${this.crestUrl}" alt="Crest" />
          <h2 class="victory-heading">${t.victoryTitle}</h2>
          <p class="tagline" style="margin-bottom:10px">${t.victorySub}</p>
          <div class="stats-strip" id="victory-stats"></div>
          <div class="btn-row">
            <button class="btn primary" id="btn-victory-continue" type="button">${t.resume}</button>
          </div>
        </div>
      </div>
    `;

    // Bind DOM references
    this.execCinemaEl = this.root.querySelector('#exec-cinema')!;
    this.hudLayer = this.root.querySelector('#hud-layer')!;
    this.hpFill = this.root.querySelector('#hud-hp-fill')!;
    this.hpText = this.root.querySelector('#hud-hp-txt')!;
    this.stamFill = this.root.querySelector('#hud-stam-fill')!;
    this.postFill = this.root.querySelector('#hud-post-fill')!;
    this.gourdPips = this.root.querySelector('#hud-gourds')!;
    this.stancePill = this.root.querySelector('#hud-stance')!;
    this.senValEl = this.root.querySelector('#hud-sen')!;
    this.kunaiValEl = this.root.querySelector('#hud-kunai')!;
    this.fpsBadge = this.root.querySelector('#hud-fps')!;

    this.biomeBanner = this.root.querySelector('#biome-banner')!;
    this.biomeTitle = this.root.querySelector('#biome-title')!;
    this.biomeSub = this.root.querySelector('#biome-sub')!;

    this.bossWrap = this.root.querySelector('#boss-bar-wrap')!;
    this.bossNameEl = this.root.querySelector('#boss-name')!;
    this.bossPhaseEl = this.root.querySelector('#boss-phase')!;
    this.bossHpFill = this.root.querySelector('#boss-hp-fill')!;
    this.bossPostFill = this.root.querySelector('#boss-post-fill')!;

    this.calloutEl = this.root.querySelector('#callout-banner')!;
    this.promptEl = this.root.querySelector('#interact-prompt')!;

    this.titleOverlay = this.root.querySelector('#title-overlay')!;
    this.pauseOverlay = this.root.querySelector('#pause-overlay')!;
    this.mapOverlay = this.root.querySelector('#map-overlay')!;
    this.deathOverlay = this.root.querySelector('#death-overlay')!;
    this.victoryOverlay = this.root.querySelector('#victory-overlay')!;
    this.controlsOverlay = this.root.querySelector('#controls-overlay')!;

    this.minimapCanvas = this.root.querySelector('#minimap-canvas')!;
    this.minimapCtx = this.minimapCanvas.getContext('2d')!;
    this.worldmapCanvas = this.root.querySelector('#worldmap-canvas')!;
    this.worldmapCtx = this.worldmapCanvas.getContext('2d')!;

    this.bindEvents();
  }

  private bindEvents(): void {
    this.root.querySelector('#btn-start-new')?.addEventListener('click', () => this.cb.onStartNew());
    this.root.querySelector('#btn-continue')?.addEventListener('click', () => this.cb.onContinue());
    this.root.querySelector('#btn-resume')?.addEventListener('click', () => this.cb.onResume());
    this.root.querySelector('#btn-return-shrine')?.addEventListener('click', () => this.cb.onReturnShrine());
    this.root.querySelector('#btn-upgrade-blade')?.addEventListener('click', () => this.cb.onUpgradeBlade());

    // Two-click confirmation on Reset Save so nobody accidentally wipes their entire playthrough!
    const resetBtn = this.root.querySelector<HTMLButtonElement>('#btn-reset-save');
    resetBtn?.addEventListener('click', () => {
      if (!this.resetConfirmArmed) {
        this.resetConfirmArmed = true;
        resetBtn.textContent = this.t.resetConfirm;
        resetBtn.classList.add('armed');
        return;
      }
      this.resetConfirmArmed = false;
      this.cb.onResetSave();
    });

    this.root.querySelector('#btn-respawn')?.addEventListener('click', () => this.cb.onRespawn());
    this.root.querySelector('#btn-victory-continue')?.addEventListener('click', () => {
      this.victoryOverlay.classList.remove('active');
      this.cb.onResume();
    });

    this.root.querySelector('#btn-title-lang')?.addEventListener('click', () => this.cb.onToggleLang());
    this.root.querySelector('#btn-pause-lang')?.addEventListener('click', () => this.cb.onToggleLang());
    this.root.querySelector('#btn-mini-lang')?.addEventListener('click', () => this.cb.onToggleLang());

    this.root.querySelector('#btn-mini-map')?.addEventListener('click', () => this.cb.onToggleMap());
    this.root.querySelector('#minimap-click')?.addEventListener('click', () => this.cb.onToggleMap());
    this.root.querySelector('#btn-close-map')?.addEventListener('click', () => this.cb.onToggleMap());
    this.root.querySelector('#btn-close-map-top')?.addEventListener('click', () => this.cb.onToggleMap());
    this.root.querySelector('#btn-mini-pause')?.addEventListener('click', () => this.cb.onTogglePause());
    this.promptEl?.addEventListener('click', () => this.cb.onInteractTap());

    this.root.querySelector('#btn-show-controls')?.addEventListener('click', () => {
      this.controlsOverlay.classList.add('active');
    });
    this.root.querySelector('#btn-pause-controls')?.addEventListener('click', () => {
      this.controlsOverlay.classList.add('active');
    });
    this.root.querySelector('#btn-close-controls')?.addEventListener('click', () => {
      this.controlsOverlay.classList.remove('active');
    });

    this.root.querySelector('#set-volume')?.addEventListener('input', (e) => {
      const val = Number((e.target as HTMLInputElement).value) / 100;
      this.cb.onVolumeChange(val);
    });
    this.root.querySelector('#set-shake')?.addEventListener('input', (e) => {
      const val = Number((e.target as HTMLInputElement).value) / 100;
      this.cb.onShakeChange(val);
    });
    this.root.querySelector('#btn-toggle-music')?.addEventListener('click', () => {
      this.cb.onToggleMusic();
    });

    // Fast-travel click detection on World Map Shrines
    this.worldmapCanvas.addEventListener('click', (e) => {
      const rect = this.worldmapCanvas.getBoundingClientRect();
      const px = ((e.clientX - rect.left) / rect.width) * this.worldmapCanvas.width;
      const py = ((e.clientY - rect.top) / rect.height) * this.worldmapCanvas.height;
      const w = this.worldmapCanvas.width;

      for (const s of SHRINES) {
        if (!this.currentSave.discoveredShrines.includes(s.id)) continue;
        const sx = ((s.x + WORLD_HALF_EXTENT) / (WORLD_HALF_EXTENT * 2)) * w;
        const sy = ((s.z + WORLD_HALF_EXTENT) / (WORLD_HALF_EXTENT * 2)) * w;
        if (Math.hypot(px - sx, py - sy) < 24) {
          this.cb.onFastTravel(s.id);
          return;
        }
      }
    });
  }

  public showGameplay(): void {
    this.titleOverlay.classList.remove('active');
    this.pauseOverlay.classList.remove('active');
    this.mapOverlay.classList.remove('active');
    this.deathOverlay.classList.remove('active');
    this.controlsOverlay.classList.remove('active');
    this.hudLayer.classList.remove('hidden');
    this.mapOpen = false;
    this.resetConfirmArmed = false;
  }

  public setPauseOpen(open: boolean, saveData: SaveData): void {
    this.currentSave = saveData;
    this.resetConfirmArmed = false;
    this.pauseOverlay.classList.toggle('active', open);

    const resetBtn = this.root.querySelector<HTMLButtonElement>('#btn-reset-save');
    if (resetBtn) {
      resetBtn.textContent = this.t.resetSave;
      resetBtn.classList.remove('armed');
    }

    const musicBtn = this.root.querySelector('#btn-toggle-music');
    if (musicBtn) {
      musicBtn.textContent = saveData.settings.musicEnabled ? this.t.settings.on : this.t.settings.off;
    }

    const upgBtn = this.root.querySelector<HTMLButtonElement>('#btn-upgrade-blade');
    if (upgBtn) {
      upgBtn.textContent = `${this.t.shrineUpgradeBtn} — ◈ ${saveData.sen}`;
      upgBtn.disabled = saveData.sen < 100;
    }
  }

  public setMapOpen(open: boolean): void {
    this.mapOpen = open;
    this.mapOverlay.classList.toggle('active', open);
    if (open) {
      // Force immediate fresh draw on open
      this.minimapTimer = 1;
    }
  }

  public showDeathScreen(): void {
    this.deathOverlay.classList.add('active');
  }

  public showVictoryScreen(saveData: SaveData): void {
    this.currentSave = saveData;
    const statsEl = this.root.querySelector('#victory-stats');
    if (statsEl) {
      statsEl.innerHTML = `
        <div class="stat-box"><div class="stat-val">${saveData.liberatedCamps.length}/${CAMPS.length}</div><div class="stat-lbl">${this.t.stats.camps}</div></div>
        <div class="stat-box"><div class="stat-val">${saveData.openedChests.length}/${CHESTS.length}</div><div class="stat-lbl">${this.t.stats.scrolls}</div></div>
        <div class="stat-box"><div class="stat-val">${saveData.stats.parries}</div><div class="stat-lbl">${this.t.stats.parries}</div></div>
        <div class="stat-box"><div class="stat-val">${saveData.stats.executions}</div><div class="stat-lbl">${this.t.stats.executions}</div></div>
      `;
    }
    this.victoryOverlay.classList.add('active');
  }

  public triggerExecutionCinema(): void {
    this.execCinemaEl.classList.add('active');
    this.execCinemaTimer = 0.62;
  }

  public showBiomeBanner(biome: BiomeId): void {
    if (this.lastBossActive) return;
    const info = this.t.biomes[biome];
    this.biomeTitle.textContent = info.name;
    this.biomeSub.textContent = info.sub;
    this.biomeBanner.classList.add('visible');
    this.biomeBannerTimer = 3.2;
  }

  public showCallout(text: string, tone: 'default' | 'gold' | 'crimson' = 'default', duration = 1.35): void {
    this.calloutEl.textContent = text;
    this.calloutEl.className = `callout-banner visible ${tone === 'default' ? '' : tone}`;
    this.calloutTimer = duration;
  }

  public setInteractPrompt(text: string | null, danger = false): void {
    if (text === this.lastPromptText && danger === this.lastPromptDanger) return;
    this.lastPromptText = text;
    this.lastPromptDanger = danger;
    if (!text) {
      this.promptEl.classList.remove('visible');
      return;
    }
    this.promptEl.textContent = text;
    this.promptEl.className = `interact-prompt visible ${danger ? 'danger' : ''}`;
  }

  public update(
    rawDt: number,
    player: PlayerController,
    enemies: EnemyUnit[],
    activeBoss: EnemyUnit | null,
    saveData: SaveData,
    fps: number
  ): void {
    this.currentSave = saveData;

    if (this.execCinemaTimer > 0) {
      this.execCinemaTimer -= rawDt;
      if (this.execCinemaTimer <= 0) this.execCinemaEl.classList.remove('active');
    }

    if (this.biomeBannerTimer > 0) {
      this.biomeBannerTimer -= rawDt;
      if (this.biomeBannerTimer <= 0) this.biomeBanner.classList.remove('visible');
    }

    if (this.calloutTimer > 0) {
      this.calloutTimer -= rawDt;
      if (this.calloutTimer <= 0) this.calloutEl.classList.remove('visible');
    }

    // Dirty-checked Player Bars (zero unnecessary DOM writes!)
    const hpPct = `${Math.max(0, Math.min(100, (player.hp / player.maxHp) * 100)).toFixed(1)}%`;
    const hpStr = `${Math.ceil(player.hp)} / ${player.maxHp}`;
    const stamPct = `${Math.max(0, Math.min(100, (player.stamina / player.maxStamina) * 100)).toFixed(1)}%`;
    const postPct = `${Math.max(0, Math.min(100, (player.posture / player.maxPosture) * 100)).toFixed(1)}%`;

    if (hpPct !== this.lastHpPct) {
      this.lastHpPct = hpPct;
      this.hpFill.style.width = hpPct;
    }
    if (hpStr !== this.lastHpStr) {
      this.lastHpStr = hpStr;
      this.hpText.textContent = hpStr;
    }
    if (stamPct !== this.lastStamPct) {
      this.lastStamPct = stamPct;
      this.stamFill.style.width = stamPct;
    }
    if (postPct !== this.lastPostPct) {
      this.lastPostPct = postPct;
      this.postFill.style.width = postPct;
    }

    // Gourd pips
    if (player.maxGourds !== this.lastMaxGourds || player.gourds !== this.lastGourds) {
      if (player.maxGourds !== this.lastMaxGourds) {
        this.lastMaxGourds = player.maxGourds;
        this.gourdPips.innerHTML = Array.from({ length: player.maxGourds }, () => '<span class="gourd-pip"></span>').join('');
      }
      this.lastGourds = player.gourds;
      Array.from(this.gourdPips.children).forEach((el, idx) => {
        el.classList.toggle('empty', idx >= player.gourds);
      });
    }

    // Sen & Kunai counters
    if (saveData.sen !== this.lastSen) {
      this.lastSen = saveData.sen;
      this.senValEl.textContent = String(saveData.sen);
    }
    if (player.kunai !== this.lastKunai) {
      this.lastKunai = player.kunai;
      this.kunaiValEl.textContent = String(player.kunai);
    }

    // Stance badge
    if (player.stance !== this.lastStance) {
      this.lastStance = player.stance;
      this.stancePill.textContent = this.t.stances[player.stance].name;
      this.stancePill.className = `stance-pill ${player.stance}`;
    }

    // FPS badge
    if (fps !== this.lastFps) {
      this.lastFps = fps;
      this.fpsBadge.textContent = `${fps} FPS`;
    }

    // Boss / Mini-Boss Bar (supports 3-phase Lord Kurogane!)
    const bossOn = Boolean(activeBoss && activeBoss.isAlive());
    if (bossOn !== this.lastBossActive) {
      this.lastBossActive = bossOn;
      this.bossWrap.classList.toggle('active', bossOn);
      if (bossOn) this.biomeBanner.classList.remove('visible');
    }
    if (bossOn && activeBoss) {
      const nameStr = this.lang === 'fa' ? activeBoss.titleFa || this.t.bossName : activeBoss.titleEn || this.t.bossName;
      if (this.bossNameEl.textContent !== nameStr) this.bossNameEl.textContent = nameStr;

      const phaseStr = activeBoss.isBoss
        ? activeBoss.phase === 3
          ? 'PHASE III ⚡'
          : activeBoss.phase === 2
          ? 'PHASE II'
          : 'PHASE I'
        : this.lang === 'fa'
        ? 'مینی‌باس'
        : 'MINI-BOSS';

      if (phaseStr !== this.lastBossPhase) {
        this.lastBossPhase = phaseStr;
        this.bossPhaseEl.textContent = phaseStr;
      }

      const bHp = `${Math.max(0, (activeBoss.hp / activeBoss.maxHp) * 100).toFixed(1)}%`;
      const bPost = `${Math.max(0, (activeBoss.posture / activeBoss.maxPosture) * 100).toFixed(1)}%`;
      if (bHp !== this.lastBossHpPct) {
        this.lastBossHpPct = bHp;
        this.bossHpFill.style.width = bHp;
      }
      if (bPost !== this.lastBossPostPct) {
        this.lastBossPostPct = bPost;
        this.bossPostFill.style.width = bPost;
      }
    }

    // Throttle Minimap & World Map Canvas redraws to ~15Hz (huge performance win!)
    this.minimapTimer += rawDt;
    if (this.minimapTimer >= 0.066) {
      this.minimapTimer = 0;
      this.drawMinimap(player, enemies, saveData);
      if (this.mapOpen) {
        this.drawWorldMap(player, saveData);
      }
    }
  }

  private drawMinimap(player: PlayerController, enemies: EnemyUnit[], saveData: SaveData): void {
    const ctx = this.minimapCtx;
    const w = this.minimapCanvas.width;
    const cx = w / 2;
    const cy = w / 2;
    const range = 72;
    const scale = (w * 0.5) / range;

    ctx.clearRect(0, 0, w, w);
    ctx.fillStyle = '#181a18';
    ctx.fillRect(0, 0, w, w);

    // Blit exact pre-baked curved river & biome terrain map!
    const mapSize = this.terrainMapCanvas.width;
    const worldSpan = WORLD_HALF_EXTENT * 2;
    const pxInTex = ((player.x + WORLD_HALF_EXTENT) / worldSpan) * mapSize;
    const pzInTex = ((player.z + WORLD_HALF_EXTENT) / worldSpan) * mapSize;
    const srcHalf = (range / worldSpan) * mapSize;

    ctx.drawImage(
      this.terrainMapCanvas,
      pxInTex - srcHalf,
      pzInTex - srcHalf,
      srcHalf * 2,
      srcHalf * 2,
      0,
      0,
      w,
      w
    );

    // Shrines (gold diamonds)
    for (const s of SHRINES) {
      const sx = cx + (s.x - player.x) * scale;
      const sy = cy + (s.z - player.z) * scale;
      if (sx < -10 || sx > w + 10 || sy < -10 || sy > w + 10) continue;
      ctx.fillStyle = saveData.discoveredShrines.includes(s.id) ? '#ffd359' : '#96a89c';
      ctx.beginPath();
      ctx.moveTo(sx, sy - 6);
      ctx.lineTo(sx + 5, sy);
      ctx.lineTo(sx, sy + 6);
      ctx.lineTo(sx - 5, sy);
      ctx.closePath();
      ctx.fill();
    }

    // Camps
    for (const c of CAMPS) {
      const mx = cx + (c.x - player.x) * scale;
      const my = cy + (c.z - player.z) * scale;
      if (mx < -12 || mx > w + 12 || my < -12 || my > w + 12) continue;
      const lib = saveData.liberatedCamps.includes(c.id);
      ctx.strokeStyle = lib ? '#5db874' : '#e03224';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(mx, my, 7, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Dropped Sen beacon
    if (saveData.droppedSen && saveData.droppedSen.amount > 0) {
      const dx = cx + (saveData.droppedSen.x - player.x) * scale;
      const dy = cy + (saveData.droppedSen.z - player.z) * scale;
      ctx.fillStyle = '#ffdf64';
      ctx.beginPath();
      ctx.arc(dx, dy, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Unopened Chests
    ctx.fillStyle = '#f5a742';
    for (const ch of CHESTS) {
      if (saveData.openedChests.includes(ch.id)) continue;
      const mx = cx + (ch.x - player.x) * scale;
      const my = cy + (ch.z - player.z) * scale;
      if (mx < -8 || mx > w + 8 || my < -8 || my > w + 8) continue;
      ctx.fillRect(mx - 3, my - 3, 6, 6);
    }

    // Boss Keep Arena marker
    if (!saveData.bossDefeated) {
      const bx = cx + (BOSS_ARENA.x - player.x) * scale;
      const by = cy + (BOSS_ARENA.z - player.z) * scale;
      ctx.fillStyle = '#ff3824';
      ctx.beginPath();
      ctx.arc(bx, by, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffd359';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Stealth-respecting enemy dots: only reveal engaged, alerted, or Boss/Mini-Boss enemies!
    for (const e of enemies) {
      if (!e.isAlive()) continue;
      if (!e.engaged && e.alertLevel < 0.25 && !e.isBoss && !e.isMiniBoss) continue;
      const ex = cx + (e.x - player.x) * scale;
      const ey = cy + (e.z - player.z) * scale;
      if (Math.hypot(ex - cx, ey - cy) > w * 0.48) continue;
      ctx.fillStyle = e.isBoss ? '#ff2a1a' : e.isMiniBoss ? '#ff9432' : '#e05344';
      ctx.beginPath();
      ctx.arc(ex, ey, e.isBoss ? 5 : 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player directional triangle at center
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.atan2(player.facingZ, player.facingX));
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(7, 0);
    ctx.lineTo(-5, -4.5);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-5, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawWorldMap(player: PlayerController, saveData: SaveData): void {
    const ctx = this.worldmapCtx;
    const w = this.worldmapCanvas.width;
    const toMap = (val: number) => ((val + WORLD_HALF_EXTENT) / (WORLD_HALF_EXTENT * 2)) * w;

    ctx.clearRect(0, 0, w, w);
    ctx.drawImage(this.terrainMapCanvas, 0, 0, w, w);

    // Subtle Fog-of-War dim over unexplored biome quadrants
    const midX = toMap(14);
    const midZ = toMap(-12);
    const explored = saveData.exploredBiomes || ['bamboo'];
    ctx.fillStyle = 'rgba(12, 11, 12, 0.46)';
    if (!explored.includes('bamboo')) ctx.fillRect(0, midZ, midX, w - midZ);
    if (!explored.includes('village')) ctx.fillRect(midX, midZ, w - midX, w - midZ);
    if (!explored.includes('maple')) ctx.fillRect(0, 0, midX, midZ);
    if (!explored.includes('shrine')) ctx.fillRect(midX, 0, w - midX, midZ);

    // Biome labels
    ctx.font = 'bold 14px Vazirmatn, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(240, 229, 207, 0.85)';
    ctx.fillText(this.t.biomes.bamboo.name, midX * 0.48, w - 26);
    ctx.fillText(this.t.biomes.village.name, midX + (w - midX) * 0.5, w - 26);
    ctx.fillText(this.t.biomes.maple.name, midX * 0.48, 28);
    ctx.fillText(this.t.biomes.shrine.name, midX + (w - midX) * 0.5, 28);

    // Enemy Camps
    for (const c of CAMPS) {
      const cx = toMap(c.x);
      const cy = toMap(c.z);
      const lib = saveData.liberatedCamps.includes(c.id);
      ctx.beginPath();
      ctx.arc(cx, cy, 12, 0, Math.PI * 2);
      ctx.fillStyle = lib ? 'rgba(93, 184, 116, 0.25)' : 'rgba(224, 50, 36, 0.28)';
      ctx.fill();
      ctx.strokeStyle = lib ? '#5db874' : '#e03224';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }

    // Chests
    ctx.fillStyle = '#f5a742';
    for (const ch of CHESTS) {
      if (saveData.openedChests.includes(ch.id)) continue;
      ctx.fillRect(toMap(ch.x) - 4.5, toMap(ch.z) - 4.5, 9, 9);
    }

    // Dropped Sen death site
    if (saveData.droppedSen && saveData.droppedSen.amount > 0) {
      const dx = toMap(saveData.droppedSen.x);
      const dy = toMap(saveData.droppedSen.z);
      ctx.fillStyle = '#ffe568';
      ctx.beginPath();
      ctx.arc(dx, dy, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#121010';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Boss Keep Arena
    const bx = toMap(BOSS_ARENA.x);
    const by = toMap(BOSS_ARENA.z);
    ctx.beginPath();
    ctx.arc(bx, by, 16, 0, Math.PI * 2);
    ctx.fillStyle = saveData.bossDefeated ? 'rgba(93,184,116,0.3)' : 'rgba(255,46,28,0.42)';
    ctx.fill();
    ctx.strokeStyle = '#ffd359';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // Shrines (clickable fast-travel gold diamonds!)
    ctx.font = '12px Vazirmatn, sans-serif';
    for (const s of SHRINES) {
      const sx = toMap(s.x);
      const sy = toMap(s.z);
      const disc = saveData.discoveredShrines.includes(s.id);
      ctx.fillStyle = disc ? '#ffd359' : '#7a8a80';
      ctx.beginPath();
      ctx.moveTo(sx, sy - 10);
      ctx.lineTo(sx + 9, sy);
      ctx.lineTo(sx, sy + 10);
      ctx.lineTo(sx - 9, sy);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#121010';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = disc ? '#ffe8a8' : 'rgba(200,200,200,0.45)';
      ctx.fillText(this.lang === 'fa' ? s.nameFa : s.nameEn, sx, sy + 24);
    }

    // Player position dot
    const px = toMap(player.x);
    const py = toMap(player.z);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(px, py, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#121010';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }
}
