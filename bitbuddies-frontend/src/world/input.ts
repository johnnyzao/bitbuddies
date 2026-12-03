// Route canvas gestures, focus and movement without using backing-buffer coordinates.
import type { Camera } from './camera';
import { canvasPointer } from './canvas-pointer';
import { NO_INTENT, type VisitorIntent } from './sim/visitor';
import { modalOpen } from './modal-open';

export { modalOpen } from './modal-open';

export type Hit = { type: 'agent'; id: string; notice?: true } | { type: 'room'; id: string } | null;

export interface InputHandlers {
  pick(sx: number, sy: number): Hit;
  /** Receives the picked target and canvas position at the end of a tap. */
  click(hit: Hit, at: { x: number; y: number }): void;
  doubleClick(hit: Hit): void;
  hover(sx: number, sy: number, inside: boolean): void;
  /** Gives manual camera input priority over following an agent. */
  interact(): void;
  overview(): void;
  zoomStep(steps: number, sx?: number, sy?: number): void;
  /** Whether this canvas should respond to input now. */
  active?(): boolean;
  /** Whether movement keys belong to the camera rather than the player. */
  keys?(): boolean;
}

type Point = { x: number; y: number };
type NativePoint = { clientX: number; clientY: number };
type Pinch = { initialDistance: number; initialZoom: number; center: Point };
const deltaBetween = (point: Point, from: Point) => ({ x: point.x - from.x, y: point.y - from.y });

const movement = new Map<string, Point>([
  ['ArrowLeft', {x: 90, y: 0}], ['a', {x: 90, y: 0}],
  ['ArrowRight', {x: -90, y: 0}], ['d', {x: -90, y: 0}],
  ['ArrowUp', {x: 0, y: 90}], ['w', {x: 0, y: 90}],
  ['ArrowDown', {x: 0, y: -90}], ['s', {x: 0, y: -90}],
]);

const keyName = (key: string) => key.length === 1 ? key.toLowerCase() : key;

function editing(target: HTMLElement | null): boolean {
  const tag = target?.tagName;
  return !!(target?.isContentEditable || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
    || target?.getAttribute?.('role') === 'radio' || modalOpen(target));
}

/** Use the camera's movement keys for the player while the player is in the office. */
export function attachPlayerMovement(active: () => boolean, setIntent: (intent: VisitorIntent) => void, signal: AbortSignal) {
  const held = new Map<string, Point>();
  const reset = () => { held.clear(); setIntent(NO_INTENT); };
  const update = (run: boolean) => {
    let x = 0, y = 0;
    for (const direction of held.values()) { x -= direction.x; y -= direction.y; }
    setIntent({ dx: Math.sign(x), dy: Math.sign(y), run });
  };
  window.addEventListener('keydown', event => {
    if (!active()) return;
    if (event.ctrlKey || event.metaKey || event.altKey || editing(event.target as HTMLElement | null)) { reset(); return; }
    if (event.defaultPrevented) return;
    const key = keyName(event.key);
    const direction = movement.get(key);
    if (direction) {
      event.preventDefault();
      if (!event.repeat) held.set(key, direction);
    }
    if (direction || key === 'Shift') update(event.shiftKey);
  }, { signal });
  window.addEventListener('keyup', event => {
    const released = held.delete(keyName(event.key));
    if (active() && (released || event.key === 'Shift')) update(event.shiftKey);
  }, { signal });
  window.addEventListener('blur', reset, { signal });
  window.addEventListener('focusin', reset, { signal });
  return reset;
}

class CanvasInput {
  private contacts = new Map<number, Point>();
  private press: Point = { x: 0, y: 0 };
  private panning = false;
  private pinch?: Pinch;
  private tap = { at: 0, x: 0, y: 0 };
  private wheelDebt = 0;
  private settling?: ReturnType<typeof setTimeout>;
  private detach: Array<() => void> = [];

  constructor(private canvas: HTMLCanvasElement, private camera: Camera, private ui: InputHandlers) {
    canvas.style.touchAction = 'none';
    canvas.style.cursor = 'grab';
    this.listen(canvas, 'pointerdown', event => this.begin(event as PointerEvent));
    this.listen(canvas, 'pointermove', event => this.track(event as PointerEvent));
    this.listen(canvas, 'pointerup', event => this.finish(event as PointerEvent));
    this.listen(canvas, 'pointercancel', event => this.cancel((event as PointerEvent).pointerId));
    this.listen(canvas, 'pointerleave', () => ui.hover(0, 0, false));
    this.listen(canvas, 'dblclick', event => this.activate(this.local(event as MouseEvent), true));
    this.listen(canvas, 'wheel', event => this.wheel(event as WheelEvent), { passive: false });
    this.listen(window, 'keydown', event => this.key(event as KeyboardEvent));
  }

  close(): void {
    for (const detach of this.detach.splice(0)) detach();
    if (this.settling !== undefined) clearTimeout(this.settling);
  }

  private listen(target: EventTarget, name: string, operation: EventListener, options?: AddEventListenerOptions): void {
    target.addEventListener(name, operation, options);
    this.detach.push(() => target.removeEventListener(name, operation));
  }

  private local(event: NativePoint): Point {
    return canvasPointer(this.canvas, event);
  }

  private pair(): { center: Point; distance: number } {
    const points = this.contacts.values();
    const a = points.next().value!;
    const b = points.next().value!;
    return {
      center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      distance: Math.hypot(a.x - b.x, a.y - b.y) || 1,
    };
  }

  private begin(event: PointerEvent): void {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const at = this.local(event);
    this.contacts.set(event.pointerId, at);
    try { this.canvas.setPointerCapture(event.pointerId); }
    catch { /* The pointer can end before the browser grants capture. */ }
    if (this.contacts.size === 1) {
      this.press = at;
      this.panning = false;
    } else if (this.contacts.size === 2) {
      const pair = this.pair();
      this.pinch = { center: pair.center, initialDistance: pair.distance, initialZoom: this.camera.zoom };
      this.panning = true;
      this.ui.interact();
    }
  }

  private track(event: PointerEvent): void {
    const now = this.local(event);
    const previous = this.contacts.get(event.pointerId);
    if (!previous) {
      if (event.pointerType === 'mouse') this.ui.hover(now.x, now.y, true);
      return;
    }
    this.contacts.set(event.pointerId, now);
    const gesture = this.pinch;
    if (gesture && this.contacts.size >= 2) {
      const current = this.pair();
      const panning = deltaBetween(current.center, gesture.center);
      this.camera.panBy(panning.x, panning.y);
      this.camera.zoomAt(gesture.initialZoom * (current.distance / gesture.initialDistance),
        current.center.x, current.center.y, Date.now(), false);
      gesture.center = current.center;
      return;
    }
    if (!this.panning) {
      const movement = deltaBetween(now, this.press);
      if (Math.hypot(movement.x, movement.y) <= 5) return;
      this.panning = true;
      this.canvas.style.cursor = 'grabbing';
      this.ui.interact();
    }
    const pan = deltaBetween(now, previous);
    this.camera.panBy(pan.x, pan.y);
  }

  private finish(event: PointerEvent): void {
    if (!this.contacts.delete(event.pointerId)) return;
    if (this.pinch && this.contacts.size < 2) {
      this.pinch = undefined;
      this.camera.settle(Date.now());
      return;
    }
    if (this.contacts.size) return;
    this.canvas.style.cursor = 'grab';
    if (this.panning) {
      this.panning = false;
      return;
    }
    const point = this.local(event);
    let twice = false;
    if (event.pointerType !== 'mouse') {
      const time = performance.now();
      const apart = deltaBetween(point, this.tap);
      twice = time - this.tap.at < 320 && Math.hypot(apart.x, apart.y) < 24;
      this.tap = twice ? {at: 0, x: 0, y: 0} : { ...point, at: time };
    }
    this.activate(point, twice);
  }

  private cancel(id: number): void {
    this.contacts.delete(id);
    if (this.contacts.size < 2) this.pinch = undefined;
    if (this.contacts.size === 0) {
      this.panning = false;
      this.canvas.style.cursor = 'grab';
    }
  }

  private activate(point: Point, twice: boolean): void {
    const hit = this.ui.pick(point.x, point.y);
    if (twice) this.ui.doubleClick(hit);
    else this.ui.click(hit, point);
  }

  private wheel(event: WheelEvent): void {
    event.preventDefault();
    const point = this.local(event);
    this.ui.interact();
    const units = event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? 400 : 1;
    const pixels = units * event.deltaY;
    if (event.ctrlKey) {
      this.camera.zoomAt(this.camera.zoom * Math.exp(-pixels * 0.012), point.x, point.y, Date.now(), false);
      if (this.settling !== undefined) clearTimeout(this.settling);
      this.settling = setTimeout(() => this.camera.settle(Date.now()), 180);
      return;
    }
    this.wheelDebt += pixels;
    if (Math.abs(this.wheelDebt) < 50) return;
    this.ui.zoomStep(this.wheelDebt < 0 ? 1 : -1, point.x, point.y);
    this.wheelDebt = 0;
  }

  private key(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || this.ui.active?.() === false || this.ui.keys?.() === false) return;
    if (editing(event.target as HTMLElement | null)) return;
    switch (event.key) {
      case '+': case '=': this.ui.zoomStep(1); break;
      case '-': case '_': this.ui.zoomStep(-1); break;
      case '0': this.ui.overview(); break;
      default: {
        const direction = movement.get(keyName(event.key));
        if (!direction) return;
        event.preventDefault();
        this.ui.interact();
        this.camera.panBy(direction.x, direction.y);
        return;
      }
    }
    event.preventDefault();
  }
}

export function attachInput(canvas: HTMLCanvasElement, camera: Camera, ui: InputHandlers): () => void {
  const interaction = new CanvasInput(canvas, camera, ui);
  return () => interaction.close();
}
