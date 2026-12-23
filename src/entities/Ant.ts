import type { Rng } from '../core/rng.ts';
import { TAU } from '../core/math.ts';
import { getCasteProfile, type Caste } from './castes.ts';

export type TargetKind = 'food' | 'nest' | 'point' | 'larva' | 'queen';

export interface Target {
  x: number;
  y: number;
  kind: TargetKind;
  /** Id de la entidad objetivo (larva o reina), si lo es. */
  id?: number;
}

export type DeathCause = 'starvation' | 'old_age';

/**
 * Datos de una hormiga. Es un objeto plano (serializable): el comportamiento
 * vive en las máquinas de estados de `behavior/`, no en la entidad.
 */
export interface Ant {
  readonly id: number;
  readonly colonyId: number;
  readonly caste: Caste;

  /** Edad en ticks. */
  age: number;
  /** Esperanza de vida individual (perfil de casta ± variación). */
  lifespan: number;
  /** 0..1 */
  health: number;
  /** 0..1 */
  energy: number;
  /** 0..1 (1 = inanición: pierde salud). */
  hunger: number;

  state: string;
  stateTicks: number;

  x: number;
  y: number;
  heading: number;
  target: Target | null;

  carrying: number;
  capacity: number;

  /** Intensidad del rastro que deposita; se recarga en el nido o en la comida. */
  trailBudget: number;
  /** >0 mientras rodea un obstáculo (atenúa la atracción a su objetivo). */
  detourTicks: number;
  /** Última reserva de alimento observada en el nido (memoria local). */
  knownNestFood: number;

  alive: boolean;
  deathCause: DeathCause | null;
}

export function createAnt(
  id: number,
  colonyId: number,
  caste: Caste,
  x: number,
  y: number,
  rng: Rng,
  lifespanScale = 1,
): Ant {
  const profile = getCasteProfile(caste);
  return {
    id,
    colonyId,
    caste,
    age: 0,
    lifespan: Math.max(1, Math.round(profile.lifespanTicks * lifespanScale * rng.range(0.8, 1.2))),
    health: 1,
    energy: rng.range(0.7, 1),
    hunger: rng.range(0, 0.3),
    state: profile.initialState,
    stateTicks: 0,
    x,
    y,
    heading: rng.range(0, TAU),
    target: null,
    carrying: 0,
    capacity: profile.capacity,
    trailBudget: 1,
    detourTicks: 0,
    knownNestFood: 0,
    alive: true,
    deathCause: null,
  };
}
