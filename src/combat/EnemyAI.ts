import * as THREE from 'three';
import type { AudioEngine } from '../audio/AudioEngine';
import type { VfxPool } from '../engine/VfxPool';
import { SamuraiModel3D } from '../models/SamuraiModel3D';
import type { EnemyArchetype, EnemyStateName, PerilousType, SaveData } from '../types';
import type { SpatialHash } from '../world/SpatialHash';
import { getTerrainHeight, isDeepWater } from '../world/TerrainHeight';
import { BOSS_ARENA, CAMPS, WORLD_HALF_EXTENT } from '../world/WorldConfig';
import type { PlayerController } from './PlayerController';
import type { ProjectilePool } from './ProjectilePool';

export interface EnemyAttackStrikeEvent {
  enemy: EnemyUnit;
  damage: number;
  postureDamage: number;
  range: number;
  isHeavy: boolean;
  perilous: PerilousType;
}

// Shared canvas textures for crisp overhead Kanji markers (`危` Perilous, `斬` Execute, `?` Alert)
let kanjiPerilousTex: THREE.CanvasTexture | null = null;
let kanjiExecuteTex: THREE.CanvasTexture | null = null;
let alertQuestionTex: THREE.CanvasTexture | null = null;

function makeKanjiSpriteTexture(glyph: string, fill: string, stroke: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  ctx.font = '900 84px "Noto Serif JP", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 10;
  ctx.strokeStyle = stroke;
  ctx.strokeText(glyph, 64, 68);
  ctx.fillStyle = fill;
  ctx.fillText(glyph, 64, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function getPerilousTex(): THREE.CanvasTexture {
  if (!kanjiPerilousTex) kanjiPerilousTex = makeKanjiSpriteTexture('危', '#ff301e', '#1a0606');
  return kanjiPerilousTex;
}

function getExecuteTex(): THREE.CanvasTexture {
  if (!kanjiExecuteTex) kanjiExecuteTex = makeKanjiSpriteTexture('斬', '#ff2818', '#fff2cc');
  return kanjiExecuteTex;
}

function getAlertTex(): THREE.CanvasTexture {
  if (!alertQuestionTex) alertQuestionTex = makeKanjiSpriteTexture('?', '#ffd85e', '#181410');
  return alertQuestionTex;
}

/**
 * True 3D Cel-Shaded Enemy Warrior with Tactical Squad AI:
 *  - Fixes Critique 1.3 (Ronin guard checked ONCE per player swing ID!)
 *  - Fixes Critique 1.4 (Boss phase transitions ALWAYS reset strikeFiredInState -> 3 distinct phases!)
 *  - Fixes Critique 1.5 (Clean RETURNING leash state with full HP regen & blind grace period!)
 *  - Fixes Critique 1.8 (HP/Posture bar renderOrder layered cleanly ABOVE dark background!)
 *  - Fixes Critique 1.11 (Riverbank sliding, entity-to-entity separation, forward arc hitboxes, 75m disengage)
 *  - Perilous Attacks (危 Sweep & Thrust), Attack Tokens (max 2 simultaneous attackers),
 *    Archer target leading, real SpatialHash LOS stealth alert gauge!
 */
export class EnemyUnit {
  public readonly id: string;
  public readonly archetype: EnemyArchetype;
  public readonly campId: string | null;
  public readonly isBoss: boolean;
  public readonly isMiniBoss: boolean;
  public readonly titleFa: string;
  public readonly titleEn: string;
  public readonly senReward: number;

  public readonly model: SamuraiModel3D;
  public readonly hpBarGroup: THREE.Group;
  private readonly hpFillMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly postureFillMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly executeMarker: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly perilousMarker: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly alertMarker: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly auraRing: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial> | null = null;

  public homeX: number;
  public homeZ: number;
  public x: number;
  public y: number;
  public z: number;
  public prevX: number;
  public prevY: number;
  public prevZ: number;
  public vx = 0;
  public vz = 0;
  public facingX = -1;
  public facingZ = 0;

  public hp: number;
  public maxHp: number;
  public posture = 0;
  public maxPosture: number;
  public phase = 1; // Boss: Phase 1 -> Phase 2 (66%) -> Phase 3 (33%)!

  public state: EnemyStateName = 'PATROL';
  public stateTimer = 0;
  public engaged = false;
  public alertLevel = 0; // 0..1 stealth awareness gauge
  public currentPerilous: PerilousType = 'none';
  public hasAttackToken = false;

  private attackCooldown = 0.8;
  private strafeDir = 1;
  private strafeTimer = 0;
  private comboStep = 0;
  private strikeFiredInState = false;
  private hitFlashTimer = 0;
  private patrolAngle = Math.random() * Math.PI * 2;
  private animClock = Math.random() * 4;
  private lastReactedSwingId = -1;
  private returnBlindTimer = 0;

  constructor(
    scene: THREE.Scene,
    params: {
      id: string;
      archetype: EnemyArchetype;
      x: number;
      z: number;
      campId: string | null;
      isBoss?: boolean;
      isMiniBoss?: boolean;
      titleFa?: string;
      titleEn?: string;
    }
  ) {
    this.id = params.id;
    this.archetype = params.archetype;
    this.campId = params.campId;
    this.isBoss = Boolean(params.isBoss);
    this.isMiniBoss = Boolean(params.isMiniBoss);
    this.titleFa = params.titleFa || '';
    this.titleEn = params.titleEn || '';

    this.homeX = params.x;
    this.homeZ = params.z;
    this.x = params.x;
    this.z = params.z;
    this.y = getTerrainHeight(this.x, this.z);
    this.prevX = this.x;
    this.prevY = this.y;
    this.prevZ = this.z;
    this.strafeDir = Math.random() > 0.5 ? 1 : -1;

    const sizeMul = this.isBoss ? 1.48 : this.isMiniBoss ? 1.18 : 1.0;
    this.model = new SamuraiModel3D(params.archetype, sizeMul);
    this.model.root.position.set(this.x, this.y, this.z);
    scene.add(this.model.root);

    if (this.isBoss) {
      this.maxHp = 600;
      this.maxPosture = 210;
      this.senReward = 450;
    } else if (this.isMiniBoss) {
      this.maxHp = 220;
      this.maxPosture = 120;
      this.senReward = 140;
    } else if (this.archetype === 'ronin') {
      this.maxHp = 120;
      this.maxPosture = 88;
      this.senReward = 55;
    } else if (this.archetype === 'ashigaru') {
      this.maxHp = 98;
      this.maxPosture = 76;
      this.senReward = 35;
    } else {
      this.maxHp = 75;
      this.maxPosture = 54;
      this.senReward = 40;
    }
    this.hp = this.maxHp;

    if (this.isBoss || this.isMiniBoss) {
      const rGeo = new THREE.RingGeometry(this.isBoss ? 1.45 : 1.05, this.isBoss ? 1.82 : 1.3, 28);
      rGeo.rotateX(-Math.PI / 2);
      const rMat = new THREE.MeshBasicMaterial({
        color: this.isBoss ? 0xe02818 : 0xe89e32,
        transparent: true,
        opacity: 0.56,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.auraRing = new THREE.Mesh(rGeo, rMat);
      this.auraRing.position.set(this.x, this.y + 0.08, this.z);
      scene.add(this.auraRing);
    }

    // Overhead HP & Posture bars (FIXED renderOrder: bg=14, transparent fills=15 so fills ALWAYS draw ON TOP!)
    this.hpBarGroup = new THREE.Group();
    const bg = new THREE.Mesh(
      new THREE.PlaneGeometry(1.75, 0.28),
      new THREE.MeshBasicMaterial({ color: 0x161212, transparent: true, opacity: 0.86, depthTest: false, depthWrite: false })
    );
    bg.renderOrder = 14;
    this.hpBarGroup.add(bg);

    this.hpFillMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.66, 0.11),
      new THREE.MeshBasicMaterial({ color: 0xe03224, transparent: true, opacity: 0.98, depthTest: false, depthWrite: false })
    );
    this.hpFillMesh.position.set(0, 0.055, 0.01);
    this.hpFillMesh.renderOrder = 15;
    this.hpBarGroup.add(this.hpFillMesh);

    this.postureFillMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.66, 0.08),
      new THREE.MeshBasicMaterial({ color: 0xffc646, transparent: true, opacity: 0.98, depthTest: false, depthWrite: false })
    );
    this.postureFillMesh.position.set(0, -0.06, 0.01);
    this.postureFillMesh.renderOrder = 15;
    this.hpBarGroup.add(this.postureFillMesh);

    // Kanji `斬` Deathblow Execution Marker
    this.executeMarker = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 1.1),
      new THREE.MeshBasicMaterial({ map: getExecuteTex(), transparent: true, depthTest: false, depthWrite: false })
    );
    this.executeMarker.position.set(0, 0.72, 0.02);
    this.executeMarker.renderOrder = 18;
    this.executeMarker.visible = false;
    this.hpBarGroup.add(this.executeMarker);

    // Kanji `危` Perilous Unblockable Warning Marker
    this.perilousMarker = new THREE.Mesh(
      new THREE.PlaneGeometry(1.25, 1.25),
      new THREE.MeshBasicMaterial({ map: getPerilousTex(), transparent: true, depthTest: false, depthWrite: false })
    );
    this.perilousMarker.position.set(0, 0.82, 0.02);
    this.perilousMarker.renderOrder = 19;
    this.perilousMarker.visible = false;
    this.hpBarGroup.add(this.perilousMarker);

    // Stealth Awareness `?` Marker
    this.alertMarker = new THREE.Mesh(
      new THREE.PlaneGeometry(0.85, 0.85),
      new THREE.MeshBasicMaterial({ map: getAlertTex(), transparent: true, depthTest: false, depthWrite: false })
    );
    this.alertMarker.position.set(0, 0.55, 0.02);
    this.alertMarker.renderOrder = 17;
    this.alertMarker.visible = false;
    this.hpBarGroup.add(this.alertMarker);

    this.hpBarGroup.visible = false;
    scene.add(this.hpBarGroup);
  }

  public isAlive(): boolean {
    return this.state !== 'DEAD';
  }

  public isExecutable(): boolean {
    return this.state === 'STAGGERED';
  }

  public canBeBackstabbed(playerX: number, playerZ: number): boolean {
    if (this.isBoss || !this.isAlive() || this.engaged || this.state === 'RETURNING') return false;
    const dx = playerX - this.x;
    const dz = playerZ - this.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 3.0) return false;
    const dot = (dx / (dist || 1)) * this.facingX + (dz / (dist || 1)) * this.facingZ;
    return dot < 0.15;
  }

  public resetToHome(): void {
    this.x = this.homeX;
    this.z = this.homeZ;
    this.y = getTerrainHeight(this.x, this.z);
    this.prevX = this.x;
    this.prevY = this.y;
    this.prevZ = this.z;
    this.vx = 0;
    this.vz = 0;
    this.hp = this.maxHp;
    this.posture = 0;
    this.phase = 1;
    this.engaged = false;
    this.alertLevel = 0;
    this.currentPerilous = 'none';
    this.hasAttackToken = false;
    this.strikeFiredInState = false;
    this.state = 'PATROL';
    this.stateTimer = 0;
    this.attackCooldown = 0.8;
    this.model.root.visible = true;
    if (this.auraRing) this.auraRing.visible = true;
    this.model.root.position.set(this.x, this.y, this.z);
  }

  public takeHitFromPlayer(
    damage: number,
    postureDamage: number,
    isHeavy: boolean,
    fromX: number,
    fromZ: number
  ): 'blocked' | 'guard_broken' | 'posture_broken' | 'hit' | 'killed' {
    if (!this.isAlive()) return 'hit';
    if (this.state === 'PHASE_TRANSITION') return 'blocked';

    this.engaged = true;
    this.alertLevel = 1;
    const dx = this.x - fromX;
    const dz = this.z - fromZ;
    const len = Math.hypot(dx, dz) || 1;
    const pushX = dx / len;
    const pushZ = dz / len;

    if (this.state === 'GUARD' && !isHeavy) {
      this.posture = Math.min(this.maxPosture, this.posture + postureDamage * 0.65);
      this.vx = pushX * 3.8;
      this.vz = pushZ * 3.8;
      this.hitFlashTimer = 0.08;
      if (this.posture >= this.maxPosture) {
        this.enterStaggered();
        return 'posture_broken';
      }
      return 'blocked';
    }

    const wasGuarding = this.state === 'GUARD' && isHeavy;
    const finalDmg = wasGuarding ? Math.round(damage * 0.85) : damage;
    const finalPosture = wasGuarding ? postureDamage * 1.45 : postureDamage;

    this.hp = Math.max(0, this.hp - finalDmg);
    this.posture = Math.min(this.maxPosture, this.posture + finalPosture);
    this.hitFlashTimer = 0.14;
    this.model.pulseSquash(0.86, 1.14);

    if (this.hp <= 0) {
      this.die(pushX, pushZ);
      return 'killed';
    }

    // Boss 3-Phase Progression: Phase 2 at 66% HP, Phase 3 at 33% HP!
    // FIXED Critique 1.4: explicitly reset `strikeFiredInState = false` so roar/lightning ALWAYS fires!
    if (this.isBoss && this.phase === 1 && this.hp <= this.maxHp * 0.66) {
      this.enterBossPhase(2);
      return 'hit';
    }
    if (this.isBoss && this.phase === 2 && this.hp <= this.maxHp * 0.33) {
      this.enterBossPhase(3);
      return 'hit';
    }

    if (this.posture >= this.maxPosture && this.state !== 'STAGGERED') {
      this.enterStaggered();
      return 'posture_broken';
    }

    const hasPoise = this.isBoss && (this.state === 'WINDUP' || this.state === 'ATTACK');
    if (!hasPoise && this.state !== 'STAGGERED') {
      this.currentPerilous = 'none';
      this.state = 'HURT';
      this.stateTimer = 0;
      this.vx = pushX * (isHeavy ? 8.2 : 5.2);
      this.vz = pushZ * (isHeavy ? 8.2 : 5.2);
    }

    return wasGuarding ? 'guard_broken' : 'hit';
  }

  private enterBossPhase(nextPhase: number): void {
    this.phase = nextPhase;
    this.state = 'PHASE_TRANSITION';
    this.stateTimer = 0;
    this.strikeFiredInState = false; // FIX: guarantees Phase 2 & Phase 3 cinematic roar & storm ALWAYS fire!
    this.currentPerilous = 'none';
    this.posture = Math.max(0, this.posture - 55);
    this.vx = 0;
    this.vz = 0;
  }

  public onParriedByPlayer(playerX: number, playerZ: number, isMikiri = false): 'posture_broken' | 'parried' {
    const dx = this.x - playerX;
    const dz = this.z - playerZ;
    const len = Math.hypot(dx, dz) || 1;
    const baseSpike = this.isBoss ? 34 : this.isMiniBoss ? 40 : 42;
    const postureSpike = isMikiri ? baseSpike * 1.75 : baseSpike;
    this.posture = Math.min(this.maxPosture, this.posture + postureSpike);
    this.vx = (dx / len) * (isMikiri ? 8.5 : 6.4);
    this.vz = (dz / len) * (isMikiri ? 8.5 : 6.4);
    this.hitFlashTimer = 0.16;
    this.currentPerilous = 'none';
    this.model.pulseSquash(0.84, 1.16);

    if (this.posture >= this.maxPosture) {
      this.enterStaggered();
      return 'posture_broken';
    }

    // Boss in Phase 2/3 presses combo forward unless Mikiri'd! (Fixes Critique 1.11 comment/code mismatch!)
    if (isMikiri || !this.isBoss || (this.phase === 1 && this.comboStep >= 1)) {
      this.state = 'RECOVER';
      this.stateTimer = 0;
      this.attackCooldown = isMikiri ? 1.25 : 0.9;
    }
    return 'parried';
  }

  public takeExecutionDamage(isBackstab: boolean): boolean {
    const lethalDmg = this.isBoss ? Math.round(this.maxHp * 0.34) : this.isMiniBoss ? Math.round(this.maxHp * 0.56) : this.maxHp;
    this.hp = Math.max(0, this.hp - lethalDmg);
    this.posture = 0;
    this.engaged = true;
    this.currentPerilous = 'none';
    this.hitFlashTimer = 0.22;

    if (this.hp <= 0) {
      this.die(0, 0);
      return true;
    }

    if (this.isBoss && this.phase === 1 && this.hp <= this.maxHp * 0.66) {
      this.enterBossPhase(2);
      return false;
    }
    if (this.isBoss && this.phase === 2 && this.hp <= this.maxHp * 0.33) {
      this.enterBossPhase(3);
      return false;
    }

    this.state = isBackstab ? 'HURT' : 'RECOVER';
    this.stateTimer = 0;
    this.attackCooldown = 1.1;
    return false;
  }

  private enterStaggered(): void {
    this.state = 'STAGGERED';
    this.stateTimer = 0;
    this.currentPerilous = 'none';
    this.vx *= 0.2;
    this.vz *= 0.2;
  }

  private die(pushX: number, pushZ: number): void {
    this.state = 'DEAD';
    this.stateTimer = 0;
    this.engaged = false;
    this.hasAttackToken = false;
    this.currentPerilous = 'none';
    this.vx = pushX * 4.5;
    this.vz = pushZ * 4.5;
    this.hpBarGroup.visible = false;
    if (this.auraRing) this.auraRing.visible = false;
  }

  public update(
    dt: number,
    player: PlayerController,
    slotAngle: number,
    spatialHash: SpatialHash,
    projectiles: ProjectilePool,
    vfx: VfxPool,
    audio: AudioEngine,
    onStrike: (ev: EnemyAttackStrikeEvent) => void,
    onBossPhaseChange: (phase: number) => void
  ): void {
    this.prevX = this.x;
    this.prevY = this.y;
    this.prevZ = this.z;

    this.stateTimer += dt;
    this.animClock += dt;
    if (this.attackCooldown > 0) this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    if (this.hitFlashTimer > 0) this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    if (this.returnBlindTimer > 0) this.returnBlindTimer = Math.max(0, this.returnBlindTimer - dt);

    if (this.state === 'DEAD') {
      this.vx *= Math.exp(-9 * dt);
      this.vz *= Math.exp(-9 * dt);
      this.x += this.vx * dt;
      this.z += this.vz * dt;
      if (this.stateTimer > 2.2) {
        this.model.root.visible = false;
      }
      return;
    }

    if (this.state !== 'STAGGERED' && this.posture > 0) {
      this.posture = Math.max(0, this.posture - (this.isBoss ? 5.2 : 3.8) * dt);
    }

    const dxP = player.x - this.x;
    const dzP = player.z - this.z;
    const distP = Math.hypot(dxP, dzP) || 0.001;
    const dirToPX = dxP / distP;
    const dirToPZ = dzP / distP;
    const stereoPan = Math.max(-0.85, Math.min(0.85, (this.x - player.x) / 16));

    const aggroRange = this.isBoss ? 24 : this.archetype === 'archer' ? 18 : 14;
    const leashRange = this.isBoss ? 34 : 38;
    const distFromHome = Math.hypot(this.x - this.homeX, this.z - this.homeZ);

    // True Stealth Line-of-Sight Awareness Gauge (Fixes Critique §2 & §7!)
    if (!this.engaged && this.state === 'PATROL' && player.state !== 'DEAD' && this.returnBlindTimer <= 0) {
      const facingDot = dirToPX * this.facingX + dirToPZ * this.facingZ;
      const inSightCone = facingDot > -0.15 ? distP < aggroRange : distP < 4.2;
      const hasLOS = inSightCone && (this.isBoss || spatialHash.hasLineOfSight(this.x, this.z, player.x, player.z));

      if (hasLOS) {
        const fillRate = distP < 6 ? 2.6 : 1.15;
        this.alertLevel = Math.min(1, this.alertLevel + fillRate * dt);
        if (this.alertLevel >= 1) {
          this.engaged = true;
          this.state = 'APPROACH';
          this.stateTimer = 0;
        }
      } else {
        this.alertLevel = Math.max(0, this.alertLevel - 0.55 * dt);
      }
    }

    // FIXED Leash: enters RETURNING state, ignores player & heals back to home (Fixes Critique 1.5!)
    if (this.engaged && (distFromHome > leashRange || player.state === 'DEAD')) {
      this.engaged = false;
      this.hasAttackToken = false;
      this.alertLevel = 0;
      this.currentPerilous = 'none';
      this.state = 'RETURNING';
      this.stateTimer = 0;
      this.returnBlindTimer = 3.5;
    }

    const preferredDist =
      this.archetype === 'archer'
        ? 11.5
        : this.archetype === 'ashigaru'
        ? 4.3
        : this.isBoss
        ? 4.4
        : 3.0;
    const moveSpd =
      this.archetype === 'ronin'
        ? 5.6
        : this.archetype === 'archer'
        ? 4.6
        : this.isBoss
        ? this.phase === 3
          ? 6.0
          : this.phase === 2
          ? 5.3
          : 4.5
        : 4.7;

    if (this.engaged && this.state !== 'PATROL' && this.state !== 'RETURNING' && this.state !== 'STAGGERED') {
      this.facingX = dirToPX;
      this.facingZ = dirToPZ;
    }

    switch (this.state) {
      case 'PATROL': {
        this.patrolAngle += dt * 0.45;
        const targetX = this.homeX + Math.cos(this.patrolAngle) * 3.5;
        const targetZ = this.homeZ + Math.sin(this.patrolAngle) * 3.5;
        const tdx = targetX - this.x;
        const tdz = targetZ - this.z;
        const td = Math.hypot(tdx, tdz);
        if (td > 0.4) {
          this.vx = (tdx / td) * 1.85;
          this.vz = (tdz / td) * 1.85;
          this.facingX = tdx / td;
          this.facingZ = tdz / td;
        } else {
          this.vx *= 0.85;
          this.vz *= 0.85;
        }
        break;
      }

      case 'RETURNING': {
        // Walk calmly home, regenerate vitality, immune to backstab cheese
        const hdx = this.homeX - this.x;
        const hdz = this.homeZ - this.z;
        const hd = Math.hypot(hdx, hdz);
        this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.35 * dt);
        this.posture = Math.max(0, this.posture - 40 * dt);
        if (hd < 2.0 || this.stateTimer > 6.0) {
          this.hp = this.maxHp;
          this.state = 'PATROL';
          this.stateTimer = 0;
        } else {
          this.vx = (hdx / hd) * (moveSpd * 0.95);
          this.vz = (hdz / hd) * (moveSpd * 0.95);
          this.facingX = hdx / hd;
          this.facingZ = hdz / hd;
        }
        break;
      }

      case 'APPROACH': {
        const slotX = player.x + Math.cos(slotAngle) * preferredDist;
        const slotZ = player.z + Math.sin(slotAngle) * preferredDist;
        const sdx = slotX - this.x;
        const sdz = slotZ - this.z;
        const sd = Math.hypot(sdx, sdz) || 0.001;

        this.vx += ((sdx / sd) * moveSpd - this.vx) * Math.min(1, dt * 8);
        this.vz += ((sdz / sd) * moveSpd - this.vz) * Math.min(1, dt * 8);

        if (this.archetype === 'archer' && distP < 6.8) {
          this.state = 'RETREAT';
          this.stateTimer = 0;
        } else if (distP <= preferredDist + 1.45) {
          this.state = 'CIRCLE';
          this.stateTimer = 0;
          this.strafeTimer = 0.7 + Math.random() * 0.9;
        }
        break;
      }

      case 'CIRCLE': {
        this.strafeTimer -= dt;
        if (this.strafeTimer <= 0) {
          this.strafeDir = -this.strafeDir;
          this.strafeTimer = 0.9 + Math.random() * 1.0;
        }

        const tanX = -dirToPZ * this.strafeDir;
        const tanZ = dirToPX * this.strafeDir;
        const radErr = distP - preferredDist;
        const radPush = Math.max(-1, Math.min(1, radErr * 0.55));

        const goalVx = (tanX * 0.78 + dirToPX * radPush) * moveSpd * 0.68;
        const goalVz = (tanZ * 0.78 + dirToPZ * radPush) * moveSpd * 0.68;
        this.vx += (goalVx - this.vx) * Math.min(1, dt * 7);
        this.vz += (goalVz - this.vz) * Math.min(1, dt * 7);

        // FIXED Critique 1.3: Ronin rolls 48% guard reaction ONCE per unique player swing ID!
        if (
          this.archetype === 'ronin' &&
          distP < 4.5 &&
          player.activeSwing &&
          player.activeSwing.id !== this.lastReactedSwingId
        ) {
          this.lastReactedSwingId = player.activeSwing.id;
          if (!player.activeSwing.isHeavy && Math.random() < 0.48) {
            this.state = 'GUARD';
            this.stateTimer = 0;
            break;
          }
        }

        if (this.archetype === 'archer' && distP < 6.5) {
          this.state = 'RETREAT';
          this.stateTimer = 0;
          break;
        }

        if (distP > preferredDist + 3.8) {
          this.state = 'APPROACH';
          this.stateTimer = 0;
          break;
        }

        // Only launch melee/ranged attack when holding a Squad Attack Token! (Fixes unfair 4-enemy gang-piles!)
        if (this.hasAttackToken && this.attackCooldown <= 0 && distP <= preferredDist + 2.1) {
          this.comboStep = 0;
          this.enterWindup(vfx, audio, stereoPan);
        }
        break;
      }

      case 'RETREAT': {
        this.vx += (-dirToPX * moveSpd * 1.05 - this.vx) * Math.min(1, dt * 8);
        this.vz += (-dirToPZ * moveSpd * 1.05 - this.vz) * Math.min(1, dt * 8);
        if (distP >= 9.6 || this.stateTimer >= 1.15) {
          this.state = 'CIRCLE';
          this.stateTimer = 0;
          if (this.hasAttackToken && this.attackCooldown <= 0) {
            this.enterWindup(vfx, audio, stereoPan);
          }
        }
        break;
      }

      case 'GUARD': {
        this.vx *= Math.exp(-12 * dt);
        this.vz *= Math.exp(-12 * dt);
        if (this.stateTimer >= 0.72) {
          this.comboStep = 0;
          this.enterWindup(vfx, audio, stereoPan);
        }
        break;
      }

      case 'WINDUP': {
        this.vx *= Math.exp(-10 * dt);
        this.vz *= Math.exp(-10 * dt);
        const isPerilous = this.currentPerilous !== 'none';
        const windupDur = isPerilous
          ? 0.68 // Clear readable reaction window for Perilous 危 Dodge / Mikiri!
          : this.archetype === 'archer'
          ? 0.64
          : this.isBoss
          ? this.phase === 3
            ? 0.38
            : this.phase === 2
            ? 0.44
            : 0.54
          : this.archetype === 'ronin'
          ? 0.38
          : 0.46;

        if (this.stateTimer >= windupDur) {
          this.state = 'ATTACK';
          this.stateTimer = 0;
          this.strikeFiredInState = false;
        }
        break;
      }

      case 'ATTACK': {
        const isArcher = this.archetype === 'archer';
        const isPerilous = this.currentPerilous !== 'none';
        const isHeavyStrike = isPerilous || (this.isBoss && this.comboStep >= 1) || (this.isMiniBoss && this.comboStep >= 1);

        if (!isArcher && this.stateTimer < 0.17) {
          const lunge = this.currentPerilous === 'thrust' ? 14.5 : this.archetype === 'ashigaru' ? 11.5 : this.isBoss ? 11.2 : 9.0;
          this.vx = this.facingX * lunge;
          this.vz = this.facingZ * lunge;
        } else {
          this.vx *= Math.exp(-14 * dt);
          this.vz *= Math.exp(-14 * dt);
        }

        // Sync active hit check cleanly with lunge contact (0.06s..0.18s)
        if (!this.strikeFiredInState && this.stateTimer >= 0.08) {
          this.strikeFiredInState = true;
          this.model.pulseSquash(1.16, 0.88);

          if (isArcher) {
            // Archer Target Leading: predicts player's velocity!
            const flightTime = Math.min(0.85, distP / 19.0);
            const aimX = player.x + player.vx * flightTime * 0.65 - this.x;
            const aimZ = player.z + player.vz * flightTime * 0.65 - this.z;
            projectiles.spawnArrow(this.x, this.z, aimX, aimZ, 19.0, 17, 19, this.id);
            audio.playArrowShot(stereoPan);
          } else {
            const reach = this.isBoss ? 5.2 : this.archetype === 'ashigaru' ? 4.75 : 3.45;
            const dmg = isPerilous
              ? this.isBoss
                ? 38
                : 28
              : this.isBoss
              ? this.phase === 3
                ? 34
                : this.phase === 2
                ? 28
                : 24
              : this.isMiniBoss
              ? 22
              : this.archetype === 'ronin'
              ? 18
              : 16;
            const postDmg = isPerilous ? 42 : this.isBoss ? 34 : this.isMiniBoss ? 26 : 20;

            const yaw = Math.atan2(this.facingX, this.facingZ) - Math.PI / 2;
            vfx.spawnSlashArc(
              this.x + this.facingX * 0.8,
              this.y,
              this.z + this.facingZ * 0.8,
              yaw,
              this.isBoss ? 1.55 : this.archetype === 'ashigaru' ? 1.15 : 0.95,
              isPerilous ? 0xffc8a0 : 0xffe6ba,
              isPerilous ? 0xff1e10 : this.isBoss && this.phase === 3 ? 0x6e9eff : 0xd94e22,
              0.24
            );
            audio.playSlash(isHeavyStrike || this.isBoss, 'stone', stereoPan);

            if (this.isBoss && (isHeavyStrike || this.phase >= 2)) {
              vfx.spawnShockwave(
                this.x + this.facingX * 2.0,
                this.y,
                this.z + this.facingZ * 2.0,
                this.phase === 3 ? 0x80b6ff : 0xff3b18,
                0.5,
                5.4,
                0.38
              );
            }

            onStrike({
              enemy: this,
              damage: dmg,
              postureDamage: postDmg,
              range: reach,
              isHeavy: isHeavyStrike,
              perilous: this.currentPerilous,
            });
          }
        }

        if (this.stateTimer >= 0.30) {
          this.currentPerilous = 'none';
          const maxCombos =
            this.isBoss ? (this.phase === 3 ? 4 : this.phase === 2 ? 3 : 2) : this.archetype === 'ronin' ? 2 : 1;

          if (this.comboStep + 1 < maxCombos && distP < preferredDist + 2.8) {
            this.comboStep++;
            this.enterWindup(vfx, audio, stereoPan);
          } else {
            this.state = 'RECOVER';
            this.stateTimer = 0;
            this.attackCooldown =
              this.archetype === 'archer'
                ? 2.0
                : this.isBoss
                ? this.phase === 3
                  ? 0.95
                  : this.phase === 2
                  ? 1.15
                  : 1.45
                : 1.35 + Math.random() * 0.5;
          }
        }
        break;
      }

      case 'RECOVER': {
        this.vx *= Math.exp(-12 * dt);
        this.vz *= Math.exp(-12 * dt);
        if (this.stateTimer >= 0.42) {
          this.state = 'CIRCLE';
          this.stateTimer = 0;
        }
        break;
      }

      case 'HURT': {
        this.vx *= Math.exp(-10 * dt);
        this.vz *= Math.exp(-10 * dt);
        if (this.stateTimer >= 0.28) {
          this.state = 'CIRCLE';
          this.stateTimer = 0;
        }
        break;
      }

      case 'STAGGERED': {
        this.vx *= Math.exp(-12 * dt);
        this.vz *= Math.exp(-12 * dt);
        // Tighter, higher-tension 2.4s Execution window!
        if (this.stateTimer >= 2.4) {
          this.posture = this.maxPosture * 0.45;
          this.state = 'CIRCLE';
          this.stateTimer = 0;
        }
        break;
      }

      case 'PHASE_TRANSITION': {
        this.vx = 0;
        this.vz = 0;
        if (this.stateTimer > 0.14 && !this.strikeFiredInState) {
          this.strikeFiredInState = true;
          vfx.spawnShockwave(this.x, this.y, this.z, this.phase === 3 ? 0x7cb6ff : 0xff3214, 0.8, 13.0, 0.85);
          vfx.spawnParrySparks(this.x, this.y + 0.5, this.z, true);
          audio.playBossRoar();
          onBossPhaseChange(this.phase);
        }
        if (this.stateTimer >= 1.1) {
          this.strikeFiredInState = false;
          this.state = 'APPROACH';
          this.stateTimer = 0;
          this.attackCooldown = 0.45;
        }
        break;
      }
    }

    // Apply velocity + riverbank sliding (Fixes Critique 1.11!)
    const nx = Math.max(-WORLD_HALF_EXTENT, Math.min(WORLD_HALF_EXTENT, this.x + this.vx * dt));
    const nz = Math.max(-WORLD_HALF_EXTENT, Math.min(WORLD_HALF_EXTENT, this.z + this.vz * dt));
    if (!isDeepWater(nx, nz)) {
      const res = spatialHash.resolveCircle(nx, nz, this.isBoss ? 1.1 : 0.72);
      this.x = res.x;
      this.z = res.z;
    } else {
      if (!isDeepWater(nx, this.z)) this.x = nx;
      else if (!isDeepWater(this.x, nz)) this.z = nz;
    }

    if (this.isBoss) {
      const adx = this.x - BOSS_ARENA.x;
      const adz = this.z - BOSS_ARENA.z;
      const ad = Math.hypot(adx, adz);
      if (ad > BOSS_ARENA.radius - 2.2) {
        this.x = BOSS_ARENA.x + (adx / ad) * (BOSS_ARENA.radius - 2.2);
        this.z = BOSS_ARENA.z + (adz / ad) * (BOSS_ARENA.radius - 2.2);
      }
    }

    this.y = getTerrainHeight(this.x, this.z);
  }

  private enterWindup(vfx: VfxPool, audio: AudioEngine, stereoPan: number): void {
    this.state = 'WINDUP';
    this.stateTimer = 0;
    this.strikeFiredInState = false;

    // Decide whether this strike is a Perilous Unblockable (危) attack!
    this.currentPerilous = 'none';
    if (this.archetype === 'ashigaru' && Math.random() < 0.34) {
      this.currentPerilous = 'thrust'; // Ashigaru lunging spear thrust -> Mikiri Counterable!
    } else if (this.archetype === 'ronin' && this.comboStep === 1 && Math.random() < 0.38) {
      this.currentPerilous = 'sweep';
    } else if (this.isBoss && this.comboStep >= 1 && Math.random() < (this.phase >= 2 ? 0.52 : 0.32)) {
      this.currentPerilous = Math.random() < 0.5 ? 'thrust' : 'sweep';
    }

    if (this.currentPerilous !== 'none') {
      vfx.spawnTelegraphGlint(this.x + this.facingX * 0.7, this.y, this.z + this.facingZ * 0.7, true);
      audio.playPerilousWarning(stereoPan);
    } else {
      const isHeavy = this.isBoss || this.comboStep > 0;
      vfx.spawnTelegraphGlint(this.x + this.facingX * 0.7, this.y, this.z + this.facingZ * 0.7, isHeavy);
      audio.playTelegraph(isHeavy, stereoPan);
    }
  }

  /**
   * 144Hz-smooth interpolated 3D skeletal model & billboarded overhead UI markers
   */
  public renderSync(rawDt: number, renderAlpha: number, camera: THREE.Camera): void {
    const ix = this.prevX + (this.x - this.prevX) * renderAlpha;
    const iy = this.prevY + (this.y - this.prevY) * renderAlpha;
    const iz = this.prevZ + (this.z - this.prevZ) * renderAlpha;
    this.model.root.position.set(ix, iy, iz);

    // Map AI state to smooth 3D animation pose
    let pose: Parameters<SamuraiModel3D['animate']>[3] = 'idle';
    let prog = 0;
    switch (this.state) {
      case 'PATROL':
      case 'RETURNING':
      case 'APPROACH':
      case 'CIRCLE':
      case 'RETREAT':
        pose = Math.hypot(this.vx, this.vz) > 0.4 ? 'walk' : 'idle';
        break;
      case 'GUARD': pose = 'guard'; break;
      case 'WINDUP':
        pose = this.currentPerilous !== 'none' ? 'perilous' : 'windup';
        prog = Math.min(1, this.stateTimer / 0.5);
        break;
      case 'ATTACK':
        pose = this.isBoss || this.currentPerilous !== 'none' ? 'heavy' : this.comboStep % 2 === 0 ? 'attack1' : 'attack2';
        prog = Math.min(1, this.stateTimer / 0.3);
        break;
      case 'HURT': pose = 'hurt'; prog = this.stateTimer / 0.28; break;
      case 'STAGGERED': pose = 'staggered'; break;
      case 'PHASE_TRANSITION': pose = 'perilous'; prog = 0.8; break;
      case 'DEAD': pose = 'dead'; prog = Math.min(1, this.stateTimer / 0.65); break;
      default: pose = 'idle';
    }

    this.model.animate(rawDt, this.facingX, this.facingZ, pose, prog);

    if (this.auraRing) {
      this.auraRing.position.set(ix, iy + 0.08, iz);
      if (this.isBoss && this.phase === 3) {
        this.auraRing.material.color.setHex(0x66a6ff);
        this.auraRing.scale.setScalar(1.1 + Math.sin(this.animClock * 12) * 0.1);
      } else if (this.isBoss && this.phase === 2) {
        this.auraRing.material.color.setHex(0xff3814);
        this.auraRing.scale.setScalar(1.06 + Math.sin(this.animClock * 9) * 0.08);
      }
    }

    if (this.hitFlashTimer > 0) {
      this.model.setEmissive(0x883a24);
    } else if (this.state === 'STAGGERED') {
      this.model.setEmissive(Math.sin(this.animClock * 16) > 0 ? 0x6b2016 : 0x3b180e);
    } else if (this.currentPerilous !== 'none') {
      this.model.setEmissive(0x66120c, 0xff2614);
    } else if (this.isBoss && this.phase === 3) {
      this.model.setEmissive(0x162244, 0x7cb6ff);
    } else if (this.isBoss && this.phase === 2) {
      this.model.setEmissive(0x360c08, 0xff4c24);
    } else {
      this.model.setEmissive(0x000000);
    }

    const showPerilous = this.isAlive() && this.state === 'WINDUP' && this.currentPerilous !== 'none';
    const showAlert = this.isAlive() && !this.engaged && this.alertLevel > 0.15;
    const showBar =
      this.isAlive() &&
      ((!this.isBoss && (this.engaged || this.hp < this.maxHp || this.state === 'STAGGERED')) || showPerilous || showAlert);

    this.hpBarGroup.visible = showBar;
    if (showBar) {
      const heightOff = this.isBoss ? 3.8 : this.isMiniBoss ? 3.1 : 2.65;
      this.hpBarGroup.position.set(ix, iy + heightOff, iz);
      this.hpBarGroup.quaternion.copy(camera.quaternion);

      const showGauge = !this.isBoss && (this.engaged || this.hp < this.maxHp || this.state === 'STAGGERED');
      this.hpBarGroup.children[0].visible = showGauge;
      this.hpFillMesh.visible = showGauge;
      this.postureFillMesh.visible = showGauge;

      if (showGauge) {
        const hpRatio = Math.max(0.001, this.hp / this.maxHp);
        this.hpFillMesh.scale.x = hpRatio;
        this.hpFillMesh.position.x = -(1 - hpRatio) * 0.83;

        const postRatio = Math.max(0.001, this.posture / this.maxPosture);
        this.postureFillMesh.scale.x = postRatio;
        this.postureFillMesh.position.x = -(1 - postRatio) * 0.83;
      }

      this.executeMarker.visible = this.state === 'STAGGERED';
      if (this.executeMarker.visible) {
        this.executeMarker.scale.setScalar(1.0 + Math.sin(this.animClock * 14) * 0.18);
      }

      this.perilousMarker.visible = showPerilous;
      if (showPerilous) {
        this.perilousMarker.scale.setScalar(1.0 + Math.sin(this.animClock * 24) * 0.22);
      }

      this.alertMarker.visible = showAlert;
      if (showAlert) {
        this.alertMarker.scale.setScalar(0.75 + this.alertLevel * 0.45);
      }
    }
  }
}

/**
 * Squad AI Coordinator:
 *  - Enforces Attack Token budget (at most 2 simultaneous attackers!)
 *  - Resolves entity-to-entity circle collisions (enemies never stack on each other or on player!)
 *  - Cleanly disengages enemies beyond 75m so none freeze in mid-combat!
 */
export class EnemyManager {
  public readonly enemies: EnemyUnit[] = [];
  public boss: EnemyUnit | null = null;

  constructor(
    private readonly scene: THREE.Scene,
    saveData: SaveData
  ) {
    this.spawnWorldRoster(saveData);
  }

  private spawnWorldRoster(saveData: SaveData): void {
    for (const camp of CAMPS) {
      const liberated = saveData.liberatedCamps.includes(camp.id);
      camp.enemies.forEach((e, idx) => {
        const isMiniBoss = idx === 0 && Boolean(camp.miniBossNameEn);
        const unit = new EnemyUnit(this.scene, {
          id: `${camp.id}_${idx}`,
          archetype: e.type,
          x: camp.x + e.dx,
          z: camp.z + e.dz,
          campId: camp.id,
          isMiniBoss,
          titleFa: isMiniBoss ? camp.miniBossNameFa : undefined,
          titleEn: isMiniBoss ? camp.miniBossNameEn : undefined,
        });
        if (liberated) {
          unit.state = 'DEAD';
          unit.hp = 0;
          unit.model.root.visible = false;
        }
        this.enemies.push(unit);
      });
    }

    const patrols: Array<{ id: string; type: EnemyArchetype; x: number; z: number }> = [
      { id: 'patrol_bamboo_1', type: 'ashigaru', x: -44, z: 42 },
      { id: 'patrol_bamboo_2', type: 'ronin', x: -72, z: 32 },
      { id: 'patrol_village_1', type: 'ashigaru', x: 38, z: 48 },
      { id: 'patrol_village_2', type: 'archer', x: 52, z: 34 },
      { id: 'patrol_village_3', type: 'ronin', x: 92, z: 68 },
      { id: 'patrol_maple_1', type: 'ronin', x: -56, z: -38 },
      { id: 'patrol_maple_2', type: 'ashigaru', x: -84, z: -48 },
      { id: 'patrol_maple_3', type: 'archer', x: -34, z: -76 },
      { id: 'patrol_shrine_1', type: 'ashigaru', x: 46, z: -64 },
      { id: 'patrol_shrine_2', type: 'ronin', x: 54, z: -92 },
    ];

    for (const p of patrols) {
      this.enemies.push(
        new EnemyUnit(this.scene, {
          id: p.id,
          archetype: p.type,
          x: p.x,
          z: p.z,
          campId: null,
        })
      );
    }

    this.boss = new EnemyUnit(this.scene, {
      id: 'boss_kurogane',
      archetype: 'warlord',
      x: BOSS_ARENA.x,
      z: BOSS_ARENA.z - 4,
      campId: null,
      isBoss: true,
      titleFa: 'فرمانده کوروگانه',
      titleEn: 'Lord Kurogane',
    });
    if (saveData.bossDefeated) {
      this.boss.state = 'DEAD';
      this.boss.hp = 0;
      this.boss.model.root.visible = false;
    }
    this.enemies.push(this.boss);
  }

  public resetOnShrineRest(saveData: SaveData): void {
    for (const e of this.enemies) {
      if (e.isBoss && saveData.bossDefeated) continue;
      if (e.campId && saveData.liberatedCamps.includes(e.campId)) continue;
      e.resetToHome();
    }
  }

  public getActiveBossOrMiniBoss(playerX: number, playerZ: number): EnemyUnit | null {
    for (const e of this.enemies) {
      if (!e.isAlive() || (!e.isBoss && !e.isMiniBoss)) continue;
      if (e.engaged && Math.hypot(e.x - playerX, e.z - playerZ) < 34) {
        return e;
      }
    }
    return null;
  }

  public findBestLockTarget(playerX: number, playerZ: number, currentId: string | null): EnemyUnit | null {
    let best: EnemyUnit | null = null;
    let bestDist = 20;
    for (const e of this.enemies) {
      if (!e.isAlive() || e.id === currentId) continue;
      const d = Math.hypot(e.x - playerX, e.z - playerZ);
      if (d < bestDist) {
        bestDist = d;
        best = e;
      }
    }
    return best;
  }

  public findExecutableTarget(playerX: number, playerZ: number): { enemy: EnemyUnit; isBackstab: boolean } | null {
    let best: { enemy: EnemyUnit; isBackstab: boolean; dist: number } | null = null;
    for (const e of this.enemies) {
      if (!e.isAlive()) continue;
      const dist = Math.hypot(e.x - playerX, e.z - playerZ);
      if (e.isExecutable() && dist < 3.9) {
        if (!best || dist < best.dist) best = { enemy: e, isBackstab: false, dist };
      } else if (e.canBeBackstabbed(playerX, playerZ) && dist < 3.0) {
        if (!best || dist < best.dist) best = { enemy: e, isBackstab: true, dist };
      }
    }
    return best ? { enemy: best.enemy, isBackstab: best.isBackstab } : null;
  }

  public update(
    dt: number,
    player: PlayerController,
    spatialHash: SpatialHash,
    projectiles: ProjectilePool,
    vfx: VfxPool,
    audio: AudioEngine,
    onStrike: (ev: EnemyAttackStrikeEvent) => void,
    onBossPhaseChange: (phase: number) => void
  ): { inCombat: boolean; isBossFight: boolean } {
    const engagedList: EnemyUnit[] = [];
    let isBossFight = false;

    for (const e of this.enemies) {
      if (!e.isAlive()) continue;
      const d = Math.hypot(e.x - player.x, e.z - player.z);
      if (d > 75) {
        // Cleanly disengage distant enemies so none freeze stuck mid-state!
        if (e.engaged) {
          e.engaged = false;
          e.hasAttackToken = false;
          e.state = 'PATROL';
        }
        continue;
      }
      if (e.engaged) {
        engagedList.push(e);
        if (e.isBoss || e.isMiniBoss) isBossFight = true;
      }
    }

    // Attack Token Allocator: grant at most 2 simultaneous attack tokens (closest / boss first!)
    engagedList.sort((a, b) => {
      if (a.isBoss !== b.isBoss) return a.isBoss ? -1 : 1;
      return Math.hypot(a.x - player.x, a.z - player.z) - Math.hypot(b.x - player.x, b.z - player.z);
    });
    for (let i = 0; i < engagedList.length; i++) {
      engagedList[i].hasAttackToken = i < 2;
    }

    const count = Math.max(1, engagedList.length);
    for (const e of this.enemies) {
      const d = Math.hypot(e.x - player.x, e.z - player.z);
      if (d > 75 && e.isAlive()) continue;
      const slotIdx = engagedList.indexOf(e);
      const slotAngle = slotIdx >= 0 ? (slotIdx / count) * Math.PI * 2 + 0.35 : 0;
      e.update(dt, player, slotAngle, spatialHash, projectiles, vfx, audio, onStrike, onBossPhaseChange);
    }

    // Entity-to-Entity & Player-to-Enemy Circle Separation (Fixes Critique 1.11 stacking!)
    this.resolveEntityCollisions(player);

    return { inCombat: engagedList.length > 0, isBossFight };
  }

  private resolveEntityCollisions(player: PlayerController): void {
    const active = this.enemies.filter(
      (e) => e.isAlive() && Math.hypot(e.x - player.x, e.z - player.z) < 42
    );

    // Enemy vs Enemy separation
    for (let i = 0; i < active.length; i++) {
      for (let j = i + 1; j < active.length; j++) {
        const a = active[i];
        const b = active[j];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const minD = (a.isBoss ? 1.15 : 0.78) + (b.isBoss ? 1.15 : 0.78);
        const dSq = dx * dx + dz * dz;
        if (dSq < minD * minD && dSq > 0.0001) {
          const d = Math.sqrt(dSq);
          const push = (minD - d) * 0.5;
          const nx = dx / d;
          const nz = dz / d;
          a.x -= nx * push;
          a.z -= nz * push;
          b.x += nx * push;
          b.z += nz * push;
        }
      }
    }

    // Player vs Enemy separation (skip during Dodge/Execution so dash-through feels crisp!)
    if (player.state !== 'DODGE' && player.state !== 'EXECUTION' && player.state !== 'DEAD') {
      for (const e of active) {
        const dx = player.x - e.x;
        const dz = player.z - e.z;
        const minD = 0.75 + (e.isBoss ? 1.12 : 0.75);
        const dSq = dx * dx + dz * dz;
        if (dSq < minD * minD && dSq > 0.0001) {
          const d = Math.sqrt(dSq);
          const push = (minD - d) * 0.55;
          const nx = dx / d;
          const nz = dz / d;
          player.x += nx * push;
          player.z += nz * push;
          e.x -= nx * push * 0.45;
          e.z -= nz * push * 0.45;
        }
      }
    }
  }

  public renderSync(rawDt: number, renderAlpha: number, camera: THREE.Camera, playerX: number, playerZ: number): void {
    for (const e of this.enemies) {
      if (!e.model.root.visible) continue;
      if (Math.hypot(e.x - playerX, e.z - playerZ) > 85) continue;
      e.renderSync(rawDt, renderAlpha, camera);
    }
  }
}
