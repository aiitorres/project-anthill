import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  airTemperature,
  canForage,
  daylight,
  evaporationFactor,
  layingFactor,
  metabolicFactor,
  seasonalTemp,
  seasonOf,
  soilTarget,
  speedFactor,
  ticksPerYear,
  waterFactor,
  type Weather,
} from '../src/ecosystem/climate.ts';
import type { Plant } from '../src/ecosystem/World.ts';
import { generateWorld } from '../src/ecosystem/worldgen.ts';
import { Rng } from '../src/core/rng.ts';
import { makeConfig, type ConfigOverrides } from '../src/sim/config.ts';
import { Simulation } from '../src/sim/Simulation.ts';
import { controlledSim, emptyWorld, inChamber } from './helpers.ts';

const cfg = makeConfig({});

/** Fija el tiempo atmosférico indefinidamente. */
function setWeather(sim: Simulation, weather: Weather, rain: number): void {
  sim.environment.weather = weather;
  sim.environment.rain = rain;
  sim.environment.weatherTicksLeft = 1e9;
}

function plant(id: number, x: number, y: number, nearWater = false): Plant {
  return { id, x, y, nearWater, pending: 0, produced: 0 };
}

describe('Clima: funciones puras', () => {
  it('estaciones, luz y temperatura siguen el ciclo diario y anual', () => {
    assert.equal(seasonOf(0), 'spring');
    assert.equal(seasonOf(0.3), 'summer');
    assert.equal(seasonOf(0.6), 'autumn');
    assert.equal(seasonOf(0.99), 'winter');
    assert.equal(daylight(0, 'clear'), 0, 'medianoche');
    assert.equal(daylight(0.2, 'clear'), 0, 'antes del amanecer');
    assert.ok(Math.abs(daylight(0.5, 'clear') - 1) < 1e-9, 'mediodía despejado');
    assert.ok(daylight(0.5, 'rain') < daylight(0.5, 'cloudy'));
    assert.ok(seasonalTemp(0.375, cfg) > seasonalTemp(0.125, cfg), 'el verano es más cálido que la primavera');
    assert.ok(seasonalTemp(0.875, cfg) < seasonalTemp(0.625, cfg), 'el invierno es más frío que el otoño');
    assert.ok(airTemperature(0.3, 0.6, 'clear', cfg) > airTemperature(0.3, 0.1, 'clear', cfg), 'la tarde, más cálida que la madrugada');
    assert.ok(airTemperature(0.3, 0.6, 'rain', cfg) < airTemperature(0.3, 0.6, 'clear', cfg), 'la lluvia enfría');
    assert.ok(soilTarget(0.875, cfg) >= cfg.soilTempMin, 'el hormiguero no baja del mínimo');
  });

  it('20 °C es la referencia: el frío ralentiza, el calor acelera la evaporación', () => {
    assert.ok(Math.abs(metabolicFactor(20) - 1) < 1e-9);
    assert.ok(Math.abs(speedFactor(20) - 1) < 1e-9);
    assert.ok(metabolicFactor(5) < 0.3 && speedFactor(3) < 0.4);
    assert.equal(layingFactor(9), 0, 'por debajo de 10 °C la reina no pone');
    assert.equal(layingFactor(20), 1);
    assert.ok(evaporationFactor(30, 0, cfg) > evaporationFactor(20, 0, cfg));
    assert.ok(evaporationFactor(20, 1, cfg) > 5 * evaporationFactor(20, 0, cfg), 'la lluvia lava los rastros');
    assert.ok(waterFactor(0, true) > waterFactor(0, false), 'junto al agua no hay sequía');
  });
});

describe('EnvironmentSystem', () => {
  it('avanza el reloj, cambia de estación y el suelo amortigua la temperatura', () => {
    const sim = controlledSim({ tempMean: 15, tempSeasonAmp: 11, tempDailyAmp: 5, daysPerSeason: 2, startYearFraction: 0 });
    const seasons: string[] = [];
    sim.events.on('env:season', (e) => seasons.push(e.season));
    let airMin = Infinity, airMax = -Infinity, soilMin = Infinity, soilMax = -Infinity;
    const year = ticksPerYear(sim.config);
    for (let t = 0; t <= year; t += 30) {
      sim.step(30);
      const e = sim.environment;
      airMin = Math.min(airMin, e.airTemp);
      airMax = Math.max(airMax, e.airTemp);
      soilMin = Math.min(soilMin, e.soilTemp);
      soilMax = Math.max(soilMax, e.soilTemp);
    }
    assert.deepEqual(seasons, ['summer', 'autumn', 'winter', 'spring']);
    assert.ok(soilMax - soilMin < airMax - airMin, `suelo ${soilMin.toFixed(1)}–${soilMax.toFixed(1)}, aire ${airMin.toFixed(1)}–${airMax.toFixed(1)}`);
  });

  it('el tiempo cambia por episodios y es determinista', () => {
    const run = () => {
      const sim = new Simulation({ seed: 3, worldWidth: 80, worldHeight: 60 }, { spawnInitialAnts: false });
      const log: string[] = [];
      sim.events.on('env:weather', (e) => log.push(`${sim.tick}:${e.weather}:${e.rain.toFixed(3)}`));
      sim.step(1800 * 5);
      return log;
    };
    const a = run();
    assert.ok(a.length >= 5, `episodios ${a.length}`);
    assert.deepEqual(a, run());
  });

  it('la lluvia lava las feromonas y el calor las evapora antes', () => {
    const remaining = (overrides: ConfigOverrides, rain: number) => {
      const sim = controlledSim(overrides);
      if (rain > 0) setWeather(sim, 'rain', rain);
      sim.pheromones.home.deposit(10, 10, 5);
      sim.step(100);
      return sim.pheromones.home.sample(10, 10);
    };
    const dry = remaining({}, 0);
    assert.ok(remaining({}, 1) < dry * 0.5, 'la lluvia');
    assert.ok(remaining({ tempMean: 35 }, 0) < dry, 'el calor');
  });

  it('la lluvia encharca las hondonadas: bloquean el paso, borran el rastro y conservan la comida', () => {
    const world = emptyWorld();
    for (let y = 8; y < 15; y++) for (let x = 8; x < 15; x++) world.depth[world.index(x, y)] = 0.8;
    world.addFood(11, 11, 3);
    const sim = controlledSim({}, world);
    sim.pheromones.food.deposit(11.5, 11.5, 2);
    setWeather(sim, 'rain', 1);
    const floods: number[] = [];
    sim.events.on('env:flood', (e) => floods.push(e.cells));
    sim.step(600);
    assert.ok(world.flooded[world.index(11, 11)] === 1, 'encharcada');
    assert.ok(world.isBlocked(11.5, 11.5), 'un charco no se puede cruzar');
    assert.equal(world.isBlocked(20, 20), false, 'fuera de la hondonada, seco');
    assert.equal(sim.pheromones.food.sample(11.5, 11.5), 0, 'el agua borra la feromona');
    assert.equal(world.totalFood(), 3, 'la comida queda bajo el agua');
    assert.ok(floods.length > 0);

    setWeather(sim, 'clear', 0);
    sim.step(3000);
    assert.equal(world.floodedCells(), 0, 'sin lluvia, los charcos se secan');
    assert.equal(world.foodAt(11, 11), 3);
  });

  it('una hormiga atrapada por la crecida nada a la orilla y sufre daño', () => {
    const world = emptyWorld();
    for (let y = 6; y < 17; y++) for (let x = 6; x < 17; x++) world.depth[world.index(x, y)] = 0.9;
    const sim = controlledSim({}, world);
    setWeather(sim, 'rain', 1);
    sim.step(400);
    assert.ok(world.isWet(11.5, 11.5));
    const ant = sim.spawnAnt('worker', 11.5, 11.5);
    ant.state = 'rest'; // quieta: solo la mueve el agua
    sim.step(60);
    assert.equal(world.isWet(ant.x, ant.y), false, `sigue en el agua (${ant.x.toFixed(1)}, ${ant.y.toFixed(1)})`);
    assert.ok(ant.health < 1);
    assert.equal(ant.harmedBy, 'exposure');
  });

  it('la tormenta mata por exposición a quien está fuera del nido', () => {
    const sim = controlledSim();
    const ant = sim.spawnAnt('worker', 5, 5);
    ant.health = 0.01;
    setWeather(sim, 'rain', 1);
    const causes: string[] = [];
    sim.events.on('ant:died', (e) => causes.push(e.cause));
    sim.step(20);
    assert.deepEqual(causes, ['exposure']);
    assert.equal(sim.colony.deaths.exposure, 1);
  });

  it('con frío, las hormigas caminan más despacio', () => {
    const cold = controlledSim({ tempMean: 4 });
    const warm = controlledSim();
    const a = cold.spawnAnt('worker', 30, 20);
    const b = warm.spawnAnt('worker', 30, 20);
    cold.step(1);
    warm.step(1);
    assert.ok(a.speedMul < 0.5 && Math.abs(b.speedMul - 1) < 1e-9);
  });
});

describe('Clima y comportamiento', () => {
  it('con lluvia las obreras no salen a forrajear; cuando escampa, sí', () => {
    const sim = controlledSim();
    setWeather(sim, 'rain', 0.5);
    assert.equal(canForage(sim.environment, sim.config), false);
    const ants = [0, 1, 2].map(() => {
      const p = inChamber(sim, 'storage');
      const a = sim.spawnAnt('worker', p.x, p.y, false, 'underground');
      a.hunger = 0;
      return a;
    });
    sim.step(400);
    for (const a of ants) {
      assert.equal(a.layer, 'underground', 'no sale con lluvia');
      assert.equal(a.state, 'idle');
    }
    setWeather(sim, 'clear', 0);
    sim.step(800);
    assert.ok(ants.some((a) => a.layer === 'surface'), 'al escampar vuelve a forrajear');
  });

  it('si empieza a llover, la obrera que estaba fuera vuelve a resguardarse', () => {
    const sim = controlledSim();
    const ant = sim.spawnAnt('worker', 30, 20);
    ant.hunger = 0;
    ant.energy = 1;
    sim.step(150);
    assert.equal(ant.layer, 'surface');
    setWeather(sim, 'rain', 0.5);
    const states = new Set<string>();
    for (let i = 0; i < 1500 && ant.layer === 'surface'; i++) {
      sim.step(1);
      states.add(ant.state);
    }
    assert.ok(states.has('shelter'));
    assert.equal(ant.layer, 'underground');
  });

  it('las exploradoras solo salen con luz', () => {
    const sim = controlledSim({ scoutMinLight: 0.15 });
    const p = inChamber(sim, 'storage');
    const scout = sim.spawnAnt('scout', p.x, p.y, false, 'underground');
    scout.hunger = 0;
    scout.energy = 1;
    sim.step(400); // de noche
    assert.equal(scout.layer, 'underground');
    assert.equal(scout.state, 'shelter');
    sim.step(900 - 400); // mediodía
    assert.equal(scout.layer, 'surface');
    assert.equal(scout.state, 'scout');
  });

  it('con frío bajan el hambre, el desarrollo de la cría y la puesta', () => {
    const setup = (tempMean: number) => {
      const sim = controlledSim({ tempMean, initialColonyFood: 100, queenMaxEggsPerDay: 180 });
      const p = inChamber(sim, 'storage');
      const w = sim.spawnAnt('worker', p.x, p.y, false, 'underground');
      w.hunger = 0;
      const egg = sim.addBrood(inChamber(sim, 'brood').x, inChamber(sim, 'brood').y, 'egg');
      const r = inChamber(sim, 'royal');
      const q = sim.spawnQueen(r.x, r.y);
      q.hunger = 0;
      sim.step(200);
      return { hunger: w.hunger, egg: egg.stageTicks, laid: sim.colony.eggsLaid };
    };
    const cold = setup(5);
    const warm = setup(20);
    assert.ok(cold.hunger < warm.hunger * 0.4, `hambre ${cold.hunger} vs ${warm.hunger}`);
    assert.ok(cold.egg < warm.egg * 0.4, `desarrollo ${cold.egg} vs ${warm.egg}`);
    assert.equal(cold.laid, 0, 'con el nido a 5 °C la reina no pone');
    assert.ok(warm.laid > 0);
  });
});

describe('Regresiones', () => {
  it('una exploradora que reanuda su aviso bajo tierra no atraviesa la tierra', () => {
    const sim = controlledSim();
    const p = inChamber(sim, 'storage');
    const scout = sim.spawnAnt('scout', p.x, p.y, false, 'underground');
    scout.hunger = 0;
    scout.energy = 1;
    scout.state = 'report';
    scout.target = { x: 5, y: 5, kind: 'food' };
    for (let i = 0; i < 300; i++) {
      sim.step(1);
      if (scout.layer === 'underground') {
        assert.equal(sim.underground.isBlocked(scout.x, scout.y), false, `dentro de la tierra en el tick ${sim.tick}`);
      }
    }
    assert.notEqual(scout.state, 'report');
  });
});

describe('VegetationSystem', () => {
  it('las plantas producen solo de día y la comida generada se anuncia', () => {
    const world = emptyWorld();
    world.plants.push(plant(1, 10.5, 10.5));
    const sim = controlledSim({ startYearFraction: 0.3 }, world);
    let spawned = 0;
    sim.events.on('food:spawned', (e) => (spawned += e.amount));
    sim.step(400); // noche
    assert.equal(world.totalFood(), 0);
    sim.step(1800);
    assert.ok(world.totalFood() > 0);
    assert.equal(world.totalFood(), spawned);
    assert.equal(world.foodAround(10.5, 10.5, sim.config.plantRadius + 1), world.totalFood(), 'cae alrededor de la planta');
  });

  it('respeta el tope por planta; más en verano que en invierno; más junto al agua', () => {
    const produced = (overrides: ConfigOverrides, nearWater = false, days = 3) => {
      const world = emptyWorld();
      world.plants.push(plant(1, 10.5, 10.5, nearWater));
      const sim = controlledSim({ plantMaxFood: 1e9, ...overrides }, world);
      sim.step(1800 * days);
      return world.plants[0]!.produced;
    };
    const summer = produced({ startYearFraction: 0.35 });
    assert.ok(produced({ startYearFraction: 0.85 }) < summer * 0.1, 'invierno');
    assert.ok(produced({ startYearFraction: 0.35 }, true) > summer, 'junto al agua');

    const world = emptyWorld();
    world.plants.push(plant(1, 10.5, 10.5));
    const sim = controlledSim({ startYearFraction: 0.35, plantMaxFood: 10, plantRate: 0.5 }, world);
    sim.step(1800 * 2);
    assert.ok(world.totalFood() <= 10 + 1, `comida ${world.totalFood()}`);
  });

  it('el mundo generado tiene estanques, hondonadas y plantas (algunas junto al agua)', () => {
    const c = makeConfig({ seed: 1337 });
    const w = generateWorld(c, new Rng(c.seed));
    let ponds = 0;
    let lowland = 0;
    for (let i = 0; i < w.obstacles.length; i++) {
      if (w.obstacles[i] === 2) ponds++;
      if (w.depth[i]! > 0) lowland++;
    }
    assert.ok(ponds > 50 && lowland > 300, `estanques ${ponds}, hondonadas ${lowland}`);
    assert.equal(w.plants.length, c.plantCount);
    assert.ok(w.plants.some((p) => p.nearWater));
    for (const p of w.plants) assert.ok(!w.isBlocked(p.x, p.y) && w.depth[w.index(p.x, p.y)] === 0);
    assert.equal(w.isBlocked(w.nest.x, w.nest.y), false);
    assert.equal(w.depth[w.index(w.nest.x, w.nest.y)], 0, 'el nido no se encharca');
  });
});

describe('Integración: un año comprimido', () => {
  it('la colonia pasa el invierno con sus reservas y vuelve a poner en primavera', () => {
    const sim = new Simulation({
      seed: 8,
      worldWidth: 100,
      worldHeight: 70,
      rockCount: 4,
      initialFoodPatches: 4,
      lifespanScale: 0.25,
      daysPerSeason: 2,
      soilLagDays: 0.5,
      startYearFraction: 0.1,
    });
    const laidBy: Record<string, number> = { spring: 0, summer: 0, autumn: 0, winter: 0 };
    let springAfterWinter = 0;
    let sawWinter = false;
    sim.events.on('brood:laid', () => {
      laidBy[sim.environment.season]!++;
      if (sawWinter && sim.environment.season === 'spring') springAfterWinter++;
    });
    let spawned = 0;
    sim.events.on('food:spawned', (e) => (spawned += e.amount));
    const year = ticksPerYear(sim.config);
    for (let t = 0; t < year * 1.1; t += 100) {
      sim.step(100);
      if (sim.environment.season === 'winter') sawWinter = true;
    }
    assert.ok(sawWinter);
    assert.notEqual(sim.colony.queenId, null, 'la reina sobrevive');
    assert.ok(sim.ants.length > 40, `población ${sim.ants.length}`);
    assert.ok(laidBy.winter! < laidBy.summer! * 0.2, `puesta ${JSON.stringify(laidBy)}`);
    assert.ok(springAfterWinter > 0, 'vuelve a poner en primavera');
    assert.ok(spawned > 0, 'las plantas produjeron alimento');
    assert.ok(sim.colony.deaths.starvation < sim.ants.length * 0.1, `hambre ${sim.colony.deaths.starvation}`);
  });
});
