import { angleDelta, angleTo } from '../core/math.ts';
import type { Ant } from '../entities/Ant.ts';
import type { CasteProfile } from '../entities/castes.ts';
import { eatFromColony } from '../entities/metabolism.ts';
import type { SimState } from '../sim/SimState.ts';
import type { StateDef } from './StateMachine.ts';
import { moveForward, steerByField, steerToward, wander } from './steering.ts';

/**
 * Piezas de comportamiento compartidas por las castas que salen del nido
 * (obreras y exploradoras): umbrales fisiológicos, navegación al nido,
 * comer en el nido y el estado de descanso.
 */

export const HUNGRY = 0.6;
export const TIRED = 0.15;
export const RESTED = 0.9;
/** Desviación máxima (rad) entre rumbo y nido para fiarse del rastro de nido. */
const TRAIL_TRUST_ANGLE = 1.2;

/** Ids de estado comunes: las FSM que los usan deben definirlos. */
export const COMMON_STATES = {
  rest: 'rest',
  goHomeToEat: 'goHomeToEat',
} as const;

/** Interrupciones por necesidades fisiológicas, comunes a varios estados. */
export function needsInterrupt(ant: Ant, s: SimState): string | null {
  if (ant.energy < TIRED) return COMMON_STATES.rest;
  if (ant.hunger >= HUNGRY && ant.carrying === 0 && ant.knownNestFood >= s.config.mealSize * 0.5) {
    return COMMON_STATES.goHomeToEat;
  }
  return null;
}

/**
 * Navegación al nido. La integración de camino (vector al nido) es la guía
 * principal, como en hormigas reales; el rastro de NIDO solo se sigue si
 * apunta aproximadamente hacia el nido, porque su concentración refleja
 * tráfico acumulado y no distancia. Con hambre crítica se ignora el rastro.
 */
export function navigateHome(ant: Ant, s: SimState, speed: number): void {
  const { nest } = s.world;
  const toNest = angleDelta(ant.heading, angleTo(ant.x, ant.y, nest.x, nest.y));
  const trustTrail = ant.hunger < 0.9 && Math.abs(toNest) < TRAIL_TRUST_ANGLE;
  const onTrail = trustTrail && steerByField(ant, s.pheromones.home);
  const d2 = (ant.x - nest.x) ** 2 + (ant.y - nest.y) ** 2;
  const near = d2 < (nest.radius * 3) ** 2;
  const goalWeight = near ? 0.6 : ant.detourTicks > 0 ? 0.04 : onTrail ? 0.12 : 0.25;
  steerToward(ant, nest.x, nest.y, goalWeight);
  wander(ant, s.rng, 0.12);
  moveForward(ant, s.world, speed, s.rng);
}

export function eatAtNest(ant: Ant, s: SimState): void {
  if (ant.hunger > 0.05) eatFromColony(ant, s.colony, s.config.mealSize);
  ant.knownNestFood = s.colony.foodStored;
}

/**
 * Estado de descanso: recupera energía (el doble dentro del nido) y, al
 * terminar, vuelve al estado que indique `resume`.
 */
export function makeRestState(profile: CasteProfile, resume: (ant: Ant) => string): StateDef<Ant, SimState> {
  return {
    id: COMMON_STATES.rest,
    update(ant, s) {
      const inNest = s.world.isInNest(ant.x, ant.y);
      ant.energy = Math.min(1, ant.energy + profile.energyRecovery * (inNest ? 2 : 1));
      if (ant.energy >= RESTED) return resume(ant);
      return null;
    },
  };
}

/** Mantiene a una hormiga de interior dentro de `fraction` del radio del nido. */
export function stayInNest(ant: Ant, s: SimState, fraction: number, weight: number): void {
  const { nest } = s.world;
  const r = nest.radius * fraction;
  if ((ant.x - nest.x) ** 2 + (ant.y - nest.y) ** 2 > r * r) steerToward(ant, nest.x, nest.y, weight);
}
