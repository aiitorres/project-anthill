import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Rng } from '../src/core/rng.ts';
import { createAnt } from '../src/entities/Ant.ts';
import { PheromoneField } from '../src/ecosystem/PheromoneField.ts';
import { SpatialIndex } from '../src/ecosystem/SpatialIndex.ts';
import { IdIndex } from '../src/sim/IdIndex.ts';
import { Simulation } from '../src/sim/Simulation.ts';

const PARAMS = { evaporation: 0.01, diffusion: 0.2, max: 10 };

/** Implementación de referencia (la de la Fase 6, sin optimizar): recorre toda la rejilla. */
function referenceStep(data: Float32Array, w: number, h: number, blocked: Uint8Array, evap: number, ticks: number): void {
  const keep = Math.pow(Math.max(0, 1 - evap), ticks);
  for (let i = 0; i < data.length; i++) {
    const v = data[i]! * keep;
    data[i] = v < 1e-4 ? 0 : v;
  }
  const rate = PARAMS.diffusion;
  const dst = new Float32Array(data.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const v = data[i]!;
      if (blocked[i]) {
        dst[i] = 0;
        continue;
      }
      const l = x > 0 && !blocked[i - 1] ? data[i - 1]! : v;
      const r = x < w - 1 && !blocked[i + 1] ? data[i + 1]! : v;
      const u = y > 0 && !blocked[i - w] ? data[i - w]! : v;
      const dn = y < h - 1 && !blocked[i + w] ? data[i + w]! : v;
      dst[i] = v * (1 - rate) + (l + r + u + dn) * 0.25 * rate;
    }
  }
  data.set(dst);
}

describe('Optimizaciones exactas (Fase 7)', () => {
  it('la difusión con caja envolvente y vecinos precalculados da bit a bit lo mismo que la referencia', () => {
    const w = 60;
    const h = 40;
    const rng = new Rng(11);
    const blocked = new Uint8Array(w * h);
    for (let i = 0; i < blocked.length; i++) if (rng.chance(0.08)) blocked[i] = 1;
    const field = new PheromoneField(w, h, PARAMS);
    const ref = new Float32Array(w * h);
    for (let step = 0; step < 300; step++) {
      // Depósitos dispersos, también en los bordes del mapa.
      for (let k = 0; k < 3; k++) {
        const x = rng.int(0, w);
        const y = rng.int(0, h);
        const a = rng.range(0.1, 3);
        field.deposit(x + 0.5, y + 0.5, a);
        const i = y * w + x;
        ref[i] = Math.min(PARAMS.max, ref[i]! + a);
      }
      if (step % 4 === 0) {
        field.evaporate(1.3, 4);
        field.diffuse(blocked);
        referenceStep(ref, w, h, blocked, PARAMS.evaporation * 1.3, 4);
      }
    }
    assert.deepEqual(Array.from(field.data), Array.from(ref));
  });

  it('la caja envolvente se ajusta al evaporarse la feromona y el campo vacío se salta', () => {
    const f = new PheromoneField(50, 50, PARAMS);
    assert.equal(f.bounds(), null);
    f.deposit(10.5, 20.5, 1);
    f.deposit(30.5, 25.5, 1);
    assert.deepEqual(f.bounds(), { minX: 10, maxX: 30, minY: 20, maxY: 25 });
    f.diffuse();
    assert.deepEqual(f.bounds(), { minX: 9, maxX: 31, minY: 19, maxY: 26 });
    for (let i = 0; i < 200; i++) f.evaporate(1, 10);
    assert.equal(f.isActive(), false);
    assert.equal(f.total(), 0);
  });

  it('el índice espacial vacía solo las cubetas usadas y responde igual', () => {
    const idx = new SpatialIndex(40, 40);
    const rng = new Rng(2);
    const ants = Array.from({ length: 50 }, (_, i) => createAnt(i + 1, 1, 'worker', rng.range(0, 40), rng.range(0, 40), rng));
    for (let round = 0; round < 3; round++) {
      idx.clear();
      for (const a of ants) {
        a.x = rng.range(0, 40);
        a.y = rng.range(0, 40);
        idx.insert(a);
      }
      const got: number[] = [];
      idx.forEachNear(20, 20, 8, (a) => got.push(a.id));
      const want = ants.filter((a) => (a.x - 20) ** 2 + (a.y - 20) ** 2 <= 64).map((a) => a.id);
      assert.deepEqual([...got].sort((a, b) => a - b), want.sort((a, b) => a - b), `ronda ${round}`);
    }
    idx.clear();
    let n = 0;
    idx.forEachNear(20, 20, 100, () => n++);
    assert.equal(n, 0);
  });

  it('el índice por id se autocorrige al añadir, filtrar o reordenar la lista', () => {
    const idx = new IdIndex<{ id: number }>();
    let list = [{ id: 1 }, { id: 2 }, { id: 3 }];
    assert.equal(idx.find(list, 2), list[1]);
    const added = { id: 4 };
    list.push(added);
    idx.added(list, added);
    assert.equal(idx.find(list, 4), added);
    list = list.filter((x) => x.id !== 2);
    assert.equal(idx.find(list, 2), undefined);
    assert.equal(idx.find(list, 3)?.id, 3);
    list.reverse(); // misma longitud e identidad, otro orden
    assert.equal(idx.find(list, 1)?.id, 1);
    assert.equal(idx.find(list, 99), undefined);
  });
});

describe('Presupuesto de rendimiento', () => {
  // Umbrales holgados (≈ 1/4 de lo medido en desarrollo) para no fallar en
  // máquinas lentas o CI; detectan regresiones graves (p. ej., algo O(n²)).
  it('la partida por defecto supera los 800 ticks/s', () => {
    const sim = new Simulation({ seed: 1337 });
    sim.step(300); // calentamiento del JIT
    const t0 = performance.now();
    sim.step(3000);
    const tps = 3000 / ((performance.now() - t0) / 1000);
    assert.ok(tps > 800, `${tps.toFixed(0)} ticks/s`);
  });

  it('con 2000 hormigas supera los 120 ticks/s (escala casi lineal)', () => {
    const sim = new Simulation({ seed: 9, initialWorkers: 2000, initialColonyFood: 8000, rivalColonies: 2, rivalInitialAnts: 200 });
    sim.step(50);
    const t0 = performance.now();
    sim.step(400);
    const tps = 400 / ((performance.now() - t0) / 1000);
    assert.ok(tps > 120, `${tps.toFixed(0)} ticks/s con ${sim.ants.length} hormigas`);
  });
});
