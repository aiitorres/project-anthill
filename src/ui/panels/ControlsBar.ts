import { fmt, h } from '../dom.ts';
import { SPEEDS } from '../SimRunner.ts';

export interface ControlsHandlers {
  onTogglePause(): void;
  onSpeed(speed: number): void;
  onReset(seed: number): void;
}

/** Barra superior: reloj, pausa, velocidad y reinicio con semilla. */
export class ControlsBar {
  readonly root: HTMLElement;
  private clock: HTMLElement;
  private tps: HTMLElement;
  private pauseBtn: HTMLButtonElement;
  private speedBtns = new Map<number, HTMLButtonElement>();
  private seedInput: HTMLInputElement;

  constructor(handlers: ControlsHandlers, initialSeed: number) {
    this.clock = h('span', { class: 'clock', text: 'Día 1' });
    this.tps = h('span', { class: 'tps muted' });
    this.pauseBtn = h('button', { class: 'btn', title: 'Pausa (Espacio)', onclick: () => handlers.onTogglePause() });
    const speeds = h(
      'div',
      { class: 'segmented', role: 'group', 'aria-label': 'Velocidad' },
      SPEEDS.map((s, i) => {
        const b = h('button', { class: 'seg', text: `${s}×`, title: `Velocidad ${s}× (tecla ${i + 1})`, onclick: () => handlers.onSpeed(s) });
        this.speedBtns.set(s, b);
        return b;
      }),
    );
    this.seedInput = h('input', { class: 'seed', type: 'number', value: initialSeed, title: 'Semilla del mundo' });
    const reset = h('button', {
      class: 'btn',
      text: 'Reiniciar',
      title: 'Reiniciar con la semilla (R)',
      onclick: () => handlers.onReset(this.currentSeed()),
    });
    const random = h('button', {
      class: 'btn ghost',
      text: '🎲',
      title: 'Nueva semilla aleatoria',
      onclick: () => {
        this.seedInput.value = String(Math.floor(Math.random() * 1e6));
        handlers.onReset(this.currentSeed());
      },
    });

    this.root = h('header', { class: 'topbar' }, [
      h('div', { class: 'brand' }, [h('span', { class: 'logo' }), h('span', { text: 'PROJECT ANTHILL' })]),
      h('div', { class: 'clock-box' }, [this.clock, this.tps]),
      h('div', { class: 'controls' }, [this.pauseBtn, speeds, h('span', { class: 'sep' }), this.seedInput, reset, random]),
    ]);
  }

  currentSeed(): number {
    const v = Number(this.seedInput.value);
    return Number.isFinite(v) ? Math.floor(v) : 1;
  }

  update(state: { paused: boolean; speed: number; day: number; tick: number; ticksPerDay: number; tps: number }): void {
    const hour = Math.floor(((state.tick % state.ticksPerDay) / state.ticksPerDay) * 24);
    this.clock.textContent = `Día ${state.day} · ${String(hour).padStart(2, '0')}:00`;
    this.tps.textContent = `${fmt(state.tps)} ticks/s`;
    this.pauseBtn.textContent = state.paused ? '▶ Reanudar' : '❚❚ Pausa';
    this.pauseBtn.classList.toggle('active', state.paused);
    for (const [s, b] of this.speedBtns) b.classList.toggle('active', s === state.speed);
  }
}
