import { clamp } from '../core/math.ts';
import type { Rng } from '../core/rng.ts';
import type { SimConfig } from '../sim/config.ts';
import type { Caste } from './castes.ts';

/**
 * Reglas de reproducción y de asignación de casta. Son funciones puras sobre
 * números (sin acceso al estado global) para poder probarlas aisladas.
 */

/**
 * Ritmo de puesta de la reina en huevos/día. Es proporcional a las reservas
 * por adulto y se satura en `queenMaxEggsPerDay` cuando cada adulto tiene
 * `queenReservePerAnt` unidades guardadas. Sin reservas, no hay puesta.
 */
export function eggsPerDay(foodStored: number, adults: number, cfg: SimConfig): number {
  if (foodStored < cfg.eggCost) return 0;
  const perAnt = foodStored / Math.max(1, adults);
  return cfg.queenMaxEggsPerDay * clamp(perAnt / cfg.queenReservePerAnt, 0, 1);
}

/** Recuento de la colonia que alimenta la asignación de casta. */
export interface Census {
  adults: number;
  nurses: number;
  scouts: number;
  /** Fase 5. Opcionales para no romper llamadas antiguas (0 por defecto). */
  soldiers?: number;
  /** Amenaza percibida por la colonia (0..threatMax). */
  threat?: number;
  larvae: number;
  queenAlive: boolean;
  foodStored: number;
}

export interface CasteDemand {
  /** Nodrizas que faltan (≥ 0). */
  nurse: number;
  /** Exploradoras que faltan (≥ 0). */
  scout: number;
  /** Soldados que faltan (≥ 0). */
  soldier: number;
}

/**
 * Demanda de cada tarea como déficit respecto a un objetivo:
 * - Nodrizas: una por cada `nurseBroodRatio` larvas, y al menos una si hay reina.
 * - Exploradoras: `scoutFraction` de los adultos; el doble si las reservas
 *   por adulto son bajas (hace falta encontrar comida nueva).
 * - Soldados: `soldierFraction` de los adultos, más `soldierThreatFraction`
 *   por cada unidad de amenaza percibida (hasta 1): una colonia atacada
 *   cría más soldados.
 */
export function casteDemand(c: Census, cfg: SimConfig): CasteDemand {
  const wantedNurses = Math.max(c.queenAlive ? 1 : 0, c.larvae / cfg.nurseBroodRatio);
  const lowFood = c.foodStored / Math.max(1, c.adults) < cfg.queenReservePerAnt * 0.25;
  const wantedScouts = c.adults * cfg.scoutFraction * (lowFood ? 2 : 1);
  const threat = Math.min(1, c.threat ?? 0);
  const wantedSoldiers = c.adults * (cfg.soldierFraction + cfg.soldierThreatFraction * threat);
  return {
    nurse: Math.max(0, wantedNurses - c.nurses),
    scout: Math.max(0, wantedScouts - c.scouts),
    soldier: Math.max(0, wantedSoldiers - (c.soldiers ?? 0)),
  };
}

/** Modelo de umbral de respuesta: P = s² / (s² + θ²). */
export function responseProbability(stimulus: number, threshold: number): number {
  if (stimulus <= 0) return 0;
  const s2 = stimulus * stimulus;
  return s2 / (s2 + threshold * threshold);
}

/**
 * Decide la casta de una adulta al eclosionar. Las tareas con más déficit
 * tienen más probabilidad; si ninguna "responde", será obrera (forrajeo).
 * Consume siempre tres números del RNG para mantener el determinismo estable.
 */
export function allocateCaste(c: Census, cfg: SimConfig, rng: Rng): Caste {
  const d = casteDemand(c, cfg);
  const rollNurse = rng.next();
  const rollScout = rng.next();
  const rollSoldier = rng.next();
  if (rollNurse < responseProbability(d.nurse, cfg.casteThreshold)) return 'nurse';
  if (rollSoldier < responseProbability(d.soldier, cfg.casteThreshold)) return 'soldier';
  if (rollScout < responseProbability(d.scout, cfg.casteThreshold)) return 'scout';
  return 'worker';
}
