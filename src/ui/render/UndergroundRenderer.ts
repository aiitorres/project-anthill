import { Camera } from './Camera.ts';
import type { Ant } from '../../entities/Ant.ts';
import { DUG, ROCK, type ChamberKind } from '../../ecosystem/Underground.ts';
import type { Simulation } from '../../sim/Simulation.ts';
import { BROOD_COLORS, CASTE_COLORS, CHAMBER_COLORS, COLORS, stateColor, UNDERGROUND_COLORS } from '../theme.ts';

const CHAMBER_SHORT: Record<ChamberKind, string> = {
  royal: 'Real',
  brood: 'Cría',
  storage: 'Almacén',
  rest: 'Descanso',
  waste: 'Residuos',
};

/**
 * Vista del hormiguero en corte vertical. Capas: tierra/roca/excavado
 * (cacheado, se repinta al excavar) → planes de excavación → relleno de los
 * almacenes → etiquetas → cría, cadáveres, hormigas y reina. Solo LEE el estado.
 */
export class UndergroundRenderer {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private sim: Simulation;
  private grid!: HTMLCanvasElement;
  private paintedVersion = -1;
  private paintedChambers = -1;
  /** Zoom y desplazamiento de esta vista (Fase 6). */
  camera!: Camera;
  /** Rectángulo del mundo visible en este frame (con margen): lo de fuera no se dibuja. */
  private vx0 = 0;
  private vy0 = 0;
  private vx1 = 0;
  private vy1 = 0;

  private inView(x: number, y: number): boolean {
    return x >= this.vx0 && x <= this.vx1 && y >= this.vy0 && y <= this.vy1;
  }

  private updateView(): void {
    const a = this.camera.screenToWorld(0, 0);
    const b = this.camera.screenToWorld(this.canvas.width, this.canvas.height);
    const m = 3;
    this.vx0 = a.x - m;
    this.vy0 = a.y - m;
    this.vx1 = b.x + m;
    this.vy1 = b.y + m;
  }

  constructor(canvas: HTMLCanvasElement, sim: Simulation) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D no disponible');
    this.ctx = ctx;
    this.sim = sim;
    this.setSimulation(sim);
  }

  setSimulation(sim: Simulation): void {
    this.sim = sim;
    const dims = sim.underground;
    if (!this.camera) this.camera = new Camera(dims.width, dims.height, 0.98);
    else this.camera.setWorld(dims.width, dims.height);
    const ug = sim.underground;
    this.grid = document.createElement('canvas');
    this.grid.width = ug.width;
    this.grid.height = ug.height;
    this.paintedVersion = -1;
  }

  resize(): void {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.max(1, Math.round(rect.width * dpr));
    this.canvas.height = Math.max(1, Math.round(rect.height * dpr));
    this.camera.setView(this.canvas.width, this.canvas.height);
  }

  /** Coordenadas de pantalla (CSS px relativos al canvas) → mundo. */
  screenToWorld(px: number, py: number): { x: number; y: number } {
    const dpr = window.devicePixelRatio || 1;
    return this.camera.screenToWorld(px * dpr, py * dpr);
  }

  render(selectedId: number | null): void {
    const { ctx, sim } = this;
    const ug = sim.underground;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // El cielo sobre el corte sigue la luz del día (noche → día).
    const l = sim.environment.light;
    ctx.fillStyle = `rgb(${Math.round(20 + 44 * l)},${Math.round(17 + 58 * l)},${Math.round(12 + 58 * l)})`; // tierra de noche → cielo neblinoso de día
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const cam = this.camera;
    ctx.setTransform(cam.scale, 0, 0, cam.scale, cam.offsetX, cam.offsetY);
    this.updateView();

    if (ug.version !== this.paintedVersion || ug.chambers.length !== this.paintedChambers) this.paintGrid();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.grid, 0, 0, ug.width, ug.height);
    ctx.imageSmoothingEnabled = true;

    this.drawPlans();
    this.drawStorageFill();
    this.drawEntrance();
    this.drawLabels();
    this.drawCorpses();
    this.drawBrood();
    this.drawAnts();
    this.drawQueen();
    if (selectedId !== null) {
      const ant = sim.findAnt(selectedId);
      if (ant && ant.layer === 'underground') this.drawSelection(ant);
    }
  }

  private paintGrid(): void {
    const ug = this.sim.underground;
    const ctx = this.grid.getContext('2d')!;
    const img = ctx.createImageData(ug.width, ug.height);
    const [tr, tg, tb] = UNDERGROUND_COLORS.soilTop;
    const [br, bg, bb] = UNDERGROUND_COLORS.soilBottom;
    for (let y = 0; y < ug.height; y++) {
      const t = y / (ug.height - 1);
      for (let x = 0; x < ug.width; x++) {
        const i = ug.idx(x, y);
        const o = i * 4;
        let c: readonly [number, number, number];
        if (ug.cells[i] === DUG) {
          const ch = ug.chamberOf[i]! >= 0 ? ug.findChamber(ug.chamberOf[i]!) : undefined;
          c = ch ? CHAMBER_COLORS[ch.kind]! : UNDERGROUND_COLORS.tunnel;
        } else if (ug.cells[i] === ROCK) {
          c = UNDERGROUND_COLORS.rock;
        } else {
          const n = (hash2(x, y) - 0.5) * 10;
          c = [tr + (br - tr) * t + n, tg + (bg - tg) * t + n, tb + (bb - tb) * t + n];
        }
        img.data[o] = c[0];
        img.data[o + 1] = c[1];
        img.data[o + 2] = c[2];
        img.data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    this.paintedVersion = ug.version;
    this.paintedChambers = ug.chambers.length;
  }

  /** Celdas planificadas: contorno punteado y progreso de excavación. */
  private drawPlans(): void {
    const { ctx } = this;
    const ug = this.sim.underground;
    ctx.fillStyle = UNDERGROUND_COLORS.planned;
    for (let i = 0; i < ug.plannedFor.length; i++) {
      if (ug.plannedFor[i]! < 0) continue;
      const x = i % ug.width;
      const y = Math.floor(i / ug.width);
      const p = Math.min(1, ug.digProgress[i]! / this.sim.config.digTicks);
      ctx.globalAlpha = 0.35 + p * 0.65;
      ctx.fillRect(x + 0.3, y + 0.3, 0.4, 0.4);
    }
    ctx.globalAlpha = 1;
  }

  /** Los almacenes se ven llenos en proporción a las reservas. */
  private drawStorageFill(): void {
    const { ctx, sim } = this;
    const ug = sim.underground;
    const cap = sim.colony.storageCapacity;
    if (!Number.isFinite(cap) || cap <= 0) return;
    const fill = Math.min(1, sim.colony.foodStored / cap);
    ctx.fillStyle = `rgba(${COLORS.food.join(',')},${0.15 + fill * 0.5})`;
    for (const ch of ug.completeChambers('storage')) {
      // Se llena de abajo arriba.
      const top = ch.cy + ch.radius - fill * ch.radius * 2;
      for (const i of ch.cells) {
        const x = i % ug.width;
        const y = Math.floor(i / ug.width);
        if (y + 1 > top) ctx.fillRect(x, Math.max(y, top), 1, y + 1 - Math.max(y, top));
      }
    }
  }

  private drawEntrance(): void {
    const { ctx } = this;
    const e = this.sim.underground.entrance;
    ctx.strokeStyle = UNDERGROUND_COLORS.entrance;
    ctx.lineWidth = 0.25;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(this.sim.underground.width, 0);
    ctx.stroke();
    ctx.fillStyle = UNDERGROUND_COLORS.entrance;
    ctx.beginPath();
    ctx.moveTo(e.x - 1, 0);
    ctx.lineTo(e.x + 2, 0);
    ctx.lineTo(e.x + 0.5, 1.2);
    ctx.closePath();
    ctx.fill();
  }

  private drawLabels(): void {
    const { ctx } = this;
    ctx.font = '1.1px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const ch of this.sim.underground.chambers) {
      ctx.fillStyle = ch.complete ? 'rgba(230,225,215,0.5)' : 'rgba(224,168,74,0.6)';
      const label = ch.complete ? CHAMBER_SHORT[ch.kind] : `${CHAMBER_SHORT[ch.kind]} (excavando)`;
      ctx.fillText(label, ch.cx, ch.cy - ch.radius - 0.9);
    }
  }

  private drawCorpses(): void {
    const { ctx } = this;
    ctx.strokeStyle = UNDERGROUND_COLORS.corpse;
    ctx.lineWidth = 0.15;
    ctx.beginPath();
    for (const c of this.sim.corpses) {
      if (c.layer !== 'underground' || c.carriedBy !== null) continue;
      ctx.moveTo(c.x - 0.25, c.y - 0.25);
      ctx.lineTo(c.x + 0.25, c.y + 0.25);
      ctx.moveTo(c.x + 0.25, c.y - 0.25);
      ctx.lineTo(c.x - 0.25, c.y + 0.25);
    }
    ctx.stroke();
  }

  private drawBrood(): void {
    const { ctx } = this;
    const size = { egg: 0.16, larva: 0.26, pupa: 0.24 };
    for (const stage of ['egg', 'larva', 'pupa'] as const) {
      ctx.fillStyle = BROOD_COLORS[stage]!;
      ctx.beginPath();
      for (const b of this.sim.brood) {
        if (b.stage !== stage || (stage === 'larva' && b.hunger >= 0.75)) continue;
        ctx.moveTo(b.x + size[stage], b.y);
        ctx.arc(b.x, b.y, size[stage], 0, Math.PI * 2);
      }
      ctx.fill();
    }
    ctx.fillStyle = '#e07a5f';
    ctx.beginPath();
    for (const b of this.sim.brood) {
      if (b.stage !== 'larva' || b.hunger < 0.75) continue;
      ctx.moveTo(b.x + size.larva, b.y);
      ctx.arc(b.x, b.y, size.larva, 0, Math.PI * 2);
    }
    ctx.fill();
  }

  private drawAnts(): void {
    const { ctx } = this;
    const groups = new Map<string, Ant[]>();
    for (const a of this.sim.ants) {
      if (a.layer !== 'underground' || a.caste === 'queen' || !this.inView(a.x, a.y)) continue;
      const c = stateColor(a.state);
      let g = groups.get(c);
      if (!g) groups.set(c, (g = []));
      g.push(a);
    }
    ctx.lineCap = 'round';
    ctx.lineWidth = 0.32;
    for (const [color, ants] of groups) {
      ctx.strokeStyle = color;
      ctx.beginPath();
      for (const a of ants) {
        const cx = Math.cos(a.heading) * 0.3;
        const cy = Math.sin(a.heading) * 0.3;
        ctx.moveTo(a.x - cx, a.y - cy);
        ctx.lineTo(a.x + cx, a.y + cy);
      }
      ctx.stroke();
    }
    // Lo que llevan: comida (verde) o tierra (marrón).
    for (const [kind, color] of [
      ['food', `rgb(${COLORS.food.join(',')})`],
      ['soil', '#8a6440'],
    ] as const) {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (const a of this.sim.ants) {
        if (a.layer !== 'underground' || !this.inView(a.x, a.y)) continue;
        if (kind === 'food' ? a.carrying <= 0 : a.cargo?.kind !== 'soil') continue;
        const hx = a.x + Math.cos(a.heading) * 0.4;
        const hy = a.y + Math.sin(a.heading) * 0.4;
        ctx.moveTo(hx + 0.17, hy);
        ctx.arc(hx, hy, 0.17, 0, Math.PI * 2);
      }
      ctx.fill();
    }
  }

  private drawQueen(): void {
    const q = this.sim.queen();
    if (!q || q.layer !== 'underground') return;
    const { ctx } = this;
    ctx.fillStyle = 'rgba(199,146,234,0.2)';
    ctx.beginPath();
    ctx.arc(q.x, q.y, 0.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = CASTE_COLORS.queen!;
    ctx.lineCap = 'round';
    ctx.lineWidth = 0.55;
    const cx = Math.cos(q.heading) * 0.5;
    const cy = Math.sin(q.heading) * 0.5;
    ctx.beginPath();
    ctx.moveTo(q.x - cx, q.y - cy);
    ctx.lineTo(q.x + cx, q.y + cy);
    ctx.stroke();
  }

  private drawSelection(ant: Ant): void {
    const { ctx } = this;
    ctx.strokeStyle = COLORS.selection;
    ctx.lineWidth = 0.1;
    ctx.beginPath();
    ctx.arc(ant.x, ant.y, 1, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function hash2(x: number, y: number): number {
  let n = (x * 374761393 + y * 668265263) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
