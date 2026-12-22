type Attrs = Record<string, string | number | boolean | EventListener | undefined>;

/** Mini helper para construir DOM sin framework. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  children: (Node | string | null | undefined)[] = [],
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') {
      el.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (k === 'class') {
      el.className = String(v);
    } else if (k === 'text') {
      el.textContent = String(v);
    } else {
      el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const c of children) if (c != null) el.append(c);
  return el;
}

export function fmt(n: number, digits = 0): string {
  return n.toLocaleString('es-MX', { maximumFractionDigits: digits, minimumFractionDigits: digits });
}
