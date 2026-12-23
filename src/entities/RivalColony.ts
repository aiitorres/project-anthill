import type { PheromoneMap } from '../ecosystem/PheromoneField.ts';
import type { Nest } from '../ecosystem/World.ts';
import type { Ant, DeathCause } from './Ant.ts';

/**
 * Colonia rival (Fase 5): vive solo en superficie, con su propio nido,
 * sus hormigas, sus feromonas (territorio y rastros) y sus reservas.
 *
 * Es más simple que la colonia propia: no tiene hormiguero subterráneo ni
 * reina con cría individual; su "reina" está implícita en el nido y convierte
 * reservas en hormigas nuevas a un ritmo limitado (`rivalBirthRate`) que
 * depende de la temperatura del suelo. Sin reservas no crece y sus hormigas
 * pasan hambre: puede extinguirse.
 *
 * Contabilidad del alimento (entra en el balance de masa global):
 *   `food` (reservas) + carga de sus hormigas + `consumed` (comido + invertido en crías).
 */
export interface RivalColony {
  readonly id: number;
  readonly nest: Nest;
  readonly pheromones: PheromoneMap;
  ants: Ant[];
  food: number;
  /** Alimento comido por sus hormigas o invertido en hormigas nuevas. */
  consumed: number;
  foodDelivered: number;
  births: number;
  deaths: Record<DeathCause, number>;
  /** Progreso fraccionario hacia la siguiente hormiga. */
  spawnProgress: number;
  /** Amenaza percibida (como en la colonia propia): sube la proporción de soldados. */
  threat: number;
  extinctAtTick: number | null;
}

export function createRivalColony(id: number, nest: Nest, pheromones: PheromoneMap, food: number): RivalColony {
  return {
    id,
    nest,
    pheromones,
    ants: [],
    food,
    consumed: 0,
    foodDelivered: 0,
    births: 0,
    deaths: { starvation: 0, old_age: 0, exposure: 0, predation: 0, combat: 0 },
    spawnProgress: 0,
    threat: 0,
    extinctAtTick: null,
  };
}
