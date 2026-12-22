import type { Nest } from '../ecosystem/World.ts';
import type { DeathCause } from './Ant.ts';

/** Estado agregado de una colonia: reservas y contadores demográficos. */
export class Colony {
  readonly id: number;
  readonly nest: Nest;
  foodStored: number;
  foodDelivered = 0;
  /** Consumido de las reservas del nido. */
  foodConsumed = 0;
  /** Consumido fuera del nido (de la propia carga o de la fuente). */
  fieldConsumed = 0;
  births = 0;
  deaths: Record<DeathCause, number> = { starvation: 0, old_age: 0 };

  constructor(id: number, nest: Nest, initialFood: number) {
    this.id = id;
    this.nest = nest;
    this.foodStored = initialFood;
  }

  store(amount: number): void {
    this.foodStored += amount;
    this.foodDelivered += amount;
  }

  /** Retira hasta `amount` de las reservas. Devuelve lo retirado. */
  withdraw(amount: number): number {
    const taken = Math.min(amount, this.foodStored);
    this.foodStored -= taken;
    this.foodConsumed += taken;
    return taken;
  }

  recordFieldMeal(amount: number): void {
    this.fieldConsumed += amount;
  }

  foodConsumedTotal(): number {
    return this.foodConsumed + this.fieldConsumed;
  }

  totalDeaths(): number {
    let s = 0;
    for (const k in this.deaths) s += this.deaths[k as DeathCause];
    return s;
  }
}
