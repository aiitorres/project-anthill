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
 * Fase 1: obreras. El resto llegará en la Fase 2 (ver PROJECT_STATUS.md).
 */
export const CASTE_PROFILES: Partial<Record<Caste, CasteProfile>> = {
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
