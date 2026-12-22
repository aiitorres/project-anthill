/** Entidad que guarda su propio estado de FSM (la FSM no tiene estado). */
export interface FsmEntity {
  state: string;
  stateTicks: number;
}

export interface StateDef<E extends FsmEntity, C> {
  readonly id: string;
  enter?(entity: E, ctx: C): void;
  /** Devuelve el id del siguiente estado, o null para permanecer. */
  update(entity: E, ctx: C): string | null;
  exit?(entity: E, ctx: C): void;
}

/**
 * Máquina de estados finita sin estado propio: una sola instancia sirve a
 * todas las hormigas de una casta. El estado vive en la entidad, lo que la
 * hace serializable y determinista.
 */
export class StateMachine<E extends FsmEntity, C> {
  private states = new Map<string, StateDef<E, C>>();

  constructor(defs: readonly StateDef<E, C>[]) {
    for (const d of defs) {
      if (this.states.has(d.id)) throw new Error(`Estado duplicado: ${d.id}`);
      this.states.set(d.id, d);
    }
  }

  has(id: string): boolean {
    return this.states.has(id);
  }

  stateIds(): string[] {
    return [...this.states.keys()];
  }

  private get(id: string): StateDef<E, C> {
    const s = this.states.get(id);
    if (!s) throw new Error(`Estado desconocido: ${id}`);
    return s;
  }

  tick(entity: E, ctx: C): void {
    const current = this.get(entity.state);
    entity.stateTicks++;
    const next = current.update(entity, ctx);
    if (next !== null && next !== entity.state) this.transition(entity, next, ctx);
  }

  transition(entity: E, next: string, ctx: C): void {
    const to = this.get(next);
    this.get(entity.state).exit?.(entity, ctx);
    entity.state = next;
    entity.stateTicks = 0;
    to.enter?.(entity, ctx);
  }
}
