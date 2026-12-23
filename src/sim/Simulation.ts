import { EventBus } from '../core/events.ts';
import { Rng } from '../core/rng.ts';
import { createAnt, type Ant } from '../entities/Ant.ts';
import { createBrood, stageDuration, type Brood, type BroodStage } from '../entities/Brood.ts';
import type { Caste } from '../entities/castes.ts';
import { Colony } from '../entities/Colony.ts';
import { PheromoneField, type PheromoneMap } from '../ecosystem/PheromoneField.ts';
import type { World } from '../ecosystem/World.ts';
import { generateWorld } from '../ecosystem/worldgen.ts';
import { StatsRecorder } from '../stats/StatsRecorder.ts';
import { BehaviorSystem } from '../systems/BehaviorSystem.ts';
import { BroodSystem } from '../systems/BroodSystem.ts';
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
  /** Si es false, no se crea la colonia inicial (reina, adultas ni cría). */
  spawnInitialAnts?: boolean;
}

/**
 * Raíz de composición de la simulación. Sin dependencias del DOM: corre
 * igual en el navegador, en Node (pruebas) y en scripts headless.
 *
 * Orden del pipeline por tick:
 *   behavior → metabolism → brood → mortality → pheromones → foodRegrowth → stats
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
  brood: Brood[] = [];
  tick = 0;
  private nextAntId = 1;
  private nextBroodId = 1;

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
      new BroodSystem(),
      new MortalitySystem(),
      new PheromoneSystem(),
      new FoodRegrowthSystem(),
      new StatsSystem(),
    ];

    if (options.spawnInitialAnts !== false) this.foundColony();
    this.stats.record(takeSample(this));
  }

  /** Colonia inicial: reina en el centro del nido, adultas y algo de cría. */
  private foundColony(): void {
    const c = this.config;
    this.spawnQueen(this.world.nest.x, this.world.nest.y);
    for (let i = 0; i < c.initialWorkers; i++) this.spawnAtNest('worker');
    for (let i = 0; i < c.initialNurses; i++) this.spawnAtNest('nurse');
    for (let i = 0; i < c.initialScouts; i++) this.spawnAtNest('scout');
    const brood: [BroodStage, number][] = [
      ['egg', c.initialEggs],
      ['larva', c.initialLarvae],
      ['pupa', c.initialPupae],
    ];
    for (const [stage, n] of brood) {
      for (let i = 0; i < n; i++) {
        const p = this.randomNestPoint(0.7);
        const b = this.addBrood(p.x, p.y, stage);
        b.stageTicks = this.rng.int(0, stageDuration(stage, c));
      }
    }
  }

  /** Crea la reina y la registra en la colonia. */
  spawnQueen(x: number, y: number): Ant {
    const queen = this.spawnAnt('queen', x, y);
    this.colony.queenId = queen.id;
    return queen;
  }

  /** Crea una hormiga en (x, y). Las iniciales no cuentan como nacimientos. */
  spawnAnt(caste: Caste, x: number, y: number, countAsBirth = false): Ant {
    const ant = createAnt(this.nextAntId++, this.colony.id, caste, x, y, this.rng, this.config.lifespanScale);
    ant.knownNestFood = this.colony.foodStored;
    this.ants.push(ant);
    if (countAsBirth) {
      this.colony.births++;
      this.events.emit('ant:born', { antId: ant.id, caste });
    }
    return ant;
  }

  spawnAtNest(caste: Caste, countAsBirth = false): Ant {
    const p = this.randomNestPoint(0.8);
    return this.spawnAnt(caste, p.x, p.y, countAsBirth);
  }

  addBrood(x: number, y: number, stage: BroodStage = 'egg'): Brood {
    const b = createBrood(this.nextBroodId++, this.colony.id, x, y, stage);
    this.brood.push(b);
    return b;
  }

  private randomNestPoint(fraction: number): { x: number; y: number } {
    const { nest } = this.world;
    const a = this.rng.range(0, Math.PI * 2);
    const r = this.rng.range(0, nest.radius * fraction);
    return { x: nest.x + Math.cos(a) * r, y: nest.y + Math.sin(a) * r };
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

  findBrood(id: number): Brood | undefined {
    return this.brood.find((b) => b.id === id);
  }

  /** La reina viva, si la hay. */
  queen(): Ant | undefined {
    const id = this.colony.queenId;
    return id === null ? undefined : this.findAnt(id);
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
    let hb = 0;
    for (const b of this.brood) {
      hb = (hb * 31 + b.id + b.stageTicks * 3 + Math.round(b.hunger * 1000)) | 0;
    }
    return `${this.tick}:${this.ants.length}:${this.brood.length}:${this.colony.foodStored.toFixed(4)}:${h}:${hb}:${this.rng.getState()}`;
  }
}
