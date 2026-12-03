import { bindControls } from './controls.ts';
import { createNavigation, createWalker, ground, type Direction, type Point, type Rect } from './navigation.ts';
import { createViewport } from './viewport.ts';

type Options = {
  width: number;
  height: number;
  start: Point;
  firstFrame: Rect;
  surfaces: readonly Rect[];
  active(): boolean;
  use(): void;
  click(point: Point, run: boolean): void;
};

function create(canvas: HTMLCanvasElement, { width, height, start, firstFrame, surfaces, active, use, click }: Options) {
  const view = createViewport(width, height);
  const player = createWalker(start, createNavigation(width, height, surfaces));
  let follow = true;
  const now = () => performance.now();
  const closeZoom = (w = view.width, h = view.height) => Math.min(w / firstFrame.w, h / firstFrame.h);
  const arrival = { x: firstFrame.x + firstFrame.w / 2, y: firstFrame.y + firstFrame.h / 2 };

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    if (view.resize(w, h, dpr, { ...arrival, zoom: closeZoom(w, h) })) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
  }
  function fit(instant = false) {
    follow = false;
    const full = { x: width / 2, y: height / 2, zoom: view.fit };
    if (instant) view.set(full);
    else view.transition(full, 280, now());
  }
  function focus(point: Point, closeup = false, instant = false) {
    follow = false;
    const frame = {
      x: point.x, y: point.y - (closeup ? 25 : 0),
      zoom: closeup ? Math.max(view.zoom, closeZoom()) : view.zoom,
    };
    if (instant) view.set(frame);
    else view.transition(frame, 300, now());
  }
  function zoom(steps: number, x = view.width / 2, y = view.height / 2) {
    view.step(steps, x, y, now());
  }
  function recenter() {
    follow = true;
    const { x, y } = player.frame;
    view.transition({ x, y: y - 12, zoom: view.zoom }, 360, now());
  }
  const input = bindControls(canvas, {
    active, use, recenter,
    aim(point, run) { click(view.world(point.x, point.y), run); },
    follow() { follow = true; },
    detach() { follow = false; view.stop(); },
    pan: view.pan,
    step(steps, point) { zoom(steps, point?.x, point?.y); },
    scaleBy(ratio, point) { view.zoomAt(view.zoom * ratio, point.x, point.y, now(), false); },
    settle() { view.settle(now()); },
  });

  return {
    fit, zoom, recenter, focus,
    walk(point: Point, run: boolean) {
      if (!player.follow({ x: point.x, y: point.y }, run)) return false;
      input.clear();
      follow = true;
      return true;
    },
    update(seconds: number) {
      resize();
      const intent = input.intent();
      if (!active()) return false;
      player.update(seconds, intent);
      const { x, y } = player.frame;
      const span = view.height / view.zoom;
      const centerY = y < firstFrame.y + firstFrame.h - 32 && span >= firstFrame.h * .87
        ? arrival.y
        : y - Math.min(82, span * .27);
      view.tick(now(), seconds, follow ? { x, y: centerY } : null);
      return Boolean(intent.dx || intent.dy);
    },
    refreshWalkable(next: readonly Rect[]) { player.setGround(createNavigation(width, height, next)); },
    routeFits(previous: readonly Rect[]) { return player.routeFits(ground(previous)); },
    get fitZoom() { return view.fit; },
    get zoomLevel() { return view.zoom; },
    get route() { return player.remaining(); },
    get hasPath() { return player.hasPath; },
    get view() {
      const first = view.world(0, 0), last = view.world(view.width, view.height);
      return { ...first, w: last.x - first.x, h: last.y - first.y };
    },
    get player() { return player.frame; },
    correct(point: Point, direction: Direction) { player.place(point, direction); },
    stop() { input.clear(); player.stop(); },
    screen: view.screen,
    transform(interior = false) {
      if (!interior) return view.transform();
      const scale = closeZoom(canvas.width, canvas.height);
      return { scale, ox: Math.round((canvas.width - scale * firstFrame.w) / 2),
        oy: Math.round((canvas.height - scale * firstFrame.h) / 2) };
    },
  };
}

function demoPeer(time: number) {
  // A local time loop with a turnaround at either end of the promenade.
  const phase = ((time % 16000) + 16000) % 16000 / 8000;
  const east = phase < 1;
  return { x: 176 + 275 * (east ? phase : 2 - phase), y: 224, dir: east ? 'right' : 'left' };
}

export function daylight() {
  let target: number | undefined, from = 0, start = 0;
  const level = (time: number) => {
    const t = Math.max(0, Math.min(1, (time - start) / 1200));
    return from + ((target ?? from) - from) * t * t * (3 - 2 * t);
  };
  return (time: number, mode: 'day' | 'night') => {
    const next = Number(mode === 'night');
    if (target === undefined) { from = target = next; }
    else if (target !== next) { from = level(time); target = next; start = time; }
    return level(time);
  };
}

if (typeof window !== 'undefined') Object.assign(window, { CircuitMotion: { create, demoPeer, daylight } });
