import type { ConfigOverrides } from '../sim/config.ts';
import type { StateData } from '../sim/snapshot.ts';

/**
 * Mensajes entre la interfaz y el Web Worker de la simulación (Fase 7).
 *
 * `gen` (generación) numera cada partida nueva o cargada: la interfaz
 * descarta los estados de una generación anterior que lleguen tarde.
 */
export type ToWorker =
  /** Partida nueva (la interfaz crea a la vez la misma partida: es determinista). */
  | { type: 'new'; gen: number; overrides: ConfigOverrides }
  /** Partida guardada (gzip o JSON). */
  | { type: 'load'; gen: number; bytes: Uint8Array }
  | { type: 'control'; paused: boolean; speed: number }
  /** Pide la partida guardada (comprimida). */
  | { type: 'save'; id: number };

export type FromWorker =
  | { type: 'frame'; gen: number; state: StateData; tps: number }
  | { type: 'saved'; id: number; bytes: Uint8Array }
  | { type: 'error'; id?: number; message: string };
