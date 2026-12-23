import { nextStage, stageDuration, type Brood } from '../entities/Brood.ts';
import { allocateCaste, type Census } from '../entities/reproduction.ts';
import type { SimState, System } from '../sim/SimState.ts';

/** Recuento de la colonia para asignar castas (se actualiza al eclosionar). */
export function takeCensus(s: SimState): Census {
  let nurses = 0;
  let scouts = 0;
  for (const a of s.ants) {
    if (!a.alive) continue;
    if (a.caste === 'nurse') nurses++;
    else if (a.caste === 'scout') scouts++;
  }
  let larvae = 0;
  for (const b of s.brood) if (b.alive && b.stage === 'larva') larvae++;
  return {
    adults: s.ants.length,
    nurses,
    scouts,
    larvae,
    queenAlive: s.colony.queenId !== null,
    foodStored: s.colony.foodStored,
  };
}

/**
 * Desarrollo de la cría:
 * - Envejece cada individuo; huevos y pupas solo avanzan de etapa.
 * - Las larvas tienen hambre (las alimentan las nodrizas). En inanición
 *   pierden salud y NO crecen; si la salud llega a 0, mueren.
 * - Al completar la etapa de pupa, eclosiona una adulta cuya casta se decide
 *   según las necesidades de la colonia (umbrales de respuesta).
 */
export class BroodSystem implements System {
  readonly name = 'brood';

  update(s: SimState): void {
    if (s.brood.length === 0) return;
    const cfg = s.config;
    let census: Census | null = null;
    let removed = false;

    for (const b of s.brood) {
      if (!b.alive) continue;
      b.age++;

      if (b.stage === 'larva') {
        b.hunger = Math.min(1, b.hunger + cfg.larvaHungerRate);
        if (b.hunger >= 1) b.health -= cfg.larvaStarvationDamage;
        else if (b.hunger < 0.5 && b.health > 0) b.health = Math.min(1, b.health + cfg.healthRegen);
        if (b.health <= 0) {
          this.kill(s, b);
          removed = true;
          continue;
        }
        if (b.hunger >= 1) continue; // sin alimento no hay crecimiento
      }

      b.stageTicks++;
      if (b.stageTicks < stageDuration(b.stage, cfg)) continue;

      const next = nextStage(b.stage);
      if (next) {
        b.stage = next;
        b.stageTicks = 0;
        b.hunger = next === 'larva' ? 0.2 : 0;
        s.events.emit('brood:stage', { broodId: b.id, stage: next });
        continue;
      }

      // Eclosión: la pupa se convierte en adulta.
      census ??= takeCensus(s);
      const caste = allocateCaste(census, cfg, s.rng);
      const ant = s.spawnAnt(caste, b.x, b.y, true);
      census.adults++;
      if (caste === 'nurse') census.nurses++;
      else if (caste === 'scout') census.scouts++;
      b.alive = false;
      removed = true;
      s.events.emit('brood:eclosed', { broodId: b.id, antId: ant.id, caste });
    }

    if (removed) s.brood = s.brood.filter((b) => b.alive);
  }

  private kill(s: SimState, b: Brood): void {
    b.alive = false;
    b.deathCause = 'starvation';
    s.colony.broodDeaths[b.stage]++;
    s.events.emit('brood:died', { broodId: b.id, stage: b.stage, cause: 'starvation' });
  }
}
