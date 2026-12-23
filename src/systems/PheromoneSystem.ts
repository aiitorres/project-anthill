import type { SimState, System } from '../sim/SimState.ts';

/**
 * Evaporación (cada tick) y difusión (cada N ticks) de todos los campos.
 * La evaporación la modula el clima (`environment.evaporationMultiplier`):
 * el calor la acelera y la lluvia lava los rastros. La feromona no se difunde
 * a través de rocas, estanques ni charcos.
 */
export class PheromoneSystem implements System {
  readonly name = 'pheromones';

  update(s: SimState): void {
    const diffuseNow = s.tick % s.config.pheromoneDiffusionInterval === 0;
    const flooded = s.world.floodedCells() > 0;
    for (const field of Object.values(s.pheromones)) {
      field.evaporate(s.environment.evaporationMultiplier);
      if (diffuseNow) {
        field.diffuse(s.world.obstacles);
        if (flooded) field.clearWhere(s.world.flooded);
      }
    }
  }
}
