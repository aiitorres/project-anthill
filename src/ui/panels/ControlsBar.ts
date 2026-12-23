import { SEASON_LABELS, WEATHER_LABELS, type Environment } from '../../ecosystem/climate.ts';
import { fmt, h } from '../dom.ts';
import { SPEEDS } from '../SimRunner.ts';

export interface ControlsHandlers {
  onTogglePause(): void;
  onSpeed(speed: number): void;
  onReset(seed: number): void;
  /** Partida (Fase 6). */
  onSave(): void;
  onLoad(): void;
  onDownload(): void;
  onOpenFile(file: File): void;
  onExportCsv(): void;
}

/** Barra superior: reloj, pausa, velocidad y reinicio con semilla. */
export class ControlsBar {
  readonly root: HTMLElement;
  private clock: HTMLElement;
  private weather: HTMLElement;
  private tps: HTMLElement;
  private pauseBtn: HTMLButtonElement;
  private speedBtns = new Map<number, HTMLButtonElement>();
  private seedInput: HTMLInputElement;

  constructor(handlers: ControlsHandlers, initialSeed: number) {
    this.clock = h('span', { class: 'clock', text: 'Día 1' });
    this.weather = h('span', { class: 'weather' });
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

    // Menú de partida: guardar/cargar en el navegador, archivo y CSV.
    const fileInput = h('input', { type: 'file', accept: '.gz,.json,application/gzip,application/json', class: 'hidden-file' });
    fileInput.addEventListener('change', () => {
      const f = fileInput.files?.[0];
      if (f) handlers.onOpenFile(f);
      fileInput.value = '';
    });
    const menu = h('details', { class: 'menu' }) as HTMLDetailsElement;
    const item = (text: string, title: string, action: () => void) =>
      h('button', {
        class: 'menu-item',
        text,
        title,
        onclick: () => {
          menu.open = false;
          action();
        },
      });
    menu.append(
      h('summary', { class: 'btn', text: 'Partida ▾', title: 'Guardar, cargar y exportar' }),
      h('div', { class: 'menu-list' }, [
        item('Guardar en el navegador', 'Guarda la partida en este navegador (Ctrl+S)', () => handlers.onSave()),
        item('Cargar del navegador', 'Carga la última partida guardada (Ctrl+O)', () => handlers.onLoad()),
        h('hr'),
        item('Descargar partida…', 'Descarga un archivo .anthill.gz', () => handlers.onDownload()),
        item('Abrir archivo…', 'Abre una partida descargada', () => fileInput.click()),
        h('hr'),
        item('Exportar estadísticas (CSV)', 'Historial completo en CSV', () => handlers.onExportCsv()),
      ]),
      fileInput,
    );

    this.root = h('header', { class: 'topbar' }, [
      h('div', { class: 'brand' }, [h('span', { class: 'logo' }), h('span', { text: 'PROJECT ANTHILL' })]),
      h('div', { class: 'clock-box' }, [this.clock, this.weather, this.tps]),
      h('div', { class: 'controls' }, [this.pauseBtn, speeds, h('span', { class: 'sep' }), this.seedInput, reset, random, h('span', { class: 'sep' }), menu]),
    ]);
  }

  /** Muestra la semilla de una partida cargada. */
  setSeed(seed: number): void {
    this.seedInput.value = String(seed);
  }

  currentSeed(): number {
    const v = Number(this.seedInput.value);
    return Number.isFinite(v) ? Math.floor(v) : 1;
  }

  update(state: {
    paused: boolean;
    speed: number;
    day: number;
    tick: number;
    ticksPerDay: number;
    tps: number;
    env: Environment;
  }): void {
    const minutes = Math.floor(((state.tick % state.ticksPerDay) / state.ticksPerDay) * 24 * 60);
    const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
    const mm = String(Math.floor((minutes % 60) / 10) * 10).padStart(2, '0');
    this.clock.textContent = `Día ${state.day} · ${hh}:${mm}`;
    const e = state.env;
    const icon = e.weather === 'rain' ? '☔' : e.weather === 'cloudy' ? '☁' : e.light > 0 ? '☀' : '☾';
    const rain = e.weather === 'rain' ? (e.rain >= 0.75 ? ' fuerte' : e.rain < 0.45 ? ' débil' : '') : '';
    this.weather.textContent =
      `${SEASON_LABELS[e.season]} ${e.seasonDay} · ${icon} ${WEATHER_LABELS[e.weather]}${rain} · ` +
      `${e.airTemp.toFixed(0)} °C (nido ${e.soilTemp.toFixed(0)} °C)`;
    this.weather.title = `Humedad del suelo ${(e.moisture * 100).toFixed(0)} % · charcos ${(e.puddleLevel * 100).toFixed(0)} %`;
    this.tps.textContent = `${fmt(state.tps)} ticks/s`;
    this.pauseBtn.textContent = state.paused ? '▶ Reanudar' : '❚❚ Pausa';
    this.pauseBtn.classList.toggle('active', state.paused);
    for (const [s, b] of this.speedBtns) b.classList.toggle('active', s === state.speed);
  }
}
