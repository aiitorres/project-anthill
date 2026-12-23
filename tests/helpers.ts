import { World } from '../src/ecosystem/World.ts';
import type { ConfigOverrides } from '../src/sim/config.ts';
import { Simulation } from '../src/sim/Simulation.ts';

/** Mundo vacío (sin rocas ni comida) con el nido en el centro. */
export function emptyWorld(width = 60, height = 40, nestRadius = 3): World {
  return new World(width, height, { x: width / 2, y: height / 2, radius: nestRadius });
}

/** Simulación sobre un mundo controlado, sin hormigas iniciales. */
export function controlledSim(overrides: ConfigOverrides = {}, world = emptyWorld()): Simulation {
  return new Simulation(
    { worldWidth: world.width, worldHeight: world.height, foodSpawnInterval: 1e9, ...overrides },
    { world, spawnInitialAnts: false },
  );
}

/** Punto subterráneo dentro de la primera cámara completa del tipo. */
export function inChamber(sim: Simulation, kind: 'royal' | 'brood' | 'storage' | 'rest' | 'waste', fraction = 0.3) {
  return sim.chamberPoint(kind, fraction);
}
