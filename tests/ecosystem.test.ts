import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Rng } from '../src/core/rng.ts';
import { PheromoneField } from '../src/ecosystem/PheromoneField.ts';
import { generateWorld, spawnFoodPatch } from '../src/ecosystem/worldgen.ts';
import { makeConfig } from '../src/sim/config.ts';
import { emptyWorld } from './helpers.ts';

const params = { evaporation: 0.1, diffusion: 0.2, max: 5 };

describe('PheromoneField', () => {
  it('deposita y limita al máximo', () => {
    const f = new PheromoneField(10, 10, params);
    f.deposit(2.5, 3.7, 3);
    f.deposit(2.1, 3.2, 3);
    assert.equal(f.sample(2, 3), 5);
    assert.equal(f.sample(-1, 3), 0);
  });

  it('se evapora exponencialmente y el multiplicador ambiental la acelera', () => {
    const a = new PheromoneField(4, 4, params);
    const b = new PheromoneField(4, 4, params);
    a.deposit(1, 1, 1);
    b.deposit(1, 1, 1);
    a.evaporate();
    b.evaporate(2);
    assert.ok(Math.abs(a.sample(1, 1) - 0.9) < 1e-6);
    assert.ok(Math.abs(b.sample(1, 1) - 0.8) < 1e-6);
  });

  it('desaparece por completo con el tiempo', () => {
    const f = new PheromoneField(4, 4, params);
    f.deposit(1, 1, 5);
    for (let i = 0; i < 200; i++) f.evaporate();
    assert.equal(f.total(), 0);
  });

  it('la difusión conserva la masa y la reparte a los vecinos', () => {
    const f = new PheromoneField(9, 9, { ...params, evaporation: 0 });
    f.deposit(4, 4, 4);
    const before = f.total();
    f.diffuse();
    assert.ok(Math.abs(f.total() - before) < 1e-4);
    assert.ok(f.sample(5, 4) > 0 && f.sample(4, 4) < 4);
  });

  it('no difunde hacia celdas bloqueadas', () => {
    const f = new PheromoneField(3, 1, { ...params, evaporation: 0 });
    const blocked = new Uint8Array([0, 1, 0]);
    f.deposit(0, 0, 4);
    for (let i = 0; i < 10; i++) f.diffuse(blocked);
    assert.equal(f.sample(1, 0), 0);
    assert.equal(f.sample(2, 0), 0);
  });
});

describe('World', () => {
  it('lleva la cuenta total de alimento', () => {
    const w = emptyWorld();
    w.addFood(5, 5, 3);
    w.addFood(6, 5, 2);
    assert.equal(w.totalFood(), 5);
    assert.equal(w.takeFood(5.4, 5.9, 10), 3);
    assert.equal(w.totalFood(), 2);
    assert.equal(w.takeFood(5, 5, 1), 0);
  });

  it('las rocas eliminan alimento y bloquean el paso', () => {
    const w = emptyWorld();
    w.addFood(5, 5, 3);
    w.setObstacle(5, 5);
    assert.ok(w.isBlocked(5.5, 5.5));
    assert.equal(w.totalFood(), 0);
    assert.equal(w.addFood(5, 5, 1), 0);
    assert.ok(w.isBlocked(-1, 0));
  });

  it('encuentra la comida más cercana dentro del radio', () => {
    const w = emptyWorld();
    w.addFood(10, 10, 1);
    w.addFood(13, 10, 1);
    assert.deepEqual(w.findNearestFood(12.2, 10.5, 3), { x: 13.5, y: 10.5 });
    assert.equal(w.findNearestFood(30, 30, 3), null);
  });
});

describe('worldgen', () => {
  it('es determinista y deja libre el nido', () => {
    const cfg = makeConfig({ seed: 5 });
    const a = generateWorld(cfg, new Rng(5));
    const b = generateWorld(cfg, new Rng(5));
    assert.deepEqual(a.obstacles, b.obstacles);
    assert.equal(a.totalFood(), b.totalFood());
    assert.ok(a.totalFood() > 0);
    assert.ok(!a.isBlocked(a.nest.x, a.nest.y));
  });

  it('los parches de comida aparecen lejos del nido', () => {
    const w = emptyWorld(120, 120);
    const rng = new Rng(3);
    for (let i = 0; i < 10; i++) spawnFoodPatch(w, rng, 20);
    for (let y = 0; y < w.height; y++)
      for (let x = 0; x < w.width; x++)
        if (w.foodAt(x, y) > 0) assert.ok(Math.hypot(x - w.nest.x, y - w.nest.y) > 20);
  });
});
