import * as THREE from 'three';

/**
 * HD-2D Angled Perspective Camera Rig (Octopath Traveler / Trek to Yomi framing)
 * Features:
 *  - Smooth look-ahead damped tracking
 *  - Trauma^2 directional screen shake decaying in REAL TIME (even during hit-stop)
 *  - Dynamic combat zoom punch on Perfect Parry & Execution
 *  - Atmospheric orbit mode for Title Screen
 */
export class CameraRig {
  public readonly camera: THREE.PerspectiveCamera;
  private readonly target = new THREE.Vector3();
  private readonly currentLook = new THREE.Vector3();
  private readonly baseOffset = new THREE.Vector3(0, 14.5, 19.5);

  private trauma = 0;
  private shakeTime = 0;
  private shakeStrength = 1.0;
  private directionalKick = new THREE.Vector3();

  private zoomBonus = 0; // Negative = zoom in closer
  private titleOrbitAngle = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(35, aspect, 0.5, 220);
    this.setAspect(aspect);
    this.camera.position.set(0, 16, 22);
    this.camera.lookAt(0, 0, 0);
  }

  public setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    // Widen FOV gracefully on narrow portrait phones so combat sightlines stay clear!
    if (aspect < 0.85) {
      this.camera.fov = 50;
      this.baseOffset.set(0, 16.5, 21.5);
    } else if (aspect < 1.15) {
      this.camera.fov = 42;
      this.baseOffset.set(0, 15.2, 20.5);
    } else {
      this.camera.fov = 35;
      this.baseOffset.set(0, 14.5, 19.5);
    }
    this.camera.updateProjectionMatrix();
  }

  public setShakeStrength(strength: number): void {
    this.shakeStrength = Math.max(0, Math.min(1.5, strength));
  }

  /**
   * Add directional screen shake trauma (0..1) + directional impact kick.
   */
  public addShake(traumaAmount: number, dirX = 0, dirZ = 0, kickPower = 0.55): void {
    this.trauma = Math.min(1.0, this.trauma + traumaAmount);
    const len = Math.hypot(dirX, dirZ) || 1;
    this.directionalKick.x += (dirX / len) * kickPower * this.shakeStrength;
    this.directionalKick.z += (dirZ / len) * kickPower * this.shakeStrength;
  }

  public pulseZoom(deltaZoom: number): void {
    this.zoomBonus = Math.max(-4.5, Math.min(3.0, this.zoomBonus + deltaZoom));
  }

  public snapTo(x: number, y: number, z: number): void {
    this.target.set(x, y + 1.1, z);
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
    inTitleScreen: boolean
  ): void {
    // Decay trauma & directional kick in real time so hit-stop stays punchy!
    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - 1.85 * rawDt);
    }
    this.directionalKick.multiplyScalar(Math.exp(-16 * rawDt));
    this.zoomBonus *= Math.exp(-5.2 * rawDt);
    this.shakeTime += rawDt * 34;

    if (inTitleScreen) {
      this.titleOrbitAngle += rawDt * 0.14;
      const ox = Math.sin(this.titleOrbitAngle) * 16;
      const oz = Math.cos(this.titleOrbitAngle) * 16 + 7;
      this.target.set(focusX, focusY + 1.5, focusZ);
      this.currentLook.lerp(this.target, 1 - Math.exp(-3 * rawDt));
      this.camera.position.set(this.currentLook.x + ox, this.currentLook.y + 11.5, this.currentLook.z + oz);
      this.camera.lookAt(this.currentLook);
      return;
    }

    this.target.set(focusX + lookAheadX * 2.1, focusY + 1.05, focusZ + lookAheadZ * 1.45);
    const followSmooth = 1 - Math.exp(-7.5 * rawDt);
    this.currentLook.lerp(this.target, followSmooth);

    const shake = this.trauma * this.trauma * this.shakeStrength;
    const shakeX = Math.sin(this.shakeTime * 1.7) * 0.68 * shake;
    const shakeY = Math.cos(this.shakeTime * 2.3) * 0.45 * shake;
    const shakeZ = Math.sin(this.shakeTime * 1.3) * 0.52 * shake;

    const zoomScale = 1 + this.zoomBonus * 0.055;
    this.camera.position.set(
      this.currentLook.x + this.baseOffset.x * zoomScale + shakeX + this.directionalKick.x,
      this.currentLook.y + this.baseOffset.y * zoomScale + shakeY,
      this.currentLook.z + this.baseOffset.z * zoomScale + shakeZ + this.directionalKick.z
    );

    this.camera.lookAt(
      this.currentLook.x + shakeX * 0.35,
      this.currentLook.y + shakeY * 0.25,
      this.currentLook.z + shakeZ * 0.35
    );
  }
}
