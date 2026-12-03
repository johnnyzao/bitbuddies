import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChoiceMenu, componentMotion, radioKeyIndex, rangePercent, scrollbarGeometry, taskBarProgress } from './component-motion';

describe('shared motion contracts', () => {
  it('uses the approved menu and loading timings', () => {
    expect(componentMotion).toMatchObject({ menuEnter: 170, menuExit: 110, loadingDelay: 120 });
  });

  it('uses the approved R07 durations and preserves native range bounds', () => {
    expect(componentMotion).toMatchObject({ segment: 150, rangeCommit: 105, progress: 230 });
    expect(rangePercent(15, 10, 30)).toBe(25);
    expect(rangePercent(99, 0, 40)).toBe(100);
    expect(rangePercent(0, 0, 0)).toBe(0);
    expect(rangePercent(NaN, 0, 100)).toBe(0);
  });

  it('moves an exclusive selection by arrows and supports Home and End', () => {
    expect(radioKeyIndex(2, 3, 'ArrowRight')).toBe(0);
    expect(radioKeyIndex(0, 3, 'ArrowUp')).toBe(2);
    expect(radioKeyIndex(1, 3, 'Home')).toBe(0);
    expect(radioKeyIndex(1, 3, 'End')).toBe(2);
    expect(radioKeyIndex(1, 3, 'Tab')).toBeUndefined();
    expect(radioKeyIndex(-1, 3, 'Home')).toBeUndefined();
  });

  it('keeps ongoing tasks out of the confirmed value and distinguishes empty from complete', () => {
    expect(taskBarProgress(3, 5, 1)).toMatchObject({ confirmed: 60, withInProgress: 80, empty: false, complete: false });
    expect(taskBarProgress(0, 0, 0)).toMatchObject({ confirmed: 0, empty: true, complete: false });
    expect(taskBarProgress(5, 5, 1)).toMatchObject({ confirmed: 100, withInProgress: 100, empty: false, complete: true });
  });

  it('maps native scrolling to the thumb without changing the scroll range', () => {
    expect(scrollbarGeometry(200, 400, 180, 100)).toEqual({ range: 200, thumb: 90, travel: 90, fraction: .5 });
    expect(scrollbarGeometry(200, 400, 180, 220).fraction).toBe(1);
    expect(scrollbarGeometry(200, 400, 180, -10).fraction).toBe(0);
  });

  it('keeps a bounded grab target and no travel for content that fits', () => {
    expect(scrollbarGeometry(200, 2000, 100, 0).thumb).toBe(28);
    expect(scrollbarGeometry(200, 2000, 18, 0).thumb).toBe(18);
    expect(scrollbarGeometry(200, 180, 100, 0)).toEqual({ range: 0, thumb: 100, travel: 0, fraction: 0 });
  });
});

interface FakeListener {
  type: string;
  fn: (event: any) => void;
  capture: boolean;
}

class FakeElement {
  id = '';
  className = '';
  type = '';
  tabIndex = 0;
  disabled = false;
  hidden = false;
  inert = false;
  textContent = '';
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  children: FakeElement[] = [];
  parent: FakeElement | null = null;
  private attrs = new Map<string, string>();
  private listeners: FakeListener[] = [];

  constructor(readonly tagName: string, private readonly doc: FakeDocument) {}

  setAttribute(name: string, value: string) { this.attrs.set(name, value); }
  getAttribute(name: string) { return this.attrs.get(name) ?? null; }
  append(...nodes: FakeElement[]) {
    for (const node of nodes) {
      node.parent = this;
      this.children.push(node);
    }
  }
  replaceChildren(...nodes: FakeElement[]) {
    for (const child of this.children) child.parent = null;
    this.children = [];
    this.append(...nodes);
  }
  contains(node: FakeElement | null): boolean {
    let cur = node;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parent;
    }
    return false;
  }
  focus() { this.doc.activeElement = this; }
  addEventListener(type: string, fn: (event: any) => void, options?: boolean | AddEventListenerOptions) {
    const capture = typeof options === 'boolean' ? options : !!options?.capture;
    const entry: FakeListener = { type, fn, capture };
    this.listeners.push(entry);
    const signal = typeof options === 'object' ? options?.signal : undefined;
    signal?.addEventListener('abort', () => {
      const idx = this.listeners.indexOf(entry);
      if (idx >= 0) this.listeners.splice(idx, 1);
    }, { once: true });
  }
  dispatch(type: string, event: any = {}) {
    event.target ??= this;
    for (const listener of [...this.listeners]) {
      if (listener.type === type) listener.fn(event);
    }
  }
  click() {
    if (this.disabled) return;
    this.dispatch('click', {});
  }
}

class FakeDocument {
  activeElement: FakeElement | null = null;
  private listeners: FakeListener[] = [];

  createElement(tag: string) { return new FakeElement(tag, this); }
  addEventListener(type: string, fn: (event: any) => void, options?: boolean | AddEventListenerOptions) {
    const capture = typeof options === 'boolean' ? options : !!options?.capture;
    const entry: FakeListener = { type, fn, capture };
    this.listeners.push(entry);
    const signal = typeof options === 'object' ? options?.signal : undefined;
    signal?.addEventListener('abort', () => {
      const idx = this.listeners.indexOf(entry);
      if (idx >= 0) this.listeners.splice(idx, 1);
    }, { once: true });
  }
  dispatch(type: string, event: any) {
    for (const listener of [...this.listeners]) {
      if (listener.type === type) listener.fn(event);
    }
  }
}

describe('ChoiceMenu dynamic options and disabled state', () => {
  const originalDocument = globalThis.document;

  afterEach(() => {
    vi.unstubAllGlobals();
    (globalThis as { document?: Document }).document = originalDocument;
  });

  it('keeps the menu open as pointer focus moves between options', async () => {
    const doc = new FakeDocument();
    vi.stubGlobal('document', doc);
    vi.stubGlobal('Node', FakeElement);
    const menu = new ChoiceMenu('projects', 'Projects', [
      { value: 'all', label: 'All' }, { value: 'recent', label: 'Recent' },
    ], () => {});
    (menu.trigger as unknown as FakeElement).click();
    const recent = (menu.menu as unknown as FakeElement).children[1];
    doc.activeElement = null;
    (menu.el as unknown as FakeElement).dispatch('focusout', { relatedTarget: recent });
    await Promise.resolve();
    expect(menu.isOpen).toBe(true);
    recent.click();
    expect(menu.value).toBe('recent');
  });

  it('updates options dynamically, preserves or picks selection, and toggles disabled state', () => {
    const doc = new FakeDocument();
    (globalThis as { document: unknown }).document = doc;
    const picked: string[] = [];
    const menu = new ChoiceMenu('day-menu', 'Day', [], (value) => picked.push(value), { placement: 'up' });

    expect(menu.trigger.disabled).toBe(true);
    expect(menu.value).toBe('');
    expect(menu.menu.getAttribute('data-placement')).toBe('up');

    menu.setOptions([
      { value: '2026-04-02', label: 'Today' },
      { value: '2026-04-01', label: 'Yesterday' },
    ], '2026-04-01');

    expect(menu.trigger.disabled).toBe(false);
    expect(menu.value).toBe('2026-04-01');
    expect((menu.trigger as unknown as FakeElement).children[0].textContent).toBe('Yesterday');

    (menu.trigger as unknown as FakeElement).click();
    expect(menu.isOpen).toBe(true);
    expect(menu.menu.hidden).toBe(false);

    // Escape closes the menu without letting the event bubble to a parent dialog.
    let prevented = false;
    let stopped = false;
    doc.dispatch('keydown', {
      key: 'Escape',
      preventDefault: () => { prevented = true; },
      stopPropagation: () => { stopped = true; },
    });
    expect(prevented).toBe(true);
    expect(stopped).toBe(true);
    expect(menu.isOpen).toBe(false);
    expect(doc.activeElement).toBe(menu.trigger);

    // Reopen and pick the first item.
    (menu.trigger as unknown as FakeElement).click();
    expect(menu.isOpen).toBe(true);
    (menu.menu as unknown as FakeElement).children[0].click();
    expect(picked).toEqual(['2026-04-02']);
    expect(menu.value).toBe('2026-04-02');
    expect(menu.isOpen).toBe(false);

    // Opening then disabling immediately closes the menu and disables the trigger.
    (menu.trigger as unknown as FakeElement).click();
    expect(menu.isOpen).toBe(true);
    menu.setDisabled(true);
    expect(menu.trigger.disabled).toBe(true);
    expect(menu.isOpen).toBe(false);
    expect(menu.menu.hidden).toBe(true);

    // Re-enabling works when enabled options exist, and close() closes an open menu.
    menu.setDisabled(false);
    expect(menu.trigger.disabled).toBe(false);
    (menu.trigger as unknown as FakeElement).click();
    expect(menu.close(true, true)).toBe(true);
    expect(menu.isOpen).toBe(false);
  });
});
