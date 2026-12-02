import * as THREE from 'three';
import type { AudioEngine } from '../audio/AudioEngine';
import type { LoadedAssets } from '../engine/AssetLoader';
import {
  createAnimatedSpriteTexture,
  createHD2DSpriteMesh,
  setSpriteAtlasFrame,
} from '../engine/Shaders';
import type { VfxPool } from '../engine/VfxPool';
import type { EnemyArchetype, EnemyStateName, SaveData } from '../types';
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
  isUnblockable: boolean;
}

export class EnemyUnit {
  public readonly id: string;
  public readonly archetype: EnemyArchetype;
  public readonly campId: string | null;
  public readonly isBoss: boolean;
  public readonly isMiniBoss: boolean;
  public readonly titleFa: string;
  public readonly titleEn: string;

  public readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  public readonly hpBarGroup: THREE.Group;
  private readonly hpFillMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly postureFillMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly executeMarker: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly auraRing: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial> | null = null;

  private readonly spriteTex: THREE.Texture;
  private readonly frameMap: Record<string, number>;
  private readonly frameCount: number;

  public homeX: number;
  public homeZ: number;
  public x: number;
  public y: number;
  public z: number;
  public vx = 0;
  public vz = 0;
  public facingX = -1;
  public facingZ = 0;
  public facingLeft = true;

  public hp: number;
  public maxHp: number;
  public posture = 0;
  public maxPosture: number;
  public phase = 1; // Boss Phase 1 -> Phase 2 at <= 50% HP!

  public state: EnemyStateName = 'PATROL';
  public stateTimer = 0;
  public engaged = false;

  private attackCooldown = 0.8;
  private strafeDir = 1;
  private strafeTimer = 0;
  private comboStep = 0;
  private strikeFiredInState = false;
  private hitFlashTimer = 0;
  private patrolAngle = Math.random() * Math.PI * 2;
  private animClock = Math.random() * 4;
  private scaleX = 1;
  private scaleY = 1;

  constructor(
    scene: THREE.Scene,
    assets: LoadedAssets,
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
    this.strafeDir = Math.random() > 0.5 ? 1 : -1;

    const texKey =
      params.archetype === 'warlord'
        ? 'boss_warlord'
        : params.archetype === 'ronin'
        ? 'enemy_ronin'
        : params.archetype === 'archer'
        ? 'enemy_archer'
        : 'enemy_ashigaru';

    const entry = assets.manifest.characters[texKey];
    this.frameMap = entry.frames;
    this.frameCount = entry.frameCount;
    this.spriteTex = createAnimatedSpriteTexture(assets.characterTextures[texKey], this.frameCount);

    const sizeMul = this.isBoss ? 1.56 : this.isMiniBoss ? 1.22 : 1.0;
    this.mesh = createHD2DSpriteMesh(this.spriteTex, 3.25 * sizeMul, 2.95 * sizeMul, true);
    this.mesh.position.set(this.x, this.y, this.z);
    scene.add(this.mesh);

    // Base stats tuned per archetype for crisp Sekiro-like risk/reward combat
    if (this.isBoss) {
      this.maxHp = 520;
      this.maxPosture = 180;
    } else if (this.isMiniBoss) {
      this.maxHp = 210;
      this.maxPosture = 115;
    } else if (this.archetype === 'ronin') {
      this.maxHp = 115;
      this.maxPosture = 78;
    } else if (this.archetype === 'ashigaru') {
      this.maxHp = 95;
      this.maxPosture = 65;
    } else {
      // Archer
      this.maxHp = 72;
      this.maxPosture = 48;
    }
    this.hp = this.maxHp;

    // Subtle ground aura ring for Mini-Bosses & Boss
    if (this.isBoss || this.isMiniBoss) {
      const rGeo = new THREE.RingGeometry(this.isBoss ? 1.55 : 1.15, this.isBoss ? 1.95 : 1.4, 28);
      rGeo.rotateX(-Math.PI / 2);
      const rMat = new THREE.MeshBasicMaterial({
        color: this.isBoss ? 0xe02818 : 0xe89e32,
        transparent: true,
        opacity: 0.58,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.auraRing = new THREE.Mesh(rGeo, rMat);
      this.auraRing.position.set(this.x, this.y + 0.08, this.z);
      scene.add(this.auraRing);
    }

    // Diegetic overhead HP & Posture bars (hidden at full HP & for Boss who uses top HUD bar)
    this.hpBarGroup = new THREE.Group();
    const bgMat = new THREE.MeshBasicMaterial({ color: 0x161212, transparent: true, opacity: 0.85, depthTest: false });
    const bg = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 0.28), bgMat);
    this.hpBarGroup.add(bg);

    this.hpFillMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.66, 0.11),
      new THREE.MeshBasicMaterial({ color: 0xd43022, depthTest: false })
    );
    this.hpFillMesh.position.set(0, 0.055, 0.01);
    this.hpBarGroup.add(this.hpFillMesh);

    this.postureFillMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.66, 0.08),
      new THREE.MeshBasicMaterial({ color: 0xf4b63e, depthTest: false })
    );
    this.postureFillMesh.position.set(0, -0.06, 0.01);
    this.hpBarGroup.add(this.postureFillMesh);

    // Blazing Crimson Deathblow Execution Diamond Indicator!
    const execGeo = new THREE.PlaneGeometry(0.62, 0.62);
    execGeo.rotateZ(Math.PI / 4);
    this.executeMarker = new THREE.Mesh(
      execGeo,
      new THREE.MeshBasicMaterial({ color: 0xff281c, depthTest: false, transparent: true, opacity: 0.95 })
    );
    this.executeMarker.position.set(0, 0.55, 0.02);
    this.executeMarker.visible = false;
    this.hpBarGroup.add(this.executeMarker);

    this.hpBarGroup.renderOrder = 15;
    this.hpBarGroup.visible = false;
    scene.add(this.hpBarGroup);

    this.setFrame('idle');
  }

  public isAlive(): boolean {
    return this.state !== 'DEAD';
  }

  public isExecutable(): boolean {
    return this.state === 'STAGGERED';
  }

  public canBeBackstabbed(playerX: number, playerZ: number): boolean {
    if (this.isBoss || !this.isAlive() || this.engaged) return false;
    const dx = playerX - this.x;
    const dz = playerZ - this.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 3.1) return false;
    // Player is behind or flanking an unaware enemy
    const dot = (dx / (dist || 1)) * this.facingX + (dz / (dist || 1)) * this.facingZ;
    return dot < 0.25;
  }

  public resetToHome(): void {
    this.x = this.homeX;
    this.z = this.homeZ;
    this.y = getTerrainHeight(this.x, this.z);
    this.vx = 0;
    this.vz = 0;
    this.hp = this.maxHp;
    this.posture = 0;
    this.phase = 1;
    this.engaged = false;
    this.state = 'PATROL';
    this.stateTimer = 0;
    this.attackCooldown = 0.8;
    this.mesh.visible = true;
    this.mesh.rotation.z = 0;
    this.mesh.material.opacity = 1;
    if (this.auraRing) this.auraRing.visible = true;
    this.setFrame('idle');
    this.syncVisuals(0);
  }

  /**
   * Apply melee or deflected-arrow damage from player.
   * Returns outcome so Combat Coordinator can trigger hit-stop, sound, particles, and callouts!
   */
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
    const dx = this.x - fromX;
    const dz = this.z - fromZ;
    const len = Math.hypot(dx, dz) || 1;
    const pushX = dx / len;
    const pushZ = dz / len;

    // Ronin & Boss can actively block predictable light swings!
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
    this.scaleX = 0.85;
    this.scaleY = 1.15;

    if (this.hp <= 0) {
      this.die(pushX, pushZ);
      return 'killed';
    }

    // Trigger Warlord Boss Phase 2 at <= 50% HP!
    if (this.isBoss && this.phase === 1 && this.hp <= this.maxHp * 0.5) {
      this.phase = 2;
      this.state = 'PHASE_TRANSITION';
      this.stateTimer = 0;
      this.posture = Math.max(0, this.posture - 50);
      this.vx = 0;
      this.vz = 0;
      this.setFrame('windup');
      return 'hit';
    }

    // Posture Break -> Kneeling vulnerable to Execution!
    if (this.posture >= this.maxPosture && this.state !== 'STAGGERED') {
      this.enterStaggered();
      return 'posture_broken';
    }

    // Regular recoil (Boss has poise during windup/attack unless heavy guard-break)
    const hasPoise = this.isBoss && (this.state === 'WINDUP' || this.state === 'ATTACK');
    if (!hasPoise && this.state !== 'STAGGERED') {
      this.state = 'HURT';
      this.stateTimer = 0;
      this.vx = pushX * (isHeavy ? 8.5 : 5.5);
      this.vz = pushZ * (isHeavy ? 8.5 : 5.5);
    }

    return wasGuarding ? 'guard_broken' : 'hit';
  }

  public onParriedByPlayer(playerX: number, playerZ: number): 'posture_broken' | 'parried' {
    const dx = this.x - playerX;
    const dz = this.z - playerZ;
    const len = Math.hypot(dx, dz) || 1;
    const postureSpike = this.isBoss ? 38 : this.isMiniBoss ? 44 : 46;
    this.posture = Math.min(this.maxPosture, this.posture + postureSpike);
    this.vx = (dx / len) * 6.8;
    this.vz = (dz / len) * 6.8;
    this.hitFlashTimer = 0.16;
    this.scaleX = 0.84;
    this.scaleY = 1.16;

    if (this.posture >= this.maxPosture) {
      this.enterStaggered();
      return 'posture_broken';
    }

    // Non-boss enemies stagger back on parry; Boss continues combos if phase 2!
    if (!this.isBoss || this.comboStep >= 1) {
      this.state = 'RECOVER';
      this.stateTimer = 0;
      this.attackCooldown = 0.95;
    }
    return 'parried';
  }

  public takeExecutionDamage(isBackstab: boolean): boolean {
    const lethalDmg = this.isBoss ? Math.round(this.maxHp * 0.36) : this.isMiniBoss ? Math.round(this.maxHp * 0.58) : this.maxHp;
    this.hp = Math.max(0, this.hp - lethalDmg);
    this.posture = 0;
    this.engaged = true;
    this.hitFlashTimer = 0.22;

    if (this.hp <= 0) {
      this.die(0, 0);
      return true;
    }

    // Boss / Mini-Boss survives one Deathblow (Sekiro multi-bar vibe!) & recovers with stagger recoil
    if (this.isBoss && this.phase === 1 && this.hp <= this.maxHp * 0.5) {
      this.phase = 2;
      this.state = 'PHASE_TRANSITION';
      this.stateTimer = 0;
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
    this.vx *= 0.2;
    this.vz *= 0.2;
    this.setFrame('idle');
  }

  private die(pushX: number, pushZ: number): void {
    this.state = 'DEAD';
    this.stateTimer = 0;
    this.engaged = false;
    this.vx = pushX * 5.0;
    this.vz = pushZ * 5.0;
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
    onBossPhase2: () => void
  ): void {
    this.stateTimer += dt;
    this.animClock += dt;
    if (this.attackCooldown > 0) this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    if (this.hitFlashTimer > 0) this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);

    this.scaleX += (1 - this.scaleX) * Math.min(1, dt * 12);
    this.scaleY += (1 - this.scaleY) * Math.min(1, dt * 12);

    if (this.state === 'DEAD') {
      this.vx *= Math.exp(-9 * dt);
      this.vz *= Math.exp(-9 * dt);
      this.x += this.vx * dt;
      this.z += this.vz * dt;
      this.mesh.rotation.z = Math.min(1.45, this.mesh.rotation.z + dt * 5.2);
      if (this.stateTimer > 1.8) {
        this.mesh.visible = false;
      }
      this.syncVisuals(dt);
      return;
    }

    // Slow posture decay when calm/not pressured
    if (this.state !== 'STAGGERED' && this.posture > 0) {
      this.posture = Math.max(0, this.posture - (this.isBoss ? 5.5 : 4.0) * dt);
    }

    const dxP = player.x - this.x;
    const dzP = player.z - this.z;
    const distP = Math.hypot(dxP, dzP) || 0.001;
    const dirToPX = dxP / distP;
    const dirToPZ = dzP / distP;

    const aggroRange = this.isBoss ? 25 : this.archetype === 'archer' ? 19 : 15;
    const leashRange = this.isBoss ? 34 : 36;
    const distFromHome = Math.hypot(this.x - this.homeX, this.z - this.homeZ);

    // Detection check (with stealth cone awareness — smaller detection behind enemy back!)
    if (!this.engaged && player.state !== 'DEAD') {
      const facingDot = dirToPX * this.facingX + dirToPZ * this.facingZ;
      const effectiveAggro = facingDot < -0.2 ? aggroRange * 0.42 : aggroRange;
      if (distP < effectiveAggro) {
        this.engaged = true;
        this.state = 'APPROACH';
        this.stateTimer = 0;
      }
    }

    if (this.engaged && (distFromHome > leashRange || player.state === 'DEAD')) {
      this.engaged = false;
      this.state = 'PATROL';
      this.stateTimer = 0;
    }

    // Archetype tactical combat ranges & speeds
    const preferredDist =
      this.archetype === 'archer'
        ? 11.5
        : this.archetype === 'ashigaru'
        ? 4.4
        : this.isBoss
        ? 4.5
        : 3.1;
    const moveSpd =
      this.archetype === 'ronin'
        ? 5.6
        : this.archetype === 'archer'
        ? 4.6
        : this.isBoss
        ? this.phase === 2
          ? 5.4
          : 4.5
        : 4.7;

    // Face player during active combat states
    if (this.engaged && this.state !== 'PATROL' && this.state !== 'STAGGERED') {
      this.facingX = dirToPX;
      this.facingZ = dirToPZ;
      if (Math.abs(this.facingX) > 0.08) this.facingLeft = this.facingX < 0;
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
          if (Math.abs(this.facingX) > 0.08) this.facingLeft = this.facingX < 0;
          this.setFrame(Math.floor(this.animClock * 4) % 2 === 0 ? 'walk' : 'idle');
        } else {
          this.vx *= 0.85;
          this.vz *= 0.85;
          this.setFrame('idle');
        }
        break;
      }

      case 'APPROACH': {
        // Approach assigned flanking slot around player instead of clumping straight onto player!
        const slotX = player.x + Math.cos(slotAngle) * preferredDist;
        const slotZ = player.z + Math.sin(slotAngle) * preferredDist;
        const sdx = slotX - this.x;
        const sdz = slotZ - this.z;
        const sd = Math.hypot(sdx, sdz) || 0.001;

        this.vx += ((sdx / sd) * moveSpd - this.vx) * Math.min(1, dt * 8);
        this.vz += ((sdz / sd) * moveSpd - this.vz) * Math.min(1, dt * 8);
        this.setFrame(Math.floor(this.animClock * 6.5) % 2 === 0 ? 'walk' : 'idle');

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

        // Tangential flanking circle + distance regulation
        const tanX = -dirToPZ * this.strafeDir;
        const tanZ = dirToPX * this.strafeDir;
        const radErr = distP - preferredDist;
        const radPush = Math.max(-1, Math.min(1, radErr * 0.55));

        const goalVx = (tanX * 0.78 + dirToPX * radPush) * moveSpd * 0.68;
        const goalVz = (tanZ * 0.78 + dirToPZ * radPush) * moveSpd * 0.68;
        this.vx += (goalVx - this.vx) * Math.min(1, dt * 7);
        this.vz += (goalVz - this.vz) * Math.min(1, dt * 7);
        this.setFrame(Math.floor(this.animClock * 5) % 2 === 0 ? 'walk' : 'idle');

        // Ronin proactively raises sword guard if player starts swinging nearby!
        if (
          this.archetype === 'ronin' &&
          distP < 4.5 &&
          (player.state === 'ATTACK_1' || player.state === 'ATTACK_2') &&
          Math.random() < 0.52
        ) {
          this.state = 'GUARD';
          this.stateTimer = 0;
          this.setFrame('guard');
          break;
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

        // Launch telegraphed attack when cooldown ready & in range!
        if (this.attackCooldown <= 0 && distP <= preferredDist + 2.0) {
          this.comboStep = 0;
          this.enterWindup(vfx, audio);
        }
        break;
      }

      case 'RETREAT': {
        // Archer agile kite backward
        this.vx += (-dirToPX * moveSpd * 1.05 - this.vx) * Math.min(1, dt * 8);
        this.vz += (-dirToPZ * moveSpd * 1.05 - this.vz) * Math.min(1, dt * 8);
        this.setFrame(Math.floor(this.animClock * 7) % 2 === 0 ? 'walk' : 'idle');
        if (distP >= 9.6 || this.stateTimer >= 1.15) {
          this.state = 'CIRCLE';
          this.stateTimer = 0;
          if (this.attackCooldown <= 0) {
            this.enterWindup(vfx, audio);
          }
        }
        break;
      }

      case 'GUARD': {
        this.vx *= Math.exp(-12 * dt);
        this.vz *= Math.exp(-12 * dt);
        this.setFrame('guard');
        if (this.stateTimer >= 0.72) {
          // Counter-slash right out of guard!
          this.comboStep = 0;
          this.enterWindup(vfx, audio);
        }
        break;
      }

      case 'WINDUP': {
        this.vx *= Math.exp(-10 * dt);
        this.vz *= Math.exp(-10 * dt);
        const windupDur =
          this.archetype === 'archer'
            ? 0.68
            : this.isBoss
            ? this.phase === 2
              ? 0.44
              : 0.56
            : this.archetype === 'ronin'
            ? 0.38
            : 0.48;

        this.setFrame(this.frameMap.windup !== undefined ? 'windup' : 'guard');
        if (this.stateTimer >= windupDur) {
          this.state = 'ATTACK';
          this.stateTimer = 0;
          this.strikeFiredInState = false;
          this.setFrame('attack');
        }
        break;
      }

      case 'ATTACK': {
        const isArcher = this.archetype === 'archer';
        const isHeavyStrike =
          (this.isBoss && this.comboStep >= 1) ||
          (this.isMiniBoss && this.comboStep >= 1);

        if (!isArcher && this.stateTimer < 0.16) {
          // Lunging strike burst toward player
          const lunge = this.archetype === 'ashigaru' ? 11.5 : this.isBoss ? 11.0 : 9.0;
          this.vx = this.facingX * lunge;
          this.vz = this.facingZ * lunge;
        } else {
          this.vx *= Math.exp(-14 * dt);
          this.vz *= Math.exp(-14 * dt);
        }

        if (!this.strikeFiredInState && this.stateTimer >= 0.06) {
          this.strikeFiredInState = true;
          this.scaleX = 1.18;
          this.scaleY = 0.88;

          if (isArcher) {
            projectiles.spawnArrow(
              this.x,
              this.z,
              dirToPX,
              dirToPZ,
              18.5,
              16,
              18,
              this.id
            );
            audio.playArrowShot();
          } else {
            const reach =
              this.isBoss
                ? 5.3
                : this.archetype === 'ashigaru'
                ? 4.75
                : 3.45;
            const dmg = this.isBoss
              ? this.phase === 2
                ? 32
                : 25
              : this.isMiniBoss
              ? 23
              : this.archetype === 'ronin'
              ? 18
              : 16;
            const postDmg = this.isBoss ? 34 : this.isMiniBoss ? 26 : 20;

            const yaw = Math.atan2(this.facingX, this.facingZ) - Math.PI / 2;
            vfx.spawnSlashArc(
              this.x + this.facingX * 0.8,
              this.y,
              this.z + this.facingZ * 0.8,
              yaw,
              this.isBoss ? 1.55 : this.archetype === 'ashigaru' ? 1.1 : 0.95,
              0xffe6ba,
              this.isBoss && this.phase === 2 ? 0xff2612 : 0xd94e22,
              0.24
            );
            audio.playSlash(isHeavyStrike || this.isBoss, 'stone');

            // Boss Phase 2 heavy slam adds fiery ground shockwave!
            if (this.isBoss && isHeavyStrike) {
              vfx.spawnShockwave(
                this.x + this.facingX * 2.2,
                this.y,
                this.z + this.facingZ * 2.2,
                this.phase === 2 ? 0xff3b18 : 0xffaa38,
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
              isUnblockable: false, // Everything is richly deflectable via Perfect Parry!
            });
          }
        }

        if (this.stateTimer >= 0.30) {
          // Multi-hit combos for Ronin (2-hit) & Warlord Boss (2-hit in P1, 3-hit Crimson Tempest in P2!)
          const maxCombos =
            this.isBoss ? (this.phase === 2 ? 3 : 2) : this.archetype === 'ronin' ? 2 : 1;

          if (this.comboStep + 1 < maxCombos && distP < preferredDist + 2.6) {
            this.comboStep++;
            this.enterWindup(vfx, audio);
          } else {
            this.state = 'RECOVER';
            this.stateTimer = 0;
            this.attackCooldown =
              this.archetype === 'archer'
                ? 2.1
                : this.isBoss
                ? this.phase === 2
                  ? 1.05
                  : 1.45
                : 1.35 + Math.random() * 0.5;
          }
        }
        break;
      }

      case 'RECOVER': {
        this.vx *= Math.exp(-12 * dt);
        this.vz *= Math.exp(-12 * dt);
        this.setFrame('idle');
        if (this.stateTimer >= 0.42) {
          this.state = 'CIRCLE';
          this.stateTimer = 0;
        }
        break;
      }

      case 'HURT': {
        this.vx *= Math.exp(-10 * dt);
        this.vz *= Math.exp(-10 * dt);
        this.setFrame('idle');
        if (this.stateTimer >= 0.28) {
          // Ronin reacts to taking a hit by occasionally raising guard or counter-flanking!
          if (this.archetype === 'ronin' && Math.random() < 0.45) {
            this.state = 'GUARD';
          } else {
            this.state = 'CIRCLE';
          }
          this.stateTimer = 0;
        }
        break;
      }

      case 'STAGGERED': {
        this.vx *= Math.exp(-12 * dt);
        this.vz *= Math.exp(-12 * dt);
        this.setFrame('idle');
        // Vulnerable to Deathblow Execution for 3.6 seconds!
        if (this.stateTimer >= 3.6) {
          this.posture = this.maxPosture * 0.45;
          this.state = 'CIRCLE';
          this.stateTimer = 0;
        }
        break;
      }

      case 'PHASE_TRANSITION': {
        this.vx = 0;
        this.vz = 0;
        this.setFrame('windup');
        if (this.stateTimer > 0.15 && !this.strikeFiredInState) {
          this.strikeFiredInState = true;
          vfx.spawnShockwave(this.x, this.y, this.z, 0xff3214, 0.8, 12.0, 0.85);
          vfx.spawnParrySparks(this.x, this.y + 0.5, this.z, true);
          audio.playBossRoar();
          onBossPhase2();
        }
        if (this.stateTimer >= 1.1) {
          this.strikeFiredInState = false;
          this.state = 'APPROACH';
          this.stateTimer = 0;
          this.attackCooldown = 0.5;
        }
        break;
      }
    }

    // Apply velocity & collision clamping
    const nx = Math.max(-WORLD_HALF_EXTENT, Math.min(WORLD_HALF_EXTENT, this.x + this.vx * dt));
    const nz = Math.max(-WORLD_HALF_EXTENT, Math.min(WORLD_HALF_EXTENT, this.z + this.vz * dt));
    if (!isDeepWater(nx, nz)) {
      const res = spatialHash.resolveCircle(nx, nz, this.isBoss ? 1.15 : 0.72);
      this.x = res.x;
      this.z = res.z;
    }

    // Keep Warlord Boss cleanly inside his sacred Keep courtyard arena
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
    this.syncVisuals(dt);
  }

  private enterWindup(vfx: VfxPool, audio: AudioEngine): void {
    this.state = 'WINDUP';
    this.stateTimer = 0;
    this.strikeFiredInState = false;
    const isHeavy = this.isBoss || this.comboStep > 0;
    vfx.spawnTelegraphGlint(this.x + this.facingX * 0.7, this.y, this.z + this.facingZ * 0.7, isHeavy);
    audio.playTelegraph(isHeavy);
  }

  private setFrame(name: string): void {
    const idx = this.frameMap[name] ?? 0;
    setSpriteAtlasFrame(this.spriteTex, idx, this.frameCount, this.facingLeft);
  }

  private syncVisuals(_dt: number): void {
    this.mesh.position.set(this.x, this.y, this.z);
    const kneelY = this.state === 'STAGGERED' ? 0.82 : 1.0;
    this.mesh.scale.set(this.scaleX, this.scaleY * kneelY, 1);

    if (this.auraRing) {
      this.auraRing.position.set(this.x, this.y + 0.08, this.z);
      if (this.isBoss && this.phase === 2) {
        this.auraRing.material.color.setHex(0xff3814);
        this.auraRing.scale.setScalar(1.06 + Math.sin(this.animClock * 9) * 0.08);
      }
    }

    // Emissive state tint (Telegraph amber/red flash, Phase 2 ember aura, Staggered gold pulse)
    if (this.hitFlashTimer > 0) {
      this.mesh.material.emissive.setHex(0x883a24);
    } else if (this.state === 'STAGGERED') {
      const pulse = Math.sin(this.animClock * 16) > 0 ? 0x6b2016 : 0x3b180e;
      this.mesh.material.emissive.setHex(pulse);
    } else if (this.state === 'WINDUP') {
      this.mesh.material.emissive.setHex(this.isBoss ? 0x5c2210 : 0x423012);
    } else if (this.isBoss && this.phase === 2) {
      this.mesh.material.emissive.setHex(0x360c08);
    } else {
      this.mesh.material.emissive.setHex(0x000000);
    }

    // Overhead diegetic HP/Posture/Execution marker for regular & mini-boss enemies
    const showBar = this.isAlive() && !this.isBoss && (this.engaged || this.hp < this.maxHp || this.state === 'STAGGERED');
    this.hpBarGroup.visible = showBar;
    if (showBar) {
      const heightOff = this.isMiniBoss ? 3.85 : 3.2;
      this.hpBarGroup.position.set(this.x, this.y + heightOff, this.z);
      const hpRatio = Math.max(0.001, this.hp / this.maxHp);
      this.hpFillMesh.scale.x = hpRatio;
      this.hpFillMesh.position.x = -(1 - hpRatio) * 0.83;

      const postRatio = Math.max(0.001, this.posture / this.maxPosture);
      this.postureFillMesh.scale.x = postRatio;
      this.postureFillMesh.position.x = -(1 - postRatio) * 0.83;

      this.executeMarker.visible = this.state === 'STAGGERED';
      if (this.executeMarker.visible) {
        const s = 1.0 + Math.sin(this.animClock * 14) * 0.22;
        this.executeMarker.scale.setScalar(s);
      }
    }
  }
}

/**
 * Manages all world enemies: Camp Garrisons, Roaming Biome Patrols, 3 Mini-Bosses, and Warlord Boss.
 */
export class EnemyManager {
  public readonly enemies: EnemyUnit[] = [];
  public boss: EnemyUnit | null = null;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly assets: LoadedAssets,
    saveData: SaveData
  ) {
    this.spawnWorldRoster(saveData);
  }

  private spawnWorldRoster(saveData: SaveData): void {
    // 1. Spawn all 4 Enemy Camps (skipping already-liberated camps!)
    for (const camp of CAMPS) {
      const liberated = saveData.liberatedCamps.includes(camp.id);
      camp.enemies.forEach((e, idx) => {
        const isMiniBoss = idx === 0 && Boolean(camp.miniBossNameEn);
        const unit = new EnemyUnit(this.scene, this.assets, {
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
          unit.mesh.visible = false;
        }
        this.enemies.push(unit);
      });
    }

    // 2. Spawn atmospheric open-world patrols across all 4 biomes
    const patrols: Array<{ id: string; type: EnemyArchetype; x: number; z: number }> = [
      // Bamboo Grove introductory duelist near start path!
      { id: 'patrol_bamboo_1', type: 'ashigaru', x: -44, z: 42 },
      { id: 'patrol_bamboo_2', type: 'ronin', x: -72, z: 32 },
      // Village outskirts
      { id: 'patrol_village_1', type: 'ashigaru', x: 38, z: 48 },
      { id: 'patrol_village_2', type: 'archer', x: 52, z: 34 },
      { id: 'patrol_village_3', type: 'ronin', x: 92, z: 68 },
      // Crimson Maple Battlefield patrols
      { id: 'patrol_maple_1', type: 'ronin', x: -56, z: -38 },
      { id: 'patrol_maple_2', type: 'ashigaru', x: -84, z: -48 },
      { id: 'patrol_maple_3', type: 'archer', x: -34, z: -76 },
      // Mountain Shrine ascent guard
      { id: 'patrol_shrine_1', type: 'ashigaru', x: 46, z: -64 },
      { id: 'patrol_shrine_2', type: 'ronin', x: 54, z: -92 },
    ];

    for (const p of patrols) {
      this.enemies.push(
        new EnemyUnit(this.scene, this.assets, {
          id: p.id,
          archetype: p.type,
          x: p.x,
          z: p.z,
          campId: null,
        })
      );
    }

    // 3. Spawn Final Regional Warlord Boss: "Kurogane no Shogun"
    this.boss = new EnemyUnit(this.scene, this.assets, {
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
      this.boss.mesh.visible = false;
    }
    this.enemies.push(this.boss);
  }

  /**
   * Resting at a Shrine resets non-liberated regular enemies & living Boss HP (Souls/Sekiro loop!)
   */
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

  public findExecutableTarget(playerX: number, playerZ: number): { enemy: EnemyUnit; isBackstab: boolean } | null {
    let best: { enemy: EnemyUnit; isBackstab: boolean; dist: number } | null = null;
    for (const e of this.enemies) {
      if (!e.isAlive()) continue;
      const dist = Math.hypot(e.x - playerX, e.z - playerZ);
      if (e.isExecutable() && dist < 3.9) {
        if (!best || dist < best.dist) {
          best = { enemy: e, isBackstab: false, dist };
        }
      } else if (e.canBeBackstabbed(playerX, playerZ) && dist < 3.1) {
        if (!best || dist < best.dist) {
          best = { enemy: e, isBackstab: true, dist };
        }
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
    onBossPhase2: () => void
  ): { inCombat: boolean; isBossFight: boolean } {
    // Collect actively engaged enemies & assign evenly spaced flanking surround angles!
    const engagedList: EnemyUnit[] = [];
    let isBossFight = false;
    for (const e of this.enemies) {
      if (!e.isAlive()) continue;
      const d = Math.hypot(e.x - player.x, e.z - player.z);
      if (d > 75) continue; // Distance cull AI updates for distant biomes
      if (e.engaged) {
        engagedList.push(e);
        if (e.isBoss || e.isMiniBoss) isBossFight = true;
      }
    }

    const count = Math.max(1, engagedList.length);
    for (const e of this.enemies) {
      const d = Math.hypot(e.x - player.x, e.z - player.z);
      if (d > 75 && e.isAlive()) continue;
      const slotIdx = engagedList.indexOf(e);
      const slotAngle = slotIdx >= 0 ? (slotIdx / count) * Math.PI * 2 + 0.35 : 0;
      e.update(dt, player, slotAngle, spatialHash, projectiles, vfx, audio, onStrike, onBossPhase2);
    }

    // Keep overhead enemy bars cleanly billboarded toward viewer camera (fixed HD-2D front orientation)
    return { inCombat: engagedList.length > 0, isBossFight };
  }
}
