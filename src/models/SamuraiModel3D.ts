import * as THREE from 'three';

export type CharacterModelType = 'player' | 'ashigaru' | 'ronin' | 'archer' | 'warlord';

let sharedToonGradient: THREE.DataTexture | null = null;
let sharedOutlineMat: THREE.MeshBasicMaterial | null = null;

/**
 * 3-step Sumi-e Japanese woodblock cel-shading gradient map (shared across all 3D models)
 */
export function getSumieToonGradient(): THREE.DataTexture {
  if (sharedToonGradient) return sharedToonGradient;
  const data = new Uint8Array([
    72, 72, 76, 255,
    158, 156, 160, 255,
    255, 252, 246, 255,
  ]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  sharedToonGradient = tex;
  return tex;
}

export function getInkOutlineMaterial(): THREE.MeshBasicMaterial {
  if (!sharedOutlineMat) {
    sharedOutlineMat = new THREE.MeshBasicMaterial({
      color: 0x120e0e,
      side: THREE.BackSide,
    });
  }
  return sharedOutlineMat;
}

export function createToonMaterial(colorHex: number, emissiveHex = 0x000000): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({
    color: colorHex,
    emissive: emissiveHex,
    gradientMap: getSumieToonGradient(),
  });
}

function addOutlinedMesh(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  outlineScale = 1.07
): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  if (outlineScale > 1.0) {
    const outline = new THREE.Mesh(geo, getInkOutlineMaterial());
    outline.scale.setScalar(outlineScale);
    mesh.add(outline);
  }
  parent.add(mesh);
  return mesh;
}

/**
 * Fully Articulated 3D Cel-Shaded Sumi-e Samurai Warrior Rig
 * Drives smooth 60–144Hz procedural skeletal animations (idle, run, sprint, 3-hit combo,
 * heavy slam, guard/parry, dodge roll, perilous 危 windup, kneel stagger, execution, death).
 */
export class SamuraiModel3D {
  public readonly root = new THREE.Group();
  private readonly bodyPivot = new THREE.Group();
  private readonly torso = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly leftArm = new THREE.Group();
  private readonly rightArm = new THREE.Group();
  private readonly weaponPivot = new THREE.Group();
  private readonly leftLeg = new THREE.Group();
  private readonly rightLeg = new THREE.Group();
  private readonly scarfSegments: THREE.Object3D[] = [];
  private readonly tintMaterials: THREE.MeshToonMaterial[] = [];

  private bladeEdgeMat: THREE.MeshToonMaterial | null = null;
  private currentYaw = 0;
  private animPhase = Math.random() * 6;
  private scaleX = 1;
  private scaleY = 1;

  constructor(
    public readonly type: CharacterModelType,
    scaleMul = 1.0
  ) {
    this.root.scale.setScalar(scaleMul);
    this.root.add(this.bodyPivot);

    // Palette per archetype
    const palette = this.getPalette(type);
    const matCoat = this.trackMat(palette.coat);
    const matUnder = this.trackMat(palette.under);
    const matArmor = this.trackMat(palette.armor);
    const matHakama = this.trackMat(palette.hakama);
    const matAccent = this.trackMat(palette.accent);
    const matSkin = this.trackMat(0xdca87e);
    const matHat = this.trackMat(palette.hat);
    const matGold = this.trackMat(0xd9a844);
    const matSteel = this.trackMat(0xe4ebf2);
    this.bladeEdgeMat = matSteel;

    // 1. Legs (articulated at hip y = 0.88)
    this.leftLeg.position.set(-0.22, 0.88, 0);
    this.rightLeg.position.set(0.22, 0.88, 0);
    this.bodyPivot.add(this.leftLeg, this.rightLeg);

    const thighGeo = new THREE.CylinderGeometry(0.18, 0.14, 0.50, 7);
    const shinGeo = new THREE.CylinderGeometry(0.11, 0.09, 0.44, 7);
    const footGeo = new THREE.BoxGeometry(0.22, 0.11, 0.34);

    for (const leg of [this.leftLeg, this.rightLeg]) {
      const thigh = addOutlinedMesh(leg, thighGeo, matHakama, 1.08);
      thigh.position.set(0, -0.24, 0);
      const shin = addOutlinedMesh(leg, shinGeo, matArmor, 1.08);
      shin.position.set(0, -0.64, 0);
      const foot = addOutlinedMesh(leg, footGeo, matGold, 1.06);
      foot.position.set(0, -0.84, 0.06);
    }

    // 2. Torso & Haori / O-Yoroi Armor
    this.torso.position.set(0, 0.90, 0);
    this.bodyPivot.add(this.torso);

    const chestW = type === 'warlord' ? 0.86 : 0.66;
    const chestH = type === 'warlord' ? 0.88 : 0.76;
    const chestD = type === 'warlord' ? 0.48 : 0.38;

    const chest = addOutlinedMesh(this.torso, new THREE.BoxGeometry(chestW, chestH, chestD), matCoat, 1.06);
    chest.position.set(0, chestH * 0.5, 0);

    // Armored breastplate / under-tunic V-front
    const breast = addOutlinedMesh(
      this.torso,
      new THREE.BoxGeometry(chestW * 0.84, chestH * 0.72, chestD + 0.05),
      type === 'player' ? matUnder : matArmor,
      1.04
    );
    breast.position.set(0, chestH * 0.54, 0.03);

    // Obi waist sash + Armored Kusazuri skirts
    const obi = addOutlinedMesh(this.torso, new THREE.BoxGeometry(chestW + 0.08, 0.18, chestD + 0.08), matAccent, 1.04);
    obi.position.set(0, 0.10, 0);

    const skirtGeo = new THREE.BoxGeometry(chestW * 0.48, 0.36, chestD + 0.06);
    const skL = addOutlinedMesh(this.torso, skirtGeo, type === 'warlord' || type === 'ronin' ? matAccent : matHakama, 1.05);
    skL.position.set(-chestW * 0.25, -0.10, 0);
    skL.rotation.z = 0.12;
    const skR = addOutlinedMesh(this.torso, skirtGeo, type === 'warlord' || type === 'ronin' ? matAccent : matHakama, 1.05);
    skR.position.set(chestW * 0.25, -0.10, 0);
    skR.rotation.z = -0.12;

    // Shoulder armor (Sode) for Ronin, Ashigaru & Warlord
    if (type !== 'player') {
      const sodeGeo = new THREE.BoxGeometry(0.24, 0.34, 0.34);
      const sodeL = addOutlinedMesh(this.torso, sodeGeo, type === 'warlord' ? matArmor : matAccent, 1.06);
      sodeL.position.set(-chestW * 0.62, chestH * 0.78, 0);
      sodeL.rotation.z = 0.25;
      const sodeR = addOutlinedMesh(this.torso, sodeGeo, type === 'warlord' ? matArmor : matAccent, 1.06);
      sodeR.position.set(chestW * 0.62, chestH * 0.78, 0);
      sodeR.rotation.z = -0.25;
    }

    // Flowing Multi-Segment Crimson Scarf (Player/Ronin) or Warlord Cape (Boss)
    if (type === 'player' || type === 'ronin' || type === 'warlord') {
      const collar = addOutlinedMesh(
        this.torso,
        new THREE.TorusGeometry(0.26, 0.085, 6, 12),
        matAccent,
        1.05
      );
      collar.rotation.x = Math.PI / 2;
      collar.position.set(0, chestH + 0.02, 0);

      const segCount = 3;
      let parentNode: THREE.Object3D = this.torso;
      const isCape = type === 'warlord';
      for (let i = 0; i < segCount; i++) {
        const segPivot = new THREE.Group();
        segPivot.position.set(0, i === 0 ? chestH - 0.06 : -0.34, i === 0 ? -chestD * 0.56 : -0.02);
        const w = isCape ? 0.78 + i * 0.12 : 0.22 - i * 0.03;
        const h = isCape ? 0.42 : 0.36;
        const mesh = addOutlinedMesh(segPivot, new THREE.BoxGeometry(w, h, 0.06), matAccent, 1.05);
        mesh.position.set(0, -h * 0.5, 0);
        parentNode.add(segPivot);
        this.scarfSegments.push(segPivot);
        parentNode = segPivot;
      }
    }

    // Archer Quiver on back
    if (type === 'archer') {
      const quiver = new THREE.Group();
      quiver.position.set(-0.16, chestH * 0.65, -chestD * 0.65);
      quiver.rotation.z = 0.34;
      addOutlinedMesh(quiver, new THREE.CylinderGeometry(0.11, 0.09, 0.62, 7), this.trackMat(0x5a3c22), 1.06);
      for (let f = -1; f <= 1; f++) {
        const fletch = addOutlinedMesh(quiver, new THREE.ConeGeometry(0.055, 0.16, 4), f === 0 ? matAccent : matSteel, 1.0);
        fletch.position.set(f * 0.045, 0.38, 0);
      }
      this.torso.add(quiver);
    }

    // Scabbard (Saya) on left hip for sword wielders
    if (type === 'player' || type === 'ronin' || type === 'warlord') {
      const saya = addOutlinedMesh(
        this.torso,
        new THREE.CylinderGeometry(0.035, 0.03, type === 'warlord' ? 1.55 : 1.12, 6),
        this.trackMat(0x1e1a18),
        1.08
      );
      saya.position.set(-chestW * 0.54, 0.08, -0.14);
      saya.rotation.set(1.22, 0.12, 0.18);
    }

    // 3. Head + Iconic Samurai Headgear (Kasa / Jingasa / Horned Golden Kabuto!)
    this.head.position.set(0, chestH + 0.18, 0.02);
    this.torso.add(this.head);

    const skull = addOutlinedMesh(this.head, new THREE.BoxGeometry(0.36, 0.36, 0.36), matSkin, 1.07);
    skull.position.set(0, 0.06, 0);

    // Menpo iron face mask for Ronin & Boss
    if (type === 'ronin' || type === 'warlord') {
      const mask = addOutlinedMesh(this.head, new THREE.BoxGeometry(0.38, 0.18, 0.24), matArmor, 1.04);
      mask.position.set(0, -0.02, 0.10);
    }

    // Glowing fierce amber Oni eyes for Warlord Boss
    if (type === 'warlord') {
      const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffc038 });
      const eyeGeo = new THREE.BoxGeometry(0.09, 0.045, 0.05);
      const eL = new THREE.Mesh(eyeGeo, eyeMat);
      eL.position.set(-0.09, 0.09, 0.19);
      const eR = new THREE.Mesh(eyeGeo, eyeMat);
      eR.position.set(0.09, 0.09, 0.19);
      this.head.add(eL, eR);
    }

    // Hat / Kabuto Helmet
    if (type === 'warlord') {
      // Heavy Iron Kabuto Dome + Neck Guard + Sweeping Golden Crescent Kuwagata Horns!
      const dome = addOutlinedMesh(this.head, new THREE.SphereGeometry(0.28, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.62), matArmor, 1.07);
      dome.position.set(0, 0.14, 0);
      const brim = addOutlinedMesh(this.head, new THREE.CylinderGeometry(0.27, 0.44, 0.22, 8, 1, true), matAccent, 1.06);
      brim.position.set(0, 0.02, -0.04);

      // Sweeping 3D Golden Crescent Kabuto Horns
      const hornGeo = new THREE.ConeGeometry(0.09, 0.72, 5);
      const hL = addOutlinedMesh(this.head, hornGeo, matGold, 1.08);
      hL.position.set(-0.26, 0.48, 0.14);
      hL.rotation.z = 0.62;
      hL.rotation.x = 0.18;

      const hR = addOutlinedMesh(this.head, hornGeo, matGold, 1.08);
      hR.position.set(0.26, 0.48, 0.14);
      hR.rotation.z = -0.62;
      hR.rotation.x = 0.18;

      const crest = addOutlinedMesh(this.head, new THREE.SphereGeometry(0.095, 8, 8), matAccent, 1.08);
      crest.position.set(0, 0.30, 0.22);
    } else {
      // Wide woven straw Kasa (Player) or conical iron Jingasa (Ashigaru / Ronin / Archer)
      const hatRadius = type === 'player' ? 0.62 : type === 'ronin' ? 0.56 : 0.48;
      const hatH = type === 'player' ? 0.24 : 0.22;
      const kasa = addOutlinedMesh(this.head, new THREE.ConeGeometry(hatRadius, hatH, 12), matHat, 1.06);
      kasa.position.set(0, 0.28, 0);
    }

    // 4. Articulated Arms + Weapon Mount
    this.leftArm.position.set(-chestW * 0.56, chestH * 0.80, 0);
    this.rightArm.position.set(chestW * 0.56, chestH * 0.80, 0);
    this.torso.add(this.leftArm, this.rightArm);

    const armGeo = new THREE.CylinderGeometry(0.12, 0.095, 0.58, 7);
    const fistGeo = new THREE.SphereGeometry(0.095, 7, 7);

    for (const arm of [this.leftArm, this.rightArm]) {
      const sleeve = addOutlinedMesh(arm, armGeo, matCoat, 1.08);
      sleeve.position.set(0, -0.26, 0);
      const hand = addOutlinedMesh(arm, fistGeo, this.trackMat(0x2d2826), 1.06);
      hand.position.set(0, -0.56, 0.03);
    }

    // 5. Detailed 3D Weapons
    this.weaponPivot.position.set(0, -0.54, 0.08);
    if (type === 'archer') {
      this.leftArm.add(this.weaponPivot);
      this.build3DYumiBow(matGold, matAccent);
    } else {
      this.rightArm.add(this.weaponPivot);
      if (type === 'ashigaru') {
        this.build3DYariSpear(matSteel, matGold);
      } else {
        this.build3DKatana(matSteel, matGold, type === 'warlord' ? 1.55 : 1.05);
      }
    }
  }

  private trackMat(colorHex: number): THREE.MeshToonMaterial {
    const m = createToonMaterial(colorHex);
    this.tintMaterials.push(m);
    return m;
  }

  private getPalette(type: CharacterModelType) {
    switch (type) {
      case 'player':
        return {
          coat: 0x2b3e5c,    // Indigo Ronin Haori
          under: 0xe6d6b8,   // Warm Ivory Tunic
          armor: 0x2c3036,   // Dark Greaves
          hakama: 0x2b2926,  // Charcoal Hakama
          accent: 0xc92c20,  // Vermilion Crimson Scarf
          hat: 0xd4b26e,     // Woven Golden Straw Kasa
        };
      case 'ronin':
        return {
          coat: 0x7c1d18,    // Blood-Crimson Lacquer Haori
          under: 0x3b3835,
          armor: 0x26292e,
          hakama: 0x242220,
          accent: 0xd9a844,  // Burnished Gold Sash
          hat: 0x2a2e34,     // Black Iron Jingasa
        };
      case 'archer':
        return {
          coat: 0x3e5936,    // Forest-Olive Woodland Tunic
          under: 0x8e7c58,
          armor: 0x3b4435,
          hakama: 0x2c2e26,
          accent: 0xb83824,
          hat: 0x45523b,
        };
      case 'warlord':
        return {
          coat: 0x1b1c20,    // Obsidian Shogun O-Yoroi
          under: 0xc99634,
          armor: 0x282b32,
          hakama: 0x1d1b1a,
          accent: 0xb92218,  // Towering Crimson War Cape
          hat: 0x22252b,
        };
      default: // ashigaru
        return {
          coat: 0x9c7442,    // Ochre Foot Soldier Tunic
          under: 0x6b5030,
          armor: 0x494f56,   // Iron Do Chestplate
          hakama: 0x544b3c,
          accent: 0x3f4c34,
          hat: 0x3c4147,
        };
    }
  }

  private build3DKatana(matSteel: THREE.MeshToonMaterial, matGold: THREE.MeshToonMaterial, lenScale: number): void {
    const hiltMat = this.trackMat(0x1f1816);
    const hilt = addOutlinedMesh(this.weaponPivot, new THREE.CylinderGeometry(0.032, 0.032, 0.34 * lenScale, 6), hiltMat, 1.08);
    hilt.rotation.x = Math.PI / 2;
    hilt.position.set(0, 0, -0.06);

    const tsuba = addOutlinedMesh(this.weaponPivot, new THREE.CylinderGeometry(0.095, 0.095, 0.03, 8), matGold, 1.08);
    tsuba.rotation.x = Math.PI / 2;
    tsuba.position.set(0, 0, 0.12 * lenScale);

    // Multi-segment gently curved steel blade!
    const bladeLen = 1.24 * lenScale;
    const blade1 = addOutlinedMesh(this.weaponPivot, new THREE.BoxGeometry(0.032, 0.082, bladeLen * 0.58), matSteel, 1.06);
    blade1.position.set(0, 0.015, 0.12 * lenScale + bladeLen * 0.29);

    const blade2 = addOutlinedMesh(this.weaponPivot, new THREE.BoxGeometry(0.026, 0.068, bladeLen * 0.45), matSteel, 1.06);
    blade2.position.set(0, 0.055, 0.12 * lenScale + bladeLen * 0.78);
    blade2.rotation.x = -0.08;
  }

  private build3DYariSpear(matSteel: THREE.MeshToonMaterial, matGold: THREE.MeshToonMaterial): void {
    const woodMat = this.trackMat(0x6d4728);
    const shaft = addOutlinedMesh(this.weaponPivot, new THREE.CylinderGeometry(0.035, 0.038, 2.75, 6), woodMat, 1.06);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.set(0, 0, 0.75);

    const collar = addOutlinedMesh(this.weaponPivot, new THREE.CylinderGeometry(0.052, 0.048, 0.14, 6), matGold, 1.06);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 0, 2.12);

    const tip = addOutlinedMesh(this.weaponPivot, new THREE.ConeGeometry(0.075, 0.52, 4), matSteel, 1.08);
    tip.rotation.x = Math.PI / 2;
    tip.position.set(0, 0, 2.42);
  }

  private build3DYumiBow(matGold: THREE.MeshToonMaterial, matAccent: THREE.MeshToonMaterial): void {
    const woodMat = this.trackMat(0x8a5b2e);
    const upper = addOutlinedMesh(this.weaponPivot, new THREE.CylinderGeometry(0.028, 0.036, 1.15, 6), woodMat, 1.06);
    upper.position.set(0, 0.58, 0.12);
    upper.rotation.x = -0.18;

    const lower = addOutlinedMesh(this.weaponPivot, new THREE.CylinderGeometry(0.036, 0.028, 0.85, 6), woodMat, 1.06);
    lower.position.set(0, -0.38, 0.10);
    lower.rotation.x = 0.22;

    const grip = addOutlinedMesh(this.weaponPivot, new THREE.CylinderGeometry(0.044, 0.044, 0.22, 6), matAccent, 1.06);
    grip.position.set(0, 0.04, 0.16);

    // Visible bowstring
    const strGeo = new THREE.CylinderGeometry(0.008, 0.008, 1.88, 4);
    const str = new THREE.Mesh(strGeo, matGold);
    str.position.set(0, 0.12, -0.02);
    this.weaponPivot.add(str);
  }

  public setEmissive(hex: number, bladeGlowHex = 0x000000): void {
    for (const m of this.tintMaterials) {
      m.emissive.setHex(hex);
    }
    if (this.bladeEdgeMat && bladeGlowHex !== 0) {
      this.bladeEdgeMat.emissive.setHex(bladeGlowHex);
    }
  }

  public pulseSquash(sx: number, sy: number): void {
    this.scaleX = sx;
    this.scaleY = sy;
  }

  /**
   * Smooth 60–144Hz skeletal animation update for any player or enemy combat state!
   */
  public animate(
    dt: number,
    facingX: number,
    facingZ: number,
    pose:
      | 'idle'
      | 'walk'
      | 'sprint'
      | 'attack1'
      | 'attack2'
      | 'attack3'
      | 'heavy'
      | 'windup'
      | 'perilous'
      | 'guard'
      | 'parry'
      | 'dodge'
      | 'staggered'
      | 'execution'
      | 'heal'
      | 'hurt'
      | 'dead',
    poseProgress = 0
  ): void {
    this.animPhase += dt;
    this.scaleX += (1 - this.scaleX) * Math.min(1, dt * 13);
    this.scaleY += (1 - this.scaleY) * Math.min(1, dt * 13);

    // Smooth angular yaw rotation toward facing direction!
    const targetYaw = Math.atan2(facingX, facingZ);
    const diff = Math.atan2(Math.sin(targetYaw - this.currentYaw), Math.cos(targetYaw - this.currentYaw));
    this.currentYaw += diff * Math.min(1, dt * 18);
    this.bodyPivot.rotation.y = this.currentYaw;
    this.bodyPivot.scale.set(this.scaleX, this.scaleY, this.scaleX);

    // Reset base transforms before layering pose
    this.bodyPivot.position.y = 0;
    this.bodyPivot.rotation.x = 0;
    this.bodyPivot.rotation.z = 0;
    this.torso.rotation.set(0, 0, 0);
    this.head.rotation.set(0, 0, 0);
    this.leftLeg.rotation.set(0, 0, 0);
    this.rightLeg.rotation.set(0, 0, 0);
    this.leftArm.rotation.set(0.25, 0, 0.12);
    this.rightArm.rotation.set(-0.35, 0, -0.12);
    this.weaponPivot.rotation.set(0, 0, 0);

    const p = Math.max(0, Math.min(1, poseProgress));
    const t = this.animPhase;

    switch (pose) {
      case 'idle': {
        const breathe = Math.sin(t * 2.6);
        this.bodyPivot.position.y = breathe * 0.03;
        this.torso.rotation.x = 0.08 + breathe * 0.02;
        this.rightArm.rotation.set(-0.55 + breathe * 0.04, -0.25, -0.18);
        this.leftArm.rotation.set(-0.25, 0.25, 0.16);
        this.leftLeg.rotation.x = -0.14;
        this.rightLeg.rotation.x = 0.14;
        break;
      }

      case 'walk':
      case 'sprint': {
        const freq = pose === 'sprint' ? 13.5 : 8.5;
        const amp = pose === 'sprint' ? 0.85 : 0.56;
        const swing = Math.sin(t * freq);
        this.bodyPivot.position.y = Math.abs(Math.cos(t * freq)) * (pose === 'sprint' ? 0.16 : 0.09);
        this.torso.rotation.x = pose === 'sprint' ? 0.34 : 0.16;
        this.torso.rotation.y = swing * 0.16;
        this.leftLeg.rotation.x = swing * amp;
        this.rightLeg.rotation.x = -swing * amp;
        this.leftArm.rotation.x = -swing * amp * 0.7;
        this.rightArm.rotation.set(pose === 'sprint' ? 0.45 : -0.35 + swing * 0.3, -0.15, -0.25);
        break;
      }

      case 'attack1': {
        // Crisp anticipation -> fast right-to-left horizontal katana cleave!
        const sw = easeOutBack(Math.min(1, p * 1.45));
        this.torso.rotation.y = -0.95 + sw * 2.05;
        this.torso.rotation.x = 0.22;
        this.rightArm.rotation.set(-1.35, -0.9 + sw * 1.9, -0.55);
        this.leftArm.rotation.set(-0.85, 0.45, 0.3);
        this.weaponPivot.rotation.set(0.35, 0, -0.95);
        this.leftLeg.rotation.x = -0.38;
        this.rightLeg.rotation.x = 0.42;
        break;
      }

      case 'attack2': {
        // Rising diagonal upward katana sweep!
        const sw = easeOutBack(Math.min(1, p * 1.45));
        this.torso.rotation.y = 0.85 - sw * 1.85;
        this.torso.rotation.x = 0.16 - sw * 0.22;
        this.rightArm.rotation.set(-0.2 - sw * 1.95, 0.75 - sw * 1.5, 0.25);
        this.leftArm.rotation.set(-0.9, 0.3, 0.2);
        this.weaponPivot.rotation.set(-0.15, 0, 0.55);
        this.leftLeg.rotation.x = 0.36;
        this.rightLeg.rotation.x = -0.36;
        break;
      }

      case 'attack3': {
        // Dramatic spinning cross-slash finisher!
        const sw = easeOutCubic(Math.min(1, p * 1.3));
        this.torso.rotation.y = -Math.PI * 1.35 * sw;
        this.torso.rotation.x = 0.28;
        this.rightArm.rotation.set(-1.45, 0.2, -0.75);
        this.leftArm.rotation.set(-1.1, 0.4, 0.45);
        this.weaponPivot.rotation.set(0.25, 0, -1.1);
        this.bodyPivot.position.y = Math.sin(sw * Math.PI) * 0.28;
        break;
      }

      case 'heavy': {
        // Dramatic overhead anticipation -> devastating vertical cleave!
        if (p < 0.36) {
          const w = p / 0.36;
          this.torso.rotation.x = -0.25 * w;
          this.rightArm.rotation.set(-2.65 * w, 0, -0.15);
          this.leftArm.rotation.set(-2.45 * w, 0, 0.15);
        } else {
          const sl = easeOutCubic((p - 0.36) / 0.64);
          this.torso.rotation.x = -0.25 + sl * 0.68;
          this.rightArm.rotation.set(-2.65 + sl * 2.45, 0, -0.1);
          this.leftArm.rotation.set(-2.45 + sl * 2.1, 0, 0.1);
          this.weaponPivot.rotation.x = sl * 0.55;
        }
        this.leftLeg.rotation.x = -0.35;
        this.rightLeg.rotation.x = 0.42;
        break;
      }

      case 'windup':
      case 'perilous': {
        const coil = Math.min(1, p * 1.25);
        const tremor = pose === 'perilous' ? Math.sin(t * 48) * 0.05 : 0;
        this.torso.rotation.y = -0.82 * coil + tremor;
        this.torso.rotation.x = pose === 'perilous' ? -0.18 : 0.12;
        if (this.type === 'archer') {
          this.leftArm.rotation.set(-1.42, 0.15, 0);
          this.rightArm.rotation.set(-1.35, -0.65 * coil, -0.25);
        } else if (this.type === 'ashigaru') {
          this.rightArm.rotation.set(-0.65, -0.4 * coil, -0.2);
          this.weaponPivot.position.z = -0.35 * coil;
        } else {
          this.rightArm.rotation.set(-2.35 * coil, -0.35, -0.22);
          this.leftArm.rotation.set(-2.0 * coil, 0.3, 0.22);
        }
        break;
      }

      case 'guard':
      case 'parry': {
        const snap = pose === 'parry' ? Math.sin(Math.min(1, p) * Math.PI) * 0.35 : 0;
        this.bodyPivot.position.y = -0.12;
        this.torso.rotation.x = 0.14 - snap * 0.5;
        this.torso.rotation.y = -0.32 + snap;
        this.rightArm.rotation.set(-1.35 - snap * 0.4, 0.58, 0.32);
        this.leftArm.rotation.set(-1.15, -0.42, -0.15);
        this.weaponPivot.rotation.set(-0.95, 0.15, 0.52);
        this.leftLeg.rotation.x = -0.34;
        this.rightLeg.rotation.x = 0.34;
        break;
      }

      case 'dodge': {
        const roll = Math.sin(p * Math.PI);
        this.bodyPivot.position.y = -0.22 + roll * 0.26;
        this.bodyPivot.rotation.x = 0.55 * roll;
        this.torso.rotation.x = 0.42;
        this.leftLeg.rotation.x = 0.65 * roll;
        this.rightLeg.rotation.x = -0.55 * roll;
        this.rightArm.rotation.set(0.6, 0, -0.35);
        break;
      }

      case 'staggered': {
        // Dramatic kneeling posture-broken pose!
        const sway = Math.sin(t * 7) * 0.08;
        this.bodyPivot.position.y = -0.36;
        this.torso.rotation.x = 0.38;
        this.torso.rotation.z = sway;
        this.head.rotation.x = 0.42;
        this.leftLeg.rotation.x = -0.95;
        this.rightLeg.rotation.x = 0.85;
        this.rightArm.rotation.set(0.35, -0.35, -0.65);
        this.leftArm.rotation.set(0.35, 0.35, 0.65);
        break;
      }

      case 'execution': {
        // Lunging cinematic impale + dramatic upward blood-ink cut!
        const lunge = easeOutCubic(Math.min(1, p * 1.6));
        this.bodyPivot.position.y = -0.08 + Math.sin(p * Math.PI) * 0.18;
        this.torso.rotation.x = 0.36 - lunge * 0.24;
        this.torso.rotation.y = -0.5 + lunge * 1.5;
        this.rightArm.rotation.set(-1.65, -0.4 + lunge * 1.4, -0.3);
        this.leftArm.rotation.set(-1.2, 0.3, 0.2);
        this.weaponPivot.rotation.set(0.1, 0, -0.55);
        this.leftLeg.rotation.x = -0.55;
        this.rightLeg.rotation.x = 0.55;
        break;
      }

      case 'heal': {
        this.torso.rotation.x = -0.14;
        this.leftArm.rotation.set(-1.75, -0.45, -0.2);
        this.rightArm.rotation.set(-0.25, 0, -0.15);
        break;
      }

      case 'hurt': {
        const recoil = Math.sin(Math.min(1, p) * Math.PI);
        this.torso.rotation.x = -0.42 * recoil;
        this.head.rotation.x = -0.28 * recoil;
        this.rightArm.rotation.set(-0.6, -0.3, -0.55);
        this.leftArm.rotation.set(-0.6, 0.3, 0.55);
        break;
      }

      case 'dead': {
        const fall = easeOutCubic(Math.min(1, p));
        this.bodyPivot.position.y = -0.68 * fall;
        this.bodyPivot.rotation.x = -1.48 * fall;
        this.rightArm.rotation.set(-0.8 * fall, 0, -0.9 * fall);
        this.leftArm.rotation.set(-0.5 * fall, 0, 0.8 * fall);
        break;
      }
    }

    // Wind-fluttering multi-segment scarf / warlord cape physics!
    const flutterSpeed = pose === 'sprint' || pose === 'dodge' ? 14 : 5.5;
    const flutterBase = pose === 'sprint' || pose === 'dodge' ? 0.65 : 0.24;
    for (let i = 0; i < this.scarfSegments.length; i++) {
      const seg = this.scarfSegments[i];
      seg.rotation.x = flutterBase + Math.sin(t * flutterSpeed - i * 1.1) * (0.18 + i * 0.08);
      seg.rotation.z = Math.cos(t * (flutterSpeed * 0.7) - i * 0.9) * 0.10;
    }
  }
}

function easeOutCubic(x: number): number {
  return 1 - Math.pow(1 - x, 3);
}

function easeOutBack(x: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}
