import { STATE_LABELS } from '../../behavior/registry.ts';
import { CASTE_LABELS } from '../../entities/castes.ts';
import type { Ant, Target } from '../../entities/Ant.ts';
import { CHAMBER_LABELS } from '../../ecosystem/Underground.ts';
import { findAnyAnt, PLAYER_COLONY } from '../../sim/colonies.ts';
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
    const ant = selectedId !== null ? findAnyAnt(sim, selectedId) : undefined;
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
      row('Colonia', ant.colonyId === PLAYER_COLONY ? 'Propia' : `Rival ${ant.colonyId - 1}`),
      row('Casta', CASTE_LABELS[ant.caste]),
      row(
        'Estado',
        h('span', { class: 'v' }, [
          h('i', { class: 'dot', style: `background:${stateColor(ant.state)}` }),
          STATE_LABELS[ant.state] ?? ant.state,
        ]),
      ),
      row('Edad', `${fmt(days, 1)} días`),
      row('Salud', meter(ant.health, '#8fbf6a')),
      row('Energía', meter(ant.energy, '#6fa8b8')),
      row('Hambre', meter(ant.hunger, '#e07a5f')),
      row('Dónde', ant.layer === 'surface' ? 'Superficie' : chamberName(sim, ant.x, ant.y)),
      row('Carga', cargoLabel(ant)),
      row('Posición', `${fmt(ant.x, 1)}, ${fmt(ant.y, 1)}`),
      row('Objetivo', ant.target ? targetLabel(ant.target) : '—'),
      row('Combate', foeLabel(sim, ant)),
    );
  }
}

const TARGET_LABELS: Record<Target['kind'], string> = {
  food: 'Comida',
  nest: 'Nido',
  point: 'Punto',
  larva: 'Larva',
  queen: 'Reina',
  dig: 'Celda a excavar',
  corpse: 'Cadáver',
  egg: 'Huevo',
  enemy: 'Enemiga',
  predator: 'Araña',
};

function chamberName(sim: Simulation, x: number, y: number): string {
  const ch = sim.underground.chamberAt(x, y);
  if (!ch) return 'Subterráneo · túnel';
  return `Subterráneo · ${CHAMBER_LABELS[ch.kind].toLowerCase()}`;
}

function cargoLabel(ant: Ant): string {
  const parts: string[] = [];
  if (ant.carrying > 0) parts.push(`${fmt(ant.carrying, 2)} u. de alimento`);
  if (ant.cargo?.kind === 'soil') parts.push('tierra');
  if (ant.cargo?.kind === 'corpse') parts.push('un cadáver');
  if (ant.cargo?.kind === 'brood') parts.push('un huevo');
  return parts.length ? parts.join(' + ') : '—';
}

function targetLabel(t: Target): string {
  const who = t.id !== undefined && t.kind !== 'dig' ? `${TARGET_LABELS[t.kind]} #${t.id}` : TARGET_LABELS[t.kind];
  return `${who} (${fmt(t.x, 0)}, ${fmt(t.y, 0)})`;
}

function foeLabel(sim: Simulation, ant: Ant): string {
  if (!ant.foe) return '—';
  if (ant.foe.kind === 'predator') {
    const p = sim.findPredator(ant.foe.id);
    return p ? `Araña #${p.id} (salud ${Math.round(p.health * 100)} %)` : '—';
  }
  const f = findAnyAnt(sim, ant.foe.id);
  return f ? `${CASTE_LABELS[f.caste]} #${f.id} (colonia ${f.colonyId})` : '—';
}
