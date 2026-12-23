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
  // Reina
  lay: '#c792ea',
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
