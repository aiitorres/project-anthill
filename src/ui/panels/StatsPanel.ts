import { STATE_LABELS } from '../../behavior/registry.ts';
import { CASTE_LABELS, type Caste } from '../../entities/castes.ts';
import type { Simulation } from '../../sim/Simulation.ts';
import { LineChart } from '../charts/LineChart.ts';
import { fmt, h } from '../dom.ts';
import { CASTE_COLORS, stateColor } from '../theme.ts';

/** Barra lateral de métricas. Se refresca a baja frecuencia (no por frame). */
export class StatsPanel {
  readonly root: HTMLElement;
  private els: Record<string, HTMLElement> = {};
  private castesBox: HTMLElement;
  private activityBox: HTMLElement;
  private popChart: LineChart;
  private foodChart: LineChart;

  constructor() {
    const metric = (key: string, label: string, sub = '') =>
      h('div', { class: 'metric' }, [
        h('div', { class: 'metric-label', text: label }),
        (this.els[key] = h('div', { class: 'metric-value', text: '—' })),
        sub ? (this.els[`${key}Sub`] = h('div', { class: 'metric-sub', text: sub })) : null,
      ]);

    this.castesBox = h('div', { class: 'bars' });
    this.activityBox = h('div', { class: 'bars' });
    const popCanvas = h('canvas', { class: 'chart' });
    const foodCanvas = h('canvas', { class: 'chart' });
    this.popChart = new LineChart(popCanvas);
    this.foodChart = new LineChart(foodCanvas);

    this.root = h('aside', { class: 'sidebar' }, [
      card('Colonia', [
        h('div', { class: 'metric-grid' }, [
          metric('population', 'Población', ' '),
          metric('food', 'Reservas', ' '),
          metric('births', 'Nacimientos'),
          metric('deaths', 'Mortalidad', ' '),
        ]),
      ]),
      card('Distribución por castas', [this.castesBox]),
      card('Actividad', [this.activityBox]),
      card('Historia · población', [popCanvas, legend([['Población', '#d8cfbf']])]),
      card('Historia · alimento', [
        foodCanvas,
        legend([
          ['Reservas', '#e0a84a'],
          ['En el mundo', '#7ccf8a'],
        ]),
      ]),
    ]);
  }

  update(sim: Simulation): void {
    const c = sim.colony;
    const carrying = sim.ants.reduce((s, a) => s + a.carrying, 0);
    this.els.population!.textContent = fmt(sim.ants.length);
    this.els.populationSub!.textContent = `${fmt(carrying, 1)} u. en tránsito`;
    this.els.food!.textContent = fmt(c.foodStored, 1);
    this.els.foodSub!.textContent = `${fmt(c.foodDelivered, 0)} entregadas · ${fmt(sim.world.totalFood(), 0)} en el mundo`;
    this.els.births!.textContent = fmt(c.births);
    this.els.deaths!.textContent = fmt(c.totalDeaths());
    this.els.deathsSub!.textContent = `hambre ${c.deaths.starvation} · vejez ${c.deaths.old_age}`;

    const castes: Record<string, number> = {};
    const activity: Record<string, number> = {};
    for (const a of sim.ants) {
      castes[a.caste] = (castes[a.caste] ?? 0) + 1;
      activity[a.state] = (activity[a.state] ?? 0) + 1;
    }
    renderBars(
      this.castesBox,
      Object.entries(castes).map(([k, v]) => [CASTE_LABELS[k as Caste] ?? k, v, CASTE_COLORS[k] ?? '#fff']),
      sim.ants.length,
    );
    renderBars(
      this.activityBox,
      Object.keys(STATE_LABELS)
        .filter((k) => activity[k])
        .map((k) => [STATE_LABELS[k]!, activity[k]!, stateColor(k)]),
      sim.ants.length,
    );

    this.popChart.draw([{ label: 'Población', color: '#d8cfbf', values: sim.stats.series('population') }]);
    this.foodChart.draw([
      { label: 'Reservas', color: '#e0a84a', values: sim.stats.series('foodStored') },
      { label: 'Mundo', color: '#7ccf8a', values: sim.stats.series('worldFood') },
    ]);
  }
}

function card(title: string, children: (Node | null)[]): HTMLElement {
  return h('section', { class: 'card' }, [h('h3', { class: 'card-title', text: title }), ...children]);
}

function legend(items: [string, string][]): HTMLElement {
  return h(
    'div',
    { class: 'legend' },
    items.map(([label, color]) =>
      h('span', {}, [h('i', { style: `background:${color}` }), label]),
    ),
  );
}

function renderBars(box: HTMLElement, rows: [string, number, string][], total: number): void {
  box.replaceChildren(
    ...rows.map(([label, value, color]) =>
      h('div', { class: 'bar-row' }, [
        h('span', { class: 'bar-label', text: label }),
        h('span', { class: 'bar-track' }, [
          h('span', {
            class: 'bar-fill',
            style: `width:${total ? (value / total) * 100 : 0}%;background:${color}`,
          }),
        ]),
        h('span', { class: 'bar-value', text: fmt(value) }),
      ]),
    ),
  );
}
