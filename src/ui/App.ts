import { findAnyAnt, forEachAnt } from '../sim/colonies.ts';
import type { Simulation } from '../sim/Simulation.ts';
import { base64ToBytes, bytesToBase64 } from '../sim/snapshot.ts';
import { statsToCsv } from '../stats/export.ts';
import { h } from './dom.ts';
import { ControlsBar } from './panels/ControlsBar.ts';
import { InspectorPanel } from './panels/InspectorPanel.ts';
import { StatsPanel } from './panels/StatsPanel.ts';
import { SurfaceRenderer } from './render/SurfaceRenderer.ts';
import { UndergroundRenderer } from './render/UndergroundRenderer.ts';
import { createHost, WorkerHost, type SimHost } from './host/SimHost.ts';
import { SPEEDS } from './SimRunner.ts';

const PANEL_REFRESH_MS = 250;
/** Clave de la partida guardada en localStorage. */
const SAVE_KEY = 'anthill:save';
/** Movimiento (px) a partir del cual un clic se considera arrastre. */
const DRAG_THRESHOLD = 4;

export type View = 'surface' | 'underground';

/**
 * Composición de la interfaz: crea la simulación, el bucle de animación y
 * conecta los paneles. Es la ÚNICA pieza que conoce a la vez UI y simulación.
 */
export class App {
  /** Dónde corre la simulación (local o Web Worker); expuesto para las pruebas de humo. */
  readonly host: SimHost;
  private renderer: SurfaceRenderer;
  private underground: UndergroundRenderer;
  private view: View = 'surface';
  private viewport: HTMLElement;
  private tabs = new Map<View, HTMLButtonElement>();
  private controls: ControlsBar;
  private stats = new StatsPanel();
  private inspector = new InspectorPanel();
  private selectedId: number | null = null;
  /** La cámara de la vista activa sigue a la hormiga seleccionada. */
  private following = false;
  private zoomLabel!: HTMLElement;
  private followBtn!: HTMLButtonElement;
  private toastEl: HTMLElement;
  private toastTimer = 0;
  private drag: { x: number; y: number; moved: boolean } | null = null;
  private lastFrame = 0;
  private lastPanel = 0;

  constructor(root: HTMLElement, seed: number, preferWorker = true) {
    this.host = createHost(seed, preferWorker);
    this.host.onSimChanged = (sim) => this.setSim(sim);
    if (this.host instanceof WorkerHost) this.host.onError = (m) => this.toast(`Error en la simulación: ${m}`, true);
    this.controls = new ControlsBar(
      {
        onTogglePause: () => this.host.togglePause(),
        onSpeed: (s) => this.host.setSpeed(s),
        onReset: (s) => this.reset(s),
        onSave: () => void this.saveLocal(),
        onLoad: () => void this.loadLocal(),
        onDownload: () => void this.download(),
        onOpenFile: (f) => void this.openFile(f),
        onExportCsv: () => this.exportCsv(),
      },
      seed,
    );

    const canvas = h('canvas', { class: 'surface', 'aria-label': 'Vista del ecosistema' });
    this.bindCamera(canvas);
    this.zoomLabel = h('span', { class: 'zoom', text: '100 %' });
    this.followBtn = h('button', { class: 'btn', text: 'Seguir', title: 'Seguir a la hormiga seleccionada (F)', onclick: () => this.toggleFollow() });
    const camControls = h('div', { class: 'camera-controls' }, [
      h('button', { class: 'btn', text: '−', title: 'Alejar (−)', onclick: () => this.zoomBy(1 / 1.25) }),
      this.zoomLabel,
      h('button', { class: 'btn', text: '+', title: 'Acercar (+)', onclick: () => this.zoomBy(1.25) }),
      h('button', { class: 'btn', text: 'Ajustar', title: 'Ver el mapa completo (0)', onclick: () => this.resetCamera() }),
      this.followBtn,
    ]);
    this.toastEl = h('div', { class: 'toast', role: 'status' });
    const toggles = h('div', { class: 'overlay-toggles' }, [
      toggle('Rastro al nido', 'home', true, (v) => (this.renderer.overlay.homeTrail = v)),
      toggle('Rastro a comida', 'food', true, (v) => (this.renderer.overlay.foodTrail = v)),
      toggle('Alarma', 'alarm', true, (v) => (this.renderer.overlay.alarm = v)),
      toggle('Territorio rival', 'territory', true, (v) => (this.renderer.overlay.territory = v)),
    ]);
    const tab = (view: View, label: string) => {
      const b = h('button', { class: 'tab', title: `${label} (V alterna)`, onclick: () => this.setView(view) }, [label]);
      this.tabs.set(view, b);
      return b;
    };
    this.viewport = h('main', { class: 'viewport' }, [
      h('div', { class: 'view-tabs' }, [tab('surface', 'Superficie'), tab('underground', 'Subterráneo')]),
      canvas,
      toggles,
      camControls,
    ]);
    this.stats.root.prepend(this.inspector.root);
    root.append(this.controls.root, h('div', { class: 'layout' }, [this.viewport, this.stats.root]), this.toastEl);

    this.renderer = new SurfaceRenderer(canvas, this.sim);
    this.underground = new UndergroundRenderer(canvas, this.sim);
    new ResizeObserver(() => this.resizeRenderers()).observe(canvas);
    window.addEventListener('keydown', (e) => this.onKey(e));
    this.setView('surface');
    this.refreshPanels();
    requestAnimationFrame((t) => this.frame(t));
  }

  setView(view: View): void {
    this.view = view;
    for (const [v, b] of this.tabs) b.classList.toggle('active', v === view);
    this.viewport.classList.toggle('underground', view === 'underground');
    this.following = false;
    this.resizeRenderers();
  }

  get currentView(): View {
    return this.view;
  }

  private resizeRenderers(): void {
    this.renderer.resize();
    this.underground.resize();
  }

  private activeRenderer(): SurfaceRenderer | UndergroundRenderer {
    return this.view === 'surface' ? this.renderer : this.underground;
  }

  /** Expuesto para pruebas de humo (window.__anthill). */
  get simulation(): Simulation {
    return this.host.sim;
  }

  /** La simulación que ve la interfaz (la real o el espejo del worker). */
  private get sim(): Simulation {
    return this.host.sim;
  }

  private frame(now: number): void {
    const dt = this.lastFrame ? (now - this.lastFrame) / 1000 : 0;
    this.lastFrame = now;
    this.host.frame(dt, now / 1000);
    if (this.following) this.followSelected();
    this.activeRenderer().render(this.selectedId);
    if (now - this.lastPanel > PANEL_REFRESH_MS) {
      this.lastPanel = now;
      this.refreshPanels();
    }
    requestAnimationFrame((t) => this.frame(t));
  }

  private refreshPanels(): void {
    this.controls.update({
      paused: this.host.paused,
      speed: this.host.speed,
      day: this.sim.day(),
      tick: this.sim.tick,
      ticksPerDay: this.sim.config.ticksPerDay,
      tps: this.host.measuredTps(),
      env: this.sim.environment,
    });
    this.stats.update(this.sim);
    this.inspector.update(this.sim, this.selectedId);
    this.zoomLabel.textContent = `${Math.round(this.activeRenderer().camera.zoom * 100)} %`;
    this.followBtn.classList.toggle('active', this.following);
  }

  private reset(seed: number): void {
    this.host.reset(seed);
  }

  /** La simulación en curso pasó a ser otra (reinicio o partida cargada). */
  private setSim(sim: Simulation): void {
    this.renderer.setSimulation(sim);
    this.underground.setSimulation(sim);
    this.resizeRenderers();
    this.selectedId = null;
    this.following = false;
    this.controls.setSeed(sim.config.seed);
    this.refreshPanels();
  }

  // ── Cámara (Fase 6) ──────────────────────────────────────────

  private bindCamera(canvas: HTMLCanvasElement): void {
    const dpr = () => window.devicePixelRatio || 1;
    const local = (e: MouseEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left) * dpr(), y: (e.clientY - r.top) * dpr() };
    };
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const p = local(e);
        this.activeRenderer().camera.zoomAt(p.x, p.y, Math.exp(-e.deltaY * 0.0015));
        this.refreshPanels();
      },
      { passive: false },
    );
    canvas.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      this.drag = { x: e.clientX, y: e.clientY, moved: false };
    });
    window.addEventListener('mousemove', (e) => {
      const d = this.drag;
      if (!d) return;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (!d.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      if (!d.moved) {
        d.moved = true;
        this.following = false; // arrastrar toma el control de la cámara
        canvas.classList.add('panning');
      }
      this.activeRenderer().camera.panBy(dx * dpr(), dy * dpr());
      d.x = e.clientX;
      d.y = e.clientY;
    });
    window.addEventListener('mouseup', (e) => {
      const d = this.drag;
      this.drag = null;
      canvas.classList.remove('panning');
      if (d && !d.moved && e.target === canvas) this.pick(e);
    });
  }

  /** Zoom centrado en el centro de la vista. */
  private zoomBy(factor: number): void {
    const r = this.activeRenderer();
    r.camera.zoomAt(r.canvas.width / 2, r.canvas.height / 2, factor);
    this.refreshPanels();
  }

  private resetCamera(): void {
    this.activeRenderer().camera.reset();
    this.following = false;
    this.resizeRenderers();
    this.refreshPanels();
  }

  private toggleFollow(): void {
    if (this.selectedId === null) {
      this.toast('Selecciona primero una hormiga.');
      return;
    }
    this.following = !this.following;
    const cam = this.activeRenderer().camera;
    if (this.following && cam.zoom < 3) cam.zoom = 3;
    this.refreshPanels();
  }

  private followSelected(): void {
    const id = this.selectedId;
    const ant = id === null ? undefined : findAnyAnt(this.sim, id);
    if (!ant) {
      this.following = false;
      return;
    }
    // Si cambia de capa, la vista la acompaña.
    if (ant.layer !== this.view) {
      this.view = ant.layer;
      for (const [v, b] of this.tabs) b.classList.toggle('active', v === ant.layer);
      this.viewport.classList.toggle('underground', ant.layer === 'underground');
      this.resizeRenderers();
      const cam = this.activeRenderer().camera;
      if (cam.zoom < 3) cam.zoom = 3;
    }
    this.activeRenderer().camera.centerOn(ant.x, ant.y);
  }

  // ── Partida (Fase 6) ─────────────────────────────────────────

  private async snapshotBytes(): Promise<Uint8Array> {
    return this.host.save(); // en el worker, si lo hay: no bloquea la interfaz
  }

  private async saveLocal(): Promise<void> {
    try {
      const gz = await this.snapshotBytes();
      localStorage.setItem(SAVE_KEY, bytesToBase64(gz));
      this.toast(`Partida guardada (día ${this.sim.day()}, ${Math.round(gz.length / 1024)} KB).`);
    } catch (err) {
      this.toast(`No se pudo guardar: ${(err as Error).message}`, true);
    }
  }

  private async loadLocal(): Promise<void> {
    const b64 = localStorage.getItem(SAVE_KEY);
    if (!b64) {
      this.toast('No hay ninguna partida guardada en este navegador.', true);
      return;
    }
    await this.loadBytes(base64ToBytes(b64));
  }

  private async openFile(file: File): Promise<void> {
    await this.loadBytes(new Uint8Array(await file.arrayBuffer()));
  }

  private async loadBytes(bytes: Uint8Array): Promise<void> {
    try {
      await this.host.load(bytes);
      const sim = this.sim;
      this.toast(`Partida cargada: semilla ${sim.config.seed}, día ${sim.day()}.`);
    } catch (err) {
      this.toast(`No se pudo cargar: ${(err as Error).message}`, true);
    }
  }

  private async download(): Promise<void> {
    const gz = await this.snapshotBytes();
    saveBlob(new Blob([gz as BlobPart], { type: 'application/gzip' }), `anthill-semilla${this.sim.config.seed}-dia${this.sim.day()}.anthill.gz`);
  }

  private exportCsv(): void {
    const csv = statsToCsv(this.sim.stats.all(), this.sim.config.ticksPerDay);
    saveBlob(new Blob([csv], { type: 'text/csv' }), `anthill-semilla${this.sim.config.seed}-estadisticas.csv`);
  }

  private toast(text: string, error = false): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.toggle('error', error);
    this.toastEl.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), 3200);
  }

  private pick(e: MouseEvent): void {
    const rect = this.activeRenderer().canvas.getBoundingClientRect();
    const p = this.activeRenderer().screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
    const layer = this.view;
    let best: number | null = null;
    let bestD = layer === 'surface' ? 2.5 * 2.5 : 1.2 * 1.2;
    forEachAnt(this.sim, (a) => {
      if (a.layer !== layer) return;
      const d = (a.x - p.x) ** 2 + (a.y - p.y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = a.id;
      }
    });
    this.selectedId = best;
    this.refreshPanels();
  }

  private onKey(e: KeyboardEvent): void {
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    if (e.code === 'Space') {
      e.preventDefault();
      this.host.togglePause();
    } else if (e.key === 'r' || e.key === 'R') {
      this.reset(this.controls.currentSeed());
    } else if (e.key === 'v' || e.key === 'V') {
      this.setView(this.view === 'surface' ? 'underground' : 'surface');
    } else if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'o')) {
      e.preventDefault();
      void (e.key === 's' ? this.saveLocal() : this.loadLocal());
    } else if (e.key === 'f' || e.key === 'F') {
      this.toggleFollow();
    } else if (e.key === '0') {
      this.resetCamera();
    } else if (e.key === '+' || e.key === '=') {
      this.zoomBy(1.25);
    } else if (e.key === '-') {
      this.zoomBy(1 / 1.25);
    } else if (e.key === 'Escape') {
      this.selectedId = null;
      this.following = false;
    } else {
      const idx = Number(e.key) - 1;
      const speed = SPEEDS[idx];
      if (speed !== undefined) this.host.setSpeed(speed);
    }
    this.refreshPanels();
  }
}

function toggle(label: string, kind: string, checked: boolean, onChange: (v: boolean) => void): HTMLElement {
  const input = h('input', { type: 'checkbox', checked });
  input.addEventListener('change', () => onChange(input.checked));
  return h('label', { class: `toggle ${kind}` }, [input, h('i'), label]);
}

function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
