import type { Ant } from '../../entities/Ant.ts';
import type { Simulation } from '../../sim/Simulation.ts';
import { CASTE_COLORS, COLORS, stateColor, UNDERGROUND_COLORS } from '../theme.ts';

export interface OverlayOptions {
  homeTrail: boolean;
  foodTrail: boolean;
}

/**
 * Dibuja la vista de superficie en un canvas.
 * Capas: terreno (cacheado) → alimento + feromonas (ImageData por frame) →
 * montículo y nido → cadáveres → hormigas en superficie → selección.
 * Lo que está bajo tierra se ve en UndergroundRenderer. Solo LEE el estado de la simulación.
 */
export class SurfaceRenderer {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private sim: Simulation;
  private terrain!: HTMLCanvasElement;
  private dynamic!: HTMLCanvasElement;
  private dynamicImage!: ImageData;
  private scale = 1;
  private offsetX = 0;
  private offsetY = 0;
  overlay: OverlayOptions = { homeTrail: true, foodTrail: true };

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
    const { width, height } = sim.world;
    this.terrain = makeCanvas(width, height);
    this.dynamic = makeCanvas(width, height);
    this.dynamicImage = this.dynamic.getContext('2d')!.createImageData(width, height);
    this.paintTerrain();
  }

  /** Ajusta el canvas al tamaño de su contenedor (con devicePixelRatio). */
  resize(): void {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.max(1, Math.round(rect.width * dpr));
    this.canvas.height = Math.max(1, Math.round(rect.height * dpr));
    const { width, height } = this.sim.world;
    this.scale = Math.min(this.canvas.width / width, this.canvas.height / height);
    this.offsetX = (this.canvas.width - width * this.scale) / 2;
    this.offsetY = (this.canvas.height - height * this.scale) / 2;
  }

  /** Coordenadas de pantalla (CSS px relativos al canvas) → mundo. */
  screenToWorld(px: number, py: number): { x: number; y: number } {
    const dpr = window.devicePixelRatio || 1;
    return { x: (px * dpr - this.offsetX) / this.scale, y: (py * dpr - this.offsetY) / this.scale };
  }

  render(selectedId: number | null): void {
    const { ctx, sim } = this;
    const { width, height } = sim.world;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0b0e12';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(this.scale, 0, 0, this.scale, this.offsetX, this.offsetY);

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.terrain, 0, 0, width, height);
    this.paintDynamic();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.dynamic, 0, 0, width, height);

    this.drawMound();
    this.drawNest();
    this.drawCorpses();
    this.drawAnts();
    this.drawQueen();
    if (selectedId !== null) {
      const ant = sim.findAnt(selectedId);
      if (ant && ant.layer === 'surface') this.drawSelection(ant);
    }
  }

  private paintTerrain(): void {
    const { world } = this.sim;
    const ctx = this.terrain.getContext('2d')!;
    const img = ctx.createImageData(world.width, world.height);
    const [gr, gg, gb] = COLORS.ground;
    for (let y = 0; y < world.height; y++) {
      for (let x = 0; x < world.width; x++) {
        const i = y * world.width + x;
        const o = i * 4;
        if (world.obstacles[i]) {
          const edge = isEdge(world.obstacles, world.width, world.height, x, y);
          const c = edge ? COLORS.rockEdge : COLORS.rock;
          img.data[o] = c[0];
          img.data[o + 1] = c[1];
          img.data[o + 2] = c[2];
        } else {
          // Ruido determinista por celda para dar textura al suelo.
          const n = (hash2(x, y) - 0.5) * COLORS.groundVariance;
          img.data[o] = gr + n;
          img.data[o + 1] = gg + n;
          img.data[o + 2] = gb + n;
        }
        img.data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  private paintDynamic(): void {
    const { world, pheromones } = this.sim;
    const d = this.dynamicImage.data;
    const home = pheromones.home.data;
    const food = pheromones.food.data;
    const homeMax = pheromones.home.params.max * 0.35;
    const foodMax = pheromones.food.params.max * 0.35;
    const showHome = this.overlay.homeTrail;
    const showFood = this.overlay.foodTrail;
    const [hr, hg, hb] = COLORS.pheroHome;
    const [fr, fg, fb] = COLORS.pheroFood;
    const [cr, cg, cb] = COLORS.food;

    for (let i = 0, o = 0; i < world.food.length; i++, o += 4) {
      const f = world.food[i]!;
      if (f > 0) {
        const a = Math.min(1, 0.45 + f / 8);
        d[o] = cr;
        d[o + 1] = cg;
        d[o + 2] = cb;
        d[o + 3] = a * 255;
        continue;
      }
      const ph = showHome ? Math.min(1, home[i]! / homeMax) : 0;
      const pf = showFood ? Math.min(1, food[i]! / foodMax) : 0;
      const a = Math.max(ph, pf);
      if (a < 0.01) {
        d[o + 3] = 0;
        continue;
      }
      const t = pf / (ph + pf);
      d[o] = hr + (fr - hr) * t;
      d[o + 1] = hg + (fg - hg) * t;
      d[o + 2] = hb + (fb - hb) * t;
      d[o + 3] = Math.sqrt(a) * 150;
    }
    this.dynamic.getContext('2d')!.putImageData(this.dynamicImage, 0, 0);
  }

  private drawNest(): void {
    const { ctx } = this;
    const { nest } = this.sim.world;
    const g = ctx.createRadialGradient(nest.x, nest.y, 0, nest.x, nest.y, nest.radius * 1.6);
    g.addColorStop(0, 'rgba(201,164,107,0.55)');
    g.addColorStop(0.6, 'rgba(201,164,107,0.18)');
    g.addColorStop(1, 'rgba(201,164,107,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(nest.x, nest.y, nest.radius * 1.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = COLORS.nest;
    ctx.lineWidth = 0.25;
    ctx.beginPath();
    ctx.arc(nest.x, nest.y, nest.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#05070a';
    ctx.beginPath();
    ctx.arc(nest.x, nest.y, nest.radius * 0.3, 0, Math.PI * 2);
    ctx.fill();
  }

  /** Montículo de tierra excavada alrededor de la entrada (crece con la excavación). */
  private drawMound(): void {
    const soil = this.sim.colony.soilExcavated;
    if (soil <= 0) return;
    const { ctx } = this;
    const { nest } = this.sim.world;
    const r = nest.radius * 1.1 + Math.sqrt(soil) * 0.12;
    ctx.fillStyle = 'rgba(120,88,58,0.35)';
    ctx.beginPath();
    ctx.arc(nest.x, nest.y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawCorpses(): void {
    const { ctx } = this;
    ctx.strokeStyle = UNDERGROUND_COLORS.corpse;
    ctx.lineWidth = 0.2;
    ctx.beginPath();
    for (const c of this.sim.corpses) {
      if (c.layer !== 'surface' || c.carriedBy !== null) continue;
      ctx.moveTo(c.x - 0.35, c.y - 0.35);
      ctx.lineTo(c.x + 0.35, c.y + 0.35);
      ctx.moveTo(c.x + 0.35, c.y - 0.35);
      ctx.lineTo(c.x - 0.35, c.y + 0.35);
    }
    ctx.stroke();
  }

  private drawQueen(): void {
    const q = this.sim.queen();
    if (!q || q.layer !== 'surface') return;
    const { ctx } = this;
    ctx.fillStyle = 'rgba(199,146,234,0.18)';
    ctx.beginPath();
    ctx.arc(q.x, q.y, 1.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = CASTE_COLORS.queen!;
    ctx.lineCap = 'round';
    ctx.lineWidth = 0.9;
    const cx = Math.cos(q.heading) * 0.8;
    const cy = Math.sin(q.heading) * 0.8;
    ctx.beginPath();
    ctx.moveTo(q.x - cx, q.y - cy);
    ctx.lineTo(q.x + cx, q.y + cy);
    ctx.stroke();
  }

  private drawAnts(): void {
    const { ctx } = this;
    // Agrupa por color para minimizar cambios de estado del contexto.
    const groups = new Map<string, Ant[]>();
    for (const a of this.sim.ants) {
      if (a.caste === 'queen' || a.layer !== 'surface') continue; // la reina se dibuja aparte
      const c = stateColor(a.state);
      let g = groups.get(c);
      if (!g) groups.set(c, (g = []));
      g.push(a);
    }
    ctx.lineCap = 'round';
    ctx.lineWidth = 0.5;
    for (const [color, ants] of groups) {
      ctx.strokeStyle = color;
      ctx.beginPath();
      for (const a of ants) {
        const cx = Math.cos(a.heading) * 0.5;
        const cy = Math.sin(a.heading) * 0.5;
        ctx.moveTo(a.x - cx, a.y - cy);
        ctx.lineTo(a.x + cx, a.y + cy);
      }
      ctx.stroke();
    }
    ctx.fillStyle = `rgb(${COLORS.food.join(',')})`;
    ctx.beginPath();
    for (const a of this.sim.ants) {
      if (a.carrying <= 0 || a.layer !== 'surface') continue;
      const hx = a.x + Math.cos(a.heading) * 0.7;
      const hy = a.y + Math.sin(a.heading) * 0.7;
      ctx.moveTo(hx + 0.3, hy);
      ctx.arc(hx, hy, 0.3, 0, Math.PI * 2);
    }
    ctx.fill();
  }

  private drawSelection(ant: Ant): void {
    const { ctx } = this;
    ctx.strokeStyle = COLORS.selection;
    ctx.lineWidth = 0.18;
    ctx.beginPath();
    ctx.arc(ant.x, ant.y, 1.6, 0, Math.PI * 2);
    ctx.stroke();
    if (ant.target) {
      ctx.setLineDash([0.6, 0.6]);
      ctx.globalAlpha = 0.6;
      ctx.beginPath();
      ctx.moveTo(ant.x, ant.y);
      ctx.lineTo(ant.target.x, ant.target.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
  }
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function hash2(x: number, y: number): number {
  let n = (x * 374761393 + y * 668265263) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function isEdge(obs: Uint8Array, w: number, h: number, x: number, y: number): boolean {
  return (
    x === 0 || y === 0 || x === w - 1 || y === h - 1 ||
    !obs[y * w + x - 1] || !obs[y * w + x + 1] || !obs[(y - 1) * w + x] || !obs[(y + 1) * w + x]
  );
}
