export interface CircleObstacle {
  id: string;
  x: number;
  z: number;
  radius: number;
  chunkKey: string;
}

/**
 * O(1) 2D Grid Spatial Hash for Chunked Open-World Static Collisions & Stealth Line-of-Sight Raycasts.
 */
export class SpatialHash {
  private readonly cells = new Map<string, CircleObstacle[]>();
  private readonly chunkIndex = new Map<string, CircleObstacle[]>();

  constructor(private readonly cellSize = 12) {}

  private cellKey(cx: number, cz: number): string {
    return `${cx},${cz}`;
  }

  public insert(obs: CircleObstacle): void {
    const minX = Math.floor((obs.x - obs.radius) / this.cellSize);
    const maxX = Math.floor((obs.x + obs.radius) / this.cellSize);
    const minZ = Math.floor((obs.z - obs.radius) / this.cellSize);
    const maxZ = Math.floor((obs.z + obs.radius) / this.cellSize);

    for (let cx = minX; cx <= maxX; cx++) {
      for (let cz = minZ; cz <= maxZ; cz++) {
        const key = this.cellKey(cx, cz);
        let bucket = this.cells.get(key);
        if (!bucket) {
          bucket = [];
          this.cells.set(key, bucket);
        }
        bucket.push(obs);
      }
    }

    let list = this.chunkIndex.get(obs.chunkKey);
    if (!list) {
      list = [];
      this.chunkIndex.set(obs.chunkKey, list);
    }
    list.push(obs);
  }

  public removeChunk(chunkKey: string): void {
    const list = this.chunkIndex.get(chunkKey);
    if (!list) return;
    const ids = new Set(list.map((o) => o.id));
    for (const obs of list) {
      const minX = Math.floor((obs.x - obs.radius) / this.cellSize);
      const maxX = Math.floor((obs.x + obs.radius) / this.cellSize);
      const minZ = Math.floor((obs.z - obs.radius) / this.cellSize);
      const maxZ = Math.floor((obs.z + obs.radius) / this.cellSize);
      for (let cx = minX; cx <= maxX; cx++) {
        for (let cz = minZ; cz <= maxZ; cz++) {
          const key = this.cellKey(cx, cz);
          const bucket = this.cells.get(key);
          if (!bucket) continue;
          const filtered = bucket.filter((b) => !ids.has(b.id));
          if (filtered.length === 0) this.cells.delete(key);
          else this.cells.set(key, filtered);
        }
      }
    }
    this.chunkIndex.delete(chunkKey);
  }

  public resolveCircle(x: number, z: number, radius: number): { x: number; z: number; collided: boolean } {
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    let rx = x;
    let rz = z;
    let collided = false;

    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const bucket = this.cells.get(this.cellKey(cx + ox, cz + oz));
        if (!bucket) continue;
        for (const obs of bucket) {
          const dx = rx - obs.x;
          const dz = rz - obs.z;
          const minDist = radius + obs.radius;
          const distSq = dx * dx + dz * dz;
          if (distSq < minDist * minDist) {
            const dist = Math.sqrt(distSq) || 0.001;
            const push = minDist - dist;
            rx += (dx / dist) * push;
            rz += (dz / dist) * push;
            collided = true;
          }
        }
      }
    }
    return { x: rx, z: rz, collided };
  }

  public hitsObstacle(x: number, z: number, radius = 0.25): boolean {
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const bucket = this.cells.get(this.cellKey(cx + ox, cz + oz));
        if (!bucket) continue;
        for (const obs of bucket) {
          const dx = x - obs.x;
          const dz = z - obs.z;
          const r = radius + obs.radius * 0.72;
          if (dx * dx + dz * dz < r * r) return true;
        }
      }
    }
    return false;
  }

  /**
   * True Stealth Line-of-Sight check: steps along segment (x1,z1)->(x2,z2)
   * and returns false if blocked by cottages, rocks, or thick trees!
   */
  public hasLineOfSight(x1: number, z1: number, x2: number, z2: number): boolean {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const dist = Math.hypot(dx, dz);
    if (dist < 1.5) return true;
    const steps = Math.min(20, Math.ceil(dist / 1.4));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const px = x1 + dx * t;
      const pz = z1 + dz * t;
      if (this.hitsObstacle(px, pz, 0.35)) return false;
    }
    return true;
  }

  public getObstacleCount(): number {
    let total = 0;
    for (const list of this.chunkIndex.values()) total += list.length;
    return total;
  }
}
