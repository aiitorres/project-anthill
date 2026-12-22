import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { WORKER_STATES, workerBehavior } from '../src/behavior/castes/worker.ts';
import { StateMachine, type FsmEntity } from '../src/behavior/StateMachine.ts';
import { moveForward } from '../src/behavior/steering.ts';
import { Rng } from '../src/core/rng.ts';
import { controlledSim, emptyWorld } from './helpers.ts';

describe('StateMachine', () => {
  it('ejecuta enter/exit y reinicia stateTicks al transicionar', () => {
    const log: string[] = [];
    const fsm = new StateMachine<FsmEntity, null>([
      { id: 'a', update: (e) => (e.stateTicks >= 2 ? 'b' : null), exit: () => log.push('exit a') },
      { id: 'b', enter: () => log.push('enter b'), update: () => null },
    ]);
    const e = { state: 'a', stateTicks: 0 };
    fsm.tick(e, null);
    assert.equal(e.state, 'a');
    fsm.tick(e, null);
    assert.equal(e.state, 'b');
    assert.equal(e.stateTicks, 0);
    assert.deepEqual(log, ['exit a', 'enter b']);
  });

  it('rechaza estados desconocidos y duplicados', () => {
    assert.throws(() => new StateMachine([{ id: 'x', update: () => null }, { id: 'x', update: () => null }]));
    const fsm = new StateMachine<FsmEntity, null>([{ id: 'a', update: () => 'zzz' }]);
    assert.throws(() => fsm.tick({ state: 'a', stateTicks: 0 }, null));
  });
});

describe('Locomoción', () => {
  it('rodea una pared en lugar de atravesarla', () => {
    const w = emptyWorld(40, 40);
    for (let y = 10; y < 30; y++) w.setObstacle(20, y); // pared vertical
    const ant = { x: 18, y: 20, heading: 0, id: 1, detourTicks: 0 } as Parameters<typeof moveForward>[0];
    const rng = new Rng(1);
    for (let i = 0; i < 200; i++) {
      moveForward(ant, w, 0.4, rng);
      assert.ok(!w.isBlocked(ant.x, ant.y));
    }
  });
});

describe('Obrera', () => {
  it('recoge comida al pisarla y pasa a regresar', () => {
    const sim = controlledSim();
    sim.world.addFood(10, 10, 5);
    const ant = sim.spawnAnt('worker', 10.5, 10.5);
    ant.hunger = 0;
    workerBehavior.tick(ant, sim);
    assert.equal(ant.state, WORKER_STATES.return);
    assert.equal(ant.carrying, 1);
    assert.equal(sim.world.totalFood(), 4);
  });

  it('detecta comida cercana y va a recolectarla', () => {
    const sim = controlledSim();
    sim.world.addFood(12, 10, 5);
    const ant = sim.spawnAnt('worker', 10.5, 10.5);
    ant.hunger = 0;
    ant.stateTicks = 4 - (ant.id % 4) - 1; // fuerza el escaneo en este tick
    workerBehavior.tick(ant, sim);
    assert.equal(ant.state, WORKER_STATES.collect);
    for (let i = 0; i < 50 && ant.state === WORKER_STATES.collect; i++) workerBehavior.tick(ant, sim);
    assert.equal(ant.state, WORKER_STATES.return);
  });

  it('regresa al nido con la carga, la entrega y deja rastro de comida', () => {
    const sim = controlledSim();
    const delivered: number[] = [];
    sim.events.on('food:delivered', (e) => delivered.push(e.amount));
    const before = sim.colony.foodStored;
    const ant = sim.spawnAnt('worker', 50, 20);
    ant.hunger = 0;
    ant.carrying = 1;
    workerBehavior.transition(ant, WORKER_STATES.return, sim);
    for (let i = 0; i < 400 && ant.carrying > 0; i++) sim.step();
    assert.equal(ant.carrying, 0);
    assert.deepEqual(delivered, [1]);
    assert.ok(sim.colony.foodDelivered === 1 && sim.colony.foodStored > before - 1);
    assert.ok(sim.pheromones.food.total() > 0);
    assert.equal(ant.state, WORKER_STATES.explore);
  });

  it('con hambre vuelve al nido a comer de las reservas', () => {
    const sim = controlledSim({ initialColonyFood: 10 });
    const ant = sim.spawnAnt('worker', 45, 20);
    ant.knownNestFood = 10;
    ant.hunger = 0.7;
    for (let i = 0; i < 400 && ant.hunger > 0.3; i++) sim.step();
    assert.ok(ant.hunger < 0.3, `hambre ${ant.hunger}`);
    assert.ok(sim.colony.foodStored < 10);
  });

  it('si sabe que el nido está vacío no vuelve a comer: sigue forrajeando', () => {
    const sim = controlledSim({ initialColonyFood: 0 });
    const ant = sim.spawnAnt('worker', 45, 20);
    ant.knownNestFood = 0;
    ant.hunger = 0.8;
    workerBehavior.tick(ant, sim);
    assert.equal(ant.state, WORKER_STATES.explore);
  });

  it('con hambre y sobre comida, come directamente de la fuente', () => {
    const sim = controlledSim();
    sim.world.addFood(5, 5, 5);
    const ant = sim.spawnAnt('worker', 5.5, 5.5);
    ant.hunger = 0.9;
    workerBehavior.tick(ant, sim);
    assert.ok(ant.hunger < 0.1);
    assert.equal(ant.carrying, 1);
  });

  it('descansa con energía baja y se recupera', () => {
    const sim = controlledSim();
    const ant = sim.spawnAnt('worker', 10, 10);
    ant.energy = 0.05;
    ant.hunger = 0;
    workerBehavior.tick(ant, sim);
    assert.equal(ant.state, WORKER_STATES.rest);
    const { x, y } = ant;
    for (let i = 0; i < 400 && ant.state === WORKER_STATES.rest; i++) workerBehavior.tick(ant, sim);
    assert.equal(ant.state, WORKER_STATES.explore);
    assert.ok(ant.energy >= 0.9);
    assert.ok(Math.abs(ant.x - x) < 1 && Math.abs(ant.y - y) < 1);
  });
});
