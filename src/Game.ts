import * as THREE from 'three';
import { AudioEngine } from './audio/AudioEngine';
import { EnemyManager, type EnemyAttackStrikeEvent, type EnemyUnit } from './combat/EnemyAI';
import { PlayerController } from './combat/PlayerController';
import { ProjectilePool } from './combat/ProjectilePool';
import { AssetLoader, type LoadedAssets } from './engine/AssetLoader';
import { CameraRig } from './engine/CameraRig';
import { InputManager } from './engine/InputManager';
import { GameLoop } from './engine/Loop';
import { AtmosphereController } from './engine/Shaders';
import { VfxPool } from './engine/VfxPool';
import { I18N } from './i18n';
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
 * Main Game Orchestrator for Shadow of the Maple (سایه افرا)
 * Connects Three.js HD-2D renderer, chunk streaming, Sekiro combat FSM,
 * tactical squad AI, procedural Web Audio, SaveManager, and bilingual HUD.
 */
export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly cameraRig: CameraRig;
  private readonly atmosphere: AtmosphereController;
  private readonly vfx: VfxPool;
  private readonly input: InputManager;
  private readonly audio: AudioEngine;
  private readonly saveManager: SaveManager;
  private readonly spatialHash: SpatialHash;
  private readonly projectiles: ProjectilePool;
  private readonly loop: GameLoop;

  private assets!: LoadedAssets;
  private chunks!: ChunkManager;
  private worldEntities!: WorldEntities;
  private player!: PlayerController;
  private enemyManager!: EnemyManager;
  private hud!: HudUI;
  private touchControls!: TouchControls;

  private mode: AppMode = 'title';
  private currentBiome: BiomeId = 'bamboo';
  private elapsedSeconds = 0;
  private deathBannerTriggered = false;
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
    this.renderer.toneMappingExposure = 1.24;

    this.scene = new THREE.Scene();
    this.cameraRig = new CameraRig(window.innerWidth / window.innerHeight);
    this.atmosphere = new AtmosphereController(this.scene);
    this.vfx = new VfxPool(this.scene);
    this.input = new InputManager(this.canvas);
    this.audio = new AudioEngine();
    this.saveManager = new SaveManager();
    this.spatialHash = new SpatialHash(12);
    this.projectiles = new ProjectilePool(this.scene, 32);

    this.loop = new GameLoop(
      (dt) => this.fixedUpdate(dt),
      (rawDt, hitStopped) => this.realtimeUpdate(rawDt, hitStopped),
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

    this.chunks = new ChunkManager(this.scene, this.assets, this.spatialHash);
    this.worldEntities = new WorldEntities(this.scene, this.assets, saveData);
    this.player = new PlayerController(
      this.scene,
      this.assets,
      saveData.upgrades,
      this.audio,
      this.vfx,
      this.cameraRig
    );
    this.player.teleportTo(saveData.playerX, saveData.playerZ);

    this.enemyManager = new EnemyManager(this.scene, this.assets, saveData);
    this.chunks.update(this.player.x, this.player.z, 0);
    this.cameraRig.snapTo(this.player.x, this.player.y, this.player.z);
    this.currentBiome = getBiomeAt(this.player.x, this.player.z);

    this.hud = new HudUI(
      this.uiRoot,
      this.assets.crestUrl,
      saveData,
      this.saveManager.hasSaveFile(),
      {
        onStartNew: () => this.startGame(true),
        onContinue: () => this.startGame(false),
        onResume: () => this.setMode('playing'),
        onReturnShrine: () => this.respawnAtLastShrine(),
        onResetSave: () => this.resetAllProgress(),
        onRespawn: () => this.respawnAtLastShrine(),
        onToggleLang: () => this.toggleLanguage(),
        onFastTravel: (shrineId) => this.fastTravelToShrine(shrineId),
        onToggleMap: () => this.toggleMap(),
        onTogglePause: () => this.togglePause(),
        onVolumeChange: (val) => {
          saveData.settings.masterVolume = val;
          this.audio.setMasterVolume(val);
          this.saveManager.save();
        },
        onToggleMusic: () => {
          saveData.settings.musicEnabled = !saveData.settings.musicEnabled;
          this.audio.setMusicEnabled(saveData.settings.musicEnabled);
          this.saveManager.save();
          this.hud.setPauseOpen(this.mode === 'paused', saveData);
        },
        onShakeChange: (val) => {
          saveData.settings.shakeStrength = val;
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
    if (newRun) {
      const fresh = this.saveManager.reset();
      this.player.applyUpgrades(fresh.upgrades, true);
      this.player.teleportTo(fresh.playerX, fresh.playerZ);
      this.worldEntities.syncSave(fresh);
      this.enemyManager.resetOnShrineRest(fresh);
      this.projectiles.clearAll();
      this.chunks.update(this.player.x, this.player.z, this.elapsedSeconds);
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

  private fastTravelToShrine(shrineId: string): void {
    const shrine = SHRINES.find((s) => s.id === shrineId);
    if (!shrine) return;
    const save = this.saveManager.getData();
    save.lastShrineId = shrine.id;
    save.playerX = shrine.x;
    save.playerZ = shrine.z + 3.2;
    this.saveManager.save();

    this.player.teleportTo(save.playerX, save.playerZ);
    this.player.restAtShrine();
    this.enemyManager.resetOnShrineRest(save);
    this.projectiles.clearAll();
    this.chunks.update(this.player.x, this.player.z, this.elapsedSeconds);
    this.cameraRig.snapTo(this.player.x, this.player.y, this.player.z);
    this.setMode('playing');
    this.currentBiome = getBiomeAt(this.player.x, this.player.z);
    this.hud.showBiomeBanner(this.currentBiome);
  }

  private respawnAtLastShrine(): void {
    const save = this.saveManager.getData();
    const shrine = SHRINES.find((s) => s.id === save.lastShrineId) || SHRINES[0];
    this.deathBannerTriggered = false;
    this.player.teleportTo(shrine.x, shrine.z + 3.2);
    this.player.restAtShrine();
    this.enemyManager.resetOnShrineRest(save);
    this.projectiles.clearAll();
    this.chunks.update(this.player.x, this.player.z, this.elapsedSeconds);
    this.cameraRig.snapTo(this.player.x, this.player.y, this.player.z);
    this.setMode('playing');
  }

  private resetAllProgress(): void {
    this.startGame(true);
  }

  private realtimeUpdate(rawDt: number, _isHitStopped: boolean): void {
    this.elapsedSeconds += rawDt;
    this.input.update(rawDt);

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

    // Real-time camera & atmosphere always update smoothly (shake decays even during hit-stop!)
    this.cameraRig.update(
      rawDt,
      this.player.x,
      this.player.y,
      this.player.z,
      this.player.facingX,
      this.player.facingZ,
      this.mode === 'title'
    );

    const biome = getBiomeAt(this.player.x, this.player.z);
    if (this.mode === 'playing' && biome !== this.currentBiome) {
      this.currentBiome = biome;
      this.hud.showBiomeBanner(biome);
    }

    this.atmosphere.update(rawDt, this.currentBiome, this.player.x, this.player.y, this.player.z);
    this.vfx.update(rawDt, this.cameraRig.camera, this.player.x, this.player.y, this.player.z, this.currentBiome);
    this.worldEntities.update(this.elapsedSeconds);
    this.chunks.update(this.player.x, this.player.z, this.elapsedSeconds);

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
      this.player.stance,
      this.hasInteractAvailable,
      this.hasDangerInteract
    );
  }

  private fixedUpdate(dt: number): void {
    if (this.mode !== 'playing') return;

    const save = this.saveManager.getData();
    const tr = I18N[save.lang];
    const snap = this.input.sample();

    // 1. Update Player FSM
    this.player.update(dt, snap, this.input, this.spatialHash);

    // Check player death
    if (this.player.state === 'DEAD' && !this.deathBannerTriggered) {
      this.deathBannerTriggered = true;
      save.stats.deaths++;
      this.saveManager.save();
      this.audio.playPostureBreak();
      window.setTimeout(() => {
        if (this.player.state === 'DEAD') this.setMode('dead');
      }, 950);
    }

    // 2. Context-Sensitive Interaction Prompt & [E] Action
    // Priority: Deathblow Execution / Stealth Backstab > Rest Shrine > Scroll Chest
    const execTarget = this.enemyManager.findExecutableTarget(this.player.x, this.player.z);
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
      () => {
        this.cameraRig.addShake(0.85, 0, 1, 0.8);
        this.cameraRig.pulseZoom(-2.0);
        this.hud.showCallout(tr.callouts.bossPhase2, 'crimson', 2.4);
      }
    );

    // 5. Update & Resolve Parriable Arrow Projectiles
    this.projectiles.update(dt, this.spatialHash);
    this.resolveArrowCollisions();

    // 6. Update Dynamic Japanese Procedural Music Intensity (Taiko drums ramp smoothly in combat!)
    this.audio.updateState(this.currentBiome, aiStatus.inCombat, aiStatus.isBossFight, dt);

    // Keep player position persisted periodically when calm
    if (!aiStatus.inCombat && this.player.state === 'IDLE') {
      save.playerX = Math.round(this.player.x * 10) / 10;
      save.playerZ = Math.round(this.player.z * 10) / 10;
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
      if (dist > 1.3 && dot < swing.arcCos) continue;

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

    const save = this.saveManager.getData();
    const tr = I18N[save.lang];

    const result = this.player.receiveIncomingAttack(
      ev.damage,
      ev.postureDamage,
      enemy.x,
      enemy.z,
      ev.isUnblockable
    );

    if (result === 'perfect_parry') {
      save.stats.parries++;
      this.vfx.spawnParrySparks(
        (this.player.x + enemy.x) * 0.5,
        this.player.y,
        (this.player.z + enemy.z) * 0.5,
        true
      );
      this.audio.playParry(true);
      this.loop.triggerHitStop(0.068);
      this.cameraRig.addShake(0.45, -dx, -dz, 0.48);
      this.cameraRig.pulseZoom(-1.4);

      const parryRes = enemy.onParriedByPlayer(this.player.x, this.player.z);
      if (parryRes === 'posture_broken') {
        this.audio.playPostureBreak();
        this.vfx.spawnShockwave(enemy.x, enemy.y, enemy.z, 0xffd65c, 0.5, 5.0, 0.44);
        this.hud.showCallout(tr.callouts.postureBroken, 'gold', 1.45);
      } else {
        this.hud.showCallout(tr.callouts.perfectParry, 'gold', 1.0);
      }
    } else if (result === 'hit') {
      this.loop.triggerHitStop(ev.isHeavy ? 0.075 : 0.048);
    }
  }

  private resolveArrowCollisions(): void {
    const save = this.saveManager.getData();
    const tr = I18N[save.lang];

    for (const arrow of this.projectiles.arrows) {
      if (!arrow.active) continue;

      if (!arrow.fromPlayer) {
        // Check hit/deflect against Player
        const dist = Math.hypot(arrow.x - this.player.x, arrow.z - this.player.z);
        if (dist < 1.25) {
          const res = this.player.receiveIncomingAttack(arrow.damage, arrow.postureDamage, arrow.x, arrow.z, false);
          if (res === 'perfect_parry') {
            save.stats.parries++;
            // Reflect arrow right back toward shooter (or reverse velocity)!
            const shooter = this.enemyManager.enemies.find((e) => e.id === arrow.ownerId && e.isAlive());
            const rx = shooter ? shooter.x - arrow.x : -arrow.vx;
            const rz = shooter ? shooter.z - arrow.z : -arrow.vz;
            this.projectiles.deflectArrow(arrow, rx, rz);
            this.vfx.spawnParrySparks(this.player.x, this.player.y, this.player.z, true);
            this.audio.playParry(true);
            this.loop.triggerHitStop(0.055);
            this.cameraRig.addShake(0.35, -rx, -rz, 0.35);
            this.hud.showCallout(tr.callouts.arrowDeflect, 'gold', 1.15);
          } else if (res === 'blocked' || res === 'hit') {
            this.projectiles.deactivate(arrow);
          }
        }
      } else {
        // Reflected arrow flying back at enemies!
        for (const enemy of this.enemyManager.enemies) {
          if (!enemy.isAlive()) continue;
          const dist = Math.hypot(arrow.x - enemy.x, arrow.z - enemy.z);
          if (dist < (enemy.isBoss ? 1.5 : 1.15)) {
            const outcome = enemy.takeHitFromPlayer(arrow.damage, arrow.postureDamage, true, arrow.x, arrow.z);
            this.projectiles.deactivate(arrow);
            this.vfx.spawnInkSplatter(enemy.x, enemy.y, enemy.z, arrow.vx, arrow.vz, true);
            this.audio.playHit(true, false);
            this.loop.triggerHitStop(0.06);
            if (outcome === 'posture_broken') {
              this.audio.playPostureBreak();
              this.hud.showCallout(tr.callouts.postureBroken, 'gold', 1.35);
            } else if (outcome === 'killed') {
              this.onEnemyKilled(enemy);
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
    this.loop.triggerHitStop(0.105);
    this.cameraRig.addShake(0.82, this.player.facingX, this.player.facingZ, 0.72);
    this.cameraRig.pulseZoom(-2.4);
    this.hud.showCallout(isBackstab ? tr.callouts.backstab : tr.callouts.execution, 'crimson', 1.5);

    const killed = enemy.takeExecutionDamage(isBackstab);
    if (killed) {
      this.onEnemyKilled(enemy);
    }
  }

  private onEnemyKilled(enemy: EnemyUnit): void {
    const save = this.saveManager.getData();
    const tr = I18N[save.lang];
    save.stats.kills++;
    this.vfx.spawnInkSplatter(enemy.x, enemy.y, enemy.z, this.player.facingX, this.player.facingZ, true);

    // Check Camp Liberation
    if (enemy.campId && !save.liberatedCamps.includes(enemy.campId)) {
      const remaining = this.enemyManager.enemies.filter((e) => e.campId === enemy.campId && e.isAlive());
      if (remaining.length === 0) {
        save.liberatedCamps.push(enemy.campId);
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
      this.saveManager.save();
      this.audio.playExecution();
      this.hud.showCallout(tr.callouts.bossDefeated, 'gold', 2.8);
      window.setTimeout(() => {
        this.setMode('victory');
      }, 2100);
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
    this.renderer.render(this.scene, this.cameraRig.camera);
  }

  private onResize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.cameraRig.setAspect(w / h);
    this.renderer.setSize(w, h);
  }

  private exposeDebugHandle(): void {
    (window as unknown as Record<string, unknown>).__GAME__ = {
      getState: () => ({
        mode: this.mode,
        fps: this.loop.getFps(),
        frames: this.loop.getFrameCount(),
        biome: this.currentBiome,
        activeChunks: this.chunks.getActiveChunkCount(),
        obstacles: this.spatialHash.getObstacleCount(),
        player: {
          x: Number(this.player.x.toFixed(2)),
          y: Number(this.player.y.toFixed(2)),
          z: Number(this.player.z.toFixed(2)),
          hp: this.player.hp,
          maxHp: this.player.maxHp,
          stamina: Math.round(this.player.stamina),
          posture: Math.round(this.player.posture),
          state: this.player.state,
          stance: this.player.stance,
        },
        aliveEnemies: this.enemyManager.enemies.filter((e) => e.isAlive()).length,
        bossAlive: this.enemyManager.boss?.isAlive() ?? false,
      }),
      teleport: (x: number, z: number) => {
        this.player.teleportTo(x, z);
        this.chunks.update(x, z, this.elapsedSeconds);
        this.cameraRig.snapTo(this.player.x, this.player.y, this.player.z);
        this.currentBiome = getBiomeAt(x, z);
        this.hud.showBiomeBanner(this.currentBiome);
      },
      startPlaying: () => this.startGame(true),
      toggleMap: () => this.toggleMap(),
      toggleLang: () => this.toggleLanguage(),
    };
  }
}
