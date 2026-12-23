import type { Ant } from '../entities/Ant.ts';
import type { CasteProfile } from '../entities/castes.ts';
import { eatFromColony } from '../entities/metabolism.ts';
import { responseProbability } from '../entities/reproduction.ts';
import type { SimState } from '../sim/SimState.ts';
import { chamberHere, inNest, loiterIn, travel } from './nestNav.ts';
import type { StateDef } from './StateMachine.ts';

export { navigateHome } from './nestNav.ts';

/**
 * Piezas de comportamiento compartidas por varias castas: umbrales
 * fisiológicos, comer en el almacén, el estado de descanso y el
 * reclutamiento de obreras para tareas del hormiguero.
 */

export const HUNGRY = 0.6;
export const TIRED = 0.15;
export const RESTED = 0.9;

/** Ids de estado comunes: las FSM que los usan deben definirlos. */
export const COMMON_STATES = {
  rest: 'rest',
  goHomeToEat: 'goHomeToEat',
  shelter: 'shelter',
} as const;

/**
 * Resguardarse (lluvia, frío, noche para las exploradoras): vuelve al nido,
 * baja a una cámara de descanso (o al almacén si aún no hay) y espera allí.
 * Termina cuando `canLeave` lo permite, con el estado que devuelva `resume`.
 */
export function makeShelterState(
  profile: CasteProfile,
  canLeave: (ant: Ant, s: SimState) => boolean,
  resume: (ant: Ant, s: SimState) => string,
): StateDef<Ant, SimState> {
  return {
    id: COMMON_STATES.shelter,
    enter(ant) {
      ant.target = null;
    },
    update(ant, s) {
      const interrupt = needsInterrupt(ant, s);
      if (interrupt) return interrupt;
      if (canLeave(ant, s)) return resume(ant, s);
      const kind = s.underground.completeChambers('rest').length > 0 ? 'rest' : 'storage';
      if (ant.layer === 'surface' || !chamberHere(ant, s, kind)) {
        travel(ant, s, { to: 'chamber', kind }, profile.speed);
      } else {
        observeStores(ant, s);
        loiterIn(ant, s, kind, profile.speed);
      }
      return null;
    },
  };
}

/** Interrupciones por necesidades fisiológicas, comunes a varios estados. */
export function needsInterrupt(ant: Ant, s: SimState): string | null {
  if (ant.energy < TIRED) return COMMON_STATES.rest;
  if (ant.hunger >= HUNGRY && ant.carrying === 0 && ant.knownNestFood >= s.config.mealSize * 0.5) {
    return COMMON_STATES.goHomeToEat;
  }
  return null;
}

/** Observa los almacenes (solo posible dentro del nido). */
export function observeStores(ant: Ant, s: SimState): void {
  ant.knownNestFood = s.colony.foodStored;
  ant.knownStorageFull = s.colony.storageFree() < 0.5;
}

/** Come de las reservas. Debe llamarse estando en un almacén. */
export function eatAtStores(ant: Ant, s: SimState): void {
  if (ant.hunger > 0.05) eatFromColony(ant, s.colony, s.config.mealSize);
  observeStores(ant, s);
}

/**
 * Ir a comer al almacén: entra al hormiguero si hace falta, come y continúa
 * con `resume`. `onSurfaceFood` permite aprovechar comida encontrada por el
 * camino (devuelve el siguiente estado, o null para seguir).
 */
export function makeGoHomeToEat(
  profile: CasteProfile,
  resume: (ant: Ant, s: SimState) => string,
  onSurfaceFood?: (ant: Ant, s: SimState) => string | null,
): StateDef<Ant, SimState> {
  return {
    id: COMMON_STATES.goHomeToEat,
    enter(ant, s) {
      ant.target = { x: s.world.nest.x, y: s.world.nest.y, kind: 'nest' };
    },
    update(ant, s) {
      if (ant.energy < TIRED) return COMMON_STATES.rest;
      if (onSurfaceFood && ant.layer === 'surface' && s.world.foodAt(ant.x, ant.y) > 0) {
        const next = onSurfaceFood(ant, s);
        if (next) return next;
      }
      const r = travel(ant, s, { to: 'chamber', kind: 'storage' }, profile.speed);
      if (r === 'arrived' || r === 'unreachable') {
        // Sin almacén accesible come de las reservas donde esté (el nido inicial siempre tiene uno).
        eatAtStores(ant, s);
        return resume(ant, s);
      }
      return null;
    },
    exit(ant) {
      ant.target = null;
    },
  };
}

/**
 * Estado de descanso. Dentro del nido, va a una cámara de descanso (si
 * existe) y allí recupera `restChamberBonus` veces más rápido; en el resto
 * del nido, el doble; fuera, a ritmo normal y sin moverse.
 */
export function makeRestState(profile: CasteProfile, resume: (ant: Ant, s: SimState) => string): StateDef<Ant, SimState> {
  return {
    id: COMMON_STATES.rest,
    update(ant, s) {
      let factor = 1;
      if (inNest(ant, s)) {
        if (chamberHere(ant, s, 'rest')) factor = s.config.restChamberBonus;
        else {
          factor = 2;
          if (s.underground.completeChambers('rest').length > 0) {
            travel(ant, s, { to: 'chamber', kind: 'rest' }, profile.speed * 0.6);
          }
        }
      }
      ant.energy = Math.min(1, ant.energy + profile.energyRecovery * factor);
      if (ant.energy >= RESTED) return resume(ant, s);
      return null;
    },
  };
}

// ── Reclutamiento de obreras para tareas del hormiguero ─────────

export type NestTask = 'dig' | 'undertake';

/**
 * Decide si una obrera que está en el nido se une a una tarea, con el mismo
 * modelo de umbral de respuesta que la asignación de casta: el estímulo es el
 * déficit de trabajadoras para la tarea. Consume siempre dos números del RNG.
 */
export function recruitTask(ant: Ant, s: SimState): NestTask | null {
  const n = s.nestStatus;
  const rollUndertake = s.rng.next();
  const rollDig = s.rng.next();
  if (ant.caste !== 'worker' || ant.carrying > 0 || ant.cargo) return null;
  const θ = s.config.casteThreshold;
  if (rollUndertake < responseProbability(n.wantedUndertakers - n.undertakers, θ)) return 'undertake';
  if (rollDig < responseProbability(n.wantedDiggers - n.diggers, θ)) return 'dig';
  return null;
}
