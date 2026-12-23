import { observeStores } from '../behavior/common.ts';
import { getRivalBehavior } from '../behavior/castes/rival.ts';
import { inNest } from '../behavior/nestNav.ts';
import { getBehavior } from '../behavior/registry.ts';
import { engagedWith, THREAT_STATES } from '../behavior/threat.ts';
import type { Ant } from '../entities/Ant.ts';
import { forEachAnt, PLAYER_COLONY } from '../sim/colonies.ts';
import type { SimState, System } from '../sim/SimState.ts';

/**
 * Ejecuta la FSM de cada hormiga viva, de todas las colonias (orden estable
 * → determinista).
 *
 * Combate trabado (Fase 5): una hormiga en contacto con su rival (`ant.foe`)
 * no se mueve ni ejecuta su FSM: pelea (el daño lo aplica CombatSystem).
 * Una que no es soldado y está malherida rompe el combate y huye.
 */
export class BehaviorSystem implements System {
  readonly name = 'behavior';

  update(s: SimState): void {
    forEachAnt(s, (ant) => this.tickAnt(s, ant));
  }

  private tickAnt(s: SimState, ant: Ant): void {
    const machine = ant.colonyId === PLAYER_COLONY ? getBehavior(ant.caste) : getRivalBehavior(ant.caste);
    if (ant.foe) {
      const pos = engagedWith(ant, s);
      if (pos) {
        ant.heading = Math.atan2(pos.y - ant.y, pos.x - ant.x);
        if (ant.caste !== 'soldier' && ant.caste !== 'queen' && ant.health < s.config.fleeHealth && machine.has(THREAT_STATES.flee)) {
          ant.foe = null;
          ant.threat = { x: pos.x, y: pos.y };
          machine.transition(ant, THREAT_STATES.flee, s);
        } else {
          ant.stateTicks++;
        }
        return;
      }
      if (ant.caste !== 'soldier') ant.foe = null;
    }
    // Percepción local: dentro del nido la hormiga conoce el estado de los almacenes.
    if (ant.colonyId === PLAYER_COLONY && inNest(ant, s)) observeStores(ant, s);
    machine.tick(ant, s);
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
