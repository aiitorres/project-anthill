import { CHAMBER_KINDS, CHAMBER_LABELS } from '../../ecosystem/Underground.ts';
import type { Simulation } from '../../sim/Simulation.ts';
import { fmt, h } from '../dom.ts';
import { CHAMBER_COLORS } from '../theme.ts';

/** Tarjeta del hormiguero: ocupación de las cámaras, excavación y cadáveres. */
export class NestPanel {
  readonly root: HTMLElement;
  private bars: HTMLElement;
  private foot: HTMLElement;

  constructor() {
    this.bars = h('div', { class: 'bars nest-bars' });
    this.foot = h('div', { class: 'metric-sub card-foot' });
    this.root = h('section', { class: 'card nest' }, [
      h('h3', { class: 'card-title', text: 'Hormiguero' }),
      this.bars,
      this.foot,
    ]);
  }

  update(sim: Simulation): void {
    const ug = sim.underground;
    const n = sim.nestStatus;
    const restingInChambers = sim.ants.filter(
      (a) => a.state === 'rest' && a.layer === 'underground' && ug.chamberAt(a.x, a.y)?.kind === 'rest',
    ).length;
    const usage: Record<string, [number, number]> = {
      storage: [sim.colony.foodStored, n.storageCapacity],
      brood: [sim.brood.length, n.broodCapacity],
      rest: [restingInChambers, n.restCapacity],
      waste: [n.wasteCorpses, n.wasteCapacity],
    };

    const rows = CHAMBER_KINDS.map((kind) => {
      const done = ug.chambers.filter((c) => c.kind === kind && c.complete).length;
      const digging = ug.chambers.filter((c) => c.kind === kind && !c.complete).length;
      const [rgbR, rgbG, rgbB] = CHAMBER_COLORS[kind]!;
      const color = `rgb(${Math.min(255, rgbR * 2.2)},${Math.min(255, rgbG * 2.2)},${Math.min(255, rgbB * 2.2)})`;
      const u = usage[kind];
      const pct = u && u[1] > 0 ? Math.min(100, (u[0] / u[1]) * 100) : 0;
      const value = u ? `${fmt(u[0], 0)}/${fmt(u[1], 0)}` : `${done}`;
      return h('div', { class: 'bar-row' }, [
        h('span', { class: 'bar-label', text: `${CHAMBER_LABELS[kind]} · ${done}${digging ? ` (+${digging})` : ''}` }),
        h('span', { class: 'bar-track' }, [
          h('span', { class: 'bar-fill', style: `width:${u ? pct : done > 0 ? 100 : 0}%;background:${color}` }),
        ]),
        h('span', { class: 'bar-value nest-value', text: value }),
      ]);
    });
    this.bars.replaceChildren(...rows);

    const plans = ug.activePlans();
    const digging = plans.length
      ? `Excavando: ${plans.map((p) => CHAMBER_LABELS[p.kind].toLowerCase()).join(', ')} · ` +
        `${fmt(n.remainingDigCells)} celdas · ${n.diggers} obreras`
      : 'Sin excavaciones en curso';
    this.foot.textContent =
      `${digging} · tierra sacada: ${fmt(sim.colony.soilExcavated)} · ` +
      `cadáveres en el nido: ${n.corpsesInNest} (retirados ${fmt(sim.colony.corpsesRemoved)})`;
  }
}
