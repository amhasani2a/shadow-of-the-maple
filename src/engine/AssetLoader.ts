import * as THREE from 'three';
import type { AssetManifest, BiomeId } from '../types';

export interface LoadedAssets {
  manifest: AssetManifest;
  characterTextures: Record<string, THREE.Texture>;
  propTextures: Record<string, THREE.Texture>;
  groundTextures: Record<BiomeId, THREE.Texture>;
  crestUrl: string;
}

/**
 * Fast Asset Loader for the True 3D Sumi-e Edition:
 * Loads `assets/manifest.json`, the 4 seamless biome terrain textures, and UI crest.
 * (All characters, enemies, trees, shrines & architecture are now true 3D cel-shaded models!)
 */
export class AssetLoader {
  private readonly loader = new THREE.TextureLoader();

  public async loadAll(): Promise<LoadedAssets> {
    const resp = await fetch('assets/manifest.json');
    if (!resp.ok) {
      throw new Error(`Failed to fetch assets/manifest.json (${resp.status})`);
    }
    const manifest = (await resp.json()) as AssetManifest;

    const characterTextures: Record<string, THREE.Texture> = {};
    const propTextures: Record<string, THREE.Texture> = {};
    const groundTextures = {} as Record<BiomeId, THREE.Texture>;

    const jobs: Array<Promise<void>> = [];

    const biomes: BiomeId[] = ['bamboo', 'village', 'maple', 'shrine'];
    for (const b of biomes) {
      const entry = manifest.textures[b];
      if (!entry) continue;
      jobs.push(
        this.loadTexture(entry.path, true).then((tex) => {
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
          tex.repeat.set(5, 5);
          groundTextures[b] = tex;
        })
      );
    }

    await Promise.all(jobs);

    return {
      manifest,
      characterTextures,
      propTextures,
      groundTextures,
      crestUrl: manifest.ui.crest?.path || 'assets/ui/crest.png',
    };
  }

  private loadTexture(url: string, generateMipmaps: boolean): Promise<THREE.Texture> {
    return new Promise((resolve, reject) => {
      this.loader.load(
        url,
        (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.generateMipmaps = generateMipmaps;
          tex.minFilter = generateMipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.needsUpdate = true;
          resolve(tex);
        },
        undefined,
        (err) => reject(new Error(`Failed to load texture ${url}: ${String(err)}`))
      );
    });
  }
}
