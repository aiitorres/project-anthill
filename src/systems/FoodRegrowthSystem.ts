import { spawnFoodPatch } from '../ecosystem/worldgen.ts';
import type { SimState, System } from '../sim/SimState.ts';

/**
 * Regla de renovación (Fase 1): cada `foodSpawnInterval` ticks, si el
 * alimento total del mundo está por debajo de `maxWorldFood`, aparece un
 * parche nuevo. El recurso es limitado: nunca supera el tope.
 * En la Fase 4 se sustituirá por producción ligada a vegetación y estación.
 */
export class FoodRegrowthSystem implements System {
  readonly name = 'foodRegrowth';

  update(s: SimState): void {
    if (s.tick === 0 || s.tick % s.config.foodSpawnInterval !== 0) return;
    if (s.world.totalFood() >= s.config.maxWorldFood) return;
    const amount = spawnFoodPatch(s.world, s.rng);
    if (amount > 0) s.events.emit('food:spawned', { amount });
  }
}
