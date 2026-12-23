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
import { IdIndex } from './IdIndex.ts';
import { PLAYER_COLONY } from './colonies.ts';
import { makeConfig, type ConfigOverrides, type SimConfig } from './config.ts';
import { decodeInto, encodeArray, SAVE_FORMAT, SAVE_VERSION, validateSnapshot, type Snapshot, type StateData, type StatePheromones, type Typed } from './snapshot.ts';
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
  readonly colonyIndexes = new Map<number, SpatialIndex>();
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
  /** Índices por id (Fase 7): búsquedas en O(1). */
  private antIndex = new IdIndex<Ant>();
  private broodIndex = new IdIndex<Brood>();
  private corpseIndex = new IdIndex<Corpse>();
  private predatorIndex = new IdIndex<Predator>();
  private rivalAntIndex = new Map<number, IdIndex<Ant>>();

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
    this.rivalIndex(rival.id).added(rival.ants, ant);
    if (countAsBirth) {
      rival.births++;
      this.events.emit('rival:born', { colonyId: rival.id, antId: ant.id });
    }
    return ant;
  }

  addPredator(x: number, y: number): Predator {
    const p = createPredator(this.nextPredatorId++, x, y, this.rng);
    this.predators.push(p);
    this.predatorIndex.added(this.predators, p);
    this.events.emit('predator:arrived', { predatorId: p.id });
    return p;
  }

  findPredator(id: number): Predator | undefined {
    return this.predatorIndex.find(this.predators, id);
  }

  private rivalIndex(colonyId: number): IdIndex<Ant> {
    let idx = this.rivalAntIndex.get(colonyId);
    if (!idx) this.rivalAntIndex.set(colonyId, (idx = new IdIndex<Ant>()));
    return idx;
  }

  findAnyAnt(id: number): Ant | undefined {
    const own = this.antIndex.find(this.ants, id);
    if (own) return own;
    for (const r of this.rivals) {
      const a = this.rivalIndex(r.id).find(r.ants, id);
      if (a) return a;
    }
    return undefined;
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
    this.antIndex.added(this.ants, ant);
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
    this.broodIndex.added(this.brood, b);
    return b;
  }

  addCorpse(of: Corpse['of'], layer: Layer, x: number, y: number): Corpse {
    const c = createCorpse(this.nextCorpseId++, of, layer, x, y);
    this.corpses.push(c);
    this.corpseIndex.added(this.corpses, c);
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

  /**
   * Perfil por sistema (Fase 7): si no es null, `step` acumula aquí los
   * milisegundos de cada sistema. Activarlo con `enableProfiling()`.
   */
  profile: Map<string, number> | null = null;

  enableProfiling(): void {
    this.profile = new Map(this.systems.map((s) => [s.name, 0]));
  }

  step(ticks = 1): void {
    const prof = this.profile;
    for (let i = 0; i < ticks; i++) {
      if (prof) {
        for (const sys of this.systems) {
          const t0 = performance.now();
          sys.update(this);
          prof.set(sys.name, prof.get(sys.name)! + performance.now() - t0);
        }
      } else {
        for (const sys of this.systems) sys.update(this);
      }
      this.tick++;
    }
  }

  getSystem<T extends System>(name: string): T | undefined {
    return this.systems.find((s) => s.name === name) as T | undefined;
  }

  findAnt(id: number): Ant | undefined {
    return this.antIndex.find(this.ants, id);
  }

  findBrood(id: number): Brood | undefined {
    return this.broodIndex.find(this.brood, id);
  }

  findCorpse(id: number): Corpse | undefined {
    return this.corpseIndex.find(this.corpses, id);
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
    return this.capture(true, true, true) as Snapshot;
  }

  /**
   * Estado para la interfaz cuando la simulación corre en un Web Worker
   * (Fase 7). Sin copias ni base64: `postMessage` ya hace la copia
   * estructurada al enviarlo, en el mismo instante.
   * @param history incluir historial de estadísticas y registro (solo si cambiaron)
   * @param full incluir las rejillas que no cambian (obstáculos, profundidad)
   */
  captureFrame(history: boolean, full: boolean): StateData {
    return this.capture(false, history, full);
  }

  private capture(save: boolean, history: boolean, full: boolean): StateData {
    const clone = save ? <T>(v: T): T => structuredClone(v) : <T>(v: T): T => v;
    const arr = save ? encodeArray : (a: Typed) => a;
    const pher = (m: PheromoneMap): StatePheromones => ({ home: arr(m.home.data), food: arr(m.food.data), alarm: arr(m.alarm.data) });
    const { world: w, underground: ug } = this;
    const colony: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(this.colony)) if (k !== 'nest' && k !== 'id') colony[k] = clone(v);
    return {
      format: SAVE_FORMAT,
      version: SAVE_VERSION,
      savedAt: save ? new Date().toISOString() : '',
      config: clone(this.config),
      tick: this.tick,
      rng: this.rng.getState(),
      nextIds: { ant: this.nextAntId, brood: this.nextBroodId, corpse: this.nextCorpseId, predator: this.nextPredatorId },
      world: {
        width: w.width,
        height: w.height,
        nest: { ...w.nest },
        obstacles: full ? arr(w.obstacles) : undefined,
        food: arr(w.food),
        depth: full ? arr(w.depth) : undefined,
        flooded: arr(w.flooded),
        plants: clone(w.plants),
        foodTotal: w.totalFood(),
      },
      underground: {
        width: ug.width,
        height: ug.height,
        cells: arr(ug.cells),
        chamberOf: arr(ug.chamberOf),
        plannedFor: arr(ug.plannedFor),
        digProgress: arr(ug.digProgress),
        chambers: clone(ug.chambers),
        version: ug.version,
        nextChamberId: ug.nextChamberIdValue(),
      },
      environment: { ...this.environment },
      colony,
      pheromones: pher(this.pheromones),
      rivals: this.rivals.map((r) => ({
        id: r.id,
        nest: { ...r.nest },
        pheromones: pher(r.pheromones),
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
      stats: history ? this.stats.exportState() : undefined,
      eventLog: history ? clone([...this.eventLog.all()]) : undefined,
    };
  }

  /**
   * Reconstruye una simulación a partir de una partida guardada (o de un
   * estado completo enviado por el worker). Seguir desde aquí da exactamente
   * la misma evolución que la partida original.
   */
  static fromSnapshot(data: unknown): Simulation {
    const snap = validateSnapshot(structuredClone(data));
    const sw = snap.world;
    const su = snap.underground;
    if (!sw.obstacles || !sw.depth) throw new Error('Partida incompleta: faltan las rejillas del mundo.');
    const world = new World(sw.width, sw.height, { ...sw.nest });
    const underground = new Underground(su.width, su.height);
    const sim = new Simulation(snap.config, { world, underground, spawnInitialAnts: false, restoring: true });
    sim.applyState(snap);
    for (const sys of sim.systems) sys.onRestore?.(sim);
    return sim;
  }

  /**
   * Escribe un estado en esta simulación, en su sitio (mismas rejillas y
   * objetos raíz). Lo usan `fromSnapshot` y el espejo de la interfaz, que
   * recibe así cada estado del worker sin recrear renderizadores.
   * Las partes opcionales ausentes (historial, rejillas fijas) se conservan.
   */
  applyState(snap: StateData): void {
    const { world, underground } = this;
    const sw = snap.world;
    if (sw.obstacles) decodeInto(sw.obstacles, world.obstacles);
    if (sw.depth) decodeInto(sw.depth, world.depth);
    decodeInto(sw.food, world.food);
    decodeInto(sw.flooded, world.flooded);
    world.plants.length = 0;
    world.plants.push(...sw.plants);
    world.recount(sw.foodTotal);

    const su = snap.underground;
    decodeInto(su.cells, underground.cells);
    decodeInto(su.chamberOf, underground.chamberOf);
    decodeInto(su.plannedFor, underground.plannedFor);
    decodeInto(su.digProgress, underground.digProgress);
    underground.restoreMeta(su.chambers, su.version, su.nextChamberId);

    const loadPher = (m: PheromoneMap, enc: StatePheromones) => {
      for (const k of ['home', 'food', 'alarm'] as const) {
        decodeInto(enc[k], m[k].data);
        m[k].refreshActive();
      }
    };
    this.tick = snap.tick;
    this.rng.setState(snap.rng);
    this.nextAntId = snap.nextIds.ant;
    this.nextBroodId = snap.nextIds.brood;
    this.nextCorpseId = snap.nextIds.corpse;
    this.nextPredatorId = snap.nextIds.predator;
    Object.assign(this.environment, snap.environment);
    Object.assign(this.colony, snap.colony);
    loadPher(this.pheromones, snap.pheromones);

    // Rivales: se reutilizan (con sus feromonas) si son las mismas colonias.
    const same = this.rivals.length === snap.rivals.length && this.rivals.every((r, i) => r.id === snap.rivals[i]!.id);
    if (!same) {
      const { width: w, height: h } = world;
      const c = this.config;
      this.rivals.length = 0;
      for (const r of snap.rivals) {
        this.rivals.push(
          createRivalColony(r.id, r.nest, {
            home: new PheromoneField(w, h, c.pheromones.home),
            food: new PheromoneField(w, h, c.pheromones.food),
            alarm: new PheromoneField(w, h, c.pheromones.alarm),
          }, r.food),
        );
      }
    }
    snap.rivals.forEach((r, i) => {
      const rival = this.rivals[i]!;
      loadPher(rival.pheromones, r.pheromones);
      Object.assign(rival, {
        ants: r.ants,
        food: r.food,
        consumed: r.consumed,
        foodDelivered: r.foodDelivered,
        births: r.births,
        deaths: r.deaths,
        spawnProgress: r.spawnProgress,
        threat: r.threat,
        extinctAtTick: r.extinctAtTick,
      });
    });
    this.ants = snap.ants;
    this.brood = snap.brood;
    this.corpses = snap.corpses ?? [];
    this.predators = snap.predators ?? [];
    this.nestStatus = snap.nestStatus ?? emptyNestStatus();
    if (snap.stats) this.stats.importState(snap.stats);
    if (snap.eventLog) this.eventLog.load(snap.eventLog, this.environment.weather === 'rain', world.floodedCells() > 0);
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
