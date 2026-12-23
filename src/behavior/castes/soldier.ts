import type { Ant } from '../../entities/Ant.ts';
import { getCasteProfile } from '../../entities/castes.ts';
import { canForage } from '../../ecosystem/climate.ts';
import type { SimState } from '../../sim/SimState.ts';
import { makeGoHomeToEat, makeRestState, makeShelterState, needsInterrupt } from '../common.ts';
import { StateMachine } from '../StateMachine.ts';
import { makeDefenderStates, THREAT_LABELS, THREAT_STATES } from '../threat.ts';

/**
 * Comportamiento de SOLDADO (colonia propia). No forrajea: defiende.
 *
 *  guard (patrulla el nido) ──► attack / respond (alarma) ──► guard
 *  Necesidades: rest, goHomeToEat (al almacén). Lluvia o frío: shelter.
 *
 * Mandíbulas grandes (`attack` alto) y coraza (`armor` bajo): una soldado
 * aguanta un combate contra un depredador que mataría a una obrera.
 */
export const SOLDIER_STATES = {
  ...THREAT_STATES,
  rest: 'rest',
  goHomeToEat: 'goHomeToEat',
  shelter: 'shelter',
} as const;

export const STATE_LABELS: Record<string, string> = {
  guard: THREAT_LABELS.guard!,
  respond: THREAT_LABELS.respond!,
  attack: THREAT_LABELS.attack!,
};

const profile = getCasteProfile('soldier');

function needs(ant: Ant, s: SimState): string | null {
  const n = needsInterrupt(ant, s);
  if (n) return n;
  if (!canForage(s.environment, s.config)) return SOLDIER_STATES.shelter;
  return null;
}

const defender = makeDefenderStates({ profile, needs });
const rest = makeRestState(profile, () => SOLDIER_STATES.guard);
const goHomeToEat = makeGoHomeToEat(profile, () => SOLDIER_STATES.guard);
const shelter = makeShelterState(
  profile,
  (_ant, s) => canForage(s.environment, s.config),
  () => SOLDIER_STATES.guard,
);

export const soldierBehavior = new StateMachine<Ant, SimState>([...defender, rest, goHomeToEat, shelter]);
