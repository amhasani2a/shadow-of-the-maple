import * as THREE from 'three';
import type { AudioEngine } from '../audio/AudioEngine';
import type { LoadedAssets } from '../engine/AssetLoader';
import type { CameraRig } from '../engine/CameraRig';
import type { InputManager } from '../engine/InputManager';
import {
  createAnimatedSpriteTexture,
  createHD2DSpriteMesh,
  setSpriteAtlasFrame,
} from '../engine/Shaders';
import type { VfxPool } from '../engine/VfxPool';
import type { InputSnapshot, PlayerStateName, PlayerUpgrades, SwordStance } from '../types';
import type { SpatialHash } from '../world/SpatialHash';
import { getFootstepSurface, getTerrainHeight, isDeepWater } from '../world/TerrainHeight';
import { WORLD_HALF_EXTENT } from '../world/WorldConfig';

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
 * Player Ronin Finite State Machine & Combat Controller
 * Features:
 *  - 8-dir movement & sprint
 *  - 3-hit light katana combo + Heavy guard-breaker
 *  - Perfect Parry / Deflect timing window + continuous Guard
 *  - Dodge Dash with invulnerability i-frames & sumi-e ghost afterimage
 *  - Wind vs Stone Sword Stance toggle
 *  - Posture & Stamina risk-reward economy
 *  - Deathblow Execution & Stealth Backstab
 */
export class PlayerController {
  public readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  public readonly ghostMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly spriteTex: THREE.Texture;
  private readonly frameMap: Record<string, number>;
  private readonly frameCount: number;

  public x = -54;
  public y = 1;
  public z = 56;
  public vx = 0;
  public vz = 0;
  public facingX = 1;
  public facingZ = 0;
  public facingLeft = false;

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

  public activeSwing: ActiveSwingHitbox | null = null;
  private swingSerial = 1;

  private parryWindowTimer = 0;
  private iframeTimer = 0;
  private hitFlashTimer = 0;
  private staminaRegenDelay = 0;
  private postureDecayDelay = 0;
  private runAnimTimer = 0;
  private footstepTimer = 0;
  private ghostTimer = 0;
  private dodgeDirX = 1;
  private dodgeDirZ = 0;
  private upgrades: PlayerUpgrades;

  // Squash & stretch visual juice
  private scaleX = 1;
  private scaleY = 1;

  constructor(
    scene: THREE.Scene,
    assets: LoadedAssets,
    upgrades: PlayerUpgrades,
    private readonly audio: AudioEngine,
    private readonly vfx: VfxPool,
    private readonly cameraRig: CameraRig
  ) {
    this.upgrades = upgrades;
    const entry = assets.manifest.characters.player;
    this.frameMap = entry.frames;
    this.frameCount = entry.frameCount;
    this.spriteTex = createAnimatedSpriteTexture(assets.characterTextures.player, this.frameCount);

    this.mesh = createHD2DSpriteMesh(this.spriteTex, 3.25, 2.95, true);
    scene.add(this.mesh);

    // Pooled single dodge sumi-e ghost afterimage mesh
    const ghostGeo = new THREE.PlaneGeometry(3.25, 2.95);
    ghostGeo.translate(0, 2.95 * 0.48, 0);
    const ghostMat = new THREE.MeshBasicMaterial({
      map: this.spriteTex,
      color: 0x3a4860,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ghostMesh = new THREE.Mesh(ghostGeo, ghostMat);
    this.ghostMesh.visible = false;
    scene.add(this.ghostMesh);

    this.applyUpgrades(upgrades, true);
    this.setFrame('idle');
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
    } else {
      this.hp = Math.min(this.maxHp, this.hp + 25);
      this.gourds = Math.min(this.maxGourds, this.gourds);
    }
  }

  public getAttackMultiplier(): number {
    return 1 + this.upgrades.attackLevel * 0.18;
  }

  public getParryWindowDuration(): number {
    return 0.23 + this.upgrades.parryLevel * 0.055;
  }

  public teleportTo(x: number, z: number): void {
    this.x = x;
    this.z = z;
    this.y = getTerrainHeight(x, z);
    this.vx = 0;
    this.vz = 0;
    this.state = 'IDLE';
    this.stateTimer = 0;
    this.activeSwing = null;
    this.syncMesh();
  }

  public restAtShrine(): void {
    this.hp = this.maxHp;
    this.stamina = this.maxStamina;
    this.posture = 0;
    this.gourds = this.maxGourds;
    this.state = 'IDLE';
    this.stateTimer = 0;
    this.activeSwing = null;
    this.vfx.spawnShockwave(this.x, this.y, this.z, 0xffd86b, 0.5, 5.2, 0.65);
    this.audio.playShrineRest();
  }

  public isInvulnerable(): boolean {
    return this.iframeTimer > 0 || this.state === 'EXECUTION' || this.state === 'DEAD';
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
    if (Math.abs(this.facingX) > 0.08) this.facingLeft = this.facingX < 0;

    // Dash smoothly right up to target
    this.x = targetX - this.facingX * 1.45;
    this.z = targetZ - this.facingZ * 1.45;
    this.y = getTerrainHeight(this.x, this.z);
    this.vx = 0;
    this.vz = 0;
    this.state = 'EXECUTION';
    this.stateTimer = 0;
    this.iframeTimer = 0.55;
    this.activeSwing = null;
    this.hp = Math.min(this.maxHp, this.hp + 18); // Small blood-resolve heal on Deathblow!
    this.scaleX = 1.24;
    this.scaleY = 0.86;
    this.setFrame('heavy');

    const yaw = Math.atan2(this.facingX, this.facingZ) - Math.PI / 2;
    this.vfx.spawnSlashArc(this.x + this.facingX * 0.9, this.y, this.z + this.facingZ * 0.9, yaw, 1.45, 0xfff0d0, 0xe81e14, 0.34);
    this.vfx.spawnInkSplatter(targetX, this.y, targetZ, this.facingX, this.facingZ, true);
    this.vfx.spawnShockwave(targetX, this.y, targetZ, 0xe8281c, 0.4, 4.8, 0.36);
  }

  /**
   * Resolves incoming melee/arrow hit against Player:
   * Returns 'perfect_parry' | 'blocked' | 'dodged' | 'hit'
   */
  public receiveIncomingAttack(
    damage: number,
    postureDamage: number,
    fromX: number,
    fromZ: number,
    isUnblockable = false
  ): 'perfect_parry' | 'blocked' | 'dodged' | 'hit' {
    if (this.state === 'DEAD') return 'dodged';
    if (this.isInvulnerable()) return 'dodged';

    const dx = this.x - fromX;
    const dz = this.z - fromZ;
    const len = Math.hypot(dx, dz) || 1;
    const pushX = dx / len;
    const pushZ = dz / len;

    // 1. Perfect Parry (works even against heavy strikes with crisp timing!)
    if (this.isPerfectParryActive()) {
      this.state = 'PARRY_SUCCESS';
      this.stateTimer = 0;
      this.parryWindowTimer = 0.16; // Chain-parry window stays responsive for rapid combos!
      this.posture = Math.min(this.maxPosture * 0.88, this.posture + postureDamage * 0.22); // Never posture-breaks on perfect deflect!
      this.stamina = Math.min(this.maxStamina, this.stamina + 14);
      this.postureDecayDelay = 0.9;
      this.hitFlashTimer = 0.12;
      this.scaleX = 1.18;
      this.scaleY = 0.9;
      this.vx = pushX * 2.5;
      this.vz = pushZ * 2.5;
      this.setFrame('guard');
      return 'perfect_parry';
    }

    // 2. Standard Block (if holding guard & attack is not unblockable)
    if (this.isGuarding() && !isUnblockable) {
      this.stamina = Math.max(0, this.stamina - postureDamage * 0.72);
      this.posture = Math.min(this.maxPosture, this.posture + postureDamage * 0.78);
      this.staminaRegenDelay = 0.75;
      this.postureDecayDelay = 1.6;
      this.vx = pushX * 5.2;
      this.vz = pushZ * 5.2;
      this.vfx.spawnParrySparks(this.x - pushX * 0.5, this.y, this.z - pushZ * 0.5, false);
      this.audio.playParry(false);
      this.cameraRig.addShake(0.24, pushX, pushZ, 0.32);

      if (this.posture >= this.maxPosture) {
        this.state = 'STAGGERED';
        this.stateTimer = 0;
        this.posture = this.maxPosture * 0.6;
        this.audio.playPostureBreak();
        this.setFrame('hurt');
      }
      return 'blocked';
    }

    // 3. Stone Stance Heavy Hyper-Armor reduces damage slightly and avoids flinch
    const hyperArmor = this.state === 'HEAVY_ATTACK' && this.stance === 'stone';
    const actualDmg = hyperArmor ? Math.round(damage * 0.65) : damage;

    this.hp = Math.max(0, this.hp - actualDmg);
    this.posture = Math.min(this.maxPosture, this.posture + postureDamage * 0.5);
    this.postureDecayDelay = 1.8;
    this.hitFlashTimer = 0.16;
    this.activeSwing = hyperArmor ? this.activeSwing : null;

    this.vfx.spawnInkSplatter(this.x, this.y, this.z, pushX, pushZ, actualDmg >= 24);
    this.audio.playHit(actualDmg >= 24, true);
    this.cameraRig.addShake(actualDmg >= 24 ? 0.68 : 0.42, pushX, pushZ, 0.55);

    if (this.hp <= 0) {
      this.state = 'DEAD';
      this.stateTimer = 0;
      this.activeSwing = null;
      this.setFrame('hurt');
      return 'hit';
    }

    if (!hyperArmor) {
      this.state = 'HURT';
      this.stateTimer = 0;
      this.vx = pushX * 7.5;
      this.vz = pushZ * 7.5;
      this.scaleX = 0.86;
      this.scaleY = 1.14;
      this.setFrame('hurt');
    }

    return 'hit';
  }

  public update(dt: number, input: InputSnapshot, inputMgr: InputManager, spatialHash: SpatialHash): void {
    this.stateTimer += dt;
    if (this.parryWindowTimer > 0) this.parryWindowTimer = Math.max(0, this.parryWindowTimer - dt);
    if (this.iframeTimer > 0) this.iframeTimer = Math.max(0, this.iframeTimer - dt);
    if (this.hitFlashTimer > 0) this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    if (this.staminaRegenDelay > 0) this.staminaRegenDelay = Math.max(0, this.staminaRegenDelay - dt);
    if (this.postureDecayDelay > 0) this.postureDecayDelay = Math.max(0, this.postureDecayDelay - dt);

    // Smooth squash & stretch return to (1, 1)
    this.scaleX += (1 - this.scaleX) * Math.min(1, dt * 14);
    this.scaleY += (1 - this.scaleY) * Math.min(1, dt * 14);

    // Fade dodge ghost afterimage
    if (this.ghostTimer > 0) {
      this.ghostTimer = Math.max(0, this.ghostTimer - dt);
      this.ghostMesh.material.opacity = (this.ghostTimer / 0.24) * 0.52;
      this.ghostMesh.visible = this.ghostTimer > 0;
    }

    // Regenerate stamina & recover posture (holding Guard speeds up Posture recovery, just like Sekiro!)
    if (this.staminaRegenDelay <= 0 && this.state !== 'SPRINT' && this.state !== 'DODGE') {
      const rate = this.isGuarding() ? 18 : 34;
      this.stamina = Math.min(this.maxStamina, this.stamina + rate * dt);
    }
    if (this.postureDecayDelay <= 0 && this.posture > 0) {
      const rate = this.isGuarding() ? 28 : 14;
      this.posture = Math.max(0, this.posture - rate * dt);
    }

    if (this.state === 'DEAD') {
      this.vx *= Math.exp(-8 * dt);
      this.vz *= Math.exp(-8 * dt);
      this.mesh.rotation.z = Math.min(1.32, this.mesh.rotation.z + dt * 4.5);
      this.syncMesh();
      return;
    }
    this.mesh.rotation.z = 0;

    // Switch sword stance anytime outside hard lock
    if (inputMgr.consumeBuffer('stance') && this.state !== 'EXECUTION') {
      this.stance = this.stance === 'wind' ? 'stone' : 'wind';
      this.vfx.spawnShockwave(this.x, this.y, this.z, this.stance === 'wind' ? 0xcceeff : 0xffb852, 0.3, 2.4, 0.26);
      this.audio.playSlash(this.stance === 'stone', this.stance);
    }

    // State-specific logic
    const canAct =
      this.state === 'IDLE' ||
      this.state === 'MOVE' ||
      this.state === 'SPRINT' ||
      this.state === 'GUARD' ||
      this.state === 'PARRY_SUCCESS';

    // Heal gourd check
    if (canAct && this.gourds > 0 && this.hp < this.maxHp && inputMgr.consumeBuffer('heal')) {
      this.gourds--;
      this.hp = Math.min(this.maxHp, this.hp + Math.round(this.maxHp * 0.48));
      this.state = 'HEAL';
      this.stateTimer = 0;
      this.vx *= 0.2;
      this.vz *= 0.2;
      this.vfx.spawnShockwave(this.x, this.y, this.z, 0x76e088, 0.3, 3.2, 0.42);
      this.audio.playScrollPickup();
      this.setFrame('idle');
    }

    // Parry / Guard entry (can cancel late attack recovery for crisp Sekiro responsiveness!)
    const canParryCancel =
      canAct ||
      ((this.state === 'ATTACK_1' || this.state === 'ATTACK_2' || this.state === 'ATTACK_3') && this.stateTimer > 0.20);

    if (canParryCancel && inputMgr.consumeBuffer('parry')) {
      this.state = 'GUARD';
      this.stateTimer = 0;
      this.activeSwing = null;
      this.parryWindowTimer = this.getParryWindowDuration();
      this.scaleX = 1.1;
      this.scaleY = 0.93;
      this.setFrame('guard');
    }

    // Dodge Dash entry (can also cancel attack recovery)
    const canDodgeCancel =
      canAct ||
      ((this.state === 'ATTACK_1' || this.state === 'ATTACK_2' || this.state === 'ATTACK_3') && this.stateTimer > 0.22);

    if (canDodgeCancel && this.stamina >= 18 && inputMgr.consumeBuffer('dodge')) {
      this.stamina -= 18;
      this.staminaRegenDelay = 0.45;
      this.state = 'DODGE';
      this.stateTimer = 0;
      this.activeSwing = null;
      this.iframeTimer = 0.28;

      const mvLen = Math.hypot(input.moveX, input.moveZ);
      this.dodgeDirX = mvLen > 0.15 ? input.moveX / mvLen : this.facingX;
      this.dodgeDirZ = mvLen > 0.15 ? input.moveZ / mvLen : this.facingZ;
      this.facingX = this.dodgeDirX;
      this.facingZ = this.dodgeDirZ;
      if (Math.abs(this.facingX) > 0.08) this.facingLeft = this.facingX < 0;

      // Leave crisp sumi-e ghost afterimage at dash origin!
      this.ghostMesh.position.set(this.x, this.y, this.z);
      this.ghostMesh.visible = true;
      this.ghostTimer = 0.24;

      this.scaleX = 1.24;
      this.scaleY = 0.84;
      this.vfx.spawnDustPuff(this.x, this.y, this.z, 8);
      this.audio.playDodge();
      this.setFrame('run1');
    }

    // Combat Attack Entry & 3-Hit Combo Chaining
    const stanceSpeed = this.stance === 'wind' ? 0.86 : 1.05;
    const staminaCostMul = this.stance === 'wind' ? 0.84 : 1.08;

    if (canAct && inputMgr.consumeBuffer('heavy') && this.stamina >= 24) {
      this.startAttack('HEAVY_ATTACK', input, 24 * staminaCostMul);
    } else if (canAct && inputMgr.consumeBuffer('light') && this.stamina >= 11) {
      this.startAttack('ATTACK_1', input, 11 * staminaCostMul);
    } else if (this.state === 'ATTACK_1' && this.stateTimer >= 0.20 * stanceSpeed && inputMgr.consumeBuffer('light') && this.stamina >= 11) {
      this.startAttack('ATTACK_2', input, 11 * staminaCostMul);
    } else if (this.state === 'ATTACK_2' && this.stateTimer >= 0.21 * stanceSpeed && inputMgr.consumeBuffer('light') && this.stamina >= 13) {
      this.startAttack('ATTACK_3', input, 13 * staminaCostMul);
    }

    // Update current state behavior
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
          const baseSpd = this.stance === 'wind' ? 8.6 : 7.5;
          const spd = isSprint ? baseSpd * 1.46 : baseSpd;
          this.vx += (input.moveX * spd - this.vx) * Math.min(1, dt * 16);
          this.vz += (input.moveZ * spd - this.vz) * Math.min(1, dt * 16);

          this.facingX = input.moveX / mvLen;
          this.facingZ = input.moveZ / mvLen;
          if (Math.abs(this.facingX) > 0.08) this.facingLeft = this.facingX < 0;

          this.state = isSprint ? 'SPRINT' : 'MOVE';
          this.runAnimTimer += dt * (isSprint ? 10.5 : 7.2);
          this.setFrame(Math.floor(this.runAnimTimer) % 2 === 0 ? 'run1' : 'run2');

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
          this.setFrame('idle');
        }
        break;
      }

      case 'GUARD': {
        this.vx *= Math.exp(-14 * dt);
        this.vz *= Math.exp(-14 * dt);
        // Slow defensive walk while guarding
        const mvLen = Math.hypot(input.moveX, input.moveZ);
        if (mvLen > 0.1) {
          this.vx = input.moveX * 2.8;
          this.vz = input.moveZ * 2.8;
          if (Math.abs(input.moveX) > 0.15) this.facingLeft = input.moveX < 0;
        }
        this.setFrame('guard');
        if (!input.guardHeld && this.stateTimer >= 0.16) {
          this.state = 'IDLE';
          this.stateTimer = 0;
        }
        break;
      }

      case 'PARRY_SUCCESS': {
        this.vx *= Math.exp(-12 * dt);
        this.vz *= Math.exp(-12 * dt);
        this.setFrame('guard');
        if (this.stateTimer >= 0.18) {
          this.state = input.guardHeld ? 'GUARD' : 'IDLE';
          this.stateTimer = 0;
        }
        break;
      }

      case 'DODGE': {
        const dashSpd = this.stance === 'wind' ? 19.5 : 17.5;
        const decay = 1 - Math.min(1, this.stateTimer / 0.28);
        this.vx = this.dodgeDirX * dashSpd * (0.45 + 0.55 * decay);
        this.vz = this.dodgeDirZ * dashSpd * (0.45 + 0.55 * decay);
        this.setFrame(this.stateTimer < 0.14 ? 'run1' : 'run2');
        if (this.stateTimer >= 0.28) {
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
        const windup = (isHeavy ? 0.19 : 0.08) * stanceSpeed;
        const activeEnd = (isHeavy ? 0.34 : isThird ? 0.24 : 0.20) * stanceSpeed;
        const totalDur = (isHeavy ? 0.52 : isThird ? 0.40 : 0.32) * stanceSpeed;

        // Forward martial lunge impulse during slash strike!
        if (this.stateTimer < activeEnd) {
          const lunge = isHeavy ? 9.2 : isThird ? 8.0 : 5.8;
          this.vx = this.facingX * lunge * (1 - this.stateTimer / activeEnd);
          this.vz = this.facingZ * lunge * (1 - this.stateTimer / activeEnd);
        } else {
          this.vx *= Math.exp(-16 * dt);
          this.vz *= Math.exp(-16 * dt);
        }

        // Open active hitbox + spawn GLSL slash trail right when blade swings!
        if (this.stateTimer >= windup && this.stateTimer <= activeEnd && !this.activeSwing) {
          const atkMul = this.getAttackMultiplier();
          const stoneDmgMul = this.stance === 'stone' ? 1.18 : 1.0;
          const stonePostureMul = this.stance === 'stone' ? 1.38 : 1.0;

          const baseDmg = isHeavy ? 38 : isThird ? 28 : 19;
          const basePosture = isHeavy ? 48 : isThird ? 26 : 16;

          this.activeSwing = {
            id: this.swingSerial++,
            x: this.x,
            z: this.z,
            dirX: this.facingX,
            dirZ: this.facingZ,
            range: isHeavy ? 4.35 : isThird ? 4.0 : 3.55,
            arcCos: isHeavy ? -0.15 : 0.05, // Wide 170°–200° sweeping katana arc!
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
          this.scaleX = isHeavy ? 1.2 : 1.12;
          this.scaleY = isHeavy ? 0.88 : 0.94;
        }

        if (this.activeSwing) {
          this.activeSwing.x = this.x;
          this.activeSwing.z = this.z;
          if (this.stateTimer > activeEnd) {
            this.activeSwing = null;
          }
        }

        if (this.stateTimer >= totalDur) {
          this.activeSwing = null;
          this.state = 'IDLE';
          this.stateTimer = 0;
        }
        break;
      }

      case 'EXECUTION': {
        this.vx *= Math.exp(-16 * dt);
        this.vz *= Math.exp(-16 * dt);
        this.setFrame('heavy');
        if (this.stateTimer >= 0.44) {
          this.state = 'IDLE';
          this.stateTimer = 0;
        }
        break;
      }

      case 'HEAL': {
        this.vx *= Math.exp(-14 * dt);
        this.vz *= Math.exp(-14 * dt);
        if (this.stateTimer >= 0.36) {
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
        if (this.stateTimer >= 0.68) {
          this.state = 'IDLE';
          this.stateTimer = 0;
        }
        break;
      }
    }

    // Integrate movement & enforce SpatialHash + Riverbank + World Bounds collisions
    const nextX = Math.max(-WORLD_HALF_EXTENT, Math.min(WORLD_HALF_EXTENT, this.x + this.vx * dt));
    const nextZ = Math.max(-WORLD_HALF_EXTENT, Math.min(WORLD_HALF_EXTENT, this.z + this.vz * dt));

    if (!isDeepWater(nextX, nextZ)) {
      const resolved = spatialHash.resolveCircle(nextX, nextZ, 0.72);
      this.x = resolved.x;
      this.z = resolved.z;
    } else {
      // Slide cleanly along riverbank
      if (!isDeepWater(nextX, this.z)) this.x = nextX;
      else if (!isDeepWater(this.x, nextZ)) this.z = nextZ;
    }

    this.y = getTerrainHeight(this.x, this.z);
    this.syncMesh();
  }

  private startAttack(
    atkState: 'ATTACK_1' | 'ATTACK_2' | 'ATTACK_3' | 'HEAVY_ATTACK',
    input: InputSnapshot,
    staminaCost: number
  ): void {
    this.stamina = Math.max(0, this.stamina - staminaCost);
    this.staminaRegenDelay = 0.58;
    this.state = atkState;
    this.stateTimer = 0;
    this.activeSwing = null;

    // Face movement direction (or aim cursor if standing still)
    const mvLen = Math.hypot(input.moveX, input.moveZ);
    if (mvLen > 0.15) {
      this.facingX = input.moveX / mvLen;
      this.facingZ = input.moveZ / mvLen;
    } else if (input.hasPointerAim) {
      this.facingX = input.aimDirX;
      this.facingZ = input.aimDirZ;
    }
    if (Math.abs(this.facingX) > 0.08) this.facingLeft = this.facingX < 0;

    if (atkState === 'ATTACK_1') this.setFrame('slash1');
    else if (atkState === 'ATTACK_2') this.setFrame('slash2');
    else this.setFrame('heavy');
  }

  private setFrame(frameName: string): void {
    const idx = this.frameMap[frameName] ?? 0;
    setSpriteAtlasFrame(this.spriteTex, idx, this.frameCount, this.facingLeft);
  }

  private syncMesh(): void {
    this.mesh.position.set(this.x, this.y, this.z);
    this.mesh.scale.set(this.scaleX, this.scaleY, 1);

    // Visual combat tint feedback: gold gleam during Perfect Parry window, crisp flash on impact!
    if (this.hitFlashTimer > 0) {
      this.mesh.material.emissive.setHex(this.state === 'PARRY_SUCCESS' ? 0x6b5218 : 0x661a14);
    } else if (this.isPerfectParryActive()) {
      this.mesh.material.emissive.setHex(0x3a2c0e);
    } else if (this.iframeTimer > 0) {
      this.mesh.material.emissive.setHex(0x1b2838);
    } else {
      this.mesh.material.emissive.setHex(0x000000);
    }
  }
}
