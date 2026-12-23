import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { WORKER_STATES, workerBehavior } from '../src/behavior/castes/worker.ts';
import { NURSE_STATES } from '../src/behavior/castes/nurse.ts';
import { Rng } from '../src/core/rng.ts';
import {
  buildInitialNest,
  chamberCapacity,
  chambersNeeded,
  chooseSite,
  discCells,
  planTunnel,
  plansAvoidRock,
} from '../src/ecosystem/nestPlanner.ts';
import { DUG, ROCK, SOIL, UNREACHABLE, Underground } from '../src/ecosystem/Underground.ts';
import { makeConfig, type ConfigOverrides } from '../src/sim/config.ts';
import { Simulation } from '../src/sim/Simulation.ts';
import { controlledSim, inChamber } from './helpers.ts';

const FAST_LIFE: ConfigOverrides = {
  worldWidth: 100,
  worldHeight: 70,
  rockCount: 4,
  initialFoodPatches: 4,
  maxWorldFood: 900,
  lifespanScale: 0.1,
  eggTicks: 600,
  larvaTicks: 1200,
  pupaTicks: 600,
  queenMaxEggsPerDay: 20,
};

/** Rejilla pequeña con un pozo vertical desde la entrada. */
function shaftGrid(): Underground {
  const ug = new Underground(21, 12);
  for (let y = 1; y < 6; y++) ug.dig(ug.idx(10, y));
  return ug;
}

describe('Underground: rejilla y campos de distancia', () => {
  it('excavar cambia la celda, invalida los campos y completa la cámara', () => {
    const ug = shaftGrid();
    const cells = discCells(ug, 10.5, 8.5, 1.5);
    const tunnel = planTunnel(ug, cells)!;
    const ch = ug.addChamber('storage', 10.5, 8.5, 1.5, cells, tunnel);
    assert.equal(ch.complete, false);
    assert.ok(ug.remainingDigCells() > 0);
    assert.ok(ug.isBlocked(10.5, 8.5));
    const before = ug.version;
    const field = ug.entranceField();
    assert.equal(field[ug.idx(10, 5)], 5);
    ug.digInstantly(ch);
    assert.ok(ug.version > before);
    assert.equal(ch.complete, true);
    assert.equal(ug.remainingDigCells(), 0);
    assert.notEqual(ug.entranceField(), field, 'el campo se recalcula tras excavar');
    assert.ok(ug.entranceField()[ug.idx(10, 8)]! < UNREACHABLE);
    assert.equal(ug.chamberAt(10.5, 8.5)?.id, ch.id);
  });

  it('el campo de distancia es BFS en 4-vecindad y marca lo inalcanzable', () => {
    const ug = shaftGrid();
    ug.dig(ug.idx(11, 5));
    ug.dig(ug.idx(12, 5));
    ug.dig(ug.idx(3, 9)); // celda aislada
    const f = ug.entranceField();
    assert.equal(f[ug.idx(10, 0)], 0);
    assert.equal(f[ug.idx(12, 5)], 7);
    assert.equal(f[ug.idx(3, 9)], UNREACHABLE);
    assert.equal(f[ug.idx(0, 0)], UNREACHABLE, 'la tierra no es transitable');
  });

  it('el frente de excavación son las celdas planificadas junto a lo excavado', () => {
    const ug = shaftGrid();
    const cells = discCells(ug, 10.5, 9.5, 1.5);
    ug.addChamber('waste', 10.5, 9.5, 1.5, cells, planTunnel(ug, cells)!);
    const frontier = ug.digFrontier();
    assert.equal(frontier.length, 1);
    assert.equal(frontier[0], ug.idx(10, 6));
  });
});

describe('Planificador del hormiguero', () => {
  const cfg = makeConfig();

  it('el nido inicial tiene cámara real, de cría y almacén conectados a la entrada', () => {
    const ug = buildInitialNest(cfg, new Rng(3));
    const f = ug.entranceField();
    for (const kind of ['royal', 'brood', 'storage'] as const) {
      const [ch] = ug.completeChambers(kind);
      assert.ok(ch, `falta ${kind}`);
      assert.ok(f[ug.idx(Math.floor(ch.cx), Math.floor(ch.cy))]! < UNREACHABLE, `${kind} conectada`);
    }
    const planned = ug.activePlans().map((c) => c.kind).sort();
    assert.deepEqual(planned, ['rest', 'waste'], 'descanso y residuos quedan por excavar');
    assert.ok(ug.digFrontier().length > 0);
    assert.ok(plansAvoidRock(ug));
  });

  it('las cámaras nuevas no se solapan y su túnel conecta con lo excavado', () => {
    const ug = buildInitialNest(cfg, new Rng(8));
    const rng = new Rng(8);
    for (let i = 0; i < 4; i++) {
      const site = chooseSite(ug, 'storage', cfg.chamberRadius, rng);
      assert.ok(site, 'encuentra sitio');
      for (const c of [...site.cells, ...site.tunnel]) {
        assert.equal(ug.cells[c], SOIL);
        assert.equal(ug.plannedFor[c], -1);
      }
      ug.digInstantly(ug.addChamber('storage', site.cx, site.cy, cfg.chamberRadius, site.cells, site.tunnel));
      assert.ok(ug.entranceField()[ug.idx(Math.floor(site.cx), Math.floor(site.cy))]! < UNREACHABLE);
    }
  });

  it('el túnel rodea la roca', () => {
    const ug = shaftGrid();
    for (let x = 5; x <= 15; x++) ug.setRock(x, 6); // muro bajo el pozo
    const cells = discCells(ug, 10.5, 9.5, 1.2);
    const tunnel = planTunnel(ug, cells)!;
    assert.ok(tunnel, 'encuentra un rodeo');
    for (const c of tunnel) assert.notEqual(ug.cells[c], ROCK);
    assert.ok(tunnel.length > 6, 'el rodeo es más largo que el camino recto');
  });

  it('decide qué cámaras hacen falta según la ocupación', () => {
    const ug = buildInitialNest(cfg, new Rng(3));
    for (const ch of ug.activePlans()) ug.digInstantly(ch);
    const storage = chamberCapacity(ug, 'storage', cfg);
    const brood = chamberCapacity(ug, 'brood', cfg);
    const base = { food: 0, brood: 0, adults: 10, wasteCorpses: 0 };
    assert.deepEqual(chambersNeeded(ug, base, cfg), []);
    assert.deepEqual(chambersNeeded(ug, { ...base, adults: 100, food: storage }, cfg), ['storage']);
    assert.deepEqual(
      chambersNeeded(ug, { ...base, adults: 1, food: storage }, cfg),
      [],
      'almacenes llenos pero de sobra para la población: no excava más',
    );
    assert.deepEqual(chambersNeeded(ug, { ...base, brood }, cfg), ['brood']);
    ug.addChamber('brood', 5, 5, 1, [], [ug.idx(1, 1)]); // plan en curso
    assert.deepEqual(chambersNeeded(ug, { ...base, brood }, cfg), [], 'no repite un plan en curso');
  });
});

describe('Excavación', () => {
  it('una obrera excava una celda del frente y saca la tierra a la superficie', () => {
    const sim = controlledSim();
    const dug: number[] = [];
    sim.events.on('nest:dug', (e) => dug.push(e.cell));
    const ant = sim.spawnAnt('worker', sim.world.nest.x, sim.world.nest.y);
    ant.hunger = 0;
    sim.step(1);
    workerBehavior.transition(ant, WORKER_STATES.dig, sim);
    for (let i = 0; i < 3000 && sim.colony.soilExcavated === 0; i++) sim.step();
    assert.equal(dug.length, 1);
    assert.equal(sim.underground.cells[dug[0]!], DUG);
    assert.equal(sim.colony.soilExcavated, 1, 'la tierra llegó al exterior');
    assert.equal(ant.layer, 'surface');
    assert.equal(ant.cargo, null);
  });

  it('varias excavadoras completan las cámaras planificadas y aumenta la capacidad', () => {
    const sim = controlledSim({ diggerFraction: 1 });
    const completed: string[] = [];
    sim.events.on('nest:chamberComplete', (e) => completed.push(e.kind));
    for (let i = 0; i < 8; i++) {
      const a = sim.spawnAnt('worker', sim.world.nest.x, sim.world.nest.y);
      a.hunger = 0;
      a.lifespan = 1e9;
    }
    const toDig = sim.underground.remainingDigCells();
    assert.equal(sim.nestStatus.wasteCapacity, 0);
    for (let i = 0; i < 40000 && sim.underground.activePlans().length > 0; i++) sim.step();
    sim.step(600); // que terminen de sacar la última tierra (y se emitan los eventos)
    assert.deepEqual(completed.sort(), ['rest', 'waste']);
    assert.ok(sim.nestStatus.wasteCapacity > 0 && sim.nestStatus.restCapacity > 0);
    assert.equal(sim.colony.soilExcavated, toDig, 'cada celda excavada es una carga de tierra');
  });
});

describe('Almacenes', () => {
  it('las reservas no superan la capacidad de los almacenes', () => {
    const sim = controlledSim({ initialColonyFood: 0 });
    const cap = sim.nestStatus.storageCapacity;
    assert.ok(cap > 0);
    assert.equal(sim.colony.store(cap + 50), cap);
    assert.equal(sim.colony.storageFree(), 0);
  });

  it('la obrera baja al almacén a guardar y, si está lleno, espera con la carga', () => {
    const sim = controlledSim({ initialColonyFood: 0 });
    const ant = sim.spawnAnt('worker', sim.world.nest.x + 8, sim.world.nest.y);
    ant.hunger = 0;
    ant.carrying = 1;
    sim.colony.foodStored = sim.nestStatus.storageCapacity; // lleno
    workerBehavior.transition(ant, WORKER_STATES.return, sim);
    for (let i = 0; i < 1500 && sim.underground.chamberAt(ant.x, ant.y)?.kind !== 'storage'; i++) sim.step();
    sim.step(50);
    assert.equal(ant.layer, 'underground');
    assert.equal(ant.state, WORKER_STATES.store);
    // Solo cabe lo que ella misma libera al comer (centésimas): espera con casi toda la carga.
    assert.ok(ant.carrying > 0.9, `carga ${ant.carrying}`);
    assert.equal(ant.knownStorageFull, true);
    sim.colony.foodStored -= 5; // se libera sitio
    sim.step(5);
    assert.equal(ant.carrying, 0);
    assert.ok(Math.abs(sim.colony.foodDelivered - 1) < 1e-9);
  });

  it('con los almacenes llenos, las obreras se quedan en reserva en vez de forrajear', () => {
    const sim = controlledSim();
    const ant = sim.spawnAnt('worker', sim.world.nest.x, sim.world.nest.y);
    ant.hunger = 0;
    sim.colony.foodStored = sim.nestStatus.storageCapacity;
    sim.step(5);
    assert.equal(ant.state, WORKER_STATES.idle);
    sim.step(400);
    assert.equal(ant.layer, 'underground');
    sim.colony.foodStored = 0;
    for (let i = 0; i < 200 && ant.state === WORKER_STATES.idle; i++) sim.step();
    assert.equal(ant.state, WORKER_STATES.explore, 'con sitio libre vuelve a forrajear');
  });
});

describe('Reina y cría en sus cámaras', () => {
  it('la reina no pone si las cámaras de cría están llenas', () => {
    const sim = controlledSim({ initialColonyFood: 100, queenMaxEggsPerDay: 1800 });
    const p = inChamber(sim, 'royal');
    const q = sim.spawnQueen(p.x, p.y);
    q.hunger = 0;
    const cap = sim.nestStatus.broodCapacity;
    const b = inChamber(sim, 'brood');
    for (let i = 0; i < cap; i++) sim.addBrood(b.x, b.y, 'pupa').stageTicks = -1e9;
    sim.step(200);
    assert.equal(sim.colony.eggsLaid, 0);
    sim.brood.splice(0, 5);
    sim.step(200);
    assert.equal(sim.colony.eggsLaid, 5, 'pone hasta llenar el sitio liberado');
  });

  it('las nodrizas llevan los huevos de la cámara real a la de cría', () => {
    const sim = controlledSim({ initialColonyFood: 10, eggTicks: 1e6 });
    const r = inChamber(sim, 'royal');
    const egg = sim.addBrood(r.x, r.y, 'egg');
    const n = inChamber(sim, 'brood');
    const nurse = sim.spawnAnt('nurse', n.x, n.y, false, 'underground');
    nurse.hunger = 0;
    let carried = false;
    for (let i = 0; i < 2000 && sim.underground.chamberAt(egg.x, egg.y)?.kind !== 'brood'; i++) {
      sim.step();
      if (egg.carriedBy === nurse.id) carried = true;
    }
    assert.ok(carried, 'la nodriza lo transportó');
    assert.equal(sim.underground.chamberAt(egg.x, egg.y)?.kind, 'brood');
    sim.step(3);
    assert.equal(egg.carriedBy, null);
    assert.equal(nurse.cargo, null);
    assert.ok([NURSE_STATES.tend, NURSE_STATES.moveEgg].includes(nurse.state as never));
  });
});

describe('Cadáveres y residuos', () => {
  it('cada muerte deja un cadáver; las obreras lo llevan a residuos y allí se descompone', () => {
    const sim = controlledSim({ corpseDecayTicks: 6000 });
    for (const ch of sim.underground.activePlans()) sim.underground.digInstantly(ch);
    const b = inChamber(sim, 'brood');
    const victim = sim.spawnAnt('nurse', b.x, b.y, false, 'underground');
    victim.health = 0;
    for (let i = 0; i < 3; i++) {
      const w = sim.spawnAnt('worker', sim.world.nest.x, sim.world.nest.y);
      w.hunger = 0;
      w.lifespan = 1e9;
    }
    const removed: number[] = [];
    sim.events.on('corpse:removed', (e) => removed.push(e.corpseId));
    sim.step(1);
    assert.equal(sim.corpses.length, 1);
    const corpse = sim.corpses[0]!;
    assert.equal(corpse.layer, 'underground');
    sim.step(1); // NestSystem lo cuenta al principio del tick siguiente
    assert.equal(sim.nestStatus.corpsesInNest, 1);
    for (let i = 0; i < 3000 && !corpse.inWaste; i++) sim.step();
    assert.ok(corpse.inWaste, 'llegó a la cámara de residuos');
    assert.equal(sim.underground.chamberAt(corpse.x, corpse.y)?.kind, 'waste');
    assert.deepEqual(removed, [corpse.id]);
    assert.equal(sim.colony.corpsesRemoved, 1);
    sim.step(6000);
    assert.equal(sim.corpses.length, 0, 'se descompuso');
  });

  it('un cadáver sin retirar en la cámara de cría la daña', () => {
    const sim = controlledSim({ pupaTicks: 1e9 });
    const b = inChamber(sim, 'brood');
    const pupa = sim.addBrood(b.x, b.y, 'pupa');
    sim.addCorpse('worker', 'underground', b.x, b.y);
    sim.step(100);
    assert.ok(pupa.health < 1, `salud ${pupa.health}`);
  });
});

describe('Descanso', () => {
  it('se recupera más rápido en una cámara de descanso', () => {
    const recovery = (inRestChamber: boolean) => {
      const sim = controlledSim();
      for (const ch of sim.underground.activePlans()) sim.underground.digInstantly(ch);
      const p = inRestChamber ? inChamber(sim, 'rest') : { x: sim.world.nest.x + 15, y: sim.world.nest.y };
      const a = sim.spawnAnt('worker', p.x, p.y, false, inRestChamber ? 'underground' : 'surface');
      a.hunger = 0;
      a.energy = 0.1;
      workerBehavior.transition(a, WORKER_STATES.rest, sim);
      for (let i = 0; i < 20; i++) workerBehavior.tick(a, sim);
      return a.energy - 0.1;
    };
    const inside = recovery(true);
    const outside = recovery(false);
    assert.ok(Math.abs(inside / outside - makeConfig().restChamberBonus) < 0.01, `${inside} vs ${outside}`);
  });
});

describe('Hormiguero: integración', () => {
  it('ninguna hormiga atraviesa la tierra; el nido crece; la comida se conserva', () => {
    const sim = new Simulation({ ...FAST_LIFE, seed: 21 });
    let spawned = 0;
    sim.events.on('food:spawned', (e) => (spawned += e.amount));
    const total = () => sim.foodLedger(); // todas las colonias
    const start = total();
    const initialChambers = sim.underground.completeChambers('storage').length;
    const ug = sim.underground;
    for (let t = 0; t < 14000; t += 50) {
      sim.step(50);
      for (const a of sim.ants) {
        if (a.layer === 'underground') assert.ok(!ug.isBlocked(a.x, a.y), `#${a.id} (${a.caste}/${a.state}) dentro de la tierra`);
      }
      for (const b of sim.brood) assert.ok(!ug.isBlocked(b.x, b.y), 'cría dentro de la tierra');
    }
    assert.ok(sim.colony.soilExcavated > 50, `excavadas ${sim.colony.soilExcavated}`);
    assert.ok(ug.completeChambers('waste').length > 0 && ug.completeChambers('rest').length > 0);
    assert.ok(ug.completeChambers('storage').length >= initialChambers);
    // Tolerancia: `putBack` devuelve comida que ya estaba dentro y puede pasarse
    // unas décimas (limitación 3 de PROJECT_STATUS).
    assert.ok(sim.colony.foodStored <= sim.colony.storageCapacity + 1, 'reservas dentro de la capacidad');
    assert.ok(sim.colony.corpsesRemoved > 0, 'se retiraron cadáveres');
    assert.ok(Math.abs(total() - start - spawned) < 1e-2, `${total()} vs ${start + spawned}`);
  });

  it('la comida que lleva una hormiga que muere bajo tierra vuelve a las reservas', () => {
    const sim = controlledSim({ initialColonyFood: 0 });
    const p = inChamber(sim, 'storage');
    const a = sim.spawnAnt('worker', p.x, p.y, false, 'underground');
    a.carrying = 0.7;
    a.health = 0;
    sim.step(1);
    assert.ok(Math.abs(sim.colony.foodStored - 0.7) < 1e-9);
    assert.equal(sim.world.totalFood(), 0);
  });

  it('es determinista con el hormiguero', () => {
    const a = new Simulation({ ...FAST_LIFE, seed: 5 });
    const b = new Simulation({ ...FAST_LIFE, seed: 5 });
    a.step(4000);
    b.step(4000);
    assert.equal(a.fingerprint(), b.fingerprint());
  });
});
