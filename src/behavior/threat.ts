import { angleTo, wrapAngle } from '../core/math.ts';
import type { Ant } from '../entities/Ant.ts';
import type { CasteProfile } from '../entities/castes.ts';
import type { Predator } from '../entities/Predator.ts';
import { findAnyAnt, inOwnNest, nestOf, pheromonesOf } from '../sim/colonies.ts';
import type { SimState } from '../sim/SimState.ts';
import { travel } from './nestNav.ts';
import type { StateDef } from './StateMachine.ts';
import { moveForward, steerAwayFromField, steerByField, steerToward, wander } from './steering.ts';

/**
 * Percepción de amenazas, alarma, huida y defensa (Fase 5). Las piezas son
 * comunes a todas las colonias: dependen del `colonyId` de la hormiga para
 * elegir su nido y sus feromonas.
 */

export const THREAT_STATES = {
  flee: 'flee',
  guard: 'guard',
  respond: 'respond',
  attack: 'attack',
} as const;

export const THREAT_LABELS: Record<string, string> = {
  flee: 'Huyendo',
  guard: 'Vigilando el nido',
  respond: 'Acudiendo a la alarma',
  attack: 'Atacando',
};

/** Factor de decaimiento por tick del presupuesto de alarma al huir. */
const ALARM_DECAY = 0.985;
/** Ticks sin señal de alarma tras los que una soldado deja de acudir. */
const RESPOND_PATIENCE = 90;
/** Tiempo máximo persiguiendo a un mismo objetivo. */
const ATTACK_TIMEOUT = 900;

export interface ThreatTarget {
  kind: 'predator' | 'enemy';
  id: number;
  x: number;
  y: number;
}

function predatorThreat(s: SimState, x: number, y: number, r: number): Predator | null {
  let best: Predator | null = null;
  let bestD = r * r;
  for (const p of s.predators) {
    if (!p.alive) continue;
    const d = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (d <= bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

/**
 * Amenaza visible más cercana (depredador; y si `enemies`, hormiga de otra
 * colonia). Solo en superficie.
 */
export function nearestThreat(ant: Ant, s: SimState, radius: number, enemies: boolean): ThreatTarget | null {
  if (ant.layer !== 'surface') return null;
  const p = predatorThreat(s, ant.x, ant.y, radius);
  let best: ThreatTarget | null = p ? { kind: 'predator', id: p.id, x: p.x, y: p.y } : null;
  if (!enemies) return best;
  const bestD = best ? (best.x - ant.x) ** 2 + (best.y - ant.y) ** 2 : Infinity;
  const e = s.surfaceIndex.nearest(ant.x, ant.y, radius, (a) => a.colonyId !== ant.colonyId && a.layer === 'surface');
  if (e && (e.x - ant.x) ** 2 + (e.y - ant.y) ** 2 < bestD) best = { kind: 'enemy', id: e.id, x: e.x, y: e.y };
  return best;
}

/** Posición actual de un objetivo de combate, o null si ya no existe (o está fuera de alcance: bajo tierra). */
export function locate(s: SimState, kind: 'predator' | 'enemy' | 'ant', id: number): { x: number; y: number } | null {
  if (kind === 'predator') {
    const p = s.findPredator(id);
    return p && p.alive ? p : null;
  }
  const a = findAnyAnt(s, id);
  return a && a.alive && a.layer === 'surface' ? a : null;
}

/**
 * ¿Debe huir una hormiga no combatiente? Si ve un depredador cerca, o si la
 * alarma de su colonia en su posición supera el umbral. Guarda la amenaza
 * para huir en dirección contraria.
 */
export function senseDanger(ant: Ant, s: SimState): boolean {
  if (ant.layer !== 'surface') return false;
  const p = predatorThreat(s, ant.x, ant.y, s.config.threatSenseWorker);
  if (p) {
    ant.threat = { x: p.x, y: p.y };
    ant.alarmBudget = Math.max(ant.alarmBudget, 0.7);
    return true;
  }
  if (pheromonesOf(s, ant.colonyId).alarm.sample(ant.x, ant.y) >= s.config.alarmFleeThreshold) {
    ant.threat = null;
    return true;
  }
  return false;
}

/** Deja alarma (de su colonia) según su presupuesto y lo decae. */
export function layAlarm(ant: Ant, s: SimState): void {
  if (ant.alarmBudget < 0.02 || ant.layer !== 'surface') return;
  pheromonesOf(s, ant.colonyId).alarm.deposit(ant.x, ant.y, s.config.alarmDeposit * ant.alarmBudget);
  ant.alarmBudget *= ALARM_DECAY;
}

/**
 * Huir: se aleja de la amenaza (o de la alarma) mezclando el rumbo con el
 * del propio nido, y deja un rastro de alarma decreciente. Ese rastro va de
 * la amenaza hacia el nido: así lo siguen las soldados hasta el peligro.
 */
export function makeFleeState(profile: CasteProfile, resume: (ant: Ant, s: SimState) => string): StateDef<Ant, SimState> {
  return {
    id: THREAT_STATES.flee,
    enter(ant) {
      ant.foe = null;
      ant.target = null;
    },
    update(ant, s) {
      if (ant.layer !== 'surface' || ant.stateTicks > s.config.fleeTicks) return resume(ant, s);
      const nest = nestOf(s, ant.colonyId);
      if (ant.threat) {
        const away = wrapAngle(angleTo(ant.threat.x, ant.threat.y, ant.x, ant.y));
        const home = angleTo(ant.x, ant.y, nest.x, nest.y);
        // Rumbo de huida: lejos de la amenaza, inclinado hacia el nido.
        ant.heading = away;
        steerToward(ant, ant.x + Math.cos(home), ant.y + Math.sin(home), 0.3);
      } else if (!steerAwayFromField(ant, pheromonesOf(s, ant.colonyId).alarm)) {
        steerToward(ant, nest.x, nest.y, 0.4);
      }
      if (ant.detourTicks === 0) wander(ant, s.rng, 0.1);
      moveForward(ant, s.world, profile.speed * 1.15, s.rng);
      layAlarm(ant, s);
      return null;
    },
  };
}

export interface DefenderOptions {
  profile: CasteProfile;
  /** Interrupciones por necesidades o clima (id del estado al que ir), o null. */
  needs: (ant: Ant, s: SimState) => string | null;
}

/**
 * Estados de una defensora (soldado), válidos para cualquier colonia:
 *
 *  guard ── ve una amenaza ──► attack ── la abate / la pierde ──► guard
 *    │                           ▲
 *    └── huele alarma ──► respond┘ (sigue el gradiente de alarma)
 *
 * - guard: patrulla alrededor del nido propio (`soldierPatrolRadius`).
 * - respond: sube por el gradiente de alarma hasta encontrar la amenaza.
 * - attack: persigue al objetivo y, al alcanzarlo, entra en combate
 *   (`ant.foe`; el daño lo resuelve CombatSystem). No pasa de `soldierChaseRadius`.
 */
export function makeDefenderStates(opts: DefenderOptions): StateDef<Ant, SimState>[] {
  const { profile, needs } = opts;
  const homeDistance = (ant: Ant, s: SimState) => {
    const n = nestOf(s, ant.colonyId);
    return Math.hypot(ant.x - n.x, ant.y - n.y);
  };
  const engageIfSeen = (ant: Ant, s: SimState): string | null => {
    if ((ant.stateTicks + ant.id) % 3 !== 0) return null;
    const t = nearestThreat(ant, s, s.config.threatSenseSoldier, true);
    if (!t || Math.hypot(t.x - nestOf(s, ant.colonyId).x, t.y - nestOf(s, ant.colonyId).y) > s.config.soldierChaseRadius) {
      return null;
    }
    ant.target = { x: t.x, y: t.y, kind: t.kind, id: t.id };
    return THREAT_STATES.attack;
  };

  const guard: StateDef<Ant, SimState> = {
    id: THREAT_STATES.guard,
    enter(ant) {
      ant.target = null;
      ant.foe = null;
    },
    update(ant, s) {
      const interrupt = needs(ant, s);
      if (interrupt) return interrupt;
      if (ant.layer === 'underground') {
        travel(ant, s, { to: 'surface' }, profile.speed);
        return null;
      }
      const seen = engageIfSeen(ant, s);
      if (seen) return seen;
      if (pheromonesOf(s, ant.colonyId).alarm.sample(ant.x, ant.y) > 0.02) return THREAT_STATES.respond;
      // Patrulla: deambula sin alejarse del nido.
      const n = nestOf(s, ant.colonyId);
      const d = homeDistance(ant, s);
      if (d > s.config.soldierPatrolRadius) steerToward(ant, n.x, n.y, 0.25);
      else if (d < n.radius + 1) steerToward(ant, n.x, n.y, -0.2);
      wander(ant, s.rng, 0.3);
      moveForward(ant, s.world, profile.speed * 0.5, s.rng);
      return null;
    },
  };

  const respond: StateDef<Ant, SimState> = {
    id: THREAT_STATES.respond,
    enter(ant) {
      ant.workTicks = 0;
    },
    update(ant, s) {
      const interrupt = needs(ant, s);
      if (interrupt) return interrupt;
      const seen = engageIfSeen(ant, s);
      if (seen) return seen;
      if (homeDistance(ant, s) > s.config.soldierChaseRadius) return THREAT_STATES.guard;
      if (steerByField(ant, pheromonesOf(s, ant.colonyId).alarm)) ant.workTicks = 0;
      else if (++ant.workTicks > RESPOND_PATIENCE) return THREAT_STATES.guard;
      wander(ant, s.rng, 0.08);
      moveForward(ant, s.world, profile.speed * 1.1, s.rng);
      return null;
    },
  };

  const attack: StateDef<Ant, SimState> = {
    id: THREAT_STATES.attack,
    update(ant, s) {
      // En pleno combate no se interrumpe por cansancio; sí por hambre extrema.
      if (ant.hunger >= 0.95) return needs(ant, s) ?? THREAT_STATES.guard;
      const t = ant.target;
      if (!t || t.id === undefined || (t.kind !== 'predator' && t.kind !== 'enemy')) return THREAT_STATES.guard;
      const pos = locate(s, t.kind, t.id);
      if (!pos || ant.stateTicks > ATTACK_TIMEOUT || homeDistance(ant, s) > s.config.soldierChaseRadius) {
        return pheromonesOf(s, ant.colonyId).alarm.sample(ant.x, ant.y) > 0.02 ? THREAT_STATES.respond : THREAT_STATES.guard;
      }
      t.x = pos.x;
      t.y = pos.y;
      const d = Math.hypot(pos.x - ant.x, pos.y - ant.y);
      if (d <= s.config.engageRange) {
        ant.foe = { kind: t.kind === 'predator' ? 'predator' : 'ant', id: t.id };
        return null;
      }
      steerToward(ant, pos.x, pos.y, ant.detourTicks > 0 ? 0.15 : 0.8);
      moveForward(ant, s.world, profile.speed * 1.15, s.rng);
      return null;
    },
    exit(ant) {
      ant.target = null;
    },
  };

  return [guard, respond, attack];
}

/** ¿Está la hormiga en contacto con su rival de combate? */
export function engagedWith(ant: Ant, s: SimState): { x: number; y: number } | null {
  if (!ant.foe || ant.layer !== 'surface') return null;
  const pos = locate(s, ant.foe.kind, ant.foe.id);
  if (!pos) return null;
  return Math.hypot(pos.x - ant.x, pos.y - ant.y) <= s.config.engageRange * 1.3 ? pos : null;
}

export { inOwnNest };
