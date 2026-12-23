/**
 * Índice id → posición sobre una lista de entidades (Fase 7): `find` en O(1)
 * en vez de recorrer la lista.
 *
 * Es perezoso y se autocorrige: se reconstruye (O(n)) cuando la lista cambia
 * de identidad o de longitud, y cada acierto se verifica (`lista[pos].id ===
 * id`). `added` lo mantiene al día sin reconstruir cuando se añade al final.
 *
 * Invariante del proyecto: las listas de entidades solo crecen con `push`
 * (desde `Simulation`) y solo se reducen reasignándolas (`filter`), nunca con
 * `splice` en mitad de un tick, así que identidad + longitud bastan para saber
 * si el índice sigue siendo válido.
 */
export class IdIndex<T extends { readonly id: number }> {
  private list: readonly T[] | null = null;
  private length = -1;
  private pos = new Map<number, number>();

  find(list: readonly T[], id: number): T | undefined {
    if (list !== this.list || list.length !== this.length) this.rebuild(list);
    const i = this.pos.get(id);
    if (i === undefined) return undefined;
    const item = list[i];
    if (item && item.id === id) return item;
    // La lista se reordenó por dentro: reconstruir y reintentar.
    this.rebuild(list);
    const j = this.pos.get(id);
    return j === undefined ? undefined : list[j];
  }

  /** Avisa de que `item` se acaba de añadir al final de `list`. */
  added(list: readonly T[], item: T): void {
    if (list === this.list && list.length === this.length + 1) {
      this.pos.set(item.id, list.length - 1);
      this.length = list.length;
    }
  }

  private rebuild(list: readonly T[]): void {
    this.pos.clear();
    for (let i = 0; i < list.length; i++) this.pos.set(list[i]!.id, i);
    this.list = list;
    this.length = list.length;
  }
}
