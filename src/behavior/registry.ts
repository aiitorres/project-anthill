import type { Ant } from '../entities/Ant.ts';
import type { Caste } from '../entities/castes.ts';
import type { SimState } from '../sim/SimState.ts';
import { STATE_LABELS as NURSE_LABELS, nurseBehavior } from './castes/nurse.ts';
import { STATE_LABELS as QUEEN_LABELS, queenBehavior } from './castes/queen.ts';
import { STATE_LABELS as SCOUT_LABELS, scoutBehavior } from './castes/scout.ts';
import { STATE_LABELS as WORKER_LABELS, workerBehavior } from './castes/worker.ts';
import type { StateMachine } from './StateMachine.ts';

/**
 * Registro casta → máquina de estados. Añadir una casta nueva = crear su
 * archivo en `castes/` y registrarlo aquí.
 */
const BEHAVIORS: Partial<Record<Caste, StateMachine<Ant, SimState>>> = {
  queen: queenBehavior,
  worker: workerBehavior,
  nurse: nurseBehavior,
  scout: scoutBehavior,
};

export function getBehavior(caste: Caste): StateMachine<Ant, SimState> {
  const b = BEHAVIORS[caste];
  if (!b) throw new Error(`Casta sin comportamiento implementado: ${caste}`);
  return b;
}

/**
 * Etiquetas de todos los estados. Los ids compartidos (`rest`,
 * `goHomeToEat`) significan lo mismo en todas las castas.
 */
export const STATE_LABELS: Record<string, string> = {
  ...WORKER_LABELS,
  ...SCOUT_LABELS,
  ...NURSE_LABELS,
  ...QUEEN_LABELS,
};
