/**
 * Parámetros globales de la simulación. Todo número "mágico" del modelo
 * debería vivir aquí para poder ajustarlo y probarlo sin tocar la lógica.
 *
 * Unidades: posiciones en celdas del mundo; tiempo en ticks.
 * A velocidad 1x la UI ejecuta BASE_TICKS_PER_SECOND ticks por segundo real.
 */
export const BASE_TICKS_PER_SECOND = 30;

export interface PheromoneParams {
  /** Fracción que se pierde por tick (0..1). */
  evaporation: number;
  /** Fracción que se mezcla con los vecinos en cada paso de difusión (0..1). */
  diffusion: number;
  /** Valor máximo por celda. */
  max: number;
}

export interface SimConfig {
  seed: number;
  worldWidth: number;
  worldHeight: number;
  ticksPerDay: number;

  /** Población inicial por casta (la reina se crea aparte, siempre una). */
  initialWorkers: number;
  initialNurses: number;
  initialScouts: number;
  /** Cría inicial por etapa (con desarrollo aleatorio dentro de la etapa). */
  initialEggs: number;
  initialLarvae: number;
  initialPupae: number;
  initialColonyFood: number;
  nestRadius: number;
  /** Multiplica la esperanza de vida de todas las castas (pruebas aceleradas). */
  lifespanScale: number;

  rockCount: number;
  initialFoodPatches: number;
  /** Tope de alimento total en el mundo; por debajo se generan nuevos parches. */
  maxWorldFood: number;
  foodSpawnInterval: number;

  pheromones: { home: PheromoneParams; food: PheromoneParams };
  pheromoneDiffusionInterval: number;
  /** Cantidad base depositada por tick por una hormiga con presupuesto 1. */
  pheromoneDeposit: number;
  /** Factor multiplicativo por tick del presupuesto de rastro. */
  trailBudgetDecay: number;

  /** Unidades de alimento que sacian por completo a una obrera (hambre 1 → 0). */
  mealSize: number;
  starvationDamage: number;
  healthRegen: number;

  // ── Ciclo de vida (Fase 2) ──────────────────────────────────
  /** Duración de cada etapa de la cría, en ticks. */
  eggTicks: number;
  larvaTicks: number;
  pupaTicks: number;
  /** Alimento que la reina gasta de las reservas por cada huevo. */
  eggCost: number;
  /** Incremento de hambre por tick de una larva. */
  larvaHungerRate: number;
  /** Unidades de alimento que sacian por completo a una larva. */
  larvaMealSize: number;
  /** Salud que pierde por tick una larva en inanición. */
  larvaStarvationDamage: number;
  /** Ritmo máximo de puesta de la reina (huevos por día). */
  queenMaxEggsPerDay: number;
  /** Reservas por adulto a partir de las cuales la reina pone al ritmo máximo. */
  queenReservePerAnt: number;
  /** Larvas que una nodriza puede atender (demanda de nodrizas). */
  nurseBroodRatio: number;
  /** Fracción deseada de exploradoras sobre los adultos. */
  scoutFraction: number;
  /** Umbral de respuesta θ para la asignación de casta: P = s² / (s² + θ²). */
  casteThreshold: number;
  /** Multiplicador del rastro de comida que deja una exploradora al marcar un hallazgo. */
  scoutMarkBoost: number;

  // ── Hormiguero subterráneo (Fase 3) ─────────────────────────
  undergroundWidth: number;
  undergroundHeight: number;
  /** Manchas de roca subterránea (no se pueden excavar). */
  undergroundRocks: number;
  /** Radio (celdas) de una cámara. */
  chamberRadius: number;
  /** Ticks de trabajo para excavar una celda. */
  digTicks: number;
  /** Capacidad por celda de cámara. */
  storagePerCell: number;
  broodPerCell: number;
  restPerCell: number;
  wastePerCell: number;
  /**
   * Reservas por adulto que la colonia quiere poder guardar: no excava
   * almacenes nuevos si la capacidad ya cubre esa cantidad.
   */
  storagePerAdult: number;
  /** Cada cuántos ticks se revisan las necesidades de espacio. */
  nestPlanInterval: number;
  /** Planes de excavación simultáneos como máximo. */
  maxActivePlans: number;
  /** Fracción máxima de obreras dedicadas a excavar. */
  diggerFraction: number;
  /** Obreras dedicadas a retirar cadáveres como máximo. */
  maxUndertakers: number;
  /** Ticks que tarda un cadáver en descomponerse. */
  corpseDecayTicks: number;
  /** Multiplicador de recuperación de energía en una cámara de descanso. */
  restChamberBonus: number;
  /** Salud que pierde por tick la cría por cada cadáver sin retirar en su cámara. */
  corpseContaminationDamage: number;

  statsMaxSamples: number;
  statsSampleInterval: number;
}

export const DEFAULT_CONFIG: SimConfig = {
  seed: 1337,
  worldWidth: 200,
  worldHeight: 140,
  ticksPerDay: 1800,

  initialWorkers: 70,
  initialNurses: 5,
  initialScouts: 4,
  initialEggs: 4,
  initialLarvae: 6,
  initialPupae: 4,
  initialColonyFood: 30,
  nestRadius: 4,
  lifespanScale: 1,

  rockCount: 14,
  initialFoodPatches: 6,
  maxWorldFood: 1400,
  foodSpawnInterval: 600,

  pheromones: {
    home: { evaporation: 0.0012, diffusion: 0.04, max: 6 },
    food: { evaporation: 0.0025, diffusion: 0.06, max: 6 },
  },
  pheromoneDiffusionInterval: 4,
  pheromoneDeposit: 0.35,
  trailBudgetDecay: 0.994,

  mealSize: 0.3,
  starvationDamage: 0.002,
  healthRegen: 0.0005,

  eggTicks: 1800 * 3,
  larvaTicks: 1800 * 6,
  pupaTicks: 1800 * 5,
  eggCost: 0.3,
  larvaHungerRate: 0.0008,
  larvaMealSize: 0.2,
  larvaStarvationDamage: 0.002,
  queenMaxEggsPerDay: 6,
  queenReservePerAnt: 2,
  nurseBroodRatio: 4,
  scoutFraction: 0.05,
  casteThreshold: 1,
  scoutMarkBoost: 2,

  undergroundWidth: 100,
  undergroundHeight: 60,
  undergroundRocks: 7,
  chamberRadius: 3.2,
  digTicks: 80,
  storagePerCell: 6,
  broodPerCell: 1.5,
  restPerCell: 2,
  wastePerCell: 3,
  storagePerAdult: 5,
  nestPlanInterval: 300,
  maxActivePlans: 2,
  diggerFraction: 0.15,
  maxUndertakers: 5,
  corpseDecayTicks: 1800 * 6,
  restChamberBonus: 3,
  corpseContaminationDamage: 0.0003,

  statsMaxSamples: 600,
  statsSampleInterval: 30,
};

export type ConfigOverrides = Partial<Omit<SimConfig, 'pheromones'>> & {
  pheromones?: Partial<{ home: Partial<PheromoneParams>; food: Partial<PheromoneParams> }>;
};

export function makeConfig(overrides: ConfigOverrides = {}): SimConfig {
  const { pheromones, ...rest } = overrides;
  return {
    ...DEFAULT_CONFIG,
    ...rest,
    pheromones: {
      home: { ...DEFAULT_CONFIG.pheromones.home, ...pheromones?.home },
      food: { ...DEFAULT_CONFIG.pheromones.food, ...pheromones?.food },
    },
  };
}
