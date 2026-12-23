import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { NURSE_STATES, nurseBehavior, pickFeedTarget } from '../src/behavior/castes/nurse.ts';
import { WORKER_STATES, workerBehavior } from '../src/behavior/castes/worker.ts';
import { QUEEN_STATES } from '../src/behavior/castes/queen.ts';
import { KNOWN_SOURCE_TRAIL, SCOUT_STATES, scoutBehavior } from '../src/behavior/castes/scout.ts';
import { Rng } from '../src/core/rng.ts';
import {
  allocateCaste,
  casteDemand,
  eggsPerDay,
  responseProbability,
  type Census,
} from '../src/entities/reproduction.ts';
import { makeConfig, type ConfigOverrides } from '../src/sim/config.ts';
import { Simulation } from '../src/sim/Simulation.ts';
import { controlledSim, inChamber } from './helpers.ts';

/** Ciclo de vida acelerado para pruebas de varias generaciones. */
const FAST_LIFE: ConfigOverrides = {
  worldWidth: 100,
  worldHeight: 70,
  rockCount: 4,
  initialFoodPatches: 4,
  maxWorldFood: 900,
  lifespanScale: 0.1, // obreras ~4 días
  eggTicks: 600,
  larvaTicks: 1200,
  pupaTicks: 600,
  queenMaxEggsPerDay: 20,
};

function spawnQueenInRoyal(sim: Simulation) {
  const p = inChamber(sim, 'royal');
  return sim.spawnQueen(p.x, p.y);
}

describe('Cría: desarrollo', () => {
  it('un huevo pasa por larva y pupa y eclosiona como adulta (nacimiento)', () => {
    const sim = controlledSim({ eggTicks: 10, larvaTicks: 20, pupaTicks: 10 });
    const stages: string[] = [];
    const eclosed: string[] = [];
    sim.events.on('brood:stage', (e) => stages.push(e.stage));
    sim.events.on('brood:eclosed', (e) => eclosed.push(e.caste));
    const p = inChamber(sim, 'brood');
    sim.addBrood(p.x, p.y, 'egg');
    sim.step(45);
    assert.deepEqual(stages, ['larva', 'pupa']);
    assert.equal(eclosed.length, 1);
    assert.equal(sim.brood.length, 0);
    assert.equal(sim.ants.length, 1);
    assert.equal(sim.colony.births, 1);
    assert.equal(sim.ants[0]!.layer, 'underground', 'la adulta nace bajo tierra');
  });

  it('una larva sin alimentar deja de crecer y muere de hambre', () => {
    const sim = controlledSim({ larvaHungerRate: 0.01, larvaStarvationDamage: 0.05, larvaTicks: 1e6 });
    const died: string[] = [];
    sim.events.on('brood:died', (e) => died.push(`${e.stage}:${e.cause}`));
    const p = inChamber(sim, 'brood');
    const larva = sim.addBrood(p.x, p.y, 'larva');
    sim.step(81); // ~80 ticks hasta hambre 1
    const frozenAt = larva.stageTicks;
    sim.step(5);
    assert.equal(larva.stageTicks, frozenAt, 'en inanición no se desarrolla');
    sim.step(30);
    assert.deepEqual(died, ['larva:starvation']);
    assert.equal(sim.colony.broodDeaths.larva, 1);
    assert.equal(sim.brood.length, 0);
  });

  it('huevos y pupas no tienen hambre', () => {
    const sim = controlledSim({ eggTicks: 1e6, pupaTicks: 1e6 });
    const p = inChamber(sim, 'brood');
    const egg = sim.addBrood(p.x, p.y, 'egg');
    const pupa = sim.addBrood(p.x, p.y, 'pupa');
    sim.step(500);
    assert.equal(egg.hunger, 0);
    assert.equal(pupa.hunger, 0);
  });
});

describe('Reina', () => {
  it('el ritmo de puesta es proporcional a las reservas por adulto y se satura', () => {
    const cfg = makeConfig();
    const max = cfg.queenMaxEggsPerDay;
    assert.equal(eggsPerDay(0, 10, cfg), 0);
    const half = eggsPerDay(10 * cfg.queenReservePerAnt * 0.5, 10, cfg);
    assert.ok(Math.abs(half - max / 2) < 1e-9, `mitad ${half}`);
    assert.equal(eggsPerDay(1e6, 10, cfg), max);
    // Más adultos con las mismas reservas → menos huevos.
    assert.ok(eggsPerDay(20, 50, cfg) < eggsPerDay(20, 10, cfg));
  });

  it('pone huevos gastando reservas', () => {
    const sim = controlledSim({ initialColonyFood: 100, queenMaxEggsPerDay: 180 }); // 0.1 huevos/tick
    const q = spawnQueenInRoyal(sim);
    q.hunger = 0;
    const laid: number[] = [];
    sim.events.on('brood:laid', (e) => laid.push(e.broodId));
    sim.step(100);
    const c = sim.colony;
    assert.ok(c.eggsLaid >= 9 && c.eggsLaid <= 11, `huevos ${c.eggsLaid}`);
    assert.equal(laid.length, c.eggsLaid);
    assert.equal(sim.brood.length, c.eggsLaid);
    assert.ok(Math.abs(c.eggInvestment - c.eggsLaid * sim.config.eggCost) < 1e-9);
    for (const b of sim.brood) {
      assert.equal(sim.underground.chamberAt(b.x, b.y)?.kind, 'royal', 'los huevos se ponen en la cámara real');
    }
    assert.equal(sim.underground.chamberAt(q.x, q.y)?.kind, 'royal', 'la reina no sale de la cámara real');
  });

  it('sin reservas no pone y descansa', () => {
    const sim = controlledSim({ initialColonyFood: 0, queenMaxEggsPerDay: 180 });
    const q = spawnQueenInRoyal(sim);
    sim.step(300);
    assert.equal(sim.colony.eggsLaid, 0);
    assert.equal(q.state, QUEEN_STATES.rest);
  });

  it('con hambre crítica y sin nodrizas come de las reservas', () => {
    const sim = controlledSim({ initialColonyFood: 10 });
    const q = spawnQueenInRoyal(sim);
    q.hunger = 0.95;
    sim.step(1);
    assert.ok(q.hunger < 0.1);
    assert.ok(sim.colony.foodStored < 10);
  });

  it('al morir, la colonia queda sin reina y deja de haber puesta', () => {
    const sim = controlledSim({ initialColonyFood: 100, queenMaxEggsPerDay: 180 });
    const q = spawnQueenInRoyal(sim);
    const events: number[] = [];
    sim.events.on('queen:died', (e) => events.push(e.antId));
    q.health = 0;
    sim.step(1);
    assert.deepEqual(events, [q.id]);
    assert.equal(sim.colony.queenId, null);
    assert.equal(sim.queen(), undefined);
    sim.step(200);
    assert.equal(sim.colony.eggsLaid, 0);
  });
});

describe('Nodriza', () => {
  it('va al almacén por comida y alimenta a la larva más hambrienta', () => {
    const sim = controlledSim({ initialColonyFood: 10 });
    const p = inChamber(sim, 'brood');
    const larva = sim.addBrood(p.x, p.y, 'larva');
    larva.hunger = 0.8;
    const n = inChamber(sim, 'brood', 0.7);
    const nurse = sim.spawnAnt('nurse', n.x, n.y, false, 'underground');
    nurse.hunger = 0;
    let visitedStorage = false;
    let fedAt = -1;
    for (let i = 0; i < 1500 && fedAt < 0; i++) {
      if (sim.underground.chamberAt(nurse.x, nurse.y)?.kind === 'storage') visitedStorage = true;
      sim.step();
      if (larva.hunger < 0.2) fedAt = i;
    }
    assert.ok(fedAt >= 0, `hambre de la larva ${larva.hunger}`);
    assert.ok(visitedStorage, 'la comida sale del almacén');
    assert.ok(sim.colony.careFed.brood > 0);
    assert.ok(larva.fed > 0);
    sim.step(2);
    assert.equal(nurse.carrying, 0, 'no se queda con comida tras alimentar');
    assert.equal(nurse.layer, 'underground', 'la nodriza permanece en el hormiguero');
    assert.ok(Math.abs(sim.colony.foodStored + sim.colony.careFed.brood - 10) < 1e-9, 'lo sobrante vuelve al almacén');
  });

  it('alimenta a la reina cuando tiene hambre', () => {
    const sim = controlledSim({ initialColonyFood: 10, queenMaxEggsPerDay: 0 });
    const q = spawnQueenInRoyal(sim);
    q.hunger = 0.5; // por encima de QUEEN_FEED_AT, lejos de su umbral para comer sola
    const n = inChamber(sim, 'brood');
    const nurse = sim.spawnAnt('nurse', n.x, n.y, false, 'underground');
    nurse.hunger = 0;
    for (let i = 0; i < 1500 && q.hunger > 0.2; i++) sim.step();
    assert.ok(q.hunger <= 0.2, `hambre de la reina ${q.hunger}`);
    assert.ok(sim.colony.careFed.queen > 0, 'la alimentó la nodriza');
  });

  it('dos nodrizas no atienden a la misma larva', () => {
    const sim = controlledSim({ initialColonyFood: 10 });
    const p = inChamber(sim, 'brood');
    const a = sim.addBrood(p.x, p.y, 'larva');
    const b = sim.addBrood(p.x, p.y, 'larva');
    a.hunger = 0.9;
    b.hunger = 0.6;
    const n1 = sim.spawnAnt('nurse', p.x, p.y, false, 'underground');
    const n2 = sim.spawnAnt('nurse', p.x, p.y, false, 'underground');
    n1.target = { x: a.x, y: a.y, kind: 'larva', id: a.id };
    n1.state = NURSE_STATES.feed;
    assert.equal(pickFeedTarget(n2, sim)?.id, b.id);
  });

  it('si la larva desaparece, devuelve la comida a las reservas', () => {
    const sim = controlledSim({ initialColonyFood: 10 });
    const p = inChamber(sim, 'brood');
    const larva = sim.addBrood(p.x, p.y, 'larva');
    larva.hunger = 1;
    const nurse = sim.spawnAnt('nurse', p.x, p.y, false, 'underground');
    nurse.hunger = 0;
    nurse.stateTicks = 3 - (nurse.id % 3) - 1; // fuerza el escaneo en este tick
    nurseBehavior.tick(nurse, sim);
    assert.equal(nurse.state, NURSE_STATES.fetch);
    assert.equal(nurse.target?.id, larva.id);
    for (let i = 0; i < 1000 && nurse.state === NURSE_STATES.fetch; i++) nurseBehavior.tick(nurse, sim);
    assert.equal(nurse.state, NURSE_STATES.feed);
    assert.ok(nurse.carrying > 0 && sim.colony.foodStored < 10);
    larva.alive = false;
    sim.brood = [];
    nurseBehavior.tick(nurse, sim);
    assert.equal(nurse.state, NURSE_STATES.tend);
    assert.equal(nurse.carrying, 0);
    assert.ok(Math.abs(sim.colony.foodStored - 10) < 1e-9);
  });
});

describe('Exploradora', () => {
  it('descubre una fuente sin rastro, la marca y vuelve dejando rastro reforzado', () => {
    const sim = controlledSim();
    sim.world.addFood(15, 10, 20);
    const scout = sim.spawnAnt('scout', 11.5, 10.5);
    scout.hunger = 0;
    const found: string[] = [];
    sim.events.on('food:discovered', (e) => found.push(`${e.x},${e.y}`));
    scout.stateTicks = 4 - (scout.id % 4) - 1;
    scoutBehavior.tick(scout, sim);
    assert.equal(scout.state, SCOUT_STATES.report);
    assert.deepEqual(found, ['15.5,10.5']);
    assert.ok(sim.pheromones.food.sample(15.5, 10.5) >= KNOWN_SOURCE_TRAIL);
    assert.equal(scout.carrying, 0, 'la exploradora no carga comida');

    for (let i = 0; i < 400 && scout.state === SCOUT_STATES.report; i++) sim.step();
    assert.equal(scout.state, SCOUT_STATES.scout, 'llegó al nido y volvió a explorar');
    assert.equal(sim.world.totalFood(), 20, 'no se llevó comida');
  });

  it('ignora las fuentes que ya tienen rastro de comida', () => {
    const sim = controlledSim();
    sim.world.addFood(15, 10, 20);
    sim.pheromones.food.deposit(15.5, 10.5, KNOWN_SOURCE_TRAIL * 2);
    const scout = sim.spawnAnt('scout', 11.5, 10.5);
    scout.hunger = 0;
    scout.stateTicks = 4 - (scout.id % 4) - 1;
    scoutBehavior.tick(scout, sim);
    assert.equal(scout.state, SCOUT_STATES.scout);
  });

  it('su rastro es más intenso que el de una obrera con carga', () => {
    const lay = (caste: 'scout' | 'worker') => {
      const sim = controlledSim();
      const a = sim.spawnAnt(caste, 50, 20);
      a.hunger = 0;
      a.energy = 1;
      if (caste === 'scout') {
        a.target = { x: 55, y: 20, kind: 'food' };
        scoutBehavior.transition(a, SCOUT_STATES.report, sim);
      } else {
        a.carrying = 1;
        workerBehavior.transition(a, WORKER_STATES.return, sim);
      }
      for (let i = 0; i < 20; i++) sim.step();
      return sim.pheromones.food.total();
    };
    assert.ok(lay('scout') > lay('worker') * 1.5);
  });
});

describe('Asignación de casta (umbrales de respuesta)', () => {
  const cfg = makeConfig();
  const base: Census = { adults: 100, nurses: 0, scouts: 5, larvae: 60, queenAlive: true, foodStored: 1000 };

  it('P = s² / (s² + θ²)', () => {
    assert.equal(responseProbability(0, 1), 0);
    assert.equal(responseProbability(1, 1), 0.5);
    assert.ok(responseProbability(10, 1) > 0.99);
  });

  it('la demanda refleja el déficit de nodrizas y exploradoras', () => {
    const d = casteDemand(base, cfg);
    assert.equal(d.nurse, 60 / cfg.nurseBroodRatio);
    assert.equal(d.scout, 0);
    const hungry = casteDemand({ ...base, foodStored: 0 }, cfg);
    assert.ok(hungry.scout > 0, 'con reservas bajas hacen falta más exploradoras');
  });

  it('con muchas larvas y pocas nodrizas, la mayoría eclosiona como nodriza', () => {
    const rng = new Rng(5);
    let nurses = 0;
    for (let i = 0; i < 200; i++) if (allocateCaste(base, cfg, rng) === 'nurse') nurses++;
    assert.ok(nurses > 180, `nodrizas ${nurses}`);
  });

  it('sin déficit, todas son obreras', () => {
    const rng = new Rng(5);
    const satisfied = { ...base, nurses: 20 };
    for (let i = 0; i < 100; i++) assert.equal(allocateCaste(satisfied, cfg, rng), 'worker');
  });
});

describe('Dinámica de población', () => {
  it('conserva el alimento con cría, nodrizas y puesta', () => {
    const sim = new Simulation({ ...FAST_LIFE, seed: 4 });
    let spawned = 0;
    sim.events.on('food:spawned', (e) => (spawned += e.amount));
    const total = () =>
      sim.world.totalFood() +
      sim.colony.foodStored +
      sim.colony.foodConsumedTotal() +
      sim.ants.reduce((s, a) => s + a.carrying, 0);
    const start = total();
    sim.step(12000);
    assert.ok(sim.colony.eggsLaid > 0 && sim.colony.careFed.brood > 0 && sim.colony.births > 0);
    assert.ok(Math.abs(total() - start - spawned) < 1e-2, `${total()} vs ${start + spawned}`);
  });

  it('con reina, la población se renueva y se mantiene estable', () => {
    const sim = new Simulation({ ...FAST_LIFE, seed: 11 });
    const initial = sim.ants.length;
    sim.step(1800 * 12); // 12 días = 3 generaciones de obreras
    const c = sim.colony;
    assert.ok(c.queenId !== null, 'la reina sigue viva');
    assert.equal(c.extinctAtTick, null);
    assert.ok(c.totalDeaths() >= initial * 0.9, `relevo generacional: ${c.totalDeaths()} muertes`);
    assert.ok(c.births >= c.totalDeaths() * 0.7, `nacimientos ${c.births} / muertes ${c.totalDeaths()}`);
    assert.ok(sim.ants.length > initial * 0.5 && sim.ants.length < initial * 3, `población ${sim.ants.length}`);
    assert.ok(sim.brood.length > 0);
    const castes = new Set(sim.ants.map((a) => a.caste));
    for (const k of ['queen', 'worker', 'nurse', 'scout']) assert.ok(castes.has(k as never), `falta ${k}`);
  });

  it('sin reina, la colonia se extingue', () => {
    const sim = new Simulation({ ...FAST_LIFE, seed: 11 });
    let extinct = -1;
    sim.events.on('colony:extinct', (e) => (extinct = e.tick));
    sim.queen()!.health = 0;
    for (let i = 0; i < 30 && extinct < 0; i++) sim.step(1000);
    assert.ok(extinct > 0, `población ${sim.ants.length}, cría ${sim.brood.length}`);
    assert.equal(sim.colony.eggsLaid, 0);
    assert.equal(sim.ants.length + sim.brood.length, 0);
  });
});
