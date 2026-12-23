/**
 * Hormiguero subterráneo: rejilla 2D en corte vertical (x horizontal,
 * y = profundidad; la fila 0 es la superficie). Cada celda es tierra, roca o
 * excavada. Sobre la rejilla se definen las cámaras (zonas excavadas con una
 * función) y los planes de excavación.
 *
 * La navegación usa campos de distancia (BFS sobre celdas excavadas) con
 * caché: se invalidan cuando se excava una celda.
 */

export const SOIL = 0;
export const DUG = 1;
export const ROCK = 2;

export type ChamberKind = 'royal' | 'brood' | 'storage' | 'rest' | 'waste';

export const CHAMBER_KINDS: readonly ChamberKind[] = ['royal', 'brood', 'storage', 'rest', 'waste'];

export const CHAMBER_LABELS: Record<ChamberKind, string> = {
  royal: 'Cámara real',
  brood: 'Cría',
  storage: 'Almacenes',
  rest: 'Descanso',
  waste: 'Residuos',
};

/** Cámara del hormiguero: disco de celdas más el túnel que la conecta. */
export interface Chamber {
  readonly id: number;
  readonly kind: ChamberKind;
  readonly cx: number;
  readonly cy: number;
  readonly radius: number;
  /** Índices de celda del disco de la cámara. */
  readonly cells: readonly number[];
  /** Índices de celda del túnel de acceso (se excavan antes que la cámara). */
  readonly tunnel: readonly number[];
  /** true cuando todas sus celdas (túnel + disco) están excavadas. */
  complete: boolean;
}

export const UNREACHABLE = 0x7fffffff;

/** Una celda es un punto con coordenadas enteras de la rejilla. */
export interface Cell {
  x: number;
  y: number;
}

export class Underground {
  readonly width: number;
  readonly height: number;
  readonly cells: Uint8Array;
  /** Id de la cámara a la que pertenece la celda (disco), o -1. */
  readonly chamberOf: Int16Array;
  /** Id de la cámara cuyo plan incluye esta celda aún sin excavar, o -1. */
  readonly plannedFor: Int16Array;
  /** Trabajo acumulado sobre una celda de tierra planificada. */
  readonly digProgress: Float32Array;
  /** Celda de la entrada (fila 0), conectada con el nido de superficie. */
  readonly entrance: Cell;
  readonly chambers: Chamber[] = [];
  /** Se incrementa con cada celda excavada (invalida los campos). */
  version = 0;
  private nextChamberId = 1;
  /**
   * Campos BFS en caché por destino (clave numérica: celda ≥ 0, entrada -1,
   * tipo de cámara -2…). `used` implementa el LRU sin reordenar el Map en
   * cada consulta (Fase 7: esa reordenación era la mayor parte del coste).
   */
  private fieldCache = new Map<number, { version: number; field: Int32Array; used: number }>();
  private fieldClock = 0;
  private static readonly MAX_CACHED_FIELDS = 96;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    const n = width * height;
    this.cells = new Uint8Array(n);
    this.chamberOf = new Int16Array(n).fill(-1);
    this.plannedFor = new Int16Array(n).fill(-1);
    this.digProgress = new Float32Array(n);
    this.entrance = { x: Math.floor(width / 2), y: 0 };
    this.cells[this.idx(this.entrance.x, 0)] = DUG;
  }

  /** Restaura cámaras y contadores al cargar una partida (las rejillas se copian aparte). */
  restoreMeta(chambers: readonly Chamber[], version: number, nextChamberId: number): void {
    this.chambers.length = 0;
    for (const ch of chambers) this.chambers.push({ ...ch, cells: [...ch.cells], tunnel: [...ch.tunnel] });
    this.version = version;
    this.nextChamberId = nextChamberId;
    this.fieldCache.clear();
  }

  /** Para guardar la partida. */
  nextChamberIdValue(): number {
    return this.nextChamberId;
  }

  // ── Celdas ────────────────────────────────────────────────────

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  idx(cx: number, cy: number): number {
    return cy * this.width + cx;
  }

  /** Índice de la celda que contiene el punto continuo (x, y). */
  cellIndex(x: number, y: number): number {
    return this.idx(Math.floor(x), Math.floor(y));
  }

  cellOf(i: number): Cell {
    return { x: i % this.width, y: Math.floor(i / this.width) };
  }

  isDug(cx: number, cy: number): boolean {
    return this.inBounds(cx, cy) && this.cells[this.idx(cx, cy)] === DUG;
  }

  /** Interfaz de terreno compartida con World (locomoción). */
  isBlocked(x: number, y: number): boolean {
    return !this.inBounds(x, y) || this.cells[this.cellIndex(x, y)] !== DUG;
  }

  setRock(cx: number, cy: number): void {
    if (this.inBounds(cx, cy) && this.cells[this.idx(cx, cy)] === SOIL) this.cells[this.idx(cx, cy)] = ROCK;
  }

  /** Excava una celda de tierra. Devuelve true si cambió. */
  dig(i: number): boolean {
    if (this.cells[i] !== SOIL) return false;
    this.cells[i] = DUG;
    this.digProgress[i] = 0;
    this.version++;
    const planId = this.plannedFor[i]!;
    this.plannedFor[i] = -1;
    if (planId >= 0) this.refreshCompletion(planId);
    return true;
  }

  dugCount(): number {
    let n = 0;
    for (let i = 0; i < this.cells.length; i++) if (this.cells[i] === DUG) n++;
    return n;
  }

  // ── Cámaras y planes ──────────────────────────────────────────

  /**
   * Registra una cámara planificada. Las celdas de tierra del túnel y del
   * disco quedan marcadas para excavar. No comprueba solapes: eso lo hace el
   * planificador (`nestPlanner.ts`).
   */
  addChamber(kind: ChamberKind, cx: number, cy: number, radius: number, cells: number[], tunnel: number[]): Chamber {
    const ch: Chamber = { id: this.nextChamberId++, kind, cx, cy, radius, cells, tunnel, complete: false };
    this.chambers.push(ch);
    for (const i of cells) this.chamberOf[i] = ch.id;
    for (const i of [...tunnel, ...cells]) if (this.cells[i] === SOIL) this.plannedFor[i] = ch.id;
    this.refreshCompletion(ch.id);
    return ch;
  }

  /** Excava al instante todas las celdas de una cámara (nido inicial). */
  digInstantly(ch: Chamber): void {
    for (const i of [...ch.tunnel, ...ch.cells]) this.dig(i);
  }

  findChamber(id: number): Chamber | undefined {
    return this.chambers.find((c) => c.id === id);
  }

  /** Cámara (completa o no) que contiene el punto, o undefined. */
  chamberAt(x: number, y: number): Chamber | undefined {
    if (!this.inBounds(x, y)) return undefined;
    const id = this.chamberOf[this.cellIndex(x, y)]!;
    return id >= 0 ? this.findChamber(id) : undefined;
  }

  completeChambers(kind: ChamberKind): Chamber[] {
    return this.chambers.filter((c) => c.complete && c.kind === kind);
  }

  activePlans(): Chamber[] {
    return this.chambers.filter((c) => !c.complete);
  }

  /** Celdas planificadas aún sin excavar. */
  remainingDigCells(): number {
    let n = 0;
    for (let i = 0; i < this.plannedFor.length; i++) if (this.plannedFor[i]! >= 0) n++;
    return n;
  }

  /** Celdas del disco de las cámaras completas de un tipo. */
  chamberCellCount(kind: ChamberKind): number {
    let n = 0;
    for (const c of this.completeChambers(kind)) n += c.cells.length;
    return n;
  }

  /**
   * Frente de excavación: celdas planificadas adyacentes (4-vecindad) a una
   * celda excavada, es decir, las que se pueden excavar ya.
   */
  digFrontier(): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.plannedFor.length; i++) {
      if (this.plannedFor[i]! < 0) continue;
      const { x, y } = this.cellOf(i);
      if (this.isDug(x - 1, y) || this.isDug(x + 1, y) || this.isDug(x, y - 1) || this.isDug(x, y + 1)) out.push(i);
    }
    return out;
  }

  private refreshCompletion(chamberId: number): void {
    const ch = this.findChamber(chamberId);
    if (!ch || ch.complete) return;
    for (const i of ch.tunnel) if (this.cells[i] !== DUG) return;
    for (const i of ch.cells) if (this.cells[i] !== DUG) return;
    ch.complete = true;
  }

  // ── Campos de distancia ───────────────────────────────────────

  /** Campo de distancia (en pasos) hasta la entrada. */
  entranceField(): Int32Array {
    return this.field(-1, () => [this.idx(this.entrance.x, this.entrance.y)]);
  }

  /** Campo hasta cualquier celda de las cámaras completas de un tipo. */
  chamberField(kind: ChamberKind): Int32Array {
    return this.field(-2 - CHAMBER_KINDS.indexOf(kind), () => {
      const src: number[] = [];
      for (const c of this.completeChambers(kind)) src.push(...c.cells);
      return src;
    });
  }

  /** Campo hasta una celda concreta (si es tierra, hasta sus vecinas excavadas). */
  cellField(i: number): Int32Array {
    return this.field(i, () => {
      if (this.cells[i] === DUG) return [i];
      const { x, y } = this.cellOf(i);
      const src: number[] = [];
      for (const [dx, dy] of N4) if (this.isDug(x + dx, y + dy)) src.push(this.idx(x + dx, y + dy));
      return src;
    });
  }

  private field(key: number, sources: () => number[]): Int32Array {
    const hit = this.fieldCache.get(key);
    if (hit && hit.version === this.version) {
      hit.used = ++this.fieldClock;
      return hit.field;
    }
    const field = this.bfs(sources());
    if (hit) {
      hit.version = this.version;
      hit.field = field;
      hit.used = ++this.fieldClock;
      return field;
    }
    if (this.fieldCache.size >= Underground.MAX_CACHED_FIELDS) {
      // Expulsa el menos usado recientemente.
      let oldKey = 0;
      let oldUse = Infinity;
      for (const [k, v] of this.fieldCache) {
        if (v.used < oldUse) {
          oldUse = v.used;
          oldKey = k;
        }
      }
      this.fieldCache.delete(oldKey);
    }
    this.fieldCache.set(key, { version: this.version, field, used: ++this.fieldClock });
    return field;
  }

  /** BFS en 4-vecindad sobre celdas excavadas. */
  private bfs(sources: number[]): Int32Array {
    const dist = new Int32Array(this.cells.length).fill(UNREACHABLE);
    const queue = new Int32Array(this.cells.length);
    let head = 0;
    let tail = 0;
    for (const s of sources) {
      if (this.cells[s] !== DUG || dist[s] === 0) continue;
      dist[s] = 0;
      queue[tail++] = s;
    }
    const w = this.width;
    while (head < tail) {
      const i = queue[head++]!;
      const x = i % w;
      const d = dist[i]! + 1;
      const tryCell = (j: number) => {
        if (this.cells[j] === DUG && dist[j]! > d) {
          dist[j] = d;
          queue[tail++] = j;
        }
      };
      if (x > 0) tryCell(i - 1);
      if (x < w - 1) tryCell(i + 1);
      if (i >= w) tryCell(i - w);
      if (i + w < this.cells.length) tryCell(i + w);
    }
    return dist;
  }
}

export const N4: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
