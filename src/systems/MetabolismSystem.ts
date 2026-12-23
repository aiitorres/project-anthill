import { getCasteProfile } from '../entities/castes.ts';
import { metabolicFactor } from '../ecosystem/climate.ts';
import { forEachAnt } from '../sim/colonies.ts';
import type { SimState, System } from '../sim/SimState.ts';

/**
 * Envejecimiento, hambre, gasto de energía y efecto del hambre en la salud.
 * Las hormigas son ectotermas: el hambre y el gasto de energía escalan con la
 * temperatura de su capa (aire en superficie, suelo bajo tierra), y también el
 * envejecimiento (edad fisiológica). Con frío consumen menos y viven más: así
 * la colonia pasa el invierno con sus reservas y sin renovar adultas.
 */
export class MetabolismSystem implements System {
  readonly name = 'metabolism';

  update(s: SimState): void {
    const { starvationDamage, healthRegen } = s.config;
    const fSurface = metabolicFactor(s.environment.airTemp);
    const fUnder = metabolicFactor(s.environment.soilTemp);
    forEachAnt(s, (ant) => {
      const p = getCasteProfile(ant.caste);
      const f = ant.layer === 'surface' ? fSurface : fUnder;
      // Edad fisiológica: con frío (letargo) también envejecen más despacio.
      ant.age += f;
      ant.hunger = Math.min(1, ant.hunger + p.hungerRate * f);
      if (ant.state !== 'rest') ant.energy = Math.max(0, ant.energy - p.energyDrain * f);

      if (ant.hunger >= 1) {
        ant.health -= starvationDamage;
        ant.harmedBy = 'starvation';
      }
      // Una hormiga con salud agotada ya está muerta: la regeneración no la revive.
      // En pleno combate tampoco se regenera (si no, anularía el daño de los golpes débiles).
      else if (ant.hunger < 0.5 && ant.health > 0 && ant.foe === null) ant.health = Math.min(1, ant.health + healthRegen);
    });
  }
}
