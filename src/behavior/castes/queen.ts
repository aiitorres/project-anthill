import type { Ant } from '../../entities/Ant.ts';
import { getCasteProfile } from '../../entities/castes.ts';
import { eatFromColony } from '../../entities/metabolism.ts';
import { eggsPerDay } from '../../entities/reproduction.ts';
import { layingFactor } from '../../ecosystem/climate.ts';
import type { SimState } from '../../sim/SimState.ts';
import { RESTED, TIRED } from '../common.ts';
import { chamberHere, loiterIn } from '../nestNav.ts';
import { StateMachine, type StateDef } from '../StateMachine.ts';

/**
 * Comportamiento de la REINA. Vive en la cámara real del hormiguero.
 *
 *   lay ── no puede poner (sin reservas, sin sitio para la cría, hambre, agotada) ──► rest
 *    ▲                                                                                 │
 *    └──────────────────────────── puede volver a poner ───────────────────────────────┘
 *
 * - lay:  acumula progreso de puesta a un ritmo proporcional a las reservas
 *         por adulto; cada huevo cuesta `eggCost` de las reservas y se pone
 *         en la cámara real (las nodrizas lo llevan a una cámara de cría).
 *         No pone si la cría ya llena la capacidad de las cámaras de cría.
 * - Comer: normalmente la alimentan las nodrizas; si su hambre es crítica
 *          (p. ej. no quedan nodrizas), come ella misma de las reservas
 *          (simplificación: representa la trofalaxia con cualquier obrera).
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

const profile = getCasteProfile('queen');

/**
 * Ritmo de puesta actual, en huevos por tick: depende de las reservas y de
 * la temperatura del hormiguero (por debajo de 10 °C no pone: invierno).
 */
export function layRatePerTick(s: SimState): number {
  const base = eggsPerDay(s.colony.foodStored, s.ants.length, s.config);
  return (base * layingFactor(s.environment.soilTemp)) / s.config.ticksPerDay;
}

/** ¿Hay sitio para más cría en las cámaras de cría? */
export function broodHasRoom(s: SimState): boolean {
  return s.brood.length < s.nestStatus.broodCapacity;
}

function canLay(q: Ant, s: SimState): boolean {
  return (
    q.hunger < QUEEN_TOO_HUNGRY &&
    q.energy >= TIRED &&
    s.colony.foodStored >= s.config.eggCost &&
    broodHasRoom(s)
  );
}

function selfFeed(q: Ant, s: SimState): void {
  if (q.hunger >= QUEEN_SELF_FEED) eatFromColony(q, s.colony, s.config.mealSize);
}

/** Pone un huevo a sus pies si las reservas alcanzan. */
function layEgg(q: Ant, s: SimState): boolean {
  if (q.layer !== 'underground' || !s.colony.spendOnEgg(s.config.eggCost)) return false;
  const ug = s.underground;
  // Un poco desplazado, pero en la misma celda (siempre excavada).
  const cx = Math.floor(q.x);
  const cy = Math.floor(q.y);
  const x = cx + s.rng.range(0.15, 0.85);
  const y = cy + s.rng.range(0.15, 0.85);
  const egg = s.addBrood(ug.isDug(cx, cy) ? x : q.x, ug.isDug(cx, cy) ? y : q.y, 'egg');
  s.events.emit('brood:laid', { broodId: egg.id });
  return true;
}

const lay: StateDef<Ant, SimState> = {
  id: QUEEN_STATES.lay,
  update(q, s) {
    selfFeed(q, s);
    if (!canLay(q, s)) return QUEEN_STATES.rest;
    loiterIn(q, s, 'royal', profile.speed);
    if (!chamberHere(q, s, 'royal')) return null; // todavía llegando a la cámara real
    const c = s.colony;
    c.layProgress += layRatePerTick(s);
    while (c.layProgress >= 1 && broodHasRoom(s)) {
      if (!layEgg(q, s)) break;
      c.layProgress -= 1;
    }
    return null;
  },
};

const rest: StateDef<Ant, SimState> = {
  id: QUEEN_STATES.rest,
  update(q, s) {
    selfFeed(q, s);
    if (!chamberHere(q, s, 'royal')) loiterIn(q, s, 'royal', profile.speed);
    q.energy = Math.min(1, q.energy + profile.energyRecovery);
    if (q.energy >= RESTED && canLay(q, s)) return QUEEN_STATES.lay;
    return null;
  },
};

export const queenBehavior = new StateMachine<Ant, SimState>([lay, rest]);
