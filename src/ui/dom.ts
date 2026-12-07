/** Create an element with a class and optional text. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Set text only when it changed, to avoid layout work in the 10 Hz refresh. */
export function setText(e: HTMLElement, text: string) {
  if (e.textContent !== text) e.textContent = text;
}
