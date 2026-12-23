import { Simulation } from '../sim/Simulation.ts';
import { SimRunner } from '../sim/SimRunner.ts';
import { gunzipText, gzipText } from '../sim/snapshot.ts';
import type { FromWorker, ToWorker } from './protocol.ts';

/**
 * Web Worker de la simulación (Fase 7). Hace avanzar la simulación a la
 * velocidad pedida, independiente de los frames de la interfaz, y le envía su
 * estado unas 30 veces por segundo (`captureFrame`). También guarda la
 * partida (serializar + comprimir) sin bloquear la interfaz.
 */
const FRAME_MS = 33;
/** Tope de ticks por vuelta del bucle (≈ 25 ms de cálculo en un equipo normal). */
const MAX_TICKS_PER_LOOP = 400;

const post = (msg: FromWorker, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(msg, transfer);

let sim: Simulation | null = null;
let gen = 0;
const runner = new SimRunner(MAX_TICKS_PER_LOOP);
runner.paused = true;
let last = performance.now();
let lastFrame = 0;
/** Marcas para enviar historial y rejillas fijas solo cuando cambian. */
let sentHistory = '';
let sentStatic = false;

function sendFrame(): void {
  if (!sim) return;
  const st = sim.stats;
  const log = sim.eventLog.all();
  const historyKey = `${st.all().length}:${st.latest()?.tick ?? -1}:${st.currentInterval()}:${log.length}:${log[log.length - 1]?.tick ?? -1}`;
  const history = historyKey !== sentHistory;
  sentHistory = historyKey;
  const state = sim.captureFrame(history, !sentStatic);
  sentStatic = true;
  post({ type: 'frame', gen, state, tps: runner.measuredTps() });
  lastFrame = performance.now();
}

function start(next: Simulation, nextGen: number): void {
  sim = next;
  gen = nextGen;
  sentHistory = '';
  sentStatic = false;
  sendFrame();
}

function loop(): void {
  const now = performance.now();
  if (sim) {
    runner.advance(sim, (now - last) / 1000, now / 1000);
    if (now - lastFrame >= FRAME_MS && !runner.paused) sendFrame();
  }
  last = now;
  setTimeout(loop, runner.paused ? 30 : 2);
}

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const msg = e.data;
  try {
    switch (msg.type) {
      case 'new':
        start(new Simulation(msg.overrides), msg.gen);
        break;
      case 'load':
        start(Simulation.fromSnapshot(JSON.parse(await gunzipText(msg.bytes))), msg.gen);
        break;
      case 'control': {
        const wasPaused = runner.paused;
        runner.paused = msg.paused;
        runner.setSpeed(msg.speed);
        // Al pausar, la interfaz recibe al momento el estado exacto en que se detuvo.
        if (msg.paused && !wasPaused) sendFrame();
        break;
      }
      case 'save': {
        if (!sim) throw new Error('No hay partida en curso.');
        const bytes = await gzipText(JSON.stringify(sim.toSnapshot()));
        post({ type: 'saved', id: msg.id, bytes }, [bytes.buffer]);
        break;
      }
    }
  } catch (err) {
    post({ type: 'error', id: msg.type === 'save' ? msg.id : undefined, message: (err as Error).message });
  }
};

loop();
