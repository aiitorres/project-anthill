import { observeStores } from '../behavior/common.ts';
import { inNest } from '../behavior/nestNav.ts';
import { getBehavior } from '../behavior/registry.ts';
import type { SimState, System } from '../sim/SimState.ts';

/** Ejecuta la FSM de cada hormiga viva (orden estable → determinista). */
export class BehaviorSystem implements System {
  readonly name = 'behavior';

  update(s: SimState): void {
    for (const ant of s.ants) {
      if (!ant.alive) continue;
      // Percepción local: dentro del nido la hormiga conoce el estado de los almacenes.
      if (inNest(ant, s)) observeStores(ant, s);
      getBehavior(ant.caste).tick(ant, s);
      // Un huevo transportado viaja con su nodriza.
      if (ant.cargo?.kind === 'brood' && ant.layer === 'underground') {
        const b = s.findBrood(ant.cargo.id);
        if (b) {
          b.x = ant.x;
          b.y = ant.y;
        }
      }
    }
  }
}
