import type { SimState, System } from '../sim/SimState.ts';

/**
 * Evaporación y difusión (cada `pheromoneDiffusionInterval` ticks) de todos los campos.
 * La evaporación la modula el clima (`environment.evaporationMultiplier`):
 * el calor la acelera y la lluvia lava los rastros. La feromona no se difunde
 * a través de rocas, estanques ni charcos. Procesa los campos de todas las
 * colonias (la propia y las rivales).
 */
export class PheromoneSystem implements System {
  readonly name = 'pheromones';

  update(s: SimState): void {
    // Evaporación y difusión cada N ticks (evaporación compuesta de N ticks):
    // mismo resultado a una fracción del coste. Los campos vacíos se saltan.
    const n = s.config.pheromoneDiffusionInterval;
    if (s.tick % n !== 0) return;
    const flooded = s.world.floodedCells() > 0;
    const maps = [s.pheromones, ...s.rivals.map((r) => r.pheromones)];
    for (const m of maps) {
      for (const field of Object.values(m)) {
        if (!field.isActive()) continue;
        field.evaporate(s.environment.evaporationMultiplier, n);
        field.diffuse(s.world.obstacles);
        if (flooded) field.clearWhere(s.world.flooded);
      }
    }
  }
}
