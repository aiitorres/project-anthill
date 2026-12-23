export interface StatSample {
  tick: number;
  population: number;
  castes: Record<string, number>;
  activity: Record<string, number>;
  foodStored: number;
  worldFood: number;
  foodDelivered: number;
  births: number;
  deaths: number;
  carrying: number;
  /** Cría total y por etapa. */
  brood: number;
  eggs: number;
  larvae: number;
  pupae: number;
  eggsLaid: number;
  broodDeaths: number;
  /** 1 si hay reina viva, 0 si no. */
  queenAlive: number;
  /** Hormiguero (Fase 3). */
  storageCapacity: number;
  chambers: number;
  /** Celdas excavadas por las obreras. */
  dugCells: number;
  corpses: number;
  /** Adultas bajo tierra. */
  underground: number;
  /** Clima (Fase 4): temperaturas (°C), lluvia (0..1), luz (0..1) y celdas encharcadas. */
  airTemp: number;
  soilTemp: number;
  rain: number;
  light: number;
  flooded: number;
  /** Amenazas (Fase 5). */
  predators: number;
  threat: number;
  soldiers: number;
  /** Población y reservas de las colonias rivales (sumadas). */
  rivalPopulation: number;
  rivalFood: number;
  /** Muertes propias acumuladas por depredación y combate. */
  violentDeaths: number;
}

export type NumericStatKey = {
  [K in keyof StatSample]: StatSample[K] extends number ? K : never;
}[keyof StatSample];

/**
 * Historial de muestras con memoria acotada. Cuando se llena, descarta una
 * de cada dos muestras y duplica el intervalo: conserva TODA la historia con
 * resolución decreciente (útil para partidas de muchos días).
 */
export class StatsRecorder {
  private samples: StatSample[] = [];
  private interval: number;
  private readonly maxSamples: number;

  constructor(maxSamples: number, interval: number) {
    if (maxSamples < 2) throw new Error('maxSamples debe ser >= 2');
    this.maxSamples = maxSamples;
    this.interval = Math.max(1, interval);
  }

  shouldSample(tick: number): boolean {
    return tick % this.interval === 0;
  }

  record(sample: StatSample): void {
    this.samples.push(sample);
    if (this.samples.length > this.maxSamples) {
      this.samples = this.samples.filter((_, i) => i % 2 === 0);
      this.interval *= 2;
    }
  }

  /** Para guardar la partida. */
  exportState(): { samples: StatSample[]; interval: number } {
    return { samples: this.samples.map((s) => ({ ...s, castes: { ...s.castes }, activity: { ...s.activity } })), interval: this.interval };
  }

  /** Al cargar una partida. */
  importState(state: { samples: readonly StatSample[]; interval: number }): void {
    this.samples = state.samples.slice(-this.maxSamples);
    this.interval = Math.max(1, state.interval);
  }

  all(): readonly StatSample[] {
    return this.samples;
  }

  latest(): StatSample | undefined {
    return this.samples[this.samples.length - 1];
  }

  series(key: NumericStatKey): number[] {
    return this.samples.map((s) => s[key]);
  }

  currentInterval(): number {
    return this.interval;
  }
}
