import { getBehavior } from '../behavior/registry.ts';
import type { SimState, System } from '../sim/SimState.ts';

/** Ejecuta la FSM de cada hormiga viva (orden estable → determinista). */
export class BehaviorSystem implements System {
  readonly name = 'behavior';

  update(s: SimState): void {
    for (const ant of s.ants) {
      if (!ant.alive) continue;
      // Percepción local: dentro del nido la hormiga "ve" las reservas.
      if (s.world.isInNest(ant.x, ant.y)) ant.knownNestFood = s.colony.foodStored;
      getBehavior(ant.caste).tick(ant, s);
    }
  }
}
