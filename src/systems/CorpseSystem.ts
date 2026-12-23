import type { SimState, System } from '../sim/SimState.ts';

/**
 * Cadáveres: los transportados siguen a quien los lleva y todos se
 * descomponen tras `corpseDecayTicks` (los que se están transportando no).
 */
export class CorpseSystem implements System {
  readonly name = 'corpses';

  update(s: SimState): void {
    if (s.corpses.length === 0) return;
    let removed = false;
    for (const c of s.corpses) {
      c.age++;
      if (c.carriedBy !== null) {
        const carrier = s.findAnt(c.carriedBy);
        if (carrier && carrier.cargo?.kind === 'corpse' && carrier.cargo.id === c.id) {
          c.layer = carrier.layer;
          c.x = carrier.x;
          c.y = carrier.y;
          continue;
        }
        c.carriedBy = null; // el porteador murió o lo soltó
      }
      if (c.age >= s.config.corpseDecayTicks) removed = true;
    }
    if (removed) {
      s.corpses = s.corpses.filter((c) => c.carriedBy !== null || c.age < s.config.corpseDecayTicks);
    }
  }
}
