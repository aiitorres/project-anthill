import { getCasteProfile } from '../entities/castes.ts';
import type { SimState, System } from '../sim/SimState.ts';

/** Envejecimiento, hambre, gasto de energía y efecto del hambre en la salud. */
export class MetabolismSystem implements System {
  readonly name = 'metabolism';

  update(s: SimState): void {
    const { starvationDamage, healthRegen } = s.config;
    for (const ant of s.ants) {
      if (!ant.alive) continue;
      const p = getCasteProfile(ant.caste);
      ant.age++;
      ant.hunger = Math.min(1, ant.hunger + p.hungerRate);
      if (ant.state !== 'rest') ant.energy = Math.max(0, ant.energy - p.energyDrain);

      if (ant.hunger >= 1) ant.health -= starvationDamage;
      // Una hormiga con salud agotada ya está muerta: la regeneración no la revive.
      else if (ant.hunger < 0.5 && ant.health > 0) ant.health = Math.min(1, ant.health + healthRegen);
    }
  }
}
