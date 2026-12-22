/**
 * Ejecuta la simulación sin interfaz e imprime una tabla de evolución.
 * Uso: node --run sim -- [--ticks 36000] [--seed 1337] [--every 1800]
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
    reservas: sim.colony.foodStored.toFixed(1),
    entregado: sim.colony.foodDelivered.toFixed(1),
    'comida mundo': sim.world.totalFood().toFixed(0),
    'muertes hambre': sim.colony.deaths.starvation,
    'muertes vejez': sim.colony.deaths.old_age,
    actividad: Object.entries(s.activity).map(([k, v]) => `${k}:${v}`).join(' '),
  });
}
const ms = performance.now() - t0;
console.table(rows);
console.log(`${ticks} ticks en ${ms.toFixed(0)} ms (${((ticks / ms) * 1000).toFixed(0)} ticks/s)`);
