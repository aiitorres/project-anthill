import type { Rng } from '../core/rng.ts';
import type { SimConfig } from '../sim/config.ts';
import { POND_CELL, World, type Nest } from './World.ts';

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
  for (let i = 0; i < config.pondCount; i++) placePond(world, rng);
  for (let i = 0; i < config.lowlandCount; i++) placeLowland(world, rng);
  // Una cuarta parte de las plantas crece en la orilla de los estanques.
  for (let i = 0; i < config.plantCount; i++) placePlant(world, rng, i < Math.ceil(config.plantCount / 4));
  for (let i = 0; i < config.initialFoodPatches; i++) spawnFoodPatch(world, rng);
  return world;
}

/** Distancia de la orilla de un estanque que se encharca con la lluvia. */
const SHORE = 5;
/** Radio en el que una planta cuenta como "junto al agua". */
const NEAR_WATER = 9;

/** Estanque: agua permanente con una orilla baja que se inunda primero. */
export function placePond(world: World, rng: Rng): void {
  for (let attempt = 0; attempt < 30; attempt++) {
    const r = rng.range(4, 7);
    const cx = rng.range(12, world.width - 12);
    const cy = rng.range(12, world.height - 12);
    if (!farFromNest(world, cx, cy, NEST_CLEARANCE + r + SHORE)) continue;
    if (overlapsPond(world, cx, cy, r + SHORE + 4)) continue;
    fillCircle(world, cx, cy, r + SHORE, (x, y) => {
      const i = world.index(x, y);
      if (world.obstacles[i] !== 0) return;
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (d <= r) world.setObstacle(x, y, POND_CELL);
      else world.depth[i] = Math.max(world.depth[i]!, 0.95 * (1 - (d - r) / SHORE));
    });
    return;
  }
}

/** Hondonada: cono de profundidad que se encharca desde el centro con la lluvia. */
export function placeLowland(world: World, rng: Rng): void {
  for (let attempt = 0; attempt < 30; attempt++) {
    const r = rng.range(5, 10);
    const cx = rng.range(6, world.width - 6);
    const cy = rng.range(6, world.height - 6);
    if (!farFromNest(world, cx, cy, NEST_CLEARANCE + r)) continue;
    const peak = rng.range(0.6, 0.9);
    fillCircle(world, cx, cy, r, (x, y) => {
      const i = world.index(x, y);
      if (world.obstacles[i] !== 0) return;
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      world.depth[i] = Math.max(world.depth[i]!, peak * (1 - d / r));
    });
    return;
  }
}

/**
 * Planta en terreno firme (ni roca, ni agua, ni hondonada), lejos del nido.
 * Con `nearWater`, la busca primero junto a un estanque (más productiva).
 */
export function placePlant(world: World, rng: Rng, nearWater = false): void {
  const pondCells: number[] = [];
  if (nearWater) {
    for (let i = 0; i < world.obstacles.length; i++) if (world.obstacles[i] === POND_CELL) pondCells.push(i);
  }
  for (let attempt = 0; attempt < 60; attempt++) {
    let x: number;
    let y: number;
    if (pondCells.length > 0 && attempt < 40) {
      const c = pondCells[rng.int(0, pondCells.length)]!;
      const a = rng.range(0, Math.PI * 2);
      const d = rng.range(SHORE + 1, NEAR_WATER - 1);
      x = Math.floor((c % world.width) + Math.cos(a) * d) + 0.5;
      y = Math.floor(Math.floor(c / world.width) + Math.sin(a) * d) + 0.5;
    } else {
      x = Math.floor(rng.range(4, world.width - 4)) + 0.5;
      y = Math.floor(rng.range(4, world.height - 4)) + 0.5;
    }
    if (x < 4 || y < 4 || x > world.width - 4 || y > world.height - 4) continue;
    if (!farFromNest(world, x, y, 15)) continue;
    if (world.isBlocked(x, y) || world.depth[world.index(x, y)]! > 0) continue;
    if (world.plants.some((p) => Math.hypot(p.x - x, p.y - y) < 8)) continue;
    world.plants.push({
      id: world.plants.length + 1,
      x,
      y,
      nearWater: nearPond(world, x, y, NEAR_WATER),
      pending: 0,
      produced: 0,
    });
    return;
  }
}

function overlapsPond(world: World, x: number, y: number, radius: number): boolean {
  return nearPond(world, x, y, radius);
}

function nearPond(world: World, x: number, y: number, radius: number): boolean {
  let found = false;
  fillCircle(world, x, y, radius, (cx, cy) => {
    if (world.obstacles[world.index(cx, cy)] === POND_CELL) found = true;
  });
  return found;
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
    if (world.isBlocked(cx, cy) || world.depth[world.index(cx, cy)]! > 0) continue;
    const r = rng.range(2, 4.5);
    const density = rng.range(3, 6);
    let added = 0;
    fillCircle(world, cx, cy, r, (x, y) => {
      if (world.isBlocked(x, y)) return;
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

/**
 * Sitio para el nido de una colonia rival: terreno firme y seco, lejos del
 * nido propio (≥ minDistance) y de otros nidos rivales. Entre los candidatos
 * válidos elige uno al azar (determinista). Null si no hay sitio.
 */
export function placeRivalNest(
  world: World,
  rng: Rng,
  minDistance: number,
  radius: number,
  others: readonly Nest[],
): Nest | null {
  const margin = radius + 6;
  for (let attempt = 0; attempt < 200; attempt++) {
    const x = Math.floor(rng.range(margin, world.width - margin)) + 0.5;
    const y = Math.floor(rng.range(margin, world.height - margin)) + 0.5;
    const far = Math.min(minDistance, Math.hypot(world.width, world.height) * 0.35);
    if (Math.hypot(x - world.nest.x, y - world.nest.y) < far) continue;
    if (others.some((n) => Math.hypot(x - n.x, y - n.y) < far * 0.7)) continue;
    let ok = true;
    fillCircle(world, x, y, radius + 1, (cx, cy) => {
      const i = world.index(cx, cy);
      if (world.obstacles[i] !== 0 || world.depth[i]! > 0) ok = false;
    });
    if (!ok) continue;
    return { x, y, radius };
  }
  return null;
}
