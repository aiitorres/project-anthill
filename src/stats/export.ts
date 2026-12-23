import type { StatSample } from './StatsRecorder.ts';

/**
 * Historial de estadísticas → CSV (Fase 6). Una fila por muestra; columnas:
 * día, todas las métricas numéricas y una por casta (`casta_<nombre>`).
 * Separador coma, punto decimal y fin de línea `\n` (lo abren las hojas de
 * cálculo y pandas sin configuración).
 */
export function statsToCsv(samples: readonly StatSample[], ticksPerDay: number): string {
  if (samples.length === 0) return '';
  const numericKeys = Object.keys(samples[0]!).filter(
    (k) => typeof (samples[0] as unknown as Record<string, unknown>)[k] === 'number',
  );
  const castes = [...new Set(samples.flatMap((s) => Object.keys(s.castes)))].sort();
  const header = ['day', ...numericKeys, ...castes.map((c) => `caste_${c}`)];
  const rows = samples.map((s) => {
    const rec = s as unknown as Record<string, number>;
    return [
      num(s.tick / ticksPerDay),
      ...numericKeys.map((k) => num(rec[k] ?? 0)),
      ...castes.map((c) => num(s.castes[c] ?? 0)),
    ].join(',');
  });
  return [header.join(','), ...rows].join('\n') + '\n';
}

/** Número con como mucho 4 decimales, sin ceros de sobra. */
function num(v: number): string {
  if (!Number.isFinite(v)) return '';
  return String(Math.round(v * 10000) / 10000);
}
