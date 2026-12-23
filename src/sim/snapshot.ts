import type { Ant, DeathCause } from '../entities/Ant.ts';
import type { Brood } from '../entities/Brood.ts';
import type { Corpse } from '../entities/Corpse.ts';
import type { Predator } from '../entities/Predator.ts';
import type { Environment } from '../ecosystem/climate.ts';
import type { Chamber } from '../ecosystem/Underground.ts';
import type { Nest, Plant } from '../ecosystem/World.ts';
import type { EventLogEntry } from '../stats/EventLog.ts';
import type { StatSample } from '../stats/StatsRecorder.ts';
import type { SimConfig } from './config.ts';
import type { NestStatus } from './SimState.ts';

/**
 * Partida guardada (Fase 6): todo el estado de la simulación como datos
 * planos JSON. Las rejillas van como bytes en base64 (exactas: un Float32
 * vuelve idéntico). Cargarla y seguir da exactamente la misma partida que no
 * haberla guardado (prueba de ida y vuelta en `tests/persistence.test.ts`).
 *
 * Lo que NO se guarda porque se reconstruye solo: el índice espacial (cada
 * tick), las cachés de navegación del hormiguero (por versión), los oyentes de
 * eventos de la UI.
 */
export const SAVE_FORMAT = 'anthill-save';
export const SAVE_VERSION = 1;

/** Bytes de una rejilla tipada, en base64, con su tipo. */
export interface EncodedArray {
  type: 'u8' | 'i16' | 'i32' | 'f32';
  length: number;
  b64: string;
}

export type EncodedPheromones = Record<'home' | 'food' | 'alarm', EncodedArray>;

export type Typed = Uint8Array | Int16Array | Int32Array | Float32Array;

/** Una rejilla: codificada (partida guardada) o tipada tal cual (estado del worker). */
export type ArrayData = EncodedArray | Typed;
export type StatePheromones = Record<'home' | 'food' | 'alarm', ArrayData>;

/**
 * Estado aplicable a una simulación (`Simulation.applyState`): una partida
 * guardada, o el estado que envía el worker a la interfaz (rejillas tipadas,
 * y sin historial ni rejillas fijas cuando no cambiaron).
 */
export type StateData = Omit<Snapshot, 'world' | 'underground' | 'pheromones' | 'rivals' | 'stats' | 'eventLog'> & {
  world: Omit<Snapshot['world'], 'obstacles' | 'food' | 'depth' | 'flooded'> & {
    obstacles?: ArrayData;
    food: ArrayData;
    depth?: ArrayData;
    flooded: ArrayData;
  };
  underground: Omit<Snapshot['underground'], 'cells' | 'chamberOf' | 'plannedFor' | 'digProgress'> & {
    cells: ArrayData;
    chamberOf: ArrayData;
    plannedFor: ArrayData;
    digProgress: ArrayData;
  };
  pheromones: StatePheromones;
  rivals: (Omit<Snapshot['rivals'][number], 'pheromones'> & { pheromones: StatePheromones })[];
  stats?: Snapshot['stats'];
  eventLog?: Snapshot['eventLog'];
};

export interface Snapshot {
  format: typeof SAVE_FORMAT;
  version: number;
  /** Fecha de guardado (ISO), solo informativa. */
  savedAt: string;
  config: SimConfig;
  tick: number;
  rng: number;
  nextIds: { ant: number; brood: number; corpse: number; predator: number };
  world: {
    width: number;
    height: number;
    nest: Nest;
    obstacles: EncodedArray;
    food: EncodedArray;
    depth: EncodedArray;
    flooded: EncodedArray;
    plants: Plant[];
    /** Total de alimento en caché (exacto, con su redondeo acumulado). */
    foodTotal: number;
  };
  underground: {
    width: number;
    height: number;
    cells: EncodedArray;
    chamberOf: EncodedArray;
    plannedFor: EncodedArray;
    digProgress: EncodedArray;
    chambers: Chamber[];
    version: number;
    nextChamberId: number;
  };
  environment: Environment;
  /** Campos de datos de `Colony` (sin métodos). */
  colony: Record<string, unknown>;
  pheromones: EncodedPheromones;
  rivals: {
    id: number;
    nest: Nest;
    pheromones: EncodedPheromones;
    ants: Ant[];
    food: number;
    consumed: number;
    foodDelivered: number;
    births: number;
    deaths: Record<DeathCause, number>;
    spawnProgress: number;
    threat: number;
    extinctAtTick: number | null;
  }[];
  ants: Ant[];
  brood: Brood[];
  corpses: Corpse[];
  predators: Predator[];
  nestStatus: NestStatus;
  stats: { samples: StatSample[]; interval: number };
  eventLog: EventLogEntry[];
}

// ── Rejillas ↔ base64 ───────────────────────────────────────────

function typeOf(a: Typed): EncodedArray['type'] {
  if (a instanceof Uint8Array) return 'u8';
  if (a instanceof Int16Array) return 'i16';
  if (a instanceof Int32Array) return 'i32';
  return 'f32';
}

export function encodeArray(a: Typed): EncodedArray {
  const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  return { type: typeOf(a), length: a.length, b64: bytesToBase64(bytes) };
}

/** Copia los datos (codificados o tipados) en `target`, que debe tener el mismo tipo y longitud. */
export function decodeInto(enc: ArrayData, target: Typed): void {
  if (ArrayBuffer.isView(enc)) {
    if (enc.constructor !== target.constructor || enc.length !== target.length) {
      throw new Error(`Estado dañado: rejilla de ${enc.length} no encaja con ${target.length}`);
    }
    target.set(enc as never);
    return;
  }
  if (enc.type !== typeOf(target) || enc.length !== target.length) {
    throw new Error(`Partida dañada: rejilla ${enc.type}[${enc.length}] no encaja con ${typeOf(target)}[${target.length}]`);
  }
  const bytes = base64ToBytes(enc.b64);
  new Uint8Array(target.buffer, target.byteOffset, target.byteLength).set(bytes);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ── Validación ──────────────────────────────────────────────────

/** Comprueba que un objeto parece una partida guardada compatible; lanza un error legible si no. */
export function validateSnapshot(data: unknown): Snapshot {
  if (!data || typeof data !== 'object') throw new Error('El archivo no es una partida de Anthill.');
  const s = data as Partial<Snapshot>;
  if (s.format !== SAVE_FORMAT) throw new Error('El archivo no es una partida de Anthill.');
  if (typeof s.version !== 'number' || s.version > SAVE_VERSION) {
    throw new Error(`Versión de partida no compatible (${String(s.version)}; se admite hasta la ${SAVE_VERSION}).`);
  }
  for (const k of ['config', 'world', 'underground', 'environment', 'colony', 'ants', 'brood'] as const) {
    if (s[k] === undefined) throw new Error(`Partida incompleta: falta «${k}».`);
  }
  return s as Snapshot;
}

// ── Texto ↔ JSON comprimido ─────────────────────────────────────

/** JSON → gzip (CompressionStream: navegador y Node). */
export async function gzipText(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** gzip → texto. Acepta también texto JSON sin comprimir (empieza por `{`). */
export async function gunzipText(bytes: Uint8Array): Promise<string> {
  if (bytes[0] === 0x7b) return new TextDecoder().decode(bytes);
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}
