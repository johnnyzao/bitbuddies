import { canStand, CircuitMover } from '../motion-core.mjs';
import { StreetCamera } from './street-camera';
import { streetControls } from './street-controls';
import { streetDaylight } from './street-light';
import { StreetRoutes } from './street-route';

type Point = { x: number; y: number };
type Frame = Point & { w: number; h: number };
type Options = {
  width: number;
  height: number;
  start: Point;
  firstFrame: Frame;
  walkable(x: number, y: number): boolean;
  active(): boolean;
  use(): void;
  click(point: Point, run: boolean): void;
};

function create(canvas: HTMLCanvasElement, opts: Options) {
  const { width, height, firstFrame, start } = opts;
  const bounds = { width, height };
  const camera = new StreetCamera(width, height);
  let canStep = opts.walkable;
  const stand = (x: number, y: number) => canStand(x, y, canStep, bounds);
  const streets = new StreetRoutes(width, height, stand);
  const player = new CircuitMover(start.x, start.y, stand);
  let follow = true, sized = false;
  let route: Point[] = [];

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    if (sized && w === camera.viewW && h === camera.viewH && dpr === camera.dpr) return;
    const ratio = camera.zoom / camera.fit;
    camera.measure(w, h, dpr);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    if (!sized) {
      camera.moveTo(firstFrame.x + firstFrame.w / 2, firstFrame.y + firstFrame.h / 2,
        Math.min(w / firstFrame.w, h / firstFrame.h));
    } else {
      camera.moveTo(camera.x, camera.y, Math.min(camera.levels().at(-1)!, Math.max(camera.fit, camera.fit * ratio)));
    }
    sized = true;
  }
  function fit(instant = false) {
    follow = false;
    const x = camera.width / 2, y = camera.height / 2;
    if (instant) camera.moveTo(x, y, camera.fit);
    else camera.animateTo(x, y, camera.fit, Date.now(), 280);
  }
  function zoom(steps: number, sx = camera.viewW / 2, sy = camera.viewH / 2) {
    camera.zoomAt(camera.stepZoom(steps), sx, sy, Date.now());
  }
  function focus(point: Point, closeup = false, instant = false) {
    const zoom = closeup
      ? Math.max(camera.zoom, Math.min(camera.viewW / firstFrame.w, camera.viewH / firstFrame.h))
      : camera.zoom;
    const y = point.y - (closeup ? 25 : 0);
    follow = false;
    if (instant) camera.moveTo(point.x, y, zoom);
    else camera.animateTo(point.x, y, zoom, Date.now(), 300);
  }
  function recenter() {
    follow = true;
    camera.animateTo(player.x, player.y - 12, camera.zoom, Date.now(), 360);
  }
  const input = streetControls(canvas, camera, {
    active: opts.active,
    click(point, run) { opts.click(camera.screenToWorld(point.x, point.y), run); },
    pan() { follow = false; camera.stop(); },
    zoom, recenter, use: opts.use,
    move() { follow = true; },
  });

  function walk(point: Point, run: boolean) {
    const waypoints = streets.find({ x: player.x, y: player.y }, point);
    if (!waypoints) return false;
    route = waypoints;
    input.clearKeys();
    player.follow(waypoints, run);
    follow = true;
    return true;
  }
  function update(dt: number) {
    resize();
    const intent = input.intent(), active = opts.active();
    if (active) player.update(dt, intent);
    if (!player.hasPath) route = [];
    const px = player.x, py = player.y;
    const verticalSpan = camera.viewH / camera.zoom;
    // At arrival, keep the full facade in view until the player turns south.
    const y = py < firstFrame.y + firstFrame.h - 32 && verticalSpan >= firstFrame.h * .87
      ? firstFrame.y + firstFrame.h / 2
      : py - Math.min(82, verticalSpan * .27);
    if (active) camera.update(Date.now(), follow ? { x: px, y } : null, dt);
    return active && Boolean(intent.dx || intent.dy);
  }
  return {
    walk, update, fit, zoom, recenter, focus,
    refreshWalkable(walkable = opts.walkable) { canStep = walkable; streets.refresh(); },
    setMapSize(w: number, h: number) { camera.measureMap(w, h); },
    get fitZoom() { return camera.fit; },
    get zoomLevel() { return camera.zoom; },
    get route() { return route; },
    get hasPath() { return player.hasPath; },
    get view() {
      const a = camera.screenToWorld(0, 0), b = camera.screenToWorld(camera.viewW, camera.viewH);
      return { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
    },
    get player() {
      const { x, y, dir, moving, running, animT } = player;
      return { x, y, dir, moving, running, animT };
    },
    correct(point: Point, direction: CircuitMover['dir']) {
      player.correct(point.x, point.y, direction);
    },
    stop() {
      input.stop();
      player.stop();
    },
    screen(x: number, y: number) { return camera.worldToScreen(x, y); },
    transform(fitOnly = false) {
      if (!fitOnly) return camera.transform();
      const scale = Math.min(camera.viewW / firstFrame.w, camera.viewH / firstFrame.h) * camera.dpr;
      return { scale, ox: Math.round((canvas.width - scale * firstFrame.w) / 2), oy: Math.round((canvas.height - scale * firstFrame.h) / 2) };
    },
  };
}

Object.assign(window, { CircuitMotion: { create, daylight: streetDaylight } });
