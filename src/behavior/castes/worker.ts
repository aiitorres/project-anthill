import type { Ant } from '../../entities/Ant.ts';
import { getCasteProfile } from '../../entities/castes.ts';
import { eatFromCarried, eatFromWorld } from '../../entities/metabolism.ts';
import type { SimState } from '../../sim/SimState.ts';
import { eatAtNest, HUNGRY, makeRestState, navigateHome, needsInterrupt, TIRED } from '../common.ts';
import { StateMachine, type StateDef } from '../StateMachine.ts';
import { layTrail, moveForward, steerByField, steerToward, turnAround, wander } from '../steering.ts';

/**
 * Comportamiento de OBRERA (forrajeo).
 *
 *            ┌──────── needs: energía baja ────────► rest ──┐
 *            │                                              │
 *  explore ──┼── ve comida ──► collect ── llega ──► return ─┼─ entrega en nido ─► explore
 *     ▲      │                                              │
 *     │      └── needs: hambre + sabe que hay reservas ─► goHomeToEat ──┘
 *
 * - explore: deambula siguiendo el rastro de COMIDA; deja rastro de NIDO.
 * - return:  con carga, sigue rastro de NIDO + integración de camino; deja rastro de COMIDA.
 */

export const WORKER_STATES = {
  explore: 'explore',
  collect: 'collect',
  return: 'return',
  goHomeToEat: 'goHomeToEat',
  rest: 'rest',
} as const;

export const STATE_LABELS: Record<string, string> = {
  explore: 'Explorando',
  collect: 'Recolectando',
  return: 'Regresando con alimento',
  goHomeToEat: 'Regresando a comer',
  rest: 'Descansando',
};

const COLLECT_TIMEOUT = 240;
const FOOD_SCAN_PERIOD = 4;

const profile = getCasteProfile('worker');

/** La hormiga está sobre una celda con comida: come si tiene hambre y carga. */
function harvest(ant: Ant, s: SimState): string {
  if (ant.hunger >= HUNGRY) s.colony.recordFieldMeal(eatFromWorld(ant, s.world, s.config.mealSize));
  ant.carrying += s.world.takeFood(ant.x, ant.y, ant.capacity - ant.carrying);
  if (ant.carrying > 0) {
    ant.trailBudget = 1;
    turnAround(ant, s.rng);
    return WORKER_STATES.return;
  }
  return WORKER_STATES.explore;
}

const explore: StateDef<Ant, SimState> = {
  id: WORKER_STATES.explore,
  enter(ant) {
    ant.target = null;
  },
  update(ant, s) {
    // Estar sobre comida tiene prioridad: come allí en vez de volver al nido.
    if (ant.energy >= TIRED && s.world.foodAt(ant.x, ant.y) > 0) return harvest(ant, s);
    const interrupt = needsInterrupt(ant, s);
    if (interrupt) return interrupt;

    if (s.world.isInNest(ant.x, ant.y)) ant.trailBudget = 1;

    if ((ant.stateTicks + ant.id) % FOOD_SCAN_PERIOD === 0) {
      const f = s.world.findNearestFood(ant.x, ant.y, profile.foodSenseRadius);
      if (f) {
        ant.target = { x: f.x, y: f.y, kind: 'food' };
        return WORKER_STATES.collect;
      }
    }

    const followed = !s.rng.chance(profile.explorationBias) && steerByField(ant, s.pheromones.food);
    wander(ant, s.rng, followed ? 0.1 : 0.35);
    moveForward(ant, s.world, profile.speed, s.rng);
    layTrail(ant, s.pheromones.home, s.config.pheromoneDeposit, s.config.trailBudgetDecay);
    return null;
  },
};

const collect: StateDef<Ant, SimState> = {
  id: WORKER_STATES.collect,
  update(ant, s) {
    if (ant.energy >= TIRED && s.world.foodAt(ant.x, ant.y) > 0) return harvest(ant, s);
    const interrupt = needsInterrupt(ant, s);
    if (interrupt) return interrupt;
    const t = ant.target;
    if (!t || s.world.foodAt(t.x, t.y) <= 0 || ant.stateTicks > COLLECT_TIMEOUT) {
      return WORKER_STATES.explore;
    }
    steerToward(ant, t.x, t.y, ant.detourTicks > 0 ? 0.1 : 0.7);
    moveForward(ant, s.world, profile.speed, s.rng);
    layTrail(ant, s.pheromones.home, s.config.pheromoneDeposit, s.config.trailBudgetDecay);
    return null;
  },
  exit(ant) {
    ant.target = null;
  },
};

const returnHome: StateDef<Ant, SimState> = {
  id: WORKER_STATES.return,
  enter(ant, s) {
    ant.target = { x: s.world.nest.x, y: s.world.nest.y, kind: 'nest' };
  },
  update(ant, s) {
    if (ant.energy < TIRED) return WORKER_STATES.rest;
    if (ant.hunger >= 1) s.colony.recordFieldMeal(eatFromCarried(ant, s.config.mealSize));

    if (s.world.isInNest(ant.x, ant.y)) {
      const amount = ant.carrying;
      if (amount > 0) {
        s.colony.store(amount);
        s.events.emit('food:delivered', { antId: ant.id, amount });
        ant.carrying = 0;
      }
      eatAtNest(ant, s);
      ant.trailBudget = 1;
      turnAround(ant, s.rng);
      return WORKER_STATES.explore;
    }
    if (ant.carrying <= 0) return WORKER_STATES.explore; // se comió su carga
    navigateHome(ant, s, profile.speed);
    layTrail(ant, s.pheromones.food, s.config.pheromoneDeposit, s.config.trailBudgetDecay);
    return null;
  },
  exit(ant) {
    ant.target = null;
  },
};

const goHomeToEat: StateDef<Ant, SimState> = {
  id: WORKER_STATES.goHomeToEat,
  enter(ant, s) {
    ant.target = { x: s.world.nest.x, y: s.world.nest.y, kind: 'nest' };
  },
  update(ant, s) {
    if (ant.energy < TIRED) return WORKER_STATES.rest;
    if (s.world.foodAt(ant.x, ant.y) > 0) return harvest(ant, s);
    if (s.world.isInNest(ant.x, ant.y)) {
      eatAtNest(ant, s);
      turnAround(ant, s.rng);
      return WORKER_STATES.explore;
    }
    navigateHome(ant, s, profile.speed);
    return null;
  },
  exit(ant) {
    ant.target = null;
  },
};

const rest = makeRestState(profile, (ant) => (ant.carrying > 0 ? WORKER_STATES.return : WORKER_STATES.explore));

export const workerBehavior = new StateMachine<Ant, SimState>([
  explore,
  collect,
  returnHome,
  goHomeToEat,
  rest,
]);
