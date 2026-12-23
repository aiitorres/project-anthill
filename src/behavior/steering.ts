import { angleDelta, angleTo, TAU, wrapAngle } from '../core/math.ts';
import type { Rng } from '../core/rng.ts';
import type { Ant } from '../entities/Ant.ts';
import type { PheromoneField } from '../ecosystem/PheromoneField.ts';

/** Primitivas de percepción y locomoción compartidas por todas las castas. */

/**
 * Lo mínimo que necesita la locomoción: lo cumplen las hormigas y los
 * depredadores (Fase 5).
 */
export interface Mover {
  readonly id: number;
  x: number;
  y: number;
  heading: number;
  detourTicks: number;
  speedMul: number;
}

/** Terreno transitable: lo implementan World (superficie) y Underground. */
export interface Terrain {
  isBlocked(x: number, y: number): boolean;
}

export const SENSOR_ANGLE = 0.55;
export const SENSOR_DISTANCE = 3;
const TRAIL_THRESHOLD = 0.02;
const TRAIL_TURN = 0.35;

export interface SensorReading {
  left: number;
  center: number;
  right: number;
}

export function senseField(ant: Mover, field: PheromoneField): SensorReading {
  const s = (offset: number) => {
    const a = ant.heading + offset;
    return field.sample(ant.x + Math.cos(a) * SENSOR_DISTANCE, ant.y + Math.sin(a) * SENSOR_DISTANCE);
  };
  return { left: s(-SENSOR_ANGLE), center: s(0), right: s(SENSOR_ANGLE) };
}

/**
 * Gira hacia el sensor con mayor concentración.
 * @returns true si detectó un rastro por encima del umbral.
 */
export function steerByField(ant: Mover, field: PheromoneField): boolean {
  const r = senseField(ant, field);
  const max = Math.max(r.left, r.center, r.right);
  if (max < TRAIL_THRESHOLD) return false;
  if (r.center >= r.left && r.center >= r.right) return true;
  ant.heading = wrapAngle(ant.heading + (r.left > r.right ? -TRAIL_TURN : TRAIL_TURN));
  return true;
}

/** Gira hacia un punto; `weight` en [0,1] es la fracción del giro aplicada. */
export function steerToward(ant: Mover, tx: number, ty: number, weight: number): void {
  const d = angleDelta(ant.heading, angleTo(ant.x, ant.y, tx, ty));
  ant.heading = wrapAngle(ant.heading + d * weight);
}

export function wander(ant: Mover, rng: Rng, amount: number): void {
  ant.heading = wrapAngle(ant.heading + rng.range(-amount, amount));
}

/** Ticks durante los que la hormiga prioriza rodear un obstáculo. */
export const DETOUR_TICKS = 40;
const PROBE_OFFSETS = [0.45, 0.9, 1.35, 1.8, 2.3, 2.8];

/**
 * Avanza en la dirección actual (a `baseSpeed × ant.speedMul`). Si choca con roca o borde, sondea
 * direcciones alternativas empezando por su lado preferido (seguimiento de
 * pared) y activa un rodeo temporal (`ant.detourTicks`).
 * @returns true si se movió.
 */
export function moveForward(ant: Mover, world: Terrain, baseSpeed: number, rng: Rng): boolean {
  if (ant.detourTicks > 0) ant.detourTicks--;
  const speed = baseSpeed * ant.speedMul;
  if (tryStep(ant, world, ant.heading, speed)) return true;

  const side = ant.id % 2 === 0 ? 1 : -1;
  for (const off of PROBE_OFFSETS) {
    for (const dir of [side, -side]) {
      const h = wrapAngle(ant.heading + off * dir);
      if (tryStep(ant, world, h, speed)) {
        ant.heading = h;
        ant.detourTicks = DETOUR_TICKS;
        return true;
      }
    }
  }
  ant.heading = wrapAngle(ant.heading + Math.PI + rng.range(-0.5, 0.5));
  ant.detourTicks = DETOUR_TICKS;
  return false;
}

function tryStep(ant: Mover, world: Terrain, heading: number, speed: number): boolean {
  // Se comprueba un poco más adelante del paso para no "rozar" las rocas.
  const look = Math.max(speed, 0.9);
  if (world.isBlocked(ant.x + Math.cos(heading) * look, ant.y + Math.sin(heading) * look)) return false;
  const nx = ant.x + Math.cos(heading) * speed;
  const ny = ant.y + Math.sin(heading) * speed;
  if (world.isBlocked(nx, ny)) return false;
  ant.x = nx;
  ant.y = ny;
  return true;
}

/**
 * Gira alejándose de la mayor concentración (huir de la alarma).
 * @returns true si detectó el campo por encima del umbral.
 */
export function steerAwayFromField(ant: Mover, field: PheromoneField): boolean {
  const r = senseField(ant, field);
  const max = Math.max(r.left, r.center, r.right);
  if (max < TRAIL_THRESHOLD) return false;
  if (r.center >= r.left && r.center >= r.right) ant.heading = wrapAngle(ant.heading + Math.PI);
  else ant.heading = wrapAngle(ant.heading + (r.left > r.right ? TRAIL_TURN : -TRAIL_TURN));
  return true;
}

/** Deposita feromona proporcional al presupuesto de rastro y lo decae. */
export function layTrail(ant: Ant, field: PheromoneField, deposit: number, decay: number): void {
  field.deposit(ant.x, ant.y, deposit * ant.trailBudget);
  ant.trailBudget *= decay;
}

export function turnAround(ant: Mover, rng: Rng): void {
  ant.heading = wrapAngle(ant.heading + Math.PI + rng.range(-0.4, 0.4));
}

export function randomHeading(rng: Rng): number {
  return rng.range(0, TAU);
}
