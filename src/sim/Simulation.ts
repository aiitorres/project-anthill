import { EventBus } from '../core/events.ts';
import { Rng } from '../core/rng.ts';
import { createAnt, type Ant } from '../entities/Ant.ts';
import type { Caste } from '../entities/castes.ts';
import { Colony } from '../entities/Colony.ts';
import { PheromoneField, type PheromoneMap } from '../ecosystem/PheromoneField.ts';
import type { World } from '../ecosystem/World.ts';
import { generateWorld } from '../ecosystem/worldgen.ts';
import { StatsRecorder } from '../stats/StatsRecorder.ts';
import { BehaviorSystem } from '../systems/BehaviorSystem.ts';
import { FoodRegrowthSystem } from '../systems/FoodRegrowthSystem.ts';
import { MetabolismSystem } from '../systems/MetabolismSystem.ts';
import { MortalitySystem } from '../systems/MortalitySystem.ts';
import { PheromoneSystem } from '../systems/PheromoneSystem.ts';
import { StatsSystem, takeSample } from '../systems/StatsSystem.ts';
import { makeConfig, type ConfigOverrides, type SimConfig } from './config.ts';
import type { SimEvents, SimState, System } from './SimState.ts';

export interface SimulationOptions {
  /** Sustituye la generación procedural (útil en pruebas). */
  world?: World;
  /** Si es false, no se crean las obreras iniciales. */
  spawnInitialAnts?: boolean;
}

/**
 * Raíz de composición de la simulación. Sin dependencias del DOM: corre
 * igual en el navegador, en Node (pruebas) y en scripts headless.
 *
 * Orden del pipeline por tick:
 *   behavior → metabolism → mortality → pheromones → foodRegrowth → stats
 */
export class Simulation implements SimState {
  readonly config: SimConfig;
  readonly rng: Rng;
  readonly events = new EventBus<SimEvents>();
  readonly world: World;
  readonly pheromones: PheromoneMap;
  readonly colony: Colony;
  readonly stats: StatsRecorder;
  readonly systems: readonly System[];
  ants: Ant[] = [];
  tick = 0;
  private nextAntId = 1;

  constructor(overrides: ConfigOverrides = {}, options: SimulationOptions = {}) {
    this.config = makeConfig(overrides);
    this.rng = new Rng(this.config.seed);
    this.world = options.world ?? generateWorld(this.config, this.rng);
    const { width: w, height: h } = this.world;
    this.pheromones = {
      home: new PheromoneField(w, h, this.config.pheromones.home),
      food: new PheromoneField(w, h, this.config.pheromones.food),
    };
    this.colony = new Colony(1, this.world.nest, this.config.initialColonyFood);
    this.stats = new StatsRecorder(this.config.statsMaxSamples, this.config.statsSampleInterval);
    this.systems = [
      new BehaviorSystem(),
      new MetabolismSystem(),
      new MortalitySystem(),
      new PheromoneSystem(),
      new FoodRegrowthSystem(),
      new StatsSystem(),
    ];

    if (options.spawnInitialAnts !== false) {
      for (let i = 0; i < this.config.initialWorkers; i++) this.spawnAtNest('worker');
    }
    this.stats.record(takeSample(this));
  }

  /** Crea una hormiga en (x, y). Las iniciales no cuentan como nacimientos. */
  spawnAnt(caste: Caste, x: number, y: number, countAsBirth = false): Ant {
    const ant = createAnt(this.nextAntId++, this.colony.id, caste, x, y, this.rng);
    ant.knownNestFood = this.colony.foodStored;
    this.ants.push(ant);
    if (countAsBirth) {
      this.colony.births++;
      this.events.emit('ant:born', { antId: ant.id, caste });
    }
    return ant;
  }

  spawnAtNest(caste: Caste, countAsBirth = false): Ant {
    const { nest } = this.world;
    const a = this.rng.range(0, Math.PI * 2);
    const r = this.rng.range(0, nest.radius * 0.8);
    return this.spawnAnt(caste, nest.x + Math.cos(a) * r, nest.y + Math.sin(a) * r, countAsBirth);
  }

  step(ticks = 1): void {
    for (let i = 0; i < ticks; i++) {
      for (const sys of this.systems) sys.update(this);
      this.tick++;
    }
  }

  getSystem<T extends System>(name: string): T | undefined {
    return this.systems.find((s) => s.name === name) as T | undefined;
  }

  findAnt(id: number): Ant | undefined {
    return this.ants.find((a) => a.id === id);
  }

  day(): number {
    return Math.floor(this.tick / this.config.ticksPerDay) + 1;
  }

  /** Huella compacta del estado (pruebas de determinismo). */
  fingerprint(): string {
    let h = 0;
    for (const a of this.ants) {
      h = (h * 31 + Math.round(a.x * 1000) + Math.round(a.y * 1000) * 7 + a.id) | 0;
    }
    return `${this.tick}:${this.ants.length}:${this.colony.foodStored.toFixed(4)}:${h}:${this.rng.getState()}`;
  }
}
