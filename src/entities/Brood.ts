import type { SimConfig } from '../sim/config.ts';

export type BroodStage = 'egg' | 'larva' | 'pupa';

export const BROOD_STAGES: readonly BroodStage[] = ['egg', 'larva', 'pupa'];

export const BROOD_LABELS: Record<BroodStage, string> = {
  egg: 'Huevos',
  larva: 'Larvas',
  pupa: 'Pupas',
};

export type BroodDeathCause = 'starvation' | 'contamination';

/**
 * Un individuo de la cría (huevo, larva o pupa). Es un objeto plano y
 * serializable, como `Ant`. Vive en el hormiguero subterráneo (sus x, y son
 * coordenadas del subsuelo). No se mueve por sí mismo ni tiene FSM: su
 * desarrollo lo gestiona `BroodSystem`, lo alimentan las nodrizas y estas
 * trasladan los huevos de la cámara real a las cámaras de cría.
 *
 * - Huevo y pupa: no comen; solo se desarrollan.
 * - Larva: tiene hambre; si llega a inanición pierde salud y deja de crecer.
 */
export interface Brood {
  readonly id: number;
  readonly colonyId: number;
  stage: BroodStage;
  /** Ticks de desarrollo acumulados en la etapa actual. */
  stageTicks: number;
  /** Edad total en ticks desde la puesta. */
  age: number;
  /** 0..1 (solo relevante para larvas). */
  hunger: number;
  /** 0..1 */
  health: number;
  x: number;
  y: number;
  /** Alimento total recibido (larva). */
  fed: number;
  /** Id de la nodriza que lo transporta (huevos), o null. */
  carriedBy: number | null;
  alive: boolean;
  deathCause: BroodDeathCause | null;
}

export function createBrood(id: number, colonyId: number, x: number, y: number, stage: BroodStage = 'egg'): Brood {
  return {
    id,
    colonyId,
    stage,
    stageTicks: 0,
    age: 0,
    hunger: stage === 'larva' ? 0.2 : 0,
    health: 1,
    x,
    y,
    fed: 0,
    carriedBy: null,
    alive: true,
    deathCause: null,
  };
}

export function stageDuration(stage: BroodStage, config: SimConfig): number {
  switch (stage) {
    case 'egg':
      return config.eggTicks;
    case 'larva':
      return config.larvaTicks;
    case 'pupa':
      return config.pupaTicks;
  }
}

/** Etapa siguiente, o null si la siguiente es la eclosión como adulta. */
export function nextStage(stage: BroodStage): BroodStage | null {
  return stage === 'egg' ? 'larva' : stage === 'larva' ? 'pupa' : null;
}
