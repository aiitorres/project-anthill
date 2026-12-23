import type { Ant } from '../../entities/Ant.ts';
import { getCasteProfile } from '../../entities/castes.ts';
import { eatFromWorld } from '../../entities/metabolism.ts';
import type { SimState } from '../../sim/SimState.ts';
import { canScout } from '../../ecosystem/climate.ts';
import { HUNGRY, makeGoHomeToEat, makeRestState, makeShelterState, navigateHome, needsInterrupt, TIRED } from '../common.ts';
import { travel } from '../nestNav.ts';
import { StateMachine, type StateDef } from '../StateMachine.ts';
import { makeFleeState, senseDanger } from '../threat.ts';
import { layTrail, moveForward, steerByField, turnAround, wander } from '../steering.ts';

/**
 * Comportamiento de EXPLORADORA. No carga comida: descubre fuentes nuevas
 * y las marca para reclutar obreras.
 *
 *  scout ── fuente SIN rastro de comida ──► report ── llega al nido ──► scout (o a comer)
 *    │  (marca la fuente con feromona)        (deja rastro de comida reforzado)
 *    ├── necesidades ──► rest / goHomeToEat
 *    └── noche, lluvia o frío (`canScout`) ──► shelter (en el nido) ──► scout
 *
 * - scout:  deambula casi sin seguir rastros (alta `explorationBias`) y con
 *           un radio de detección mayor que el de las obreras. Las fuentes
 *           que ya tienen rastro de comida se ignoran: ya son conocidas.
 * - report: vuelve al nido dejando un rastro de comida `scoutMarkBoost`
 *           veces más intenso, que las obreras en `explore` siguen.
 */

export const SCOUT_STATES = {
  scout: 'scout',
  report: 'report',
  goHomeToEat: 'goHomeToEat',
  rest: 'rest',
  shelter: 'shelter',
  flee: 'flee',
} as const;

export const STATE_LABELS: Record<string, string> = {
  scout: 'Explorando territorio',
  report: 'Marcando hallazgo',
};

/** Concentración de rastro de comida a partir de la cual una fuente se considera conocida. */
export const KNOWN_SOURCE_TRAIL = 0.5;
const FOOD_SCAN_PERIOD = 4;

const profile = getCasteProfile('scout');

function eatIfHungryOnFood(ant: Ant, s: SimState): void {
  if (ant.hunger >= HUNGRY && s.world.foodAt(ant.x, ant.y) > 0) {
    s.colony.recordFieldMeal(eatFromWorld(ant, s.world, s.config.mealSize));
  }
}

const scout: StateDef<Ant, SimState> = {
  id: SCOUT_STATES.scout,
  enter(ant) {
    ant.target = null;
  },
  update(ant, s) {
    const interrupt = needsInterrupt(ant, s);
    if (interrupt) return interrupt;
    // Se orienta por la vista: solo sale con luz y buen tiempo.
    if (!canScout(s.environment, s.config)) return SCOUT_STATES.shelter;
    if (ant.layer === 'underground') {
      // Recién eclosionada o tras comer: sale a la superficie.
      travel(ant, s, { to: 'surface' }, profile.speed);
      return null;
    }
    eatIfHungryOnFood(ant, s);
    if (s.world.isInNest(ant.x, ant.y)) ant.trailBudget = 1;
    if ((ant.stateTicks + ant.id) % 3 === 0 && senseDanger(ant, s)) return SCOUT_STATES.flee;

    if ((ant.stateTicks + ant.id) % FOOD_SCAN_PERIOD === 0) {
      const f = s.world.findNearestFood(ant.x, ant.y, profile.foodSenseRadius);
      if (f && s.pheromones.food.sample(f.x, f.y) < KNOWN_SOURCE_TRAIL) {
        // Marca la fuente y vuelve a avisar.
        s.pheromones.food.deposit(f.x, f.y, s.pheromones.food.params.max);
        ant.target = { x: f.x, y: f.y, kind: 'food' };
        ant.trailBudget = 1;
        s.events.emit('food:discovered', { antId: ant.id, x: f.x, y: f.y });
        turnAround(ant, s.rng);
        return SCOUT_STATES.report;
      }
    }

    const followed = !s.rng.chance(profile.explorationBias) && steerByField(ant, s.pheromones.food);
    wander(ant, s.rng, followed ? 0.1 : 0.3);
    moveForward(ant, s.world, profile.speed, s.rng);
    layTrail(ant, s.pheromones.home, s.config.pheromoneDeposit, s.config.trailBudgetDecay);
    return null;
  },
};

const report: StateDef<Ant, SimState> = {
  id: SCOUT_STATES.report,
  update(ant, s) {
    if (ant.energy < TIRED) return SCOUT_STATES.rest;
    // Bajo tierra (p. ej. tras descansar en una cámara) ya está en el nido:
    // el aviso se da por entregado. `navigateHome` solo vale en superficie.
    if (ant.layer === 'underground' || s.world.isInNest(ant.x, ant.y)) {
      // Aviso entregado: el rastro reforzado ya llega hasta el nido.
      ant.target = null;
      ant.trailBudget = 1;
      turnAround(ant, s.rng);
      return ant.hunger >= HUNGRY ? SCOUT_STATES.goHomeToEat : SCOUT_STATES.scout;
    }
    eatIfHungryOnFood(ant, s);
    if ((ant.stateTicks + ant.id) % 3 === 0 && senseDanger(ant, s)) return SCOUT_STATES.flee;
    navigateHome(ant, s, profile.speed);
    layTrail(ant, s.pheromones.food, s.config.pheromoneDeposit * s.config.scoutMarkBoost, s.config.trailBudgetDecay);
    return null;
  },
};

const goHomeToEat = makeGoHomeToEat(
  profile,
  () => SCOUT_STATES.scout,
  (ant, s) => {
    eatIfHungryOnFood(ant, s);
    return ant.hunger < HUNGRY ? SCOUT_STATES.scout : null;
  },
);

/** Si descansó a mitad de un aviso, lo retoma (conserva el objetivo 'food'). */
const rest = makeRestState(profile, (ant) => (ant.target?.kind === 'food' ? SCOUT_STATES.report : SCOUT_STATES.scout));

const shelter = makeShelterState(
  profile,
  (_ant, s) => canScout(s.environment, s.config),
  () => SCOUT_STATES.scout,
);

const flee = makeFleeState(profile, (ant) => (ant.target?.kind === 'food' ? SCOUT_STATES.report : SCOUT_STATES.scout));

export const scoutBehavior = new StateMachine<Ant, SimState>([scout, report, goHomeToEat, rest, shelter, flee]);
