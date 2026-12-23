export type Caste = 'queen' | 'worker' | 'scout' | 'soldier' | 'nurse';

export const ALL_CASTES: readonly Caste[] = ['queen', 'worker', 'scout', 'soldier', 'nurse'];

export const CASTE_LABELS: Record<Caste, string> = {
  queen: 'Reina',
  worker: 'Obreras',
  scout: 'Exploradoras',
  soldier: 'Soldados',
  nurse: 'Nodrizas',
};

/** Rasgos fisiológicos y de comportamiento de una casta. */
export interface CasteProfile {
  speed: number;
  capacity: number;
  lifespanTicks: number;
  /** Incremento de hambre por tick. */
  hungerRate: number;
  /** Gasto de energía por tick en movimiento. */
  energyDrain: number;
  /** Recuperación de energía por tick en reposo. */
  energyRecovery: number;
  /** Probabilidad por tick de ignorar rastros y explorar libremente. */
  explorationBias: number;
  /** Radio (celdas) en el que detecta alimento directamente. */
  foodSenseRadius: number;
  initialState: string;
}

/**
 * Solo se registran castas cuyo comportamiento está implementado.
 * Fase 2: reina, obreras, nodrizas y exploradoras. Los soldados llegan en la
 * Fase 5 (ver PROJECT_STATUS.md).
 */
export const CASTE_PROFILES: Partial<Record<Caste, CasteProfile>> = {
  queen: {
    speed: 0.03,
    capacity: 0,
    lifespanTicks: 1800 * 400, // ~400 días: sobrevive a muchas generaciones de obreras
    hungerRate: 0.0006,
    energyDrain: 0.0001,
    energyRecovery: 0.002,
    explorationBias: 0,
    foodSenseRadius: 0,
    initialState: 'lay',
  },
  nurse: {
    speed: 0.22,
    capacity: 0.5, // alimento que lleva de las reservas a la cría
    lifespanTicks: 1800 * 40,
    hungerRate: 0.0008,
    energyDrain: 0.0002,
    energyRecovery: 0.004,
    explorationBias: 0,
    foodSenseRadius: 0,
    initialState: 'tend',
  },
  scout: {
    speed: 0.45,
    capacity: 0, // no carga: solo descubre y marca
    lifespanTicks: 1800 * 30,
    hungerRate: 0.001,
    energyDrain: 0.0004,
    energyRecovery: 0.004,
    explorationBias: 0.9,
    foodSenseRadius: 6,
    initialState: 'scout',
  },
  worker: {
    speed: 0.38,
    capacity: 1,
    lifespanTicks: 1800 * 40, // ~40 días
    hungerRate: 0.0009,
    energyDrain: 0.00035,
    energyRecovery: 0.004,
    explorationBias: 0.04,
    foodSenseRadius: 3,
    initialState: 'explore',
  },
};

export function getCasteProfile(caste: Caste): CasteProfile {
  const p = CASTE_PROFILES[caste];
  if (!p) throw new Error(`Casta sin perfil implementado: ${caste}`);
  return p;
}
