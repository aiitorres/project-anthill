import type { PheromoneParams } from '../sim/config.ts';

/**
 * `home`: rastro de vuelta al nido (y marca de territorio).
 * `food`: rastro de reclutamiento hacia la comida.
 * `alarm`: alarma volátil que dejan las hormigas atacadas o que huyen (Fase 5).
 */
export type PheromoneKind = 'home' | 'food' | 'alarm';

/**
 * Índices de los 4 vecinos de cada celda para una máscara de obstáculos
 * (Fase 7). Un vecino fuera del mapa o bloqueado apunta a la propia celda
 * (borde reflectante). Se calcula una vez por máscara y lo comparten todos
 * los campos; `obstacles` no cambia durante la partida.
 */
interface Neighbours {
  l: Int32Array;
  r: Int32Array;
  u: Int32Array;
  d: Int32Array;
  /** 1 = celda abierta, 0 = bloqueada (el resultado se multiplica: sin saltos en el bucle). */
  open: Float64Array;
}
const neighbourCache = new WeakMap<Uint8Array, Neighbours>();
const NO_MASK = new Map<number, Neighbours>();

function neighboursFor(w: number, h: number, blocked: Uint8Array | undefined): Neighbours {
  const cached = blocked ? neighbourCache.get(blocked) : NO_MASK.get(w * 100003 + h);
  if (cached) return cached;
  const n = w * h;
  const nb: Neighbours = { l: new Int32Array(n), r: new Int32Array(n), u: new Int32Array(n), d: new Int32Array(n), open: new Float64Array(n) };
  const open = (j: number) => !(blocked && blocked[j]);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      nb.l[i] = x > 0 && open(i - 1) ? i - 1 : i;
      nb.r[i] = x < w - 1 && open(i + 1) ? i + 1 : i;
      nb.u[i] = y > 0 && open(i - w) ? i - w : i;
      nb.d[i] = y < h - 1 && open(i + w) ? i + w : i;
      nb.open[i] = open(i) ? 1 : 0;
    }
  }
  if (blocked) neighbourCache.set(blocked, nb);
  else NO_MASK.set(w * 100003 + h, nb);
  return nb;
}

/**
 * Campo escalar de feromona sobre la rejilla del mundo.
 * - deposit: las hormigas añaden concentración.
 * - evaporate: decaimiento exponencial (multiplicador ambiental opcional).
 * - diffuse: mezcla con vecinos (4-conectividad), sin atravesar rocas.
 *
 * Rendimiento (Fase 7): el campo lleva la **caja envolvente** de las celdas
 * con feromona (`minX..maxX`, `minY..maxY`). Evaporar, difundir y borrar solo
 * recorren esa caja (más una celda de margen al difundir): fuera de ella
 * todo vale 0 y seguiría valiendo 0, así que el resultado es idéntico.
 */
export class PheromoneField {
  readonly width: number;
  readonly height: number;
  readonly data: Float32Array;
  readonly params: PheromoneParams;
  private scratch: Float32Array;
  /** false si el campo está vacío (todo 0): evaporar y difundir se pueden saltar. */
  private active = false;
  /** Caja envolvente (inclusiva) de las celdas ≠ 0; válida si `active`. */
  private minX = 0;
  private maxX = -1;
  private minY = 0;
  private maxY = -1;

  constructor(width: number, height: number, params: PheromoneParams) {
    this.width = width;
    this.height = height;
    this.params = params;
    this.data = new Float32Array(width * height);
    this.scratch = new Float32Array(width * height);
  }

  deposit(x: number, y: number, amount: number): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height || amount <= 0) return;
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    const i = cy * this.width + cx;
    const v = this.data[i]! + amount;
    this.data[i] = v > this.params.max ? this.params.max : v;
    if (!this.active) {
      this.active = true;
      this.minX = this.maxX = cx;
      this.minY = this.maxY = cy;
    } else {
      if (cx < this.minX) this.minX = cx;
      else if (cx > this.maxX) this.maxX = cx;
      if (cy < this.minY) this.minY = cy;
      else if (cy > this.maxY) this.maxY = cy;
    }
  }

  /** Tras copiar datos en `data` (al cargar una partida): recalcula si hay feromona y dónde. */
  refreshActive(): void {
    const { width: w, height: h, data: d } = this;
    let minX = w;
    let maxX = -1;
    let minY = h;
    let maxY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (d[y * w + x] !== 0) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          maxY = y;
        }
      }
    }
    this.setBox(minX, maxX, minY, maxY);
  }

  private setBox(minX: number, maxX: number, minY: number, maxY: number): void {
    this.active = maxX >= minX && maxY >= minY;
    this.minX = minX;
    this.maxX = maxX;
    this.minY = minY;
    this.maxY = maxY;
  }

  /** ¿Puede haber feromona en el campo? (false = todo a 0). */
  isActive(): boolean {
    return this.active;
  }

  /** Caja envolvente actual (para pruebas y depuración); null si está vacío. */
  bounds(): { minX: number; maxX: number; minY: number; maxY: number } | null {
    return this.active ? { minX: this.minX, maxX: this.maxX, minY: this.minY, maxY: this.maxY } : null;
  }

  sample(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return 0;
    return this.data[Math.floor(y) * this.width + Math.floor(x)]!;
  }

  /**
   * Evaporación de `ticks` ticks de una vez (factor compuesto), para no
   * recorrer la rejilla en cada tick. Recalcula la caja envolvente.
   */
  evaporate(multiplier = 1, ticks = 1): void {
    if (!this.active) return;
    const keep = Math.pow(Math.max(0, 1 - this.params.evaporation * multiplier), ticks);
    const { width: w, data: d } = this;
    let minX = this.width;
    let maxX = -1;
    let minY = this.height;
    let maxY = -1;
    for (let y = this.minY; y <= this.maxY; y++) {
      const row = y * w;
      let rowAny = false;
      for (let x = this.minX; x <= this.maxX; x++) {
        const i = row + x;
        const v = d[i]! * keep;
        if (v < 1e-4) d[i] = 0;
        else {
          d[i] = v;
          rowAny = true;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
        }
      }
      if (rowAny) {
        if (y < minY) minY = y;
        maxY = y;
      }
    }
    this.setBox(minX, maxX, minY, maxY);
  }

  /** @param blocked celdas (≠ 0) que no reciben ni ceden feromona (rocas, agua). */
  diffuse(blocked?: Uint8Array): void {
    const rate = this.params.diffusion;
    if (rate <= 0 || !this.active) return;
    const { width: w, height: h, data: src } = this;
    const dst = this.scratch;
    const nb = neighboursFor(w, h, blocked);
    const { l, r, u, d, open } = nb;
    const keep = 1 - rate;
    const share = 0.25 * rate;
    // La feromona solo puede extenderse una celda por difusión.
    const x0 = Math.max(0, this.minX - 1);
    const x1 = Math.min(w - 1, this.maxX + 1);
    const y0 = Math.max(0, this.minY - 1);
    const y1 = Math.min(h - 1, this.maxY + 1);
    for (let y = y0; y <= y1; y++) {
      const row = y * w;
      for (let x = x0; x <= x1; x++) {
        const i = row + x;
        // × open: 0 en celdas bloqueadas (rocas, agua), idéntico al valor en las abiertas.
        dst[i] = (src[i]! * keep + (src[l[i]!]! + src[r[i]!]! + src[u[i]!]! + src[d[i]!]!) * share) * open[i]!;
      }
    }
    for (let y = y0; y <= y1; y++) {
      const a = y * w + x0;
      src.set(dst.subarray(a, a + (x1 - x0 + 1)), a);
    }
    this.setBox(x0, x1, y0, y1);
  }

  total(): number {
    let s = 0;
    for (let i = 0; i < this.data.length; i++) s += this.data[i]!;
    return s;
  }

  clear(): void {
    this.data.fill(0);
    this.active = false;
  }

  /** Borra la feromona de las celdas marcadas (p. ej., encharcadas), dentro de la caja. */
  clearWhere(mask: Uint8Array): void {
    if (!this.active) return;
    const w = this.width;
    for (let y = this.minY; y <= this.maxY; y++) {
      for (let x = this.minX; x <= this.maxX; x++) {
        const i = y * w + x;
        if (mask[i]) this.data[i] = 0;
      }
    }
  }
}

export type PheromoneMap = Record<PheromoneKind, PheromoneField>;
