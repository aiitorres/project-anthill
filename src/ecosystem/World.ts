import { dist2 } from '../core/math.ts';

export interface Nest {
  x: number;
  y: number;
  radius: number;
}

/** Valores de `obstacles`. */
export const ROCK_CELL = 1;
export const POND_CELL = 2;

/**
 * Planta: produce alimento (semillas, frutos) a su alrededor según la
 * estación, la humedad y la luz. Es la fuente renovable de comida.
 */
export interface Plant {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  /** Junto a un estanque: produce más (agua garantizada). */
  readonly nearWater: boolean;
  /** Producción acumulada aún no depositada (fracción de unidad). */
  pending: number;
  /** Alimento total producido. */
  produced: number;
}

/**
 * Superficie del mundo: rejilla de celdas con obstáculos (roca, estanque),
 * zonas bajas que se encharcan con la lluvia, plantas y alimento.
 * Las entidades se mueven en coordenadas continuas; la celda de (x, y) es
 * (floor(x), floor(y)).
 */
export class World {
  readonly width: number;
  readonly height: number;
  /** 0 = libre, 1 = roca, 2 = estanque (agua permanente). Intransitables. */
  readonly obstacles: Uint8Array;
  /** Unidades de alimento por celda. */
  readonly food: Float32Array;
  /** Profundidad de las zonas bajas 0..1 (0 = no se encharca). */
  readonly depth: Float32Array;
  /** 1 = encharcada ahora mismo (intransitable mientras dure). */
  readonly flooded: Uint8Array;
  readonly plants: Plant[] = [];
  readonly nest: Nest;
  private foodTotal = 0;
  private floodedCount = 0;

  constructor(width: number, height: number, nest: Nest) {
    this.width = width;
    this.height = height;
    this.obstacles = new Uint8Array(width * height);
    this.food = new Float32Array(width * height);
    this.depth = new Float32Array(width * height);
    this.flooded = new Uint8Array(width * height);
    this.nest = nest;
  }

  /**
   * Recalcula los totales en caché tras cargar las rejillas de una partida.
   * `foodTotal` se puede dar tal cual se guardó: el acumulador arrastra su
   * propio redondeo y recalcularlo cambiaría la partida en la novena cifra.
   */
  recount(foodTotal?: number): void {
    let food = 0;
    let flooded = 0;
    for (let i = 0; i < this.food.length; i++) {
      food += this.food[i]!;
      if (this.flooded[i]) flooded++;
    }
    this.foodTotal = foodTotal ?? food;
    this.floodedCount = flooded;
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  /** Índice de celda; asume coordenadas dentro de los límites. */
  index(x: number, y: number): number {
    return Math.floor(y) * this.width + Math.floor(x);
  }

  /** Intransitable: fuera del mapa, roca, estanque o charco. */
  isBlocked(x: number, y: number): boolean {
    if (!this.inBounds(x, y)) return true;
    const i = this.index(x, y);
    return this.obstacles[i] !== 0 || this.flooded[i] === 1;
  }

  /** Celda con agua (estanque o charco). */
  isWet(x: number, y: number): boolean {
    if (!this.inBounds(x, y)) return false;
    const i = this.index(x, y);
    return this.obstacles[i] === POND_CELL || this.flooded[i] === 1;
  }

  /** Intransitable salvo el agua: lo que usa una hormiga atrapada en un charco para salir. */
  isSolid(x: number, y: number): boolean {
    return !this.inBounds(x, y) || this.obstacles[this.index(x, y)] === ROCK_CELL;
  }

  setObstacle(cx: number, cy: number, kind: number = ROCK_CELL): void {
    if (!this.inBounds(cx, cy)) return;
    const i = this.index(cx, cy);
    this.foodTotal -= this.food[i]!;
    this.food[i] = 0;
    this.obstacles[i] = kind;
    this.depth[i] = 0;
  }

  /**
   * Inunda las zonas bajas según el nivel de los charcos: una celda se
   * encharca si su profundidad supera 1 − nivel (las más hondas, primero).
   * El alimento de una celda encharcada se conserva (queda bajo el agua).
   * @returns true si cambió alguna celda.
   */
  updateFlooding(level: number): boolean {
    const threshold = 1 - level;
    let changed = false;
    let count = 0;
    for (let i = 0; i < this.depth.length; i++) {
      const d = this.depth[i]!;
      const f = d > 0 && d > threshold ? 1 : 0;
      if (this.flooded[i] !== f) {
        this.flooded[i] = f;
        changed = true;
      }
      count += f;
    }
    this.floodedCount = count;
    return changed;
  }

  floodedCells(): number {
    return this.floodedCount;
  }

  foodAt(x: number, y: number): number {
    return this.inBounds(x, y) ? this.food[this.index(x, y)]! : 0;
  }

  /**
   * Añade alimento a una celda sin roca ni estanque (una celda encharcada sí
   * lo admite: queda bajo el agua). Devuelve lo realmente añadido.
   */
  addFood(cx: number, cy: number, amount: number): number {
    if (!this.inBounds(cx, cy) || this.obstacles[this.index(cx, cy)] !== 0 || amount <= 0) return 0;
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

  /** Alimento en las celdas dentro de `radius` de (x, y). */
  foodAround(x: number, y: number, radius: number): number {
    let total = 0;
    for (let yy = Math.floor(y - radius); yy <= Math.ceil(y + radius); yy++) {
      for (let xx = Math.floor(x - radius); xx <= Math.ceil(x + radius); xx++) {
        if (!this.inBounds(xx, yy)) continue;
        if ((xx + 0.5 - x) ** 2 + (yy + 0.5 - y) ** 2 > radius * radius) continue;
        total += this.food[yy * this.width + xx]!;
      }
    }
    return total;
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
