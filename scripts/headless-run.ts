/**
 * Ejecuta la simulación sin interfaz e imprime una tabla de evolución.
 * Uso: node --run sim -- [--ticks 36000] [--seed 1337] [--every 1800]
 * Cámaras: R real · C cría · A almacén · D descanso · X residuos (* = excavándose)
 */
import { parseArgs } from 'node:util';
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
  rows.push({
    día: sim.day(),
    tick: sim.tick,
    población: sim.ants.length,
    castas: `O${s.castes.worker ?? 0} N${s.castes.nurse ?? 0} E${s.castes.scout ?? 0}`,
    reina: sim.colony.queenId !== null ? 'sí' : 'no',
    'cría h/l/p': `${s.eggs}/${s.larvae}/${s.pupae}`,
    huevos: sim.colony.eggsLaid,
    nacim: sim.colony.births,
    'muertes h/v': `${sim.colony.deaths.starvation}/${sim.colony.deaths.old_age}`,
    'muertes cría': sim.colony.totalBroodDeaths(),
    reservas: `${sim.colony.foodStored.toFixed(0)}/${sim.nestStatus.storageCapacity}`,
    cámaras: sim.underground.chambers
      .map((c) => ({ royal: 'R', brood: 'C', storage: 'A', rest: 'D', waste: 'X' })[c.kind] + (c.complete ? '' : '*'))
      .join(''),
    tierra: sim.colony.soilExcavated,
    cadáveres: `${sim.corpses.length} (${sim.colony.corpsesRemoved} ret.)`,
    'bajo tierra': s.underground,
    'comida mundo': sim.world.totalFood().toFixed(0),
  });
}
const ms = performance.now() - t0;
console.table(rows);
console.log(`${ticks} ticks en ${ms.toFixed(0)} ms (${((ticks / ms) * 1000).toFixed(0)} ticks/s)`);
