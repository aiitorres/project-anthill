import type { Ant, DeathCause } from '../entities/Ant.ts';
import type { SimState, System } from '../sim/SimState.ts';

/**
 * Detecta muertes de adultos (de todas las colonias), las registra en su
 * colonia y elimina a las hormigas muertas.
 * Si muere la reina, la colonia deja de tener reina (no hay reemplazo).
 * Cada muerte deja un cadáver. Detecta también la extinción: sin adultos ni cría.
 */
export class MortalitySystem implements System {
  readonly name = 'mortality';

  update(s: SimState): void {
    if (this.processDeaths(s, s.ants, s.colony.deaths, true)) s.ants = s.ants.filter((a) => a.alive);
    for (const r of s.rivals) {
      if (this.processDeaths(s, r.ants, r.deaths, false)) r.ants = r.ants.filter((a) => a.alive);
    }

    const c = s.colony;
    const everLived = c.totalDeaths() + c.totalBroodDeaths() > 0;
    if (c.extinctAtTick === null && everLived && s.ants.length === 0 && s.brood.length === 0) {
      c.extinctAtTick = s.tick;
      s.events.emit('colony:extinct', { tick: s.tick });
    }
  }

  /** @returns true si murió alguna. */
  private processDeaths(s: SimState, ants: Ant[], deaths: Record<DeathCause, number>, own: boolean): boolean {
    let removed = false;
    for (const ant of ants) {
      if (!ant.alive) continue;
      let cause: DeathCause | null = null;
      if (ant.health <= 0) cause = ant.harmedBy ?? 'starvation';
      else if (ant.age >= ant.lifespan) cause = 'old_age';
      if (!cause) continue;

      ant.alive = false;
      ant.deathCause = cause;
      ant.foe = null;
      removed = true;
      // La carga cae: en superficie, al suelo; bajo tierra, la recogen las
      // compañeras y vuelve a las reservas. El alimento no desaparece.
      if (ant.carrying > 0) {
        if (ant.layer === 'surface') s.world.addFood(ant.x, ant.y, ant.carrying);
        else s.colony.putBack(ant.carrying);
      }
      ant.carrying = 0;
      this.releaseCargo(s, ant);
      s.addCorpse(ant.caste, ant.layer, ant.x, ant.y);
      deaths[cause]++;
      s.events.emit('ant:died', { antId: ant.id, caste: ant.caste, cause, age: ant.age });
      if (cause === 'combat' || cause === 'predation') {
        s.events.emit('combat:kill', {
          victimId: ant.id,
          victimColony: ant.colonyId,
          killerColony: cause === 'combat' ? ant.lastAttacker : null,
        });
      }
      if (own && s.colony.queenId === ant.id) {
        s.colony.queenId = null;
        s.colony.layProgress = 0;
        s.colony.queenDiedAtTick = s.tick;
        s.events.emit('queen:died', { antId: ant.id, cause, age: ant.age });
      }
    }
    return removed;
  }

  /** Lo que llevaba (huevo, cadáver) queda donde murió; la tierra se pierde. */
  private releaseCargo(s: SimState, ant: Ant): void {
    const cargo = ant.cargo;
    ant.cargo = null;
    if (!cargo) return;
    if (cargo.kind === 'brood') {
      const b = s.findBrood(cargo.id);
      if (b) b.carriedBy = null;
    } else if (cargo.kind === 'corpse') {
      const c = s.findCorpse(cargo.id);
      if (c) {
        c.carriedBy = null;
        c.layer = ant.layer;
        c.x = ant.x;
        c.y = ant.y;
      }
    }
  }
}
