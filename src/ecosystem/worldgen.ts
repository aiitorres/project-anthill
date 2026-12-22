import type { Rng } from '../core/rng.ts';
import type { SimConfig } from '../sim/config.ts';
import { World } from './World.ts';

/** Distancia mínima (celdas) entre el nido y rocas / alimento generado. */
const NEST_CLEARANCE = 12;

export function generateWorld(config: SimConfig, rng: Rng): World {
  const nest = {
    x: config.worldWidth / 2,
    y: config.worldHeight / 2,
    radius: config.nestRadius,
  };
  const world = new World(config.worldWidth, config.worldHeight, nest);

  for (let i = 0; i < config.rockCount; i++) placeRock(world, rng);
  for (let i = 0; i < config.initialFoodPatches; i++) spawnFoodPatch(world, rng);
  return world;
}

function farFromNest(world: World, x: number, y: number, margin: number): boolean {
  const dx = x - world.nest.x;
  const dy = y - world.nest.y;
  return dx * dx + dy * dy > (world.nest.radius + margin) ** 2;
}

/** Roca como mancha irregular (unión de círculos). */
export function placeRock(world: World, rng: Rng): void {
  for (let attempt = 0; attempt < 30; attempt++) {
    const cx = rng.range(4, world.width - 4);
    const cy = rng.range(4, world.height - 4);
    const r = rng.range(2, 6);
    if (!farFromNest(world, cx, cy, NEST_CLEARANCE + r)) continue;
    const blobs = rng.int(2, 5);
    for (let b = 0; b < blobs; b++) {
      const bx = cx + rng.range(-r, r);
      const by = cy + rng.range(-r, r);
      const br = rng.range(r * 0.5, r);
      fillCircle(world, bx, by, br, (x, y) => world.setObstacle(x, y));
    }
    return;
  }
}

/**
 * Genera un parche de alimento lejos del nido. Devuelve las unidades añadidas
 * (0 si no encontró sitio).
 */
export function spawnFoodPatch(world: World, rng: Rng, minDistance = 20): number {
  for (let attempt = 0; attempt < 40; attempt++) {
    const cx = rng.range(6, world.width - 6);
    const cy = rng.range(6, world.height - 6);
    if (!farFromNest(world, cx, cy, minDistance)) continue;
    if (world.isBlocked(cx, cy)) continue;
    const r = rng.range(2, 4.5);
    const density = rng.range(3, 6);
    let added = 0;
    fillCircle(world, cx, cy, r, (x, y) => {
      added += world.addFood(x, y, density * rng.range(0.6, 1));
    });
    if (added > 0) return added;
  }
  return 0;
}

function fillCircle(
  world: World,
  cx: number,
  cy: number,
  r: number,
  fn: (x: number, y: number) => void,
): void {
  const r2 = r * r;
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      if (!world.inBounds(x, y)) continue;
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (dx * dx + dy * dy <= r2) fn(x, y);
    }
  }
}
