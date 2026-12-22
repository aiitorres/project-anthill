import { Simulation } from '../sim/Simulation.ts';
import { h } from './dom.ts';
import { ControlsBar } from './panels/ControlsBar.ts';
import { InspectorPanel } from './panels/InspectorPanel.ts';
import { StatsPanel } from './panels/StatsPanel.ts';
import { SurfaceRenderer } from './render/SurfaceRenderer.ts';
import { SimRunner, SPEEDS } from './SimRunner.ts';

const PANEL_REFRESH_MS = 250;

/**
 * Composición de la interfaz: crea la simulación, el bucle de animación y
 * conecta los paneles. Es la ÚNICA pieza que conoce a la vez UI y simulación.
 */
export class App {
  private sim: Simulation;
  private runner = new SimRunner();
  private renderer: SurfaceRenderer;
  private controls: ControlsBar;
  private stats = new StatsPanel();
  private inspector = new InspectorPanel();
  private selectedId: number | null = null;
  private lastFrame = 0;
  private lastPanel = 0;

  constructor(root: HTMLElement, seed: number) {
    this.sim = new Simulation({ seed });
    this.controls = new ControlsBar(
      {
        onTogglePause: () => this.runner.togglePause(),
        onSpeed: (s) => this.runner.setSpeed(s),
        onReset: (s) => this.reset(s),
      },
      seed,
    );

    const canvas = h('canvas', { class: 'surface', 'aria-label': 'Vista del ecosistema' });
    canvas.addEventListener('click', (e) => this.pick(e));
    const toggles = h('div', { class: 'overlay-toggles' }, [
      toggle('Rastro al nido', 'home', true, (v) => (this.renderer.overlay.homeTrail = v)),
      toggle('Rastro a comida', 'food', true, (v) => (this.renderer.overlay.foodTrail = v)),
    ]);
    const viewport = h('main', { class: 'viewport' }, [
      h('div', { class: 'view-tabs' }, [h('span', { class: 'tab active', text: 'Superficie' })]),
      canvas,
      toggles,
    ]);
    this.stats.root.prepend(this.inspector.root);
    root.append(this.controls.root, h('div', { class: 'layout' }, [viewport, this.stats.root]));

    this.renderer = new SurfaceRenderer(canvas, this.sim);
    new ResizeObserver(() => this.renderer.resize()).observe(canvas);
    window.addEventListener('keydown', (e) => this.onKey(e));
    this.renderer.resize();
    this.refreshPanels();
    requestAnimationFrame((t) => this.frame(t));
  }

  /** Expuesto para pruebas de humo (window.__anthill). */
  get simulation(): Simulation {
    return this.sim;
  }

  private frame(now: number): void {
    const dt = this.lastFrame ? (now - this.lastFrame) / 1000 : 0;
    this.lastFrame = now;
    this.runner.advance(this.sim, dt, now / 1000);
    this.renderer.render(this.selectedId);
    if (now - this.lastPanel > PANEL_REFRESH_MS) {
      this.lastPanel = now;
      this.refreshPanels();
    }
    requestAnimationFrame((t) => this.frame(t));
  }

  private refreshPanels(): void {
    this.controls.update({
      paused: this.runner.paused,
      speed: this.runner.speed,
      day: this.sim.day(),
      tick: this.sim.tick,
      ticksPerDay: this.sim.config.ticksPerDay,
      tps: this.runner.measuredTps(),
    });
    this.stats.update(this.sim);
    this.inspector.update(this.sim, this.selectedId);
  }

  private reset(seed: number): void {
    this.sim = new Simulation({ seed });
    this.renderer.setSimulation(this.sim);
    this.renderer.resize();
    this.selectedId = null;
    this.refreshPanels();
  }

  private pick(e: MouseEvent): void {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const p = this.renderer.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
    let best: number | null = null;
    let bestD = 2.5 * 2.5;
    for (const a of this.sim.ants) {
      const d = (a.x - p.x) ** 2 + (a.y - p.y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = a.id;
      }
    }
    this.selectedId = best;
    this.refreshPanels();
  }

  private onKey(e: KeyboardEvent): void {
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    if (e.code === 'Space') {
      e.preventDefault();
      this.runner.togglePause();
    } else if (e.key === 'r' || e.key === 'R') {
      this.reset(this.controls.currentSeed());
    } else if (e.key === 'Escape') {
      this.selectedId = null;
    } else {
      const idx = Number(e.key) - 1;
      const speed = SPEEDS[idx];
      if (speed !== undefined) this.runner.setSpeed(speed);
    }
    this.refreshPanels();
  }
}

function toggle(label: string, kind: string, checked: boolean, onChange: (v: boolean) => void): HTMLElement {
  const input = h('input', { type: 'checkbox', checked });
  input.addEventListener('change', () => onChange(input.checked));
  return h('label', { class: `toggle ${kind}` }, [input, h('i'), label]);
}
