import type { Ant } from '../entities/Ant.ts';

/**
 * Índice espacial por cubetas para las hormigas de superficie (de todas las
 * colonias). Se reconstruye una vez por tick (ThreatSystem) y permite
 * consultas de vecindad en O(vecinos) en lugar de O(n): percepción de
 * amenazas, enfrentamientos y caza.
 */
export class SpatialIndex {
  readonly cellSize: number;
  private readonly cols: number;
  private readonly rows: number;
  private buckets: Ant[][];
  /** Cubetas con alguna hormiga desde el último `clear` (vaciar solo esas es mucho más barato). */
  private used: number[] = [];

  constructor(width: number, height: number, cellSize = 4) {
    this.cellSize = cellSize;
    this.cols = Math.ceil(width / cellSize);
    this.rows = Math.ceil(height / cellSize);
    this.buckets = Array.from({ length: this.cols * this.rows }, () => []);
  }

  clear(): void {
    for (const i of this.used) this.buckets[i]!.length = 0;
    this.used.length = 0;
  }

  insert(ant: Ant): void {
    const cx = Math.min(this.cols - 1, Math.max(0, Math.floor(ant.x / this.cellSize)));
    const cy = Math.min(this.rows - 1, Math.max(0, Math.floor(ant.y / this.cellSize)));
    const i = cy * this.cols + cx;
    const b = this.buckets[i]!;
    if (b.length === 0) this.used.push(i);
    b.push(ant);
  }

  /** Llama a `fn` con cada hormiga a distancia ≤ r de (x, y), en orden estable. */
  forEachNear(x: number, y: number, r: number, fn: (a: Ant, d2: number) => void): void {
    const cs = this.cellSize;
    const x0 = Math.max(0, Math.floor((x - r) / cs));
    const x1 = Math.min(this.cols - 1, Math.floor((x + r) / cs));
    const y0 = Math.max(0, Math.floor((y - r) / cs));
    const y1 = Math.min(this.rows - 1, Math.floor((y + r) / cs));
    const r2 = r * r;
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        for (const a of this.buckets[cy * this.cols + cx]!) {
          if (!a.alive) continue;
          const d2 = (a.x - x) ** 2 + (a.y - y) ** 2;
          if (d2 <= r2) fn(a, d2);
        }
      }
    }
  }

  /** La hormiga más cercana a (x, y) dentro de r que cumple `pred`, o null. */
  nearest(x: number, y: number, r: number, pred: (a: Ant) => boolean): Ant | null {
    let best: Ant | null = null;
    let bestD = Infinity;
    this.forEachNear(x, y, r, (a, d2) => {
      if (d2 < bestD && pred(a)) {
        bestD = d2;
        best = a;
      }
    });
    return best;
  }
}
