import { STATE_LABELS } from '../../behavior/registry.ts';
import { CASTE_LABELS } from '../../entities/castes.ts';
import type { Target } from '../../entities/Ant.ts';
import type { Simulation } from '../../sim/Simulation.ts';
import { fmt, h } from '../dom.ts';
import { stateColor } from '../theme.ts';

/** Ficha de la hormiga seleccionada (clic en el mapa). */
export class InspectorPanel {
  readonly root: HTMLElement;
  private body: HTMLElement;

  constructor() {
    this.body = h('div', { class: 'inspector-body' });
    this.root = h('section', { class: 'card inspector' }, [
      h('h3', { class: 'card-title', text: 'Inspector' }),
      this.body,
    ]);
  }

  update(sim: Simulation, selectedId: number | null): void {
    const ant = selectedId !== null ? sim.findAnt(selectedId) : undefined;
    if (!ant) {
      this.body.replaceChildren(
        h('p', {
          class: 'muted',
          text: selectedId !== null ? `La hormiga #${selectedId} ha muerto.` : 'Haz clic en una hormiga para inspeccionarla.',
        }),
      );
      return;
    }
    const days = ant.age / sim.config.ticksPerDay;
    const row = (k: string, v: string | Node) =>
      h('div', { class: 'kv' }, [h('span', { class: 'k', text: k }), typeof v === 'string' ? h('span', { class: 'v', text: v }) : v]);
    const meter = (v: number, color: string) =>
      h('span', { class: 'meter' }, [h('span', { style: `width:${Math.round(v * 100)}%;background:${color}` })]);

    this.body.replaceChildren(
      row('ID', `#${ant.id}`),
      row('Casta', CASTE_LABELS[ant.caste]),
      row(
        'Estado',
        h('span', { class: 'v' }, [
          h('i', { class: 'dot', style: `background:${stateColor(ant.state)}` }),
          STATE_LABELS[ant.state] ?? ant.state,
        ]),
      ),
      row('Edad', `${fmt(days, 1)} días`),
      row('Salud', meter(ant.health, '#7ccf8a')),
      row('Energía', meter(ant.energy, '#5aa9e6')),
      row('Hambre', meter(ant.hunger, '#e07a5f')),
      row('Carga', `${fmt(ant.carrying, 2)} / ${fmt(ant.capacity, 0)}`),
      row('Posición', `${fmt(ant.x, 1)}, ${fmt(ant.y, 1)}`),
      row('Objetivo', ant.target ? targetLabel(ant.target) : '—'),
    );
  }
}

const TARGET_LABELS: Record<Target['kind'], string> = {
  food: 'Comida',
  nest: 'Nido',
  point: 'Punto',
  larva: 'Larva',
  queen: 'Reina',
};

function targetLabel(t: Target): string {
  const who = t.id !== undefined ? `${TARGET_LABELS[t.kind]} #${t.id}` : TARGET_LABELS[t.kind];
  return `${who} (${fmt(t.x, 0)}, ${fmt(t.y, 0)})`;
}
