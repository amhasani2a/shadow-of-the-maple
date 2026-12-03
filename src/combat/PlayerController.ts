import * as THREE from 'three';
import type { AudioEngine } from '../audio/AudioEngine';
import type { CameraRig } from '../engine/CameraRig';
import type { InputManager } from '../engine/InputManager';
import type { VfxPool } from '../engine/VfxPool';
import { SamuraiModel3D } from '../models/SamuraiModel3D';
import type { InputSnapshot, PerilousType, PlayerStateName, PlayerUpgrades, SwordStance } from '../types';
import type { SpatialHash } from '../world/SpatialHash';
import { getFootstepSurface, getTerrainHeight, isDeepWater } from '../world/TerrainHeight';
import { BOSS_ARENA, WORLD_HALF_EXTENT } from '../world/WorldConfig';
import type { ProjectilePool } from './ProjectilePool';

export interface ActiveSwingHitbox {
  id: number;
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  range: number;
  arcCos: number;
  damage: number;
  postureDamage: number;
  isHeavy: boolean;
  hitIds: Set<string>;
}

/**
 * True 3D Samurai Player FSM & Sekiro-Grade Combat Controller
 * Fixes ALL audit exploits & elevates skill ceiling:
 *  - Strictly 1 state transition per tick (zero heal-cancel / iframe-attack exploits!)
 *  - Anti-Spam Parry Decay: spamming guard within 0.62s shrinks deflect window [1, 0.58, 0.30, 0.12, 0]
 *  - No immortal 88% posture cap (high posture carries real risk!)
 *  - Committed Heal Gourd sip (HP restores mid-animation at 0.24s!)
 *  - Balanced Dodge i-frames (0.20s core window inside 0.34s dash) + Mikiri Counter vs Perilous 危 Thrusts!
 *  - Raycast mouse aim + Target Lock-On facing + Shinobi Kunai throws!
 *  - Smooth 144Hz interpolated 3D skeletal animation!
 */
export class PlayerController {
  public readonly model: SamuraiModel3D;

  public x = -54;
  public y = 1;
  public z = 60.5;
  public prevX = -54;
  public prevY = 1;
  public prevZ = 60.5;
  public vx = 0;
  public vz = 0;
  public facingX = 1;
  public facingZ = 0;

  public state: PlayerStateName = 'IDLE';
  public stateTimer = 0;
  public stance: SwordStance = 'wind';

  public hp = 120;
  public maxHp = 120;
  public stamina = 100;
  public maxStamina = 100;
  public posture = 0;
  public maxPosture = 100;
  public gourds = 3;
  public maxGourds = 3;
  public kunai = 6;
  public readonly maxKunai = 6;

  public activeSwing: ActiveSwingHitbox | null = null;
  private swingSerial = 1;

  // Anti-spam Sekiro parry tracking
  private parryWindowTimer = 0;
  private parrySpamCount = 0;
  private timeSinceLastParryPress = 10;

  private iframeTimer = 0;
  private hitFlashTimer = 0;
  private staminaRegenDelay = 0;
  private postureDecayDelay = 0;
  private footstepTimer = 0;
  private healApplied = false;
  private kunaiFired = false;
  private dodgeDirX = 1;
  private dodgeDirZ = 0;
  private upgrades: PlayerUpgrades;

  constructor(
    scene: THREE.Scene,
    upgrades: PlayerUpgrades,
    private readonly audio: AudioEngine,
    private readonly vfx: VfxPool,
    private readonly cameraRig: CameraRig,
    private readonly projectiles: ProjectilePool
  ) {
    this.upgrades = upgrades;
    this.model = new SamuraiModel3D('player', 1.0);
    scene.add(this.model.root);
    this.applyUpgrades(upgrades, true);
  }

  public applyUpgrades(upgrades: PlayerUpgrades, fullRefill = false): void {
    this.upgrades = upgrades;
    this.maxHp = 120 + upgrades.vitalityLevel * 25;
    this.maxStamina = 100 + upgrades.postureLevel * 20;
    this.maxPosture = 100 + upgrades.postureLevel * 25;
    this.maxGourds = upgrades.maxGourds;
    if (fullRefill) {
      this.hp = this.maxHp;
      this.stamina = this.maxStamina;
      this.posture = 0;
      this.gourds = this.maxGourds;
      this.kunai = this.maxKunai;
    } else {
      this.hp = Math.min(this.maxHp, this.hp + 25);
      this.gourds = Math.min(this.maxGourds, this.gourds);
    }
  }

  public getAttackMultiplier(): number {
    return 1 + this.upgrades.attackLevel * 0.16;
  }

  public getParryWindowDuration(): number {
    return 0.21 + this.upgrades.parryLevel * 0.04;
  }

  public teleportTo(x: number, z: number): void {
    this.x = x;
    this.z = z;
    this.y = getTerrainHeight(x, z);
    this.prevX = this.x;
    this.prevY = this.y;
    this.prevZ = this.z;
    this.vx = 0;
    this.vz = 0;
    this.state = 'IDLE';
    this.stateTimer = 0;
    this.activeSwing = null;
    this.model.root.position.set(this.x, this.y, this.z);
  }

  public restAtShrine(): void {
    this.hp = this.maxHp;
    this.stamina = this.maxStamina;
    this.posture = 0;
    this.gourds = this.maxGourds;
    this.kunai = this.maxKunai;
    this.parrySpamCount = 0;
    this.state = 'IDLE';
    this.stateTimer = 0;
    this.activeSwing = null;
    this.vfx.spawnShockwave(this.x, this.y, this.z, 0xffd86b, 0.5, 5.2, 0.65);
    this.audio.playShrineRest();
  }

  public isInvulnerable(): boolean {
    return this.iframeTimer > 0 || this.state === 'EXECUTION' || this.state === 'DEAD';
  }

  public isDodging(): boolean {
    return this.state === 'DODGE' && this.stateTimer < 0.24;
  }

  public isPerfectParryActive(): boolean {
    return this.parryWindowTimer > 0 && (this.state === 'GUARD' || this.state === 'PARRY_SUCCESS');
  }

  public isGuarding(): boolean {
    return this.state === 'GUARD' || this.state === 'PARRY_SUCCESS';
  }

  public triggerExecution(targetX: number, targetZ: number): void {
    const dx = targetX - this.x;
    const dz = targetZ - this.z;
    const dist = Math.hypot(dx, dz) || 1;
    this.facingX = dx / dist;
    this.facingZ = dz / dist;

    this.x = targetX - this.facingX * 1.35;
    this.z = targetZ - this.facingZ * 1.35;
    this.y = getTerrainHeight(this.x, this.z);
    this.prevX = this.x;
    this.prevY = this.y;
    this.prevZ = this.z;
    this.vx = 0;
    this.vz = 0;
    this.state = 'EXECUTION';
    this.stateTimer = 0;
    this.iframeTimer = 0.65;
    this.activeSwing = null;
    this.hp = Math.min(this.maxHp, this.hp + 18);
    this.model.pulseSquash(1.22, 0.86);

    const yaw = Math.atan2(this.facingX, this.facingZ) - Math.PI / 2;
    this.vfx.spawnSlashArc(this.x + this.facingX * 0.9, this.y, this.z + this.facingZ * 0.9, yaw, 1.5, 0xfff0d0, 0xe81e14, 0.36);
    this.vfx.spawnInkSplatter(targetX, this.y, targetZ, this.facingX, this.facingZ, true);
    this.vfx.spawnShockwave(targetX, this.y, targetZ, 0xe8281c, 0.4, 5.2, 0.42);
  }

  /**
   * Resolves incoming enemy attack against player.
   * Supports Perilous 危 (unblockable/unparriable Sweep & Thrust) AND Mikiri Counter when dodging into a Thrust!
   */
  public receiveIncomingAttack(
    damage: number,
    postureDamage: number,
    fromX: number,
    fromZ: number,
    perilous: PerilousType = 'none'
  ): 'mikiri' | 'perfect_parry' | 'blocked' | 'dodged' | 'hit' {
    if (this.state === 'DEAD') return 'dodged';

    const dx = this.x - fromX;
    const dz = this.z - fromZ;
    const len = Math.hypot(dx, dz) || 1;
    const pushX = dx / len;
    const pushZ = dz / len;

    // 1. MIKIRI COUNTER! Dodging toward an incoming Perilous (危) Thrust pins the enemy blade!
    if (perilous === 'thrust' && this.isDodging()) {
      const towardEnemyDot = this.dodgeDirX * (-pushX) + this.dodgeDirZ * (-pushZ);
      if (towardEnemyDot > 0.25) {
        this.state = 'PARRY_SUCCESS';
        this.stateTimer = 0;
        this.iframeTimer = 0.35;
        this.stamina = Math.min(this.maxStamina, this.stamina + 25);
        this.parrySpamCount = 0;
        this.model.pulseSquash(1.2, 0.85);
        return 'mikiri';
      }
    }

    if (this.isInvulnerable()) return 'dodged';

    const isUnblockable = perilous !== 'none';

    // 2. Perfect Parry (disabled on Perilous 危 attacks so player MUST read & dodge/Mikiri!)
    if (!isUnblockable && this.isPerfectParryActive()) {
      this.state = 'PARRY_SUCCESS';
      this.stateTimer = 0;
      this.parrySpamCount = 0; // Clean deflect resets spam penalty!
      this.parryWindowTimer = 0.14;
      // Realistic posture gain without immortal 88% cap! (Clamped to 96% on deflect so a perfect deflect won't break you, but 1 missed guard WILL!)
      this.posture = Math.min(this.maxPosture * 0.96, this.posture + postureDamage * 0.34);
      this.stamina = Math.min(this.maxStamina, this.stamina + 12);
      this.postureDecayDelay = 0.95;
      this.hitFlashTimer = 0.12;
      this.model.pulseSquash(1.16, 0.9);
      this.vx = pushX * 2.4;
      this.vz = pushZ * 2.4;
      return 'perfect_parry';
    }

    // 3. Standard Guard Block (Perilous 危 shatters guard!)
    if (!isUnblockable && this.isGuarding()) {
      this.stamina = Math.max(0, this.stamina - postureDamage * 0.78);
      this.posture = Math.min(this.maxPosture, this.posture + postureDamage * 0.85);
      this.staminaRegenDelay = 0.8;
      this.postureDecayDelay = 1.6;
      this.vx = pushX * 5.2;
      this.vz = pushZ * 5.2;
      this.vfx.spawnParrySparks(this.x - pushX * 0.5, this.y, this.z - pushZ * 0.5, false);
      this.audio.playParry(false);
      this.cameraRig.addShake(0.24, pushX, pushZ, 0.32);

      if (this.posture >= this.maxPosture) {
        this.state = 'STAGGERED';
        this.stateTimer = 0;
        this.posture = this.maxPosture * 0.55;
        this.audio.playPostureBreak();
      }
      return 'blocked';
    }

    // 4. Direct Hit (Stone Stance Heavy has poise/hyper-armor unless Perilous!)
    const hyperArmor = !isUnblockable && this.state === 'HEAVY_ATTACK' && this.stance === 'stone';
    const actualDmg = hyperArmor ? Math.round(damage * 0.68) : damage;

    this.hp = Math.max(0, this.hp - actualDmg);
    this.posture = Math.min(this.maxPosture, this.posture + postureDamage * 0.58);
    this.postureDecayDelay = 1.8;
    this.hitFlashTimer = 0.16;
    if (!hyperArmor) this.activeSwing = null;

    this.vfx.spawnInkSplatter(this.x, this.y, this.z, pushX, pushZ, actualDmg >= 22 || isUnblockable);
    this.audio.playHit(actualDmg >= 22 || isUnblockable, true);
    this.cameraRig.addShake(isUnblockable ? 0.78 : actualDmg >= 22 ? 0.6 : 0.42, pushX, pushZ, 0.55);

    if (this.hp <= 0) {
      this.state = 'DEAD';
      this.stateTimer = 0;
      this.activeSwing = null;
      return 'hit';
    }

    if (!hyperArmor) {
      this.state = 'HURT';
      this.stateTimer = 0;
      this.vx = pushX * (isUnblockable ? 9.5 : 7.2);
      this.vz = pushZ * (isUnblockable ? 9.5 : 7.2);
      this.model.pulseSquash(0.84, 1.15);
    }

    return 'hit';
  }

  public update(
    dt: number,
    input: InputSnapshot,
    inputMgr: InputManager,
    spatialHash: SpatialHash,
    lockTarget: { x: number; z: number } | null,
    bossArenaSealed: boolean
  ): void {
    this.prevX = this.x;
    this.prevY = this.y;
    this.prevZ = this.z;

    this.stateTimer += dt;
    this.timeSinceLastParryPress += dt;
    if (this.parryWindowTimer > 0) this.parryWindowTimer = Math.max(0, this.parryWindowTimer - dt);
    if (this.iframeTimer > 0) this.iframeTimer = Math.max(0, this.iframeTimer - dt);
    if (this.hitFlashTimer > 0) this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    if (this.staminaRegenDelay > 0) this.staminaRegenDelay = Math.max(0, this.staminaRegenDelay - dt);
    if (this.postureDecayDelay > 0) this.postureDecayDelay = Math.max(0, this.postureDecayDelay - dt);

    if (this.staminaRegenDelay <= 0 && this.state !== 'SPRINT' && this.state !== 'DODGE') {
      const rate = this.isGuarding() ? 18 : 34;
      this.stamina = Math.min(this.maxStamina, this.stamina + rate * dt);
    }
    if (this.postureDecayDelay <= 0 && this.posture > 0) {
      const rate = this.isGuarding() ? 26 : 14;
      this.posture = Math.max(0, this.posture - rate * dt);
    }

    if (this.state === 'DEAD') {
      this.vx *= Math.exp(-8 * dt);
      this.vz *= Math.exp(-8 * dt);
      return;
    }

    // Stance switch is free outside Execution
    if (inputMgr.consumeBuffer('stance') && this.state !== 'EXECUTION') {
      this.stance = this.stance === 'wind' ? 'stone' : 'wind';
      this.vfx.spawnShockwave(this.x, this.y, this.z, this.stance === 'wind' ? 0xcceeff : 0xffb852, 0.3, 2.4, 0.26);
      this.audio.playSlash(this.stance === 'stone', this.stance);
    }

    // ============ STRICT SINGLE-ACTION TRANSITION PER TICK (Fixes Critique 1.1!) ============
    const canAct =
      this.state === 'IDLE' ||
      this.state === 'MOVE' ||
      this.state === 'SPRINT' ||
      this.state === 'GUARD' ||
      this.state === 'PARRY_SUCCESS';

    const canCancel =
      canAct ||
      ((this.state === 'ATTACK_1' || this.state === 'ATTACK_2' || this.state === 'ATTACK_3') && this.stateTimer > 0.20);

    const stanceSpeed = this.stance === 'wind' ? 0.86 : 1.05;
    const staminaCostMul = this.stance === 'wind' ? 0.85 : 1.08;

    let transitioned = false;

    // Priority 1: Parry / Guard (with Sekiro Anti-Spam Penalty — Fixes Critique 1.2!)
    if (!transitioned && canCancel && inputMgr.consumeBuffer('parry')) {
      const spamMultipliers = [1.0, 0.58, 0.30, 0.12, 0.0];
      if (this.timeSinceLastParryPress < 0.62) {
        this.parrySpamCount = Math.min(4, this.parrySpamCount + 1);
      } else {
        this.parrySpamCount = 0;
      }
      this.timeSinceLastParryPress = 0;
      this.parryWindowTimer = this.getParryWindowDuration() * spamMultipliers[this.parrySpamCount];

      this.state = 'GUARD';
      this.stateTimer = 0;
      this.activeSwing = null;
      this.model.pulseSquash(1.08, 0.94);
      transitioned = true;
    }

    // Priority 2: Dodge Dash (24 stamina, crisp 0.20s core i-frames inside 0.34s dash)
    if (!transitioned && canCancel && this.stamina >= 24 && inputMgr.consumeBuffer('dodge')) {
      this.stamina -= 24;
      this.staminaRegenDelay = 0.52;
      this.state = 'DODGE';
      this.stateTimer = 0;
      this.activeSwing = null;
      this.iframeTimer = 0.21;

      const mvLen = Math.hypot(input.moveX, input.moveZ);
      this.dodgeDirX = mvLen > 0.15 ? input.moveX / mvLen : this.facingX;
      this.dodgeDirZ = mvLen > 0.15 ? input.moveZ / mvLen : this.facingZ;
      this.facingX = this.dodgeDirX;
      this.facingZ = this.dodgeDirZ;

      this.model.pulseSquash(1.22, 0.84);
      this.vfx.spawnDustPuff(this.x, this.y, this.z, 8);
      this.audio.playDodge();
      transitioned = true;
    }

    // Priority 3: Committed Heal Gourd (restores HP at 0.24s mid-sip — zero instant-heal exploit!)
    if (!transitioned && canAct && this.gourds > 0 && this.hp < this.maxHp && inputMgr.consumeBuffer('heal')) {
      this.state = 'HEAL';
      this.stateTimer = 0;
      this.healApplied = false;
      this.activeSwing = null;
      this.vx *= 0.2;
      this.vz *= 0.2;
      transitioned = true;
    }

    // Priority 4: Shinobi Kunai Ranged Throw!
    if (!transitioned && canAct && this.kunai > 0 && inputMgr.consumeBuffer('kunai')) {
      this.state = 'KUNAI';
      this.stateTimer = 0;
      this.kunaiFired = false;
      this.activeSwing = null;
      this.orientForCombat(input, lockTarget);
      transitioned = true;
    }

    // Priority 5: Heavy Guard-Breaker & 3-Hit Light Combo Chain
    if (!transitioned && canAct && inputMgr.consumeBuffer('heavy') && this.stamina >= 24) {
      this.startAttack('HEAVY_ATTACK', input, lockTarget, 24 * staminaCostMul);
      transitioned = true;
    } else if (!transitioned && canAct && inputMgr.consumeBuffer('light') && this.stamina >= 11) {
      this.startAttack('ATTACK_1', input, lockTarget, 11 * staminaCostMul);
      transitioned = true;
    } else if (
      !transitioned &&
      this.state === 'ATTACK_1' &&
      this.stateTimer >= 0.20 * stanceSpeed &&
      inputMgr.consumeBuffer('light') &&
      this.stamina >= 11
    ) {
      this.startAttack('ATTACK_2', input, lockTarget, 11 * staminaCostMul);
      transitioned = true;
    } else if (
      !transitioned &&
      this.state === 'ATTACK_2' &&
      this.stateTimer >= 0.21 * stanceSpeed &&
      inputMgr.consumeBuffer('light') &&
      this.stamina >= 13
    ) {
      this.startAttack('ATTACK_3', input, lockTarget, 13 * staminaCostMul);
      transitioned = true;
    }

    // ============ UPDATE ACTIVE STATE ============
    switch (this.state) {
      case 'IDLE':
      case 'MOVE':
      case 'SPRINT': {
        const mvLen = Math.hypot(input.moveX, input.moveZ);
        if (mvLen > 0.08) {
          const isSprint = input.sprint && this.stamina > 8;
          if (isSprint) {
            this.stamina = Math.max(0, this.stamina - 18 * dt);
            this.staminaRegenDelay = 0.4;
          }
          const baseSpd = this.stance === 'wind' ? 8.4 : 7.4;
          const spd = isSprint ? baseSpd * 1.44 : baseSpd;
          this.vx += (input.moveX * spd - this.vx) * Math.min(1, dt * 16);
          this.vz += (input.moveZ * spd - this.vz) * Math.min(1, dt * 16);

          if (lockTarget && !isSprint) {
            const ldx = lockTarget.x - this.x;
            const ldz = lockTarget.z - this.z;
            const ld = Math.hypot(ldx, ldz) || 1;
            this.facingX = ldx / ld;
            this.facingZ = ldz / ld;
          } else {
            this.facingX = input.moveX / mvLen;
            this.facingZ = input.moveZ / mvLen;
          }

          this.state = isSprint ? 'SPRINT' : 'MOVE';
          this.footstepTimer -= dt * (isSprint ? 1.45 : 1.0);
          if (this.footstepTimer <= 0) {
            this.footstepTimer = 0.34;
            this.audio.playFootstep(getFootstepSurface(this.x, this.z));
            if (isSprint) this.vfx.spawnDustPuff(this.x, this.y, this.z, 2);
          }
        } else {
          this.vx *= Math.exp(-18 * dt);
          this.vz *= Math.exp(-18 * dt);
          this.state = 'IDLE';
          if (lockTarget) {
            const ldx = lockTarget.x - this.x;
            const ldz = lockTarget.z - this.z;
            const ld = Math.hypot(ldx, ldz) || 1;
            this.facingX = ldx / ld;
            this.facingZ = ldz / ld;
          }
        }
        break;
      }

      case 'GUARD': {
        this.vx *= Math.exp(-14 * dt);
        this.vz *= Math.exp(-14 * dt);
        const mvLen = Math.hypot(input.moveX, input.moveZ);
        if (mvLen > 0.1) {
          this.vx = input.moveX * 2.8;
          this.vz = input.moveZ * 2.8;
        }
        if (lockTarget) {
          const ldx = lockTarget.x - this.x;
          const ldz = lockTarget.z - this.z;
          const ld = Math.hypot(ldx, ldz) || 1;
          this.facingX = ldx / ld;
          this.facingZ = ldz / ld;
        }
        if (!input.guardHeld && this.stateTimer >= 0.18) {
          this.state = 'IDLE';
          this.stateTimer = 0;
        }
        break;
      }

      case 'PARRY_SUCCESS': {
        this.vx *= Math.exp(-12 * dt);
        this.vz *= Math.exp(-12 * dt);
        if (this.stateTimer >= 0.18) {
          this.state = input.guardHeld ? 'GUARD' : 'IDLE';
          this.stateTimer = 0;
        }
        break;
      }

      case 'DODGE': {
        const dashSpd = this.stance === 'wind' ? 18.5 : 16.5;
        const decay = 1 - Math.min(1, this.stateTimer / 0.34);
        this.vx = this.dodgeDirX * dashSpd * (0.28 + 0.72 * decay);
        this.vz = this.dodgeDirZ * dashSpd * (0.28 + 0.72 * decay);
        if (this.stateTimer >= 0.34) {
          this.state = 'IDLE';
          this.stateTimer = 0;
        }
        break;
      }

      case 'ATTACK_1':
      case 'ATTACK_2':
      case 'ATTACK_3':
      case 'HEAVY_ATTACK': {
        const isHeavy = this.state === 'HEAVY_ATTACK';
        const isThird = this.state === 'ATTACK_3';
        const windup = (isHeavy ? 0.20 : 0.08) * stanceSpeed;
        const activeEnd = (isHeavy ? 0.35 : isThird ? 0.25 : 0.21) * stanceSpeed;
        const totalDur = (isHeavy ? 0.54 : isThird ? 0.42 : 0.34) * stanceSpeed;

        if (this.stateTimer < activeEnd) {
          const lunge = isHeavy ? 8.8 : isThird ? 7.6 : 5.4;
          this.vx = this.facingX * lunge * (1 - this.stateTimer / activeEnd);
          this.vz = this.facingZ * lunge * (1 - this.stateTimer / activeEnd);
        } else {
          this.vx *= Math.exp(-16 * dt);
          this.vz *= Math.exp(-16 * dt);
        }

        if (this.stateTimer >= windup && this.stateTimer <= activeEnd && !this.activeSwing) {
          const atkMul = this.getAttackMultiplier();
          const stoneDmgMul = this.stance === 'stone' ? 1.18 : 1.0;
          const stonePostureMul = this.stance === 'stone' ? 1.38 : 1.0;

          const baseDmg = isHeavy ? 38 : isThird ? 28 : 19;
          const basePosture = isHeavy ? 48 : isThird ? 26 : 16;

          // Fair forward sword arc (~145° front cone, no 360° behind-back cheese!)
          this.activeSwing = {
            id: this.swingSerial++,
            x: this.x,
            z: this.z,
            dirX: this.facingX,
            dirZ: this.facingZ,
            range: isHeavy ? 4.2 : isThird ? 3.85 : 3.45,
            arcCos: isHeavy ? 0.12 : 0.28,
            damage: Math.round(baseDmg * atkMul * stoneDmgMul),
            postureDamage: Math.round(basePosture * stonePostureMul),
            isHeavy: isHeavy || isThird,
            hitIds: new Set(),
          };

          const yaw = Math.atan2(this.facingX, this.facingZ) - Math.PI / 2;
          const coreHex = this.stance === 'wind' ? 0xf2fbff : 0xfff3cc;
          const edgeHex = isHeavy ? 0xff4622 : this.stance === 'wind' ? 0x6cb4e8 : 0xe89624;
          this.vfx.spawnSlashArc(
            this.x + this.facingX * 0.65,
            this.y,
            this.z + this.facingZ * 0.65,
            yaw,
            isHeavy ? 1.32 : isThird ? 1.16 : 0.96,
            coreHex,
            edgeHex,
            isHeavy ? 0.28 : 0.20
          );
          this.audio.playSlash(isHeavy || isThird, this.stance);
          this.model.pulseSquash(isHeavy ? 1.18 : 1.1, isHeavy ? 0.88 : 0.94);
        }

        if (this.activeSwing) {
          this.activeSwing.x = this.x;
          this.activeSwing.z = this.z;
          if (this.stateTimer > activeEnd) this.activeSwing = null;
        }

        if (this.stateTimer >= totalDur) {
          this.activeSwing = null;
          this.state = 'IDLE';
          this.stateTimer = 0;
        }
        break;
      }

      case 'HEAL': {
        this.vx *= Math.exp(-14 * dt);
        this.vz *= Math.exp(-14 * dt);
        if (!this.healApplied && this.stateTimer >= 0.24) {
          this.healApplied = true;
          this.gourds = Math.max(0, this.gourds - 1);
          this.hp = Math.min(this.maxHp, this.hp + Math.round(this.maxHp * 0.48));
          this.vfx.spawnShockwave(this.x, this.y, this.z, 0x76e088, 0.3, 3.2, 0.42);
          this.audio.playScrollPickup();
        }
        if (this.stateTimer >= 0.52) {
          this.state = 'IDLE';
          this.stateTimer = 0;
        }
        break;
      }

      case 'KUNAI': {
        this.vx *= Math.exp(-14 * dt);
        this.vz *= Math.exp(-14 * dt);
        if (!this.kunaiFired && this.stateTimer >= 0.08) {
          this.kunaiFired = true;
          this.kunai = Math.max(0, this.kunai - 1);
          this.projectiles.spawnKunai(this.x, this.z, this.facingX, this.facingZ, Math.round(22 * this.getAttackMultiplier()));
          this.audio.playKunaiThrow();
        }
        if (this.stateTimer >= 0.24) {
          this.state = 'IDLE';
          this.stateTimer = 0;
        }
        break;
      }

      case 'EXECUTION': {
        this.vx *= Math.exp(-16 * dt);
        this.vz *= Math.exp(-16 * dt);
        if (this.stateTimer >= 0.50) {
          this.state = 'IDLE';
          this.stateTimer = 0;
        }
        break;
      }

      case 'HURT': {
        this.vx *= Math.exp(-10 * dt);
        this.vz *= Math.exp(-10 * dt);
        if (this.stateTimer >= 0.26) {
          this.state = 'IDLE';
          this.stateTimer = 0;
        }
        break;
      }

      case 'STAGGERED': {
        this.vx *= Math.exp(-9 * dt);
        this.vz *= Math.exp(-9 * dt);
        if (this.stateTimer >= 0.72) {
          this.state = 'IDLE';
          this.stateTimer = 0;
        }
        break;
      }
    }

    // Integrate movement & enforce SpatialHash + Riverbank + Sealed Boss Arena + World Bounds
    const nextX = Math.max(-WORLD_HALF_EXTENT, Math.min(WORLD_HALF_EXTENT, this.x + this.vx * dt));
    const nextZ = Math.max(-WORLD_HALF_EXTENT, Math.min(WORLD_HALF_EXTENT, this.z + this.vz * dt));

    if (!isDeepWater(nextX, nextZ)) {
      const resolved = spatialHash.resolveCircle(nextX, nextZ, 0.72);
      this.x = resolved.x;
      this.z = resolved.z;
    } else {
      if (!isDeepWater(nextX, this.z)) this.x = nextX;
      else if (!isDeepWater(this.x, nextZ)) this.z = nextZ;
    }

    // Keep player inside Boss Arena when crimson fog barrier is sealed!
    if (bossArenaSealed) {
      const adx = this.x - BOSS_ARENA.x;
      const adz = this.z - BOSS_ARENA.z;
      const ad = Math.hypot(adx, adz);
      if (ad > BOSS_ARENA.radius - 1.2) {
        this.x = BOSS_ARENA.x + (adx / ad) * (BOSS_ARENA.radius - 1.2);
        this.z = BOSS_ARENA.z + (adz / ad) * (BOSS_ARENA.radius - 1.2);
      }
    }

    this.y = getTerrainHeight(this.x, this.z);
  }

  private orientForCombat(input: InputSnapshot, lockTarget: { x: number; z: number } | null): void {
    if (lockTarget) {
      const dx = lockTarget.x - this.x;
      const dz = lockTarget.z - this.z;
      const d = Math.hypot(dx, dz) || 1;
      this.facingX = dx / d;
      this.facingZ = dz / d;
      return;
    }
    const mvLen = Math.hypot(input.moveX, input.moveZ);
    if (mvLen > 0.15) {
      this.facingX = input.moveX / mvLen;
      this.facingZ = input.moveZ / mvLen;
    } else if (input.hasRecentPointerAim) {
      const aim = this.cameraRig.raycastGroundAim(
        input.pointerNdcX,
        input.pointerNdcY,
        this.x,
        this.y,
        this.z
      );
      if (aim) {
        this.facingX = aim.dx;
        this.facingZ = aim.dz;
      }
    }
  }

  private startAttack(
    atkState: 'ATTACK_1' | 'ATTACK_2' | 'ATTACK_3' | 'HEAVY_ATTACK',
    input: InputSnapshot,
    lockTarget: { x: number; z: number } | null,
    staminaCost: number
  ): void {
    this.stamina = Math.max(0, this.stamina - staminaCost);
    this.staminaRegenDelay = 0.58;
    this.state = atkState;
    this.stateTimer = 0;
    this.activeSwing = null;
    this.orientForCombat(input, lockTarget);
  }

  /**
   * 144Hz-smooth interpolated 3D position & skeletal animation update
   */
  public renderSync(rawDt: number, renderAlpha: number): void {
    const ix = this.prevX + (this.x - this.prevX) * renderAlpha;
    const iy = this.prevY + (this.y - this.prevY) * renderAlpha;
    const iz = this.prevZ + (this.z - this.prevZ) * renderAlpha;
    this.model.root.position.set(ix, iy, iz);

    // Map FSM state to smooth 3D skeletal pose
    let pose: Parameters<SamuraiModel3D['animate']>[3] = 'idle';
    let prog = 0;
    switch (this.state) {
      case 'MOVE': pose = 'walk'; break;
      case 'SPRINT': pose = 'sprint'; break;
      case 'ATTACK_1': pose = 'attack1'; prog = this.stateTimer / 0.34; break;
      case 'ATTACK_2': pose = 'attack2'; prog = this.stateTimer / 0.34; break;
      case 'ATTACK_3': pose = 'attack3'; prog = this.stateTimer / 0.42; break;
      case 'HEAVY_ATTACK': pose = 'heavy'; prog = this.stateTimer / 0.54; break;
      case 'GUARD': pose = 'guard'; break;
      case 'PARRY_SUCCESS': pose = 'parry'; prog = this.stateTimer / 0.18; break;
      case 'DODGE': pose = 'dodge'; prog = this.stateTimer / 0.34; break;
      case 'EXECUTION': pose = 'execution'; prog = this.stateTimer / 0.50; break;
      case 'HEAL': pose = 'heal'; prog = this.stateTimer / 0.52; break;
      case 'KUNAI': pose = 'attack1'; prog = this.stateTimer / 0.24; break;
      case 'HURT': pose = 'hurt'; prog = this.stateTimer / 0.26; break;
      case 'STAGGERED': pose = 'staggered'; break;
      case 'DEAD': pose = 'dead'; prog = this.stateTimer / 0.6; break;
      default: pose = 'idle';
    }

    this.model.animate(rawDt, this.facingX, this.facingZ, pose, prog);

    if (this.hitFlashTimer > 0) {
      this.model.setEmissive(this.state === 'PARRY_SUCCESS' ? 0x6b5218 : 0x661a14);
    } else if (this.isPerfectParryActive()) {
      this.model.setEmissive(0x281e08, 0xffd260);
    } else if (this.iframeTimer > 0) {
      this.model.setEmissive(0x162436);
    } else {
      this.model.setEmissive(0x000000);
    }
  }
}
