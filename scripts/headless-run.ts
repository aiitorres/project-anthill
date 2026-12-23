/**
 * Ejecuta la simulación sin interfaz e imprime una tabla de evolución.
 * Uso: node --run sim -- [--ticks 36000] [--seed 1337] [--every 1800]
 * Cámaras: R real · C cría · A almacén · D descanso · X residuos (* = excavándose)
 * Muertes: hambre / vejez / intemperie. T: aire / suelo (°C) en el momento de la muestra.
 */
import { parseArgs } from 'node:util';
import { SEASON_LABELS, WEATHER_LABELS } from '../src/ecosystem/climate.ts';
import { Simulation } from '../src/sim/Simulation.ts';

const { values } = parseArgs({
  options: {
    ticks: { type: 'string', default: '36000' },
    seed: { type: 'string', default: '1337' },
    every: { type: 'string', default: '1800' },
  },
});

const ticks = Number(values.ticks);
const every = Number(values.every);
const sim = new Simulation({ seed: Number(values.seed) });

const rows: Record<string, string | number>[] = [];
const t0 = performance.now();
for (let t = 0; t < ticks; t += every) {
  sim.step(Math.min(every, ticks - t));
  const s = sim.stats.latest()!;
  const env = sim.environment;
  rows.push({
    día: sim.day(),
    estación: `${SEASON_LABELS[env.season].slice(0, 3)} ${env.seasonDay}`,
    'T °C': `${env.airTemp.toFixed(0)}/${env.soilTemp.toFixed(0)}`,
    tiempo: WEATHER_LABELS[env.weather].slice(0, 5),
    población: sim.ants.length,
    castas: `O${s.castes.worker ?? 0} N${s.castes.nurse ?? 0} E${s.castes.scout ?? 0} S${s.castes.soldier ?? 0}`,
    reina: sim.colony.queenId !== null ? 'sí' : 'no',
    'cría h/l/p': `${s.eggs}/${s.larvae}/${s.pupae}`,
    huevos: sim.colony.eggsLaid,
    nacim: sim.colony.births,
    'muertes h/v/i/d/c': (['starvation', 'old_age', 'exposure', 'predation', 'combat'] as const).map((k) => sim.colony.deaths[k]).join('/'),
    amenaza: s.threat.toFixed(2),
    arañas: s.predators,
    rival: sim.rivals.map((r) => (r.extinctAtTick === null ? `${r.ants.length}/${r.food.toFixed(0)}` : '†')).join(' ') || '—',
    'muertes cría': sim.colony.totalBroodDeaths(),
    reservas: `${sim.colony.foodStored.toFixed(0)}/${sim.nestStatus.storageCapacity}`,
    cámaras: sim.underground.chambers
      .map((c) => ({ royal: 'R', brood: 'C', storage: 'A', rest: 'D', waste: 'X' })[c.kind] + (c.complete ? '' : '*'))
      .join(''),
    cadáveres: sim.corpses.length,
    'bajo tierra': s.underground,
    'comida mundo': sim.world.totalFood().toFixed(0),
  });
}
const ms = performance.now() - t0;
console.table(rows);
console.log(`${ticks} ticks en ${ms.toFixed(0)} ms (${((ticks / ms) * 1000).toFixed(0)} ticks/s)`);
