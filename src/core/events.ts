export type Listener<T> = (payload: T) => void;

/**
 * Bus de eventos tipado. Desacopla productores (sistemas de simulación) de
 * consumidores (estadísticas, UI, futuros logs) sin dependencias directas.
 */
export class EventBus<M extends { [K in keyof M]: unknown }> {
  private listeners = new Map<keyof M, Set<Listener<never>>>();

  on<K extends keyof M>(type: K, fn: Listener<M[K]>): () => void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn as Listener<never>);
    return () => set.delete(fn as Listener<never>);
  }

  emit<K extends keyof M>(type: K, payload: M[K]): void {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const fn of set) (fn as Listener<M[K]>)(payload);
  }

  clear(): void {
    this.listeners.clear();
  }
}
