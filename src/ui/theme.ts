/** Paleta única de la UI (canvas + DOM), en tonos de tierra, hoja y agua. Los colores CSS se espejan en styles.css. */
export const COLORS = {
  ground: [46, 37, 26] as const,
  groundVariance: 7,
  rock: [88, 76, 61] as const,
  rockEdge: [112, 98, 79] as const,
  food: [143, 191, 106] as const,
  pheroHome: [111, 168, 184] as const,
  pheroFood: [224, 168, 74] as const,
  nest: '#c9a46b',
  selection: '#ffffff',
  /** Ecosistema (Fase 4). */
  pond: [36, 70, 76] as const,
  pondEdge: [56, 98, 100] as const,
  flood: [50, 90, 92] as const,
  plant: '#7fae5a',
  plantWinter: '#8a7a5a',
  night: [10, 10, 18] as const,
  rain: 'rgba(170,195,200,0.35)',
  /** Amenazas (Fase 5). */
  rival: '#e06c75',
  rivalSoldier: '#ff4d5e',
  rivalTerritory: [224, 108, 117] as const,
  alarm: [236, 72, 153] as const,
  predator: '#b5523b',
  predatorLegs: '#e08a5f',
  spark: '#ffe08a',
};

/** Color por estado de comportamiento (canvas y barras de actividad). */
export const STATE_COLORS: Record<string, string> = {
  explore: '#d8cfbf',
  collect: '#a8cf8a',
  return: '#e0a84a',
  goHomeToEat: '#e07a5f',
  rest: '#9a8c74',
  // Exploradora
  scout: '#6fa8b8',
  report: '#a9d3d6',
  // Nodriza
  tend: '#86b46a',
  feed: '#cfe3a6',
  // Obrera: hormiguero
  store: '#f0c36a',
  idle: '#9a8f7c',
  shelter: '#87a9a8',
  dig: '#c08a5a',
  haulSoil: '#a0704a',
  undertake: '#a89c86',
  haulCorpse: '#bfb39c',
  // Nodriza
  fetch: '#b2cf8e',
  moveEgg: '#e7f5d0',
  // Reina
  lay: '#c792ea',
  // Amenazas (Fase 5)
  flee: '#ff8fa3',
  guard: '#e5c07b',
  respond: '#f0a35e',
  attack: '#ff5555',
  home: '#9c6b6b',
};

/** Vista subterránea. */
export const UNDERGROUND_COLORS = {
  sky: '#14110c',
  soilTop: [58, 44, 32] as const,
  soilBottom: [34, 26, 20] as const,
  rock: [86, 77, 66] as const,
  tunnel: [20, 17, 15] as const,
  planned: 'rgba(224,168,74,0.35)',
  entrance: '#c9a46b',
  corpse: '#776e62',
};

export const CHAMBER_COLORS: Record<string, readonly [number, number, number]> = {
  royal: [88, 50, 46],
  brood: [40, 58, 40],
  storage: [70, 54, 22],
  rest: [36, 46, 50],
  waste: [66, 64, 46],
};

export const BROOD_COLORS: Record<string, string> = {
  egg: '#f4f1e8',
  larva: '#e9d29a',
  pupa: '#b88a52',
};

export const CASTE_COLORS: Record<string, string> = {
  queen: '#c792ea',
  worker: '#d8cfbf',
  scout: '#6fa8b8',
  soldier: '#e06c75',
  nurse: '#a8cf8a',
};

export function stateColor(state: string): string {
  return STATE_COLORS[state] ?? '#ffffff';
}
