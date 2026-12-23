import { EventBus } from '../core/events.ts';
import { Rng } from '../core/rng.ts';
import { createAnt, type Ant, type Layer } from '../entities/Ant.ts';
import { createBrood, stageDuration, type Brood, type BroodStage } from '../entities/Brood.ts';
import type { Caste } from '../entities/castes.ts';
import { Colony } from '../entities/Colony.ts';
import { createCorpse, type Corpse } from '../entities/Corpse.ts';
import { createPredator, type Predator } from '../entities/Predator.ts';
import { createRivalColony, type RivalColony } from '../entities/RivalColony.ts';
import { SpatialIndex } from '../ecosystem/SpatialIndex.ts';
import { CombatSystem } from '../systems/CombatSystem.ts';
import { RivalSystem } from '../systems/RivalSystem.ts';
import { ThreatSystem } from '../systems/ThreatSystem.ts';
import { buildInitialNest } from '../ecosystem/nestPlanner.ts';
import { Underground, type ChamberKind } from '../ecosystem/Underground.ts';
import { PheromoneField, type PheromoneMap } from '../ecosystem/PheromoneField.ts';
import { World } from '../ecosystem/World.ts';
import { generateWorld, placeRivalNest } from '../ecosystem/worldgen.ts';
import { StatsRecorder } from '../stats/StatsRecorder.ts';
import { BehaviorSystem } from '../systems/BehaviorSystem.ts';
import { BroodSystem } from '../systems/BroodSystem.ts';
import { CorpseSystem } from '../systems/CorpseSystem.ts';
import { MetabolismSystem } from '../systems/MetabolismSystem.ts';
import { MortalitySystem } from '../systems/MortalitySystem.ts';
import { EnvironmentSystem } from '../systems/EnvironmentSystem.ts';
import { emptyNestStatus, NestSystem } from '../systems/NestSystem.ts';
import { PheromoneSystem } from '../systems/PheromoneSystem.ts';
import { StatsSystem, takeSample } from '../systems/StatsSystem.ts';
import { VegetationSystem } from '../systems/VegetationSystem.ts';
import { initialEnvironment, type Environment } from '../ecosystem/climate.ts';
import { EventLog } from '../stats/EventLog.ts';
import { PLAYER_COLONY } from './colonies.ts';
import { makeConfig, type ConfigOverrides, type SimConfig } from './config.ts';
import { decodeInto, encodeArray, SAVE_FORMAT, SAVE_VERSION, validateSnapshot, type EncodedPheromones, type Snapshot } from './snapshot.ts';
import type { NestStatus, SimEvents, SimState, System } from './SimState.ts';

export interface SimulationOptions {
  /** Sustituye la generación procedural (útil en pruebas). */
  world?: World;
  /** Sustituye el hormiguero inicial (útil en pruebas). */
  underground?: Underground;
  /** Si es false, no se crea la colonia inicial (reina, adultas ni cría). */
  spawnInitialAnts?: boolean;
  /**
   * Uso interno de `fromSnapshot`: crea la simulación vacía (sin colonias,
   * sin muestras ni actualizaciones iniciales) para rellenarla con una partida.
   */
  restoring?: boolean;
}

/**
 * Raíz de composición de la simulación. Sin dependencias del DOM: corre
 * igual en el navegador, en Node (pruebas) y en scripts headless.
 *
 * Orden del pipeline por tick:
 *   environment → nest → threats → behavior → combat → metabolism → brood
 *   → mortality → corpses → rivals → pheromones → vegetation → stats
 */
export class Simulation implements SimState {
  readonly config: SimConfig;
  readonly rng: Rng;
  readonly events = new EventBus<SimEvents>();
  readonly world: World;
  readonly pheromones: PheromoneMap;
  readonly colony: Colony;
  readonly stats: StatsRecorder;
  readonly underground: Underground;
  readonly environment: Environment;
  readonly rivals: RivalColony[] = [];
  predators: Predator[] = [];
  readonly surfaceIndex: SpatialIndex;
  readonly systems: readonly System[];
  ants: Ant[] = [];
  brood: Brood[] = [];
  corpses: Corpse[] = [];
  nestStatus: NestStatus = emptyNestStatus();
  /** Registro legible de lo que pasa (Fase 6); solo escucha eventos, no afecta a la simulación. */
  readonly eventLog: EventLog;
  tick = 0;
  private nextAntId = 1;
  private nextBroodId = 1;
  private nextCorpseId = 1;
  private nextPredatorId = 1;

  constructor(overrides: ConfigOverrides = {}, options: SimulationOptions = {}) {
    this.config = makeConfig(overrides);
    this.rng = new Rng(this.config.seed);
    this.world = options.world ?? generateWorld(this.config, this.rng);
    const { width: w, height: h } = this.world;
    this.pheromones = {
      home: new PheromoneField(w, h, this.config.pheromones.home),
      food: new PheromoneField(w, h, this.config.pheromones.food),
      alarm: new PheromoneField(w, h, this.config.pheromones.alarm),
    };
    this.surfaceIndex = new SpatialIndex(w, h);
    this.underground = options.underground ?? buildInitialNest(this.config, this.rng);
    this.environment = initialEnvironment(this.config);
    this.colony = new Colony(1, this.world.nest, this.config.initialColonyFood);
    this.stats = new StatsRecorder(this.config.statsMaxSamples, this.config.statsSampleInterval);
    const nestSystem = new NestSystem();
    const environmentSystem = new EnvironmentSystem();
    this.systems = [
      environmentSystem,
      nestSystem,
      new ThreatSystem(),
      new BehaviorSystem(),
      new CombatSystem(),
      new MetabolismSystem(),
      new BroodSystem(),
      new MortalitySystem(),
      new CorpseSystem(),
      new RivalSystem(),
      new PheromoneSystem(),
      new VegetationSystem(),
      new StatsSystem(),
    ];

    this.eventLog = new EventLog(() => this.tick);
    this.eventLog.attach(this.events, PLAYER_COLONY);
    if (options.restoring) return;
    environmentSystem.update(this); // clima y velocidades válidos antes del primer tick
    nestSystem.update(this); // capacidades y demanda válidas antes del primer tick
    if (options.spawnInitialAnts !== false) this.foundColony();
    this.foundRivals();
    this.stats.record(takeSample(this));
  }

  /**
   * Colonia inicial: reina en la cámara real, nodrizas y cría en la cámara
   * de cría, obreras y exploradoras en el nido de superficie.
   */
  private foundColony(): void {
    const c = this.config;
    const royal = this.chamberPoint('royal', 0.3);
    this.spawnQueen(royal.x, royal.y);
    for (let i = 0; i < c.initialWorkers; i++) this.spawnAtNest('worker');
    for (let i = 0; i < c.initialNurses; i++) {
      const p = this.chamberPoint('brood', 0.7);
      this.spawnAnt('nurse', p.x, p.y, false, 'underground');
    }
    for (let i = 0; i < c.initialScouts; i++) this.spawnAtNest('scout');
    for (let i = 0; i < c.initialSoldiers; i++) this.spawnAtNest('soldier');
    const brood: [BroodStage, number][] = [
      ['egg', c.initialEggs],
      ['larva', c.initialLarvae],
      ['pupa', c.initialPupae],
    ];
    for (const [stage, n] of brood) {
      for (let i = 0; i < n; i++) {
        const p = this.chamberPoint('brood', 0.8);
        const b = this.addBrood(p.x, p.y, stage);
        b.stageTicks = this.rng.int(0, stageDuration(stage, c));
      }
    }
  }

  /**
   * Colonias rivales: cada una con su nido lejos del propio, sus feromonas,
   * reservas iniciales y hormigas (obreras y unas pocas soldados).
   */
  private foundRivals(): void {
    const c = this.config;
    const { width: w, height: h } = this.world;
    for (let i = 0; i < c.rivalColonies; i++) {
      const nest = placeRivalNest(this.world, this.rng, c.rivalMinDistance, c.rivalNestRadius, this.rivals.map((r) => r.nest));
      if (!nest) break;
      const rival = createRivalColony(
        2 + i,
        nest,
        {
          home: new PheromoneField(w, h, c.pheromones.home),
          food: new PheromoneField(w, h, c.pheromones.food),
          alarm: new PheromoneField(w, h, c.pheromones.alarm),
        },
        c.rivalInitialFood,
      );
      this.rivals.push(rival);
      for (let k = 0; k < c.rivalInitialAnts; k++) {
        const caste = k < Math.round(c.rivalInitialAnts * c.soldierFraction * 1.5) ? 'soldier' : 'worker';
        const a = this.rng.range(0, Math.PI * 2);
        const r = this.rng.range(0, nest.radius * 0.8);
        this.spawnRivalAnt(rival, caste, nest.x + Math.cos(a) * r, nest.y + Math.sin(a) * r);
      }
    }
  }

  spawnRivalAnt(rival: RivalColony, caste: Caste, x: number, y: number, countAsBirth = false): Ant {
    const ant = createAnt(this.nextAntId++, rival.id, caste, x, y, this.rng, this.config.lifespanScale);
    ant.knownNestFood = rival.food;
    rival.ants.push(ant);
    if (countAsBirth) {
      rival.births++;
      this.events.emit('rival:born', { colonyId: rival.id, antId: ant.id });
    }
    return ant;
  }

  addPredator(x: number, y: number): Predator {
    const p = createPredator(this.nextPredatorId++, x, y, this.rng);
    this.predators.push(p);
    this.events.emit('predator:arrived', { predatorId: p.id });
    return p;
  }

  findPredator(id: number): Predator | undefined {
    return this.predators.find((p) => p.id === id);
  }

  /**
   * Todo el alimento del sistema: mundo + reservas + cargas + lo consumido,
   * de todas las colonias. Solo cambia por lo que se anuncia con `food:spawned`
   * (plantas, depredadores muertos): es la base de la prueba de conservación.
   */
  foodLedger(): number {
    let total = this.world.totalFood() + this.colony.foodStored + this.colony.foodConsumedTotal();
    for (const a of this.ants) total += a.carrying;
    for (const r of this.rivals) {
      total += r.food + r.consumed;
      for (const a of r.ants) total += a.carrying;
    }
    return total;
  }

  /** Crea la reina (bajo tierra) y la registra en la colonia. */
  spawnQueen(x: number, y: number): Ant {
    const queen = this.spawnAnt('queen', x, y, false, 'underground');
    this.colony.queenId = queen.id;
    return queen;
  }

  /** Crea una hormiga en (x, y). Las iniciales no cuentan como nacimientos. */
  spawnAnt(caste: Caste, x: number, y: number, countAsBirth = false, layer: Layer = 'surface'): Ant {
    const ant = createAnt(this.nextAntId++, this.colony.id, caste, x, y, this.rng, this.config.lifespanScale);
    ant.layer = layer;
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

  addCorpse(of: Corpse['of'], layer: Layer, x: number, y: number): Corpse {
    const c = createCorpse(this.nextCorpseId++, of, layer, x, y);
    this.corpses.push(c);
    return c;
  }

  /**
   * Punto aleatorio (subterráneo) dentro de la primera cámara completa del
   * tipo, a una fracción de su radio del centro. Siempre en celda excavada.
   */
  chamberPoint(kind: ChamberKind, fraction: number): { x: number; y: number } {
    const ch = this.underground.completeChambers(kind)[0];
    if (!ch) throw new Error(`No hay cámara completa de tipo ${kind}`);
    for (let attempt = 0; attempt < 20; attempt++) {
      const a = this.rng.range(0, Math.PI * 2);
      const r = this.rng.range(0, ch.radius * fraction);
      const x = ch.cx + Math.cos(a) * r;
      const y = ch.cy + Math.sin(a) * r;
      if (!this.underground.isBlocked(x, y)) return { x, y };
    }
    return { x: ch.cx, y: ch.cy };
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

  findCorpse(id: number): Corpse | undefined {
    return this.corpses.find((c) => c.id === id);
  }

  /** La reina viva, si la hay. */
  queen(): Ant | undefined {
    const id = this.colony.queenId;
    return id === null ? undefined : this.findAnt(id);
  }

  day(): number {
    return Math.floor(this.tick / this.config.ticksPerDay) + 1;
  }

  // ── Guardar y cargar (Fase 6) ────────────────────────────────

  /**
   * Todo el estado como datos planos (copias: el resultado no comparte
   * objetos con la simulación). Ver `snapshot.ts`.
   */
  toSnapshot(): Snapshot {
    const clone = <T>(v: T): T => structuredClone(v);
    const encPher = (m: PheromoneMap): EncodedPheromones => ({
      home: encodeArray(m.home.data),
      food: encodeArray(m.food.data),
      alarm: encodeArray(m.alarm.data),
    });
    const { world: w, underground: ug } = this;
    const colony: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(this.colony)) if (k !== 'nest' && k !== 'id') colony[k] = clone(v);
    return {
      format: SAVE_FORMAT,
      version: SAVE_VERSION,
      savedAt: new Date().toISOString(),
      config: clone(this.config),
      tick: this.tick,
      rng: this.rng.getState(),
      nextIds: { ant: this.nextAntId, brood: this.nextBroodId, corpse: this.nextCorpseId, predator: this.nextPredatorId },
      world: {
        width: w.width,
        height: w.height,
        nest: { ...w.nest },
        obstacles: encodeArray(w.obstacles),
        food: encodeArray(w.food),
        depth: encodeArray(w.depth),
        flooded: encodeArray(w.flooded),
        plants: clone(w.plants),
        foodTotal: w.totalFood(),
      },
      underground: {
        width: ug.width,
        height: ug.height,
        cells: encodeArray(ug.cells),
        chamberOf: encodeArray(ug.chamberOf),
        plannedFor: encodeArray(ug.plannedFor),
        digProgress: encodeArray(ug.digProgress),
        chambers: clone(ug.chambers),
        version: ug.version,
        nextChamberId: ug.nextChamberIdValue(),
      },
      environment: { ...this.environment },
      colony,
      pheromones: encPher(this.pheromones),
      rivals: this.rivals.map((r) => ({
        id: r.id,
        nest: { ...r.nest },
        pheromones: encPher(r.pheromones),
        ants: clone(r.ants),
        food: r.food,
        consumed: r.consumed,
        foodDelivered: r.foodDelivered,
        births: r.births,
        deaths: { ...r.deaths },
        spawnProgress: r.spawnProgress,
        threat: r.threat,
        extinctAtTick: r.extinctAtTick,
      })),
      ants: clone(this.ants),
      brood: clone(this.brood),
      corpses: clone(this.corpses),
      predators: clone(this.predators),
      nestStatus: clone(this.nestStatus),
      stats: this.stats.exportState(),
      eventLog: clone([...this.eventLog.all()]),
    };
  }

  /**
   * Reconstruye una simulación a partir de una partida guardada. Seguir
   * desde aquí da exactamente la misma evolución que la partida original.
   */
  static fromSnapshot(data: unknown): Simulation {
    const snap = validateSnapshot(structuredClone(data));
    const sw = snap.world;
    const world = new World(sw.width, sw.height, { ...sw.nest });
    decodeInto(sw.obstacles, world.obstacles);
    decodeInto(sw.food, world.food);
    decodeInto(sw.depth, world.depth);
    decodeInto(sw.flooded, world.flooded);
    world.plants.push(...sw.plants);
    world.recount(sw.foodTotal);

    const su = snap.underground;
    const underground = new Underground(su.width, su.height);
    decodeInto(su.cells, underground.cells);
    decodeInto(su.chamberOf, underground.chamberOf);
    decodeInto(su.plannedFor, underground.plannedFor);
    decodeInto(su.digProgress, underground.digProgress);
    underground.restoreMeta(su.chambers, su.version, su.nextChamberId);

    const sim = new Simulation(snap.config, { world, underground, spawnInitialAnts: false, restoring: true });
    const loadPher = (m: PheromoneMap, enc: EncodedPheromones) => {
      for (const k of ['home', 'food', 'alarm'] as const) {
        decodeInto(enc[k], m[k].data);
        m[k].refreshActive();
      }
    };
    sim.tick = snap.tick;
    sim.rng.setState(snap.rng);
    sim.nextAntId = snap.nextIds.ant;
    sim.nextBroodId = snap.nextIds.brood;
    sim.nextCorpseId = snap.nextIds.corpse;
    sim.nextPredatorId = snap.nextIds.predator;
    Object.assign(sim.environment, snap.environment);
    Object.assign(sim.colony, snap.colony);
    loadPher(sim.pheromones, snap.pheromones);
    const { width: w, height: h } = world;
    const c = sim.config;
    for (const r of snap.rivals) {
      const rival = createRivalColony(r.id, r.nest, {
        home: new PheromoneField(w, h, c.pheromones.home),
        food: new PheromoneField(w, h, c.pheromones.food),
        alarm: new PheromoneField(w, h, c.pheromones.alarm),
      }, r.food);
      loadPher(rival.pheromones, r.pheromones);
      Object.assign(rival, {
        ants: r.ants,
        consumed: r.consumed,
        foodDelivered: r.foodDelivered,
        births: r.births,
        deaths: r.deaths,
        spawnProgress: r.spawnProgress,
        threat: r.threat,
        extinctAtTick: r.extinctAtTick,
      });
      sim.rivals.push(rival);
    }
    sim.ants = snap.ants;
    sim.brood = snap.brood;
    sim.corpses = snap.corpses ?? [];
    sim.predators = snap.predators ?? [];
    sim.nestStatus = snap.nestStatus ?? emptyNestStatus();
    sim.stats.importState(snap.stats);
    sim.eventLog.load(snap.eventLog ?? [], sim.environment.weather === 'rain', world.floodedCells() > 0);
    for (const sys of sim.systems) sys.onRestore?.(sim);
    return sim;
  }

  /** Huella compacta del estado (pruebas de determinismo). */
  fingerprint(): string {
    let h = 0;
    for (const a of this.ants) {
      h = (h * 31 + Math.round(a.x * 1000) + Math.round(a.y * 1000) * 7 + a.id) | 0;
    }
    let hb = 0;
    for (const b of this.brood) {
      hb = (hb * 31 + b.id + Math.round(b.stageTicks * 100) * 3 + Math.round(b.hunger * 1000)) | 0;
    }
    return (
      `${this.tick}:${this.ants.length}:${this.brood.length}:${this.corpses.length}:` +
      `${this.underground.version}:${this.colony.foodStored.toFixed(4)}:${h}:${hb}:` +
      `${this.environment.weather}:${this.world.floodedCells()}:${this.world.totalFood().toFixed(3)}:` +
      `${this.predators.map((p) => `${p.id}@${p.x.toFixed(2)},${p.y.toFixed(2)}`).join('|')}:` +
      `${this.rivals.map((r) => `${r.ants.length}/${r.food.toFixed(3)}`).join('|')}:${this.rng.getState()}`
    );
  }
}
