/** Paleta única de la UI (canvas + DOM). Los colores CSS se espejan en styles.css. */
export const COLORS = {
  ground: [22, 26, 31] as const,
  groundVariance: 7,
  rock: [52, 58, 68] as const,
  rockEdge: [70, 77, 89] as const,
  food: [124, 207, 138] as const,
  pheroHome: [90, 169, 230] as const,
  pheroFood: [224, 168, 74] as const,
  nest: '#c9a46b',
  selection: '#ffffff',
  /** Ecosistema (Fase 4). */
  pond: [34, 70, 108] as const,
  pondEdge: [52, 96, 138] as const,
  flood: [46, 92, 132] as const,
  plant: '#6fbf73',
  plantWinter: '#8a7a5a',
  night: [6, 10, 26] as const,
  rain: 'rgba(160,190,220,0.35)',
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
  collect: '#9be3a9',
  return: '#e0a84a',
  goHomeToEat: '#e07a5f',
  rest: '#7d8796',
  // Exploradora
  scout: '#5aa9e6',
  report: '#9fdcff',
  // Nodriza
  tend: '#6fbf8e',
  feed: '#c3f0b0',
  // Obrera: hormiguero
  store: '#f0c36a',
  idle: '#8a93a3',
  shelter: '#7fa7c9',
  dig: '#c08a5a',
  haulSoil: '#a0704a',
  undertake: '#9aa5b5',
  haulCorpse: '#b7c0cc',
  // Nodriza
  fetch: '#a3d9a0',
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
  sky: '#0b0e12',
  soilTop: [58, 44, 32] as const,
  soilBottom: [34, 26, 20] as const,
  rock: [74, 74, 80] as const,
  tunnel: [20, 17, 15] as const,
  planned: 'rgba(224,168,74,0.35)',
  entrance: '#c9a46b',
  corpse: '#6b6f78',
};

export const CHAMBER_COLORS: Record<string, readonly [number, number, number]> = {
  royal: [64, 40, 78],
  brood: [40, 58, 40],
  storage: [70, 54, 22],
  rest: [28, 40, 60],
  waste: [62, 72, 60],
};

export const BROOD_COLORS: Record<string, string> = {
  egg: '#f4f1e8',
  larva: '#e9d29a',
  pupa: '#b88a52',
};

export const CASTE_COLORS: Record<string, string> = {
  queen: '#c792ea',
  worker: '#d8cfbf',
  scout: '#5aa9e6',
  soldier: '#e06c75',
  nurse: '#9be3a9',
};

export function stateColor(state: string): string {
  return STATE_COLORS[state] ?? '#ffffff';
}
