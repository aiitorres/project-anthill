import type { Ant } from './Ant.ts';
import type { Colony } from './Colony.ts';
import type { World } from '../ecosystem/World.ts';

/**
 * Reglas de alimentación. `mealSize` = unidades que llevan el hambre de 1 a 0.
 * Cada función devuelve las unidades consumidas.
 */
function needed(ant: Ant, mealSize: number): number {
  return ant.hunger * mealSize;
}

function applyMeal(ant: Ant, eaten: number, mealSize: number): number {
  ant.hunger = Math.max(0, ant.hunger - eaten / mealSize);
  return eaten;
}

export function eatFromColony(ant: Ant, colony: Colony, mealSize: number): number {
  return applyMeal(ant, colony.withdraw(needed(ant, mealSize)), mealSize);
}

export function eatFromCarried(ant: Ant, mealSize: number): number {
  const eaten = Math.min(ant.carrying, needed(ant, mealSize));
  ant.carrying -= eaten;
  return applyMeal(ant, eaten, mealSize);
}

export function eatFromWorld(ant: Ant, world: World, mealSize: number): number {
  return applyMeal(ant, world.takeFood(ant.x, ant.y, needed(ant, mealSize)), mealSize);
}
