import type { Nest } from '../ecosystem/World.ts';
import type { DeathCause } from './Ant.ts';
import type { BroodStage } from './Brood.ts';

export type CareRecipient = 'brood' | 'queen';

/**
 * Estado agregado de una colonia: reservas, reproducción y contadores
 * demográficos.
 *
 * Contabilidad del alimento (la prueba de conservación de masa depende de ella):
 *   - `store` / `putBack`: entra a las reservas (`store` respeta la capacidad
 *     de los almacenes; `putBack` no, porque devuelve lo que ya estaba dentro).
 *   - `take`: sale de las reservas hacia la carga de una hormiga (no se consume).
 *   - `withdraw`, `recordFieldMeal`, `recordCare`, `spendOnEgg`: se consume.
 */
export class Colony {
  readonly id: number;
  readonly nest: Nest;
  foodStored: number;
  /** Capacidad de los almacenes completos (la actualiza NestSystem). */
  storageCapacity = Infinity;
  foodDelivered = 0;
  /** Consumido por adultos directamente de las reservas del nido. */
  foodConsumed = 0;
  /** Consumido fuera del nido (de la propia carga o de la fuente). */
  fieldConsumed = 0;
  /** Alimento que las nodrizas dieron a la cría y a la reina. */
  careFed: Record<CareRecipient, number> = { brood: 0, queen: 0 };
  /** Alimento invertido en la puesta de huevos. */
  eggInvestment = 0;

  births = 0;
  deaths: Record<DeathCause, number> = { starvation: 0, old_age: 0, exposure: 0, predation: 0, combat: 0 };
  /**
   * Amenaza percibida (0..threatMax): sube con el daño que reciben sus
   * hormigas y decae con el tiempo. Sube la demanda de soldados.
   */
  threat = 0;
  /** Depredadores y hormigas rivales abatidos por la colonia. */
  predatorsKilled = 0;
  enemiesKilled = 0;
  broodDeaths: Record<BroodStage, number> = { egg: 0, larva: 0, pupa: 0 };

  /** Id de la reina viva, o null si no hay reina. */
  queenId: number | null = null;
  /** Huevos puestos en toda la partida. */
  eggsLaid = 0;
  /** Progreso fraccionario hacia el siguiente huevo (acumulador de puesta). */
  layProgress = 0;
  /** Tick en el que murió la reina, o null si sigue viva (o nunca la hubo). */
  queenDiedAtTick: number | null = null;
  /** Tick en el que la colonia se extinguió (sin adultos ni cría), o null. */
  extinctAtTick: number | null = null;

  /** Celdas excavadas por las obreras (cargas de tierra sacadas al exterior). */
  soilExcavated = 0;
  /** Cadáveres llevados a la cámara de residuos. */
  corpsesRemoved = 0;

  constructor(id: number, nest: Nest, initialFood: number) {
    this.id = id;
    this.nest = nest;
    this.foodStored = initialFood;
  }

  /** Espacio libre en los almacenes. */
  storageFree(): number {
    return Math.max(0, this.storageCapacity - this.foodStored);
  }

  /** Guarda hasta `amount` según el espacio libre. Devuelve lo guardado. */
  store(amount: number): number {
    const accepted = Math.max(0, Math.min(amount, this.storageFree()));
    this.foodStored += accepted;
    this.foodDelivered += accepted;
    return accepted;
  }

  /** Retira hasta `amount` de las reservas para comerlo. Devuelve lo retirado. */
  withdraw(amount: number): number {
    const taken = Math.min(amount, this.foodStored);
    this.foodStored -= taken;
    this.foodConsumed += taken;
    return taken;
  }

  /** Saca hasta `amount` de las reservas para transportarlo (no se consume). */
  take(amount: number): number {
    const taken = Math.max(0, Math.min(amount, this.foodStored));
    this.foodStored -= taken;
    return taken;
  }

  /** Devuelve a las reservas alimento que no llegó a consumirse. */
  putBack(amount: number): void {
    if (amount > 0) this.foodStored += amount;
  }

  recordFieldMeal(amount: number): void {
    this.fieldConsumed += amount;
  }

  /** Alimento entregado por una nodriza (ya estaba fuera de las reservas). */
  recordCare(amount: number, to: CareRecipient): void {
    this.careFed[to] += amount;
  }

  /** Gasta `cost` de las reservas en un huevo. false si no alcanza. */
  spendOnEgg(cost: number): boolean {
    if (this.foodStored < cost) return false;
    this.foodStored -= cost;
    this.eggInvestment += cost;
    this.eggsLaid++;
    return true;
  }

  foodConsumedTotal(): number {
    return this.foodConsumed + this.fieldConsumed + this.careFed.brood + this.careFed.queen + this.eggInvestment;
  }

  totalDeaths(): number {
    let s = 0;
    for (const k in this.deaths) s += this.deaths[k as DeathCause];
    return s;
  }

  totalBroodDeaths(): number {
    return this.broodDeaths.egg + this.broodDeaths.larva + this.broodDeaths.pupa;
  }
}
