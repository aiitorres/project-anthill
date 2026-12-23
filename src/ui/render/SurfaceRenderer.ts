import { Camera } from './Camera.ts';
import type { Ant } from '../../entities/Ant.ts';
import { POND_CELL } from '../../ecosystem/World.ts';
import { findAnyAnt } from '../../sim/colonies.ts';
import type { Simulation } from '../../sim/Simulation.ts';
import { CASTE_COLORS, COLORS, stateColor, UNDERGROUND_COLORS } from '../theme.ts';

export interface OverlayOptions {
  homeTrail: boolean;
  foodTrail: boolean;
  /** Feromona de alarma de todas las colonias (Fase 5). */
  alarm: boolean;
  /** Territorio rival: su rastro de nido (Fase 5). */
  territory: boolean;
}

/**
 * Dibuja la vista de superficie en un canvas.
 * Capas: terreno con estanques (cacheado) → charcos + alimento + feromonas
 * (ImageData por frame) → plantas → noche (tinte según la luz) → montículo y
 * nido → nidos rivales → cadáveres → hormigas (propias y rivales) →
 * depredadores → combates → lluvia → selección.
 * Lo que está bajo tierra se ve en UndergroundRenderer. Solo LEE el estado de la simulación.
 */
export class SurfaceRenderer {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private sim: Simulation;
  private terrain!: HTMLCanvasElement;
  private dynamic!: HTMLCanvasElement;
  private dynamicImage!: ImageData;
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
  overlay: OverlayOptions = { homeTrail: true, foodTrail: true, alarm: true, territory: true };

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
    const dims = sim.world;
    if (!this.camera) this.camera = new Camera(dims.width, dims.height, 1);
    else this.camera.setWorld(dims.width, dims.height);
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
    this.camera.setView(this.canvas.width, this.canvas.height);
  }

  /** Coordenadas de pantalla (CSS px relativos al canvas) → mundo. */
  screenToWorld(px: number, py: number): { x: number; y: number } {
    const dpr = window.devicePixelRatio || 1;
    return this.camera.screenToWorld(px * dpr, py * dpr);
  }

  render(selectedId: number | null): void {
    const { ctx, sim } = this;
    const { width, height } = sim.world;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#14110c';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const cam = this.camera;
    ctx.setTransform(cam.scale, 0, 0, cam.scale, cam.offsetX, cam.offsetY);
    this.updateView();

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.terrain, 0, 0, width, height);
    this.paintDynamic();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.dynamic, 0, 0, width, height);
    this.drawPlants();
    this.drawNight();

    this.drawMound();
    this.drawNest();
    this.drawRivalNests();
    this.drawCorpses();
    this.drawAnts();
    this.drawRivalAnts();
    this.drawQueen();
    this.drawPredators();
    this.drawCombat();
    this.drawRain();
    if (selectedId !== null) {
      const ant = findAnyAnt(sim, selectedId);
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
        if (world.obstacles[i] === POND_CELL) {
          const edge = isEdge(world.obstacles, world.width, world.height, x, y);
          const c = edge ? COLORS.pondEdge : COLORS.pond;
          const n = (hash2(x, y) - 0.5) * 4;
          img.data[o] = c[0] + n;
          img.data[o + 1] = c[1] + n;
          img.data[o + 2] = c[2] + n;
        } else if (world.obstacles[i]) {
          const edge = isEdge(world.obstacles, world.width, world.height, x, y);
          const c = edge ? COLORS.rockEdge : COLORS.rock;
          img.data[o] = c[0];
          img.data[o + 1] = c[1];
          img.data[o + 2] = c[2];
        } else {
          // Ruido determinista por celda para dar textura al suelo.
          // Las hondonadas, algo más oscuras y verdosas (suelo húmedo).
          const n = (hash2(x, y) - 0.5) * COLORS.groundVariance;
          const low = world.depth[i]! * 9;
          img.data[o] = gr + n - low;
          img.data[o + 1] = gg + n + low * 0.3;
          img.data[o + 2] = gb + n + low * 0.2;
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
    const [wr, wg, wb] = COLORS.flood;
    const flooded = world.floodedCells() > 0 ? world.flooded : null;
    const [ar, ag, ab] = COLORS.alarm;
    const [tr, tg, tb] = COLORS.rivalTerritory;
    const alarms = this.overlay.alarm
      ? [pheromones.alarm, ...this.sim.rivals.map((r) => r.pheromones.alarm)].filter((f) => f.isActive()).map((f) => f.data)
      : [];
    const territories = this.overlay.territory ? this.sim.rivals.map((r) => r.pheromones.home.data) : [];
    const territoryMax = this.sim.config.pheromones.home.max * 0.3;

    for (let i = 0, o = 0; i < world.food.length; i++, o += 4) {
      if (flooded && flooded[i]) {
        d[o] = wr;
        d[o + 1] = wg;
        d[o + 2] = wb;
        d[o + 3] = 215;
        continue;
      }
      const f = world.food[i]!;
      if (f > 0) {
        const a = Math.min(1, 0.45 + f / 8);
        d[o] = cr;
        d[o + 1] = cg;
        d[o + 2] = cb;
        d[o + 3] = a * 255;
        continue;
      }
      if (alarms.length > 0) {
        let al = 0;
        for (const f of alarms) al += f[i]!;
        if (al > 0.03) {
          d[o] = ar;
          d[o + 1] = ag;
          d[o + 2] = ab;
          d[o + 3] = Math.min(1, Math.sqrt(al / 1.5)) * 200;
          continue;
        }
      }
      const ph = showHome ? Math.min(1, home[i]! / homeMax) : 0;
      const pf = showFood ? Math.min(1, food[i]! / foodMax) : 0;
      const a = Math.max(ph, pf);
      if (a < 0.01) {
        let terr = 0;
        for (const t of territories) terr += t[i]!;
        if (terr > 0.02) {
          d[o] = tr;
          d[o + 1] = tg;
          d[o + 2] = tb;
          d[o + 3] = Math.min(1, Math.sqrt(terr / territoryMax)) * 70;
        } else d[o + 3] = 0;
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

  /** Plantas: un brote cuyo tamaño crece con lo que han producido; pardo en invierno. */
  private drawPlants(): void {
    const { ctx } = this;
    const env = this.sim.environment;
    ctx.strokeStyle = env.season === 'winter' ? COLORS.plantWinter : COLORS.plant;
    ctx.lineCap = 'round';
    ctx.lineWidth = 0.35;
    ctx.beginPath();
    for (const p of this.sim.world.plants) {
      const r = 0.9 + Math.min(1.1, Math.sqrt(p.produced) * 0.06);
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2 + p.id;
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r);
      }
    }
    ctx.stroke();
  }

  /** Oscurece el mapa según la luz (noche, nubes, lluvia). */
  private drawNight(): void {
    const dark = 1 - this.sim.environment.light;
    if (dark < 0.02) return;
    const { width, height } = this.sim.world;
    const [r, g, b] = COLORS.night;
    this.ctx.fillStyle = `rgba(${r},${g},${b},${(dark * 0.55).toFixed(3)})`;
    this.ctx.fillRect(0, 0, width, height);
  }

  /** Trazos de lluvia, proporcionales a su intensidad (se mueven con el tick). */
  private drawRain(): void {
    const rain = this.sim.environment.rain;
    if (rain <= 0) return;
    const { ctx } = this;
    const { width, height } = this.sim.world;
    const n = Math.round(rain * 260);
    const t = this.sim.tick;
    ctx.strokeStyle = COLORS.rain;
    ctx.lineWidth = 0.18;
    ctx.beginPath();
    for (let k = 0; k < n; k++) {
      const x = (hash2(k, 7) * width + t * 0.9) % width;
      const y = (hash2(k, 13) * height + t * 2.4) % height;
      ctx.moveTo(x, y);
      ctx.lineTo(x - 0.6, y + 1.8);
    }
    ctx.stroke();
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
    ctx.fillStyle = '#0a0806';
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

  /** Nidos rivales: anillo rojo con su entrada. */
  private drawRivalNests(): void {
    const { ctx } = this;
    for (const r of this.sim.rivals) {
      const n = r.nest;
      const alive = r.extinctAtTick === null;
      ctx.fillStyle = alive ? 'rgba(224,108,117,0.18)' : 'rgba(120,120,120,0.15)';
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.radius * 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = alive ? COLORS.rival : '#776e62';
      ctx.lineWidth = 0.25;
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#0a0806';
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.radius * 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** Hormigas rivales: rojas; las soldados, más gruesas y brillantes. */
  private drawRivalAnts(): void {
    const { ctx } = this;
    ctx.lineCap = 'round';
    for (const soldier of [false, true]) {
      ctx.strokeStyle = soldier ? COLORS.rivalSoldier : COLORS.rival;
      ctx.lineWidth = soldier ? 0.8 : 0.5;
      ctx.beginPath();
      for (const r of this.sim.rivals) {
        for (const a of r.ants) {
          if ((a.caste === 'soldier') !== soldier || !this.inView(a.x, a.y)) continue;
          const len = soldier ? 0.65 : 0.5;
          const cx = Math.cos(a.heading) * len;
          const cy = Math.sin(a.heading) * len;
          ctx.moveTo(a.x - cx, a.y - cy);
          ctx.lineTo(a.x + cx, a.y + cy);
        }
      }
      ctx.stroke();
    }
    ctx.fillStyle = `rgb(${COLORS.food.join(',')})`;
    ctx.beginPath();
    for (const r of this.sim.rivals) {
      for (const a of r.ants) {
        if (a.carrying <= 0 || !this.inView(a.x, a.y)) continue;
        const hx = a.x + Math.cos(a.heading) * 0.7;
        const hy = a.y + Math.sin(a.heading) * 0.7;
        ctx.moveTo(hx + 0.3, hy);
        ctx.arc(hx, hy, 0.3, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  }

  /** Depredadores: araña (cuerpo y ocho patas) con su salud; contorno rojo si caza. */
  private drawPredators(): void {
    const { ctx } = this;
    for (const p of this.sim.predators) {
      const t = this.sim.tick * 0.25 + p.id;
      ctx.strokeStyle = COLORS.predatorLegs;
      ctx.lineWidth = 0.3;
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        const side = k < 4 ? -1 : 1;
        const base = p.heading + side * (0.6 + (k % 4) * 0.45);
        const wiggle = Math.sin(t + k) * 0.15;
        const kx = p.x + Math.cos(base + wiggle) * 1.4;
        const ky = p.y + Math.sin(base + wiggle) * 1.4;
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(kx, ky);
        ctx.lineTo(kx + Math.cos(base + side * 0.6) * 1.0, ky + Math.sin(base + side * 0.6) * 1.0);
      }
      ctx.stroke();
      ctx.fillStyle = COLORS.predator;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, 1.1, 0.85, p.heading, 0, Math.PI * 2);
      ctx.fill();
      if (p.state === 'hunt') {
        ctx.strokeStyle = '#ff5555';
        ctx.lineWidth = 0.15;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.6, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Barra de salud.
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(p.x - 1.2, p.y - 2.6, 2.4, 0.35);
      ctx.fillStyle = p.health > 0.5 ? '#8fbf6a' : p.health > 0.25 ? '#e0a84a' : '#e06c75';
      ctx.fillRect(p.x - 1.2, p.y - 2.6, 2.4 * Math.max(0, p.health), 0.35);
    }
  }

  /** Destellos en los combates trabados. */
  private drawCombat(): void {
    const { ctx, sim } = this;
    ctx.fillStyle = COLORS.spark;
    ctx.beginPath();
    const spark = (x: number, y: number) => {
      const r = 0.25 + ((sim.tick + Math.floor(x * 7)) % 4) * 0.08;
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, Math.PI * 2);
    };
    const each = (a: Ant) => {
      if (!a.foe || a.layer !== 'surface') return;
      const f = a.foe.kind === 'predator' ? sim.findPredator(a.foe.id) : findAnyAnt(sim, a.foe.id);
      if (!f) return;
      if (Math.hypot(f.x - a.x, f.y - a.y) > sim.config.engageRange * 1.3) return;
      spark((a.x + f.x) / 2, (a.y + f.y) / 2);
    };
    for (const a of sim.ants) each(a);
    for (const r of sim.rivals) for (const a of r.ants) each(a);
    ctx.fill();
  }

  private drawAnts(): void {
    const { ctx } = this;
    // Agrupa por color para minimizar cambios de estado del contexto.
    const groups = new Map<string, Ant[]>();
    for (const a of this.sim.ants) {
      if (a.caste === 'queen' || a.layer !== 'surface' || !this.inView(a.x, a.y)) continue; // la reina se dibuja aparte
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
      if (a.carrying <= 0 || a.layer !== 'surface' || !this.inView(a.x, a.y)) continue;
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
