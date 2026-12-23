import { layingFactor } from '../ecosystem/climate.ts';
import type { SimState, System } from '../sim/SimState.ts';

/**
 * Demografía de las colonias rivales (Fase 5).
 *
 * - Nacimientos: con reservas para pagar `rivalAntCost` y por debajo de
 *   `rivalMaxAnts`, la colonia acumula progreso a `rivalBirthRate` por tick,
 *   escalado por la temperatura del suelo (como la puesta de la reina propia:
 *   en invierno no crece). Cada hormiga nueva cuesta alimento (consumido).
 * - Casta: soldado si hay menos soldados de los deseados (la misma regla que
 *   la colonia propia: `soldierFraction` + `soldierThreatFraction` × amenaza),
 *   si no, obrera.
 * - Extinción: sin hormigas y sin reservas para criar una nueva.
 */
export class RivalSystem implements System {
  readonly name = 'rivals';

  update(s: SimState): void {
    const cfg = s.config;
    const warmth = layingFactor(s.environment.soilTemp);
    for (const r of s.rivals) {
      if (r.extinctAtTick !== null) continue;
      if (r.food >= cfg.rivalAntCost && r.ants.length < cfg.rivalMaxAnts) {
        r.spawnProgress += cfg.rivalBirthRate * warmth;
      }
      while (r.spawnProgress >= 1 && r.food >= cfg.rivalAntCost && r.ants.length < cfg.rivalMaxAnts) {
        r.spawnProgress -= 1;
        r.food -= cfg.rivalAntCost;
        r.consumed += cfg.rivalAntCost;
        const soldiers = r.ants.filter((a) => a.caste === 'soldier').length;
        const wanted = r.ants.length * (cfg.soldierFraction + cfg.soldierThreatFraction * Math.min(1, r.threat));
        const caste = soldiers < wanted ? 'soldier' : 'worker';
        const a = s.rng.range(0, Math.PI * 2);
        const d = s.rng.range(0, r.nest.radius * 0.7);
        s.spawnRivalAnt(r, caste, r.nest.x + Math.cos(a) * d, r.nest.y + Math.sin(a) * d, true);
      }
      if (r.spawnProgress >= 1) r.spawnProgress = 1;
      if (r.ants.length === 0 && r.food < cfg.rivalAntCost) {
        r.extinctAtTick = s.tick;
        s.events.emit('rival:extinct', { colonyId: r.id, tick: s.tick });
      }
    }
  }
}
