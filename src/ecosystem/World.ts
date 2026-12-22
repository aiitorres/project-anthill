import { dist2 } from '../core/math.ts';

export interface Nest {
  x: number;
  y: number;
  radius: number;
}

/**
 * Superficie del mundo: rejilla de celdas con obstáculos y alimento.
 * Las entidades se mueven en coordenadas continuas; la celda de (x, y) es
 * (floor(x), floor(y)).
 */
export class World {
  readonly width: number;
  readonly height: number;
  /** 1 = roca / intransitable. */
  readonly obstacles: Uint8Array;
  /** Unidades de alimento por celda. */
  readonly food: Float32Array;
  readonly nest: Nest;
  private foodTotal = 0;

  constructor(width: number, height: number, nest: Nest) {
    this.width = width;
    this.height = height;
    this.obstacles = new Uint8Array(width * height);
    this.food = new Float32Array(width * height);
    this.nest = nest;
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  /** Índice de celda; asume coordenadas dentro de los límites. */
  index(x: number, y: number): number {
    return Math.floor(y) * this.width + Math.floor(x);
  }

  isBlocked(x: number, y: number): boolean {
    return !this.inBounds(x, y) || this.obstacles[this.index(x, y)] === 1;
  }

  setObstacle(cx: number, cy: number): void {
    if (!this.inBounds(cx, cy)) return;
    const i = this.index(cx, cy);
    this.foodTotal -= this.food[i]!;
    this.food[i] = 0;
    this.obstacles[i] = 1;
  }

  foodAt(x: number, y: number): number {
    return this.inBounds(x, y) ? this.food[this.index(x, y)]! : 0;
  }

  /** Añade alimento a una celda libre. Devuelve lo realmente añadido. */
  addFood(cx: number, cy: number, amount: number): number {
    if (this.isBlocked(cx, cy) || amount <= 0) return 0;
    this.food[this.index(cx, cy)]! += amount;
    this.foodTotal += amount;
    return amount;
  }

  /** Retira hasta `amount` unidades de la celda. Devuelve lo retirado. */
  takeFood(x: number, y: number, amount: number): number {
    if (!this.inBounds(x, y)) return 0;
    const i = this.index(x, y);
    const taken = Math.min(this.food[i]!, amount);
    if (taken <= 0) return 0;
    this.food[i]! -= taken;
    if (this.food[i]! < 1e-6) this.food[i] = 0;
    this.foodTotal -= taken;
    return taken;
  }

  totalFood(): number {
    return this.foodTotal;
  }

  isInNest(x: number, y: number): boolean {
    return dist2(x, y, this.nest.x, this.nest.y) <= this.nest.radius * this.nest.radius;
  }

  /** Celda más cercana con alimento dentro de `radius` (o null). */
  findNearestFood(x: number, y: number, radius: number): { x: number; y: number } | null {
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    let best: { x: number; y: number } | null = null;
    let bestD = Infinity;
    for (let dy = -radius; dy <= radius; dy++) {
      const yy = cy + dy;
      if (yy < 0 || yy >= this.height) continue;
      for (let dx = -radius; dx <= radius; dx++) {
        const xx = cx + dx;
        if (xx < 0 || xx >= this.width) continue;
        if (this.food[yy * this.width + xx]! <= 0) continue;
        const d = dx * dx + dy * dy;
        if (d < bestD && d <= radius * radius) {
          bestD = d;
          best = { x: xx + 0.5, y: yy + 0.5 };
        }
      }
    }
    return best;
  }
}
