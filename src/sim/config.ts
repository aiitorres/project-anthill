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
  /** Soldados iniciales (Fase 5): vigilan el nido de superficie desde el principio. */
  initialSoldiers: number;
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
  /** Tope de alimento total en el mundo: por encima, las plantas no producen. */
  maxWorldFood: number;

  pheromones: { home: PheromoneParams; food: PheromoneParams; alarm: PheromoneParams };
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

  // ── Ecosistema dinámico (Fase 4) ────────────────────────────
  daysPerSeason: number;
  /** Momento del año en que empieza la partida (0 = inicio de la primavera). */
  startYearFraction: number;
  /** Temperatura media anual, amplitud estacional y diaria (°C). */
  tempMean: number;
  tempSeasonAmp: number;
  tempDailyAmp: number;
  /** Temperatura mínima del suelo (el hormiguero no se hiela). */
  soilTempMin: number;
  /** Días que tarda el suelo en alcanzar la temperatura estacional (inercia). */
  soilLagDays: number;
  /** Probabilidad de lluvia por estación [primavera, verano, otoño, invierno]. */
  rainChance: number[];
  /** Duración de un episodio de tiempo (ticks). */
  weatherMinTicks: number;
  weatherMaxTicks: number;
  /** Cuánto acelera la lluvia (intensidad 1) la evaporación de feromonas. */
  rainWash: number;
  /** Las obreras no salen con lluvia ≥ esto ni con menos de `coldForageLimit` °C. */
  rainForageLimit: number;
  coldForageLimit: number;
  /** Luz mínima para que salgan las exploradoras. */
  scoutMinLight: number;
  /** Lluvia a partir de la cual estar fuera daña (tormenta), y temperatura de helada. */
  stormRain: number;
  freezeTemp: number;
  /** Salud perdida por tick a la intemperie (tormenta, helada o en un charco). */
  exposureDamage: number;
  /** Estanques (agua permanente) y hondonadas que se encharcan con la lluvia. */
  pondCount: number;
  lowlandCount: number;
  /** Subida del nivel de los charcos por tick con lluvia 1, y bajada por tick. */
  puddleRise: number;
  puddleDrain: number;
  /** Vegetación: número de plantas, producción base por tick y planta, tope de comida a su alrededor. */
  plantCount: number;
  plantRate: number;
  plantMaxFood: number;
  plantRadius: number;

  // ── Amenazas (Fase 5) ───────────────────────────────────────
  /** Alarma depositada por tick por una hormiga atacada (con presupuesto 1). */
  alarmDeposit: number;
  /** Concentración de alarma a partir de la cual huyen obreras y exploradoras. */
  alarmFleeThreshold: number;
  /** Radio en que obreras/exploradoras ven un depredador; radio de vigilancia de soldados. */
  threatSenseWorker: number;
  threatSenseSoldier: number;
  fleeTicks: number;
  /** Con menos salud que esto, una hormiga no soldado rompe el combate y huye. */
  fleeHealth: number;
  /** Distancia de combate cuerpo a cuerpo. */
  engageRange: number;
  /** Probabilidad de que dos obreras rivales que se cruzan peleen. */
  workerAggression: number;
  /** Amenaza percibida por la colonia: ganancia por daño recibido, tope y vida media (días). */
  threatGain: number;
  threatMax: number;
  threatHalfLifeDays: number;
  /** Soldados deseados: fracción base de adultas + extra por amenaza (con amenaza 1). */
  soldierFraction: number;
  soldierThreatFraction: number;
  soldierPatrolRadius: number;
  soldierChaseRadius: number;
  /** Depredadores: cada cuántos ticks se sortea su llegada y probabilidad por estación. */
  predatorCheckInterval: number;
  predatorChance: number[];
  maxPredators: number;
  predatorSpeed: number;
  predatorHuntSpeed: number;
  predatorHuntTicks: number;
  predatorSense: number;
  predatorAttack: number;
  /** Multiplicador del daño que recibe el depredador. */
  predatorArmor: number;
  /** Presas que come antes de marcharse. */
  predatorAppetite: number;
  predatorEatTicks: number;
  predatorMaxTicks: number;
  predatorFleeHealth: number;
  /** Alimento que deja un depredador muerto. */
  predatorFood: number;
  /** Colonias rivales. */
  rivalColonies: number;
  rivalInitialAnts: number;
  rivalInitialFood: number;
  rivalMaxAnts: number;
  /** Alimento que cuesta cada hormiga rival nueva y ritmo máximo de nacimientos (por tick). */
  rivalAntCost: number;
  rivalBirthRate: number;
  rivalMinDistance: number;
  rivalNestRadius: number;
  /** Reservas máximas de una colonia rival: con el almacén lleno, sus obreras no salen. */
  rivalStorageCap: number;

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
  initialSoldiers: 4,
  initialEggs: 4,
  initialLarvae: 6,
  initialPupae: 4,
  initialColonyFood: 30,
  nestRadius: 4,
  lifespanScale: 1,

  rockCount: 14,
  initialFoodPatches: 6,
  maxWorldFood: 1400,

  pheromones: {
    home: { evaporation: 0.0012, diffusion: 0.04, max: 6 },
    food: { evaporation: 0.0025, diffusion: 0.06, max: 6 },
    // Alarma: volátil (vida media ~1 minuto de juego) y muy difusiva.
    alarm: { evaporation: 0.012, diffusion: 0.22, max: 4 },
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

  daysPerSeason: 10,
  startYearFraction: 0.1,
  tempMean: 15,
  tempSeasonAmp: 11,
  tempDailyAmp: 5,
  soilTempMin: 5,
  soilLagDays: 3,
  rainChance: [0.3, 0.15, 0.35, 0.25],
  weatherMinTicks: 300,
  weatherMaxTicks: 1200,
  rainWash: 6,
  rainForageLimit: 0.25,
  coldForageLimit: 6,
  scoutMinLight: 0.15,
  stormRain: 0.75,
  freezeTemp: 0,
  exposureDamage: 0.0015,
  pondCount: 3,
  lowlandCount: 5,
  puddleRise: 0.001,
  puddleDrain: 0.0004,
  plantCount: 18,
  plantRate: 0.03,
  plantMaxFood: 40,
  plantRadius: 3,

  alarmDeposit: 1.5,
  alarmFleeThreshold: 0.35,
  threatSenseWorker: 5,
  threatSenseSoldier: 9,
  fleeTicks: 90,
  fleeHealth: 0.45,
  engageRange: 1.1,
  workerAggression: 0.35,
  threatGain: 0.6,
  threatMax: 2,
  threatHalfLifeDays: 1.5,
  soldierFraction: 0.04,
  soldierThreatFraction: 0.1,
  soldierPatrolRadius: 12,
  soldierChaseRadius: 25,
  predatorCheckInterval: 600,
  predatorChance: [0.35, 0.5, 0.35, 0],
  maxPredators: 2,
  predatorSpeed: 0.26,
  predatorHuntSpeed: 0.46,
  predatorHuntTicks: 150,
  predatorSense: 7,
  predatorAttack: 0.03,
  predatorArmor: 0.5,
  predatorAppetite: 2,
  predatorEatTicks: 400,
  predatorMaxTicks: 1800 * 1.5,
  predatorFleeHealth: 0.3,
  predatorFood: 15,
  rivalColonies: 1,
  rivalInitialAnts: 24,
  rivalInitialFood: 40,
  rivalMaxAnts: 70,
  rivalAntCost: 2.5,
  rivalBirthRate: 0.004,
  rivalMinDistance: 60,
  rivalNestRadius: 3,
  rivalStorageCap: 300,

  statsMaxSamples: 600,
  statsSampleInterval: 30,
};

export type ConfigOverrides = Partial<Omit<SimConfig, 'pheromones'>> & {
  pheromones?: Partial<{ home: Partial<PheromoneParams>; food: Partial<PheromoneParams>; alarm: Partial<PheromoneParams> }>;
};

export function makeConfig(overrides: ConfigOverrides = {}): SimConfig {
  const { pheromones, ...rest } = overrides;
  return {
    ...DEFAULT_CONFIG,
    ...rest,
    pheromones: {
      home: { ...DEFAULT_CONFIG.pheromones.home, ...pheromones?.home },
      food: { ...DEFAULT_CONFIG.pheromones.food, ...pheromones?.food },
      alarm: { ...DEFAULT_CONFIG.pheromones.alarm, ...pheromones?.alarm },
    },
  };
}
