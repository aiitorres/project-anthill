import type { NumericStatKey } from '../../stats/StatsRecorder.ts';
import { EventLogPanel } from './EventLogPanel.ts';
import type { EventCategory } from '../../stats/EventLog.ts';
import { STATE_LABELS } from '../../behavior/registry.ts';
import { BROOD_LABELS, BROOD_STAGES } from '../../entities/Brood.ts';
import { CASTE_LABELS, type Caste } from '../../entities/castes.ts';
import type { Simulation } from '../../sim/Simulation.ts';
import { LineChart } from '../charts/LineChart.ts';
import { fmt, h } from '../dom.ts';
import { BROOD_COLORS, CASTE_COLORS, stateColor } from '../theme.ts';
import { NestPanel } from './NestPanel.ts';
import { QueenPanel } from './QueenPanel.ts';

/** Barra lateral de métricas. Se refresca a baja frecuencia (no por frame). */
const RANGES: [number, string][] = [
  [0, 'Todo'],
  [10, '10 d'],
  [2, '2 d'],
];
const CHART_CASTES: Caste[] = ['worker', 'nurse', 'scout', 'soldier'];

const THREAT_ONLY: ReadonlySet<EventCategory> = new Set(['threat']);

export class StatsPanel {
  readonly root: HTMLElement;
  private els: Record<string, HTMLElement> = {};
  private queen = new QueenPanel();
  private nest = new NestPanel();
  private broodBox: HTMLElement;
  private castesBox: HTMLElement;
  private activityBox: HTMLElement;
  private popChart: LineChart;
  private foodChart: LineChart;
  private climateChart: LineChart;
  private conflictChart: LineChart;
  private casteChart: LineChart;
  private events = new EventLogPanel();
  /** Rango de las gráficas en días (0 = toda la partida). */
  private rangeDays = 0;
  private rangeBtns = new Map<number, HTMLButtonElement>();
  private attackLog: HTMLElement;

  constructor() {
    const metric = (key: string, label: string, sub = '') =>
      h('div', { class: 'metric' }, [
        h('div', { class: 'metric-label', text: label }),
        (this.els[key] = h('div', { class: 'metric-value', text: '—' })),
        sub ? (this.els[`${key}Sub`] = h('div', { class: 'metric-sub', text: sub })) : null,
      ]);

    this.broodBox = h('div', { class: 'bars' });
    this.castesBox = h('div', { class: 'bars' });
    this.activityBox = h('div', { class: 'bars' });
    const popCanvas = h('canvas', { class: 'chart' });
    const foodCanvas = h('canvas', { class: 'chart' });
    this.popChart = new LineChart(popCanvas);
    this.foodChart = new LineChart(foodCanvas);
    const climateCanvas = h('canvas', { class: 'chart' });
    this.climateChart = new LineChart(climateCanvas);
    const conflictCanvas = h('canvas', { class: 'chart' });
    this.conflictChart = new LineChart(conflictCanvas);
    this.attackLog = h('ul', { class: 'attack-log' });
    const casteCanvas = h('canvas', { class: 'chart' });
    this.casteChart = new LineChart(casteCanvas);
    const range = h(
      'div',
      { class: 'segmented', role: 'group', 'aria-label': 'Rango de las gráficas' },
      RANGES.map(([days, label]) => {
        const b = h('button', { class: 'seg', text: label, title: days ? `Últimos ${days} días` : 'Toda la partida' });
        b.addEventListener('click', () => this.setRange(days));
        this.rangeBtns.set(days, b);
        return b;
      }),
    );

    this.root = h('aside', { class: 'sidebar' }, [
      card('Colonia', [
        h('div', { class: 'metric-grid' }, [
          metric('population', 'Población', ' '),
          metric('food', 'Reservas', ' '),
          metric('births', 'Nacimientos', ' '),
          metric('deaths', 'Mortalidad', ' '),
        ]),
      ]),
      card('Amenazas', [
        h('div', { class: 'metric-grid' }, [
          metric('threat', 'Amenaza', ' '),
          metric('soldiers', 'Soldados', ' '),
          metric('predators', 'Arañas', ' '),
          metric('rivals', 'Colonia rival', ' '),
        ]),
        this.attackLog,
      ]),
      this.events.root,
      this.queen.root,
      this.nest.root,
      card('Cría', [this.broodBox, (this.els.broodSub = h('div', { class: 'metric-sub card-foot', text: ' ' }))]),
      card('Distribución por castas', [this.castesBox]),
      card('Actividad', [this.activityBox]),
      h('section', { class: 'card range-select' }, [h('h3', { class: 'card-title', text: 'Rango', style: 'margin:0' }), range]),
      card('Historia · población', [
        popCanvas,
        legend([
          ['Adultas', '#d8cfbf'],
          ['Cría', BROOD_COLORS.larva!],
          ['Fuera del nido', '#6fa8b8'],
        ]),
      ]),
      card('Historia · castas', [
        casteCanvas,
        legend(CHART_CASTES.map((c) => [CASTE_LABELS[c], CASTE_COLORS[c]!] as [string, string])),
      ]),
      card('Historia · alimento', [
        foodCanvas,
        legend([
          ['Reservas', '#e0a84a'],
          ['En el mundo', '#8fbf6a'],
        ]),
      ]),
      card('Historia · clima', [
        climateCanvas,
        legend([
          ['Aire °C', '#e07a5f'],
          ['Nido °C', '#c9a46b'],
          ['Lluvia (×10)', '#6fa8b8'],
        ]),
      ]),
      card('Historia · conflicto', [
        conflictCanvas,
        legend([
          ['Propias', '#d8cfbf'],
          ['Rivales', '#e06c75'],
          ['Soldados', '#e5c07b'],
          ['Muertes violentas', '#ff5555'],
        ]),
      ]),
    ]);
  }

  private setRange(days: number): void {
    this.rangeDays = days;
    for (const [d, b] of this.rangeBtns) b.classList.toggle('active', d === days);
  }

  update(sim: Simulation): void {
    if (![...this.rangeBtns.values()].some((b) => b.classList.contains('active'))) this.setRange(this.rangeDays);
    const from = this.rangeDays > 0 ? sim.tick - this.rangeDays * sim.config.ticksPerDay : -Infinity;
    const samples = sim.stats.all().filter((x) => x.tick >= from);
    const ser = (k: NumericStatKey) => samples.map((x) => x[k]);
    this.events.update(sim);
    const c = sim.colony;
    const carrying = sim.ants.reduce((s, a) => s + a.carrying, 0);
    this.els.population!.textContent = fmt(sim.ants.length);
    const below = sim.ants.filter((a) => a.layer === 'underground').length;
    this.els.populationSub!.textContent = `${below} bajo tierra · ${fmt(carrying, 1)} u. en tránsito`;
    this.els.food!.textContent = fmt(c.foodStored, 1);
    this.els.foodSub!.textContent =
      `de ${fmt(c.storageCapacity, 0)} de capacidad · ${fmt(sim.world.totalFood(), 0)} en el mundo`;
    this.els.births!.textContent = fmt(c.births);
    this.els.birthsSub!.textContent = `${fmt(c.eggsLaid)} huevos puestos`;
    this.els.deaths!.textContent = fmt(c.totalDeaths());
    this.els.deathsSub!.textContent =
      `hambre ${c.deaths.starvation} · vejez ${c.deaths.old_age} · intemperie ${c.deaths.exposure} · ` +
      `depredación ${c.deaths.predation} · combate ${c.deaths.combat} · cría ${c.totalBroodDeaths()}`;

    const soldiers = sim.ants.filter((a) => a.caste === 'soldier');
    const max = sim.config.threatMax;
    this.els.threat!.textContent = `${fmt((c.threat / max) * 100, 0)} %`;
    this.els.threatSub!.textContent = c.threat > 0.5 ? 'colonia en alerta' : c.threat > 0.05 ? 'tensión' : 'calma';
    this.els.soldiers!.textContent = fmt(soldiers.length);
    const fighting = soldiers.filter((a) => a.state === 'attack' || a.state === 'respond').length;
    this.els.soldiersSub!.textContent = `${fighting} en acción · ${sim.ants.filter((a) => a.state === 'flee').length} huyendo`;
    this.els.predators!.textContent = fmt(sim.predators.length);
    this.els.predatorsSub!.textContent = `${c.predatorsKilled} abatidas`;
    const r = sim.rivals[0];
    if (r) {
      this.els.rivals!.textContent = r.extinctAtTick === null ? fmt(r.ants.length) : 'extinta';
      this.els.rivalsSub!.textContent = `${fmt(r.food, 0)} u. · ${c.enemiesKilled} abatidas por nosotras`;
    } else {
      this.els.rivals!.textContent = '—';
      this.els.rivalsSub!.textContent = 'sin rivales';
    }
    this.attackLog.replaceChildren(
      ...sim.eventLog
        .recent(5, THREAT_ONLY)
        .map((e) => h('li', {}, [h('span', { class: 'muted', text: `d${fmt(e.tick / sim.config.ticksPerDay + 1, 1)} ` }), e.text])),
    );

    this.queen.update(sim);
    this.nest.update(sim);
    const stages = { egg: 0, larva: 0, pupa: 0 };
    let hungryLarvae = 0;
    for (const b of sim.brood) {
      stages[b.stage]++;
      if (b.stage === 'larva' && b.hunger >= 0.75) hungryLarvae++;
    }
    renderBars(
      this.broodBox,
      BROOD_STAGES.map((k) => [BROOD_LABELS[k], stages[k], BROOD_COLORS[k]!]),
      Math.max(1, sim.brood.length),
    );
    this.els.broodSub!.textContent =
      `${fmt(sim.brood.length)} en total · ${hungryLarvae} larvas hambrientas · ` +
      `muertes: ${c.broodDeaths.egg}/${c.broodDeaths.larva}/${c.broodDeaths.pupa} (h/l/p)`;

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

    this.popChart.draw([
      { label: 'Adultas', color: '#d8cfbf', values: ser('population') },
      { label: 'Cría', color: BROOD_COLORS.larva!, values: ser('brood') },
      {
        label: 'Fuera del nido',
        color: '#6fa8b8',
        values: samples.map((x) => x.population - x.underground),
      },
    ]);
    this.foodChart.draw([
      { label: 'Reservas', color: '#e0a84a', values: ser('foodStored') },
      { label: 'Mundo', color: '#8fbf6a', values: ser('worldFood') },
    ]);
    this.casteChart.draw(
      CHART_CASTES.map((c) => ({ label: CASTE_LABELS[c], color: CASTE_COLORS[c]!, values: samples.map((x) => x.castes[c] ?? 0) })),
    );
    this.conflictChart.draw([
      { label: 'Propias', color: '#d8cfbf', values: ser('population') },
      { label: 'Rivales', color: '#e06c75', values: ser('rivalPopulation') },
      { label: 'Soldados', color: '#e5c07b', values: ser('soldiers') },
      { label: 'Muertes violentas', color: '#ff5555', values: ser('violentDeaths') },
    ]);
    this.climateChart.draw([
      { label: 'Aire', color: '#e07a5f', values: ser('airTemp') },
      { label: 'Nido', color: '#c9a46b', values: ser('soilTemp') },
      { label: 'Lluvia', color: '#6fa8b8', values: ser('rain').map((r) => r * 10) },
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
