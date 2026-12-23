import { EVENT_CATEGORIES, EVENT_CATEGORY_LABELS, type EventCategory } from '../../stats/EventLog.ts';
import type { Simulation } from '../../sim/Simulation.ts';
import { fmt, h } from '../dom.ts';

export const EVENT_COLORS: Record<EventCategory, string> = {
  colony: '#c792ea',
  nest: '#c9a46b',
  climate: '#5aa9e6',
  threat: '#e06c75',
};

const VISIBLE = 40;

/** Registro de eventos de la partida, con filtro por categoría (Fase 6). */
export class EventLogPanel {
  readonly root: HTMLElement;
  private list: HTMLElement;
  private active = new Set<EventCategory>(EVENT_CATEGORIES);
  private chips = new Map<EventCategory, HTMLButtonElement>();
  private lastKey = '';

  constructor() {
    const chips = h(
      'div',
      { class: 'chips' },
      EVENT_CATEGORIES.map((c) => {
        const b = h('button', { class: 'chip active', title: `Mostrar u ocultar: ${EVENT_CATEGORY_LABELS[c]}` }, [
          h('i', { style: `background:${EVENT_COLORS[c]}` }),
          EVENT_CATEGORY_LABELS[c],
        ]);
        b.addEventListener('click', () => {
          if (this.active.has(c)) this.active.delete(c);
          else this.active.add(c);
          b.classList.toggle('active', this.active.has(c));
          this.lastKey = '';
        });
        this.chips.set(c, b);
        return b;
      }),
    );
    this.list = h('ul', { class: 'event-log' });
    this.root = h('section', { class: 'card events' }, [h('h3', { class: 'card-title', text: 'Registro de eventos' }), chips, this.list]);
  }

  update(sim: Simulation): void {
    const all = sim.eventLog.all();
    // Solo se redibuja si cambia algo (evita perder el scroll y trabajo inútil).
    const key = `${all.length}:${all[all.length - 1]?.tick ?? -1}:${[...this.active].join()}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    const entries = sim.eventLog.recent(VISIBLE, this.active);
    if (entries.length === 0) {
      this.list.replaceChildren(h('li', { class: 'muted', text: 'Nada todavía.' }));
      return;
    }
    const tpd = sim.config.ticksPerDay;
    this.list.replaceChildren(
      ...entries.map((e) =>
        h('li', { title: EVENT_CATEGORY_LABELS[e.category] }, [
          h('i', { style: `background:${EVENT_COLORS[e.category]}` }),
          h('span', { class: 'when', text: `d${fmt(e.tick / tpd + 1, 1)}` }),
          h('span', { text: e.text }),
        ]),
      ),
    );
  }
}
