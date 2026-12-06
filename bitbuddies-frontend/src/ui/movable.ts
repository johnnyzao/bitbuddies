import { ICONS } from './icons';
import { tr } from '../../../shared/i18n';
import { h } from './dom';

const edges = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const;
type Edge = (typeof edges)[number];
export type WindowBox = { x: number; y: number; w: number; h: number };
type Point = { x: number; y: number };
type HeldPointer =
  | { kind: 'move'; id: number; anchor: Point; offset: Point; crossed: boolean }
  | { kind: 'size'; id: number; anchor: Point; edge: Edge; initial: WindowBox };

const minWidth = 300;
const minHeight = 160;
const handleRoom = 80;
const dimensions = ['left', 'top', 'width', 'height'] as const;

export interface MovableOptions {
  key: string;
  enabled?: () => boolean;
  onChange?: (floating: boolean) => void;
  onMove?: () => void;
  signal?: AbortSignal;
}

export function limitWindowBox(box: WindowBox, width: number, height: number, strip: number): WindowBox {
  const w = Math.max(minWidth, Math.min(box.w, width));
  const x = Math.min(width - handleRoom, Math.max(handleRoom - w, box.x));
  const y = Math.max(strip, Math.min(box.y, height - minHeight));
  const h = Math.max(minHeight, Math.min(box.h, height - y - 8));
  return { x, y, w, h };
}

export function adjustWindowBox(box: WindowBox, edge: Edge, distance: Point, strip: number): WindowBox {
  const bounds = { ...box };
  const horizontal = edge.at(-1);
  if (horizontal === 'w') {
    bounds.w = Math.max(minWidth, box.w - distance.x);
    bounds.x = box.x + box.w - bounds.w;
  } else if (horizontal === 'e') bounds.w = Math.max(minWidth, box.w + distance.x);
  const vertical = edge[0];
  if (vertical === 'n') {
    const bottom = box.y + box.h;
    bounds.h = Math.max(minHeight, Math.min(box.h - distance.y, bottom - strip));
    bounds.y = bottom - bounds.h;
  } else if (vertical === 's') bounds.h = Math.max(minHeight, box.h + distance.y);
  return bounds;
}

const controls = 'button, a, input, select, textarea, [role="button"], kbd';
const interactive = (target: EventTarget | null) => target instanceof Element && target.closest(controls) !== null;
const point = (event: PointerEvent): Point => ({ x: event.clientX, y: event.clientY });
const difference = (current: Point, start: Point): Point => ({ x: current.x - start.x, y: current.y - start.y });

class PlacementMemory {
  constructor(private readonly key: string) {}
  read(): WindowBox | null {
    try {
      const record = JSON.parse(localStorage.getItem(this.key) ?? 'null');
      if (!record || !['x', 'y', 'w', 'h'].every(axis => Number.isFinite(record[axis]))) return null;
      const { x, y, w, h } = record;
      return { x, y, w, h };
    } catch { return null; }
  }
  write(box: WindowBox | null): void {
    try {
      if (!box) localStorage.removeItem(this.key);
      else {
        const rounded = Object.fromEntries(Object.entries(box).map(([field, value]) => [field, Math.round(value)]));
        localStorage.setItem(this.key, JSON.stringify(rounded));
      }
    } catch { /* Storage is optional. */ }
  }
}

export class Movable {
  private placement: WindowBox | null = null;
  private fullScreen = false;
  private held?: HeldPointer;
  private pendingWrite?: ReturnType<typeof setTimeout>;
  private readonly memory: PlacementMemory;

  constructor(private readonly el: HTMLElement, handle: HTMLElement, private readonly opts: MovableOptions) {
    this.memory = new PlacementMemory(opts.key);
    handle.classList.add('ui-move-handle');
    this.bind(handle);
    handle.addEventListener('dblclick', event => {
      if (interactive(event.target)) return;
      if (this.maximized) this.toggleMaximize();
      else this.dock();
    });
    for (const edge of edges) {
      const grip = document.createElement('div');
      grip.className = 'ui-resize ui-resize--' + edge;
      grip.setAttribute('aria-hidden', 'true');
      this.bind(grip, edge);
      el.append(grip);
    }
    this.restore();
    const { signal } = opts;
    addEventListener('resize', () => {
      if (!this.allowed()) this.useDock(true);
      else if (this.placement) this.showAt(this.placement);
      else {
        const saved = this.memory.read();
        if (saved) this.makeFloating(saved, true);
      }
    }, { signal });
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.adoptNativeSize()) : undefined;
    observer?.observe(el);
    signal?.addEventListener('abort', () => {
      observer?.disconnect();
      if (this.pendingWrite !== undefined) clearTimeout(this.pendingWrite);
    }, { once: true });
  }

  get floating(): boolean { return this.placement !== null; }
  get maximized(): boolean { return this.fullScreen; }

  toggleMaximize(force = !this.fullScreen): void {
    if (force === this.fullScreen) return;
    this.fullScreen = force;
    this.el.classList.toggle('is-max', force);
    this.opts.onMove?.();
  }

  restore(): void {
    const saved = this.memory.read();
    if (saved && this.allowed()) this.makeFloating(saved, false);
    else this.useDock(false);
  }

  dock(): void {
    if (!this.floating) return;
    this.memory.write(null);
    this.useDock(true);
  }

  private allowed(): boolean { return this.opts.enabled?.() ?? true; }

  private useDock(notify: boolean): void {
    if (!this.placement) return;
    if (this.pendingWrite !== undefined) clearTimeout(this.pendingWrite);
    this.pendingWrite = undefined;
    this.placement = null;
    this.el.classList.remove('is-floating');
    for (const side of dimensions) this.el.style.removeProperty(side);
    if (notify) {
      this.opts.onChange?.(false);
      this.opts.onMove?.();
    }
  }

  private makeFloating(box: WindowBox, notifyNow: boolean): void {
    const fresh = !this.floating;
    this.el.classList.add('is-floating');
    this.showAt(box);
    if (!fresh) return;
    if (notifyNow) this.opts.onChange?.(true);
    else queueMicrotask(() => { if (this.floating) this.opts.onChange?.(true); });
  }

  private measured(): WindowBox {
    const { left, top, width, height } = this.el.getBoundingClientRect();
    return { x: left, y: top, w: width, h: height };
  }

  private topStrip(): number {
    const theme = getComputedStyle(this.el);
    const offset = (name: string) => parseFloat(theme.getPropertyValue(name)) || 0;
    return offset('--top-h') + offset('--gap');
  }

  private showAt(box: WindowBox): void {
    const { x, y, w, h } = this.placement = limitWindowBox(box, innerWidth, innerHeight, this.topStrip());
    [x, y, w, h].forEach((value, index) => {
      this.el.style.setProperty(dimensions[index], Math.round(value) + 'px');
    });
  }

  private bind(grip: HTMLElement, edge?: Edge): void {
    grip.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !this.allowed() || this.maximized || this.held) return;
      if (!edge && interactive(event.target)) return;
      const anchor = point(event);
      if (edge) {
        event.preventDefault();
        event.stopPropagation();
        if (!this.placement) this.makeFloating(this.measured(), true);
        this.held = { kind: 'size', id: event.pointerId, anchor, edge, initial: { ...this.placement! } };
        this.el.classList.add('is-resizing');
      } else {
        this.held = { kind: 'move', id: event.pointerId, anchor,
          offset: difference(anchor, this.measured()), crossed: false };
      }
      grip.setPointerCapture(event.pointerId);
    });
    grip.addEventListener('pointermove', event => this.move(event));
    const release = (event: PointerEvent) => this.release(event.pointerId, grip);
    grip.addEventListener('pointerup', release);
    grip.addEventListener('pointercancel', release);
    grip.addEventListener('lostpointercapture', release);
  }

  private move(event: PointerEvent): void {
    const held = this.held;
    if (!held || held.id !== event.pointerId) return;
    const target = point(event);
    const distance = difference(target, held.anchor);
    if (held.kind === 'size') {
      this.showAt(adjustWindowBox(held.initial, held.edge, distance, this.topStrip()));
      return;
    }
    if (!held.crossed) {
      if (Math.max(Math.abs(distance.x), Math.abs(distance.y)) < 4) return;
      held.crossed = true;
      this.makeFloating(this.measured(), true);
      this.el.classList.add('is-dragging');
    }
    event.preventDefault();
    if (this.placement) this.showAt({ ...this.placement, ...difference(target, held.offset) });
  }

  private release(id: number, grip: HTMLElement): void {
    const held = this.held;
    if (!held || held.id !== id) return;
    this.held = undefined;
    if (grip.hasPointerCapture(id)) grip.releasePointerCapture(id);
    if (held.kind === 'move' && !held.crossed) return;
    this.el.classList.remove('is-resizing', 'is-dragging');
    this.queueWrite();
    this.opts.onMove?.();
  }

  private adoptNativeSize(): void {
    const box = this.placement;
    if (!box || this.fullScreen || this.el.hidden || this.held?.kind === 'size' || this.held?.crossed) return;
    const w = this.el.offsetWidth;
    const h = this.el.offsetHeight;
    if (!w || !h || (w === box.w && h === box.h)) return;
    this.placement = { ...box, w, h };
    this.queueWrite();
    this.opts.onMove?.();
  }

  private queueWrite(): void {
    if (this.pendingWrite !== undefined) clearTimeout(this.pendingWrite);
    this.pendingWrite = setTimeout(() => {
      this.pendingWrite = undefined;
      this.memory.write(this.placement);
    }, 250);
  }
}

export function maximizeButton(get: () => Movable | undefined, onToggle?: () => void): HTMLButtonElement {
  const button = h('button', { type: 'button', class: 'ui-icon-btn ui-icon-btn--sm ui-term__max' });
  function show(full: boolean): void {
    const pressed = full ? 'true' : 'false';
    const label = full ? tr("Restore size") : tr("Expand to full screen");
    button.title = label;
    button.ariaLabel = label;
    if (button.ariaPressed === pressed) return;
    button.ariaPressed = pressed;
    button.innerHTML = full ? ICONS.restore : ICONS.maximize;
  }
  button.onclick = () => {
    const panel = get();
    if (panel) panel.toggleMaximize();
    show(panel?.maximized ?? false);
    onToggle?.();
  };
  show(get()?.maximized ?? false);
  return button;
}
