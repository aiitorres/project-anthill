import type { EventBus } from '../core/events.ts';
import type { Rng } from '../core/rng.ts';
import type { Ant, DeathCause } from '../entities/Ant.ts';
import type { Brood, BroodDeathCause, BroodStage } from '../entities/Brood.ts';
import type { Caste } from '../entities/castes.ts';
import type { Colony } from '../entities/Colony.ts';
import type { PheromoneMap } from '../ecosystem/PheromoneField.ts';
import type { World } from '../ecosystem/World.ts';
import type { StatsRecorder } from '../stats/StatsRecorder.ts';
import type { SimConfig } from './config.ts';

/** Eventos de dominio emitidos por los sistemas. */
export interface SimEvents {
  'ant:born': { antId: number; caste: Caste };
  'ant:died': { antId: number; caste: Caste; cause: DeathCause; age: number };
  'food:delivered': { antId: number; amount: number };
  'food:spawned': { amount: number };
  /** Una exploradora encontró una fuente de comida sin rastro y la marcó. */
  'food:discovered': { antId: number; x: number; y: number };
  'brood:laid': { broodId: number };
  'brood:stage': { broodId: number; stage: BroodStage };
  'brood:eclosed': { broodId: number; antId: number; caste: Caste };
  'brood:died': { broodId: number; stage: BroodStage; cause: BroodDeathCause };
  'queen:died': { antId: number; cause: DeathCause; age: number };
  'colony:extinct': { tick: number };
}

/**
 * Vista del estado que reciben los sistemas. Los sistemas dependen de esta
 * interfaz, no de la clase Simulation, para evitar acoplamiento circular.
 */
export interface SimState {
  readonly config: SimConfig;
  readonly rng: Rng;
  readonly events: EventBus<SimEvents>;
  readonly world: World;
  readonly pheromones: PheromoneMap;
  readonly colony: Colony;
  readonly stats: StatsRecorder;
  ants: Ant[];
  brood: Brood[];
  tick: number;

  /** Crea una hormiga adulta; `countAsBirth` la cuenta como nacimiento. */
  spawnAnt(caste: Caste, x: number, y: number, countAsBirth?: boolean): Ant;
  /** Crea un individuo de cría (por defecto, un huevo recién puesto). */
  addBrood(x: number, y: number, stage?: BroodStage): Brood;
  findAnt(id: number): Ant | undefined;
  findBrood(id: number): Brood | undefined;
}

/** Un sistema actualiza una parte del estado en cada tick. */
export interface System {
  readonly name: string;
  update(state: SimState): void;
}
