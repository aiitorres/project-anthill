import type { Rng } from '../core/rng.ts';
import type { SimConfig } from '../sim/config.ts';
import { DUG, N4, ROCK, SOIL, Underground, type Chamber, type ChamberKind } from './Underground.ts';

/**
 * Planificación del hormiguero: dónde va cada cámara, por dónde pasa su
 * túnel, qué capacidad tiene y cuándo hace falta una nueva. Funciones puras
 * sobre la rejilla (más el RNG) para poder probarlas aisladas.
 */

/** Franja de profundidad preferida (fracción de la altura) por tipo de cámara. */
const DEPTH_BANDS: Record<ChamberKind, [number, number]> = {
  royal: [0.55, 0.85],
  brood: [0.35, 0.75],
  storage: [0.2, 0.55],
  rest: [0.2, 0.6],
  waste: [0.1, 0.32],
};

const SITE_ATTEMPTS = 50;
const MAX_TUNNEL = 45;
const BORDER = 2;

export interface ChamberSite {
  cx: number;
  cy: number;
  cells: number[];
  tunnel: number[];
}

/** Celdas de un disco de radio r centrado en (cx, cy). */
export function discCells(ug: Underground, cx: number, cy: number, r: number): number[] {
  const out: number[] = [];
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      if (!ug.inBounds(x, y)) continue;
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (dx * dx + dy * dy <= r * r) out.push(ug.idx(x, y));
    }
  }
  return out;
}

/** Celda libre para una cámara nueva: tierra sin planificar ni excavar. */
function isFreeSoil(ug: Underground, i: number): boolean {
  return ug.cells[i] === SOIL && ug.plannedFor[i] === -1 && ug.chamberOf[i] === -1;
}

/**
 * El disco cabe: todas sus celdas son tierra libre, dentro del margen, y su
 * anillo exterior no toca nada excavado ni planificado (las cámaras no se
 * fusionan entre sí).
 */
function discFits(ug: Underground, cx: number, cy: number, r: number): boolean {
  if (cx - r < BORDER || cy - r < BORDER + 1 || cx + r > ug.width - BORDER || cy + r > ug.height - BORDER) return false;
  for (const i of discCells(ug, cx, cy, r)) if (!isFreeSoil(ug, i)) return false;
  for (const i of discCells(ug, cx, cy, r + 1.5)) {
    if (ug.cells[i] === DUG || ug.plannedFor[i] !== -1 || ug.chamberOf[i] !== -1) return false;
  }
  return true;
}

/**
 * Túnel más corto (BFS por tierra libre, sin atravesar roca ni otras
 * cámaras) desde el disco hasta cualquier celda excavada. Devuelve las celdas
 * de tierra del túnel, o null si no hay camino de longitud razonable.
 */
export function planTunnel(ug: Underground, disc: readonly number[]): number[] | null {
  const inDisc = new Set(disc);
  const prev = new Map<number, number>();
  const depth = new Map<number, number>();
  const queue: number[] = [];
  for (const i of disc) {
    depth.set(i, 0);
    queue.push(i);
  }
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head]!;
    const d = depth.get(i)!;
    const { x, y } = ug.cellOf(i);
    for (const [dx, dy] of N4) {
      const nx = x + dx;
      const ny = y + dy;
      if (!ug.inBounds(nx, ny)) continue;
      const j = ug.idx(nx, ny);
      if (depth.has(j)) continue;
      if (ug.cells[j] === DUG) {
        // Conectado: reconstruye el túnel hacia atrás, sin las celdas del disco.
        const tunnel: number[] = [];
        for (let k: number | undefined = i; k !== undefined && !inDisc.has(k); k = prev.get(k)) tunnel.push(k);
        return tunnel.reverse();
      }
      if (d >= MAX_TUNNEL || !isFreeSoil(ug, j)) continue;
      depth.set(j, d + 1);
      prev.set(j, i);
      queue.push(j);
    }
  }
  return null;
}

/** Busca un sitio para una cámara: el candidato válido con el túnel más corto. */
export function chooseSite(ug: Underground, kind: ChamberKind, radius: number, rng: Rng): ChamberSite | null {
  const [lo, hi] = DEPTH_BANDS[kind];
  let best: ChamberSite | null = null;
  for (let a = 0; a < SITE_ATTEMPTS; a++) {
    const cx = Math.round(rng.range(BORDER + radius, ug.width - BORDER - radius)) + 0.5;
    const cy = Math.round(rng.range(ug.height * lo, ug.height * hi)) + 0.5;
    if (!discFits(ug, cx, cy, radius)) continue;
    const cells = discCells(ug, cx, cy, radius);
    const tunnel = planTunnel(ug, cells);
    if (!tunnel) continue;
    if (!best || tunnel.length < best.tunnel.length) best = { cx, cy, cells, tunnel };
  }
  return best;
}

/** Planifica una cámara nueva (o null si no hay sitio). */
export function planChamber(ug: Underground, kind: ChamberKind, radius: number, rng: Rng): Chamber | null {
  const site = chooseSite(ug, kind, radius, rng);
  return site ? ug.addChamber(kind, site.cx, site.cy, radius, site.cells, site.tunnel) : null;
}

/** Planifica una cámara en una posición fija (nido inicial). */
function planAt(ug: Underground, kind: ChamberKind, cx: number, cy: number, radius: number): Chamber {
  const cells = discCells(ug, cx, cy, radius);
  const tunnel = planTunnel(ug, cells);
  if (!tunnel) throw new Error(`Nido inicial: no se pudo conectar la cámara ${kind}`);
  return ug.addChamber(kind, cx, cy, radius, cells, tunnel);
}

/** Manchas de roca: obstáculos que la excavación debe rodear. */
function placeRocks(ug: Underground, count: number, rng: Rng): void {
  for (let n = 0; n < count; n++) {
    for (let attempt = 0; attempt < 30; attempt++) {
      const cx = rng.range(4, ug.width - 4);
      const cy = rng.range(6, ug.height - 3);
      const r = rng.range(1.5, 3.5);
      const blob = discCells(ug, cx, cy, r + 2);
      if (blob.some((i) => ug.cells[i] !== SOIL || ug.plannedFor[i] !== -1)) continue;
      for (const i of discCells(ug, cx, cy, r)) {
        const { x, y } = ug.cellOf(i);
        ug.setRock(x, y);
      }
      break;
    }
  }
}

/**
 * Hormiguero inicial: pozo de entrada, cámara real, una de cría y un
 * almacén ya excavados. Las cámaras de descanso y de residuos quedan
 * planificadas: las obreras deben excavarlas.
 */
export function buildInitialNest(cfg: SimConfig, rng: Rng): Underground {
  const ug = new Underground(cfg.undergroundWidth, cfg.undergroundHeight);
  const r = cfg.chamberRadius;
  const midX = Math.floor(ug.width / 2) + 0.5;
  const H = ug.height;
  for (const [kind, cx, cy] of [
    ['storage', midX - 9, Math.round(H * 0.3) + 0.5],
    ['brood', midX + 8, Math.round(H * 0.45) + 0.5],
    ['royal', midX - 1, Math.round(H * 0.62) + 0.5],
  ] as [ChamberKind, number, number][]) {
    ug.digInstantly(planAt(ug, kind, cx, cy, r));
  }
  placeRocks(ug, cfg.undergroundRocks, rng);
  planChamber(ug, 'waste', r, rng);
  planChamber(ug, 'rest', r, rng);
  return ug;
}

// ── Capacidades y necesidades ─────────────────────────────────

export function perCell(kind: ChamberKind, cfg: SimConfig): number {
  switch (kind) {
    case 'storage':
      return cfg.storagePerCell;
    case 'brood':
      return cfg.broodPerCell;
    case 'rest':
      return cfg.restPerCell;
    case 'waste':
      return cfg.wastePerCell;
    case 'royal':
      return 0;
  }
}

/** Capacidad total de las cámaras completas de un tipo. */
export function chamberCapacity(ug: Underground, kind: ChamberKind, cfg: SimConfig): number {
  return ug.chamberCellCount(kind) * perCell(kind, cfg);
}

/** Ocupación actual del hormiguero (la calcula NestSystem). */
export interface NestUsage {
  food: number;
  brood: number;
  adults: number;
  wasteCorpses: number;
}

/** Umbral de ocupación a partir del cual se planifica otra cámara del tipo. */
export const EXPAND_AT = 0.75;

/**
 * Tipos de cámara que hace falta excavar, por prioridad. No repite un tipo
 * que ya tenga un plan en curso.
 * - Almacenes: solo si están casi llenos Y su capacidad no cubre todavía
 *   `storagePerAdult` por adulto (si no, la colonia excavaría almacenes sin
 *   fin mientras sobre comida).
 * - Descanso: dimensionadas para un tercio de la población (no todas
 *   descansan a la vez).
 */
export function chambersNeeded(ug: Underground, usage: NestUsage, cfg: SimConfig): ChamberKind[] {
  const planned = new Set(ug.activePlans().map((c) => c.kind));
  const out: ChamberKind[] = [];
  const check = (kind: ChamberKind, used: number, capacityFactor = 1) => {
    if (planned.has(kind)) return;
    const cap = chamberCapacity(ug, kind, cfg) * capacityFactor;
    if (cap <= 0 || used / cap >= EXPAND_AT) out.push(kind);
  };
  check('waste', usage.wasteCorpses);
  check('brood', usage.brood);
  if (chamberCapacity(ug, 'storage', cfg) < usage.adults * cfg.storagePerAdult) check('storage', usage.food);
  check('rest', usage.adults / 3);
  return out;
}

/** Comprueba que no haya celdas de roca planificadas (invariante del planificador). */
export function plansAvoidRock(ug: Underground): boolean {
  for (let i = 0; i < ug.plannedFor.length; i++) if (ug.plannedFor[i]! >= 0 && ug.cells[i] === ROCK) return false;
  return true;
}
