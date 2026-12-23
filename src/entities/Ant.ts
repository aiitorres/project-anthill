import type { Rng } from '../core/rng.ts';
import { TAU } from '../core/math.ts';
import { getCasteProfile, type Caste } from './castes.ts';

export type TargetKind =
  | 'food'
  | 'nest'
  | 'point'
  | 'larva'
  | 'queen'
  | 'dig'
  | 'corpse'
  | 'egg'
  /** Fase 5: una hormiga enemiga o un depredador al que atacar. */
  | 'enemy'
  | 'predator';

export interface Target {
  x: number;
  y: number;
  kind: TargetKind;
  /** Id de la entidad objetivo (larva, reina, cadáver, huevo) o índice de celda (dig). */
  id?: number;
}

/**
 * `exposure`: a la intemperie (tormenta, helada) o atrapada en un charco.
 * `predation`: la mató un depredador. `combat`: la mató una hormiga rival.
 */
export type DeathCause = 'starvation' | 'old_age' | 'exposure' | 'predation' | 'combat';

/** Rival en un combate cuerpo a cuerpo: otra hormiga o un depredador. */
export interface Foe {
  kind: 'ant' | 'predator';
  id: number;
}

/** Capa en la que está la hormiga: sus (x, y) son coordenadas de esa capa. */
export type Layer = 'surface' | 'underground';

/**
 * Carga que no es alimento (el alimento va en `carrying` para la
 * contabilidad de masa): tierra excavada, un cadáver o un huevo.
 */
export type Cargo =
  | { kind: 'soil' }
  | { kind: 'corpse'; id: number }
  | { kind: 'brood'; id: number };

/**
 * Datos de una hormiga. Es un objeto plano (serializable): el comportamiento
 * vive en las máquinas de estados de `behavior/`, no en la entidad.
 */
export interface Ant {
  readonly id: number;
  readonly colonyId: number;
  readonly caste: Caste;

  /** Edad fisiológica en ticks: avanza más despacio con frío (ver MetabolismSystem). */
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

  layer: Layer;
  x: number;
  y: number;
  heading: number;
  target: Target | null;

  /** Alimento transportado. */
  carrying: number;
  capacity: number;
  /** Otra carga (tierra, cadáver, huevo), o null. */
  cargo: Cargo | null;
  /** Progreso de la tarea en curso (p. ej. trabajo de excavación). */
  workTicks: number;

  /** Intensidad del rastro que deposita; se recarga en el nido o en la comida. */
  trailBudget: number;
  /** >0 mientras rodea un obstáculo (atenúa la atracción a su objetivo). */
  detourTicks: number;
  /** Última reserva de alimento observada en el nido (memoria local). */
  knownNestFood: number;
  /** Si vio los almacenes llenos la última vez que estuvo en el nido. */
  knownStorageFull: boolean;

  /**
   * Multiplicador de velocidad por la temperatura de su capa (lo fija
   * EnvironmentSystem cada tick; las primitivas de movimiento lo aplican).
   */
  speedMul: number;
  /** Último daño sufrido: decide la causa si la salud llega a 0. */
  harmedBy: Exclude<DeathCause, 'old_age'> | null;
  /** Con quién combate ahora mismo (lo resuelve CombatSystem), o null. */
  foe: Foe | null;
  /** Intensidad de la alarma que deja al huir; se recarga al recibir daño o ver una amenaza. */
  alarmBudget: number;
  /** Última amenaza vista (para huir de ella), o null. */
  threat: { x: number; y: number } | null;
  /** Quién la hirió por última vez: id de colonia, o null si fue un depredador (o nadie). */
  lastAttacker: number | null;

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
    layer: 'surface',
    x,
    y,
    heading: rng.range(0, TAU),
    target: null,
    carrying: 0,
    capacity: profile.capacity,
    cargo: null,
    workTicks: 0,
    trailBudget: 1,
    detourTicks: 0,
    knownNestFood: 0,
    knownStorageFull: false,
    speedMul: 1,
    harmedBy: null,
    foe: null,
    alarmBudget: 0,
    threat: null,
    lastAttacker: null,
    alive: true,
    deathCause: null,
  };
}
