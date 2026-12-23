/**
 * Ejecuta la simulación sin interfaz e imprime una tabla de evolución.
 * Uso: node --run sim -- [--ticks 36000] [--seed 1337] [--every 1800] [--load partida.anthill.gz] [--save salida.anthill.gz]
 *   --load continúa una partida guardada (desde la interfaz o con --save); --save
 *   guarda la partida al terminar (se abre en la interfaz: Partida → Abrir archivo).
 *   --profile imprime el tiempo de cada sistema del pipeline.
 * Cámaras: R real · C cría · A almacén · D descanso · X residuos (* = excavándose)
 * Muertes: hambre / vejez / intemperie / depredación / combate. T: aire / suelo (°C) en el momento de la muestra.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { SEASON_LABELS, WEATHER_LABELS } from '../src/ecosystem/climate.ts';
import { Simulation } from '../src/sim/Simulation.ts';
import { gunzipText, gzipText } from '../src/sim/snapshot.ts';

const { values } = parseArgs({
  options: {
    ticks: { type: 'string', default: '36000' },
    seed: { type: 'string', default: '1337' },
    every: { type: 'string', default: '1800' },
    load: { type: 'string' },
    save: { type: 'string' },
    profile: { type: 'boolean', default: false },
  },
});

const ticks = Number(values.ticks);
const every = Number(values.every);
const sim = values.load
  ? Simulation.fromSnapshot(JSON.parse(await gunzipText(readFileSync(values.load))))
  : new Simulation({ seed: Number(values.seed) });
if (values.load) console.log(`Partida cargada: semilla ${sim.config.seed}, día ${sim.day()} (tick ${sim.tick}).`);

if (values.profile) sim.enableProfiling();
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
if (sim.profile) {
  const total = [...sim.profile.values()].reduce((a, b) => a + b, 0);
  console.table(
    [...sim.profile]
      .sort((a, b) => b[1] - a[1])
      .map(([name, t]) => ({ sistema: name, ms: Math.round(t), '%': ((t / total) * 100).toFixed(1), 'µs/tick': ((t / ticks) * 1000).toFixed(1) })),
  );
}
if (values.save) {
  const gz = await gzipText(JSON.stringify(sim.toSnapshot()));
  writeFileSync(values.save, gz);
  console.log(`Partida guardada en ${values.save} (${Math.round(gz.length / 1024)} KB, día ${sim.day()}).`);
}
