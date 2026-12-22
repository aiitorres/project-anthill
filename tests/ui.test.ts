import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BASE_TICKS_PER_SECOND } from '../src/sim/config.ts';
import { SimRunner } from '../src/ui/SimRunner.ts';

/** Contador de ticks que cumple la interfaz Steppable. */
const counter = () => ({ ticks: 0, step(n: number) { this.ticks += n; } });

describe('SimRunner (reloj de la UI)', () => {
  it('convierte tiempo real en ticks según la velocidad', () => {
    const r = new SimRunner(1000);
    const c = counter();
    r.advance(c, 1); // dt se limita a 0.25 s → 7.5 ticks: ejecuta 7 y guarda 0.5
    assert.equal(c.ticks, Math.floor(BASE_TICKS_PER_SECOND * 0.25));
    r.setSpeed(10);
    for (let i = 0; i < 10; i++) r.advance(c, 0.1);
    // 1 s a 10× = 300 ticks, más la fracción pendiente (sin pérdidas).
    assert.equal(c.ticks, Math.floor(BASE_TICKS_PER_SECOND * 0.25 + BASE_TICKS_PER_SECOND * 10 + 1e-9));
  });

  it('acumula fracciones de tick entre frames', () => {
    const r = new SimRunner();
    const c = counter();
    for (let i = 0; i < 60; i++) r.advance(c, 1 / 60);
    assert.equal(c.ticks, BASE_TICKS_PER_SECOND);
  });

  it('no avanza en pausa', () => {
    const r = new SimRunner();
    const c = counter();
    r.togglePause();
    assert.equal(r.advance(c, 0.1), 0);
    assert.equal(c.ticks, 0);
  });

  it('respeta el tope de ticks por frame y descarta el atraso', () => {
    const r = new SimRunner(5);
    r.setSpeed(20);
    const c = counter();
    assert.equal(r.advance(c, 0.25), 5);
    assert.equal(r.advance(c, 0), 0);
  });
});
