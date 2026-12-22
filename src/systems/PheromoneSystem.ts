import type { SimState, System } from '../sim/SimState.ts';

/**
 * Evaporación (cada tick) y difusión (cada N ticks) de todos los campos.
 * `evaporationMultiplier` es el punto de enganche para clima (Fase 4).
 */
export class PheromoneSystem implements System {
  readonly name = 'pheromones';
  evaporationMultiplier = 1;

  update(s: SimState): void {
    const diffuseNow = s.tick % s.config.pheromoneDiffusionInterval === 0;
    for (const field of Object.values(s.pheromones)) {
      field.evaporate(this.evaporationMultiplier);
      if (diffuseNow) field.diffuse(s.world.obstacles);
    }
  }
}
