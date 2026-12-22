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

  initialWorkers: number;
  initialColonyFood: number;
  nestRadius: number;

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

  statsMaxSamples: number;
  statsSampleInterval: number;
}

export const DEFAULT_CONFIG: SimConfig = {
  seed: 1337,
  worldWidth: 200,
  worldHeight: 140,
  ticksPerDay: 1800,

  initialWorkers: 80,
  initialColonyFood: 20,
  nestRadius: 4,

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
