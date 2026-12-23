import type { Ant } from '../entities/Ant.ts';
import type { RivalColony } from '../entities/RivalColony.ts';
import type { PheromoneMap } from '../ecosystem/PheromoneField.ts';
import type { Nest } from '../ecosystem/World.ts';
import type { SimState } from './SimState.ts';

/**
 * Utilidades multi-colonia (Fase 5). La colonia propia (id 1) vive en
 * `s.colony` / `s.ants` / `s.pheromones`; cada rival en `s.rivals[i]`.
 */
export const PLAYER_COLONY = 1;

export function rivalById(s: SimState, colonyId: number): RivalColony | undefined {
  return s.rivals.find((r) => r.id === colonyId);
}

export function pheromonesOf(s: SimState, colonyId: number): PheromoneMap {
  if (colonyId === PLAYER_COLONY) return s.pheromones;
  const r = rivalById(s, colonyId);
  if (!r) throw new Error(`Colonia desconocida: ${colonyId}`);
  return r.pheromones;
}

export function nestOf(s: SimState, colonyId: number): Nest {
  if (colonyId === PLAYER_COLONY) return s.world.nest;
  const r = rivalById(s, colonyId);
  if (!r) throw new Error(`Colonia desconocida: ${colonyId}`);
  return r.nest;
}

/** ¿Está la hormiga dentro (o en la entrada) del nido de su colonia? */
export function inOwnNest(ant: Ant, s: SimState): boolean {
  if (ant.layer === 'underground') return true;
  const n = nestOf(s, ant.colonyId);
  return (ant.x - n.x) ** 2 + (ant.y - n.y) ** 2 <= n.radius * n.radius;
}

/** Recorre todas las hormigas vivas: primero las propias, luego las de cada rival (orden estable). */
export function forEachAnt(s: SimState, fn: (a: Ant) => void): void {
  for (const a of s.ants) if (a.alive) fn(a);
  for (const r of s.rivals) for (const a of r.ants) if (a.alive) fn(a);
}

/** Busca una hormiga de cualquier colonia por id. */
export function findAnyAnt(s: SimState, id: number): Ant | undefined {
  const own = s.findAnt(id);
  if (own) return own;
  for (const r of s.rivals) {
    const a = r.ants.find((x) => x.id === id);
    if (a) return a;
  }
  return undefined;
}

/** Suma amenaza percibida a una colonia (acotada por `threatMax`). */
export function addThreat(s: SimState, colonyId: number, amount: number): void {
  const max = s.config.threatMax;
  if (colonyId === PLAYER_COLONY) s.colony.threat = Math.min(max, s.colony.threat + amount);
  else {
    const r = rivalById(s, colonyId);
    if (r) r.threat = Math.min(max, r.threat + amount);
  }
}

export function threatOf(s: SimState, colonyId: number): number {
  return colonyId === PLAYER_COLONY ? s.colony.threat : (rivalById(s, colonyId)?.threat ?? 0);
}
