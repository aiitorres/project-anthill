import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { Worker as NodeWorker } from 'node:worker_threads';
import { Simulation } from '../src/sim/Simulation.ts';
import { gunzipText } from '../src/sim/snapshot.ts';
import { WorkerHost } from '../src/ui/host/SimHost.ts';

/** Un worker de Node con la interfaz de un Web Worker del navegador. */
function browserLikeWorker(): { worker: Worker; terminate: () => Promise<number> } {
  const nw = new NodeWorker(new URL('./support/worker-shim.ts', import.meta.url));
  const like = {
    onmessage: null as ((e: { data: unknown }) => void) | null,
    postMessage: (m: unknown) => nw.postMessage(m),
  };
  nw.on('message', (data) => like.onmessage?.({ data }));
  return { worker: like as unknown as Worker, terminate: () => nw.terminate() };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean, what: string, timeout = 15000): Promise<void> {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > timeout) throw new Error(`tiempo agotado esperando: ${what}`);
    await sleep(20);
  }
}

/** Pausa y espera a que el espejo reciba el estado exacto en que se detuvo. */
async function pauseAndSettle(host: WorkerHost): Promise<void> {
  host.paused = true;
  let last = -1;
  await until(() => {
    const t = host.sim.tick;
    const stable = t === last;
    last = t;
    return stable;
  }, 'pausa');
  await sleep(150);
}

describe('Simulación en un Web Worker', () => {
  const { worker, terminate } = browserLikeWorker();
  const host = new WorkerHost(42, worker);
  after(() => terminate());

  it('el espejo recibe la partida del worker, idéntica a simularla aquí', async () => {
    host.setSpeed(100);
    await until(() => host.sim.tick > 600, 'avance del worker');
    await pauseAndSettle(host);
    const local = new Simulation({ seed: 42 });
    local.step(host.sim.tick);
    assert.equal(host.sim.fingerprint(), local.fingerprint());
    assert.ok(host.sim.stats.all().length > 1, 'recibe el historial');
  });

  it('guardar en el worker devuelve exactamente el estado que muestra la interfaz', async () => {
    const bytes = await host.save();
    const saved = Simulation.fromSnapshot(JSON.parse(await gunzipText(bytes)));
    assert.equal(saved.fingerprint(), host.sim.fingerprint());
  });

  it('cargar una partida en el worker y seguir da la misma evolución', async () => {
    const source = new Simulation({ seed: 9 });
    source.step(1500);
    const bytes = new TextEncoder().encode(JSON.stringify(source.toSnapshot()));
    await host.load(bytes);
    assert.equal(host.sim.tick, 1500);
    host.paused = false;
    await until(() => host.sim.tick > 2100, 'avance tras cargar');
    await pauseAndSettle(host);
    source.step(host.sim.tick - 1500);
    assert.equal(host.sim.fingerprint(), source.fingerprint());
  });

  it('reiniciar descarta los estados de la partida anterior', async () => {
    host.reset(7);
    assert.equal(host.sim.tick, 0);
    assert.equal(host.sim.config.seed, 7);
    host.paused = false;
    await until(() => host.sim.tick > 300, 'avance tras reiniciar');
    await pauseAndSettle(host);
    const local = new Simulation({ seed: 7 });
    local.step(host.sim.tick);
    assert.equal(host.sim.fingerprint(), local.fingerprint());
  });

  it('un archivo inválido se rechaza sin tocar la partida en curso', async () => {
    const before = host.sim.fingerprint();
    await assert.rejects(() => host.load(new TextEncoder().encode('{"hola":1}')), /no es una partida/);
    assert.equal(host.sim.fingerprint(), before);
  });
});
