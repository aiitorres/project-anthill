import type { EventBus } from '../core/events.ts';
import type { DeathCause } from '../entities/Ant.ts';
import { SEASON_LABELS } from '../ecosystem/climate.ts';
import { CHAMBER_LABELS } from '../ecosystem/Underground.ts';
import type { SimEvents } from '../sim/SimState.ts';

/** Categorías del registro (filtros de la UI). */
export type EventCategory = 'colony' | 'nest' | 'climate' | 'threat';

export const EVENT_CATEGORIES: readonly EventCategory[] = ['colony', 'nest', 'climate', 'threat'];

export const EVENT_CATEGORY_LABELS: Record<EventCategory, string> = {
  colony: 'Colonia',
  nest: 'Hormiguero',
  climate: 'Clima',
  threat: 'Amenazas',
};

export interface EventLogEntry {
  tick: number;
  category: EventCategory;
  text: string;
}

const DEATH_LABELS: Record<DeathCause, string> = {
  starvation: 'de hambre',
  old_age: 'de vejez',
  exposure: 'por la intemperie',
  predation: 'devorada',
  combat: 'en combate',
};

/**
 * Registro legible de lo que pasa en la partida (Fase 6). Traduce los eventos
 * de dominio a frases, con categoría, y conserva las `maxEntries` últimas.
 *
 * Solo escucha: no cambia la simulación, así que no afecta al determinismo.
 * Se guarda con la partida.
 */
export class EventLog {
  private entries: EventLogEntry[] = [];
  private readonly maxEntries: number;
  private readonly now: () => number;
  /** Solo para no repetir "empieza a llover" o "se encharca" en cada aviso. */
  private raining = false;
  private flooding = false;

  constructor(now: () => number, maxEntries = 400) {
    this.now = now;
    this.maxEntries = maxEntries;
  }

  add(category: EventCategory, text: string): void {
    this.entries.push({ tick: this.now(), category, text });
    if (this.entries.length > this.maxEntries) this.entries.splice(0, this.entries.length - this.maxEntries);
  }

  all(): readonly EventLogEntry[] {
    return this.entries;
  }

  /** Las `n` más recientes (la más nueva primero), opcionalmente de unas categorías. */
  recent(n: number, categories?: ReadonlySet<EventCategory>): EventLogEntry[] {
    const out: EventLogEntry[] = [];
    for (let i = this.entries.length - 1; i >= 0 && out.length < n; i--) {
      const e = this.entries[i]!;
      if (!categories || categories.has(e.category)) out.push(e);
    }
    return out;
  }

  /** Sustituye el contenido (al cargar una partida). */
  load(entries: readonly EventLogEntry[], raining: boolean, flooding: boolean): void {
    this.entries = entries.slice(-this.maxEntries);
    this.raining = raining;
    this.flooding = flooding;
  }

  /** Se suscribe a los eventos de la simulación. */
  attach(bus: EventBus<SimEvents>, playerColony: number): void {
    // Colonia
    bus.on('queen:died', (e) => this.add('colony', `Muere la reina ${DEATH_LABELS[e.cause]}`));
    bus.on('colony:extinct', () => this.add('colony', 'La colonia se ha extinguido'));
    bus.on('food:discovered', () => this.add('colony', 'Una exploradora descubre comida nueva'));
    bus.on('brood:eclosed', (e) => {
      if (e.caste === 'soldier') this.add('colony', 'Nace una soldado');
    });
    // Hormiguero
    bus.on('nest:planned', (e) => this.add('nest', `Se planifica una cámara: ${CHAMBER_LABELS[e.kind].toLowerCase()}`));
    bus.on('nest:chamberComplete', (e) => this.add('nest', `Cámara terminada: ${CHAMBER_LABELS[e.kind].toLowerCase()}`));
    // Clima
    bus.on('env:season', (e) => this.add('climate', `Empieza la estación: ${SEASON_LABELS[e.season].toLowerCase()}`));
    bus.on('env:weather', (e) => {
      const rain = e.weather === 'rain';
      if (rain && !this.raining) this.add('climate', e.rain >= 0.75 ? 'Tormenta' : 'Empieza a llover');
      else if (!rain && this.raining) this.add('climate', 'Deja de llover');
      this.raining = rain;
    });
    bus.on('env:flood', (e) => {
      const flooding = e.cells > 0;
      if (flooding && !this.flooding) this.add('climate', 'Se encharcan las zonas bajas');
      else if (!flooding && this.flooding) this.add('climate', 'Los charcos se secan');
      this.flooding = flooding;
    });
    // Amenazas
    bus.on('predator:arrived', (e) => this.add('threat', `Llega una araña (#${e.predatorId})`));
    bus.on('predator:left', (e) => this.add('threat', `La araña #${e.predatorId} se marcha (${e.eaten} presas)`));
    bus.on('predator:killed', (e) =>
      this.add(
        'threat',
        e.colonyId === playerColony ? `¡Abatimos a la araña #${e.predatorId}!` : `La araña #${e.predatorId} muere (colonia ${e.colonyId ?? '—'})`,
      ),
    );
    bus.on('combat:kill', (e) => {
      if (e.victimColony === playerColony) {
        this.add('threat', e.killerColony === null ? 'Una araña mata a una de las nuestras' : 'Una rival mata a una de las nuestras');
      } else if (e.killerColony === playerColony) this.add('threat', 'Abatimos a una hormiga rival');
    });
    bus.on('rival:extinct', (e) => this.add('threat', `La colonia rival ${e.colonyId - 1} se ha extinguido`));
  }

  /** Estado interno para guardar la partida. */
  flags(): { raining: boolean; flooding: boolean } {
    return { raining: this.raining, flooding: this.flooding };
  }
}
