import { nextStage, stageDuration, type Brood, type BroodDeathCause } from '../entities/Brood.ts';
import { allocateCaste, type Census } from '../entities/reproduction.ts';
import { metabolicFactor } from '../ecosystem/climate.ts';
import type { SimState, System } from '../sim/SimState.ts';

/** Recuento de la colonia para asignar castas (se actualiza al eclosionar). */
export function takeCensus(s: SimState): Census {
  let nurses = 0;
  let scouts = 0;
  let soldiers = 0;
  for (const a of s.ants) {
    if (!a.alive) continue;
    if (a.caste === 'nurse') nurses++;
    else if (a.caste === 'scout') scouts++;
    else if (a.caste === 'soldier') soldiers++;
  }
  let larvae = 0;
  for (const b of s.brood) if (b.alive && b.stage === 'larva') larvae++;
  return {
    adults: s.ants.length,
    nurses,
    scouts,
    soldiers,
    threat: s.colony.threat,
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
 * - Temperatura: el desarrollo y el hambre de las larvas escalan con la
 *   temperatura del suelo (con frío, la cría casi se detiene).
 * - Higiene: cada cadáver sin retirar en la misma cámara daña a la cría
 *   (`corpseContaminationDamage` por tick). Por eso se retiran los cadáveres.
 */
export class BroodSystem implements System {
  readonly name = 'brood';

  update(s: SimState): void {
    if (s.brood.length === 0) return;
    const cfg = s.config;
    let census: Census | null = null;
    let removed = false;
    const contamination = this.corpsesPerChamber(s);
    // La cría se desarrolla al ritmo de la temperatura del hormiguero.
    const warmth = metabolicFactor(s.environment.soilTemp);

    for (const b of s.brood) {
      if (!b.alive) continue;
      b.age++;

      if (contamination.size > 0) {
        const ch = s.underground.chamberAt(b.x, b.y);
        const n = ch ? (contamination.get(ch.id) ?? 0) : 0;
        if (n > 0) {
          b.health -= n * cfg.corpseContaminationDamage;
          if (b.health <= 0) {
            this.kill(s, b, 'contamination');
            removed = true;
            continue;
          }
        }
      }

      if (b.stage === 'larva') {
        b.hunger = Math.min(1, b.hunger + cfg.larvaHungerRate * warmth);
        if (b.hunger >= 1) b.health -= cfg.larvaStarvationDamage;
        else if (b.hunger < 0.5 && b.health > 0) b.health = Math.min(1, b.health + cfg.healthRegen);
        if (b.health <= 0) {
          this.kill(s, b, 'starvation');
          removed = true;
          continue;
        }
        if (b.hunger >= 1) continue; // sin alimento no hay crecimiento
      }

      b.stageTicks += warmth;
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
      const ant = s.spawnAnt(caste, b.x, b.y, true, 'underground');
      census.adults++;
      if (caste === 'nurse') census.nurses++;
      else if (caste === 'scout') census.scouts++;
      else if (caste === 'soldier') census.soldiers = (census.soldiers ?? 0) + 1;
      b.alive = false;
      removed = true;
      s.events.emit('brood:eclosed', { broodId: b.id, antId: ant.id, caste });
    }

    if (removed) s.brood = s.brood.filter((b) => b.alive);
  }

  private kill(s: SimState, b: Brood, cause: BroodDeathCause): void {
    b.alive = false;
    b.deathCause = cause;
    s.colony.broodDeaths[b.stage]++;
    if (b.stage === 'larva') s.addCorpse('larva', 'underground', b.x, b.y);
    s.events.emit('brood:died', { broodId: b.id, stage: b.stage, cause });
  }

  /** Cadáveres sin retirar por cámara (id → cantidad). */
  private corpsesPerChamber(s: SimState): Map<number, number> {
    const out = new Map<number, number>();
    for (const c of s.corpses) {
      if (c.inWaste || c.carriedBy !== null || c.layer !== 'underground') continue;
      const ch = s.underground.chamberAt(c.x, c.y);
      if (ch) out.set(ch.id, (out.get(ch.id) ?? 0) + 1);
    }
    return out;
  }
}
