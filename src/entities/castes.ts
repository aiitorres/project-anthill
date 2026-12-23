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
  /** Daño por tick que inflige en combate cuerpo a cuerpo. */
  attack: number;
  /** Multiplicador del daño recibido (menor = más acorazada). */
  armor: number;
  initialState: string;
}

/**
 * Solo se registran castas cuyo comportamiento está implementado:
 * reina, obreras, nodrizas y exploradoras (Fase 2) y soldados (Fase 5).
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
    attack: 0.002,
    armor: 0.5,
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
    attack: 0.002,
    armor: 1,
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
    attack: 0.002,
    armor: 1,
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
    attack: 0.004,
    armor: 1,
    initialState: 'explore',
  },
  soldier: {
    speed: 0.32,
    capacity: 0, // no forrajea: defiende
    lifespanTicks: 1800 * 50,
    hungerRate: 0.0012, // cuerpo grande: come más
    energyDrain: 0.0003,
    energyRecovery: 0.004,
    explorationBias: 0,
    foodSenseRadius: 0,
    attack: 0.02,
    armor: 0.45,
    initialState: 'guard',
  },
};

export function getCasteProfile(caste: Caste): CasteProfile {
  const p = CASTE_PROFILES[caste];
  if (!p) throw new Error(`Casta sin perfil implementado: ${caste}`);
  return p;
}
