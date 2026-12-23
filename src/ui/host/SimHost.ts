import { Simulation } from '../../sim/Simulation.ts';
import { SimRunner } from '../../sim/SimRunner.ts';
import { gunzipText, gzipText } from '../../sim/snapshot.ts';
import type { FromWorker, ToWorker } from '../../worker/protocol.ts';

/**
 * Dónde corre la simulación (Fase 7). La interfaz solo ve `sim`: en modo
 * local es la simulación real; en modo worker, un **espejo** que nunca avanza
 * y que recibe el estado del worker (`applyState`). Paneles y renderizadores
 * no distinguen los dos casos.
 */
export interface SimHost {
  readonly mode: 'local' | 'worker';
  readonly sim: Simulation;
  paused: boolean;
  readonly speed: number;
  setSpeed(speed: number): void;
  togglePause(): void;
  /** Llamado en cada frame de animación (el modo local avanza aquí la simulación). */
  frame(dtSeconds: number, nowSeconds: number): void;
  measuredTps(): number;
  /** Partida nueva con esa semilla. */
  reset(seed: number): void;
  /** Carga una partida (gzip o JSON). Lanza un error legible si no es válida. */
  load(bytes: Uint8Array): Promise<void>;
  /** La partida en curso, comprimida. */
  save(): Promise<Uint8Array>;
  /** Se llama cuando `sim` pasa a ser otra (reinicio o carga). */
  onSimChanged: (sim: Simulation) => void;
}

/** Carga en el hilo principal (también valida, para dar el error al momento). */
async function parseSave(bytes: Uint8Array): Promise<Simulation> {
  return Simulation.fromSnapshot(JSON.parse(await gunzipText(bytes)));
}

/** La simulación corre en el hilo principal, avanzada en cada frame (como hasta la Fase 6). */
export class LocalHost implements SimHost {
  readonly mode = 'local' as const;
  sim: Simulation;
  onSimChanged: (sim: Simulation) => void = () => {};
  private runner = new SimRunner();

  constructor(seed: number) {
    this.sim = new Simulation({ seed });
  }

  get paused(): boolean {
    return this.runner.paused;
  }
  set paused(v: boolean) {
    this.runner.paused = v;
  }
  get speed(): number {
    return this.runner.speed;
  }
  setSpeed(speed: number): void {
    this.runner.setSpeed(speed);
  }
  togglePause(): void {
    this.runner.togglePause();
  }
  frame(dt: number, now: number): void {
    this.runner.advance(this.sim, dt, now);
  }
  measuredTps(): number {
    return this.runner.measuredTps();
  }
  reset(seed: number): void {
    this.replace(new Simulation({ seed }));
  }
  async load(bytes: Uint8Array): Promise<void> {
    this.replace(await parseSave(bytes));
  }
  async save(): Promise<Uint8Array> {
    return gzipText(JSON.stringify(this.sim.toSnapshot()));
  }
  private replace(sim: Simulation): void {
    this.sim = sim;
    this.onSimChanged(sim);
  }
}

/**
 * La simulación corre en un Web Worker. La partida nueva o cargada se crea
 * a la vez aquí (el espejo) y en el worker: al ser determinista, los dos
 * empiezan idénticos, y a partir de ahí el espejo recibe los estados del
 * worker. Guardar se hace en el worker.
 */
export class WorkerHost implements SimHost {
  readonly mode = 'worker' as const;
  sim: Simulation;
  onSimChanged: (sim: Simulation) => void = () => {};
  private worker: Worker;
  private gen = 0;
  private _paused = false;
  private _speed = 1;
  private tps = 0;
  private nextId = 1;
  private pending = new Map<number, { resolve: (b: Uint8Array) => void; reject: (e: Error) => void }>();
  /** Errores sin petición asociada (p. ej. el worker no pudo cargar). */
  onError: (message: string) => void = () => {};

  constructor(seed: number, worker: Worker) {
    this.worker = worker;
    this.sim = new Simulation({ seed });
    worker.onmessage = (e: MessageEvent<FromWorker>) => this.receive(e.data);
    this.post({ type: 'new', gen: this.gen, overrides: { seed } });
    this.sendControl();
  }

  get paused(): boolean {
    return this._paused;
  }
  set paused(v: boolean) {
    this._paused = v;
    this.sendControl();
  }
  get speed(): number {
    return this._speed;
  }
  setSpeed(speed: number): void {
    this._speed = speed;
    this.sendControl();
  }
  togglePause(): void {
    this.paused = !this._paused;
  }
  frame(): void {
    // La simulación avanza en el worker.
  }
  measuredTps(): number {
    return this._paused ? 0 : this.tps;
  }

  reset(seed: number): void {
    this.gen++;
    this.post({ type: 'new', gen: this.gen, overrides: { seed } });
    this.sendControl();
    this.sim = new Simulation({ seed });
    this.onSimChanged(this.sim);
  }

  async load(bytes: Uint8Array): Promise<void> {
    const sim = await parseSave(bytes); // valida aquí: el error llega al momento
    this.gen++;
    this.post({ type: 'load', gen: this.gen, bytes });
    this.sendControl();
    this.sim = sim;
    this.onSimChanged(sim);
  }

  save(): Promise<Uint8Array> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.post({ type: 'save', id });
    });
  }

  private sendControl(): void {
    this.post({ type: 'control', paused: this._paused, speed: this._speed });
  }

  private post(msg: ToWorker): void {
    this.worker.postMessage(msg);
  }

  private receive(msg: FromWorker): void {
    if (msg.type === 'frame') {
      if (msg.gen !== this.gen) return; // estado de una partida anterior
      this.sim.applyState(msg.state);
      this.tps = msg.tps;
    } else if (msg.type === 'saved') {
      this.pending.get(msg.id)?.resolve(msg.bytes);
      this.pending.delete(msg.id);
    } else if (msg.id !== undefined && this.pending.has(msg.id)) {
      this.pending.get(msg.id)!.reject(new Error(msg.message));
      this.pending.delete(msg.id);
    } else {
      this.onError(msg.message);
    }
  }
}

/**
 * Crea el anfitrión: worker si el navegador lo permite (y no se pidió
 * `?worker=0`); si no, local.
 */
export function createHost(seed: number, preferWorker: boolean): SimHost {
  if (preferWorker && typeof Worker !== 'undefined') {
    try {
      const worker = new Worker(new URL('../../worker/sim.worker.ts', import.meta.url), { type: 'module' });
      return new WorkerHost(seed, worker);
    } catch {
      // p. ej. abierto como file:// → modo local
    }
  }
  return new LocalHost(seed);
}
