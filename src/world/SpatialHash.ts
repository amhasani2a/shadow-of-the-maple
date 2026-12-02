export interface CircleObstacle {
  id: string;
  x: number;
  z: number;
  radius: number;
  chunkKey: string;
}

/**
 * O(1) 2D Grid Spatial Hash for Chunked Open-World Static Collisions.
 * Prevents testing against hundreds of world props every frame.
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

  /**
   * Resolves a moving circle (x, z, radius) against all nearby static obstacles in O(1) average time.
   */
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

  /**
   * Fast ray/point collision test for projectiles (arrows) against rocks, cottages, trees.
   */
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

  public getObstacleCount(): number {
    let total = 0;
    for (const list of this.chunkIndex.values()) total += list.length;
    return total;
  }
}
