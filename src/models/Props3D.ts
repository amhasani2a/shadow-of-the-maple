import * as THREE from 'three';
import { createToonMaterial, getInkOutlineMaterial } from './SamuraiModel3D';

export interface OccluderHandle {
  x: number;
  z: number;
  radius: number;
  height: number;
  fadeMaterials: THREE.MeshToonMaterial[];
  currentOpacity: number;
}

/**
 * Shared 3D Cel-Shaded Sumi-e Architectural & Botanical Prop Factory
 * Replaces flat 2D billboard cards with rich, true 3D multi-part stylized Japanese geometry:
 *  - 3D Japanese Torii Gates with curved kasagi & shimenawa
 *  - 3D Hokora Rest Shrines with warm glowing lantern cores
 *  - 3D War-Torn Minka Cottages with tiled gable roofs & shoji screens
 *  - 3D Volumetric Crimson Maple Trees, Emerald Bamboo Groves, Charred Pines, Mountain Matsu
 *  - 3D Carved Toro Stone Lanterns, Scroll Coffers, Camp War Banners, Mossy Boulders, Katana Relics
 * Supports smooth camera foreground occlusion fading!
 */
export class Props3DKit {
  // Shared static materials (non-fading small props / ground accents)
  private readonly matStone = createToonMaterial(0x747972);
  private readonly matStoneDark = createToonMaterial(0x4b4f4a);
  private readonly matMoss = createToonMaterial(0x3f7539);
  private readonly matWood = createToonMaterial(0x563722);
  private readonly matWoodDark = createToonMaterial(0x362216);
  private readonly matRoof = createToonMaterial(0x2f333a);
  private readonly matToriiRed = createToonMaterial(0xc43020);
  private readonly matGold = createToonMaterial(0xd9a844);
  private readonly matEmber = createToonMaterial(0xff8c28, 0xd44610);
  private readonly matLanternGlow = new THREE.MeshBasicMaterial({ color: 0xffdf88 });
  private readonly matShoji = createToonMaterial(0xd8ccb4, 0x241d14);
  private readonly matSteel = createToonMaterial(0xdde4ec);
  private readonly matCharred = createToonMaterial(0x252120);
  private readonly matRope = createToonMaterial(0xc8a156);

  // Shared geometries
  private readonly geoCyl8 = new THREE.CylinderGeometry(1, 1, 1, 8);
  private readonly geoCyl6 = new THREE.CylinderGeometry(1, 1, 1, 6);
  private readonly geoBox = new THREE.BoxGeometry(1, 1, 1);
  private readonly geoDodeca = new THREE.DodecahedronGeometry(1, 0);
  private readonly geoIcosa = new THREE.IcosahedronGeometry(1, 0);
  private readonly geoCone6 = new THREE.ConeGeometry(1, 1, 6);

  private addPart(
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    pos: [number, number, number],
    scale: [number, number, number],
    rot: [number, number, number] = [0, 0, 0],
    castShadow = true,
    withOutline = false
  ): THREE.Mesh {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(pos[0], pos[1], pos[2]);
    m.scale.set(scale[0], scale[1], scale[2]);
    m.rotation.set(rot[0], rot[1], rot[2]);
    m.castShadow = castShadow;
    m.receiveShadow = true;
    if (withOutline) {
      const o = new THREE.Mesh(geo, getInkOutlineMaterial());
      o.scale.setScalar(1.06);
      m.add(o);
    }
    parent.add(m);
    return m;
  }

  private createFadeMat(colorHex: number, emissiveHex = 0x000000): THREE.MeshToonMaterial {
    const m = createToonMaterial(colorHex, emissiveHex);
    m.transparent = false;
    m.opacity = 1;
    return m;
  }

  /**
   * 3D Crimson Japanese Maple Tree (Momiji) with gnarled trunk & volumetric crimson/amber foliage clusters
   */
  public createMapleTree(rand: () => number): { group: THREE.Group; fadeMats: THREE.MeshToonMaterial[] } {
    const g = new THREE.Group();
    const trunkMat = this.createFadeMat(0x4c2f1c);
    const leafDark = this.createFadeMat(0x9a1c14);
    const leafMid = this.createFadeMat(0xd4381e);
    const leafBright = this.createFadeMat(0xee6c28);

    // Tapered gnarled trunk + 3 sweeping branches
    this.addPart(g, this.geoCyl6, trunkMat, [0, 1.35, 0], [0.34, 2.7, 0.34], [0, 0, (rand() - 0.5) * 0.14]);
    this.addPart(g, this.geoCyl6, trunkMat, [-0.65, 2.45, 0.1], [0.16, 1.65, 0.16], [0, 0, 0.72]);
    this.addPart(g, this.geoCyl6, trunkMat, [0.68, 2.55, -0.15], [0.15, 1.75, 0.15], [0.15, 0, -0.68]);
    this.addPart(g, this.geoCyl6, trunkMat, [0.1, 2.65, 0.52], [0.14, 1.4, 0.14], [0.55, 0, 0.1]);

    // 7 layered volumetric 3D autumn foliage crowns!
    const clusters: Array<[[number, number, number], [number, number, number], THREE.MeshToonMaterial]> = [
      [[0, 3.65, 0], [1.95, 1.05, 1.85], leafDark],
      [[-1.25, 3.05, 0.35], [1.45, 0.85, 1.35], leafMid],
      [[1.3, 3.15, -0.25], [1.5, 0.88, 1.35], leafMid],
      [[0.15, 3.25, 1.15], [1.3, 0.75, 1.15], leafDark],
      [[-0.2, 3.35, -1.1], [1.35, 0.82, 1.2], leafMid],
      [[-0.55, 4.15, 0.25], [1.25, 0.72, 1.15], leafBright],
      [[0.65, 4.25, -0.15], [1.15, 0.68, 1.05], leafBright],
    ];
    for (const [pos, sc, mat] of clusters) {
      this.addPart(g, this.geoIcosa, mat, pos, sc, [rand() * 0.4, rand() * 3, rand() * 0.4], true);
    }

    return { group: g, fadeMats: [trunkMat, leafDark, leafMid, leafBright] };
  }

  /**
   * 3D Emerald Bamboo Grove Cluster (5 segmented stalks with nodes + volumetric leaf sprays)
   */
  public createBambooCluster(rand: () => number): { group: THREE.Group; fadeMats: THREE.MeshToonMaterial[] } {
    const g = new THREE.Group();
    const stalkMat = this.createFadeMat(0x4b8238);
    const nodeMat = this.createFadeMat(0x28471e);
    const leafMat = this.createFadeMat(0x639e46);

    const offsets = [
      [-0.45, -0.25],
      [0.42, -0.18],
      [0.02, 0.35],
      [-0.22, 0.22],
      [0.32, 0.36],
    ];
    for (let i = 0; i < offsets.length; i++) {
      const [ox, oz] = offsets[i];
      const h = 4.6 + rand() * 2.2;
      const tiltX = (rand() - 0.5) * 0.14;
      const tiltZ = (rand() - 0.5) * 0.14;
      const stalk = new THREE.Group();
      stalk.position.set(ox, 0, oz);
      stalk.rotation.set(tiltX, rand() * Math.PI, tiltZ);

      this.addPart(stalk, this.geoCyl6, stalkMat, [0, h * 0.5, 0], [0.11, h, 0.11]);
      for (let n = 1; n <= 4; n++) {
        this.addPart(stalk, this.geoCyl6, nodeMat, [0, (h * n) / 5, 0], [0.135, 0.08, 0.135], [0, 0, 0], false);
      }
      // Crown leaf sprays
      this.addPart(stalk, this.geoDodeca, leafMat, [0.35, h - 0.35, 0.1], [0.85, 0.34, 0.65], [0, 0.5, 0.2]);
      this.addPart(stalk, this.geoDodeca, leafMat, [-0.32, h - 0.85, -0.15], [0.78, 0.30, 0.58], [0.2, 1.2, -0.2]);
      g.add(stalk);
    }

    return { group: g, fadeMats: [stalkMat, nodeMat, leafMat] };
  }

  /**
   * 3D Charred War-Torn Burnt Pine with glowing ember cracks
   */
  public createBurntTree(rand: () => number): { group: THREE.Group; fadeMats: THREE.MeshToonMaterial[] } {
    const g = new THREE.Group();
    const barkMat = this.createFadeMat(0x231f1e);

    this.addPart(g, this.geoCyl6, barkMat, [0, 1.8, 0], [0.32, 3.6, 0.32], [0, 0, (rand() - 0.5) * 0.16]);
    this.addPart(g, this.geoCyl6, barkMat, [-0.68, 2.75, 0.12], [0.13, 1.7, 0.13], [0.2, 0, 0.88]);
    this.addPart(g, this.geoCyl6, barkMat, [0.72, 3.1, -0.18], [0.12, 1.8, 0.12], [-0.25, 0, -0.82]);
    this.addPart(g, this.geoCyl6, barkMat, [0.12, 3.9, 0.18], [0.10, 1.35, 0.10], [0.32, 0, 0.25]);
    // Glowing ember fissure vein in scorched bark
    this.addPart(g, this.geoBox, this.matEmber, [0.12, 1.3, 0.26], [0.09, 1.35, 0.08], [0, 0, 0.08], false);

    return { group: g, fadeMats: [barkMat] };
  }

  /**
   * 3D Mountain Matsu Pine with tiered ukiyo-e cloud-like foliage pads
   */
  public createMountainPine(rand: () => number): { group: THREE.Group; fadeMats: THREE.MeshToonMaterial[] } {
    const g = new THREE.Group();
    const trunkMat = this.createFadeMat(0x523724);
    const pineDark = this.createFadeMat(0x23442a);
    const pineLight = this.createFadeMat(0x3a6a3d);

    this.addPart(g, this.geoCyl6, trunkMat, [0, 1.55, 0], [0.32, 3.1, 0.32], [0.08, 0, 0.12]);
    this.addPart(g, this.geoCyl6, trunkMat, [-0.55, 2.55, 0], [0.14, 1.4, 0.14], [0, 0, 0.85]);
    this.addPart(g, this.geoCyl6, trunkMat, [0.65, 3.15, 0], [0.14, 1.45, 0.14], [0, 0, -0.78]);

    this.addPart(g, this.geoDodeca, pineDark, [-1.1, 2.95, 0.1], [1.45, 0.52, 1.25], [0, rand() * 3, 0]);
    this.addPart(g, this.geoDodeca, pineDark, [1.15, 3.55, -0.15], [1.55, 0.56, 1.3], [0, rand() * 3, 0]);
    this.addPart(g, this.geoDodeca, pineLight, [0.1, 4.45, 0], [1.95, 0.68, 1.65], [0, rand() * 3, 0]);

    return { group: g, fadeMats: [trunkMat, pineDark, pineLight] };
  }

  /**
   * 3D Iconic Japanese Vermilion Torii Gate (true 3D architectural landmark!)
   */
  public createToriiGate(scale = 1.0): THREE.Group {
    const g = new THREE.Group();
    g.scale.setScalar(scale);

    // Stone kamebara bases
    this.addPart(g, this.geoCyl8, this.matStoneDark, [-2.1, 0.45, 0], [0.46, 0.9, 0.46], [0, 0, 0], true, true);
    this.addPart(g, this.geoCyl8, this.matStoneDark, [2.1, 0.45, 0], [0.46, 0.9, 0.46], [0, 0, 0], true, true);
    // Twin vermilion Hashira pillars
    this.addPart(g, this.geoCyl8, this.matToriiRed, [-2.05, 3.1, 0], [0.32, 5.2, 0.32], [0, 0, -0.04], true, true);
    this.addPart(g, this.geoCyl8, this.matToriiRed, [2.05, 3.1, 0], [0.32, 5.2, 0.32], [0, 0, 0.04], true, true);
    // Lower Nuki tie beam
    this.addPart(g, this.geoBox, this.matToriiRed, [0, 4.45, 0], [5.8, 0.42, 0.42], [0, 0, 0], true, true);
    // Center Gakuzuka nameplate tablet
    this.addPart(g, this.geoBox, this.matRoof, [0, 5.05, 0], [0.76, 1.05, 0.24], [0, 0, 0], true, true);
    this.addPart(g, this.geoBox, this.matGold, [0, 5.05, 0.13], [0.12, 0.56, 0.04], [0, 0, 0], false);
    // Upper Kasagi lintel + black upturned roof cap wings
    this.addPart(g, this.geoBox, this.matToriiRed, [0, 5.65, 0], [6.6, 0.48, 0.62], [0, 0, 0], true, true);
    this.addPart(g, this.geoBox, this.matRoof, [0, 6.02, 0], [7.0, 0.36, 0.84], [0, 0, 0], true, true);
    this.addPart(g, this.geoBox, this.matRoof, [-3.6, 6.18, 0], [1.1, 0.34, 0.82], [0, 0, -0.22], true);
    this.addPart(g, this.geoBox, this.matRoof, [3.6, 6.18, 0], [1.1, 0.34, 0.82], [0, 0, 0.22], true);
    // Hanging Shimenawa straw rope
    this.addPart(g, this.geoCyl6, this.matRope, [0, 4.10, 0.22], [0.11, 3.6, 0.11], [0, 0, Math.PI / 2], false);

    return g;
  }

  /**
   * 3D Sacred Hokora Rest Shrine with warm glowing lantern hearth
   */
  public createRestShrine(): THREE.Group {
    const g = new THREE.Group();
    // Two-tier mossy stone pedestal
    this.addPart(g, this.geoBox, this.matStone, [0, 0.25, 0], [3.2, 0.5, 2.8], [0, 0, 0], true, true);
    this.addPart(g, this.geoBox, this.matStoneDark, [0, 0.65, 0], [2.4, 0.38, 2.1], [0, 0, 0], true, true);
    // Timber & vermilion sanctuary walls
    this.addPart(g, this.geoBox, this.matWoodDark, [0, 1.75, -0.2], [1.85, 1.9, 1.3], [0, 0, 0], true, true);
    this.addPart(g, this.geoCyl6, this.matToriiRed, [-0.88, 1.75, 0.58], [0.14, 1.9, 0.14], [0, 0, 0], true, true);
    this.addPart(g, this.geoCyl6, this.matToriiRed, [0.88, 1.75, 0.58], [0.14, 1.9, 0.14], [0, 0, 0], true, true);
    // Glowing golden paper lantern inside sanctuary
    this.addPart(g, this.geoBox, this.matLanternGlow, [0, 1.65, 0.32], [0.56, 0.78, 0.42], [0, 0, 0], false);
    // Sweeping Japanese shingled roof + golden ridge finial
    this.addPart(g, this.geoCone6, this.matRoof, [0, 3.35, 0], [2.45, 1.45, 2.15], [0, Math.PI / 6, 0], true, true);
    this.addPart(g, this.geoBox, this.matGold, [0, 3.92, 0], [2.1, 0.22, 0.28], [0, 0, 0], true);
    return g;
  }

  /**
   * 3D War-Torn Feudal Japanese Minka Cottage (true 3D structure with gable tile roof & shoji!)
   */
  public createRuinedHouse(): { group: THREE.Group; fadeMats: THREE.MeshToonMaterial[] } {
    const g = new THREE.Group();
    const wallMat = this.createFadeMat(0x3f2d20);
    const roofMat = this.createFadeMat(0x2f333a);
    const shojiMat = this.createFadeMat(0xd4c6ab, 0x1a140e);

    // Stone foundation
    this.addPart(g, this.geoBox, this.matStone, [0, 0.28, 0], [5.4, 0.56, 4.2]);
    // Main timber walls
    this.addPart(g, this.geoBox, wallMat, [0, 1.75, 0], [4.9, 2.45, 3.7], [0, 0, 0], true, true);
    // Front shoji lattice door panels
    this.addPart(g, this.geoBox, shojiMat, [-1.1, 1.65, 1.88], [1.65, 1.95, 0.08], [0, 0, 0], false);
    this.addPart(g, this.geoBox, this.matCharred, [1.05, 1.55, 1.88], [1.55, 2.0, 0.12], [0, 0, 0], false);
    // Sloped twin-plane Japanese Kawara gable roof (slightly damaged/tilted for war-torn drama!)
    this.addPart(g, this.geoBox, roofMat, [0, 3.65, 1.25], [6.0, 0.28, 3.1], [0.58, 0, 0], true, true);
    this.addPart(g, this.geoBox, roofMat, [0, 3.65, -1.25], [6.0, 0.28, 3.1], [-0.58, 0, 0], true, true);
    this.addPart(g, this.geoBox, this.matStoneDark, [0, 4.48, 0], [6.2, 0.32, 0.42], [0, 0, 0], true);
    // Fallen charred rafter beam leaning on corner
    this.addPart(g, this.geoBox, this.matCharred, [2.2, 1.4, 2.05], [0.22, 3.1, 0.22], [0.2, 0, 0.58]);

    return { group: g, fadeMats: [wallMat, roofMat, shojiMat] };
  }

  /**
   * 3D Carved Mossy Toro Stone Lantern
   */
  public createStoneLantern(): THREE.Group {
    const g = new THREE.Group();
    this.addPart(g, this.geoCyl6, this.matStoneDark, [0, 0.18, 0], [0.58, 0.36, 0.58]);
    this.addPart(g, this.geoCyl6, this.matStone, [0, 0.98, 0], [0.22, 1.28, 0.22]);
    this.addPart(g, this.geoCyl6, this.matStone, [0, 1.68, 0], [0.52, 0.22, 0.52]);
    this.addPart(g, this.geoBox, this.matLanternGlow, [0, 2.05, 0], [0.42, 0.52, 0.42], [0, 0, 0], false);
    this.addPart(g, this.geoCone6, this.matStone, [0, 2.56, 0], [0.85, 0.55, 0.85], [0, 0, 0], true, true);
    this.addPart(g, this.geoDodeca, this.matMoss, [0.25, 2.48, 0.22], [0.32, 0.14, 0.28], [0, 0, 0], false);
    return g;
  }

  /**
   * 3D Ornate Lacquered Scroll Chest with glowing ancient scroll
   */
  public createScrollChest(): THREE.Group {
    const g = new THREE.Group();
    this.addPart(g, this.geoBox, this.matWoodDark, [0, 0.48, 0], [1.45, 0.92, 0.92], [0, 0, 0], true, true);
    this.addPart(g, this.geoBox, this.matToriiRed, [0, 0.48, 0], [1.18, 0.72, 0.96], [0, 0, 0], false);
    this.addPart(g, this.geoBox, this.matGold, [-0.62, 0.48, 0], [0.22, 0.95, 0.96], [0, 0, 0], false);
    this.addPart(g, this.geoBox, this.matGold, [0.62, 0.48, 0], [0.22, 0.95, 0.96], [0, 0, 0], false);
    // Slightly raised lid + glowing scroll
    this.addPart(g, this.geoBox, this.matWood, [0, 1.08, -0.08], [1.52, 0.24, 0.98], [-0.22, 0, 0], true, true);
    this.addPart(g, this.geoCyl6, this.matLanternGlow, [0, 0.96, 0.12], [0.12, 0.78, 0.12], [0, 0, Math.PI / 2], false);
    return g;
  }

  /**
   * 3D Samurai Camp Crimson Nobori War Banner + Sharpened Palisade Stakes
   */
  public createCampBanner(): THREE.Group {
    const g = new THREE.Group();
    this.addPart(g, this.geoCyl6, this.matWoodDark, [-0.4, 2.2, 0], [0.09, 4.4, 0.09], [0, 0, 0], true, true);
    this.addPart(g, this.geoBox, this.matWoodDark, [0.2, 4.25, 0], [1.35, 0.10, 0.10]);
    // Crimson cloth banner
    this.addPart(g, this.geoBox, this.matToriiRed, [0.25, 2.85, 0], [1.1, 2.65, 0.06], [0, 0, 0], true, true);
    this.addPart(g, this.geoBox, this.matGold, [0.25, 2.95, 0.04], [0.42, 0.42, 0.04], [0, 0, Math.PI / 4], false);
    // Palisade sharpened stakes
    this.addPart(g, this.geoCyl6, this.matWood, [-1.05, 0.65, 0.15], [0.11, 1.55, 0.11], [0, 0, -0.25]);
    this.addPart(g, this.geoCyl6, this.matWood, [0.75, 0.65, 0.15], [0.11, 1.55, 0.11], [0, 0, 0.28]);
    this.addPart(g, this.geoBox, this.matWoodDark, [-0.15, 0.55, 0.18], [2.2, 0.16, 0.16]);
    return g;
  }

  /**
   * 3D Sculpted Mossy Granite Boulder
   */
  public createMossyBoulder(rand: () => number): THREE.Group {
    const g = new THREE.Group();
    const ry = rand() * Math.PI * 2;
    this.addPart(g, this.geoDodeca, this.matStone, [0, 0.72, 0], [1.35, 0.95, 1.15], [0.15, ry, 0.1], true, true);
    this.addPart(g, this.geoDodeca, this.matMoss, [0.08, 1.24, -0.05], [1.05, 0.42, 0.92], [0.1, ry, 0], false);
    return g;
  }

  /**
   * 3D Ancient Battlefield Relic (Stone Cairn + Planted Katanas + Iron Kabuto)
   */
  public createBattlefieldRelic(): THREE.Group {
    const g = new THREE.Group();
    this.addPart(g, this.geoDodeca, this.matStoneDark, [0, 0.35, 0], [1.25, 0.55, 1.05]);
    // Planted Katana 1
    this.addPart(g, this.geoBox, this.matSteel, [-0.25, 1.05, 0], [0.05, 1.35, 0.12], [0, 0, 0.14]);
    this.addPart(g, this.geoBox, this.matGold, [-0.36, 1.72, 0], [0.28, 0.08, 0.22], [0, 0, 0.14], false);
    this.addPart(g, this.geoBox, this.matCharred, [-0.42, 2.02, 0], [0.09, 0.56, 0.10], [0, 0, 0.14]);
    // Planted Katana 2
    this.addPart(g, this.geoBox, this.matSteel, [0.32, 0.95, 0.12], [0.05, 1.15, 0.11], [0.1, 0, -0.22]);
    this.addPart(g, this.geoBox, this.matCharred, [0.48, 1.65, 0.18], [0.09, 0.48, 0.09], [0.1, 0, -0.22]);
    // Cracked Kabuto helmet resting on rocks
    this.addPart(g, this.geoDodeca, this.matRoof, [-0.62, 0.68, 0.25], [0.36, 0.28, 0.36]);
    return g;
  }
}
