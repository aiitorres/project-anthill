import type { Rng } from '../core/rng.ts';

export type PredatorState = 'prowl' | 'hunt' | 'eat' | 'leave';

export const PREDATOR_STATE_LABELS: Record<PredatorState, string> = {
  prowl: 'Merodeando',
  hunt: 'Cazando',
  eat: 'Devorando una presa',
  leave: 'Marchándose',
};

/**
 * Depredador de superficie (una araña cazadora). Datos planos; su
 * comportamiento vive en PredatorSystem.
 */
export interface Predator {
  readonly id: number;
  x: number;
  y: number;
  heading: number;
  /** 0..1: lo hieren las hormigas que combaten con él. */
  health: number;
  state: PredatorState;
  stateTicks: number;
  /** Ticks desde que llegó (se marcha al superar `predatorMaxTicks`). */
  age: number;
  /** Hormiga que persigue o tiene agarrada, o null. */
  targetId: number | null;
  /** Presas comidas (se marcha al llegar a `predatorAppetite`). */
  eaten: number;
  /** Presas abatidas (incluye las que no llegó a comer). */
  kills: number;
  detourTicks: number;
  /** Multiplicador de velocidad por la temperatura del aire. */
  speedMul: number;
  alive: boolean;
  /** Quién lo mató, si murió: id de la colonia. */
  killedBy: number | null;
}

export function createPredator(id: number, x: number, y: number, rng: Rng): Predator {
  return {
    id,
    x,
    y,
    heading: rng.range(0, Math.PI * 2),
    health: 1,
    state: 'prowl',
    stateTicks: 0,
    age: 0,
    targetId: null,
    eaten: 0,
    kills: 0,
    detourTicks: 0,
    speedMul: 1,
    alive: true,
    killedBy: null,
  };
}
