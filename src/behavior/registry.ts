import type { Ant } from '../entities/Ant.ts';
import type { Caste } from '../entities/castes.ts';
import type { SimState } from '../sim/SimState.ts';
import type { StateMachine } from './StateMachine.ts';
import { STATE_LABELS as WORKER_LABELS, workerBehavior } from './castes/worker.ts';

/**
 * Registro casta → máquina de estados. Añadir una casta nueva = crear su
 * archivo en `castes/` y registrarlo aquí.
 */
const BEHAVIORS: Partial<Record<Caste, StateMachine<Ant, SimState>>> = {
  worker: workerBehavior,
};

export function getBehavior(caste: Caste): StateMachine<Ant, SimState> {
  const b = BEHAVIORS[caste];
  if (!b) throw new Error(`Casta sin comportamiento implementado: ${caste}`);
  return b;
}

export const STATE_LABELS: Record<string, string> = { ...WORKER_LABELS };
