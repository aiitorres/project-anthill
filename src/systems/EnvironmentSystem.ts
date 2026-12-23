import { clamp } from '../core/math.ts';
import {
  airTemperature,
  daylight,
  evaporationFactor,
  isExposed,
  nextWeather,
  seasonDayOf,
  seasonOf,
  soilTarget,
  speedFactor,
  yearFractionAt,
} from '../ecosystem/climate.ts';
import { forEachAnt, inOwnNest } from '../sim/colonies.ts';
import type { SimState, System } from '../sim/SimState.ts';

/** Cada cuántos ticks se recalcula la inundación (cambia despacio). */
const FLOOD_INTERVAL = 30;
/** Velocidad a la que una hormiga atrapada en un charco nada hacia la orilla. */
const SWIM_SPEED = 0.25;
/** Radio en el que busca la orilla. */
const SHORE_SEARCH = 8;

/**
 * Primer sistema de cada tick: avanza el reloj ambiental y el clima, y aplica
 * sus efectos directos sobre el mundo y las hormigas.
 *
 * - Reloj: hora del día, día de la estación, estación.
 * - Tiempo: episodios de despejado / nublado / lluvia, sorteados según la estación.
 * - Temperatura del aire (estacional + diaria + tiempo) y del suelo (con inercia).
 * - Humedad del suelo y charcos: la lluvia inunda las hondonadas y las orillas
 *   de los estanques; al encharcarse una celda, su feromona se pierde.
 * - Hormigas en superficie: velocidad según la temperatura del aire; a la
 *   intemperie con tormenta o helada, o atrapadas en un charco, pierden salud.
 *   Bajo tierra, velocidad según la temperatura del suelo.
 */
export class EnvironmentSystem implements System {
  readonly name = 'environment';

  update(s: SimState): void {
    const env = s.environment;
    const cfg = s.config;

    env.dayFraction = (s.tick % cfg.ticksPerDay) / cfg.ticksPerDay;
    env.yearFraction = yearFractionAt(s.tick, cfg);
    const season = seasonOf(env.yearFraction);
    if (season !== env.season) {
      env.season = season;
      s.events.emit('env:season', { season });
    }
    env.seasonDay = seasonDayOf(env.yearFraction, cfg);

    if (--env.weatherTicksLeft <= 0) {
      const w = nextWeather(env.season, cfg, s.rng);
      env.weatherTicksLeft = w.ticks;
      if (w.weather !== env.weather || w.rain !== env.rain) {
        env.weather = w.weather;
        env.rain = w.rain;
        s.events.emit('env:weather', { weather: w.weather, rain: w.rain });
      }
    }

    env.light = daylight(env.dayFraction, env.weather);
    env.airTemp = airTemperature(env.yearFraction, env.dayFraction, env.weather, cfg);
    env.soilTemp += (soilTarget(env.yearFraction, cfg) - env.soilTemp) / (cfg.soilLagDays * cfg.ticksPerDay);
    env.evaporationMultiplier = evaporationFactor(env.airTemp, env.rain, cfg);

    // Humedad: la lluvia la sube; el sol y el calor la secan.
    const drying = 0.00008 * (env.light + Math.max(0, env.airTemp - 15) / 10);
    env.moisture = clamp(env.moisture + env.rain * 0.0015 - drying, 0, 1);
    // Charcos: suben con la lluvia y se drenan poco a poco.
    env.puddleLevel = clamp(env.puddleLevel + env.rain * cfg.puddleRise - cfg.puddleDrain, 0, 1);

    if (s.tick % FLOOD_INTERVAL === 0 && s.world.updateFlooding(env.puddleLevel)) {
      for (const m of [s.pheromones, ...s.rivals.map((r) => r.pheromones)]) {
        for (const field of Object.values(m)) field.clearWhere(s.world.flooded);
      }
      s.events.emit('env:flood', { cells: s.world.floodedCells() });
    }

    this.affectAnts(s);
  }

  private affectAnts(s: SimState): void {
    const env = s.environment;
    const cfg = s.config;
    const surfaceSpeed = speedFactor(env.airTemp);
    const undergroundSpeed = speedFactor(env.soilTemp);
    const exposed = isExposed(env, cfg);
    const world = s.world;
    const anyFlooded = world.floodedCells() > 0;
    forEachAnt(s, (ant) => {
      if (ant.layer === 'underground') {
        ant.speedMul = undergroundSpeed;
        return;
      }
      ant.speedMul = surfaceSpeed;
      const inWater = anyFlooded && world.isWet(ant.x, ant.y);
      if (inWater) this.swimToShore(s, ant);
      // En el nido (la entrada del propio, o el nido rival) se resguarda al instante.
      if ((exposed || inWater) && !inOwnNest(ant, s)) {
        ant.health -= cfg.exposureDamage;
        ant.harmedBy = 'exposure';
      }
    });
  }

  /** La hormiga atrapada por la crecida nada hacia la celda seca más cercana. */
  private swimToShore(s: SimState, ant: { x: number; y: number; heading: number }): void {
    const w = s.world;
    const cx = Math.floor(ant.x);
    const cy = Math.floor(ant.y);
    let best: { x: number; y: number } | null = null;
    let bestD = Infinity;
    for (let dy = -SHORE_SEARCH; dy <= SHORE_SEARCH; dy++) {
      for (let dx = -SHORE_SEARCH; dx <= SHORE_SEARCH; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (w.isBlocked(x, y)) continue;
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = { x: x + 0.5, y: y + 0.5 };
        }
      }
    }
    if (!best) return;
    const ddx = best.x - ant.x;
    const ddy = best.y - ant.y;
    const dist = Math.hypot(ddx, ddy);
    const step = Math.min(SWIM_SPEED, dist);
    if (dist < 1e-6) return;
    ant.heading = Math.atan2(ddy, ddx);
    // Solo nada por agua o tierra firme, nunca a través de la roca.
    const nx = ant.x + (ddx / dist) * step;
    const ny = ant.y + (ddy / dist) * step;
    if (!w.isSolid(nx, ny)) {
      ant.x = nx;
      ant.y = ny;
    }
  }
}
