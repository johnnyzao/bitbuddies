import type { Point } from './navigation.ts';

type Frame = Point & { zoom: number };
const MAX_ZOOM = 6;
const limit = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const mix = (from: number, to: number, fraction: number) => from + (to - from) * fraction;

export function createViewport(width: number, height: number) {
  let w = 0, h = 0, dpr = 1, fit = 1;
  let frame: Frame = { x: width / 2, y: height / 2, zoom: 1 };
  let tween: { from: Frame; to: Frame; start: number; duration: number } | null = null;
  const maxZoom = () => Math.max(fit, MAX_ZOOM);
  const center = (value: number, size: number, span: number) =>
    span >= size ? size / 2 : limit(value, span / 2, size - span / 2);
  function bounded(next: Frame) {
    const zoom = limit(next.zoom, fit, maxZoom());
    return { x: center(next.x, width, w / zoom), y: center(next.y, height, h / zoom), zoom };
  }
  function set(next: Frame) {
    tween = null;
    frame = bounded(next);
  }
  function transition(next: Frame, duration: number, now: number) {
    tween = { from: frame, to: bounded(next), start: now, duration };
  }
  function resize(viewWidth: number, viewHeight: number, pixelRatio: number, first: Frame) {
    if (!viewWidth || !viewHeight || (viewWidth === w && viewHeight === h && pixelRatio === dpr)) return false;
    const next = w ? { ...frame, zoom: frame.zoom / fit * Math.min(viewWidth / width, viewHeight / height) } : first;
    w = viewWidth;
    h = viewHeight;
    dpr = pixelRatio;
    fit = Math.min(w / width, h / height);
    set(next);
    return true;
  }
  function transform() {
    return {
      scale: frame.zoom * dpr,
      ox: Math.round(w * dpr / 2 - frame.x * frame.zoom * dpr),
      oy: Math.round(h * dpr / 2 - frame.y * frame.zoom * dpr),
    };
  }
  function world(x: number, y: number) {
    const { scale, ox, oy } = transform();
    return { x: (x * dpr - ox) / scale, y: (y * dpr - oy) / scale };
  }
  function screen(x: number, y: number) {
    const { scale, ox, oy } = transform();
    return { x: (x * scale + ox) / dpr, y: (y * scale + oy) / dpr };
  }
  function zoomAt(requested: number, x: number, y: number, now: number, animate = true) {
    const anchor = world(x, y), zoom = limit(requested, fit, maxZoom());
    const next = { x: anchor.x - (x - w / 2) / zoom, y: anchor.y - (y - h / 2) / zoom, zoom };
    if (animate) transition(next, 160, now);
    else set(next);
  }
  function levels() {
    const stops = new Set([fit]);
    for (let i = 1; i <= MAX_ZOOM * dpr; i++) if (i / dpr > fit) stops.add(i / dpr);
    for (let i = 2; i <= MAX_ZOOM; i += .5) if (i > fit) stops.add(i);
    return [...stops].sort((a, b) => a - b);
  }
  function stopIndex(stops: number[], value: number) {
    let best = 0;
    for (let i = 1; i < stops.length; i++) {
      if (Math.abs(stops[i] - value) < Math.abs(stops[best] - value)) best = i;
    }
    return best;
  }
  return {
    resize, set, transition, transform, screen, world, zoomAt,
    get width() { return w; },
    get height() { return h; },
    get zoom() { return frame.zoom; },
    get fit() { return fit; },
    stop() { tween = null; },
    pan(dx: number, dy: number) {
      set({ x: frame.x - dx / frame.zoom, y: frame.y - dy / frame.zoom, zoom: frame.zoom });
    },
    step(steps: number, x: number, y: number, now: number) {
      const stops = levels(), index = stopIndex(stops, tween?.to.zoom ?? frame.zoom);
      zoomAt(stops[limit(index + steps, 0, stops.length - 1)], x, y, now);
    },
    settle(now: number) {
      const stops = levels();
      zoomAt(stops[stopIndex(stops, frame.zoom)], w / 2, h / 2, now);
    },
    tick(now: number, seconds: number, follow: Point | null) {
      if (tween) {
        const { from, to, start, duration } = tween;
        const t = limit((now - start) / duration, 0, 1);
        const ease = t * t * (3 - 2 * t);
        frame = bounded({ x: mix(from.x, to.x, ease), y: mix(from.y, to.y, ease), zoom: mix(from.zoom, to.zoom, ease) });
        if (t === 1) tween = null;
      } else if (follow) {
        const goal = bounded({ ...follow, zoom: frame.zoom });
        const fraction = 1 - Math.exp(-6 * seconds);
        frame = { x: mix(frame.x, goal.x, fraction), y: mix(frame.y, goal.y, fraction), zoom: frame.zoom };
      }
    },
  };
}
