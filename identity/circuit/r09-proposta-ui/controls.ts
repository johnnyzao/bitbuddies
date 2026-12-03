import { idleIntent, type Point } from './navigation.ts';

type ViewControls = {
  active(): boolean;
  aim(point: Point, run: boolean): void;
  follow(): void;
  detach(): void;
  use(): void;
  recenter(): void;
  pan(dx: number, dy: number): void;
  step(steps: number, point?: Point): void;
  scaleBy(ratio: number, point: Point): void;
  settle(): void;
};

const MOVEMENT: Readonly<Record<string, number>> = {
  ArrowUp: 1, KeyW: 1, ArrowDown: 2, KeyS: 2,
  ArrowLeft: 4, KeyA: 4, ArrowRight: 8, KeyD: 8,
};
const FALLBACK: Readonly<Record<string, string>> = { w: 'KeyW', s: 'KeyS', a: 'KeyA', d: 'KeyD' };
const movementKey = (event: KeyboardEvent) => MOVEMENT[event.code] ? event.code : FALLBACK[event.key.toLowerCase()] ?? event.key;
const midpoint = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const spread = (a: Point, b: Point) => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));

export function bindControls(canvas: HTMLCanvasElement, controls: ViewControls) {
  const held = new Set<string>();
  const pointers = new Map<number, Point>();
  let shift = false, dragged = false, origin: Point | null = null;
  let scroll = 0, settleTimer: number | undefined;
  canvas.style.touchAction = 'none';
  const clear = () => { held.clear(); shift = false; };
  const local = (event: MouseEvent) => {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  window.addEventListener('keydown', event => {
    if (!controls.active() || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target;
    if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select, [role="radio"]'))) return;
    const key = movementKey(event);
    shift = event.shiftKey;
    if (MOVEMENT[key]) {
      held.add(key);
      controls.follow();
    } else {
      switch (event.key) {
        case 'e': case 'E': case 'Enter':
          if (event.key === 'Enter' && target instanceof Element && target.closest('button, a')) return;
          if (!event.repeat) controls.use();
          break;
        case '+': case '=': controls.step(1); break;
        case '-': case '_': controls.step(-1); break;
        case '0': controls.recenter(); break;
        default: return;
      }
    }
    event.preventDefault();
  });
  window.addEventListener('keyup', event => {
    held.delete(movementKey(event));
    shift = event.shiftKey;
  });
  window.addEventListener('blur', clear);
  document.addEventListener('visibilitychange', clear);

  canvas.addEventListener('pointerdown', event => {
    if (!controls.active() || event.button !== 0 || pointers.size >= 2) return;
    const point = local(event);
    pointers.set(event.pointerId, point);
    canvas.setPointerCapture(event.pointerId);
    if (pointers.size === 1) {
      origin = point;
      dragged = false;
    } else {
      dragged = true;
      controls.detach();
    }
  });
  canvas.addEventListener('pointermove', event => {
    const previous = pointers.get(event.pointerId);
    if (!previous || !controls.active()) return;
    const point = local(event);
    pointers.set(event.pointerId, point);
    if (pointers.size === 2) {
      const other = [...pointers].find(([id]) => id !== event.pointerId)![1];
      const before = midpoint(previous, other), after = midpoint(point, other);
      controls.pan(after.x - before.x, after.y - before.y);
      controls.scaleBy(spread(point, other) / spread(previous, other), after);
    } else if (dragged) {
      controls.pan(point.x - previous.x, point.y - previous.y);
    } else if (origin && Math.hypot(point.x - origin.x, point.y - origin.y) > 6) {
      dragged = true;
      canvas.style.cursor = 'grabbing';
      controls.detach();
      controls.pan(point.x - origin.x, point.y - origin.y);
    }
  });
  function release(event: PointerEvent, click: boolean) {
    const pinch = pointers.size === 2;
    if (!pointers.delete(event.pointerId)) return;
    if (!pointers.size) {
      canvas.style.cursor = '';
      if (click && !dragged && controls.active()) controls.aim(local(event), event.shiftKey);
      origin = null;
    }
    if (pinch && controls.active()) controls.settle();
  }
  canvas.addEventListener('pointerup', event => release(event, true));
  canvas.addEventListener('pointercancel', event => release(event, false));
  canvas.addEventListener('lostpointercapture', event => release(event, false));
  canvas.addEventListener('wheel', event => {
    if (!controls.active()) return;
    event.preventDefault();
    const pixels = event.deltaY * (event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? canvas.clientHeight : 1);
    if (event.ctrlKey) {
      controls.scaleBy(Math.exp(-pixels * .012), local(event));
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(controls.settle, 180);
    } else {
      scroll += pixels;
      if (Math.abs(scroll) >= 50) {
        controls.step(scroll < 0 ? 1 : -1, local(event));
        scroll = 0;
      }
    }
  }, { passive: false });

  return {
    clear,
    intent() {
      if (!controls.active()) { clear(); return idleIntent; }
      let axes = 0;
      for (const key of held) axes |= MOVEMENT[key];
      return { dx: Number(Boolean(axes & 8)) - Number(Boolean(axes & 4)),
        dy: Number(Boolean(axes & 2)) - Number(Boolean(axes & 1)), run: shift };
    },
  };
}
