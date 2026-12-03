// Interface DOM Utilities: creating elements, minimum updates and lists with key.
import { enterListRow, retireListRow } from './list-row-motion';

type Child = Node | string | null | undefined | false;
type Props = {
  class?: string;
  text?: string;
  title?: string;
  style?: string;
  role?: string;
  tabIndex?: number;
  hidden?: boolean;
  type?: string;
  on?: Partial<{ [K in keyof HTMLElementEventMap]: (ev: HTMLElementEventMap[K]) => void }>;
  /** Arbitrary attributes (aria-*, date-*, ...). */
  attrs?: Record<string, string | number | boolean | undefined>;
};

/** Creates an element with properties and children. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  const { attrs, on } = props;
  // Keep the convenience options separate from caller overrides. Attribute
  // presence (including an empty string) matters for HTML boolean attributes.
  Object.assign(node, {
    ...(props.class && { className: props.class }),
    ...(props.text !== undefined && { textContent: props.text }),
    ...(props.title && { title: props.title }),
    ...(props.tabIndex !== undefined && { tabIndex: props.tabIndex }),
    ...(props.hidden && { hidden: true }),
  });
  writeAttributes(node, { style: props.style || undefined, role: props.role || undefined, type: props.type || undefined });
  if (attrs) writeAttributes(node, attrs);
  if (on) for (const [event, listener] of Object.entries(on)) node.addEventListener(event, listener as EventListener);
  if (children.length) node.append(...children.filter((child): child is string | Node => child != null && child !== false));
  return node;
}

function writeAttributes(node: HTMLElement, attributes: NonNullable<Props['attrs']>): void {
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === false) continue;
    node.setAttribute(name, value === true ? '' : String(value));
  }
}

/** Button with accessible icon and label. */
export function iconButton(icon: string, label: string, onClick: (ev: MouseEvent) => void, extraClass = ''): HTMLButtonElement {
  const button = h('button', { class: extraClass ? `ui-icon-btn ${extraClass}`.trimEnd() : 'ui-icon-btn', type: 'button', title: label });
  button.setAttribute('aria-label', label);
  button.innerHTML = icon;
  button.addEventListener('click', onClick);
  return button;
}

/** Update the text only when it changes (avoids unnecessary relayout). */
export function setText(el: Element, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

export function setAttr(el: Element, name: string, value: string | null | undefined): void {
  const previous = el.getAttribute(name);
  if (previous === (value ?? null)) return;
  if (value == null) el.removeAttribute(name);
  else el.setAttribute(name, value);
}

export function setTitle(el: HTMLElement, title: string): void {
  if (el.title !== title) el.title = title;
}

export function setStyleVar(el: HTMLElement, name: string, value: string): void {
  if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value);
}

export function setHidden(el: HTMLElement, hidden: boolean): void {
  if (el.hidden !== hidden) el.hidden = hidden;
}

const variants = new WeakMap<HTMLElement, Map<string, string>>();

/** Adjusts the class of a "group" (e.g. status-*) by exchanging the previous one for the new one. */
export function setVariant(el: HTMLElement, prefix: string, value: string): void {
  let groups = variants.get(el);
  if (!groups) variants.set(el, groups = new Map());
  const active = prefix + value;
  const previous = groups.get(prefix);
  if (previous === active) return;
  if (previous) el.classList.remove(previous);
  el.classList.add(active);
  groups.set(prefix, active);
}

export interface KeyedListOptions<T, E extends HTMLElement> {
  key(item: T): string;
  create(item: T): E;
  update(el: E, item: T): void;
  /** Animate entries and exits (default: true). */
  animate?: boolean;
}

/** Keep a live node for each key. Nodes fading out are not ordering anchors. */
export class KeyedList<T, E extends HTMLElement = HTMLElement> {
  private readonly rows = new Map<string, E>();
  private readonly outgoing = new Map<string, E>();
  private first = true;

  constructor(readonly container: HTMLElement, private readonly adapter: KeyedListOptions<T, E>) {}

  get size(): number { return this.rows.size; }
  get(key: string): E | undefined { return this.rows.get(key); }
  keys(): IterableIterator<string> { return this.rows.keys(); }

  sync(items: readonly T[]): void {
    const incoming = new Map<string, T>();
    for (const item of items) {
      const key = this.adapter.key(item);
      if (!incoming.has(key)) incoming.set(key, item);
    }
    const original = new Set<E>();
    for (const [key, node] of this.rows) if (incoming.has(key)) original.add(node);
    const order: ChildNode[] = [];
    for (let child = this.container.firstChild; child; child = child.nextSibling) {
      if (original.has(child as E) && !(child as E).classList.contains('is-leaving')) order.push(child);
    }

    const animate = !this.first && this.adapter.animate !== false;
    const visited = new Set<ChildNode>();
    let front = 0;
    for (const [key, item] of incoming) {
      const row = this.obtain(key, item, animate);
      this.adapter.update(row, item);
      while (front < order.length && visited.has(order[front])) front++;
      const anchor = order[front] ?? null;
      if (anchor !== row) this.container.insertBefore(row, anchor);
      visited.add(row);
    }
    for (const [key, row] of this.rows) {
      if (!incoming.has(key)) this.retire(key, row, animate);
    }
    this.first = false;
  }

  private obtain(key: string, value: T, animate: boolean): E {
    const found = this.rows.get(key);
    if (found) return found;
    this.dropExit(key);
    const node = this.adapter.create(value);
    node.dataset.key = key;
    this.rows.set(key, node);
    if (animate) enterListRow(node);
    return node;
  }

  private retire(key: string, row: E, animate: boolean): void {
    this.rows.delete(key);
    if (!animate) {
      row.remove();
      return;
    }
    this.outgoing.set(key, row);
    row.classList.add('is-leaving');
    retireListRow(row, () => {
      if (this.outgoing.get(key) === row) this.outgoing.delete(key);
      row.remove();
    });
  }

  private dropExit(key: string): void {
    const exit = this.outgoing.get(key);
    if (!exit) return;
    this.outgoing.delete(key);
    exit.getAnimations?.().forEach(animation => animation.cancel());
    exit.remove();
  }

  clear(): void {
    for (const key of this.outgoing.keys()) this.dropExit(key);
    for (const node of this.rows.values()) node.remove();
    this.rows.clear();
    this.first = true;
  }
}

export { copyText } from './clipboard';
