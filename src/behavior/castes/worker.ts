import type { Ant } from '../../entities/Ant.ts';
import { getCasteProfile } from '../../entities/castes.ts';
import { needsRemoval, type Corpse } from '../../entities/Corpse.ts';
import { eatFromCarried, eatFromWorld } from '../../entities/metabolism.ts';
import { canForage } from '../../ecosystem/climate.ts';
import { SOIL } from '../../ecosystem/Underground.ts';
import type { SimState } from '../../sim/SimState.ts';
import {
  eatAtStores,
  HUNGRY,
  makeGoHomeToEat,
  makeRestState,
  makeShelterState,
  navigateHome,
  needsInterrupt,
  observeStores,
  recruitTask,
  TIRED,
} from '../common.ts';
import { chamberHere, inNest, loiterIn, travel, type Dest } from '../nestNav.ts';
import { StateMachine, type StateDef } from '../StateMachine.ts';
import { layAlarm, makeFleeState, senseDanger } from '../threat.ts';
import { layTrail, moveForward, steerByField, steerToward, turnAround, wander } from '../steering.ts';

/**
 * Comportamiento de OBRERA: forrajeo y tareas del hormiguero.
 *
 *  explore ── ve comida ──► collect ── llega ──► return ── en el nido ──► store
 *     ▲                                                                    │
 *     └──────────── guarda en el almacén ◄─────────────────────────────────┘
 *                         │ almacenes llenos ──► idle (reserva en el nido)
 *                         │ hace falta excavar ──► dig ⇄ haulSoil
 *                         │ hay cadáveres en el nido ──► undertake → haulCorpse
 *  Interrupciones: rest (energía) y goHomeToEat (hambre).
 *  Lluvia o frío (`canForage`): no sale; si está fuera, shelter → idle.
 *  Depredador a la vista o alarma (`senseDanger`): flee, dejando rastro de
 *  alarma hacia el nido; después retoma lo que hacía.
 *
 * - explore: (en superficie) deambula siguiendo el rastro de COMIDA; deja rastro de NIDO.
 * - return:  con carga, vuelve al nido; deja rastro de COMIDA.
 * - store:   baja al almacén y guarda. Si está lleno, espera allí con la carga.
 * - idle:    con los almacenes llenos no sale a forrajear: espera en el nido
 *            disponible para otras tareas.
 * - dig / haulSoil:      excava una celda del frente y saca la tierra al exterior.
 * - undertake / haulCorpse: lleva un cadáver del nido a la cámara de residuos.
 */

export const WORKER_STATES = {
  explore: 'explore',
  collect: 'collect',
  return: 'return',
  store: 'store',
  idle: 'idle',
  dig: 'dig',
  haulSoil: 'haulSoil',
  undertake: 'undertake',
  haulCorpse: 'haulCorpse',
  goHomeToEat: 'goHomeToEat',
  rest: 'rest',
  shelter: 'shelter',
  flee: 'flee',
} as const;

export const STATE_LABELS: Record<string, string> = {
  explore: 'Explorando',
  collect: 'Recolectando',
  return: 'Regresando con alimento',
  store: 'Guardando en el almacén',
  idle: 'En reserva en el nido',
  dig: 'Excavando',
  haulSoil: 'Sacando tierra',
  undertake: 'Buscando un cadáver',
  haulCorpse: 'Llevando un cadáver',
  goHomeToEat: 'Regresando a comer',
  rest: 'Descansando',
  shelter: 'Resguardándose',
};

const COLLECT_TIMEOUT = 240;
const FOOD_SCAN_PERIOD = 4;
/** Cada cuántos ticks revisa el nido una obrera en reserva. */
const IDLE_CHECK = 60;
/** Obreras como máximo trabajando la misma celda. */
const DIGGERS_PER_CELL = 2;
const TASK_TIMEOUT = 2400;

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

/** Qué hacer al terminar algo dentro del nido: una tarea, reserva o salir. */
function nextInNest(ant: Ant, s: SimState): string {
  const task = recruitTask(ant, s);
  if (task === 'dig') return WORKER_STATES.dig;
  if (task === 'undertake') return WORKER_STATES.undertake;
  return ant.knownStorageFull || !canForage(s.environment, s.config) ? WORKER_STATES.idle : WORKER_STATES.explore;
}

const explore: StateDef<Ant, SimState> = {
  id: WORKER_STATES.explore,
  enter(ant) {
    ant.target = null;
  },
  update(ant, s) {
    const weatherOk = canForage(s.environment, s.config);
    if (ant.layer === 'underground') {
      const interrupt = needsInterrupt(ant, s);
      if (interrupt) return interrupt;
      if (!weatherOk) return WORKER_STATES.idle;
      travel(ant, s, { to: 'surface' }, profile.speed);
      return null;
    }
    // Estar sobre comida tiene prioridad: come allí en vez de volver al nido.
    if (ant.energy >= TIRED && s.world.foodAt(ant.x, ant.y) > 0) return harvest(ant, s);
    const interrupt = needsInterrupt(ant, s);
    if (interrupt) return interrupt;
    if (!weatherOk) return WORKER_STATES.shelter;
    if ((ant.stateTicks + ant.id) % 3 === 0 && senseDanger(ant, s)) return WORKER_STATES.flee;

    if (s.world.isInNest(ant.x, ant.y)) {
      ant.trailBudget = 1;
      if (ant.knownStorageFull) return WORKER_STATES.idle;
    }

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
    if (!canForage(s.environment, s.config)) return WORKER_STATES.shelter;
    if ((ant.stateTicks + ant.id) % 3 === 0 && senseDanger(ant, s)) return WORKER_STATES.flee;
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
    if (ant.carrying <= 0) return WORKER_STATES.explore; // se comió su carga
    if (inNest(ant, s)) return WORKER_STATES.store;
    if ((ant.stateTicks + ant.id) % 3 === 0 && senseDanger(ant, s)) return WORKER_STATES.flee;
    navigateHome(ant, s, profile.speed);
    layTrail(ant, s.pheromones.food, s.config.pheromoneDeposit, s.config.trailBudgetDecay);
    layAlarm(ant, s); // si viene huyendo, prolonga la alarma hasta el nido
    return null;
  },
  exit(ant) {
    ant.target = null;
  },
};

const store: StateDef<Ant, SimState> = {
  id: WORKER_STATES.store,
  update(ant, s) {
    if (ant.energy < TIRED) return WORKER_STATES.rest;
    if (ant.hunger >= 1) s.colony.recordFieldMeal(eatFromCarried(ant, s.config.mealSize));
    const r = travel(ant, s, { to: 'chamber', kind: 'storage' }, profile.speed);
    if (r === 'moving') return null;
    if (ant.carrying > 0) {
      const stored = s.colony.store(ant.carrying);
      if (stored > 0) {
        ant.carrying -= stored;
        if (ant.carrying < 1e-9) ant.carrying = 0;
        s.events.emit('food:delivered', { antId: ant.id, amount: stored });
      }
    }
    eatAtStores(ant, s);
    if (ant.carrying > 0) {
      // Almacenes llenos: espera con la carga hasta que haya sitio.
      if (r === 'arrived') loiterIn(ant, s, 'storage', profile.speed);
      return null;
    }
    ant.trailBudget = 1;
    return nextInNest(ant, s);
  },
};

const idle: StateDef<Ant, SimState> = {
  id: WORKER_STATES.idle,
  enter(ant) {
    ant.target = null;
  },
  update(ant, s) {
    const interrupt = needsInterrupt(ant, s);
    if (interrupt) return interrupt;
    if (inNest(ant, s)) observeStores(ant, s);
    if ((ant.stateTicks + ant.id) % IDLE_CHECK === 0) {
      const task = recruitTask(ant, s);
      if (task === 'dig') return WORKER_STATES.dig;
      if (task === 'undertake') return WORKER_STATES.undertake;
      if (!ant.knownStorageFull && canForage(s.environment, s.config)) return WORKER_STATES.explore;
    }
    const kind = s.underground.completeChambers('rest').length > 0 ? 'rest' : 'storage';
    loiterIn(ant, s, kind, profile.speed);
    return null;
  },
};

// ── Excavación ────────────────────────────────────────────────

/** Celda del frente con hueco (menos de DIGGERS_PER_CELL) más cercana a la hormiga. */
function pickDigCell(ant: Ant, s: SimState): number | null {
  const ug = s.underground;
  const claims = new Map<number, number>();
  for (const a of s.ants) {
    if (a !== ant && a.state === WORKER_STATES.dig && a.target?.kind === 'dig') {
      claims.set(a.target.id!, (claims.get(a.target.id!) ?? 0) + 1);
    }
  }
  const fx = ant.layer === 'underground' ? ant.x : ug.entrance.x;
  const fy = ant.layer === 'underground' ? ant.y : 0;
  let best: number | null = null;
  let bestD = Infinity;
  for (const i of s.nestStatus.frontier) {
    if ((claims.get(i) ?? 0) >= DIGGERS_PER_CELL) continue;
    const c = ug.cellOf(i);
    const d = Math.abs(c.x + 0.5 - fx) + Math.abs(c.y + 0.5 - fy);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

const dig: StateDef<Ant, SimState> = {
  id: WORKER_STATES.dig,
  enter(ant) {
    ant.target = null;
    ant.workTicks = 0;
  },
  update(ant, s) {
    const interrupt = needsInterrupt(ant, s);
    if (interrupt) return interrupt;
    if (ant.stateTicks > TASK_TIMEOUT) return nextInNest(ant, s);
    const ug = s.underground;
    if (!ant.target || ug.cells[ant.target.id!] !== SOIL || ug.plannedFor[ant.target.id!]! < 0) {
      const cell = pickDigCell(ant, s);
      if (cell === null) return ant.layer === 'underground' ? WORKER_STATES.explore : nextInNest(ant, s);
      const c = ug.cellOf(cell);
      ant.target = { x: c.x + 0.5, y: c.y + 0.5, kind: 'dig', id: cell };
      ant.workTicks = 0;
    }
    const cell = ant.target.id!;
    const r = travel(ant, s, { to: 'cell', cell }, profile.speed);
    if (r === 'unreachable') {
      ant.target = null;
      return null;
    }
    if (r === 'moving') return null;
    // Junto a la celda: trabaja (el progreso es de la celda: varias obreras suman).
    ant.heading = Math.atan2(ant.target.y - ant.y, ant.target.x - ant.x);
    ug.digProgress[cell]! += 1;
    if (ug.digProgress[cell]! >= s.config.digTicks) {
      ug.dig(cell);
      s.events.emit('nest:dug', { antId: ant.id, cell });
      ant.cargo = { kind: 'soil' };
      return WORKER_STATES.haulSoil;
    }
    return null;
  },
  exit(ant) {
    ant.target = null;
  },
};

const haulSoil: StateDef<Ant, SimState> = {
  id: WORKER_STATES.haulSoil,
  update(ant, s) {
    if (travel(ant, s, { to: 'surface' }, profile.speed) !== 'arrived') return null;
    // La tierra se deja junto a la entrada (el montículo del hormiguero).
    if (ant.cargo?.kind === 'soil') {
      ant.cargo = null;
      s.colony.soilExcavated++;
    }
    const n = s.nestStatus;
    if (n.frontier.length > 0 && n.diggers <= n.wantedDiggers) return WORKER_STATES.dig;
    return nextInNest(ant, s);
  },
};

// ── Retirada de cadáveres ─────────────────────────────────────

function pickCorpse(ant: Ant, s: SimState): Corpse | null {
  const claimed = new Set<number>();
  for (const a of s.ants) {
    if (a !== ant && a.state === WORKER_STATES.undertake && a.target?.kind === 'corpse') claimed.add(a.target.id!);
  }
  let best: Corpse | null = null;
  let bestD = Infinity;
  for (const c of s.corpses) {
    if (claimed.has(c.id) || !needsRemoval(c, s.world.nest)) continue;
    const d = c.layer === ant.layer ? Math.abs(c.x - ant.x) + Math.abs(c.y - ant.y) : 1000;
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

function corpseDest(c: Corpse, s: SimState): Dest {
  return c.layer === 'surface'
    ? { to: 'surfacePoint', x: c.x, y: c.y }
    : { to: 'cell', cell: s.underground.cellIndex(c.x, c.y), x: c.x, y: c.y };
}

const undertake: StateDef<Ant, SimState> = {
  id: WORKER_STATES.undertake,
  enter(ant) {
    ant.target = null;
  },
  update(ant, s) {
    const interrupt = needsInterrupt(ant, s);
    if (interrupt) return interrupt;
    if (ant.stateTicks > TASK_TIMEOUT) return nextInNest(ant, s);
    let corpse = ant.target ? s.findCorpse(ant.target.id!) : undefined;
    if (!corpse || !needsRemoval(corpse, s.world.nest)) {
      corpse = pickCorpse(ant, s) ?? undefined;
      if (!corpse) return nextInNest(ant, s);
      ant.target = { x: corpse.x, y: corpse.y, kind: 'corpse', id: corpse.id };
    }
    const r = travel(ant, s, corpseDest(corpse, s), profile.speed);
    if (r === 'unreachable') {
      ant.target = null;
      return nextInNest(ant, s);
    }
    if (r === 'moving' || corpse.layer !== ant.layer) return null;
    corpse.carriedBy = ant.id;
    ant.cargo = { kind: 'corpse', id: corpse.id };
    return WORKER_STATES.haulCorpse;
  },
  exit(ant) {
    ant.target = null;
  },
};

const haulCorpse: StateDef<Ant, SimState> = {
  id: WORKER_STATES.haulCorpse,
  update(ant, s) {
    const corpse = ant.cargo?.kind === 'corpse' ? s.findCorpse(ant.cargo.id) : undefined;
    if (!corpse) {
      ant.cargo = null;
      return nextInNest(ant, s);
    }
    const r = travel(ant, s, { to: 'chamber', kind: 'waste' }, profile.speed);
    if (r === 'moving') return null;
    // Llega a residuos (o no hay cámara de residuos: lo suelta donde está).
    corpse.carriedBy = null;
    corpse.layer = ant.layer;
    corpse.x = ant.x;
    corpse.y = ant.y;
    ant.cargo = null;
    if (r === 'arrived' && chamberHere(ant, s, 'waste')) {
      corpse.inWaste = true;
      s.colony.corpsesRemoved++;
      s.events.emit('corpse:removed', { corpseId: corpse.id, antId: ant.id });
    }
    // Si quedan cadáveres por retirar, sigue con el siguiente.
    if (pickCorpse(ant, s)) return WORKER_STATES.undertake;
    return nextInNest(ant, s);
  },
};

const goHomeToEat = makeGoHomeToEat(profile, nextInNest, (ant, s) => harvest(ant, s));

const rest = makeRestState(profile, (ant, s) => {
  if (ant.carrying > 0) return inNest(ant, s) ? WORKER_STATES.store : WORKER_STATES.return;
  if (ant.cargo?.kind === 'soil') return WORKER_STATES.haulSoil;
  if (ant.cargo?.kind === 'corpse') return WORKER_STATES.haulCorpse;
  return inNest(ant, s) ? nextInNest(ant, s) : WORKER_STATES.explore;
});

/** Con lluvia o frío vuelve al nido; ya dentro, pasa a la reserva (idle). */
const shelter = makeShelterState(
  profile,
  (ant, s) => ant.layer === 'underground' || canForage(s.environment, s.config),
  (ant, s) => (canForage(s.environment, s.config) ? WORKER_STATES.explore : WORKER_STATES.idle),
);

/** Huye y después retoma: con carga, vuelve al nido; sin ella, explora. */
const flee = makeFleeState(profile, (ant) => (ant.carrying > 0 ? WORKER_STATES.return : WORKER_STATES.explore));

export const workerBehavior = new StateMachine<Ant, SimState>([
  explore,
  collect,
  returnHome,
  store,
  idle,
  dig,
  haulSoil,
  undertake,
  haulCorpse,
  goHomeToEat,
  rest,
  shelter,
  flee,
]);
