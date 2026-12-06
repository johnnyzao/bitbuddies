type Point = { x: number; y: number };
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const cameraKeys = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'a', 'd', 'w', 's', '+', '=', '-', '_', '0', 'o']);

export class CanvasFocusGesture {
  private anchor?: Point;
  private tap = { at: 0, x: 0, y: 0 };

  press(event?: Point): void { this.anchor = event; }

  drag(event: Point, buttons: number): boolean {
    if (!this.anchor || buttons === 0 || distance(event, this.anchor) <= 6) return false;
    this.anchor = undefined;
    this.tap.at = 0;
    return true;
  }

  release(event: Point | undefined, at: number): boolean {
    const pressed = this.anchor !== undefined;
    this.anchor = undefined;
    if (!event || !pressed) return false;
    if (at - this.tap.at < 320 && distance(this.tap, event) < 24) {
      this.tap.at = 0;
      return true;
    }
    this.tap = { ...event, at };
    return false;
  }
}

function typing(target: EventTarget | null): boolean {
  return target instanceof HTMLElement &&
    (target.isContentEditable || target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement);
}

export function observeCameraFocus(manual: () => void, centered: () => void, signal?: AbortSignal): void {
  const gesture = new CanvasFocusGesture();
  const canvas = (target: EventTarget | null) => target instanceof HTMLCanvasElement;
  const capture = { capture: true, signal };
  const position = (event: PointerEvent) => ({ x: event.clientX, y: event.clientY });
  addEventListener('pointerdown', event => gesture.press(canvas(event.target) ? position(event) : undefined), capture);
  addEventListener('pointermove', event => { if (gesture.drag(position(event), event.buttons)) manual(); }, capture);
  addEventListener('pointerup', event => {
    const pos = canvas(event.target) && event.pointerType !== 'mouse' ? position(event) : undefined;
    if (gesture.release(pos, performance.now())) queueMicrotask(() => { if (!signal?.aborted) centered(); });
  }, capture);
  addEventListener('dblclick', event => { if (canvas(event.target)) centered(); }, { signal });
  addEventListener('wheel', event => { if (canvas(event.target)) manual(); }, { ...capture, passive: true });
  addEventListener('keydown', event => {
    if (!event.ctrlKey && !event.metaKey && !event.altKey && !typing(event.target) &&
      cameraKeys.has(event.key.length === 1 ? event.key.toLowerCase() : event.key)) manual();
  }, capture);
}
