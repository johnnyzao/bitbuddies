import { vi } from 'vitest';

class InlineStyle {
  private readonly properties = new Map<string, string>();
  setProperty(name: string, value: string) { this.properties.set(name, value); }
  getPropertyValue(name: string) { return this.properties.get(name) ?? ''; }
  removeProperty(name: string) { this.properties.delete(name); }
}

/** Small interaction fixture for testing UI controllers without a browser process. */
export class OfficeElement extends EventTarget {
  readonly style = new InlineStyle();
  readonly dataset: Record<string, string> = {};
  private readonly attributes = new Map<string, string>();
  private readonly childrenAndText: OfficeElement[] = [];
  private valueText = '';
  parentElement: OfficeElement | null = null;
  className = '';
  disabled = false;
  hidden = false;
  inert = false;
  id = '';
  value = '';
  min = '';
  max = '';
  title = '';
  type = '';
  offsetHeight = 40;
  offsetWidth = 100;
  clientWidth = 100;
  clientHeight = 40;
  scrollTop = 0;
  scrollHeight = 40;
  width = 0;
  height = 0;
  innerHTML = '';
  onclick: (() => void) | null = null;
  readonly chart = { setTransform: vi.fn(), clearRect: vi.fn(), fillRect: vi.fn(), putImageData: vi.fn(), drawImage: vi.fn() };

  constructor(readonly localName: string, readonly ownerDocument: OfficeDocument) { super(); }

  get tagName() { return this.localName.toUpperCase(); }
  get firstChild() { return this.childrenAndText[0] ?? null; }
  get firstElementChild(): OfficeElement | null { return this.children[0] ?? null; }
  get lastElementChild(): OfficeElement | null { return this.children.at(-1) ?? null; }
  get children() { return this.childrenAndText.filter(node => node.localName !== '#text'); }
  get nextSibling(): OfficeElement | null {
    const siblings = this.parentElement?.childrenAndText;
    return siblings?.[siblings.indexOf(this) + 1] ?? null;
  }
  get open() { return this.hasAttribute('open'); }
  get isConnected(): boolean { return this === this.ownerDocument.documentElement || !!this.parentElement?.isConnected; }
  get textContent(): string { return this.valueText + this.childrenAndText.map(node => node.textContent).join(''); }
  set textContent(value: string) { this.replaceChildren(); this.valueText = value; }

  private tokens() { return new Set(this.className.split(/\s+/).filter(Boolean)); }
  readonly classList = {
    add: (...tokens: string[]) => { this.className = [...this.tokens(), ...tokens.filter(token => !this.tokens().has(token))].join(' '); },
    remove: (...tokens: string[]) => { this.className = [...this.tokens()].filter(token => !tokens.includes(token)).join(' '); },
    contains: (token: string) => this.tokens().has(token),
    toggle: (token: string, force = !this.tokens().has(token)) => {
      if (force) this.classList.add(token); else this.classList.remove(token);
      return force;
    },
  };

  hasAttribute(name: string) { return this.attributes.has(name); }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, String(value));
    switch (name) {
      case 'id': this.id = value; break;
      case 'value': this.value = value; break;
      case 'min': this.min = value; break;
      case 'max': this.max = value; break;
      case 'type': this.type = value; break;
    }
  }
  removeAttribute(name: string) { this.attributes.delete(name); }
  show() { this.setAttribute('open', ''); }
  showModal() { this.show(); }
  close() { this.removeAttribute('open'); }
  focus() { this.ownerDocument.activeElement = this; }
  getContext() { return this.chart; }
  toDataURL() { return 'data:image/png;base64,fixture'; }
  getBoundingClientRect() { return { left: 0, top: 0, right: this.clientWidth, bottom: this.clientHeight, width: this.clientWidth, height: this.clientHeight }; }

  append(...nodes: Array<OfficeElement | string>): void {
    for (const value of nodes) {
      if (typeof value !== 'string' && value.localName === '#document-fragment') {
        this.append(...value.childrenAndText);
      } else this.insertBefore(typeof value === 'string' ? this.ownerDocument.createTextNode(value) : value, null);
    }
  }
  appendChild(node: OfficeElement) { this.append(node); return node; }
  replaceChildren(...nodes: OfficeElement[]): void {
    for (const existing of [...this.childrenAndText]) existing.remove();
    this.valueText = '';
    this.append(...nodes);
  }
  insertBefore(child: OfficeElement, reference: OfficeElement | null): OfficeElement {
    if (child === reference) return child;
    child.remove();
    const at = reference ? this.childrenAndText.indexOf(reference) : this.childrenAndText.length;
    if (at < 0) throw new Error('Insertion reference is not a child');
    this.childrenAndText.splice(at, 0, child);
    child.parentElement = this;
    return child;
  }
  remove(): void {
    if (!this.parentElement) return;
    const siblings = this.parentElement.childrenAndText;
    siblings.splice(siblings.indexOf(this), 1);
    this.parentElement = null;
  }
  contains(child: OfficeElement | null): boolean {
    return child === this || !!child?.parentElement && this.contains(child.parentElement);
  }
  matches(selector: string): boolean {
    if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
    const attribute = /^\[([^=\]]+)(?:=["']?([^\]"']+)["']?)?\]$/.exec(selector);
    if (attribute) return attribute[2] ? this.getAttribute(attribute[1]) === attribute[2] : this.hasAttribute(attribute[1]);
    return this.localName === selector;
  }
  closest(selector: string): OfficeElement | null { return this.matches(selector) ? this : this.parentElement?.closest(selector) ?? null; }
  querySelectorAll(selector: string): OfficeElement[] {
    return this.children.flatMap(child => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]);
  }
  querySelector(selector: string): OfficeElement | null { return this.querySelectorAll(selector)[0] ?? null; }

  dispatch(type: string, fields: Record<string, unknown> = {}, bubbles = false): Event {
    const event = new Event(type, { cancelable: true, bubbles });
    Object.defineProperty(event, 'target', { value: this });
    for (const [field, value] of Object.entries(fields)) Object.defineProperty(event, field, { value });
    for (let cursor: OfficeElement | null = this; cursor; cursor = cursor.parentElement) {
      cursor.dispatchEvent(event);
      if (type === 'click') cursor.onclick?.();
      if (!bubbles || event.cancelBubble) break;
    }
    return event;
  }
  click() { if (!this.disabled) this.dispatch('click', {}, true); }
}

class OfficeDocument extends EventTarget {
  readonly documentElement = this.createElement('html');
  readonly body = this.createElement('body');
  activeElement: OfficeElement | null = null;
  constructor() { super(); this.documentElement.append(this.body); }
  createElement(tag: string) { return new OfficeElement(tag, this); }
  createDocumentFragment() { return this.createElement('#document-fragment'); }
  createTextNode(value: string) { const result = this.createElement('#text'); result.textContent = value; return result; }
  querySelectorAll(selector: string) { return this.body.querySelectorAll(selector); }
}

export function officeElements() {
  const document = new OfficeDocument();
  const frames = new Map<number, FrameRequestCallback>();
  let id = 0;
  let elapsed = 0;
  for (const [name, value] of Object.entries({
    document, Element: OfficeElement, HTMLElement: OfficeElement, Node: OfficeElement, ImageData: class {},
    window: Object.assign(new EventTarget(), { devicePixelRatio: 1, innerHeight: 760, innerWidth: 1200 }),
    location: { hostname: 'localhost' },
    performance: { now: () => elapsed }, getComputedStyle: (element: OfficeElement) => element.style,
    requestAnimationFrame: (operation: FrameRequestCallback) => { frames.set(++id, operation); return id; },
    cancelAnimationFrame: (frame: number) => frames.delete(frame),
  })) vi.stubGlobal(name, value);
  return {
    document,
    frame(ms: number) {
      elapsed += ms;
      const callbacks = Array.from(frames.values());
      frames.clear();
      for (const callback of callbacks) callback(elapsed);
    },
  };
}

export const fixtureElement = (value: HTMLElement) => value as unknown as OfficeElement;
