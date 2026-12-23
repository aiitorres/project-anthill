import type { Ant } from '../../entities/Ant.ts';
import { getCasteProfile, type Caste } from '../../entities/castes.ts';
import type { RivalColony } from '../../entities/RivalColony.ts';
import { canForage } from '../../ecosystem/climate.ts';
import { inOwnNest, rivalById } from '../../sim/colonies.ts';
import type { SimState } from '../../sim/SimState.ts';
import { HUNGRY, RESTED, TIRED } from '../common.ts';
import { StateMachine, type StateDef } from '../StateMachine.ts';
import { layTrail, moveForward, steerByField, steerToward, turnAround, wander } from '../steering.ts';
import { layAlarm, makeDefenderStates, makeFleeState, senseDanger, THREAT_STATES } from '../threat.ts';

/**
 * Comportamiento de las hormigas de una COLONIA RIVAL (Fase 5). Viven en
 * superficie: su nido es un punto del mapa (sin hormiguero subterráneo).
 *
 * Obreras rivales:
 *   explore ── comida ──► collect ──► return ── en su nido ──► home ──► explore
 *   Huyen de los depredadores y de su alarma (flee). Con hambre, cansancio,
 *   lluvia o frío se recogen en el nido (home), donde comen de sus reservas.
 * Soldados rivales: los mismos estados de defensa que las propias
 *   (guard/respond/attack), alrededor de su nido.
 *
 * Usan sus propias feromonas: su rastro de nido marca su territorio.
 */
export const RIVAL_STATES = {
  explore: 'explore',
  collect: 'collect',
  return: 'return',
  home: 'home',
  ...THREAT_STATES,
} as const;

export const STATE_LABELS: Record<string, string> = {
  home: 'En su nido',
};

const COLLECT_TIMEOUT = 240;
const FOOD_SCAN_PERIOD = 4;
const MIN_HOME_TICKS = 40;

function colonyOf(ant: Ant, s: SimState): RivalColony {
  const r = rivalById(s, ant.colonyId);
  if (!r) throw new Error(`Hormiga ${ant.id} sin colonia rival ${ant.colonyId}`);
  return r;
}

/** Va en línea recta hacia su nido (rodeando obstáculos). @returns true al llegar. */
function goHome(ant: Ant, s: SimState, speed: number): boolean {
  if (inOwnNest(ant, s)) return true;
  const n = colonyOf(ant, s).nest;
  steerToward(ant, n.x, n.y, ant.detourTicks > 0 ? 0.1 : 0.6);
  moveForward(ant, s.world, speed, s.rng);
  return false;
}

function needsHome(ant: Ant, s: SimState): boolean {
  return ant.hunger >= HUNGRY || ant.energy < TIRED || !canForage(s.environment, s.config);
}

function eatInField(ant: Ant, s: SimState): void {
  if (ant.hunger < HUNGRY) return;
  const meal = s.config.mealSize;
  const eaten = s.world.takeFood(ant.x, ant.y, ant.hunger * meal);
  ant.hunger = Math.max(0, ant.hunger - eaten / meal);
  colonyOf(ant, s).consumed += eaten;
}

function makeStates(caste: Caste): StateDef<Ant, SimState>[] {
  const profile = getCasteProfile(caste);
  const fields = (ant: Ant, s: SimState) => colonyOf(ant, s).pheromones;
  const resumeOut = (ant: Ant) => (caste === 'soldier' ? RIVAL_STATES.guard : ant.carrying > 0 ? RIVAL_STATES.return : RIVAL_STATES.explore);

  const home: StateDef<Ant, SimState> = {
    id: RIVAL_STATES.home,
    enter(ant) {
      ant.target = null;
      ant.foe = null;
    },
    update(ant, s) {
      if (!goHome(ant, s, profile.speed)) return null;
      const c = colonyOf(ant, s);
      if (ant.carrying > 0) {
        c.food += ant.carrying;
        c.foodDelivered += ant.carrying;
        ant.carrying = 0;
      }
      if (ant.hunger > 0.05 && c.food > 0) {
        const want = ant.hunger * s.config.mealSize;
        const eaten = Math.min(want, c.food);
        c.food -= eaten;
        c.consumed += eaten;
        ant.hunger = Math.max(0, ant.hunger - eaten / s.config.mealSize);
      }
      ant.knownNestFood = c.food;
      ant.energy = Math.min(1, ant.energy + profile.energyRecovery);
      // Dentro del nido: se mueve poco.
      steerToward(ant, c.nest.x, c.nest.y, 0.3);
      wander(ant, s.rng, 0.6);
      moveForward(ant, s.world, profile.speed * 0.15, s.rng);
      const ready = ant.stateTicks > MIN_HOME_TICKS && ant.energy >= RESTED && ant.hunger < 0.3;
      // Con el almacén lleno, las obreras no salen a forrajear (las soldados sí patrullan).
      const storeFull = caste !== 'soldier' && c.food >= s.config.rivalStorageCap;
      if (ready && !storeFull && canForage(s.environment, s.config)) return resumeOut(ant);
      return null;
    },
  };

  const flee = makeFleeState(profile, (ant) => resumeOut(ant));

  if (caste === 'soldier') {
    const defender = makeDefenderStates({
      profile,
      needs: (ant, s) => (needsHome(ant, s) ? RIVAL_STATES.home : null),
    });
    return [...defender, home, flee];
  }

  const explore: StateDef<Ant, SimState> = {
    id: RIVAL_STATES.explore,
    enter(ant) {
      ant.target = null;
    },
    update(ant, s) {
      if (s.world.foodAt(ant.x, ant.y) > 0 && ant.energy >= TIRED) {
        eatInField(ant, s);
        ant.carrying += s.world.takeFood(ant.x, ant.y, ant.capacity - ant.carrying);
        if (ant.carrying > 0) {
          ant.trailBudget = 1;
          turnAround(ant, s.rng);
          return RIVAL_STATES.return;
        }
      }
      if (needsHome(ant, s)) return RIVAL_STATES.home;
      if ((ant.stateTicks + ant.id) % 3 === 0 && senseDanger(ant, s)) return RIVAL_STATES.flee;
      if (inOwnNest(ant, s)) ant.trailBudget = 1;
      if ((ant.stateTicks + ant.id) % FOOD_SCAN_PERIOD === 0) {
        const f = s.world.findNearestFood(ant.x, ant.y, profile.foodSenseRadius);
        if (f) {
          ant.target = { x: f.x, y: f.y, kind: 'food' };
          return RIVAL_STATES.collect;
        }
      }
      const followed = !s.rng.chance(profile.explorationBias) && steerByField(ant, fields(ant, s).food);
      wander(ant, s.rng, followed ? 0.1 : 0.35);
      moveForward(ant, s.world, profile.speed, s.rng);
      layTrail(ant, fields(ant, s).home, s.config.pheromoneDeposit, s.config.trailBudgetDecay);
      return null;
    },
  };

  const collect: StateDef<Ant, SimState> = {
    id: RIVAL_STATES.collect,
    update(ant, s) {
      if (s.world.foodAt(ant.x, ant.y) > 0) return RIVAL_STATES.explore; // explore recoge
      if (needsHome(ant, s)) return RIVAL_STATES.home;
      if ((ant.stateTicks + ant.id) % 3 === 0 && senseDanger(ant, s)) return RIVAL_STATES.flee;
      const t = ant.target;
      if (!t || s.world.foodAt(t.x, t.y) <= 0 || ant.stateTicks > COLLECT_TIMEOUT) return RIVAL_STATES.explore;
      steerToward(ant, t.x, t.y, ant.detourTicks > 0 ? 0.1 : 0.7);
      moveForward(ant, s.world, profile.speed, s.rng);
      layTrail(ant, fields(ant, s).home, s.config.pheromoneDeposit, s.config.trailBudgetDecay);
      return null;
    },
    exit(ant) {
      ant.target = null;
    },
  };

  const returnHome: StateDef<Ant, SimState> = {
    id: RIVAL_STATES.return,
    update(ant, s) {
      if (ant.carrying <= 0) return RIVAL_STATES.explore;
      if ((ant.stateTicks + ant.id) % 3 === 0 && senseDanger(ant, s)) return RIVAL_STATES.flee;
      if (goHome(ant, s, profile.speed)) return RIVAL_STATES.home;
      layTrail(ant, fields(ant, s).food, s.config.pheromoneDeposit, s.config.trailBudgetDecay);
      layAlarm(ant, s);
      return null;
    },
  };

  return [explore, collect, returnHome, home, flee];
}

const RIVAL_BEHAVIORS: Partial<Record<Caste, StateMachine<Ant, SimState>>> = {
  worker: new StateMachine<Ant, SimState>(makeStates('worker')),
  soldier: new StateMachine<Ant, SimState>(makeStates('soldier')),
};

export function getRivalBehavior(caste: Caste): StateMachine<Ant, SimState> {
  const b = RIVAL_BEHAVIORS[caste];
  if (!b) throw new Error(`Casta rival sin comportamiento: ${caste}`);
  return b;
}
