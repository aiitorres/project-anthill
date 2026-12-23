import { BASE_TICKS_PER_SECOND } from './config.ts';

/** Velocidades (× tiempo real). 50× y 100× (Fase 7) son fluidas con la simulación en un Web Worker. */
export const SPEEDS = [1, 2, 5, 10, 20, 50, 100] as const;

export interface Steppable {
  step(ticks: number): void;
}

/**
 * Reloj de paso fijo: convierte tiempo real en ticks de simulación según la
 * velocidad. Sin dependencias del DOM: lo usan la interfaz (modo local) y el
 * Web Worker (probado en tests/ui.test.ts).
 */
export class SimRunner {
  speed = 1;
  paused = false;
  /** Tope de ticks por frame para no bloquear la UI en equipos lentos. */
  maxTicksPerFrame: number;
  private accumulator = 0;
  private tpsWindow: { t: number; ticks: number }[] = [];

  constructor(maxTicksPerFrame = 120) {
    this.maxTicksPerFrame = maxTicksPerFrame;
  }

  /** @returns ticks ejecutados. */
  advance(target: Steppable, dtSeconds: number, nowSeconds = 0): number {
    if (this.paused) return 0;
    // Un frame muy largo (pestaña en segundo plano) no debe generar avalancha.
    const dt = Math.min(dtSeconds, 0.25);
    this.accumulator += dt * BASE_TICKS_PER_SECOND * this.speed;
    let n = Math.floor(this.accumulator);
    if (n > this.maxTicksPerFrame) {
      n = this.maxTicksPerFrame;
      this.accumulator = 0; // se descarta el atraso: la simulación va más lenta, no se congela
    } else {
      this.accumulator -= n;
    }
    if (n > 0) target.step(n);
    this.trackTps(nowSeconds, n);
    return n;
  }

  togglePause(): void {
    this.paused = !this.paused;
  }

  setSpeed(speed: number): void {
    this.speed = speed;
  }

  /** Ticks por segundo reales medidos en el último segundo. */
  measuredTps(): number {
    if (this.tpsWindow.length < 2) return 0;
    const first = this.tpsWindow[0]!;
    const last = this.tpsWindow[this.tpsWindow.length - 1]!;
    const span = last.t - first.t;
    if (span <= 0) return 0;
    let ticks = 0;
    for (let i = 1; i < this.tpsWindow.length; i++) ticks += this.tpsWindow[i]!.ticks;
    return ticks / span;
  }

  private trackTps(now: number, ticks: number): void {
    this.tpsWindow.push({ t: now, ticks });
    while (this.tpsWindow.length > 2 && now - this.tpsWindow[0]!.t > 1) this.tpsWindow.shift();
  }
}
