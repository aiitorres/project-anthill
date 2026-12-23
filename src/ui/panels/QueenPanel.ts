import { STATE_LABELS } from '../../behavior/registry.ts';
import { layRatePerTick } from '../../behavior/castes/queen.ts';
import { layingFactor } from '../../ecosystem/climate.ts';
import type { Simulation } from '../../sim/Simulation.ts';
import { fmt, h } from '../dom.ts';
import { CASTE_COLORS } from '../theme.ts';

/** Tarjeta de la reina: salud, hambre, edad y puesta. */
export class QueenPanel {
  readonly root: HTMLElement;
  private body: HTMLElement;

  constructor() {
    this.body = h('div', { class: 'queen-body' });
    this.root = h('section', { class: 'card queen' }, [
      h('h3', { class: 'card-title' }, [h('i', { class: 'dot', style: `background:${CASTE_COLORS.queen}` }), ' Reina']),
      this.body,
    ]);
  }

  update(sim: Simulation): void {
    const c = sim.colony;
    const day = (tick: number) => Math.floor(tick / sim.config.ticksPerDay) + 1;
    const q = sim.queen();
    const row = (k: string, v: string | Node) =>
      h('div', { class: 'kv' }, [h('span', { class: 'k', text: k }), typeof v === 'string' ? h('span', { class: 'v', text: v }) : v]);
    const meter = (v: number, color: string) =>
      h('span', { class: 'meter' }, [h('span', { style: `width:${Math.round(Math.max(0, v) * 100)}%;background:${color}` })]);

    if (!q) {
      const status =
        c.queenDiedAtTick !== null ? `Murió el día ${day(c.queenDiedAtTick)}` : 'La colonia no tiene reina';
      const nodes: Node[] = [
        h('div', { class: 'queen-status dead', text: status }),
        row('Huevos puestos', fmt(c.eggsLaid)),
        h('p', {
          class: 'muted',
          text:
            c.extinctAtTick !== null
              ? `La colonia se extinguió el día ${day(c.extinctAtTick)}.`
              : 'Sin reina no hay puesta: la colonia se extinguirá cuando mueran las adultas y la cría.',
        }),
      ];
      this.body.replaceChildren(...nodes);
      return;
    }

    const rate = layRatePerTick(sim) * sim.config.ticksPerDay;
    const warmth = layingFactor(sim.environment.soilTemp);
    const why = warmth <= 0 ? ' · nido frío: no pone' : warmth < 1 ? ` · ${fmt(warmth * 100, 0)} % por el frío` : '';
    this.body.replaceChildren(
      h('div', { class: 'queen-status alive', text: `Viva · ${STATE_LABELS[q.state] ?? q.state}` }),
      row('Salud', meter(q.health, '#8fbf6a')),
      row('Hambre', meter(q.hunger, '#e07a5f')),
      row('Edad', `${fmt(q.age / sim.config.ticksPerDay, 1)} / ${fmt(q.lifespan / sim.config.ticksPerDay, 0)} días`),
      row('Huevos', fmt(c.eggsLaid)),
      row('Puesta', `${fmt(rate, 1)} / día (máx. ${fmt(sim.config.queenMaxEggsPerDay)})${why}`),
    );
  }
}
