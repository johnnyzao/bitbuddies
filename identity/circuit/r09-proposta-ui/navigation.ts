export type Point = { x: number; y: number };
export type Rect = Point & { w: number; h: number };
export type Direction = 'up' | 'down' | 'left' | 'right';
export type Intent = { dx: number; dy: number; run: boolean };
export const idleIntent: Intent = { dx: 0, dy: 0, run: false };

const CELL = 8;
const WALK_SPEED = 51.2;
const RUN_SPEED = 96;
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const within = (p: Point, r: Rect) => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;
const facing = (dx: number, dy: number): Direction =>
  Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');

export function ground(surfaces: readonly Rect[]) {
  const contains = (p: Point) => surfaces.some(rect => within(p, rect));

  function canTravel(from: Point, to: Point) {
    const dx = to.x - from.x, dy = to.y - from.y;
    const intervals: { start: number; end: number }[] = [];
    for (const rect of surfaces) {
      if (within(from, rect) && within(to, rect)) return true;
      if ((!dx && (from.x < rect.x || from.x >= rect.x + rect.w)) ||
          (!dy && (from.y < rect.y || from.y >= rect.y + rect.h))) continue;
      const x0 = dx ? (rect.x - from.x) / dx : -Infinity;
      const x1 = dx ? (rect.x + rect.w - from.x) / dx : Infinity;
      const y0 = dy ? (rect.y - from.y) / dy : -Infinity;
      const y1 = dy ? (rect.y + rect.h - from.y) / dy : Infinity;
      const start = Math.max(0, Math.min(x0, x1), Math.min(y0, y1));
      const end = Math.min(1, Math.max(x0, x1), Math.max(y0, y1));
      if (start < end) intervals.push({ start, end });
    }
    if (!intervals.length || !contains(from) || !contains(to)) return false;
    intervals.sort((a, b) => a.start - b.start);
    let covered = 0;
    for (const { start, end } of intervals) {
      if (start > covered) return false;
      // A shared corner is traversable only if the seam itself belongs to the ground.
      if (start === covered && start !== 0 && !contains({ x: from.x + dx * start, y: from.y + dy * start })) return false;
      covered = Math.max(covered, end);
      if (covered === 1) return true;
    }
    return false;
  }
  return { contains, canTravel };
}

export function createNavigation(width: number, height: number, surfaces: readonly Rect[]) {
  const terrain = ground(surfaces);
  const columns = Math.ceil(width / CELL), rows = Math.ceil(height / CELL);
  const count = columns * rows;
  const pointAt = (id: number) => ({ x: (id % columns + .5) * CELL, y: (Math.floor(id / columns) + .5) * CELL });
  const open = Uint8Array.from({ length: count }, (_, id) => Number(terrain.contains(pointAt(id))));
  const connections = new Map<number, number[]>();

  function adjacent(id: number) {
    let result = connections.get(id);
    if (!result) {
      const column = id % columns;
      result = [
        column < columns - 1 ? id + 1 : -1,
        column > 0 ? id - 1 : -1,
        id + columns, id - columns,
      ].filter(next => open[next] && terrain.canTravel(pointAt(id), pointAt(next)));
      connections.set(id, result);
    }
    return result;
  }

  function nearbyNodes(p: Point) {
    const col = Math.floor(p.x / CELL), row = Math.floor(p.y / CELL);
    const nodes: number[] = [];
    for (let y = Math.max(0, row - 1); y <= Math.min(rows - 1, row + 1); y++) {
      for (let x = Math.max(0, col - 1); x <= Math.min(columns - 1, col + 1); x++) {
        const id = y * columns + x;
        if (open[id] && terrain.canTravel(p, pointAt(id))) nodes.push(id);
      }
    }
    return nodes.sort((a, b) => distance(p, pointAt(a)) - distance(p, pointAt(b)));
  }

  function route(from: Point, to: Point): Point[] | null {
    if (!terrain.contains(from) || !terrain.contains(to)) return null;
    if (terrain.canTravel(from, to)) return [to];
    const exits = new Set(nearbyNodes(to)), queue = nearbyNodes(from);
    if (!queue.length || !exits.size) return null;
    const parent = new Int32Array(count).fill(-2);
    for (const origin of queue) parent[origin] = -1;
    for (let head = 0; head < queue.length; head++) {
      const current = queue[head];
      if (exits.has(current)) {
        const points = [to];
        for (let id = current; id >= 0; id = parent[id]) points.push(pointAt(id));
        points.reverse();
        const turns: Point[] = [];
        let origin = from;
        for (let i = 0; i < points.length; i++) {
          if (i + 1 < points.length && terrain.canTravel(origin, points[i + 1])) continue;
          origin = points[i];
          turns.push(origin);
        }
        return turns;
      }
      for (const next of adjacent(current)) {
        if (parent[next] !== -2) continue;
        parent[next] = current;
        queue.push(next);
      }
    }
    return null;
  }

  return { ...terrain, route };
}

export function createWalker(start: Point, initialGround: ReturnType<typeof createNavigation>) {
  let position = { ...start }, dir: Direction = 'right', path: Point[] = [], head = 0, sprint = false;
  let moving = false, running = false, animT = 0;
  let navigation = initialGround;
  const remaining = () => path.slice(head);
  function follow(to: Point, run: boolean) {
    const next = navigation.route(position, to);
    if (!next) return false;
    path = next;
    head = 0;
    sprint = run;
    return true;
  }
  function stop() {
    path = [];
    head = 0;
    moving = running = false;
    animT = 0;
  }
  function routeFits(terrain: Pick<typeof navigation, 'contains' | 'canTravel'>) {
    let origin = position;
    if (!terrain.contains(origin)) return false;
    for (const point of remaining()) {
      if (!terrain.canTravel(origin, point)) return false;
      origin = point;
    }
    return true;
  }
  function update(seconds: number, intent: Intent) {
    const elapsed = Math.max(0, Math.min(.1, seconds));
    const manual = Boolean(intent.dx || intent.dy);
    const fast = manual ? intent.run : sprint;
    let budget = elapsed * (fast ? RUN_SPEED : WALK_SPEED);
    let travelled = 0;
    function advance(next: Point) {
      if (!navigation.canTravel(position, next)) return false;
      travelled += distance(position, next);
      position = next;
      return true;
    }
    if (manual) {
      path = [];
      head = 0;
      const { dx, dy } = intent;
      dir = facing(dx, dy);
      // Check the whole stride. Smaller steps near a curb also allow sliding along it.
      const steps = Math.max(1, Math.ceil(budget));
      const scale = budget / (steps * Math.hypot(dx, dy));
      for (let i = 0; i < steps; i++) {
        if (advance({ x: position.x + dx * scale, y: position.y + dy * scale })) continue;
        if (dx && advance({ x: position.x + dx * scale, y: position.y })) continue;
        if (dy) advance({ x: position.x, y: position.y + dy * scale });
      }
    } else {
      while (budget > 0 && head < path.length) {
        const target = path[head], span = distance(position, target);
        if (!span) { head++; continue; }
        const dx = target.x - position.x, dy = target.y - position.y;
        const step = Math.min(budget, span);
        const next = step === span ? target : { x: position.x + dx * step / span, y: position.y + dy * step / span };
        if (!advance(next)) { stop(); break; }
        dir = facing(dx, dy);
        if (step === span) head++;
        budget -= step;
      }
    }
    const nextMoving = travelled > 0 && (manual || head < path.length);
    const nextRunning = nextMoving && fast;
    animT = moving === nextMoving && running === nextRunning ? animT + elapsed * 1000 : 0;
    moving = nextMoving;
    running = nextRunning;
  }
  return {
    update, follow, stop, remaining, routeFits,
    setGround(next: typeof navigation) {
      navigation = next;
      if (!routeFits(next)) stop();
    },
    place(point: Point, direction: Direction) {
      stop();
      position = { ...point };
      dir = direction;
    },
    get hasPath() { return head < path.length; },
    get frame() { return { ...position, dir, moving, running, animT }; },
  };
}
