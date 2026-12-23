import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Simulation } from '../src/sim/Simulation.ts';
import { statsToCsv } from '../src/stats/export.ts';
import { Camera } from '../src/ui/render/Camera.ts';

const close = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) < eps;

describe('Cámara (zoom y desplazamiento)', () => {
  const make = () => {
    const c = new Camera(200, 140);
    c.setView(1000, 700); // escala de ajuste 5
    return c;
  };

  it('con zoom 1 el mundo entero cabe y está centrado', () => {
    const c = make();
    assert.equal(c.scale, 5);
    assert.deepEqual(c.worldToScreen(0, 0), { x: 0, y: 0 });
    assert.deepEqual(c.worldToScreen(200, 140), { x: 1000, y: 700 });
  });

  it('pantalla ↔ mundo son inversas', () => {
    const c = make();
    c.zoomAt(300, 200, 3);
    c.panBy(-40, 25);
    const w = c.screenToWorld(123, 456);
    const p = c.worldToScreen(w.x, w.y);
    assert.ok(close(p.x, 123) && close(p.y, 456));
  });

  it('el zoom mantiene fijo el punto bajo el cursor', () => {
    const c = make();
    const before = c.screenToWorld(700, 300);
    c.zoomAt(700, 300, 2.5);
    const after = c.screenToWorld(700, 300);
    assert.ok(close(before.x, after.x) && close(before.y, after.y));
    assert.equal(c.zoom, 2.5);
  });

  it('el zoom está acotado y no se puede alejar más que el mapa completo', () => {
    const c = make();
    c.zoomAt(500, 350, 1000);
    assert.equal(c.zoom, Camera.MAX_ZOOM);
    c.zoomAt(500, 350, 1e-6);
    assert.equal(c.zoom, 1);
    assert.deepEqual([c.cx, c.cy], [100, 70]);
  });

  it('desplazar mueve el mundo con el ratón y no deja salir el mapa de la vista', () => {
    const c = make();
    c.zoomAt(500, 350, 4);
    const cx = c.cx;
    c.panBy(100, 0); // arrastrar a la derecha → se ve más a la izquierda
    assert.ok(close(c.cx, cx - 100 / c.scale));
    c.panBy(1e6, 1e6);
    const tl = c.screenToWorld(0, 0);
    assert.ok(close(tl.x, 0) && close(tl.y, 0), 'el borde del mundo queda en el borde de la vista');
  });

  it('centrar en un punto (seguir a una hormiga) y reiniciar', () => {
    const c = make();
    c.zoomAt(0, 0, 4);
    c.centerOn(80, 60);
    assert.deepEqual([c.cx, c.cy], [80, 60]);
    c.reset();
    assert.deepEqual([c.zoom, c.cx, c.cy], [1, 100, 70]);
  });
});

describe('Exportar estadísticas (CSV)', () => {
  it('una fila por muestra, con día, métricas y castas', () => {
    const sim = new Simulation({ seed: 4 });
    sim.step(2000);
    const csv = statsToCsv(sim.stats.all(), sim.config.ticksPerDay);
    const lines = csv.trim().split('\n');
    const header = lines[0]!.split(',');
    assert.equal(lines.length, sim.stats.all().length + 1);
    assert.deepEqual(header.slice(0, 3), ['day', 'tick', 'population']);
    assert.ok(header.includes('caste_worker') && header.includes('caste_soldier') && header.includes('threat'));
    const last = lines.at(-1)!.split(',');
    assert.equal(last.length, header.length);
    assert.equal(Number(last[header.indexOf('population')]), sim.stats.latest()!.population);
    assert.ok(lines.every((l) => !l.includes('NaN') && !l.includes('undefined')));
    assert.equal(statsToCsv([], 1800), '');
  });
});
