import { angleDelta, angleTo, TAU } from '../core/math.ts';
import type { Ant } from '../entities/Ant.ts';
import { DUG, UNREACHABLE, type Chamber, type ChamberKind } from '../ecosystem/Underground.ts';
import type { SimState } from '../sim/SimState.ts';
import { moveForward, steerByField, steerToward, wander } from './steering.ts';

/**
 * Navegación entre capas: superficie ⇄ entrada ⇄ hormiguero subterráneo.
 *
 * - En superficie se llega al nido con `navigateHome` (integración de camino).
 * - Al pisar el nido de superficie, la hormiga entra por la entrada (fila 0
 *   del subsuelo).
 * - Bajo tierra sigue campos de distancia (BFS sobre celdas excavadas) hacia
 *   una cámara o una celda; para salir, el campo de la entrada.
 */

export type Dest =
  /** Salir a la superficie (llega en cuanto emerge). */
  | { to: 'surface' }
  /** Un punto de la superficie. */
  | { to: 'surfacePoint'; x: number; y: number }
  /** Cualquier celda de una cámara completa del tipo. */
  | { to: 'chamber'; kind: ChamberKind }
  /** Una celda del subsuelo (si es tierra, una vecina excavada). Con x/y, se acerca al punto exacto. */
  | { to: 'cell'; cell: number; x?: number; y?: number };

export type TravelResult = 'moving' | 'arrived' | 'unreachable';

const POINT_REACH = 0.45;

/** Desviación máxima (rad) entre rumbo y nido para fiarse del rastro de nido. */
const TRAIL_TRUST_ANGLE = 1.2;

/**
 * Navegación al nido en superficie. La integración de camino (vector al
 * nido) es la guía principal, como en hormigas reales; el rastro de NIDO solo
 * se sigue si apunta aproximadamente hacia el nido, porque su concentración
 * refleja tráfico acumulado y no distancia. Con hambre crítica se ignora.
 */
export function navigateHome(ant: Ant, s: SimState, speed: number): void {
  const { nest } = s.world;
  const toNest = angleDelta(ant.heading, angleTo(ant.x, ant.y, nest.x, nest.y));
  const trustTrail = ant.hunger < 0.9 && Math.abs(toNest) < TRAIL_TRUST_ANGLE;
  const onTrail = trustTrail && steerByField(ant, s.pheromones.home);
  const d2 = (ant.x - nest.x) ** 2 + (ant.y - nest.y) ** 2;
  const near = d2 < (nest.radius * 3) ** 2;
  const goalWeight = near ? 0.6 : ant.detourTicks > 0 ? 0.04 : onTrail ? 0.12 : 0.25;
  steerToward(ant, nest.x, nest.y, goalWeight);
  wander(ant, s.rng, 0.12);
  moveForward(ant, s.world, speed, s.rng);
}

/** ¿Está la hormiga dentro del nido (bajo tierra o en el nido de superficie)? */
export function inNest(ant: Ant, s: SimState): boolean {
  return ant.layer === 'underground' || s.world.isInNest(ant.x, ant.y);
}

/** Entra al subsuelo por la entrada. */
export function enterNest(ant: Ant, s: SimState): void {
  const e = s.underground.entrance;
  ant.layer = 'underground';
  ant.x = e.x + 0.5;
  ant.y = e.y + 0.5;
  ant.heading = Math.PI / 2;
  ant.detourTicks = 0;
}

/** Sale a la superficie, en el nido. */
export function emerge(ant: Ant, s: SimState): void {
  const { nest } = s.world;
  const a = s.rng.range(0, TAU);
  const r = s.rng.range(0, nest.radius * 0.4);
  ant.layer = 'surface';
  ant.x = nest.x + Math.cos(a) * r;
  ant.y = nest.y + Math.sin(a) * r;
  ant.heading = a;
  ant.trailBudget = 1;
  ant.detourTicks = 0;
}

/**
 * Avanza un paso por el campo de distancia `field`, hacia una celda vecina
 * (4-vecindad) más cercana al destino. La unión de dos celdas vecinas es un
 * rectángulo, así que el segmento hacia el centro de la vecina nunca pisa
 * tierra.
 */
export function followField(ant: Ant, s: SimState, field: Int32Array, speed: number): TravelResult {
  const ug = s.underground;
  let c = ug.cellIndex(ant.x, ant.y);
  if (!ug.inBounds(ant.x, ant.y) || ug.cells[c] !== DUG) {
    // Fuera de lo excavado (no debería ocurrir): vuelve a la entrada.
    enterNest(ant, s);
    c = ug.cellIndex(ant.x, ant.y);
  }
  const d = field[c]!;
  if (d === UNREACHABLE) return 'unreachable';
  if (d === 0) return 'arrived';

  const w = ug.width;
  const x = c % w;
  // El orden de exploración alterna por hormiga para no formar filas idénticas.
  const order = ant.id % 2 === 0 ? [1, -1, w, -w] : [-w, w, -1, 1];
  let best = -1;
  for (const off of order) {
    const n = c + off;
    if (n < 0 || n >= field.length) continue;
    if ((off === 1 && x === w - 1) || (off === -1 && x === 0)) continue;
    if (field[n]! < d && (best < 0 || field[n]! < field[best]!)) best = n;
  }
  if (best < 0) return 'unreachable';
  const tx = (best % w) + 0.5;
  const ty = Math.floor(best / w) + 0.5;
  stepToward(ant, tx, ty, speed);
  return 'moving';
}

/** Mueve en línea recta hacia (tx, ty) sin pasarse. */
function stepToward(ant: Ant, tx: number, ty: number, speed: number): void {
  const dx = tx - ant.x;
  const dy = ty - ant.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) return;
  ant.heading = Math.atan2(dy, dx);
  const step = Math.min(speed * ant.speedMul, dist);
  ant.x += (dx / dist) * step;
  ant.y += (dy / dist) * step;
}

/** Viaja hacia un destino, cambiando de capa cuando hace falta. */
export function travel(ant: Ant, s: SimState, dest: Dest, speed: number): TravelResult {
  const ug = s.underground;
  if (dest.to === 'surface' || dest.to === 'surfacePoint') {
    if (ant.layer === 'underground') {
      const r = followField(ant, s, ug.entranceField(), speed);
      if (r === 'arrived') {
        emerge(ant, s);
        return dest.to === 'surface' ? 'arrived' : 'moving';
      }
      return r;
    }
    if (dest.to === 'surface') return 'arrived';
    if ((ant.x - dest.x) ** 2 + (ant.y - dest.y) ** 2 <= POINT_REACH * POINT_REACH * 4) return 'arrived';
    steerToward(ant, dest.x, dest.y, ant.detourTicks > 0 ? 0.1 : 0.6);
    wander(ant, s.rng, 0.05);
    moveForward(ant, s.world, speed, s.rng);
    return 'moving';
  }

  // Destino subterráneo.
  if (ant.layer === 'surface') {
    if (s.world.isInNest(ant.x, ant.y)) enterNest(ant, s);
    else navigateHome(ant, s, speed);
    return 'moving';
  }
  const field = dest.to === 'chamber' ? ug.chamberField(dest.kind) : ug.cellField(dest.cell);
  const r = followField(ant, s, field, speed);
  if (r !== 'arrived' || dest.to !== 'cell' || dest.x === undefined || dest.y === undefined) return r;
  // Último tramo hasta el punto exacto, dentro de la misma celda.
  const sameCell = ug.cellIndex(dest.x, dest.y) === ug.cellIndex(ant.x, ant.y);
  if (!sameCell || (ant.x - dest.x) ** 2 + (ant.y - dest.y) ** 2 <= POINT_REACH * POINT_REACH) return 'arrived';
  stepToward(ant, dest.x, dest.y, speed);
  return 'moving';
}

/** Cámara completa del tipo que contiene a la hormiga, si está en una. */
export function chamberHere(ant: Ant, s: SimState, kind?: ChamberKind): Chamber | undefined {
  if (ant.layer !== 'underground') return undefined;
  const ch = s.underground.chamberAt(ant.x, ant.y);
  return ch && ch.complete && (kind === undefined || ch.kind === kind) ? ch : undefined;
}

/**
 * Deambula despacio dentro de una cámara del tipo dado (si no está en una,
 * viaja hasta ella). Para nodrizas, reina y obreras en reserva.
 */
export function loiterIn(ant: Ant, s: SimState, kind: ChamberKind, speed: number): void {
  const here = chamberHere(ant, s, kind);
  if (!here) {
    travel(ant, s, { to: 'chamber', kind }, speed);
    return;
  }
  const dx = ant.x - here.cx;
  const dy = ant.y - here.cy;
  if (dx * dx + dy * dy > (here.radius * 0.6) ** 2) steerToward(ant, here.cx, here.cy, 0.3);
  wander(ant, s.rng, 0.5);
  moveForward(ant, s.underground, speed * 0.4, s.rng);
}
