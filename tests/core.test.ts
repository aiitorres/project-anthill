import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EventBus } from '../src/core/events.ts';
import { angleDelta, clamp, wrapAngle } from '../src/core/math.ts';
import { Rng } from '../src/core/rng.ts';

describe('Rng', () => {
  it('es determinista para la misma semilla', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    for (let i = 0; i < 100; i++) assert.equal(a.next(), b.next());
  });

  it('produce secuencias distintas con semillas distintas', () => {
    assert.notEqual(new Rng(1).next(), new Rng(2).next());
  });

  it('respeta los rangos', () => {
    const r = new Rng(7);
    for (let i = 0; i < 1000; i++) {
      const v = r.next();
      assert.ok(v >= 0 && v < 1);
      const n = r.int(3, 6);
      assert.ok(Number.isInteger(n) && n >= 3 && n < 6);
    }
  });

  it('puede restaurar su estado', () => {
    const r = new Rng(9);
    r.next();
    const st = r.getState();
    const x = r.next();
    r.setState(st);
    assert.equal(r.next(), x);
  });
});

describe('math', () => {
  it('wrapAngle normaliza a (-PI, PI]', () => {
    assert.ok(Math.abs(wrapAngle(3 * Math.PI) - Math.PI) < 1e-9);
    assert.ok(Math.abs(wrapAngle(-Math.PI / 2) + Math.PI / 2) < 1e-9);
  });
  it('angleDelta toma el camino corto', () => {
    assert.ok(Math.abs(angleDelta(Math.PI - 0.1, -Math.PI + 0.1) - 0.2) < 1e-9);
  });
  it('clamp', () => {
    assert.equal(clamp(5, 0, 1), 1);
    assert.equal(clamp(-5, 0, 1), 0);
  });
});

describe('EventBus', () => {
  it('entrega eventos y permite desuscribirse', () => {
    const bus = new EventBus<{ ping: number }>();
    const got: number[] = [];
    const off = bus.on('ping', (n) => got.push(n));
    bus.emit('ping', 1);
    off();
    bus.emit('ping', 2);
    assert.deepEqual(got, [1]);
  });
});
