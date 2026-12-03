import * as THREE from 'three';
import { AudioEngine } from './audio/AudioEngine';
import { EnemyManager, type EnemyAttackStrikeEvent, type EnemyUnit } from './combat/EnemyAI';
import { PlayerController } from './combat/PlayerController';
import { ProjectilePool } from './combat/ProjectilePool';
import { AssetLoader, type LoadedAssets } from './engine/AssetLoader';
import { CameraRig } from './engine/CameraRig';
import { InputManager } from './engine/InputManager';
import { GameLoop } from './engine/Loop';
import { SumiePostProcessor } from './engine/PostProcess';
import { AtmosphereController } from './engine/Shaders';
import { VfxPool } from './engine/VfxPool';
import { I18N } from './i18n';
import { Props3DKit } from './models/Props3D';
import { SaveManager } from './save/SaveManager';
import type { BiomeId } from './types';
import { HudUI } from './ui/HudUI';
import { TouchControls } from './ui/TouchControls';
import { ChunkManager } from './world/ChunkManager';
import { SpatialHash } from './world/SpatialHash';
import { CAMPS, getBiomeAt, SHRINES } from './world/WorldConfig';
import { WorldEntities } from './world/WorldEntities';

type AppMode = 'title' | 'playing' | 'paused' | 'map' | 'dead' | 'victory';

/**
 * Main Game Orchestrator for Shadow of the Maple (سایه افرا) — True 3D Sumi-e Edition
 * Connects Three.js cel-shaded 3D samurai & world models, Sumi-e post-processing,
 * Sekiro-grade combat (anti-spam parry, perilous 危, Mikiri counter, kunai, lock-on,
 * cinematic 斬 executions), 3-phase Lord Kurogane boss duel, Sen risk-reward economy,
 * real looping Japanese music, SaveManager, and bilingual responsive HUD.
 */
export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly cameraRig: CameraRig;
  private readonly postProcess: SumiePostProcessor;
  private readonly atmosphere: AtmosphereController;
  private readonly vfx: VfxPool;
  private readonly input: InputManager;
  private readonly audio: AudioEngine;
  private readonly saveManager: SaveManager;
  private readonly spatialHash: SpatialHash;
  private readonly projectiles: ProjectilePool;
  private readonly propsKit: Props3DKit;
  private readonly loop: GameLoop;

  private assets!: LoadedAssets;
  private chunks!: ChunkManager;
  private worldEntities!: WorldEntities;
  private player!: PlayerController;
  private enemyManager!: EnemyManager;
  private hud!: HudUI;
  private touchControls!: TouchControls;

  // 3D Lock-On Target Reticle Ring
  private readonly lockRing: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private lockedEnemy: EnemyUnit | null = null;

  private mode: AppMode = 'title';
  private currentBiome: BiomeId = 'bamboo';
  private elapsedSeconds = 0;

  // Sim-time delayed transition timers (pause-safe! Fixes Critique 1.11 setTimeout bug)
  private pendingDeathTimer = -1;
  private pendingVictoryTimer = -1;
  private calmSaveTimer = 0;
  private bossStormTimer = 0;

  private hasInteractAvailable = false;
  private hasDangerInteract = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly uiRoot: HTMLElement
  ) {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;

    this.scene = new THREE.Scene();
    this.cameraRig = new CameraRig(window.innerWidth / window.innerHeight);
    this.postProcess = new SumiePostProcessor(this.renderer, this.scene, this.cameraRig.camera);
    this.atmosphere = new AtmosphereController(this.scene);
    this.vfx = new VfxPool(this.scene);
    this.input = new InputManager(this.canvas);
    this.audio = new AudioEngine();
    this.saveManager = new SaveManager();
    this.spatialHash = new SpatialHash(12);
    this.projectiles = new ProjectilePool(this.scene, 36);
    this.propsKit = new Props3DKit();

    // Glowing crimson/gold ground lock-on indicator ring
    const lockGeo = new THREE.RingGeometry(0.95, 1.18, 28);
    lockGeo.rotateX(-Math.PI / 2);
    this.lockRing = new THREE.Mesh(
      lockGeo,
      new THREE.MeshBasicMaterial({
        color: 0xff5a36,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.lockRing.visible = false;
    this.scene.add(this.lockRing);

    this.loop = new GameLoop(
      (dt) => this.fixedUpdate(dt),
      (rawDt, simScale, renderAlpha) => this.realtimeUpdate(rawDt, simScale, renderAlpha),
      () => this.render()
    );

    window.addEventListener('resize', () => this.onResize());
  }

  public async init(): Promise<void> {
    const loader = new AssetLoader();
    this.assets = await loader.loadAll();

    const saveData = this.saveManager.getData();
    this.audio.setMasterVolume(saveData.settings.masterVolume);
    this.audio.setMusicEnabled(saveData.settings.musicEnabled);
    this.cameraRig.setShakeStrength(saveData.settings.shakeStrength);

    this.chunks = new ChunkManager(this.scene, this.assets, this.spatialHash, this.propsKit);
    this.worldEntities = new WorldEntities(this.scene, this.propsKit, saveData);
    this.player = new PlayerController(
      this.scene,
      saveData.upgrades,
      this.audio,
      this.vfx,
      this.cameraRig,
      this.projectiles
    );
    this.player.teleportTo(saveData.playerX, saveData.playerZ);

    this.enemyManager = new EnemyManager(this.scene, saveData);
    this.chunks.update(this.player.x, this.player.z, 0, this.cameraRig.camera.position);
    this.cameraRig.snapTo(this.player.x, this.player.y, this.player.z);
    this.currentBiome = getBiomeAt(this.player.x, this.player.z);
    if (!saveData.exploredBiomes.includes(this.currentBiome)) {
      saveData.exploredBiomes.push(this.currentBiome);
    }

    this.hud = new HudUI(
      this.uiRoot,
      this.assets.crestUrl,
      saveData,
      this.saveManager.hasSaveFile(),
      {
        onStartNew: () => this.startGame(true),
        onContinue: () => this.startGame(false),
        onResume: () => this.setMode('playing'),
        onReturnShrine: () => this.tryReturnToShrine(),
        onUpgradeBlade: () => this.tryUpgradeBladeWithSen(),
        onResetSave: () => this.resetAllProgress(),
        onRespawn: () => this.respawnAtLastShrine(),
        onToggleLang: () => this.toggleLanguage(),
        onFastTravel: (shrineId) => this.fastTravelToShrine(shrineId),
        onToggleMap: () => this.toggleMap(),
        onTogglePause: () => this.togglePause(),
        // FIXED Critique 1.6: always fetch fresh SaveData from SaveManager!
        onVolumeChange: (val) => {
          const cur = this.saveManager.getData();
          cur.settings.masterVolume = val;
          this.audio.setMasterVolume(val);
          this.saveManager.save();
        },
        onToggleMusic: () => {
          const cur = this.saveManager.getData();
          cur.settings.musicEnabled = !cur.settings.musicEnabled;
          this.audio.setMusicEnabled(cur.settings.musicEnabled);
          this.saveManager.save();
          this.hud.setPauseOpen(this.mode === 'paused', cur);
        },
        onShakeChange: (val) => {
          const cur = this.saveManager.getData();
          cur.settings.shakeStrength = val;
          this.cameraRig.setShakeStrength(val);
          this.saveManager.save();
        },
        onInteractTap: () => {
          this.input.triggerTouchAction('interact');
        },
      }
    );

    // Mount TouchControls as a sibling inside #app so language toggles never reset active touch pointers!
    const appContainer = this.uiRoot.parentElement || document.body;
    this.touchControls = new TouchControls(appContainer, this.input, saveData.lang, () => this.audio.unlock());
    this.touchControls.setVisible(false);

    this.exposeDebugHandle();
    this.loop.start();
  }

  private startGame(newRun: boolean): void {
    this.audio.unlock();
    this.pendingDeathTimer = -1;
    this.pendingVictoryTimer = -1;
    this.lockedEnemy = null;
    this.chunks.setBossArenaSealed(false);

    if (newRun) {
      const fresh = this.saveManager.reset();
      this.player.applyUpgrades(fresh.upgrades, true);
      this.player.teleportTo(fresh.playerX, fresh.playerZ);
      this.worldEntities.syncSave(fresh);
      this.enemyManager.resetOnShrineRest(fresh);
      this.projectiles.clearAll();
      this.chunks.update(this.player.x, this.player.z, this.elapsedSeconds, this.cameraRig.camera.position);
      this.cameraRig.snapTo(this.player.x, this.player.y, this.player.z);
    }

    this.setMode('playing');
    this.currentBiome = getBiomeAt(this.player.x, this.player.z);
    this.hud.showBiomeBanner(this.currentBiome);
  }

  private setMode(next: AppMode): void {
    this.mode = next;
    const isPlaying = next === 'playing';
    this.input.setGameplayActive(isPlaying);
    this.touchControls?.setVisible(isPlaying);
    const saveData = this.saveManager.getData();

    if (isPlaying) {
      this.hud.showGameplay();
    } else if (next === 'paused') {
      this.hud.setMapOpen(false);
      this.hud.setPauseOpen(true, saveData);
    } else if (next === 'map') {
      this.hud.setPauseOpen(false, saveData);
      this.hud.setMapOpen(true);
    } else if (next === 'dead') {
      this.hud.showDeathScreen();
    } else if (next === 'victory') {
      this.hud.showVictoryScreen(saveData);
    }
  }

  private togglePause(): void {
    if (this.mode === 'playing') this.setMode('paused');
    else if (this.mode === 'paused' || this.mode === 'map') this.setMode('playing');
  }

  private toggleMap(): void {
    if (this.mode === 'playing') this.setMode('map');
    else if (this.mode === 'map') this.setMode('playing');
  }

  private toggleLanguage(): void {
    const save = this.saveManager.getData();
    save.lang = save.lang === 'fa' ? 'en' : 'fa';
    this.saveManager.save();
    this.hud.setLanguage(save.lang, save);
    this.touchControls?.setLanguage(save.lang);
  }

  private tryReturnToShrine(): void {
    const save = this.saveManager.getData();
    const tr = I18N[save.lang];
    if (this.chunks.isBossArenaSealed()) {
      this.setMode('playing');
      this.hud.showCallout(tr.cantEscapeBoss, 'crimson', 1.8);
      return;
    }
    this.respawnAtLastShrine();
  }

  private tryUpgradeBladeWithSen(): void {
    const save = this.saveManager.getData();
    if (save.sen < 100) return;
    save.sen -= 100;
    save.upgrades.attackLevel++;
    this.player.applyUpgrades(save.upgrades, false);
    this.saveManager.save();
    this.audio.playScrollPickup();
    this.vfx.spawnShockwave(this.player.x, this.player.y, this.player.z, 0xffd858, 0.4, 4.2, 0.48);
    this.hud.setPauseOpen(this.mode === 'paused', save);
    const label =
      save.lang === 'fa'
        ? `تیغه کاتانا تقویت شد! (سطح ${save.upgrades.attackLevel + 1})`
        : `Katana Tempered! (Lv.${save.upgrades.attackLevel + 1})`;
    this.hud.showCallout(label, 'gold', 1.8);
  }

  private fastTravelToShrine(shrineId: string): void {
    const save = this.saveManager.getData();
    const tr = I18N[save.lang];
    if (this.chunks.isBossArenaSealed()) {
      this.setMode('playing');
      this.hud.showCallout(tr.cantEscapeBoss, 'crimson', 1.8);
      return;
    }
    const shrine = SHRINES.find((s) => s.id === shrineId);
    if (!shrine) return;
    save.lastShrineId = shrine.id;
    save.playerX = shrine.x;
    save.playerZ = shrine.z + 3.2;
    this.saveManager.save();

    this.lockedEnemy = null;
    this.player.teleportTo(save.playerX, save.playerZ);
    this.player.restAtShrine();
    this.enemyManager.resetOnShrineRest(save);
    this.projectiles.clearAll();
    this.chunks.update(this.player.x, this.player.z, this.elapsedSeconds, this.cameraRig.camera.position);
    this.cameraRig.snapTo(this.player.x, this.player.y, this.player.z);
    this.setMode('playing');
    this.currentBiome = getBiomeAt(this.player.x, this.player.z);
    this.hud.showBiomeBanner(this.currentBiome);
  }

  private respawnAtLastShrine(): void {
    const save = this.saveManager.getData();
    const shrine = SHRINES.find((s) => s.id === save.lastShrineId) || SHRINES[0];
    this.pendingDeathTimer = -1;
    this.lockedEnemy = null;
    this.chunks.setBossArenaSealed(false);

    save.playerX = shrine.x;
    save.playerZ = shrine.z + 3.2;
    this.saveManager.save();

    this.player.teleportTo(shrine.x, shrine.z + 3.2);
    this.player.restAtShrine();
    this.enemyManager.resetOnShrineRest(save);
    this.projectiles.clearAll();
    this.chunks.update(this.player.x, this.player.z, this.elapsedSeconds, this.cameraRig.camera.position);
    this.cameraRig.snapTo(this.player.x, this.player.y, this.player.z);
    this.setMode('playing');
  }

  private resetAllProgress(): void {
    this.startGame(true);
  }

  private toggleLockOn(): void {
    if (this.lockedEnemy) {
      this.lockedEnemy = null;
      return;
    }
    const next = this.enemyManager.findBestLockTarget(this.player.x, this.player.z, null);
    if (next) {
      this.lockedEnemy = next;
    }
  }

  private realtimeUpdate(rawDt: number, _simTimeScale: number, renderAlpha: number): void {
    this.elapsedSeconds += rawDt;
    this.input.update(rawDt);

    // Gamepad / keyboard confirm on menus
    if (this.input.consumeBuffer('menuConfirm')) {
      if (this.mode === 'title') {
        this.startGame(!this.saveManager.hasSaveFile());
      } else if (this.mode === 'dead') {
        this.respawnAtLastShrine();
      } else if (this.mode === 'victory') {
        this.setMode('playing');
      }
    }

    // Handle global UI toggle shortcuts
    if (this.input.consumeBuffer('pause')) {
      if (this.mode === 'playing' || this.mode === 'paused' || this.mode === 'map') {
        this.togglePause();
      }
    }
    if (this.input.consumeBuffer('map')) {
      if (this.mode === 'playing' || this.mode === 'map') {
        this.toggleMap();
      }
    }

    // Validate Lock-On target still alive & within duel leash
    if (this.lockedEnemy) {
      const ld = Math.hypot(this.lockedEnemy.x - this.player.x, this.lockedEnemy.z - this.player.z);
      if (!this.lockedEnemy.isAlive() || ld > 28) {
        this.lockedEnemy = null;
      }
    }

    // Real-time 144Hz-smooth 3D character & projectile interpolation!
    this.player.renderSync(rawDt, renderAlpha);
    this.enemyManager.renderSync(rawDt, renderAlpha, this.cameraRig.camera, this.player.x, this.player.z);
    this.projectiles.interpolateVisuals(renderAlpha);

    // Update 3D Lock-On Target Reticle Ring
    if (this.lockedEnemy && this.mode === 'playing') {
      this.lockRing.visible = true;
      const rScale = (this.lockedEnemy.isBoss ? 1.5 : 1.0) * (1 + Math.sin(this.elapsedSeconds * 10) * 0.08);
      this.lockRing.position.set(
        this.lockedEnemy.model.root.position.x,
        this.lockedEnemy.model.root.position.y + 0.09,
        this.lockedEnemy.model.root.position.z
      );
      this.lockRing.scale.setScalar(rScale);
      this.lockRing.rotation.z = this.elapsedSeconds * 1.4;
    } else {
      this.lockRing.visible = false;
    }

    // Real-time camera & atmosphere always update smoothly (shake decays even during hit-stop!)
    const lockPos = this.lockedEnemy
      ? {
          x: this.lockedEnemy.model.root.position.x,
          y: this.lockedEnemy.model.root.position.y,
          z: this.lockedEnemy.model.root.position.z,
        }
      : null;

    this.cameraRig.update(
      rawDt,
      this.player.model.root.position.x,
      this.player.model.root.position.y,
      this.player.model.root.position.z,
      this.player.facingX,
      this.player.facingZ,
      this.mode === 'title',
      lockPos
    );

    const biome = getBiomeAt(this.player.x, this.player.z);
    if (this.mode === 'playing' && biome !== this.currentBiome) {
      this.currentBiome = biome;
      this.hud.showBiomeBanner(biome);
      const save = this.saveManager.getData();
      if (!save.exploredBiomes.includes(biome)) {
        save.exploredBiomes.push(biome);
        this.saveManager.save();
      }
    }

    this.atmosphere.update(rawDt, this.currentBiome, this.player.x, this.player.y, this.player.z);
    this.vfx.update(rawDt, this.cameraRig.camera, this.player.x, this.player.y, this.player.z, this.currentBiome);
    this.worldEntities.update(this.elapsedSeconds, this.player.x, this.player.z);
    this.chunks.update(this.player.x, this.player.z, this.elapsedSeconds, this.cameraRig.camera.position);
    this.postProcess.update(rawDt, this.currentBiome);

    const activeBoss = this.enemyManager.getActiveBossOrMiniBoss(this.player.x, this.player.z);
    this.hud.update(
      rawDt,
      this.player,
      this.enemyManager.enemies,
      activeBoss,
      this.saveManager.getData(),
      this.loop.getFps()
    );
    this.touchControls?.updateDynamicState(
      this.player.gourds,
      this.player.kunai,
      this.player.stance,
      Boolean(this.lockedEnemy),
      this.hasInteractAvailable,
      this.hasDangerInteract
    );
  }

  private fixedUpdate(dt: number): void {
    if (this.mode !== 'playing') return;

    const save = this.saveManager.getData();
    const tr = I18N[save.lang];
    const snap = this.input.sample();

    // Pause-safe sim-time countdowns for Death / Victory overlays (Fixes Critique 1.11!)
    if (this.pendingDeathTimer > 0) {
      this.pendingDeathTimer -= dt;
      if (this.pendingDeathTimer <= 0 && this.player.state === 'DEAD') {
        this.pendingDeathTimer = -1;
        this.setMode('dead');
        return;
      }
    }
    if (this.pendingVictoryTimer > 0) {
      this.pendingVictoryTimer -= dt;
      if (this.pendingVictoryTimer <= 0) {
        this.pendingVictoryTimer = -1;
        this.setMode('victory');
        return;
      }
    }

    // Lock-On toggle (`Q` / R3 / Mobile Lock button)
    if (this.input.consumeBuffer('lock')) {
      this.toggleLockOn();
    }

    // 1. Update Player FSM
    const lockCoords = this.lockedEnemy ? { x: this.lockedEnemy.x, z: this.lockedEnemy.z } : null;
    this.player.update(dt, snap, this.input, this.spatialHash, lockCoords, this.chunks.isBossArenaSealed());

    // Check player death -> Drop half Sen at death site (real stakes!) + save immediately!
    if (this.player.state === 'DEAD' && this.pendingDeathTimer < 0) {
      this.pendingDeathTimer = 0.95;
      this.lockedEnemy = null;
      save.stats.deaths++;
      if (save.sen > 0) {
        const lost = Math.ceil(save.sen * 0.5);
        save.sen -= lost;
        save.droppedSen = {
          x: Math.round(this.player.x * 10) / 10,
          z: Math.round(this.player.z * 10) / 10,
          amount: lost,
        };
        this.worldEntities.syncDropMarker(save);
      }
      this.saveManager.save();
      this.audio.playPostureBreak();
      this.hud.showCallout(tr.callouts.senLost, 'crimson', 1.6);
    }

    // 2. Context-Sensitive Interaction Prompt & [E] Action
    // Priority: Deathblow Execution / Stealth Backstab > Dropped Sen Reclaim > Rest Shrine > Scroll Chest
    const execTarget = this.enemyManager.findExecutableTarget(this.player.x, this.player.z);
    const nearDrop =
      save.droppedSen &&
      save.droppedSen.amount > 0 &&
      Math.hypot(this.player.x - save.droppedSen.x, this.player.z - save.droppedSen.z) < 3.4;
    const nearShrine = this.worldEntities.findNearestShrine(this.player.x, this.player.z);
    const nearChest = this.worldEntities.findNearestClosedChest(this.player.x, this.player.z);

    if (execTarget && this.player.state !== 'DEAD') {
      this.hasInteractAvailable = true;
      this.hasDangerInteract = true;
      this.hud.setInteractPrompt(
        execTarget.isBackstab ? tr.prompts.backstab : tr.prompts.execute,
        true
      );
      if (this.input.consumeBuffer('interact')) {
        this.performExecution(execTarget.enemy, execTarget.isBackstab);
      }
    } else if (nearDrop && save.droppedSen && this.player.state !== 'DEAD') {
      this.hasInteractAvailable = true;
      this.hasDangerInteract = false;
      this.hud.setInteractPrompt(`${tr.prompts.reclaimSen} (◈ ${save.droppedSen.amount})`, false);
      if (this.input.consumeBuffer('interact')) {
        save.sen += save.droppedSen.amount;
        save.droppedSen = null;
        this.worldEntities.syncDropMarker(save);
        this.saveManager.save();
        this.audio.playSenCoin();
        this.vfx.spawnShockwave(this.player.x, this.player.y, this.player.z, 0xffe46b, 0.35, 3.5, 0.45);
        this.hud.showCallout(tr.callouts.senReclaimed, 'gold', 1.7);
      }
    } else if (nearShrine && this.player.state !== 'DEAD') {
      this.hasInteractAvailable = true;
      this.hasDangerInteract = false;
      this.hud.setInteractPrompt(tr.prompts.restShrine, false);
      if (this.input.consumeBuffer('interact')) {
        this.restAtShrine(nearShrine.def.id, nearShrine.def.x, nearShrine.def.z);
      }
    } else if (nearChest && this.player.state !== 'DEAD') {
      this.hasInteractAvailable = true;
      this.hasDangerInteract = false;
      this.hud.setInteractPrompt(tr.prompts.openChest, false);
      if (this.input.consumeBuffer('interact')) {
        this.openScrollChest(nearChest.def.id);
      }
    } else {
      this.hasInteractAvailable = false;
      this.hasDangerInteract = false;
      this.hud.setInteractPrompt(null);
    }

    // 3. Resolve Player Active Katana Swing against Living Enemies
    this.resolvePlayerMeleeHits();

    // 4. Update Tactical Enemy AI & Incoming Enemy Melee Strikes
    const aiStatus = this.enemyManager.update(
      dt,
      this.player,
      this.spatialHash,
      this.projectiles,
      this.vfx,
      this.audio,
      (ev) => this.resolveEnemyStrike(ev),
      (phase) => {
        this.cameraRig.addShake(phase === 3 ? 1.0 : 0.85, 0, 1, 0.85);
        this.cameraRig.pulseZoom(phase === 3 ? -2.6 : -2.0);
        if (phase === 3) {
          this.atmosphere.triggerLightningFlash();
          this.hud.showCallout(tr.callouts.bossPhase3, 'crimson', 2.8);
        } else {
          this.hud.showCallout(tr.callouts.bossPhase2, 'crimson', 2.4);
        }
      }
    );

    // Seal Boss Arena crimson fog wall when Lord Kurogane engages!
    const bossEngaged = Boolean(this.enemyManager.boss?.isAlive() && this.enemyManager.boss.engaged);
    if (bossEngaged && !this.chunks.isBossArenaSealed()) {
      this.chunks.setBossArenaSealed(true);
    }

    // Dramatic lightning flashes during Lord Kurogane Phase 3 storm!
    if (bossEngaged && this.enemyManager.boss?.phase === 3) {
      this.bossStormTimer += dt;
      if (this.bossStormTimer >= 4.2) {
        this.bossStormTimer = 0;
        this.atmosphere.triggerLightningFlash();
      }
    } else {
      this.bossStormTimer = 0;
    }

    // 5. Update & Resolve Parriable Enemy Arrows + Player Shinobi Kunai
    this.projectiles.update(dt, this.spatialHash);
    this.resolveProjectileCollisions();

    // 6. Update Dynamic Real Japanese Music Crossfading (Explore Koto <-> Eastern Combat <-> Boss War Drums)
    this.audio.updateState(this.currentBiome, aiStatus.inCombat, aiStatus.isBossFight, dt);

    // 7. Persist player world position cleanly to localStorage every ~6s when calm & alive (Fixes Critique 1.7!)
    if (!aiStatus.inCombat && this.player.state === 'IDLE') {
      this.calmSaveTimer += dt;
      if (this.calmSaveTimer >= 6.0) {
        this.calmSaveTimer = 0;
        save.playerX = Math.round(this.player.x * 10) / 10;
        save.playerZ = Math.round(this.player.z * 10) / 10;
        this.saveManager.save();
      }
    } else {
      this.calmSaveTimer = 0;
    }
  }

  private resolvePlayerMeleeHits(): void {
    const swing = this.player.activeSwing;
    if (!swing) return;

    const save = this.saveManager.getData();
    const tr = I18N[save.lang];

    for (const enemy of this.enemyManager.enemies) {
      if (!enemy.isAlive() || swing.hitIds.has(enemy.id)) continue;

      const dx = enemy.x - swing.x;
      const dz = enemy.z - swing.z;
      const dist = Math.hypot(dx, dz);
      const effectiveRange = swing.range + (enemy.isBoss ? 1.0 : 0.45);
      if (dist > effectiveRange) continue;

      const dot = (dx / (dist || 1)) * swing.dirX + (dz / (dist || 1)) * swing.dirZ;
      if (dist > 1.25 && dot < swing.arcCos) continue;

      swing.hitIds.add(enemy.id);
      const outcome = enemy.takeHitFromPlayer(
        swing.damage,
        swing.postureDamage,
        swing.isHeavy,
        this.player.x,
        this.player.z
      );

      if (outcome === 'blocked') {
        this.vfx.spawnParrySparks(enemy.x, enemy.y, enemy.z, false);
        this.audio.playParry(false);
        this.loop.triggerHitStop(0.038);
        this.cameraRig.addShake(0.22, swing.dirX, swing.dirZ, 0.25);
      } else {
        this.vfx.spawnInkSplatter(enemy.x, enemy.y, enemy.z, swing.dirX, swing.dirZ, swing.isHeavy);
        this.audio.playHit(swing.isHeavy, false);
        this.loop.triggerHitStop(swing.isHeavy ? 0.072 : 0.048);
        this.cameraRig.addShake(swing.isHeavy ? 0.56 : 0.32, swing.dirX, swing.dirZ, swing.isHeavy ? 0.55 : 0.35);

        if (outcome === 'guard_broken') {
          this.vfx.spawnShockwave(enemy.x, enemy.y, enemy.z, 0xffb848, 0.4, 3.8, 0.34);
          this.audio.playPostureBreak();
          this.hud.showCallout(tr.callouts.guardBreak, 'gold', 1.15);
        } else if (outcome === 'posture_broken') {
          this.vfx.spawnShockwave(enemy.x, enemy.y, enemy.z, 0xffd048, 0.5, 4.6, 0.42);
          this.audio.playPostureBreak();
          this.loop.triggerHitStop(0.088);
          this.cameraRig.pulseZoom(-1.6);
          this.hud.showCallout(tr.callouts.postureBroken, 'gold', 1.4);
        } else if (outcome === 'killed') {
          this.onEnemyKilled(enemy);
        }
      }
    }
  }

  private resolveEnemyStrike(ev: EnemyAttackStrikeEvent): void {
    const enemy = ev.enemy;
    const dx = this.player.x - enemy.x;
    const dz = this.player.z - enemy.z;
    const dist = Math.hypot(dx, dz);
    if (dist > ev.range) return;

    // Directional arc check: dodging behind an enemy avoids their forward slash! (Except 360° perilous sweeps)
    if (ev.perilous !== 'sweep' && dist > 1.25) {
      const dot = (dx / dist) * enemy.facingX + (dz / dist) * enemy.facingZ;
      if (dot < 0.22) return;
    }

    const save = this.saveManager.getData();
    const tr = I18N[save.lang];

    const result = this.player.receiveIncomingAttack(
      ev.damage,
      ev.postureDamage,
      enemy.x,
      enemy.z,
      ev.perilous
    );

    if (result === 'mikiri') {
      save.stats.parries++;
      this.vfx.spawnParrySparks(
        (this.player.x + enemy.x) * 0.5,
        this.player.y + 0.2,
        (this.player.z + enemy.z) * 0.5,
        true
      );
      this.vfx.spawnShockwave(enemy.x, enemy.y, enemy.z, 0xffe478, 0.5, 5.4, 0.48);
      this.audio.playMikiriCounter();
      this.loop.triggerHitStop(0.088);
      this.postProcess.pulseParryChroma(1.0);
      this.cameraRig.addShake(0.68, -dx, -dz, 0.62);
      this.cameraRig.pulseZoom(-2.0);

      const mikiriRes = enemy.onParriedByPlayer(this.player.x, this.player.z, true);
      if (mikiriRes === 'posture_broken') {
        this.audio.playPostureBreak();
        this.hud.showCallout(tr.callouts.postureBroken, 'gold', 1.5);
      } else {
        this.hud.showCallout(tr.callouts.mikiriCounter, 'gold', 1.35);
      }
    } else if (result === 'perfect_parry') {
      save.stats.parries++;
      this.vfx.spawnParrySparks(
        (this.player.x + enemy.x) * 0.5,
        this.player.y,
        (this.player.z + enemy.z) * 0.5,
        true
      );
      this.audio.playParry(true);
      this.loop.triggerHitStop(0.068);
      this.postProcess.pulseParryChroma(0.75);
      this.cameraRig.addShake(0.45, -dx, -dz, 0.48);
      this.cameraRig.pulseZoom(-1.4);

      const parryRes = enemy.onParriedByPlayer(this.player.x, this.player.z, false);
      if (parryRes === 'posture_broken') {
        this.audio.playPostureBreak();
        this.vfx.spawnShockwave(enemy.x, enemy.y, enemy.z, 0xffd65c, 0.5, 5.0, 0.44);
        this.hud.showCallout(tr.callouts.postureBroken, 'gold', 1.45);
      } else {
        this.hud.showCallout(tr.callouts.perfectParry, 'gold', 1.0);
      }
    } else if (result === 'hit') {
      this.loop.triggerHitStop(ev.isHeavy || ev.perilous !== 'none' ? 0.075 : 0.048);
    }
  }

  private resolveProjectileCollisions(): void {
    const save = this.saveManager.getData();
    const tr = I18N[save.lang];

    for (const proj of this.projectiles.arrows) {
      if (!proj.active) continue;

      if (!proj.fromPlayer) {
        // Enemy arrow vs Player
        const dist = Math.hypot(proj.x - this.player.x, proj.z - this.player.z);
        if (dist < 1.25) {
          const res = this.player.receiveIncomingAttack(proj.damage, proj.postureDamage, proj.x, proj.z, 'none');
          if (res === 'perfect_parry') {
            save.stats.parries++;
            const shooter = this.enemyManager.enemies.find((e) => e.id === proj.ownerId && e.isAlive());
            const rx = shooter ? shooter.x - proj.x : -proj.vx;
            const rz = shooter ? shooter.z - proj.z : -proj.vz;
            this.projectiles.deflectArrow(proj, rx, rz);
            this.vfx.spawnParrySparks(this.player.x, this.player.y, this.player.z, true);
            this.audio.playParry(true);
            this.postProcess.pulseParryChroma(0.68);
            this.loop.triggerHitStop(0.055);
            this.cameraRig.addShake(0.35, -rx, -rz, 0.35);
            this.hud.showCallout(tr.callouts.arrowDeflect, 'gold', 1.15);
          } else if (res === 'blocked' || res === 'hit') {
            this.projectiles.deactivate(proj);
          }
        }
      } else {
        // Player Shinobi Kunai OR Deflected Arrow vs Enemies!
        for (const enemy of this.enemyManager.enemies) {
          if (!enemy.isAlive()) continue;
          const dist = Math.hypot(proj.x - enemy.x, proj.z - enemy.z);
          if (dist < (enemy.isBoss ? 1.55 : 1.18)) {
            const isDeflectedArrow = proj.kind === 'arrow';
            const outcome = enemy.takeHitFromPlayer(
              proj.damage,
              proj.postureDamage,
              isDeflectedArrow,
              proj.x,
              proj.z
            );
            this.projectiles.deactivate(proj);
            if (outcome === 'blocked') {
              this.vfx.spawnParrySparks(enemy.x, enemy.y, enemy.z, false);
              this.audio.playParry(false);
            } else {
              this.vfx.spawnInkSplatter(enemy.x, enemy.y, enemy.z, proj.vx, proj.vz, isDeflectedArrow);
              this.audio.playHit(isDeflectedArrow, false);
              if (isDeflectedArrow) this.loop.triggerHitStop(0.06);
              if (outcome === 'posture_broken') {
                this.audio.playPostureBreak();
                this.hud.showCallout(tr.callouts.postureBroken, 'gold', 1.35);
              } else if (outcome === 'killed') {
                this.onEnemyKilled(enemy);
              }
            }
            break;
          }
        }
      }
    }
  }

  private performExecution(enemy: EnemyUnit, isBackstab: boolean): void {
    const save = this.saveManager.getData();
    const tr = I18N[save.lang];
    save.stats.executions++;

    this.player.triggerExecution(enemy.x, enemy.z);
    this.audio.playExecution();
    this.loop.triggerHitStop(0.095);
    this.loop.triggerSlowMo(0.42, 0.24);
    this.postProcess.pulseExecutionInk(1.0);
    this.hud.triggerExecutionCinema();
    this.cameraRig.addShake(0.88, this.player.facingX, this.player.facingZ, 0.78);
    this.cameraRig.pulseZoom(-2.8);
    this.hud.showCallout(isBackstab ? tr.callouts.backstab : tr.callouts.execution, 'crimson', 1.6);

    const killed = enemy.takeExecutionDamage(isBackstab);
    if (killed) {
      this.onEnemyKilled(enemy);
    }
  }

  private onEnemyKilled(enemy: EnemyUnit): void {
    const save = this.saveManager.getData();
    const tr = I18N[save.lang];
    save.stats.kills++;
    if (this.lockedEnemy?.id === enemy.id) {
      this.lockedEnemy = null;
    }

    // Award Sen currency based on enemy rank!
    let senGain = enemy.archetype === 'ronin' ? 35 : enemy.archetype === 'archer' ? 22 : 18;
    if (enemy.isMiniBoss) senGain += 65;
    if (enemy.isBoss) senGain = 250;
    save.sen += senGain;
    this.audio.playSenCoin();

    this.vfx.spawnInkSplatter(enemy.x, enemy.y, enemy.z, this.player.facingX, this.player.facingZ, true);

    // Check Camp Liberation
    if (enemy.campId && !save.liberatedCamps.includes(enemy.campId)) {
      const remaining = this.enemyManager.enemies.filter((e) => e.campId === enemy.campId && e.isAlive());
      if (remaining.length === 0) {
        save.liberatedCamps.push(enemy.campId);
        save.sen += 50;
        this.worldEntities.markCampLiberated(enemy.campId);
        const camp = CAMPS.find((c) => c.id === enemy.campId);
        const campTitle = camp ? (save.lang === 'fa' ? camp.nameFa : camp.nameEn) : '';
        this.audio.playShrineRest();
        this.hud.showCallout(`${tr.callouts.campLiberated} — ${campTitle}`, 'gold', 2.4);
        this.saveManager.save();
      }
    }

    // Check Final Warlord Boss Defeat!
    if (enemy.isBoss) {
      save.bossDefeated = true;
      this.chunks.setBossArenaSealed(false);
      this.saveManager.save();
      this.audio.playExecution();
      this.hud.showCallout(tr.callouts.bossDefeated, 'gold', 2.8);
      this.pendingVictoryTimer = 2.1;
    }
  }

  private restAtShrine(shrineId: string, sx: number, sz: number): void {
    const save = this.saveManager.getData();
    const tr = I18N[save.lang];
    if (!save.discoveredShrines.includes(shrineId)) {
      save.discoveredShrines.push(shrineId);
      this.worldEntities.markShrineDiscovered(shrineId);
    }
    save.lastShrineId = shrineId;
    save.playerX = sx;
    save.playerZ = sz + 3.2;
    this.saveManager.save();

    this.lockedEnemy = null;
    this.chunks.setBossArenaSealed(false);
    this.player.restAtShrine();
    this.enemyManager.resetOnShrineRest(save);
    this.projectiles.clearAll();
    this.hud.showCallout(tr.callouts.shrineRested, 'gold', 1.85);
  }

  private openScrollChest(chestId: string): void {
    const save = this.saveManager.getData();
    const chest = this.worldEntities.chests.find((c) => c.def.id === chestId);
    if (!chest || chest.opened) return;

    save.openedChests.push(chestId);
    this.worldEntities.markChestOpened(chestId);

    switch (chest.def.upgradeType) {
      case 'attack':
        save.upgrades.attackLevel++;
        break;
      case 'vitality':
        save.upgrades.vitalityLevel++;
        break;
      case 'posture':
        save.upgrades.postureLevel++;
        break;
      case 'gourd':
        save.upgrades.maxGourds++;
        break;
      case 'parry':
        save.upgrades.parryLevel++;
        break;
    }
    this.player.applyUpgrades(save.upgrades, false);
    this.player.gourds = this.player.maxGourds;
    this.saveManager.save();

    this.vfx.spawnShockwave(chest.def.x, this.player.y, chest.def.z, 0xffdc64, 0.4, 4.4, 0.55);
    this.audio.playScrollPickup();
    this.hud.showCallout(save.lang === 'fa' ? chest.def.labelFa : chest.def.labelEn, 'gold', 2.4);
  }

  private render(): void {
    this.postProcess.render();
  }

  private onResize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.cameraRig.setAspect(w / h);
    this.renderer.setSize(w, h);
    this.postProcess.resize(w, h);
  }

  private exposeDebugHandle(): void {
    (window as unknown as Record<string, unknown>).__GAME__ = {
      getState: () => {
        const save = this.saveManager.getData();
        return {
          mode: this.mode,
          fps: this.loop.getFps(),
          frames: this.loop.getFrameCount(),
          biome: this.currentBiome,
          activeChunks: this.chunks.getActiveChunkCount(),
          obstacles: this.spatialHash.getObstacleCount(),
          bossSealed: this.chunks.isBossArenaSealed(),
          lockedTargetId: this.lockedEnemy?.id ?? null,
          sen: save.sen,
          player: {
            x: Number(this.player.x.toFixed(2)),
            y: Number(this.player.y.toFixed(2)),
            z: Number(this.player.z.toFixed(2)),
            hp: this.player.hp,
            maxHp: this.player.maxHp,
            stamina: Math.round(this.player.stamina),
            posture: Math.round(this.player.posture),
            kunai: this.player.kunai,
            state: this.player.state,
            stance: this.player.stance,
          },
          aliveEnemies: this.enemyManager.enemies.filter((e) => e.isAlive()).length,
          bossAlive: this.enemyManager.boss?.isAlive() ?? false,
          bossPhase: this.enemyManager.boss?.phase ?? 0,
        };
      },
      teleport: (x: number, z: number) => {
        this.lockedEnemy = null;
        this.chunks.setBossArenaSealed(false);
        this.player.teleportTo(x, z);
        this.cameraRig.snapTo(this.player.x, this.player.y, this.player.z);
        this.chunks.update(x, z, this.elapsedSeconds, this.cameraRig.camera.position);
        this.currentBiome = getBiomeAt(x, z);
        this.hud.showBiomeBanner(this.currentBiome);
      },
      startPlaying: () => this.startGame(true),
      toggleMap: () => this.toggleMap(),
      toggleLang: () => this.toggleLanguage(),
      toggleLock: () => this.toggleLockOn(),
      triggerExecutionTest: () => {
        this.postProcess.pulseExecutionInk(1.0);
        this.hud.triggerExecutionCinema();
      },
    };
  }
}
