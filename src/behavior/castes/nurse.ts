import type { Ant, Target } from '../../entities/Ant.ts';
import type { Brood } from '../../entities/Brood.ts';
import { getCasteProfile } from '../../entities/castes.ts';
import { eatFromColony } from '../../entities/metabolism.ts';
import type { SimState } from '../../sim/SimState.ts';
import { makeRestState, stayInNest, TIRED } from '../common.ts';
import { StateMachine, type StateDef } from '../StateMachine.ts';
import { moveForward, steerToward, wander } from '../steering.ts';

/**
 * Comportamiento de NODRIZA. Trabaja dentro del nido.
 *
 *   tend ── hay larva (o reina) con hambre y reservas ──► feed ── entrega ──► tend
 *     │                                                      (objetivo perdido: devuelve la comida)
 *     └── energía baja ──► rest ──► tend
 *
 * - tend: patrulla el nido; come de las reservas si tiene hambre. Elige la
 *         reina si tiene hambre, o la larva más hambrienta que no atienda ya
 *         otra nodriza; saca comida de las reservas y la lleva en la boca.
 * - feed: camina hasta el objetivo y le da de comer. Lo que sobra vuelve a
 *         las reservas (el alimento se conserva).
 */

export const NURSE_STATES = {
  tend: 'tend',
  feed: 'feed',
  rest: 'rest',
} as const;

export const STATE_LABELS: Record<string, string> = {
  tend: 'Atendiendo el nido',
  feed: 'Alimentando a la cría',
};

/** Hambre de la reina a partir de la cual una nodriza la alimenta. */
export const QUEEN_FEED_AT = 0.4;
/** Hambre de una larva a partir de la cual se la alimenta. */
export const LARVA_FEED_AT = 0.25;
/** Hambre a partir de la cual la nodriza come de las reservas. */
const NURSE_EAT_AT = 0.5;
const FEED_REACH = 0.8;
const SCAN_PERIOD = 3;
const FEED_TIMEOUT = 300;

const profile = getCasteProfile('nurse');

/** Objetivos que ya está atendiendo otra nodriza (clave `tipo:id`). */
function claimedTargets(self: Ant, s: SimState): Set<string> {
  const claimed = new Set<string>();
  for (const a of s.ants) {
    if (a === self || a.caste !== 'nurse' || a.state !== NURSE_STATES.feed || !a.target) continue;
    claimed.add(`${a.target.kind}:${a.target.id}`);
  }
  return claimed;
}

/** Elige a quién alimentar: primero la reina, luego la larva más hambrienta. */
export function pickFeedTarget(self: Ant, s: SimState): Target | null {
  const claimed = claimedTargets(self, s);
  const queenId = s.colony.queenId;
  if (queenId !== null && !claimed.has(`queen:${queenId}`)) {
    const q = s.findAnt(queenId);
    if (q && q.alive && q.hunger >= QUEEN_FEED_AT) return { x: q.x, y: q.y, kind: 'queen', id: q.id };
  }
  let best: Brood | null = null;
  for (const b of s.brood) {
    if (!b.alive || b.stage !== 'larva' || b.hunger < LARVA_FEED_AT) continue;
    if (claimed.has(`larva:${b.id}`)) continue;
    if (!best || b.hunger > best.hunger) best = b;
  }
  return best ? { x: best.x, y: best.y, kind: 'larva', id: best.id } : null;
}

/** Entidad viva a la que apunta el objetivo, o null si ya no existe. */
function resolve(t: Target, s: SimState): { hunger: number; x: number; y: number } | null {
  if (t.id === undefined) return null;
  if (t.kind === 'queen') {
    const q = s.findAnt(t.id);
    return q && q.alive && s.colony.queenId === q.id ? q : null;
  }
  const b = s.findBrood(t.id);
  return b && b.alive && b.stage === 'larva' ? b : null;
}

function mealSizeFor(t: Target, s: SimState): number {
  return t.kind === 'queen' ? s.config.mealSize : s.config.larvaMealSize;
}

function returnLoad(ant: Ant, s: SimState): void {
  s.colony.putBack(ant.carrying);
  ant.carrying = 0;
}

const tend: StateDef<Ant, SimState> = {
  id: NURSE_STATES.tend,
  enter(ant) {
    ant.target = null;
  },
  update(ant, s) {
    if (ant.energy < TIRED) return NURSE_STATES.rest;
    const inNest = s.world.isInNest(ant.x, ant.y);
    if (inNest && ant.hunger >= NURSE_EAT_AT) eatFromColony(ant, s.colony, s.config.mealSize);

    if ((ant.stateTicks + ant.id) % SCAN_PERIOD === 0 && s.colony.foodStored > 0) {
      const t = pickFeedTarget(ant, s);
      if (t) {
        const need = resolve(t, s)!.hunger * mealSizeFor(t, s);
        const load = s.colony.take(Math.min(ant.capacity, need));
        if (load > 0) {
          ant.carrying = load;
          ant.target = t;
          return NURSE_STATES.feed;
        }
      }
    }
    stayInNest(ant, s, 0.6, 0.5);
    wander(ant, s.rng, 0.4);
    moveForward(ant, s.world, profile.speed * 0.5, s.rng);
    return null;
  },
};

const feed: StateDef<Ant, SimState> = {
  id: NURSE_STATES.feed,
  update(ant, s) {
    const t = ant.target;
    const recipient = t ? resolve(t, s) : null;
    if (!t || !recipient || ant.stateTicks > FEED_TIMEOUT) return NURSE_STATES.tend;
    t.x = recipient.x;
    t.y = recipient.y;

    if ((ant.x - t.x) ** 2 + (ant.y - t.y) ** 2 <= FEED_REACH * FEED_REACH) {
      const meal = mealSizeFor(t, s);
      const given = Math.min(ant.carrying, recipient.hunger * meal);
      recipient.hunger = Math.max(0, recipient.hunger - given / meal);
      ant.carrying -= given;
      s.colony.recordCare(given, t.kind === 'queen' ? 'queen' : 'brood');
      if (t.kind === 'larva') s.findBrood(t.id!)!.fed += given;
      return NURSE_STATES.tend;
    }
    steerToward(ant, t.x, t.y, ant.detourTicks > 0 ? 0.1 : 0.6);
    wander(ant, s.rng, 0.05);
    moveForward(ant, s.world, profile.speed, s.rng);
    return null;
  },
  exit(ant, s) {
    // Lo que no se dio (sobrante, objetivo perdido o tiempo agotado) vuelve a las reservas.
    returnLoad(ant, s);
    ant.target = null;
  },
};

const rest = makeRestState(profile, () => NURSE_STATES.tend);

export const nurseBehavior = new StateMachine<Ant, SimState>([tend, feed, rest]);
