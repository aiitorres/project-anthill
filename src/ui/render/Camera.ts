/**
 * Cámara 2D de una vista (Fase 6): zoom y desplazamiento sobre un mundo de
 * `worldW × worldH` celdas dibujado en un lienzo de `viewW × viewH` píxeles
 * (de dispositivo).
 *
 * - Con zoom 1 el mundo entero cabe en el lienzo (escala de ajuste × `fitMargin`).
 * - `cx, cy` es el punto del mundo en el centro del lienzo.
 * - El centro se limita para que el mundo no salga del todo de la vista.
 *
 * Sin dependencias del DOM: se prueba en Node.
 */
export class Camera {
  static readonly MIN_ZOOM = 1;
  static readonly MAX_ZOOM = 12;

  zoom = 1;
  cx: number;
  cy: number;
  private viewW = 1;
  private viewH = 1;
  private worldW: number;
  private worldH: number;
  private readonly fitMargin: number;

  constructor(worldW: number, worldH: number, fitMargin = 1) {
    this.worldW = worldW;
    this.worldH = worldH;
    this.fitMargin = fitMargin;
    this.cx = worldW / 2;
    this.cy = worldH / 2;
  }

  /** Nuevo tamaño del lienzo (píxeles de dispositivo). */
  setView(viewW: number, viewH: number): void {
    this.viewW = Math.max(1, viewW);
    this.viewH = Math.max(1, viewH);
    this.clamp();
  }

  /** Nuevo mundo (al cambiar de simulación): vuelve a la vista completa. */
  setWorld(worldW: number, worldH: number): void {
    this.worldW = worldW;
    this.worldH = worldH;
    this.reset();
  }

  reset(): void {
    this.zoom = 1;
    this.cx = this.worldW / 2;
    this.cy = this.worldH / 2;
  }

  /** Píxeles por celda. */
  get scale(): number {
    return Math.min(this.viewW / this.worldW, this.viewH / this.worldH) * this.fitMargin * this.zoom;
  }

  get offsetX(): number {
    return this.viewW / 2 - this.cx * this.scale;
  }

  get offsetY(): number {
    return this.viewH / 2 - this.cy * this.scale;
  }

  screenToWorld(px: number, py: number): { x: number; y: number } {
    const s = this.scale;
    return { x: (px - this.offsetX) / s, y: (py - this.offsetY) / s };
  }

  worldToScreen(x: number, y: number): { x: number; y: number } {
    const s = this.scale;
    return { x: x * s + this.offsetX, y: y * s + this.offsetY };
  }

  /** Zoom multiplicado por `factor`, manteniendo fijo el punto de pantalla (px, py). */
  zoomAt(px: number, py: number, factor: number): void {
    const before = this.screenToWorld(px, py);
    this.zoom = Math.min(Camera.MAX_ZOOM, Math.max(Camera.MIN_ZOOM, this.zoom * factor));
    const after = this.screenToWorld(px, py);
    this.cx += before.x - after.x;
    this.cy += before.y - after.y;
    this.clamp();
  }

  /** Desplaza la vista `dx, dy` píxeles (arrastrar a la derecha mueve el mundo a la derecha). */
  panBy(dx: number, dy: number): void {
    const s = this.scale;
    this.cx -= dx / s;
    this.cy -= dy / s;
    this.clamp();
  }

  /** Centra la vista en un punto del mundo (seguir a una hormiga). */
  centerOn(x: number, y: number): void {
    this.cx = x;
    this.cy = y;
    this.clamp();
  }

  /**
   * Limita el centro: si el mundo es más pequeño que la vista en un eje, se
   * centra; si no, el borde del mundo no puede entrar más allá del borde de
   * la vista.
   */
  private clamp(): void {
    const s = this.scale;
    const halfW = this.viewW / 2 / s;
    const halfH = this.viewH / 2 / s;
    this.cx = this.worldW <= halfW * 2 ? this.worldW / 2 : Math.min(this.worldW - halfW, Math.max(halfW, this.cx));
    this.cy = this.worldH <= halfH * 2 ? this.worldH / 2 : Math.min(this.worldH - halfH, Math.max(halfH, this.cy));
  }
}
