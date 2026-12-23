import type { Ant, Target } from '../../entities/Ant.ts';
import type { Brood } from '../../entities/Brood.ts';
import { getCasteProfile } from '../../entities/castes.ts';
import type { SimState } from '../../sim/SimState.ts';
import { HUNGRY, makeGoHomeToEat, makeRestState, TIRED } from '../common.ts';
import { chamberHere, loiterIn, travel, type Dest } from '../nestNav.ts';
import { StateMachine, type StateDef } from '../StateMachine.ts';

/**
 * Comportamiento de NODRIZA. Trabaja dentro del hormiguero.
 *
 *   tend ── reina o larva con hambre ──► fetch (almacén) ──► feed ──► tend
 *     │  └─ huevo fuera de las cámaras de cría ──► moveEgg ──────────► tend
 *     └── necesidades ──► rest / goHomeToEat
 *
 * - tend:    espera en una cámara de cría. Elige trabajo: primero la reina si
 *            tiene hambre, luego la larva más hambrienta que no atienda ya
 *            otra nodriza; si no, traslada huevos de la cámara real a una
 *            cámara de cría con sitio.
 * - fetch:   va al almacén y se llena la boca (hasta su capacidad; no se consume aún).
 * - feed:    lleva la comida al objetivo y le da de comer; si le sobra,
 *            sigue con la siguiente larva hambrienta. Lo que queda al final,
 *            o todo si el objetivo desaparece, vuelve a las reservas.
 * - moveEgg: recoge el huevo y lo deja en una cámara de cría.
 */

export const NURSE_STATES = {
  tend: 'tend',
  fetch: 'fetch',
  feed: 'feed',
  moveEgg: 'moveEgg',
  goHomeToEat: 'goHomeToEat',
  rest: 'rest',
} as const;

export const STATE_LABELS: Record<string, string> = {
  tend: 'Atendiendo la cría',
  fetch: 'Buscando alimento en el almacén',
  feed: 'Alimentando a la cría',
  moveEgg: 'Trasladando un huevo',
};

/** Hambre de la reina a partir de la cual una nodriza la alimenta. */
export const QUEEN_FEED_AT = 0.4;
/** Hambre de una larva a partir de la cual se la alimenta. */
export const LARVA_FEED_AT = 0.25;
const FEED_REACH = 0.8;
/** Comida mínima en la boca para seguir alimentando sin volver al almacén. */
const MIN_LEFTOVER = 0.03;
const SCAN_PERIOD = 3;
const JOB_TIMEOUT = 1500;

const profile = getCasteProfile('nurse');
const BUSY: ReadonlySet<string> = new Set([NURSE_STATES.fetch, NURSE_STATES.feed, NURSE_STATES.moveEgg]);

/** Objetivos que ya está atendiendo otra nodriza (clave `tipo:id`). */
function claimedTargets(self: Ant, s: SimState): Set<string> {
  const claimed = new Set<string>();
  for (const a of s.ants) {
    if (a === self || a.caste !== 'nurse' || !BUSY.has(a.state) || !a.target) continue;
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

/** Huevo que hay que llevar a una cámara de cría (si alguna tiene sitio). */
export function pickEggToMove(self: Ant, s: SimState): Target | null {
  const ug = s.underground;
  const broodChambers = ug.completeChambers('brood');
  if (broodChambers.length === 0) return null;
  let inBroodChambers = 0;
  for (const b of s.brood) if (ug.chamberAt(b.x, b.y)?.kind === 'brood') inBroodChambers++;
  if (inBroodChambers >= s.nestStatus.broodCapacity) return null;
  const claimed = claimedTargets(self, s);
  for (const b of s.brood) {
    if (!b.alive || b.stage !== 'egg' || b.carriedBy !== null || claimed.has(`egg:${b.id}`)) continue;
    if (ug.chamberAt(b.x, b.y)?.kind === 'brood') continue;
    return { x: b.x, y: b.y, kind: 'egg', id: b.id };
  }
  return null;
}

/** Entidad viva a la que apunta el objetivo de alimentación, o null. */
function resolveFeed(t: Target, s: SimState): { hunger: number; x: number; y: number; layer?: string } | null {
  if (t.id === undefined) return null;
  if (t.kind === 'queen') {
    const q = s.findAnt(t.id);
    return q && q.alive && s.colony.queenId === q.id && q.layer === 'underground' ? q : null;
  }
  const b = s.findBrood(t.id);
  return b && b.alive && b.stage === 'larva' ? b : null;
}

function mealSizeFor(t: Target, s: SimState): number {
  return t.kind === 'queen' ? s.config.mealSize : s.config.larvaMealSize;
}

function pointDest(x: number, y: number, s: SimState): Dest {
  return { to: 'cell', cell: s.underground.cellIndex(x, y), x, y };
}

function returnLoad(ant: Ant, s: SimState): void {
  s.colony.putBack(ant.carrying);
  ant.carrying = 0;
}

function needs(ant: Ant): string | null {
  if (ant.energy < TIRED) return NURSE_STATES.rest;
  if (ant.hunger >= HUNGRY) return NURSE_STATES.goHomeToEat;
  return null;
}

const tend: StateDef<Ant, SimState> = {
  id: NURSE_STATES.tend,
  enter(ant) {
    ant.target = null;
  },
  update(ant, s) {
    const need = needs(ant);
    if (need) return need;
    if (ant.layer === 'underground' && (ant.stateTicks + ant.id) % SCAN_PERIOD === 0) {
      const feedTarget = s.colony.foodStored > 0 ? pickFeedTarget(ant, s) : null;
      if (feedTarget) {
        ant.target = feedTarget;
        return NURSE_STATES.fetch;
      }
      const egg = pickEggToMove(ant, s);
      if (egg) {
        ant.target = egg;
        return NURSE_STATES.moveEgg;
      }
    }
    const kind = s.underground.completeChambers('brood').length > 0 ? 'brood' : 'royal';
    loiterIn(ant, s, kind, profile.speed);
    return null;
  },
};

const fetch: StateDef<Ant, SimState> = {
  id: NURSE_STATES.fetch,
  update(ant, s) {
    const t = ant.target;
    const recipient = t ? resolveFeed(t, s) : null;
    if (!t || !recipient || ant.stateTicks > JOB_TIMEOUT) return NURSE_STATES.tend;
    const r = travel(ant, s, { to: 'chamber', kind: 'storage' }, profile.speed);
    if (r === 'moving') return null;
    // Se llena la boca: lo que sobre servirá para la siguiente larva.
    ant.carrying = s.colony.take(ant.capacity);
    return ant.carrying > 0 ? NURSE_STATES.feed : NURSE_STATES.tend;
  },
};

const feed: StateDef<Ant, SimState> = {
  id: NURSE_STATES.feed,
  update(ant, s) {
    const t = ant.target;
    const recipient = t ? resolveFeed(t, s) : null;
    if (!t || !recipient || ant.stateTicks > JOB_TIMEOUT) return NURSE_STATES.tend;
    t.x = recipient.x;
    t.y = recipient.y;
    const near = (ant.x - t.x) ** 2 + (ant.y - t.y) ** 2 <= FEED_REACH * FEED_REACH;
    if (!near) {
      if (travel(ant, s, pointDest(t.x, t.y, s), profile.speed) === 'unreachable') return NURSE_STATES.tend;
      return null;
    }
    const meal = mealSizeFor(t, s);
    const given = Math.min(ant.carrying, recipient.hunger * meal);
    recipient.hunger = Math.max(0, recipient.hunger - given / meal);
    ant.carrying -= given;
    s.colony.recordCare(given, t.kind === 'queen' ? 'queen' : 'brood');
    if (t.kind === 'larva') s.findBrood(t.id!)!.fed += given;
    // Con comida en la boca, sigue con la siguiente.
    if (ant.carrying > MIN_LEFTOVER) {
      const next = pickFeedTarget(ant, s);
      if (next) {
        ant.target = next;
        ant.stateTicks = 0;
        return null;
      }
    }
    return NURSE_STATES.tend;
  },
  exit(ant, s) {
    // Lo que no se dio (sobrante, objetivo perdido o tiempo agotado) vuelve a las reservas.
    returnLoad(ant, s);
    ant.target = null;
  },
};

const moveEgg: StateDef<Ant, SimState> = {
  id: NURSE_STATES.moveEgg,
  update(ant, s) {
    const t = ant.target;
    const egg = t ? s.findBrood(t.id!) : undefined;
    if (!t || !egg || !egg.alive || ant.stateTicks > JOB_TIMEOUT) return NURSE_STATES.tend;
    if (ant.cargo?.kind !== 'brood') {
      // Fase 1: ir a por el huevo.
      if (egg.carriedBy !== null) return NURSE_STATES.tend;
      const r = travel(ant, s, pointDest(egg.x, egg.y, s), profile.speed);
      if (r === 'unreachable') return NURSE_STATES.tend;
      if (r === 'moving') return null;
      egg.carriedBy = ant.id;
      ant.cargo = { kind: 'brood', id: egg.id };
      return null;
    }
    // Fase 2: llevarlo a una cámara de cría y dejarlo allí.
    const r = travel(ant, s, { to: 'chamber', kind: 'brood' }, profile.speed);
    if (r === 'moving') return null;
    const here = chamberHere(ant, s, 'brood');
    if (here) {
      // Lo deja un poco hacia el centro de la cámara para no taponar la entrada.
      const k = 0.3 + s.rng.range(0, 0.4);
      const nx = ant.x + (here.cx - ant.x) * k;
      const ny = ant.y + (here.cy - ant.y) * k;
      if (!s.underground.isBlocked(nx, ny)) {
        egg.x = nx;
        egg.y = ny;
      }
    }
    return NURSE_STATES.tend;
  },
  exit(ant, s) {
    if (ant.cargo?.kind === 'brood') {
      const egg = s.findBrood(ant.cargo.id);
      if (egg) {
        egg.carriedBy = null;
        if (ant.layer === 'underground') {
          egg.x = ant.x;
          egg.y = ant.y;
        }
      }
      ant.cargo = null;
    }
    ant.target = null;
  },
};

const goHomeToEat = makeGoHomeToEat(profile, () => NURSE_STATES.tend);
const rest = makeRestState(profile, () => NURSE_STATES.tend);

export const nurseBehavior = new StateMachine<Ant, SimState>([tend, fetch, feed, moveEgg, goHomeToEat, rest]);
