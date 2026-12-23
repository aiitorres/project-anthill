import type { Layer } from './Ant.ts';
import type { Caste } from './castes.ts';

/**
 * Cadáver de una hormiga (o de una larva). Se descompone con el tiempo. Los
 * que quedan dentro del hormiguero los retiran las obreras a la cámara de
 * residuos (necroforesis); los de la superficie lejos del nido se quedan
 * donde cayeron.
 */
export interface Corpse {
  readonly id: number;
  readonly of: Caste | 'larva';
  layer: Layer;
  x: number;
  y: number;
  /** Ticks desde la muerte. */
  age: number;
  /** Id de la hormiga que lo transporta, o null. */
  carriedBy: number | null;
  /** true si ya está depositado en una cámara de residuos. */
  inWaste: boolean;
}

export function createCorpse(id: number, of: Caste | 'larva', layer: Layer, x: number, y: number): Corpse {
  return { id, of, layer, x, y, age: 0, carriedBy: null, inWaste: false };
}

/**
 * ¿Hay que retirarlo? Sí si está dentro del hormiguero (fuera de la cámara
 * de residuos) o en la superficie junto al nido. Los que están lejos se dejan.
 */
export function needsRemoval(c: Corpse, nest: { x: number; y: number; radius: number }): boolean {
  if (c.inWaste || c.carriedBy !== null) return false;
  if (c.layer === 'underground') return true;
  return (c.x - nest.x) ** 2 + (c.y - nest.y) ** 2 <= (nest.radius * 2) ** 2;
}
