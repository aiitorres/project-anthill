import { fmt } from '../dom.ts';

export interface Series {
  label: string;
  color: string;
  values: readonly number[];
}

/**
 * Gráfica de líneas minimalista sobre canvas (sin dependencias).
 * Todas las series comparten escala: de min(0, mínimo) al máximo común.
 */
export class LineChart {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
  }

  draw(series: readonly Series[]): void {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.getBoundingClientRect();
    const W = Math.max(1, Math.round(rect.width * dpr));
    const H = Math.max(1, Math.round(rect.height * dpr));
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W;
      this.canvas.height = H;
    }
    const { ctx } = this;
    ctx.clearRect(0, 0, W, H);

    let max = 0;
    let min = 0;
    let len = 0;
    for (const s of series) {
      len = Math.max(len, s.values.length);
      for (const v of s.values) {
        if (v > max) max = v;
        if (v < min) min = v;
      }
    }
    const range = max - min;
    const pad = { l: 6 * dpr, r: 6 * dpr, t: 14 * dpr, b: 4 * dpr };
    const iw = W - pad.l - pad.r;
    const ih = H - pad.t - pad.b;

    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (let g = 0; g <= 2; g++) {
      const y = pad.t + (ih * g) / 2;
      ctx.beginPath();
      ctx.moveTo(pad.l, y);
      ctx.lineTo(W - pad.r, y);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(225,210,185,0.55)';
    ctx.font = `${10 * dpr}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textBaseline = 'top';
    ctx.fillText(min < 0 ? `mín ${fmt(min)} · máx ${fmt(max)}` : `máx ${fmt(max)}`, pad.l, 1 * dpr);

    if (len < 2 || range <= 0) return;
    const yOf = (v: number) => pad.t + ih - ((v - min) / range) * ih;
    if (min < 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.beginPath();
      ctx.moveTo(pad.l, yOf(0));
      ctx.lineTo(W - pad.r, yOf(0));
      ctx.stroke();
    }
    const sx = iw / (len - 1);
    for (const s of series) {
      const pts = s.values;
      if (pts.length < 2) continue;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const x = pad.l + i * sx;
        const y = yOf(pts[i]!);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 1.6 * dpr;
      ctx.stroke();
      ctx.lineTo(pad.l + (pts.length - 1) * sx, yOf(Math.max(0, min)));
      ctx.lineTo(pad.l, yOf(Math.max(0, min)));
      ctx.closePath();
      ctx.globalAlpha = 0.08;
      ctx.fillStyle = s.color;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }
}
