import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Simulation } from '../src/sim/Simulation.ts';
import { StatsRecorder, type StatSample } from '../src/stats/StatsRecorder.ts';
import { controlledSim } from './helpers.ts';

describe('Metabolismo y mortalidad', () => {
  it('una obrera sin acceso a comida muere de hambre y se registra', () => {
    const sim = controlledSim({ initialColonyFood: 0 });
    const ant = sim.spawnAnt('worker', 10, 10);
    ant.hunger = 0.99;
    const deaths: string[] = [];
    sim.events.on('ant:died', (e) => deaths.push(e.cause));
    sim.step(2000);
    assert.equal(sim.ants.length, 0);
    assert.deepEqual(deaths, ['starvation']);
    assert.equal(sim.colony.deaths.starvation, 1);
  });

  it('muere de vejez al superar su esperanza de vida y suelta su carga', () => {
    const sim = controlledSim();
    const ant = sim.spawnAnt('worker', 10, 10);
    ant.lifespan = 5;
    ant.carrying = 1;
    ant.hunger = 0;
    workerTo(ant, 'rest');
    ant.energy = 0.5;
    sim.step(10);
    assert.equal(sim.colony.deaths.old_age, 1);
    assert.equal(sim.world.totalFood(), 1);
  });

  it('el hambre aumenta, la energía baja y la edad avanza', () => {
    const sim = controlledSim();
    const ant = sim.spawnAnt('worker', 10, 10);
    const { hunger, energy } = ant;
    sim.step(10);
    assert.equal(ant.age, 10);
    assert.ok(ant.hunger > hunger);
    assert.ok(ant.energy < energy);
  });
});

function workerTo(ant: { state: string }, state: string): void {
  ant.state = state;
}

describe('Simulación', () => {
  it('es determinista: misma semilla, mismo resultado', () => {
    const a = new Simulation({ seed: 77 });
    const b = new Simulation({ seed: 77 });
    a.step(1500);
    b.step(1500);
    assert.equal(a.fingerprint(), b.fingerprint());
    assert.notEqual(a.fingerprint(), new Simulation({ seed: 78 }).fingerprint());
  });

  it('el forrajeo emerge: la colonia acumula alimento del entorno', () => {
    const sim = new Simulation({ seed: 2024 });
    const worldBefore = sim.world.totalFood();
    sim.step(6000);
    assert.ok(sim.colony.foodDelivered > 50, `entregado ${sim.colony.foodDelivered}`);
    assert.ok(sim.colony.foodStored > sim.config.initialColonyFood);
    assert.ok(sim.pheromones.food.total() > 0 && sim.pheromones.home.total() > 0);
    assert.ok(sim.world.totalFood() !== worldBefore);
  });

  it('conserva el alimento: mundo + reservas + carga + consumido = constante + generado', () => {
    const sim = new Simulation({ seed: 9 });
    let spawned = 0;
    sim.events.on('food:spawned', (e) => (spawned += e.amount));
    const total = () =>
      sim.world.totalFood() +
      sim.colony.foodStored +
      sim.colony.foodConsumedTotal() +
      sim.ants.reduce((s, a) => s + a.carrying, 0);
    const start = total();
    sim.step(5000);
    assert.ok(Math.abs(total() - start - spawned) < 1e-2, `${total()} vs ${start + spawned}`);
  });

  it('el alimento se renueva pero respeta el tope del mundo', () => {
    const sim = controlledSim({ foodSpawnInterval: 10, maxWorldFood: 100 });
    sim.step(2000);
    const food = sim.world.totalFood();
    assert.ok(food >= 100, `comida ${food}`);
    // Un solo parche puede sobrepasar el tope; nunca se acumulan más tras él.
    assert.ok(food < 100 + 400);
    sim.step(2000);
    assert.equal(sim.world.totalFood(), food);
  });
});

describe('StatsRecorder', () => {
  const sample = (tick: number): StatSample => ({
    tick, population: tick, castes: {}, activity: {}, foodStored: 0, worldFood: 0,
    foodDelivered: 0, births: 0, deaths: 0, carrying: 0,
    brood: 0, eggs: 0, larvae: 0, pupae: 0, eggsLaid: 0, broodDeaths: 0, queenAlive: 0,
    storageCapacity: 0, chambers: 0, dugCells: 0, corpses: 0, underground: 0,
  });

  it('compacta la historia al llenarse, conservando el principio', () => {
    const r = new StatsRecorder(4, 1);
    for (let t = 0; t < 5; t++) r.record(sample(t));
    assert.deepEqual(r.series('population'), [0, 2, 4]);
    assert.equal(r.currentInterval(), 2);
    assert.ok(r.shouldSample(6) && !r.shouldSample(7));
  });

  it('la simulación registra muestras periódicamente', () => {
    const sim = controlledSim({ statsSampleInterval: 10 });
    sim.spawnAnt('worker', 10, 10);
    sim.step(100);
    assert.ok(sim.stats.all().length >= 10);
    assert.equal(sim.stats.latest()!.population, 1);
  });
});
