import type { PheromoneParams } from '../sim/config.ts';

export type PheromoneKind = 'home' | 'food';

/**
 * Campo escalar de feromona sobre la rejilla del mundo.
 * - deposit: las hormigas añaden concentración.
 * - evaporate: decaimiento exponencial (multiplicador ambiental opcional,
 *   para que en fases posteriores clima/temperatura lo modulen).
 * - diffuse: mezcla con vecinos (4-conectividad), sin atravesar rocas.
 */
export class PheromoneField {
  readonly width: number;
  readonly height: number;
  readonly data: Float32Array;
  readonly params: PheromoneParams;
  private scratch: Float32Array;

  constructor(width: number, height: number, params: PheromoneParams) {
    this.width = width;
    this.height = height;
    this.params = params;
    this.data = new Float32Array(width * height);
    this.scratch = new Float32Array(width * height);
  }

  deposit(x: number, y: number, amount: number): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height || amount <= 0) return;
    const i = Math.floor(y) * this.width + Math.floor(x);
    const v = this.data[i]! + amount;
    this.data[i] = v > this.params.max ? this.params.max : v;
  }

  sample(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return 0;
    return this.data[Math.floor(y) * this.width + Math.floor(x)]!;
  }

  evaporate(multiplier = 1): void {
    const keep = Math.max(0, 1 - this.params.evaporation * multiplier);
    const d = this.data;
    for (let i = 0; i < d.length; i++) {
      const v = d[i]! * keep;
      d[i] = v < 1e-4 ? 0 : v;
    }
  }

  /** @param blocked celdas (≠ 0) que no reciben ni ceden feromona (rocas, agua). */
  diffuse(blocked?: Uint8Array): void {
    const rate = this.params.diffusion;
    if (rate <= 0) return;
    const { width: w, height: h, data: src } = this;
    const dst = this.scratch;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const v = src[i]!;
        if (blocked && blocked[i]) {
          dst[i] = 0;
          continue;
        }
        // Vecino fuera de límites o bloqueado: se usa el propio valor
        // (borde reflectante; conserva la masa).
        const l = x > 0 && !(blocked && blocked[i - 1]) ? src[i - 1]! : v;
        const r = x < w - 1 && !(blocked && blocked[i + 1]) ? src[i + 1]! : v;
        const u = y > 0 && !(blocked && blocked[i - w]) ? src[i - w]! : v;
        const dn = y < h - 1 && !(blocked && blocked[i + w]) ? src[i + w]! : v;
        dst[i] = v * (1 - rate) + (l + r + u + dn) * 0.25 * rate;
      }
    }
    src.set(dst);
  }

  total(): number {
    let s = 0;
    for (let i = 0; i < this.data.length; i++) s += this.data[i]!;
    return s;
  }

  clear(): void {
    this.data.fill(0);
  }

  /** Borra la feromona de las celdas marcadas (p. ej., encharcadas). */
  clearWhere(mask: Uint8Array): void {
    for (let i = 0; i < this.data.length; i++) if (mask[i]) this.data[i] = 0;
  }
}

export type PheromoneMap = Record<PheromoneKind, PheromoneField>;
