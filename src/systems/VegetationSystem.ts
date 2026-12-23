import { SEASON_GROWTH, waterFactor } from '../ecosystem/climate.ts';
import type { Plant } from '../ecosystem/World.ts';
import type { SimState, System } from '../sim/SimState.ts';

/** Unidades que deja caer una planta de una vez (una semilla, un fruto). */
const DROP = 1;
/** Intentos para encontrar una celda libre alrededor de la planta. */
const DROP_ATTEMPTS = 8;

/**
 * Vegetación (Fase 4): la única fuente renovable de alimento. Sustituye a la
 * renovación con tope de la Fase 1.
 *
 * Cada planta acumula producción según:
 *   plantRate × luz × estación (SEASON_GROWTH) × agua (humedad o estanque cerca)
 * y, por cada unidad acumulada, deja caer alimento en una celda libre a su
 * alrededor. Deja de producir si a su alrededor ya hay `plantMaxFood` (nadie
 * lo recoge) o si el mundo supera `maxWorldFood`.
 *
 * De noche y en invierno apenas hay producción: la colonia depende de lo que
 * almacenó. El alimento se crea solo aquí, y se anuncia con `food:spawned`
 * para la contabilidad de masa.
 */
export class VegetationSystem implements System {
  readonly name = 'vegetation';

  update(s: SimState): void {
    const env = s.environment;
    if (env.light <= 0) return;
    const cfg = s.config;
    const base = cfg.plantRate * env.light * SEASON_GROWTH[env.season];
    if (base <= 0) return;
    const worldFull = s.world.totalFood() >= cfg.maxWorldFood;
    for (const plant of s.world.plants) {
      plant.pending += base * waterFactor(env.moisture, plant.nearWater);
      if (plant.pending < DROP) continue;
      plant.pending -= DROP;
      // Radio + 1: una semilla caída a `plantRadius` puede quedar en una celda cuyo centro está algo más lejos.
      if (worldFull || s.world.foodAround(plant.x, plant.y, cfg.plantRadius + 1) >= cfg.plantMaxFood) {
        plant.pending = 0; // sin sitio: la producción se pierde (fruto que no cuaja)
        continue;
      }
      const added = this.drop(s, plant);
      if (added > 0) {
        plant.produced += added;
        s.events.emit('food:spawned', { amount: added });
        s.events.emit('plant:produced', { plantId: plant.id, amount: added });
      }
    }
  }

  private drop(s: SimState, plant: Plant): number {
    const r = s.config.plantRadius;
    for (let i = 0; i < DROP_ATTEMPTS; i++) {
      const a = s.rng.range(0, Math.PI * 2);
      const d = s.rng.range(0.5, r);
      const x = plant.x + Math.cos(a) * d;
      const y = plant.y + Math.sin(a) * d;
      if (s.world.isBlocked(x, y)) continue;
      return s.world.addFood(x, y, DROP);
    }
    return 0;
  }
}
