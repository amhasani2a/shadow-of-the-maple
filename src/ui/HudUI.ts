import type { EnemyUnit } from '../combat/EnemyAI';
import type { PlayerController } from '../combat/PlayerController';
import { I18N, type Translations } from '../i18n';
import type { BiomeId, Lang, SaveData } from '../types';
import {
  BOSS_ARENA,
  BRIDGES,
  CAMPS,
  CHESTS,
  SHRINES,
  WORLD_HALF_EXTENT,
} from '../world/WorldConfig';

export interface HudCallbacks {
  onStartNew: () => void;
  onContinue: () => void;
  onResume: () => void;
  onReturnShrine: () => void;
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

/**
 * Bilingual (Persian RTL / English LTR) Sumi-e Game HUD, Live Canvas Minimap,
 * Interactive Fast-Travel World Map, Title/Pause/Death/Victory Screens.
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

  private currentSave!: SaveData;
  private mapOpen = false;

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
    this.applyDirection();
    this.renderShell();
  }

  private applyDirection(): void {
    document.documentElement.lang = this.lang;
    document.documentElement.dir = this.lang === 'fa' ? 'rtl' : 'ltr';
  }

  public setLanguage(lang: Lang, saveData: SaveData): void {
    this.lang = lang;
    this.t = I18N[lang];
    this.currentSave = saveData;
    this.applyDirection();
    const wasTitle = this.titleOverlay?.classList.contains('active');
    const wasPause = this.pauseOverlay?.classList.contains('active');
    const wasMap = this.mapOverlay?.classList.contains('active');
    const wasDeath = this.deathOverlay?.classList.contains('active');
    const wasVictory = this.victoryOverlay?.classList.contains('active');
    const wasHudHidden = this.hudLayer?.classList.contains('hidden');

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

  private renderShell(): void {
    const t = this.t;
    const s = this.currentSave;

    this.root.innerHTML = `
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
          <span><b>LMB/J</b> ${this.lang === 'fa' ? 'ضربه' : 'Slash'}</span>
          <span><b>K</b> ${this.lang === 'fa' ? 'سنگین' : 'Heavy'}</span>
          <span><b>RMB/L</b> ${this.lang === 'fa' ? 'پَری دقیق' : 'Parry'}</span>
          <span><b>Space</b> ${this.lang === 'fa' ? 'جاخالی' : 'Dodge'}</span>
          <span><b>E</b> ${this.lang === 'fa' ? 'تعامل/تمام‌کننده' : 'Interact/Execute'}</span>
          <span><b>Tab</b> ${this.lang === 'fa' ? 'حالت' : 'Stance'}</span>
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
              ? '📱 در موبایل: با جوی‌استیک سمت چپ حرکت کنید (کشیدن تا لبه = دویدن) و با دکمه‌های سمت راست ضربه، پَری دقیق و جاخالی بزنید.'
              : '📱 Mobile: Drag the left analog joystick to move (pull to outer rim to sprint) and use the right action buttons for Slash, Parry, Heavy, and Dodge.'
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
    this.hudLayer = this.root.querySelector('#hud-layer')!;
    this.hpFill = this.root.querySelector('#hud-hp-fill')!;
    this.hpText = this.root.querySelector('#hud-hp-txt')!;
    this.stamFill = this.root.querySelector('#hud-stam-fill')!;
    this.postFill = this.root.querySelector('#hud-post-fill')!;
    this.gourdPips = this.root.querySelector('#hud-gourds')!;
    this.stancePill = this.root.querySelector('#hud-stance')!;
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
    this.root.querySelector('#btn-reset-save')?.addEventListener('click', () => this.cb.onResetSave());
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

    // Fast-travel click detection on World Map Shrines!
    this.worldmapCanvas.addEventListener('click', (e) => {
      const rect = this.worldmapCanvas.getBoundingClientRect();
      const px = ((e.clientX - rect.left) / rect.width) * this.worldmapCanvas.width;
      const py = ((e.clientY - rect.top) / rect.height) * this.worldmapCanvas.height;
      const w = this.worldmapCanvas.width;

      for (const s of SHRINES) {
        if (!this.currentSave.discoveredShrines.includes(s.id)) continue;
        const sx = ((s.x + WORLD_HALF_EXTENT) / (WORLD_HALF_EXTENT * 2)) * w;
        const sy = ((s.z + WORLD_HALF_EXTENT) / (WORLD_HALF_EXTENT * 2)) * w;
        if (Math.hypot(px - sx, py - sy) < 22) {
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
  }

  public setPauseOpen(open: boolean, saveData: SaveData): void {
    this.currentSave = saveData;
    this.pauseOverlay.classList.toggle('active', open);
    const musicBtn = this.root.querySelector('#btn-toggle-music');
    if (musicBtn) {
      musicBtn.textContent = saveData.settings.musicEnabled ? this.t.settings.on : this.t.settings.off;
    }
  }

  public setMapOpen(open: boolean): void {
    this.mapOpen = open;
    this.mapOverlay.classList.toggle('active', open);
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

  public showBiomeBanner(biome: BiomeId): void {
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

    if (this.biomeBannerTimer > 0) {
      this.biomeBannerTimer -= rawDt;
      if (this.biomeBannerTimer <= 0) this.biomeBanner.classList.remove('visible');
    }

    if (this.calloutTimer > 0) {
      this.calloutTimer -= rawDt;
      if (this.calloutTimer <= 0) this.calloutEl.classList.remove('visible');
    }

    // Update Player Bars
    const hpPct = Math.max(0, Math.min(100, (player.hp / player.maxHp) * 100));
    const stamPct = Math.max(0, Math.min(100, (player.stamina / player.maxStamina) * 100));
    const postPct = Math.max(0, Math.min(100, (player.posture / player.maxPosture) * 100));

    this.hpFill.style.width = `${hpPct.toFixed(1)}%`;
    this.hpText.textContent = `${Math.ceil(player.hp)} / ${player.maxHp}`;
    this.stamFill.style.width = `${stamPct.toFixed(1)}%`;
    this.postFill.style.width = `${postPct.toFixed(1)}%`;

    // Update Gourd pips
    if (this.gourdPips.childElementCount !== player.maxGourds) {
      this.gourdPips.innerHTML = Array.from({ length: player.maxGourds }, () => '<span class="gourd-pip"></span>').join('');
    }
    Array.from(this.gourdPips.children).forEach((el, idx) => {
      el.classList.toggle('empty', idx >= player.gourds);
    });

    // Stance badge
    const stanceInfo = this.t.stances[player.stance];
    this.stancePill.textContent = stanceInfo.name;
    this.stancePill.className = `stance-pill ${player.stance}`;

    // FPS badge
    this.fpsBadge.textContent = `${fps} FPS`;

    // Boss / Mini-Boss Bar (suppress overlapping biome banner while boss bar is displayed)
    if (activeBoss && activeBoss.isAlive()) {
      this.bossWrap.classList.add('active');
      this.biomeBanner.classList.remove('visible');
      this.bossNameEl.textContent = this.lang === 'fa' ? activeBoss.titleFa || this.t.bossName : activeBoss.titleEn || this.t.bossName;
      this.bossPhaseEl.textContent = activeBoss.isBoss
        ? activeBoss.phase === 2
          ? 'PHASE II'
          : 'PHASE I'
        : this.lang === 'fa'
        ? 'مینی‌باس'
        : 'MINI-BOSS';
      this.bossHpFill.style.width = `${Math.max(0, (activeBoss.hp / activeBoss.maxHp) * 100).toFixed(1)}%`;
      this.bossPostFill.style.width = `${Math.max(0, (activeBoss.posture / activeBoss.maxPosture) * 100).toFixed(1)}%`;
    } else {
      this.bossWrap.classList.remove('active');
    }

    // Draw Minimap (and Full World Map if open)
    this.drawMinimap(player, enemies, saveData);
    if (this.mapOpen) {
      this.drawWorldMap(player, saveData);
    }
  }

  private drawMinimap(player: PlayerController, enemies: EnemyUnit[], saveData: SaveData): void {
    const ctx = this.minimapCtx;
    const w = this.minimapCanvas.width;
    const cx = w / 2;
    const cy = w / 2;
    const range = 72; // World units visible around player radius
    const scale = (w * 0.5) / range;

    ctx.clearRect(0, 0, w, w);
    ctx.fillStyle = '#1b1d1a';
    ctx.fillRect(0, 0, w, w);

    // Draw 4 biome quadrants cleanly relative to player
    const drawQuad = (wx0: number, wz0: number, wx1: number, wz1: number, color: string) => {
      const x0 = cx + (wx0 - player.x) * scale;
      const y0 = cy + (wz0 - player.z) * scale;
      const x1 = cx + (wx1 - player.x) * scale;
      const y1 = cy + (wz1 - player.z) * scale;
      ctx.fillStyle = color;
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    };

    drawQuad(-240, -12, 14, 240, '#23362a'); // Bamboo SW
    drawQuad(14, -12, 240, 240, '#362620'); // Village SE
    drawQuad(-240, -240, 14, -12, '#45221e'); // Maple NW
    drawQuad(14, -240, 240, -12, '#222a3a'); // Shrine NE

    // River axes
    ctx.strokeStyle = 'rgba(56, 114, 134, 0.72)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(cx + (-220 - player.x) * scale, cy + (-12 - player.z) * scale);
    ctx.lineTo(cx + (220 - player.x) * scale, cy + (-12 - player.z) * scale);
    ctx.moveTo(cx + (14 - player.x) * scale, cy + (-220 - player.z) * scale);
    ctx.lineTo(cx + (14 - player.x) * scale, cy + (220 - player.z) * scale);
    ctx.stroke();

    // Bridges
    ctx.fillStyle = '#c48d4e';
    for (const b of BRIDGES) {
      const bx = cx + (b.x - player.x) * scale;
      const by = cy + (b.z - player.z) * scale;
      ctx.fillRect(bx - 5, by - 5, 10, 10);
    }

    // Shrines (gold diamonds)
    for (const s of SHRINES) {
      const sx = cx + (s.x - player.x) * scale;
      const sy = cy + (s.z - player.z) * scale;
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
      const lib = saveData.liberatedCamps.includes(c.id);
      ctx.strokeStyle = lib ? '#5db874' : '#e03224';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(mx, my, 7, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Unopened Chests
    ctx.fillStyle = '#f5a742';
    for (const ch of CHESTS) {
      if (saveData.openedChests.includes(ch.id)) continue;
      const mx = cx + (ch.x - player.x) * scale;
      const my = cy + (ch.z - player.z) * scale;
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

    // Living nearby enemies
    for (const e of enemies) {
      if (!e.isAlive()) continue;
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
    ctx.fillStyle = '#191714';
    ctx.fillRect(0, 0, w, w);

    const midX = toMap(14);
    const midZ = toMap(-12);

    // 4 Ukiyo-e parchment tinted biome regions
    ctx.fillStyle = '#25392c';
    ctx.fillRect(0, midZ, midX, w - midZ);
    ctx.fillStyle = '#3a261f';
    ctx.fillRect(midX, midZ, w - midX, w - midZ);
    ctx.fillStyle = '#4c241e';
    ctx.fillRect(0, 0, midX, midZ);
    ctx.fillStyle = '#212b3d';
    ctx.fillRect(midX, 0, w - midX, midZ);

    // River lines
    ctx.strokeStyle = 'rgba(68, 134, 156, 0.78)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(0, midZ);
    ctx.lineTo(w, midZ);
    ctx.moveTo(midX, 0);
    ctx.lineTo(midX, w);
    ctx.stroke();

    // Bridges
    ctx.fillStyle = '#d49a52';
    for (const b of BRIDGES) {
      ctx.fillRect(toMap(b.x) - 8, toMap(b.z) - 8, 16, 16);
    }

    // Biome labels
    ctx.font = 'bold 14px Vazirmatn, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(240, 229, 207, 0.72)';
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

    // Player position pulse dot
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
