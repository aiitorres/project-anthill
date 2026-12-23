import { clamp } from '../core/math.ts';
import type { Rng } from '../core/rng.ts';
import type { SimConfig } from '../sim/config.ts';

/**
 * Clima: reloj ambiental, estaciones, temperatura, tiempo atmosférico y sus
 * efectos fisiológicos. Funciones puras (más el RNG para el tiempo) para
 * poder probarlas aisladas; `EnvironmentSystem` las aplica cada tick.
 */

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export const SEASONS: readonly Season[] = ['spring', 'summer', 'autumn', 'winter'];
export const SEASON_LABELS: Record<Season, string> = {
  spring: 'Primavera',
  summer: 'Verano',
  autumn: 'Otoño',
  winter: 'Invierno',
};

export type Weather = 'clear' | 'cloudy' | 'rain';
export const WEATHER_LABELS: Record<Weather, string> = {
  clear: 'Despejado',
  cloudy: 'Nublado',
  rain: 'Lluvia',
};

/** Estado ambiental (datos planos, serializable). */
export interface Environment {
  /** Fracción del día (0 = medianoche, 0.5 = mediodía). */
  dayFraction: number;
  /** Fracción del año (0 = inicio de la primavera). */
  yearFraction: number;
  season: Season;
  /** Día dentro de la estación (1..daysPerSeason). */
  seasonDay: number;
  /** Luz 0 (noche) .. 1 (mediodía despejado). */
  light: number;
  weather: Weather;
  /** Intensidad de la lluvia 0..1 (0 si no llueve). */
  rain: number;
  /** Ticks que quedan del episodio de tiempo actual. */
  weatherTicksLeft: number;
  /** Temperatura del aire en superficie (°C). */
  airTemp: number;
  /** Temperatura del suelo / del hormiguero (°C): amortiguada y con retraso. */
  soilTemp: number;
  /** Humedad del suelo 0..1: sube con la lluvia, baja con el sol y el calor. */
  moisture: number;
  /** Nivel de los charcos 0..1: inunda las zonas bajas más hondas primero. */
  puddleLevel: number;
  /** Multiplicador de la evaporación de feromonas (calor y lluvia). */
  evaporationMultiplier: number;
}

/** Día (1..daysPerSeason) dentro de la estación. */
export function seasonDayOf(yearFraction: number, cfg: SimConfig): number {
  const inSeason = yearFraction * 4 - Math.floor(yearFraction * 4);
  return Math.min(cfg.daysPerSeason, Math.floor(inSeason * cfg.daysPerSeason) + 1);
}

/** Fracción del año → estación. */
export function seasonOf(yearFraction: number): Season {
  return SEASONS[Math.min(3, Math.floor(yearFraction * 4))]!;
}

/**
 * Luz natural: 0 entre las 18:00 y las 6:00; sube y baja con un seno de día.
 * Las nubes y la lluvia la atenúan.
 */
export function daylight(dayFraction: number, weather: Weather): number {
  const sun = Math.max(0, Math.sin(((dayFraction - 0.25) / 0.5) * Math.PI));
  const atten = weather === 'clear' ? 1 : weather === 'cloudy' ? 0.7 : 0.45;
  return sun * atten;
}

/**
 * Temperatura media de la estación (sin ciclo diario): máxima a mitad del
 * verano (yearFraction 0.375) y mínima a mitad del invierno (0.875).
 */
export function seasonalTemp(yearFraction: number, cfg: SimConfig): number {
  return cfg.tempMean + cfg.tempSeasonAmp * Math.sin(2 * Math.PI * (yearFraction - 0.125));
}

/** Temperatura del aire: estacional + ciclo diario (máx. ~15:00) + efecto del tiempo. */
export function airTemperature(yearFraction: number, dayFraction: number, weather: Weather, cfg: SimConfig): number {
  const daily = cfg.tempDailyAmp * Math.sin(2 * Math.PI * (dayFraction - 0.375));
  const weatherOffset = weather === 'clear' ? 0 : weather === 'cloudy' ? -1.5 : -4;
  return seasonalTemp(yearFraction, cfg) + daily + weatherOffset;
}

/** Temperatura de equilibrio del suelo: la estacional, sin ciclo diario (aislamiento), con mínimo. */
export function soilTarget(yearFraction: number, cfg: SimConfig): number {
  return Math.max(cfg.soilTempMin, seasonalTemp(yearFraction, cfg));
}

/**
 * Factor metabólico (hambre, gasto de energía, desarrollo de la cría):
 * 1 a 20 °C, más bajo con frío (mínimo 0.25), un poco más alto con calor.
 */
export function metabolicFactor(temp: number): number {
  return clamp(0.25 + (0.75 * (temp - 5)) / 15, 0.25, 1.3);
}

/** Factor de velocidad al caminar: las hormigas se aletargan con el frío. */
export function speedFactor(temp: number): number {
  return clamp(0.3 + (0.7 * (temp - 2)) / 18, 0.3, 1.1);
}

/** Factor de puesta de la reina: no pone por debajo de 10 °C en el nido. */
export function layingFactor(soilTemp: number): number {
  return clamp((soilTemp - 10) / 8, 0, 1);
}

/** Multiplicador de evaporación de feromonas: el calor la acelera y la lluvia las lava. */
export function evaporationFactor(airTemp: number, rain: number, cfg: SimConfig): number {
  const heat = clamp(1 + (airTemp - 20) * 0.05, 0.5, 2.5);
  return heat + rain * cfg.rainWash;
}

/** Probabilidad de lluvia al cambiar el tiempo, según la estación. */
export function rainChance(season: Season, cfg: SimConfig): number {
  return cfg.rainChance[SEASONS.indexOf(season)] ?? 0.2;
}

/** Elige el siguiente episodio de tiempo (duración e intensidad incluidas). */
export function nextWeather(
  season: Season,
  cfg: SimConfig,
  rng: Rng,
): { weather: Weather; rain: number; ticks: number } {
  const roll = rng.next();
  const pRain = rainChance(season, cfg);
  const weather: Weather = roll < pRain ? 'rain' : roll < pRain + 0.3 ? 'cloudy' : 'clear';
  const rain = weather === 'rain' ? rng.range(0.3, 1) : 0;
  const ticks = Math.round(rng.range(cfg.weatherMinTicks, cfg.weatherMaxTicks));
  return { weather, rain, ticks };
}

/** Condiciones para forrajear: ni lluvia apreciable ni frío por debajo del límite. */
export function canForage(env: Environment, cfg: SimConfig): boolean {
  return env.rain < cfg.rainForageLimit && env.airTemp >= cfg.coldForageLimit;
}

/** Las exploradoras, además, solo salen con luz (se orientan por la vista). */
export function canScout(env: Environment, cfg: SimConfig): boolean {
  return canForage(env, cfg) && env.light >= cfg.scoutMinLight;
}

/** Condiciones peligrosas en superficie: lluvia intensa o helada. */
export function isExposed(env: Environment, cfg: SimConfig): boolean {
  return env.rain >= cfg.stormRain || env.airTemp <= cfg.freezeTemp;
}

/** Ticks que dura un año. */
export function ticksPerYear(cfg: SimConfig): number {
  return cfg.ticksPerDay * cfg.daysPerSeason * 4;
}

/** Fracción del año en un tick (la partida empieza en `startYearFraction`). */
export function yearFractionAt(tick: number, cfg: SimConfig): number {
  const f = cfg.startYearFraction + tick / ticksPerYear(cfg);
  return f - Math.floor(f);
}

/**
 * Producción de las plantas por estación (relativa): brotan en primavera,
 * máximo en verano, semillas en otoño, casi nada en invierno.
 */
export const SEASON_GROWTH: Record<Season, number> = { spring: 1, summer: 1.3, autumn: 0.8, winter: 0.05 };

/** Factor de agua para las plantas: la sequía reduce la producción (salvo junto al agua). */
export function waterFactor(moisture: number, nearWater: boolean): number {
  return nearWater ? 1.2 : clamp(0.2 + moisture * 1.2, 0.2, 1);
}

/** Estado inicial: medianoche del día en que empieza la partida, despejado. */
export function initialEnvironment(cfg: SimConfig): Environment {
  const yf = yearFractionAt(0, cfg);
  const season = seasonOf(yf);
  const air = airTemperature(yf, 0, 'clear', cfg);
  return {
    dayFraction: 0,
    yearFraction: yf,
    season,
    seasonDay: seasonDayOf(yf, cfg),
    light: 0,
    weather: 'clear',
    rain: 0,
    weatherTicksLeft: cfg.weatherMinTicks,
    airTemp: air,
    soilTemp: soilTarget(yf, cfg),
    moisture: 0.5,
    puddleLevel: 0,
    evaporationMultiplier: evaporationFactor(air, 0, cfg),
  };
}
