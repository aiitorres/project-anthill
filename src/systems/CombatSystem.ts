import { getCasteProfile } from '../entities/castes.ts';
import type { Ant } from '../entities/Ant.ts';
import type { Predator } from '../entities/Predator.ts';
import { addThreat, findAnyAnt, forEachAnt, pheromonesOf, PLAYER_COLONY } from '../sim/colonies.ts';
import type { SimState, System } from '../sim/SimState.ts';

/** Cada cuántos ticks se buscan enfrentamientos nuevos entre colonias. */
const ENGAGE_SCAN = 3;

/**
 * Combate cuerpo a cuerpo (Fase 5), después del comportamiento.
 *
 * 1. Enfrentamientos: dos hormigas de colonias distintas en contacto
 *    (`engageRange`) se traban si alguna es soldado o, entre obreras, con
 *    probabilidad `workerAggression`.
 * 2. Daño: cada combatiente inflige `attack` de su casta por tick a su rival;
 *    el daño recibido se multiplica por su `armor` (las soldados, ~la mitad).
 *    Contra un depredador, por `predatorArmor`.
 * 3. Depredadores: el que alcanza a su presa la agarra y le hace
 *    `predatorAttack` por tick; la presa se defiende (su `foe` pasa a ser él).
 * 4. Recibir daño: alarma en el sitio (feromona de su colonia), presupuesto de
 *    alarma para la huida y amenaza percibida para la colonia.
 * 5. Un depredador que llega a salud 0 muere y deja `predatorFood` de
 *    alimento (anunciado con `food:spawned`).
 *
 * La muerte de las hormigas la registra MortalitySystem (causa `combat` o
 * `predation` según `harmedBy`).
 */
export class CombatSystem implements System {
  readonly name = 'combat';

  update(s: SimState): void {
    if (s.tick % ENGAGE_SCAN === 0 && (s.rivals.length > 0)) this.engage(s);
    this.resolveAntFights(s);
    this.resolvePredators(s);
  }

  private engage(s: SimState): void {
    const cfg = s.config;
    forEachAnt(s, (a) => {
      if (a.foe || a.layer !== 'surface' || a.health <= 0) return;
      const enemy = s.surfaceIndex.nearest(
        a.x,
        a.y,
        cfg.engageRange,
        (b) => b.colonyId !== a.colonyId && b.layer === 'surface' && b.health > 0,
      );
      if (!enemy) return;
      const fierce = a.caste === 'soldier' || enemy.caste === 'soldier' || s.rng.chance(cfg.workerAggression);
      if (!fierce) return;
      a.foe = { kind: 'ant', id: enemy.id };
      if (!enemy.foe) enemy.foe = { kind: 'ant', id: a.id };
    });
  }

  private resolveAntFights(s: SimState): void {
    const cfg = s.config;
    const reach = cfg.engageRange * 1.3;
    forEachAnt(s, (a) => {
      const foe = a.foe;
      if (!foe || a.health <= 0) return;
      if (a.layer !== 'surface') {
        a.foe = null;
        return;
      }
      const attack = getCasteProfile(a.caste).attack;
      if (foe.kind === 'predator') {
        const p = s.findPredator(foe.id);
        if (!p || !p.alive) {
          a.foe = null;
          return;
        }
        if (Math.hypot(p.x - a.x, p.y - a.y) > reach) {
          if (a.caste !== 'soldier') a.foe = null; // la soldado lo persigue (behavior)
          return;
        }
        p.health -= attack * cfg.predatorArmor;
        if (p.health <= 0) this.killPredator(s, p, a.colonyId);
        return;
      }
      const b = findAnyAnt(s, foe.id);
      if (!b || !b.alive || b.health <= 0 || b.layer !== 'surface') {
        a.foe = null;
        return;
      }
      if (Math.hypot(b.x - a.x, b.y - a.y) > reach) {
        if (a.caste !== 'soldier') a.foe = null;
        return;
      }
      this.hurt(s, b, attack * getCasteProfile(b.caste).armor, 'combat', a.colonyId);
    });
  }

  private resolvePredators(s: SimState): void {
    const cfg = s.config;
    for (const p of s.predators) {
      if (!p.alive || p.state !== 'hunt' || p.targetId === null) continue;
      const prey = findAnyAnt(s, p.targetId);
      if (!prey || !prey.alive || prey.health <= 0 || prey.layer !== 'surface') continue;
      if (Math.hypot(prey.x - p.x, prey.y - p.y) > cfg.engageRange) continue;
      prey.foe ??= { kind: 'predator', id: p.id };
      prey.threat = { x: p.x, y: p.y };
      const before = prey.health;
      this.hurt(s, prey, cfg.predatorAttack * getCasteProfile(prey.caste).armor, 'predation', null);
      if (before > 0 && prey.health <= 0) p.kills++;
    }
    if (s.predators.some((p) => !p.alive)) s.predators = s.predators.filter((p) => p.alive);
  }

  /** Aplica daño de combate a una hormiga: alarma, amenaza y atribución. */
  private hurt(s: SimState, ant: Ant, damage: number, cause: 'combat' | 'predation', by: number | null): void {
    if (damage <= 0 || ant.health <= 0) return;
    ant.health -= damage;
    ant.harmedBy = cause;
    ant.lastAttacker = by;
    ant.alarmBudget = 1;
    pheromonesOf(s, ant.colonyId).alarm.deposit(ant.x, ant.y, s.config.alarmDeposit);
    addThreat(s, ant.colonyId, damage * s.config.threatGain);
    if (ant.health <= 0 && by === PLAYER_COLONY) s.colony.enemiesKilled++;
  }

  private killPredator(s: SimState, p: Predator, colonyId: number): void {
    p.alive = false;
    p.killedBy = colonyId;
    if (colonyId === PLAYER_COLONY) s.colony.predatorsKilled++;
    // El cuerpo queda como alimento en las celdas libres alrededor.
    const cells: [number, number][] = [];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = Math.floor(p.x) + dx;
        const y = Math.floor(p.y) + dy;
        if (!s.world.isBlocked(x, y)) cells.push([x, y]);
      }
    }
    let added = 0;
    for (const [x, y] of cells) added += s.world.addFood(x, y, s.config.predatorFood / cells.length);
    if (added > 0) s.events.emit('food:spawned', { amount: added });
    s.events.emit('predator:killed', { predatorId: p.id, colonyId });
  }
}
