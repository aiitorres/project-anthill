import { World } from '../src/ecosystem/World.ts';
import type { ConfigOverrides } from '../src/sim/config.ts';
import { Simulation } from '../src/sim/Simulation.ts';

/** Mundo vacío (sin rocas ni comida) con el nido en el centro. */
export function emptyWorld(width = 60, height = 40, nestRadius = 3): World {
  return new World(width, height, { x: width / 2, y: height / 2, radius: nestRadius });
}

/**
 * Clima constante y neutro: 20 °C en aire y suelo (todos los factores = 1),
 * sin lluvia, y exploradoras que salen también de noche. Para probar el
 * comportamiento sin que el clima interfiera (el clima se prueba aparte).
 */
export const STABLE_CLIMATE: ConfigOverrides = {
  tempMean: 20,
  tempSeasonAmp: 0,
  tempDailyAmp: 0,
  rainChance: [0, 0, 0, 0],
  scoutMinLight: 0,
};

/** Sin depredadores ni colonias rivales (las amenazas se prueban aparte). */
export const NO_THREATS: ConfigOverrides = {
  rivalColonies: 0,
  predatorChance: [0, 0, 0, 0],
};

/** Simulación sobre un mundo controlado (sin plantas), sin hormigas iniciales, con clima estable y sin amenazas. */
export function controlledSim(overrides: ConfigOverrides = {}, world = emptyWorld()): Simulation {
  return new Simulation(
    { worldWidth: world.width, worldHeight: world.height, ...STABLE_CLIMATE, ...NO_THREATS, ...overrides },
    { world, spawnInitialAnts: false },
  );
}

/** Punto subterráneo dentro de la primera cámara completa del tipo. */
export function inChamber(sim: Simulation, kind: 'royal' | 'brood' | 'storage' | 'rest' | 'waste', fraction = 0.3) {
  return sim.chamberPoint(kind, fraction);
}
