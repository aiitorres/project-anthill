import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Rng } from '../src/core/rng.ts';
import { allocateCaste, casteDemand, type Census } from '../src/entities/reproduction.ts';
import { makeConfig } from '../src/sim/config.ts';
import { Simulation } from '../src/sim/Simulation.ts';
import { controlledSim, emptyWorld, inChamber } from './helpers.ts';

const cfg = makeConfig({});

/** Hormiga de superficie quieta (descansando) para que solo actúen las amenazas. */
function sitter(sim: Simulation, caste: 'worker' | 'soldier', x: number, y: number) {
  const a = sim.spawnAnt(caste, x, y);
  a.state = 'rest';
  a.energy = 0.5;
  a.hunger = 0;
  return a;
}

describe('Feromona de alarma', () => {
  it('es mucho más volátil que el rastro de nido', () => {
    const sim = controlledSim();
    sim.pheromones.alarm.deposit(10, 10, 3);
    sim.pheromones.home.deposit(10, 10, 3);
    sim.step(400);
    assert.ok(sim.pheromones.alarm.sample(10, 10) < sim.pheromones.home.sample(10, 10) * 0.1);
  });
});

describe('Soldados: demanda y asignación', () => {
  // Soldados justo en el objetivo sin amenaza (4 % de 100).
  const base: Census = { adults: 100, nurses: 10, scouts: 10, soldiers: 4, threat: 0, larvae: 10, queenAlive: true, foodStored: 500 };

  it('la amenaza percibida aumenta la demanda de soldados', () => {
    const calm = casteDemand(base, cfg).soldier;
    const attacked = casteDemand({ ...base, threat: 1 }, cfg).soldier;
    assert.equal(calm, 0);
    assert.ok(attacked >= 10, `${calm} → ${attacked}`);
    assert.equal(casteDemand({ ...base, soldiers: 50 }, cfg).soldier, 0);
  });

  it('con amenaza, nacen más soldados', () => {
    const count = (threat: number) => {
      const rng = new Rng(3);
      let n = 0;
      for (let i = 0; i < 400; i++) if (allocateCaste({ ...base, threat }, cfg, rng) === 'soldier') n++;
      return n;
    };
    assert.equal(count(0), 0);
    assert.ok(count(1.5) > 200, `${count(0)} → ${count(1.5)}`);
  });
});

describe('Depredadores', () => {
  it('cazan a una hormiga de superficie, la matan, la devoran y se marchan saciados', () => {
    const sim = controlledSim({ predatorAppetite: 1, predatorEatTicks: 50 });
    const prey = sitter(sim, 'worker', 10, 10);
    const p = sim.addPredator(14, 10);
    const kills: (number | null)[] = [];
    sim.events.on('combat:kill', (e) => kills.push(e.killerColony));
    let left = false;
    sim.events.on('predator:left', () => (left = true));
    const states = new Set<string>();
    for (let i = 0; i < 3000 && !left; i++) {
      sim.step(1);
      states.add(p.state);
    }
    assert.equal(prey.alive, false);
    assert.equal(prey.deathCause, 'predation');
    assert.deepEqual(kills, [null]);
    assert.equal(sim.colony.deaths.predation, 1);
    assert.ok(states.has('hunt') && states.has('eat') && states.has('leave'), [...states].join(','));
    assert.equal(sim.corpses.length, 0, 'devoró el cadáver');
    assert.ok(left, 'se marchó');
  });

  it('una presa agarrada no se mueve; malherida, se suelta y huye', () => {
    const sim = controlledSim();
    const prey = sim.spawnAnt('worker', 10, 10);
    prey.hunger = 0;
    prey.energy = 1;
    const p = sim.addPredator(10.6, 10);
    p.state = 'hunt';
    p.targetId = prey.id;
    sim.step(5);
    const pinned = { x: prey.x, y: prey.y };
    sim.step(5);
    assert.ok(Math.hypot(prey.x - pinned.x, prey.y - pinned.y) < 1e-9, 'agarrada');
    assert.equal(prey.foe?.kind, 'predator', 'se defiende');
    let fled = false;
    for (let i = 0; i < 200 && prey.alive; i++) {
      sim.step(1);
      if (prey.state === 'flee') fled = true;
    }
    assert.ok(fled, 'rompe el combate y huye');
  });

  it('las obreras huyen al ver un depredador y dejan rastro de alarma', () => {
    const sim = controlledSim();
    const w = sim.spawnAnt('worker', 12, 12);
    w.hunger = 0;
    w.energy = 1;
    const p = sim.addPredator(15, 12);
    p.state = 'eat'; // quieto
    p.stateTicks = -1e6;
    sim.step(6);
    assert.equal(w.state, 'flee');
    sim.step(60);
    assert.ok(Math.hypot(w.x - p.x, w.y - p.y) > 6, 'se alejó');
    assert.ok(sim.pheromones.alarm.total() > 0, 'rastro de alarma');
  });

  it('las soldados atacan al depredador, lo matan y su cuerpo queda como alimento', () => {
    const sim = controlledSim();
    const { nest } = sim.world;
    for (let i = 0; i < 3; i++) {
      const s = sim.spawnAnt('soldier', nest.x + i * 0.5, nest.y + 3);
      s.hunger = 0;
      s.energy = 1;
    }
    const p = sim.addPredator(nest.x, nest.y + 9);
    p.state = 'eat';
    p.stateTicks = -1e6;
    let spawned = 0;
    sim.events.on('food:spawned', (e) => (spawned += e.amount));
    const killed: (number | null)[] = [];
    sim.events.on('predator:killed', (e) => killed.push(e.colonyId));
    sim.step(600);
    assert.deepEqual(killed, [1]);
    assert.equal(sim.predators.length, 0);
    assert.equal(sim.colony.predatorsKilled, 1);
    assert.ok(Math.abs(spawned - sim.config.predatorFood) < 1e-6 && sim.world.totalFood() > 0);
  });

  it('la coraza de las soldados reduce el daño', () => {
    const loss = (caste: 'worker' | 'soldier') => {
      const sim = controlledSim();
      const a = sitter(sim, caste, 10, 10);
      const p = sim.addPredator(10.5, 10);
      p.state = 'hunt';
      p.targetId = a.id;
      sim.step(10);
      return 1 - a.health;
    };
    const ratio = loss('soldier') / loss('worker');
    assert.ok(Math.abs(ratio - 0.45) < 0.05, `proporción ${ratio}`);
  });

  it('no atacan dentro del nido ni bajo tierra', () => {
    const sim = controlledSim();
    const { nest } = sim.world;
    const atNest = sitter(sim, 'worker', nest.x, nest.y);
    const p0 = inChamber(sim, 'storage');
    const below = sim.spawnAnt('worker', p0.x, p0.y, false, 'underground');
    below.state = 'idle';
    const p = sim.addPredator(nest.x + 5, nest.y);
    sim.step(300);
    assert.equal(atNest.health, 1);
    assert.equal(below.health, 1);
    assert.notEqual(p.state, 'eat');
  });

  it('llegan según la estación: nunca en invierno', () => {
    const arrivals = (startYearFraction: number) => {
      const sim = controlledSim({ predatorChance: [1, 1, 1, 0], predatorCheckInterval: 100, startYearFraction, daysPerSeason: 100 });
      let n = 0;
      sim.events.on('predator:arrived', () => n++);
      sim.step(1000);
      return n;
    };
    assert.equal(arrivals(0.85), 0);
    assert.ok(arrivals(0.35) > 0);
  });
});

describe('Colonias rivales', () => {
  const rivalSim = (overrides = {}) =>
    controlledSim({ rivalColonies: 1, rivalMinDistance: 30, rivalInitialAnts: 0, ...overrides }, emptyWorld(80, 50));

  it('tienen su nido lejos del propio, sus feromonas y sus reservas', () => {
    const sim = rivalSim({ rivalInitialAnts: 10 });
    const r = sim.rivals[0]!;
    assert.ok(Math.hypot(r.nest.x - sim.world.nest.x, r.nest.y - sim.world.nest.y) >= 30);
    assert.equal(r.ants.length, 10);
    assert.ok(r.ants.every((a) => a.colonyId === r.id && a.layer === 'surface'));
    assert.notEqual(r.pheromones.home, sim.pheromones.home);
  });

  it('sus obreras recolectan para su nido y la colonia crece con las reservas', () => {
    const sim = rivalSim();
    const r = sim.rivals[0]!;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) sim.world.addFood(r.nest.x + 6 + dx, r.nest.y + dy, 2);
    for (let i = 0; i < 6; i++) {
      const a = sim.spawnRivalAnt(r, 'worker', r.nest.x, r.nest.y);
      a.hunger = 0;
      a.energy = 1;
    }
    r.food = 0;
    sim.step(1500);
    assert.ok(r.foodDelivered > 5, `entregado ${r.foodDelivered}`);
    assert.ok(r.births > 0, 'nacen hormigas nuevas con lo recolectado');
    assert.ok(r.pheromones.home.total() > 0, 'marcan su territorio');
    assert.equal(sim.pheromones.home.total(), 0, 'no tocan las feromonas propias');
  });

  it('sin hormigas ni reservas, la colonia rival se extingue', () => {
    const sim = rivalSim();
    const r = sim.rivals[0]!;
    r.food = 0;
    let extinct = false;
    sim.events.on('rival:extinct', () => (extinct = true));
    sim.step(2);
    assert.ok(extinct && r.extinctAtTick !== null);
  });

  it('las hormigas de colonias distintas combaten: muerte por combate, alarma y amenaza', () => {
    const sim = rivalSim();
    const r = sim.rivals[0]!;
    const mine = sitter(sim, 'worker', 20, 20);
    const enemy = sim.spawnRivalAnt(r, 'soldier', 20.6, 20);
    enemy.hunger = 0;
    enemy.energy = 1;
    const kills: string[] = [];
    sim.events.on('combat:kill', (e) => kills.push(`${e.victimColony}<-${e.killerColony}`));
    sim.step(4);
    assert.equal(mine.foe?.id, enemy.id);
    assert.equal(enemy.foe?.id, mine.id);
    sim.step(15);
    assert.ok(enemy.health < 1, 'la obrera también hiere (sin regenerar durante el combate)');
    assert.ok(mine.health < 1);
    sim.step(300);
    assert.equal(mine.alive || mine.state === 'flee', true);
    if (!mine.alive) assert.deepEqual(kills, [`1<-${r.id}`]);
    assert.ok(sim.colony.threat > 0, 'amenaza percibida');
    assert.ok(sim.pheromones.alarm.total() > 0 || mine.state === 'flee', 'alarma');
  });

  it('una soldado propia defiende a una obrera atacada junto al nido y abate a la invasora', () => {
    const sim = rivalSim();
    const r = sim.rivals[0]!;
    const { nest } = sim.world;
    const guard = sim.spawnAnt('soldier', nest.x, nest.y + 2);
    guard.hunger = 0;
    guard.energy = 1;
    const victim = sitter(sim, 'worker', nest.x + 6, nest.y + 2);
    victim.health = 5; // aguanta: lo que se prueba es la defensa
    const intruder = sim.spawnRivalAnt(r, 'soldier', nest.x + 6.6, nest.y + 2);
    intruder.hunger = 0;
    intruder.energy = 1;
    const killed: string[] = [];
    sim.events.on('combat:kill', (e) => killed.push(`${e.victimColony}<-${e.killerColony}`));
    const states = new Set<string>();
    for (let i = 0; i < 600 && intruder.alive; i++) {
      sim.step(1);
      states.add(guard.state);
    }
    assert.ok(states.has('attack'), [...states].join(','));
    assert.equal(intruder.alive, false);
    assert.deepEqual(killed, [`${r.id}<-1`]);
    assert.equal(sim.colony.enemiesKilled, 1);
    assert.equal(r.deaths.combat, 1);
  });
});

describe('Integración: amenazas en una partida completa', () => {
  it('conserva el alimento y es determinista con rivales y depredadores', () => {
    const make = () => new Simulation({ seed: 31, worldWidth: 120, worldHeight: 90, predatorChance: [1, 1, 1, 0], predatorCheckInterval: 300 });
    const sim = make();
    let spawned = 0;
    sim.events.on('food:spawned', (e) => (spawned += e.amount));
    let predators = 0;
    sim.events.on('predator:arrived', () => predators++);
    const start = sim.foodLedger();
    sim.step(6000);
    assert.ok(predators > 0 && sim.rivals.length === 1);
    assert.ok(Math.abs(sim.foodLedger() - start - spawned) < 1e-2, `${sim.foodLedger()} vs ${start + spawned}`);
    const other = make();
    other.step(6000);
    assert.equal(other.fingerprint(), sim.fingerprint());
  });
});
