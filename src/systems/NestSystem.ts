import { needsRemoval } from '../entities/Corpse.ts';
import { chamberCapacity, chambersNeeded, planChamber } from '../ecosystem/nestPlanner.ts';
import type { NestStatus, SimState, System } from '../sim/SimState.ts';

/** Estado vacío (antes del primer tick). */
export function emptyNestStatus(): NestStatus {
  return {
    storageCapacity: 0,
    broodCapacity: 0,
    restCapacity: 0,
    wasteCapacity: 0,
    frontier: [],
    remainingDigCells: 0,
    diggers: 0,
    wantedDiggers: 0,
    corpsesInNest: 0,
    undertakers: 0,
    wantedUndertakers: 0,
    wasteCorpses: 0,
  };
}

/** Celdas de frente por excavadora deseada (la excavación no se paraleliza más). */
const FRONTIER_PER_DIGGER = 0.5;

/**
 * Hormiguero, al principio de cada tick:
 * 1. Actualiza capacidades (almacenes → `colony.storageCapacity`).
 * 2. Cada `nestPlanInterval` ticks revisa la ocupación y planifica las cámaras
 *    que falten (almacén lleno, cría sin sitio, residuos llenos…).
 * 3. Calcula la demanda de excavadoras y de retiradoras de cadáveres, que las
 *    obreras leen para decidir si se unen a esas tareas.
 */
export class NestSystem implements System {
  readonly name = 'nest';
  private lastVersion = -1;
  private lastChambers = -1;
  private frontier: number[] = [];
  private remaining = 0;
  private completeSeen = new Set<number>();

  /** Al cargar: las cámaras ya terminadas no vuelven a anunciarse. */
  onRestore(s: SimState): void {
    this.completeSeen = new Set(s.underground.chambers.filter((c) => c.complete).map((c) => c.id));
    this.lastVersion = -1;
  }

  update(s: SimState): void {
    const ug = s.underground;
    const cfg = s.config;

    for (const ch of ug.chambers) {
      if (ch.complete && !this.completeSeen.has(ch.id)) {
        this.completeSeen.add(ch.id);
        if (s.tick > 0) s.events.emit('nest:chamberComplete', { chamberId: ch.id, kind: ch.kind });
      }
    }

    let wasteCorpses = 0;
    let corpsesInNest = 0;
    for (const c of s.corpses) {
      if (c.inWaste) wasteCorpses++;
      else if (needsRemoval(c, s.world.nest)) corpsesInNest++;
    }

    if (s.tick % cfg.nestPlanInterval === 0) {
      const usage = { food: s.colony.foodStored, brood: s.brood.length, adults: s.ants.length, wasteCorpses };
      for (const kind of chambersNeeded(ug, usage, cfg)) {
        if (ug.activePlans().length >= cfg.maxActivePlans) break;
        const ch = planChamber(ug, kind, cfg.chamberRadius, s.rng);
        if (ch) s.events.emit('nest:planned', { chamberId: ch.id, kind });
      }
    }

    if (ug.version !== this.lastVersion || ug.chambers.length !== this.lastChambers) {
      this.frontier = ug.digFrontier();
      this.remaining = ug.remainingDigCells();
      this.lastVersion = ug.version;
      this.lastChambers = ug.chambers.length;
    }

    let diggers = 0;
    let undertakers = 0;
    let workers = 0;
    for (const a of s.ants) {
      if (a.caste !== 'worker') continue;
      workers++;
      if (a.state === 'dig' || a.state === 'haulSoil') diggers++;
      else if (a.state === 'undertake' || a.state === 'haulCorpse') undertakers++;
    }

    const storageCapacity = chamberCapacity(ug, 'storage', cfg);
    s.colony.storageCapacity = storageCapacity;
    const maxDiggers = Math.floor(workers * cfg.diggerFraction);
    s.nestStatus = {
      storageCapacity,
      broodCapacity: chamberCapacity(ug, 'brood', cfg),
      restCapacity: chamberCapacity(ug, 'rest', cfg),
      wasteCapacity: chamberCapacity(ug, 'waste', cfg),
      frontier: this.frontier,
      remainingDigCells: this.remaining,
      diggers,
      wantedDiggers: Math.min(maxDiggers, Math.ceil(this.frontier.length / FRONTIER_PER_DIGGER)),
      corpsesInNest,
      undertakers,
      wantedUndertakers: Math.min(cfg.maxUndertakers, corpsesInNest),
      wasteCorpses,
    };
  }
}
