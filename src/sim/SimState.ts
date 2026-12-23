import type { EventBus } from '../core/events.ts';
import type { Rng } from '../core/rng.ts';
import type { Ant, DeathCause, Layer } from '../entities/Ant.ts';
import type { Brood, BroodDeathCause, BroodStage } from '../entities/Brood.ts';
import type { Caste } from '../entities/castes.ts';
import type { Colony } from '../entities/Colony.ts';
import type { Corpse } from '../entities/Corpse.ts';
import type { Predator } from '../entities/Predator.ts';
import type { RivalColony } from '../entities/RivalColony.ts';
import type { SpatialIndex } from '../ecosystem/SpatialIndex.ts';
import type { Environment, Season, Weather } from '../ecosystem/climate.ts';
import type { ChamberKind, Underground } from '../ecosystem/Underground.ts';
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
  'nest:planned': { chamberId: number; kind: ChamberKind };
  'nest:dug': { antId: number; cell: number };
  'nest:chamberComplete': { chamberId: number; kind: ChamberKind };
  'corpse:removed': { corpseId: number; antId: number };
  'env:season': { season: Season };
  'env:weather': { weather: Weather; rain: number };
  /** Cambió la extensión de los charcos (celdas encharcadas ahora). */
  'env:flood': { cells: number };
  /** Una planta produjo alimento. */
  'plant:produced': { plantId: number; amount: number };
  'predator:arrived': { predatorId: number };
  'predator:left': { predatorId: number; eaten: number };
  /** Un depredador murió en combate; `colonyId` es la colonia que lo abatió. */
  'predator:killed': { predatorId: number; colonyId: number | null };
  /** Una hormiga murió en combate o devorada. `killerColony` null = depredador. */
  'combat:kill': { victimId: number; victimColony: number; killerColony: number | null };
  'rival:born': { colonyId: number; antId: number };
  'rival:extinct': { colonyId: number; tick: number };
}

/**
 * Estado del hormiguero calculado por NestSystem al principio de cada tick:
 * capacidades y demanda de tareas. Los comportamientos lo leen para decidir
 * (información que en una colonia real circula por contacto y feromonas).
 */
export interface NestStatus {
  storageCapacity: number;
  broodCapacity: number;
  restCapacity: number;
  wasteCapacity: number;
  /** Celdas que se pueden excavar ya (frente de excavación). */
  frontier: readonly number[];
  remainingDigCells: number;
  diggers: number;
  wantedDiggers: number;
  /** Cadáveres dentro del hormiguero pendientes de retirar. */
  corpsesInNest: number;
  undertakers: number;
  wantedUndertakers: number;
  wasteCorpses: number;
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
  readonly underground: Underground;
  /** Reloj y clima (lo actualiza EnvironmentSystem al principio de cada tick). */
  readonly environment: Environment;
  /** Hormigas de la colonia propia (las rivales están en `rivals[i].ants`). */
  ants: Ant[];
  /** Colonias rivales (Fase 5). */
  readonly rivals: RivalColony[];
  predators: Predator[];
  /** Índice espacial de las hormigas de superficie de todas las colonias (se reconstruye cada tick). */
  readonly surfaceIndex: SpatialIndex;
  /** Índice de superficie de cada colonia por id (Fase 7): buscar enemigos sin recorrer a las propias. */
  readonly colonyIndexes: Map<number, SpatialIndex>;
  brood: Brood[];
  corpses: Corpse[];
  nestStatus: NestStatus;
  tick: number;

  /** Crea una hormiga adulta; `countAsBirth` la cuenta como nacimiento. */
  spawnAnt(caste: Caste, x: number, y: number, countAsBirth?: boolean, layer?: Layer): Ant;
  addCorpse(of: Corpse['of'], layer: Layer, x: number, y: number): Corpse;
  findCorpse(id: number): Corpse | undefined;
  /** Crea un individuo de cría (por defecto, un huevo recién puesto). */
  addBrood(x: number, y: number, stage?: BroodStage): Brood;
  /** Busca en la colonia propia (para cualquier colonia: `findAnyAnt` de colonies.ts). */
  findAnt(id: number): Ant | undefined;
  /** Hormiga viva de cualquier colonia (propia o rival). */
  findAnyAnt(id: number): Ant | undefined;
  findPredator(id: number): Predator | undefined;
  addPredator(x: number, y: number): Predator;
  /** Crea una hormiga de una colonia rival en superficie. */
  spawnRivalAnt(rival: RivalColony, caste: Caste, x: number, y: number, countAsBirth?: boolean): Ant;
  findBrood(id: number): Brood | undefined;
}

/** Un sistema actualiza una parte del estado en cada tick. */
export interface System {
  readonly name: string;
  update(state: SimState): void;
  /**
   * Opcional (Fase 6): se llama tras cargar una partida, para que el sistema
   * reconstruya su estado interno a partir del estado de la simulación.
   */
  onRestore?(state: SimState): void;
}
