import type { Ant } from '../../entities/Ant.ts';
import { getCasteProfile } from '../../entities/castes.ts';
import { eatFromColony } from '../../entities/metabolism.ts';
import { eggsPerDay } from '../../entities/reproduction.ts';
import type { SimState } from '../../sim/SimState.ts';
import { RESTED, stayInNest, TIRED } from '../common.ts';
import { StateMachine, type StateDef } from '../StateMachine.ts';
import { moveForward, wander } from '../steering.ts';

/**
 * Comportamiento de la REINA. Nunca sale de la cámara central del nido.
 *
 *   lay ── no puede poner (sin reservas, hambre, agotada) ──► rest
 *    ▲                                                          │
 *    └──────────────── puede volver a poner ────────────────────┘
 *
 * - lay:  acumula progreso de puesta a un ritmo proporcional a las reservas
 *         por adulto; cada huevo cuesta `eggCost` de las reservas.
 * - Comer: normalmente la alimentan las nodrizas; si su hambre es crítica
 *          (p. ej. no quedan nodrizas), come ella misma de las reservas.
 */

export const QUEEN_STATES = {
  lay: 'lay',
  rest: 'rest',
} as const;

export const STATE_LABELS: Record<string, string> = {
  lay: 'Poniendo huevos',
  rest: 'Descansando',
};

/** Hambre a partir de la cual come por su cuenta. */
export const QUEEN_SELF_FEED = 0.85;
/** Con más hambre que esto deja de poner. */
const QUEEN_TOO_HUNGRY = 0.9;
/** Fracción del radio del nido en la que se mueve. */
const CHAMBER = 0.3;

const profile = getCasteProfile('queen');

/** Ritmo de puesta actual de la colonia, en huevos por tick. */
export function layRatePerTick(s: SimState): number {
  return eggsPerDay(s.colony.foodStored, s.ants.length, s.config) / s.config.ticksPerDay;
}

function canLay(q: Ant, s: SimState): boolean {
  return q.hunger < QUEEN_TOO_HUNGRY && q.energy >= TIRED && s.colony.foodStored >= s.config.eggCost;
}

function selfFeed(q: Ant, s: SimState): void {
  if (q.hunger >= QUEEN_SELF_FEED) eatFromColony(q, s.colony, s.config.mealSize);
}

/** Pone un huevo cerca de la reina, dentro del nido, si las reservas alcanzan. */
function layEgg(q: Ant, s: SimState): boolean {
  if (!s.colony.spendOnEgg(s.config.eggCost)) return false;
  const { nest } = s.world;
  const a = s.rng.range(0, Math.PI * 2);
  const r = s.rng.range(0.3, 1.2);
  let x = q.x + Math.cos(a) * r;
  let y = q.y + Math.sin(a) * r;
  const maxR = nest.radius * 0.75;
  const d = Math.hypot(x - nest.x, y - nest.y);
  if (d > maxR) {
    x = nest.x + ((x - nest.x) / d) * maxR;
    y = nest.y + ((y - nest.y) / d) * maxR;
  }
  const egg = s.addBrood(x, y, 'egg');
  s.events.emit('brood:laid', { broodId: egg.id });
  return true;
}

function drift(q: Ant, s: SimState): void {
  stayInNest(q, s, CHAMBER, 0.4);
  wander(q, s.rng, 0.4);
  moveForward(q, s.world, profile.speed, s.rng);
}

const lay: StateDef<Ant, SimState> = {
  id: QUEEN_STATES.lay,
  update(q, s) {
    selfFeed(q, s);
    if (!canLay(q, s)) return QUEEN_STATES.rest;
    const c = s.colony;
    c.layProgress += layRatePerTick(s);
    while (c.layProgress >= 1) {
      if (!layEgg(q, s)) break;
      c.layProgress -= 1;
    }
    drift(q, s);
    return null;
  },
};

const rest: StateDef<Ant, SimState> = {
  id: QUEEN_STATES.rest,
  update(q, s) {
    selfFeed(q, s);
    q.energy = Math.min(1, q.energy + profile.energyRecovery);
    if (q.energy >= RESTED && canLay(q, s)) return QUEEN_STATES.lay;
    return null;
  },
};

export const queenBehavior = new StateMachine<Ant, SimState>([lay, rest]);
