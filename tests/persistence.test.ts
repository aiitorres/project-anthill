import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Simulation } from '../src/sim/Simulation.ts';
import { gunzipText, gzipText, SAVE_VERSION, validateSnapshot } from '../src/sim/snapshot.ts';

/** Guarda → JSON → carga: lo que haría la UI con un archivo. */
function roundTrip(sim: Simulation): Simulation {
  return Simulation.fromSnapshot(JSON.parse(JSON.stringify(sim.toSnapshot())));
}

/** Instantánea comparable (sin la fecha de guardado). */
function state(sim: Simulation): unknown {
  const s = sim.toSnapshot() as unknown as Record<string, unknown>;
  delete s.savedAt;
  return JSON.parse(JSON.stringify(s));
}

describe('Guardar y cargar partida', () => {
  it('la partida cargada es idéntica a la original', () => {
    const sim = new Simulation({ seed: 77 });
    sim.step(4000);
    const loaded = roundTrip(sim);
    assert.deepEqual(state(loaded), state(sim));
    assert.equal(loaded.fingerprint(), sim.fingerprint());
  });

  it('cargar y seguir da exactamente la misma evolución (determinismo)', () => {
    // Con amenazas frecuentes, para cubrir depredadores, combates y rivales.
    const sim = new Simulation({ seed: 5, worldWidth: 120, worldHeight: 90, predatorChance: [1, 1, 1, 0], predatorCheckInterval: 300 });
    sim.step(6000);
    assert.ok(sim.predators.length + sim.colony.deaths.predation + sim.colony.predatorsKilled > 0 || sim.eventLog.recent(99).some((e) => e.category === 'threat'));
    const loaded = roundTrip(sim);
    sim.step(4000);
    loaded.step(4000);
    assert.equal(loaded.fingerprint(), sim.fingerprint());
    assert.deepEqual(state(loaded), state(sim), 'ningún estado oculto se pierde al guardar');
  });

  it('conserva historial, registro de eventos y el hormiguero excavado', () => {
    const sim = new Simulation({ seed: 3 });
    sim.step(12000);
    const loaded = roundTrip(sim);
    assert.equal(loaded.stats.all().length, sim.stats.all().length);
    assert.deepEqual(loaded.eventLog.all(), sim.eventLog.all());
    assert.ok(sim.eventLog.all().length > 0);
    assert.equal(loaded.underground.dugCount(), sim.underground.dugCount());
    assert.equal(loaded.world.totalFood(), sim.world.totalFood());
    assert.equal(loaded.foodLedger(), sim.foodLedger());
  });

  it('la partida cargada no comparte objetos con la original', () => {
    const sim = new Simulation({ seed: 8 });
    sim.step(500);
    const loaded = Simulation.fromSnapshot(sim.toSnapshot());
    loaded.ants[0]!.x += 5;
    loaded.world.food[0] = 99;
    assert.notEqual(sim.ants[0]!.x, loaded.ants[0]!.x);
    assert.notEqual(sim.world.food[0], 99);
  });

  it('cargar no re-anuncia las cámaras ya terminadas', () => {
    const sim = new Simulation({ seed: 3 });
    sim.step(3000);
    const loaded = roundTrip(sim);
    let announced = 0;
    loaded.events.on('nest:chamberComplete', () => announced++);
    loaded.step(1);
    assert.equal(announced, 0);
  });

  it('rechaza archivos que no son partidas o de versiones futuras', () => {
    assert.throws(() => validateSnapshot({ hello: 1 }), /no es una partida/);
    assert.throws(() => validateSnapshot(null), /no es una partida/);
    const snap = new Simulation({ seed: 1 }).toSnapshot();
    assert.throws(() => validateSnapshot({ ...snap, version: SAVE_VERSION + 1 }), /no compatible/);
    const { ants: _a, ...incomplete } = snap;
    assert.throws(() => validateSnapshot(incomplete), /falta «ants»/);
  });

  it('comprime con gzip y descomprime sin pérdidas', async () => {
    const sim = new Simulation({ seed: 2 });
    sim.step(1000);
    const text = JSON.stringify(sim.toSnapshot());
    const gz = await gzipText(text);
    assert.ok(gz.length < text.length / 3, `${gz.length} vs ${text.length}`);
    assert.equal(await gunzipText(gz), text);
    assert.equal(await gunzipText(new TextEncoder().encode(text)), text, 'acepta JSON sin comprimir');
  });
});
