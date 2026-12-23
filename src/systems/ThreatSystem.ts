import { SpatialIndex } from '../ecosystem/SpatialIndex.ts';
import { moveForward, steerByField, steerToward, wander } from '../behavior/steering.ts';
import { SEASONS, speedFactor } from '../ecosystem/climate.ts';
import type { Predator, PredatorState } from '../entities/Predator.ts';
import { findAnyAnt, forEachAnt, inOwnNest } from '../sim/colonies.ts';
import type { SimState, System } from '../sim/SimState.ts';

/** Cada cuántos ticks busca presa un depredador que merodea. */
const PREY_SCAN = 4;
/** Distancia a un cadáver para empezar a devorarlo. */
const EAT_REACH = 1.6;

/**
 * Amenazas de superficie (Fase 5), antes del comportamiento:
 *
 * 1. Reconstruye `surfaceIndex` con las hormigas de superficie de todas las
 *    colonias (lo usa la caza) y un índice por colonia (`colonyIndexes`: la
 *    percepción y el combate buscan enemigos solo en las demás colonias).
 * 2. Llegada de depredadores: cada `predatorCheckInterval` ticks se sortea
 *    según la estación (en invierno no hay) y si no llueve; entran por un borde.
 * 3. Comportamiento de cada depredador (una araña cazadora):
 *      prowl ── presa a la vista ──► hunt ── la alcanza ──► (combate: la agarra)
 *        ▲                             │ la mata
 *        └──── eat (devora el cadáver) ◄┘
 *    Se marcha (leave) cuando ha comido `predatorAppetite` presas, si está
 *    malherido, si llueve o tras `predatorMaxTicks`. No entra en los nidos.
 * 4. La amenaza percibida por cada colonia decae con el tiempo.
 */
export class ThreatSystem implements System {
  readonly name = 'threats';

  update(s: SimState): void {
    const index = s.surfaceIndex;
    index.clear();
    for (const ci of s.colonyIndexes.values()) ci.clear();
    let lastColony = -1;
    let colonyIndex: SpatialIndex | undefined;
    forEachAnt(s, (a) => {
      if (a.layer !== 'surface') return;
      index.insert(a);
      if (a.colonyId !== lastColony) {
        lastColony = a.colonyId;
        colonyIndex = s.colonyIndexes.get(a.colonyId);
        if (!colonyIndex) s.colonyIndexes.set(a.colonyId, (colonyIndex = new SpatialIndex(s.world.width, s.world.height)));
      }
      colonyIndex!.insert(a);
    });

    this.maybeSpawn(s);
    for (const p of s.predators) if (p.alive) this.updatePredator(s, p);
    if (s.predators.some((p) => !p.alive)) s.predators = s.predators.filter((p) => p.alive);

    const decay = Math.pow(0.5, 1 / (s.config.threatHalfLifeDays * s.config.ticksPerDay));
    s.colony.threat *= decay;
    for (const r of s.rivals) r.threat *= decay;
  }

  private maybeSpawn(s: SimState): void {
    const cfg = s.config;
    if (s.tick === 0 || s.tick % cfg.predatorCheckInterval !== 0) return;
    const chance = cfg.predatorChance[SEASONS.indexOf(s.environment.season)] ?? 0;
    if (chance <= 0 || s.predators.length >= cfg.maxPredators) return;
    if (s.environment.rain >= cfg.rainForageLimit) return;
    if (!s.rng.chance(chance)) return;
    const w = s.world;
    for (let attempt = 0; attempt < 20; attempt++) {
      const side = s.rng.int(0, 4);
      const t = s.rng.next();
      const x = side === 0 ? 1.5 : side === 1 ? w.width - 1.5 : 1.5 + t * (w.width - 3);
      const y = side === 2 ? 1.5 : side === 3 ? w.height - 1.5 : 1.5 + t * (w.height - 3);
      if (w.isBlocked(x, y)) continue;
      const p = s.addPredator(x, y);
      p.heading = Math.atan2(w.nest.y - y, w.nest.x - x);
      return;
    }
  }

  private setState(p: Predator, state: PredatorState): void {
    p.state = state;
    p.stateTicks = 0;
  }

  private updatePredator(s: SimState, p: Predator): void {
    const cfg = s.config;
    p.age++;
    p.stateTicks++;
    p.speedMul = speedFactor(s.environment.airTemp);

    const mustLeave =
      p.health < cfg.predatorFleeHealth ||
      p.age > cfg.predatorMaxTicks ||
      p.eaten >= cfg.predatorAppetite ||
      s.environment.rain >= cfg.rainForageLimit;
    if (mustLeave && p.state !== 'leave' && p.state !== 'eat') {
      p.targetId = null;
      this.setState(p, 'leave');
    }

    switch (p.state) {
      case 'prowl': {
        if ((p.stateTicks + p.id) % PREY_SCAN === 0) {
          const prey = s.surfaceIndex.nearest(p.x, p.y, cfg.predatorSense, (a) => !inOwnNest(a, s));
          if (prey) {
            p.targetId = prey.id;
            this.setState(p, 'hunt');
            return;
          }
        }
        // Merodea donde hay hormigas: sigue el rastro de nido de la colonia propia.
        if (!steerByField(p, s.pheromones.home)) wander(p, s.rng, 0.35);
        else wander(p, s.rng, 0.15);
        moveForward(p, s.world, cfg.predatorSpeed, s.rng);
        return;
      }
      case 'hunt': {
        const prey = p.targetId !== null ? findAnyAnt(s, p.targetId) : undefined;
        if (!prey || !prey.alive) {
          // La presa murió: si hay un cadáver al alcance, lo devora.
          if (this.eatCorpseNearby(s, p)) return;
          p.targetId = null;
          this.setState(p, 'prowl');
          return;
        }
        if (prey.layer !== 'surface' || inOwnNest(prey, s) || p.stateTicks > cfg.predatorHuntTicks) {
          p.targetId = null;
          this.setState(p, 'prowl');
          return;
        }
        const d = Math.hypot(prey.x - p.x, prey.y - p.y);
        if (d <= cfg.engageRange) {
          p.stateTicks = Math.min(p.stateTicks, 1); // agarrada: no se cansa de cazar
          return; // el daño lo aplica CombatSystem
        }
        steerToward(p, prey.x, prey.y, p.detourTicks > 0 ? 0.15 : 0.85);
        moveForward(p, s.world, cfg.predatorHuntSpeed, s.rng);
        return;
      }
      case 'eat': {
        if (p.stateTicks >= cfg.predatorEatTicks) this.setState(p, p.eaten >= cfg.predatorAppetite ? 'leave' : 'prowl');
        return;
      }
      case 'leave': {
        const w = s.world;
        const exits = [
          { x: 0, y: p.y, d: p.x },
          { x: w.width, y: p.y, d: w.width - p.x },
          { x: p.x, y: 0, d: p.y },
          { x: p.x, y: w.height, d: w.height - p.y },
        ];
        const exit = exits.reduce((a, b) => (b.d < a.d ? b : a));
        if (exit.d < 2) {
          p.alive = false;
          s.events.emit('predator:left', { predatorId: p.id, eaten: p.eaten });
          return;
        }
        steerToward(p, exit.x, exit.y, p.detourTicks > 0 ? 0.1 : 0.5);
        moveForward(p, w, cfg.predatorSpeed * 1.2, s.rng);
        return;
      }
    }
  }

  /** Devora un cadáver de superficie cercano (lo hace desaparecer). */
  private eatCorpseNearby(s: SimState, p: Predator): boolean {
    const i = s.corpses.findIndex(
      (c) => c.layer === 'surface' && c.carriedBy === null && Math.hypot(c.x - p.x, c.y - p.y) <= EAT_REACH,
    );
    if (i < 0) return false;
    const eaten = s.corpses[i]!;
    s.corpses = s.corpses.filter((c) => c !== eaten); // reasignar, no splice (ver IdIndex)
    p.eaten++;
    p.targetId = null;
    this.setState(p, 'eat');
    return true;
  }
}
