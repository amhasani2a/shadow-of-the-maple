import * as THREE from 'three';

/**
 * Dramatic Closer 3D Samurai Duel Camera Rig:
 *  - Closer framing (samurai fills ~160–200px tall with strong 3D presence!)
 *  - Target Lock-On framing bias (keeps both player and locked adversary centered in duel!)
 *  - Trauma^2 directional screen shake decaying in REAL TIME
 *  - Dynamic zoom punch on Perfect Parry, Mikiri Counter & Cinematic Execution
 *  - Ground-plane Raycast helper for accurate mouse aim from the player's actual world position!
 */
export class CameraRig {
  public readonly camera: THREE.PerspectiveCamera;
  private readonly target = new THREE.Vector3();
  private readonly currentLook = new THREE.Vector3();
  private readonly baseOffset = new THREE.Vector3(0, 9.6, 12.6);

  private readonly raycaster = new THREE.Raycaster();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly rayHit = new THREE.Vector3();
  private readonly ndcVec = new THREE.Vector2();

  private trauma = 0;
  private shakeTime = 0;
  private shakeStrength = 1.0;
  private directionalKick = new THREE.Vector3();

  private zoomBonus = 0;
  private titleOrbitAngle = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(40, aspect, 0.5, 220);
    this.setAspect(aspect);
    this.camera.position.set(0, 11, 14);
    this.camera.lookAt(0, 0, 0);
  }

  public setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    if (aspect < 0.85) {
      // Portrait phone: crisp dramatic framing showing duel + surroundings
      this.camera.fov = 52;
      this.baseOffset.set(0, 12.2, 15.2);
    } else if (aspect < 1.15) {
      this.camera.fov = 45;
      this.baseOffset.set(0, 10.6, 13.8);
    } else {
      // Desktop / Landscape: closer heroic 3D samurai framing (~40% closer than old build!)
      this.camera.fov = 40;
      this.baseOffset.set(0, 9.6, 12.6);
    }
    this.camera.updateProjectionMatrix();
  }

  public setShakeStrength(strength: number): void {
    this.shakeStrength = Math.max(0, Math.min(1.5, strength));
  }

  public addShake(traumaAmount: number, dirX = 0, dirZ = 0, kickPower = 0.55): void {
    this.trauma = Math.min(1.0, this.trauma + traumaAmount);
    const len = Math.hypot(dirX, dirZ) || 1;
    this.directionalKick.x += (dirX / len) * kickPower * this.shakeStrength;
    this.directionalKick.z += (dirZ / len) * kickPower * this.shakeStrength;
  }

  public pulseZoom(deltaZoom: number): void {
    this.zoomBonus = Math.max(-5.2, Math.min(3.5, this.zoomBonus + deltaZoom));
  }

  /**
   * Accurate raycast from pointer NDC onto horizontal ground plane at player's elevation!
   * Fixes Critique 1.9 (no more screen-center bias!).
   */
  public raycastGroundAim(
    ndcX: number,
    ndcY: number,
    playerX: number,
    playerY: number,
    playerZ: number
  ): { dx: number; dz: number } | null {
    this.ndcVec.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.ndcVec, this.camera);
    this.groundPlane.constant = -playerY;
    if (!this.raycaster.ray.intersectPlane(this.groundPlane, this.rayHit)) {
      return null;
    }
    const dx = this.rayHit.x - playerX;
    const dz = this.rayHit.z - playerZ;
    const len = Math.hypot(dx, dz);
    if (len < 0.25) return null;
    return { dx: dx / len, dz: dz / len };
  }

  public snapTo(x: number, y: number, z: number): void {
    this.target.set(x, y + 1.15, z);
    this.currentLook.copy(this.target);
    this.camera.position.copy(this.target).add(this.baseOffset);
    this.camera.lookAt(this.currentLook);
  }

  public update(
    rawDt: number,
    focusX: number,
    focusY: number,
    focusZ: number,
    lookAheadX: number,
    lookAheadZ: number,
    inTitleScreen: boolean,
    lockTarget: { x: number; y: number; z: number } | null = null
  ): void {
    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - 1.95 * rawDt);
    }
    this.directionalKick.multiplyScalar(Math.exp(-16 * rawDt));
    this.zoomBonus *= Math.exp(-4.8 * rawDt);
    this.shakeTime += rawDt * 34;

    if (inTitleScreen) {
      // Now that all characters & structures are true 3D models, orbiting showcases full 3D depth!
      this.titleOrbitAngle += rawDt * 0.16;
      const ox = Math.sin(this.titleOrbitAngle) * 11.5;
      const oz = Math.cos(this.titleOrbitAngle) * 11.5 + 3.5;
      this.target.set(focusX, focusY + 1.35, focusZ);
      this.currentLook.lerp(this.target, 1 - Math.exp(-3.5 * rawDt));
      this.camera.position.set(this.currentLook.x + ox, this.currentLook.y + 7.2, this.currentLook.z + oz);
      this.camera.lookAt(this.currentLook);
      return;
    }

    let extraZoom = 0;
    if (lockTarget) {
      // Keep both dueling warriors cleanly framed with subtle zoom adaptation!
      const midX = focusX * 0.62 + lockTarget.x * 0.38;
      const midY = focusY * 0.65 + lockTarget.y * 0.35;
      const midZ = focusZ * 0.62 + lockTarget.z * 0.38;
      const duelDist = Math.hypot(lockTarget.x - focusX, lockTarget.z - focusZ);
      extraZoom = Math.max(-1.0, Math.min(2.6, (duelDist - 7.5) * 0.25));
      this.target.set(midX, midY + 1.15, midZ);
    } else {
      this.target.set(focusX + lookAheadX * 1.45, focusY + 1.15, focusZ + lookAheadZ * 1.05);
    }

    const followSmooth = 1 - Math.exp(-8.5 * rawDt);
    this.currentLook.lerp(this.target, followSmooth);

    const shake = this.trauma * this.trauma * this.shakeStrength;
    const shakeX = Math.sin(this.shakeTime * 1.7) * 0.56 * shake;
    const shakeY = Math.cos(this.shakeTime * 2.3) * 0.36 * shake;
    const shakeZ = Math.sin(this.shakeTime * 1.3) * 0.44 * shake;

    const zoomScale = 1 + (this.zoomBonus + extraZoom) * 0.065;
    this.camera.position.set(
      this.currentLook.x + this.baseOffset.x * zoomScale + shakeX + this.directionalKick.x,
      this.currentLook.y + this.baseOffset.y * zoomScale + shakeY,
      this.currentLook.z + this.baseOffset.z * zoomScale + shakeZ + this.directionalKick.z
    );

    this.camera.lookAt(
      this.currentLook.x + shakeX * 0.3,
      this.currentLook.y + shakeY * 0.22,
      this.currentLook.z + shakeZ * 0.3
    );
  }
}
