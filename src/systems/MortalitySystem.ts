import type { DeathCause } from '../entities/Ant.ts';
import type { SimState, System } from '../sim/SimState.ts';

/**
 * Detecta muertes de adultos, las registra y elimina a las hormigas muertas.
 * Si muere la reina, la colonia deja de tener reina (no hay reemplazo).
 * Detecta también la extinción: sin adultos ni cría.
 */
export class MortalitySystem implements System {
  readonly name = 'mortality';

  update(s: SimState): void {
    let removed = false;
    for (const ant of s.ants) {
      if (!ant.alive) continue;
      let cause: DeathCause | null = null;
      if (ant.health <= 0) cause = 'starvation';
      else if (ant.age >= ant.lifespan) cause = 'old_age';
      if (!cause) continue;

      ant.alive = false;
      ant.deathCause = cause;
      removed = true;
      // La carga cae al suelo: el alimento no desaparece del mundo.
      if (ant.carrying > 0) s.world.addFood(ant.x, ant.y, ant.carrying);
      ant.carrying = 0;
      s.colony.deaths[cause]++;
      s.events.emit('ant:died', { antId: ant.id, caste: ant.caste, cause, age: ant.age });
      if (s.colony.queenId === ant.id) {
        s.colony.queenId = null;
        s.colony.layProgress = 0;
        s.colony.queenDiedAtTick = s.tick;
        s.events.emit('queen:died', { antId: ant.id, cause, age: ant.age });
      }
    }
    if (removed) s.ants = s.ants.filter((a) => a.alive);

    const c = s.colony;
    const everLived = c.totalDeaths() + c.totalBroodDeaths() > 0;
    if (c.extinctAtTick === null && everLived && s.ants.length === 0 && s.brood.length === 0) {
      c.extinctAtTick = s.tick;
      s.events.emit('colony:extinct', { tick: s.tick });
    }
  }
}
