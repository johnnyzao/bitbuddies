import type { StreetCamera } from './street-camera';

type Point = { x: number; y: number };
type Controls = {
  active(): boolean;
  click(point: Point, run: boolean): void;
  pan(): void;
  zoom(steps: number, x?: number, y?: number): void;
  recenter(): void;
  use(): void;
  move(): void;
};
const vectors: Readonly<Record<string, readonly [number, number]>> = {
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
  KeyW: [0, -1], KeyS: [0, 1], KeyA: [-1, 0], KeyD: [1, 0],
};
const aliases: Readonly<Record<string, string>> = { w: 'KeyW', a: 'KeyA', s: 'KeyS', d: 'KeyD' };

function commandKey(event: KeyboardEvent) {
  return vectors[event.key] ? event.key : aliases[event.key.toLowerCase()] ?? event.code;
}

function hasVisibleModal(scope: Document | ShadowRoot) {
  for (const el of scope.querySelectorAll('dialog[open], [aria-modal="true"], :popover-open')) {
    if (!el.closest('[hidden], [inert]')) return true;
  }
  return false;
}

function blocksKeys(target: Element | undefined, root: Document | ShadowRoot) {
  return Boolean(target?.closest('input, textarea, select, [role="radio"], dialog, [role="dialog"], [popover]')
    || (target instanceof HTMLElement && target.isContentEditable)
    || hasVisibleModal(root)
    || (root !== document && hasVisibleModal(document)));
}

export function streetControls(canvas: HTMLCanvasElement, camera: StreetCamera, controls: Controls) {
  const keys = new Map<string, readonly [number, number]>();
  const fingers = new Map<number, Point>();
  const root = canvas.getRootNode() as Document | ShadowRoot;
  let shift = false, dragged = false, origin: Point | undefined;
  let pinch: { distance: number; zoom: number; middle: Point } | undefined;
  let scroll = 0, settleTimer: ReturnType<typeof setTimeout> | undefined;
  const clearKeys = () => { keys.clear(); shift = false; };
  const stop = () => {
    clearKeys();
    fingers.clear();
    origin = pinch = undefined;
    dragged = false;
    scroll = 0;
    clearTimeout(settleTimer);
    canvas.style.cursor = '';
  };
  const local = (event: MouseEvent): Point => {
    const { left, top } = canvas.getBoundingClientRect();
    return { x: event.clientX - left, y: event.clientY - top };
  };
  const touchFrame = () => {
    const [a, b] = fingers.values();
    return { distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  };

  canvas.style.touchAction = 'none';
  window.addEventListener('keydown', event => {
    if (!controls.active() || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;
    const target = event.composedPath().find(node => node instanceof Element);
    if (blocksKeys(target, root)) return;
    shift = event.shiftKey;
    const key = commandKey(event), vector = vectors[key];
    if (vector) {
      event.preventDefault();
      keys.set(event.code || key, vector);
      controls.move();
      return;
    }
    if (event.key === 'Enter' && target?.closest('button, a')) return;
    switch (event.key) {
      case 'Enter': case 'e': case 'E': event.preventDefault(); controls.use(); break;
      case '+': case '=': event.preventDefault(); controls.zoom(1); break;
      case '-': case '_': event.preventDefault(); controls.zoom(-1); break;
      case '0': event.preventDefault(); controls.recenter(); break;
    }
  });
  window.addEventListener('keyup', event => {
    shift = event.shiftKey;
    keys.delete(event.code || commandKey(event));
  });
  window.addEventListener('blur', stop);
  document.addEventListener('visibilitychange', stop);

  canvas.addEventListener('pointerdown', event => {
    if (!controls.active() || (event.pointerType === 'mouse' && event.button !== 0)) return;
    const point = local(event);
    fingers.set(event.pointerId, point);
    canvas.setPointerCapture(event.pointerId);
    if (fingers.size === 1) {
      origin = point;
      dragged = false;
    } else if (fingers.size === 2) {
      pinch = { ...touchFrame(), zoom: camera.zoom };
      dragged = true;
      controls.pan();
    }
  });
  canvas.addEventListener('pointermove', event => {
    const previous = fingers.get(event.pointerId);
    if (!controls.active() || !previous) return;
    const point = local(event);
    fingers.set(event.pointerId, point);
    if (pinch) {
      const { distance, middle } = touchFrame();
      camera.pan(middle.x - pinch.middle.x, middle.y - pinch.middle.y);
      camera.zoomAt(pinch.zoom * distance / pinch.distance, middle.x, middle.y, Date.now(), false);
      pinch.middle = middle;
      return;
    }
    if (!dragged && origin && Math.hypot(point.x - origin.x, point.y - origin.y) > 6) {
      dragged = true;
      canvas.style.cursor = 'grabbing';
      controls.pan();
    }
    if (dragged) camera.pan(point.x - previous.x, point.y - previous.y);
  });
  function release(event: PointerEvent, click: boolean) {
    if (!fingers.delete(event.pointerId)) return;
    if (pinch && fingers.size < 2) {
      pinch = undefined;
      camera.settle(Date.now());
    }
    if (fingers.size) return;
    canvas.style.cursor = '';
    if (click && !dragged && controls.active()) controls.click(local(event), event.shiftKey);
    dragged = false;
    origin = undefined;
  }
  canvas.addEventListener('pointerup', event => release(event, true));
  canvas.addEventListener('pointercancel', event => release(event, false));
  canvas.addEventListener('lostpointercapture', event => release(event, false));
  canvas.addEventListener('wheel', event => {
    if (!controls.active()) return;
    event.preventDefault();
    const { x, y } = local(event);
    const delta = event.deltaY * (event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? 400 : 1);
    if (event.ctrlKey) {
      camera.zoomAt(camera.zoom * Math.exp(-delta * .012), x, y, Date.now(), false);
      clearTimeout(settleTimer);
      settleTimer = setTimeout(() => camera.settle(Date.now()), 180);
    } else if (Math.abs(scroll += delta) >= 50) {
      controls.zoom(scroll < 0 ? 1 : -1, x, y);
      scroll = 0;
    }
  }, { passive: false });

  return {
    clearKeys, stop,
    intent() {
      let x = 0, y = 0;
      for (const [dx, dy] of keys.values()) { x += dx; y += dy; }
      return { dx: Math.sign(x), dy: Math.sign(y), run: shift };
    },
  };
}
